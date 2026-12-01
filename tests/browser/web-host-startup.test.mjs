// Fails when a command the browser host does not map, or an ST request the fixture does not serve,
// breaks startup: add it in src/tauri/web-host/ (docs/CurrentState/WebHost.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { captureBrowserErrors, createBrowserRuntime } from './runtime.mjs';
import { HOSTS } from '../helpers/host-identity.mjs';

for (const identity of [HOSTS.windows, HOSTS.android]) {
    test(`Web Host starts the ${identity.kind} app and opens its character chat`, async () => {
        const { window, fixture, load, getModule, startHost } = await createBrowserRuntime({ identity });
        const readSettings = () => JSON.parse(JSON.parse(fixture.backend.handle({
            method: 'POST', url: '/api/settings/get', headers: {}, body: '{}',
        }).body).settings);
        // Settings that lost amount_gen keep starting and save its default (#391).
        const legacy = readSettings();
        const original = legacy.power_user;
        delete legacy.amount_gen;
        fixture.backend.handle({ method: 'POST', url: '/api/settings/save', headers: {}, body: JSON.stringify(legacy) });
        const { errors, failed } = captureBrowserErrors(window);
        try {
            await startHost();
            const main = (await load('script.js')).namespace;
            const { eventSource, event_types } = getModule('scripts/events.js').namespace;
            const ready = new Promise(resolve => eventSource.once(event_types.APP_READY, resolve));
            const extensionsLoaded = new Promise(resolve => eventSource.once(event_types.EXTENSION_SETTINGS_LOADED, resolve));
            const settingsSaved = new Promise(resolve => eventSource.once(event_types.SETTINGS_UPDATED, resolve));
            const loreLoaded = new Promise(resolve => eventSource.on(event_types.WORLDINFO_ENTRIES_LOADED, ({ characterLore }) => {
                if (characterLore.length) resolve(characterLore);
            }));
            window.jQuery.holdReady(false);
            await Promise.race([Promise.all([ready, settingsSaved, extensionsLoaded]), failed]);
            if (identity.kind === 'mobile') {
                assert.equal(main.this_chid, undefined, 'Mobile opens the conversation list before loading a card');
                await main.selectCharacterById(0);
            }
            const lore = await Promise.race([loreLoaded, failed]);
            assert.match(window.document.querySelector('#chat .mes_text').textContent, /A chat loaded through Web Host/);
            assert.equal(window.document.getElementById('extensions_details').classList.contains('warning'), false);
            assert.equal(window.webHostFixtureActivated, true);
            assert.equal(lore[0].content, 'Review lore loaded.');
            const saved = readSettings();
            assert.equal(saved.amount_gen, 80);
            assert.deepEqual(saved.power_user.personas, original.personas);
            assert.deepEqual(saved.power_user.persona_descriptions, original.persona_descriptions);
            window.jQuery('#custom_api_url_text').val('https://saved.invalid/v1').trigger('input');
            assert.equal(await main.flushPendingSettingsSave(true), true);
            assert.equal(readSettings().oai_settings.custom_url, 'https://saved.invalid/v1');
            assert.deepEqual(errors, []);
        } finally {
            await window.happyDOM.close();
        }
    });
}

test('Web Host distinguishes a missing chat from an empty chat file', async context => {
    const { window, fixture, load } = await createBrowserRuntime();
    context.after(() => window.happyDOM.close());
    const handle = fixture.backend.handle.bind(fixture.backend);
    let payload = {};
    fixture.backend.handle = request => request.url === '/api/chats/get'
        ? { status: 200, headers: {}, body: JSON.stringify(payload) }
        : handle(request);
    const { loadCharacterChatPayload } = (await load('scripts/tauri/chat/transport.js')).namespace;
    const target = { avatarUrl: 'Review.png', fileName: 'missing' };
    assert.equal((await loadCharacterChatPayload({ ...target, allowNotFound: true })).length, 0);
    await assert.rejects(loadCharacterChatPayload(target), error => {
        assert.match(error.NotFound, /Review\/missing/);
        return true;
    });
    payload = [];
    assert.equal((await loadCharacterChatPayload(target)).length, 0);
});

test('background startup reads independent catalogues together and shares the pending payload', async context => {
    const { window, load } = await createBrowserRuntime();
    context.after(() => window.happyDOM.close());
    const backgrounds = (await load('scripts/backgrounds.js')).namespace;
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    const calls = [];
    const payloads = new Map([
        ['/api/backgrounds/all', { images: [], config: {} }],
        ['/api/backgrounds/folders', { folders: [], imageFolderMap: {} }],
        ['/api/image-metadata/all', { images: {} }],
    ]);
    const fetch = window.fetch;
    window.fetch = async (url, options) => {
        if (!payloads.has(url)) return fetch(url, options);
        calls.push(url);
        if (url === '/api/backgrounds/all') {
            entered.resolve();
            await release.promise;
        }
        return new window.Response(JSON.stringify(payloads.get(url)));
    };
    const pending = backgrounds.prefetchBackgrounds();
    try {
        await entered.promise;
        assert.deepEqual(new Set(calls), new Set(payloads.keys()),
            'A slow background list must not serialize the folder and metadata reads');
        assert.equal(backgrounds.prefetchBackgrounds(), pending, 'Concurrent callers share the same original prefetch');
    } finally {
        release.resolve();
        await pending;
    }
    await backgrounds.getBackgrounds();
    assert.equal(calls.length, 3, 'Applying the prefetched data must not read any catalogue again');
});
