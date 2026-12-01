import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureBrowserErrors, createBrowserRuntime } from './runtime.mjs';
import { HOSTS } from '../helpers/host-identity.mjs';

const sourceHint = 'Source extension hint';
const addonHint = 'Localized extension hint';
const catalogues = new Map(['zh-cn', 'zh-tw', 'fr-fr'].map(id => [
    id, JSON.parse(readFileSync(new URL(`../../src/locales/${id}.json`, import.meta.url), 'utf8')),
]));

const cases = [
    { name: 'an existing Chinese locale', requested: 'zh-CN', catalogue: 'zh-cn' },
    { name: 'a simplified Chinese script tag', requested: 'zh-Hans-CN', catalogue: 'zh-cn' },
    { name: 'a simplified Chinese region tag', requested: 'zh-Hans-SG', catalogue: 'zh-cn' },
    { name: 'a saved traditional Chinese region tag', requested: 'zh-Hant-HK', catalogue: 'zh-tw', saved: true },
    { name: 'the source English locale', requested: 'en-US', catalogue: 'en' },
    { name: 'a French base-language tag', requested: 'fr', catalogue: 'fr-fr' },
    { name: 'an unavailable Chinese writing script', requested: 'zh-Latn', catalogue: null },
    { name: 'an invalid saved language tag', requested: 'zh_CN', catalogue: null, saved: true },
];

for (const scenario of cases) {
    test(`locale initialization applies ${scenario.name} without changing its preference`, async t => {
        const runtime = await createBrowserRuntime({ identity: HOSTS.android });
        const { window, startHost, load, getModule } = runtime;
        t.after(() => window.happyDOM.close());
        Object.defineProperty(window.navigator, 'language', {
            configurable: true, value: scenario.saved ? 'en-US' : scenario.requested,
        });
        if (scenario.saved) window.localStorage.setItem('language', scenario.requested);
        else window.localStorage.removeItem('language');
        const requests = [];
        const fetch = window.fetch.bind(window);
        window.fetch = async (input, init) => {
            const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
            const response = await fetch(input, init);
            if (url.pathname.startsWith('/locales/')) requests.push({ path: url.pathname, status: response.status });
            return response;
        };
        await startHost();
        await load('script.js');
        const locale = getModule('scripts/i18n.js').namespace;
        const context = getModule('scripts/st-context.js').namespace.getContext();
        const label = window.document.getElementById('api_key_openai_label');
        const hint = window.document.getElementById('api_key_openai_description');
        assert.ok(label && hint, 'The actual API connection form must provide its localized label and hint');
        const key = hint.getAttribute('data-i18n');
        const originalHint = hint.textContent.trim();
        const originalLabel = label.textContent.trim();
        const labelKey = label.getAttribute('data-i18n');
        const markup = `<main>${label.outerHTML}${hint.outerHTML}</main>`;
        await locale.initLocales();

        // Use the public fragment path: happy-dom's document branding differs from a browser.
        const localized = window.document.createElement('template');
        localized.innerHTML = locale.applyLocale(markup);
        const translations = catalogues.get(scenario.catalogue);
        assert.equal(localized.content.querySelector('#api_key_openai_description').textContent.trim(),
            translations?.[key] ?? originalHint);
        assert.equal(localized.content.querySelector('#api_key_openai_label').textContent.trim(),
            translations?.[labelKey] ?? originalLabel);
        if (translations) {
            assert.ok(requests.some(request => request.path === `/locales/${scenario.catalogue}.json` && request.status === 200),
                'Initialization must load the available catalogue rather than a nonexistent region-tag file');
        }
        assert.equal(context.getCurrentLocale(), scenario.requested.toLowerCase());
        assert.equal(window.localStorage.getItem('language'), scenario.saved ? scenario.requested : null);
        if (scenario.saved && scenario.catalogue) {
            assert.equal(window.jQuery('#ui_language_select').val(), scenario.catalogue);
        }

        context.addLocaleData(scenario.catalogue ?? 'zh-cn', { locale_catalog_fixture_hint: addonHint });
        const addon = window.document.createElement('template');
        addon.innerHTML = locale.applyLocale(`<span data-i18n="locale_catalog_fixture_hint">${sourceHint}</span>`);
        assert.equal(addon.content.querySelector('span').textContent, scenario.catalogue ? addonHint : sourceHint,
            'Additional text belongs only to the selected catalogue; unavailable scripts must not accept another script');
    });
}

for (const scenario of [
    { requested: 'fr-BE', keys: { fr: 'french.json' }, chosen: 'french.json' },
    { requested: 'zh-Hant-HK', keys: { 'zh-cn': 'simplified.json', 'zh-tw': 'traditional.json' }, chosen: 'traditional.json' },
    { requested: 'xx-YY', keys: { 'zh-cn': 'simplified.json' }, chosen: 'default.json' },
]) {
    test(`extension locale activation selects its own catalogue for ${scenario.requested}`, async t => {
        const runtime = await createBrowserRuntime({ identity: HOSTS.android });
        const { window, startHost, load, getModule } = runtime;
        t.after(() => window.happyDOM.close());
        const { failed } = captureBrowserErrors(window);
        Object.defineProperty(window.navigator, 'language', { configurable: true, value: scenario.requested });
        window.localStorage.removeItem('language');
        const prefix = '/scripts/extensions/third-party/web-host-fixture/';
        const requestedFiles = [];
        const fetch = window.fetch.bind(window);
        window.fetch = async (input, init) => {
            const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
            if (url.pathname.startsWith(`${prefix}locale-fixture/`)) {
                const filename = url.pathname.slice(`${prefix}locale-fixture/`.length);
                requestedFiles.push(filename);
                return new window.Response(JSON.stringify({ extension_locale_fixture_hint: filename }));
            }
            const response = await fetch(input, init);
            if (url.pathname === `${prefix}manifest.json`) {
                const manifest = await response.json();
                const i18n = Object.fromEntries(Object.entries({
                    ...scenario.keys, default: 'default.json',
                }).map(([locale, filename]) => [locale, `locale-fixture/${filename}`]));
                return new window.Response(JSON.stringify({ ...manifest, i18n }));
            }
            return response;
        };
        await startHost();
        await load('script.js');
        const { eventSource, event_types } = getModule('scripts/events.js').namespace;
        const ready = new Promise(resolve => eventSource.once(event_types.EXTENSION_SETTINGS_LOADED, resolve));
        window.jQuery.holdReady(false);
        await Promise.race([ready, failed]);
        assert.deepEqual(requestedFiles, [scenario.chosen],
            'Extension activation must select from its own catalogue IDs before applying its default');
        const locale = getModule('scripts/i18n.js').namespace;
        const localized = window.document.createElement('template');
        localized.innerHTML = locale.applyLocale('<span data-i18n="extension_locale_fixture_hint">Source extension text</span>');
        assert.equal(localized.content.querySelector('span').textContent, scenario.chosen);
        assert.equal(locale.getCurrentLocale(), scenario.requested.toLowerCase());
        const { getExtensionResourceUrl } = getModule('scripts/extensions/runtime/resource-paths.js').namespace;
        assert.equal(getExtensionResourceUrl('third-party/web-host-fixture', 'locales/${locale}.json'),
            `${prefix}locales/${scenario.requested.toLowerCase()}.json`);
    });
}
