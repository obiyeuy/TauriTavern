import assert from 'node:assert/strict';
import test from 'node:test';
import { createBrowserRuntime, captureBrowserErrors } from './runtime.mjs';
import { HOSTS } from '../helpers/host-identity.mjs';

function until(window, find) {
    const found = find();
    if (found) return Promise.resolve(found);
    return new Promise(resolve => {
        const observer = new window.MutationObserver(() => {
            const result = find();
            if (result) { observer.disconnect(); resolve(result); }
        });
        observer.observe(window.document.body, { childList: true, subtree: true, attributes: true });
    });
}

test('collapsed mobile actions retain native editing, reply switching, extension handlers and Back', async context => {
    const { window, load, getModule, startHost } = await createBrowserRuntime({ identity: HOSTS.android });
    context.after(() => window.happyDOM.close());
    const { failed } = captureBrowserErrors(window);
    await startHost();
    const main = (await load('script.js')).namespace;
    const { eventSource, event_types } = getModule('scripts/events.js').namespace;
    const ready = new Promise(resolve => eventSource.once(event_types.APP_READY, resolve));
    window.jQuery.holdReady(false);
    await Promise.race([ready, failed]);
    const shell = (await load('scripts/mobile-chat-shell-runtime.js')).namespace.installMobileChatShellRuntime();
    await shell.ready;
    await main.selectCharacterById(0);
    window.jQuery('#reduced_motion').prop('checked', true).trigger('input');
    window.jQuery('#expandMessageActions').prop('checked', true).trigger('input');
    const message = { name: 'Review', is_user: false, mes: 'Reply A', send_date: '2026-12-01T10:00:00Z',
        swipes: ['Reply A', 'Reply B'], swipe_id: 0, extra: {} };
    main.chat.push(message);
    main.addOneMessage(message);
    const root = () => window.document.querySelector(`#chat .mes[mesid="${main.chat.length - 1}"]`);
    const trigger = () => root().querySelector('.extraMesButtonsHint');
    const actions = () => root().querySelector('.extraMesButtons');
    assert.equal(trigger().getAttribute('aria-expanded'), 'false');
    trigger().click();
    assert.equal(actions().classList.contains('visible'), true);
    assert.equal(window.__TAURITAVERN_HANDLE_BACK__(), true);
    assert.equal(actions().classList.contains('visible'), false, 'Back closes the menu even with the desktop always-expanded preference');
    let called = 0;
    const extensionAction = window.document.createElement('button');
    extensionAction.className = 'mes_button';
    extensionAction.title = 'Extension action';
    extensionAction.addEventListener('click', () => called++);
    root().querySelector('.mes_buttons').append(extensionAction);
    trigger().click();
    assert.equal(actions().querySelector('details').open, false);
    actions().querySelector('summary').click();
    extensionAction.click();
    assert.equal(called, 1);
    assert.equal(actions().classList.contains('visible'), false);
    trigger().click();
    root().querySelector('.mes_edit').click();
    const editor = await until(window, () => root().querySelector('.edit_textarea'));
    assert.equal(editor.value, 'Reply A');
    editor.value = 'Edited reply';
    root().querySelector('.mes_edit_done').click();
    await until(window, () => !root().querySelector('.edit_textarea'));
    assert.equal(main.chat.at(-1).mes, 'Edited reply');
    await until(window, () => main.isSwipingAllowed() && main.isMessageSwipeable(main.chat.length - 1));
    trigger().click();
    root().querySelector('.swipe_right').click();
    await until(window, () => root().querySelector('.mes_text').textContent.includes('Reply B'));
    assert.equal(main.chat.at(-1).swipe_id, 1);
    assert.equal(main.chat.at(-1).mes, 'Reply B');
    await until(window, () => main.isSwipingAllowed());
    await main.saveChatConditional();
    trigger().click();
    await shell.navigate('roles');
    assert.equal(window.document.body.dataset.ttChatView, 'roles');
    assert.equal(actions().classList.contains('visible'), false, 'Leaving the chat closes the message menu');
});
