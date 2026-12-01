import assert from 'node:assert/strict';
import test from 'node:test';
import { createBrowserRuntime, captureBrowserErrors, createPaginationWaiter } from './runtime.mjs';
import { HOSTS } from '../helpers/host-identity.mjs';

function waitFor(window, find) {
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

test('character groups share saved tags, retain empty groups, and deletion keeps cards and chats', async context => {
    const { window, fixture, load, getModule, startHost } = await createBrowserRuntime({ identity: HOSTS.android });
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
    const tags = getModule('scripts/tags.js').namespace;
    const { Popup } = getModule('scripts/popup.js').namespace;
    main.characters.push({ ...main.characters[0], name: 'Second character', avatar: 'second.png' });
    const render = createPaginationWaiter(window);
    await render(() => main.printCharacters(true));
    const originalChats = [...fixture.chatFiles];
    const management = tags.onViewTagsListClick({ foldersOnly: true });
    const manager = await waitFor(window, () => Popup.util.popups.find(popup => popup.content.querySelector('[data-character-groups]')));
    manager.content.querySelector('.tag_view_create').click();
    const group = tags.tags.find(tag => tag.folder_type === 'OPEN');
    assert.ok(group);
    const input = manager.content.querySelector('input.tag_view_name');
    input.value = 'Story A';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(group.name, 'Story A');
    await render(() => main.printCharacters(true));
    assert.ok([...window.document.querySelector('#tt-character-group').options].some(option => option.value === group.id));
    await render(() => tags.selectCharacterGroup(group.id));
    assert.equal(window.document.querySelectorAll('#rm_print_characters_block .character_select').length, 0, 'An empty group must not silently show every character');
    assert.equal(window.document.querySelector('#tt-character-group').value, group.id);
    manager.content.querySelector('.tag_group_members').click();
    const members = await waitFor(window, () => Popup.util.popups.find(popup => popup.content.querySelector('.tt-group-members')));
    const check = members.content.querySelector('input[type="checkbox"][value="Review.png"]');
    check.checked = true;
    const search = members.content.querySelector('input[type="search"]');
    search.value = 'Second';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    await members.completeAffirmative();
    assert.ok(tags.tag_map['Review.png'].includes(group.id), 'Searching members does not discard a hidden checked choice');
    assert.equal(tags.removeTagFromEntity({ id: 'not-a-member' }, 'Review.png'), false);
    assert.ok(tags.tag_map['Review.png'].includes(group.id), 'Removing a missing membership must not remove the last real group');
    await render(() => main.printCharacters(true));
    assert.equal(window.document.querySelectorAll('#rm_print_characters_block .character_select').length, 1);
    assert.equal(window.document.getElementById('tt-chat-title').textContent, 'Story A');
    assert.equal(shell.back(), true);
    await render(() => main.printCharacters(true));
    assert.equal(window.document.querySelectorAll('#rm_print_characters_block .character_select').length, 2);
    await manager.completeAffirmative();
    await management;
    const payload = JSON.parse((await fixture.backend.handle({ method: 'POST', url: '/api/settings/get', body: '{}' })).body);
    const saved = JSON.parse(payload.settings);
    assert.equal(saved.tags.find(tag => tag.id === group.id).name, 'Story A');
    assert.ok(saved.tag_map['Review.png'].includes(group.id));
    const reopened = tags.onViewTagsListClick({ foldersOnly: true });
    const next = await waitFor(window, () => Popup.util.popups.find(popup => popup.content.querySelector('[data-character-groups]')));
    next.content.querySelector('.tag_delete').click();
    const confirm = await waitFor(window, () => Popup.util.popups.find(popup => popup !== next));
    await confirm.completeAffirmative();
    await waitFor(window, () => !tags.tags.some(tag => tag.id === group.id));
    assert.equal(main.characters.length, 2);
    assert.deepEqual([...fixture.chatFiles], originalChats);
    assert.equal(tags.tag_map['Review.png'].includes(group.id), false);
    await next.completeAffirmative();
    await reopened;
});
