import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { captureBrowserErrors, createBrowserRuntime } from './runtime.mjs';
import { HOSTS } from '../helpers/host-identity.mjs';

const FIRST_URL = '/user/images/Review/first.png';
const SECOND_URL = '/user/images/Review/second.png';
const THIRD_URL = '/user/images/Review/third.png';
const OTHER_URL = '/user/images/Review/other-chat.png';
const URLS = [FIRST_URL, SECOND_URL, THIRD_URL];

function mediaUrls(message) {
    return Array.from(message.extra?.media ?? [], media => media.url);
}

async function createMediaFixture() {
    const runtime = await createBrowserRuntime({ identity: HOSTS.android });
    const { window, load, getModule, startHost } = runtime;
    const { errors, failed } = captureBrowserErrors(window);
    const notices = [];
    window.toastr.error = (...args) => notices.push(args.map(String));
    const gates = new Set();
    let heldDelete;
    let heldSave;
    try {
        await startHost();
        const main = (await load('script.js')).namespace;
        const { eventSource, event_types } = getModule('scripts/events.js').namespace;
        const { Popup, POPUP_TYPE, POPUP_RESULT } = getModule('scripts/popup.js').namespace;
        const ready = new Promise(resolve => eventSource.once(event_types.APP_READY, resolve));
        window.jQuery.holdReady(false);
        await Promise.race([ready, failed]);
        await main.selectCharacterById(0);
        const files = new Map();
        const requests = [];
        const deleted = [];
        eventSource.on(event_types.MEDIA_ATTACHMENT_DELETED, url => deleted.push(url));
        const fetch = window.fetch.bind(window);
        window.fetch = async (input, init) => {
            const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
            if (url.pathname !== '/api/images/delete') return fetch(input, init);
            const { path } = JSON.parse(init.body);
            requests.push(path);
            const pending = heldDelete && (!heldDelete.path || heldDelete.path === path) ? heldDelete : undefined;
            let response;
            if (pending) {
                heldDelete = undefined;
                pending.started.resolve(path);
                try {
                    response = await pending.reply.promise;
                } finally {
                    gates.delete(pending);
                }
            } else {
                response = new window.Response(files.has(path) ? '{}' : 'Media not found', {
                    status: files.has(path) ? 200 : 404,
                });
            }
            if (response.ok) files.delete(path);
            return response;
        };
        const invoke = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (command, args, options) => {
            if (command === 'finish_chat_commit' && heldSave) {
                const pending = heldSave;
                heldSave = undefined;
                pending.started.resolve();
                try {
                    await pending.reply.promise;
                } finally {
                    gates.delete(pending);
                }
            }
            return invoke(command, args, options);
        };
        return {
            runtime, window, main, Popup, POPUP_RESULT, files, requests, deleted, notices, errors,
            get message() { return main.chat[0]; },
            persistedMedia(fileName = 'review-chat') {
                return JSON.parse(runtime.fixture.chatFiles.get(fileName).split('\n')[1]).extra.media;
            },
            async reset() {
                await main.selectCharacterById(0, { chatFile: 'review-chat' });
                const media = URLS.map(url => ({ type: 'image', url }));
                main.chat[0].extra = { media, media_index: 2, media_display: 'list' };
                main.appendMediaToMessage(main.chat[0], window.jQuery('#chat .mes[mesid="0"]'));
                files.clear();
                for (const url of [...URLS, OTHER_URL]) files.set(url, 'SYNTHETIC IMAGE BYTES');
                requests.length = deleted.length = notices.length = 0;
                await main.saveChatConditional();
            },
            holdDelete(path) {
                const pending = { path, started: Promise.withResolvers(), reply: Promise.withResolvers() };
                heldDelete = pending;
                gates.add(pending);
                return pending;
            },
            holdSave() {
                const pending = { started: Promise.withResolvers(), reply: Promise.withResolvers() };
                heldSave = pending;
                gates.add(pending);
                return pending;
            },
            async startDelete(index = 0) {
                const button = window.document.querySelector(
                    `#chat .mes[mesid="0"] .mes_media_container[data-index="${index}"] .mes_media_delete`,
                );
                assert.ok(button, 'The actual message media deletion button must be rendered');
                const event = window.jQuery.Event('click');
                window.jQuery(button).trigger(event);
                const operation = event.result;
                const outcome = operation.then(value => ({ value }), error => ({ error }));
                const find = () => Popup.util.popups.find(popup => popup.type === POPUP_TYPE.CONFIRM && popup.dlg.isConnected);
                let confirmation = find();
                if (!confirmation) {
                    confirmation = await Promise.race([new Promise(resolve => {
                        const observer = new window.MutationObserver(() => {
                            const popup = find();
                            if (popup) { observer.disconnect(); resolve(popup); }
                        });
                        observer.observe(window.document.body, { childList: true, subtree: true });
                    }), failed]);
                }
                return { operation, outcome, confirmation };
            },
            async openOtherChat() {
                runtime.fixture.chatFiles.set('other-media-chat', [
                    { user_name: 'User', character_name: 'Review', chat_metadata: { integrity: 'other-media-integrity' } },
                    { name: 'Review', is_user: false, is_system: false, mes: 'A separate chat.',
                        send_date: '2026-11-27T00:00:00Z', extra: { media: [{ type: 'image', url: OTHER_URL }] } },
                ].map(record => JSON.stringify(record)).join('\n'));
                await main.selectCharacterById(0, { chatFile: 'other-media-chat' });
                assert.equal(main.getCurrentChatId(), 'other-media-chat');
            },
            async close() {
                for (const gate of gates) gate.reply.resolve(new window.Response('Fixture closing', { status: 500 }));
                for (const popup of [...Popup.util.popups].reverse()) {
                    if (popup.dlg.isConnected) await popup.completeNegative();
                }
                await window.happyDOM.close();
            },
        };
    } catch (error) {
        await window.happyDOM.close();
        throw error;
    }
}

