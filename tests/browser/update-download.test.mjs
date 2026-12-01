import assert from 'node:assert/strict';
import test from 'node:test';
import { createBrowserRuntime, captureBrowserErrors } from './runtime.mjs';
import { HOSTS } from '../helpers/host-identity.mjs';

test('startup asks before downloading the published Android APK and manual checking can ask again', async context => {
    const { window, load, getModule, startHost } = await createBrowserRuntime({ identity: HOSTS.android });
    context.after(() => window.happyDOM.close());
    const direct = 'https://github.com/test/Test/releases/download/v2.4.4/TauriTavern-2.4.4-android-arm64-v8a.apk';
    const result = { has_update: true, channel: 'stable', current_version: '2.4.3', release_token: 'stable:v2.4.4',
        latest_release: { version: '2.4.4', name: '2.4.4', tag_name: 'v2.4.4', body: 'Release notes',
            html_url: 'https://github.com/test/Test/releases/tag/v2.4.4', assets: [
                { name: 'TauriTavern-2.4.4-windows-x64.zip', browser_download_url: 'https://github.com/test/wrong.zip', size: 2 },
                { name: 'TauriTavern-2.4.4-android-arm64-v8a.apk', browser_download_url: direct, size: 100000000 },
            ] } };
    const downloads = [];
    const invoked = Promise.withResolvers();
    const invoke = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async (command, args, options) => {
        if (command === 'check_for_update') return structuredClone(result);
        if (command === 'plugin:opener|open_url') { downloads.push(args.url); invoked.resolve(); return; }
        return invoke(command, args, options);
    };
    const { failed } = captureBrowserErrors(window);
    await startHost();
    await load('script.js');
    const { Popup } = getModule('scripts/popup.js').namespace;
    const original = Popup.prototype.show;
    let showNext = Promise.withResolvers();
    Popup.prototype.show = function (...args) {
        const pending = original.apply(this, args);
        if (this.content.querySelector('.ttv-update-popup')) showNext.resolve(this);
        return pending;
    };
    context.after(() => { Popup.prototype.show = original; });
    window.jQuery.holdReady(false);
    const startup = await Promise.race([showNext.promise, failed]);
    assert.equal(downloads.length, 0, 'Discovering an update does not start a download without consent');
    await startup.completeCancelled();
    assert.equal(downloads.length, 0);
    const button = window.document.getElementById('tauritavern_check_update');
    showNext = Promise.withResolvers();
    button.click();
    const manual = await Promise.race([showNext.promise, failed]);
    await manual.completeAffirmative();
    await invoked.promise;
    assert.deepEqual(downloads, [direct], 'The APK asset is opened directly, not the release page or another platform asset');
});
