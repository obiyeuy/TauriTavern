import assert from 'node:assert/strict';
import test from 'node:test';
import { createBrowserRuntime, captureBrowserErrors } from './runtime.mjs';

test('diagnostic export requires an explicit content choice and cancellation exports nothing', async context => {
    const { window, load, getModule, startHost } = await createBrowserRuntime();
    context.after(() => window.happyDOM.close());
    const exports = [];
    let invocation;
    const invoke = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async (command, args, options) => {
        if (command === 'devlog_export_bundle') {
            exports.push(args);
            invocation?.resolve();
            return { delivered: true };
        }
        return invoke(command, args, options);
    };
    const { failed } = captureBrowserErrors(window);
    await startHost();
    await load('script.js');
    const { eventSource, event_types } = getModule('scripts/events.js').namespace;
    const ready = new Promise(resolve => eventSource.once(event_types.APP_READY, resolve));
    window.jQuery.holdReady(false);
    await Promise.race([ready, failed]);
    const exportButton = window.document.getElementById('tauritavern_export_debug_bundle');
    assert.ok(exportButton, 'The real version panel exposes diagnostic export');
    const { Popup, POPUP_RESULT } = getModule('scripts/popup.js').namespace;
    for (const choice of ['cancel', 'technical', 'detailed']) {
        const shown = Promise.withResolvers();
        invocation = Promise.withResolvers();
        const finished = Promise.withResolvers();
        const observer = new window.MutationObserver(() => {
            if (!exportButton.disabled) finished.resolve();
        });
        observer.observe(exportButton, { attributes: true, attributeFilter: ['disabled'] });
        const show = Popup.prototype.show;
        let popup;
        Popup.prototype.show = function (...args) {
            const result = show.apply(this, args);
            popup = this;
            shown.resolve();
            return result;
        };
        try {
            exportButton.click();
            await shown.promise;
            const checkbox = popup.content.querySelector('input[type="checkbox"]');
            assert.ok(checkbox, 'The actual report dialog presents a content choice');
            assert.equal(checkbox.checked, false, 'Private content is never selected by default');
            if (choice === 'detailed') checkbox.checked = true;
            await popup.complete(choice === 'cancel' ? POPUP_RESULT.CANCELLED : POPUP_RESULT.AFFIRMATIVE);
            if (choice !== 'cancel') {
                await invocation.promise;
                await finished.promise;
            }
        } finally {
            Popup.prototype.show = show;
            observer.disconnect();
        }
        assert.equal(exports.length, choice === 'cancel' ? 0 : choice === 'technical' ? 1 : 2);
    }
    assert.equal(exports[0].include_content, false);
    assert.equal(exports[1].include_content, true);
});