describe('chat media deletion confirms its original target', () => {
    let fixture;
    before(async () => { fixture = await createMediaFixture(); });
    beforeEach(async () => { await fixture.reset(); });
    after(async () => { await fixture?.close(); });

    test('switching chats during confirmation preserves both chats and their media files', async () => {
        const original = fixture.message;
        const pending = await fixture.startDelete();
        await fixture.openOtherChat();
        const other = JSON.stringify(fixture.message);
        await pending.confirmation.completeAffirmative();
        const outcome = await pending.outcome;
        assert.equal(outcome.error, undefined, 'The actual button owns the stale-target explanation');
        assert.equal(JSON.stringify(fixture.message), other);
        assert.deepEqual(mediaUrls(original), URLS);
        assert.deepEqual(fixture.persistedMedia().map(media => media.url), URLS);
        assert.deepEqual(fixture.persistedMedia('other-media-chat').map(media => media.url), [OTHER_URL]);
        assert.deepEqual(fixture.requests, []);
        assert.equal(fixture.files.has(OTHER_URL), true);
        assert.equal(fixture.notices.length, 1);
        assert.deepEqual(fixture.errors, []);
    });

    test('failed image deletion keeps the message reference and can retry the same button', async () => {
        const deletion = fixture.holdDelete();
        const pending = await fixture.startDelete();
        await pending.confirmation.completeAffirmative();
        await deletion.started.promise;
        const during = mediaUrls(fixture.message);
        deletion.reply.resolve(new fixture.window.Response('Synthetic image deletion failed', { status: 500 }));
        const outcome = await pending.outcome;
        assert.equal(outcome.error, undefined);
        assert.deepEqual(during, URLS, 'Unconfirmed file deletion must not remove a media reference');
        assert.deepEqual(mediaUrls(fixture.message), URLS);
        assert.deepEqual(fixture.persistedMedia().map(media => media.url), URLS);
        assert.equal(fixture.files.has(FIRST_URL), true);
        assert.deepEqual(fixture.deleted, []);
        assert.equal(fixture.notices.length, 1);
        assert.ok(fixture.notices[0].join(' ').includes('Synthetic image deletion failed'));

        const retry = await fixture.startDelete();
        await retry.confirmation.completeAffirmative();
        assert.equal((await retry.outcome).error, undefined);
        assert.deepEqual(mediaUrls(fixture.message), [SECOND_URL, THIRD_URL]);
        assert.deepEqual(fixture.persistedMedia().map(media => media.url), [SECOND_URL, THIRD_URL]);
        assert.equal(fixture.files.has(FIRST_URL), false);
        assert.deepEqual(fixture.deleted, [FIRST_URL]);
        assert.equal(fixture.notices.length, 1);
        assert.deepEqual(fixture.errors, []);
    });

    test('a replacement message during confirmation cannot become the deletion target', async () => {
        const original = fixture.message;
        const pending = await fixture.startDelete();
        const replacement = { ...original, extra: { media: [{ type: 'image', url: OTHER_URL }] } };
        fixture.main.replaceChatContents([replacement]);
        await pending.confirmation.completeAffirmative();
        assert.equal((await pending.outcome).error, undefined);
        assert.equal(fixture.message, replacement);
        assert.deepEqual(mediaUrls(replacement), [OTHER_URL]);
        assert.deepEqual(mediaUrls(original), URLS);
        assert.deepEqual(fixture.requests, []);
        assert.equal(fixture.notices.length, 1);
        assert.deepEqual(fixture.errors, []);
    });

    test('changing the selected media URL during confirmation does not delete the replacement file', async () => {
        const pending = await fixture.startDelete();
        fixture.message.extra.media[0].url = OTHER_URL;
        await pending.confirmation.completeAffirmative();
        assert.equal((await pending.outcome).error, undefined);
        assert.deepEqual(mediaUrls(fixture.message), [OTHER_URL, SECOND_URL, THIRD_URL]);
        assert.deepEqual(fixture.requests, []);
        assert.equal(fixture.files.has(FIRST_URL), true);
        assert.equal(fixture.files.has(OTHER_URL), true);
        assert.equal(fixture.notices.length, 1);
        assert.deepEqual(fixture.errors, []);
    });

    test('a chat switch during file deletion reports the completed file without changing either message', async () => {
        const original = fixture.message;
        const deletion = fixture.holdDelete();
        const pending = await fixture.startDelete();
        await pending.confirmation.completeAffirmative();
        await deletion.started.promise;
        await fixture.openOtherChat();
        const other = JSON.stringify(fixture.message);
        deletion.reply.resolve(new fixture.window.Response('{}'));
        assert.equal((await pending.outcome).error, undefined);
        assert.equal(JSON.stringify(fixture.message), other);
        assert.deepEqual(mediaUrls(original), URLS);
        assert.deepEqual(fixture.persistedMedia().map(media => media.url), URLS);
        assert.deepEqual(fixture.persistedMedia('other-media-chat').map(media => media.url), [OTHER_URL]);
        assert.equal(fixture.files.has(FIRST_URL), false);
        assert.equal(fixture.files.has(OTHER_URL), true);
        assert.deepEqual(fixture.deleted, [FIRST_URL]);
        assert.equal(fixture.notices.length, 1);
        assert.ok(fixture.notices[0].join(' ').includes(FIRST_URL));
        assert.deepEqual(fixture.errors, []);
    });

    test('removing an earlier picture preserves the selected picture after reload', async () => {
        const pending = await fixture.startDelete();
        await pending.confirmation.completeAffirmative();
        assert.equal((await pending.outcome).error, undefined);
        await fixture.main.reloadCurrentChat();
        assert.deepEqual(mediaUrls(fixture.message), [SECOND_URL, THIRD_URL]);
        const index = fixture.main.getMediaIndex(fixture.message);
        assert.equal(fixture.message.extra.media[index].url, THIRD_URL);
        assert.deepEqual(fixture.deleted, [FIRST_URL]);
        assert.deepEqual(fixture.notices, []);
        assert.deepEqual(fixture.errors, []);
    });

    test('removing only a message reference leaves the file and deletion events untouched', async () => {
        const pending = await fixture.startDelete();
        pending.confirmation.dlg.querySelector('#delete_media_files_checkbox').checked = false;
        await pending.confirmation.completeAffirmative();
        assert.equal((await pending.outcome).error, undefined);
        await fixture.main.reloadCurrentChat();
        assert.deepEqual(mediaUrls(fixture.message), [SECOND_URL, THIRD_URL]);
        assert.deepEqual(fixture.requests, []);
        assert.deepEqual(fixture.deleted, []);
        assert.equal(fixture.files.has(FIRST_URL), true);
        assert.deepEqual(fixture.notices, []);
        assert.deepEqual(fixture.errors, []);
    });

    test('delete-all preserves failed and unprocessed images and can retry the remaining list', async () => {
        const deletion = fixture.holdDelete(SECOND_URL);
        const pending = await fixture.startDelete();
        await pending.confirmation.complete(fixture.POPUP_RESULT.CUSTOM1);
        await deletion.started.promise;
        deletion.reply.resolve(new fixture.window.Response('Synthetic second image deletion failed', { status: 500 }));
        assert.equal((await pending.outcome).error, undefined);
        assert.deepEqual(mediaUrls(fixture.message), [SECOND_URL, THIRD_URL]);
        assert.deepEqual(fixture.persistedMedia().map(media => media.url), [SECOND_URL, THIRD_URL]);
        assert.equal(fixture.files.has(FIRST_URL), false);
        assert.equal(fixture.files.has(SECOND_URL), true);
        assert.equal(fixture.files.has(THIRD_URL), true);
        assert.deepEqual(fixture.requests, [FIRST_URL, SECOND_URL]);
        assert.deepEqual(fixture.deleted, [FIRST_URL]);
        assert.equal(fixture.notices.length, 1);
        assert.ok(fixture.notices[0].join(' ').includes('Synthetic second image deletion failed'));

        const retry = await fixture.startDelete();
        await retry.confirmation.complete(fixture.POPUP_RESULT.CUSTOM1);
        assert.equal((await retry.outcome).error, undefined);
        await fixture.main.reloadCurrentChat();
        assert.deepEqual(mediaUrls(fixture.message), []);
        assert.deepEqual(fixture.persistedMedia() ?? [], []);
        assert.deepEqual(fixture.deleted, URLS);
        assert.equal(fixture.files.has(SECOND_URL), false);
        assert.equal(fixture.files.has(THIRD_URL), false);
        assert.equal(fixture.notices.length, 1);
        assert.deepEqual(fixture.errors, []);
    });

    test('delete-all saves confirmed progress before the next pending file request', async () => {
        const deletion = fixture.holdDelete(SECOND_URL);
        const pending = await fixture.startDelete();
        await pending.confirmation.complete(fixture.POPUP_RESULT.CUSTOM1);
        await deletion.started.promise;
        const savedDuringRequest = fixture.persistedMedia().map(media => media.url);
        await fixture.openOtherChat();
        deletion.reply.resolve(new fixture.window.Response('{}'));
        assert.equal((await pending.outcome).error, undefined);
        assert.deepEqual(savedDuringRequest, [SECOND_URL, THIRD_URL]);
        assert.deepEqual(fixture.persistedMedia().map(media => media.url), [SECOND_URL, THIRD_URL]);
        assert.deepEqual(mediaUrls(fixture.message), [OTHER_URL]);
        assert.deepEqual(fixture.persistedMedia('other-media-chat').map(media => media.url), [OTHER_URL]);
        assert.deepEqual(fixture.requests, [FIRST_URL, SECOND_URL]);
        assert.deepEqual(fixture.deleted, [FIRST_URL, SECOND_URL]);
        assert.equal(fixture.files.has(THIRD_URL), true);
        assert.equal(fixture.notices.length, 1);
        assert.ok(fixture.notices[0].join(' ').includes(SECOND_URL));
        assert.deepEqual(fixture.errors, []);
    });

    test('delete-all stops on a chat save failure before deleting remaining files', async () => {
        const save = fixture.holdSave();
        const pending = await fixture.startDelete();
        await pending.confirmation.complete(fixture.POPUP_RESULT.CUSTOM1);
        await save.started.promise;
        save.reply.reject(new Error('Synthetic media reference save failed'));
        const outcome = await pending.outcome;
        assert.ok(outcome.error, 'The original writer must propagate its failure');
        assert.deepEqual(fixture.requests, [FIRST_URL]);
        assert.deepEqual(fixture.deleted, [FIRST_URL]);
        assert.equal(fixture.files.has(SECOND_URL), true);
        assert.equal(fixture.files.has(THIRD_URL), true);
        assert.deepEqual(mediaUrls(fixture.message), [SECOND_URL, THIRD_URL]);
        assert.equal(fixture.notices.length, 1, 'The original chat writer owns the failure notice');
        assert.deepEqual(fixture.errors, []);
    });

    test('delete-all completes a list with repeated physical media URLs', async () => {
        fixture.message.extra.media = [
            { type: 'image', url: FIRST_URL, title: 'First presentation' },
            { type: 'image', url: FIRST_URL, title: 'Repeated presentation' },
            { type: 'image', url: SECOND_URL },
        ];
        await fixture.main.saveChatConditional();
        await fixture.main.reloadCurrentChat();
        assert.deepEqual(mediaUrls(fixture.message), [FIRST_URL, FIRST_URL, SECOND_URL]);
        const pending = await fixture.startDelete();
        await pending.confirmation.complete(fixture.POPUP_RESULT.CUSTOM1);
        assert.equal((await pending.outcome).error, undefined);
        await fixture.main.reloadCurrentChat();
        assert.deepEqual(mediaUrls(fixture.message), []);
        assert.deepEqual(fixture.persistedMedia() ?? [], []);
        assert.deepEqual(fixture.requests, [FIRST_URL, SECOND_URL]);
        assert.deepEqual(fixture.deleted, [FIRST_URL, SECOND_URL]);
        assert.equal(fixture.files.has(FIRST_URL), false);
        assert.equal(fixture.files.has(SECOND_URL), false);
        assert.equal(fixture.files.has(THIRD_URL), true);
        assert.deepEqual(fixture.notices, []);
        assert.deepEqual(fixture.errors, []);
    });

    test('the public media deletion boolean honors silent HTTP and transport failures', async () => {
        const { namespace: chats } = fixture.runtime.getModule('scripts/chats.js');
        for (const transport of [false, true]) {
            const deletion = fixture.holdDelete();
            const pending = chats.deleteMediaFromServer(FIRST_URL, true);
            await deletion.started.promise;
            if (transport) deletion.reply.reject(new TypeError('Synthetic media deletion transport failed'));
            else deletion.reply.resolve(new fixture.window.Response('Synthetic media deletion failed', { status: 500 }));
            assert.equal(await pending, false);
            assert.equal(fixture.files.has(FIRST_URL), true);
            assert.deepEqual(fixture.notices, []);
            assert.deepEqual(fixture.deleted, []);
        }
        assert.deepEqual(fixture.errors, []);
    });
});
