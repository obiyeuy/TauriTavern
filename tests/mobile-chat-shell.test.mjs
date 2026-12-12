import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { installMobileChatShell } from '../src/scripts/mobile-chat-shell.js';
import { renderSettingsPage } from '../src/scripts/mobile-settings-page.js';
import { connectionPage, formattingPage, generationPage, mobileSettingsPages, personaPage, worldInfoPage } from '../src/scripts/mobile-settings-schema.js';

async function expandGroups(root) {
    await Promise.all([...root.querySelectorAll('details:not([open])')].map(group => new Promise(resolve => {
        group.addEventListener('toggle', resolve, { once: true });
        group.open = true;
    })));
}

test('折叠配置按需构建，搜索只匹配说明，展开时读取原生最新值', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<input id="plain" value="first" aria-label="Reply prefix"><input id="key" type="password" value="private-key-value" aria-label="API Key">';
    const page = renderSettingsPage({ document, schema: { sections: [
        { title: 'Replies', collapsed: true, rows: [{ id: 'plain' }] },
        { title: 'Credentials', rows: [{ id: 'key' }] },
    ] } });
    context.after(() => page.dispose());
    document.body.append(page.element);
    const group = page.element.querySelector('details');
    assert.equal(group.querySelector('.tt-sp-row'), null);
    document.getElementById('plain').value = 'latest';
    const search = page.element.querySelector('.tt-sp-search input');
    search.value = 'prefix';
    search.dispatchEvent(new window.Event('input'));
    assert.equal(group.open, true);
    assert.match(group.textContent, /latest/);
    search.value = 'private-key-value';
    search.dispatchEvent(new window.Event('input'));
    assert.equal(page.element.querySelector('.tt-sp-search-empty').hidden, false, 'A stored credential cannot be discovered through search');
    search.value = '';
    search.dispatchEvent(new window.Event('input'));
    assert.equal(group.open, false, 'Clearing search restores the previous disclosure state');
    document.getElementById('plain').value = 'changed while closed';
    await expandGroups(page.element);
    assert.match(group.textContent, /changed while closed/);
});

test('列表原生节点被替换后重新绑定，保留展开状态并选择新节点', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<button id="persona">First</button>';
    const selected = [];
    const schema = { sections: () => [{ title: 'Personas', collapsed: true, rows: [{
        pick: document.getElementById('persona'), title: element => element.textContent,
    }] }] };
    const page = renderSettingsPage({ document, schema });
    context.after(() => page.dispose());
    document.body.append(page.element);
    await expandGroups(page.element);
    const replacement = document.createElement('button');
    replacement.id = 'persona';
    replacement.textContent = 'Replacement';
    replacement.addEventListener('click', () => selected.push('replacement'));
    document.getElementById('persona').replaceWith(replacement);
    page.refresh();
    assert.equal(page.element.querySelector('details').open, true);
    const row = page.element.querySelector('.tt-sp-pick');
    assert.match(row.textContent, /Replacement/);
    row.click();
    assert.deepEqual(selected, ['replacement']);
});

test('配置子页返回恢复搜索、滚动和入口焦点，仍写入原生控件', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<main id="sheld"><div id="chat"></div></main><input id="quick_continue" type="checkbox"><label for="quick_continue">Quick Continue</label>';
    const shell = installMobileChatShell({ document, settingsPages: mobileSettingsPages,
        getChat: () => ({ title: 'Chat', status: 'Ready' }), busy: () => '', closePanels() {},
        showCharacters: async () => {}, showHistory: async () => {}, showPanel: async () => {},
        notify() {}, subscribeChatChanged: () => () => {}, saveSettings: async () => {},
    });
    context.after(() => shell.dispose());
    await shell.ready;
    await shell.openPanel('user-settings-block', 'User Settings');
    const page = document.getElementById('tt-settings-page');
    const search = page.querySelector('.tt-sp-search input');
    search.value = 'Sending';
    search.dispatchEvent(new window.Event('input'));
    const link = page.querySelector('[data-tt-setting-key="page:preferences-input:"]');
    page.scrollTop = 140;
    link.focus();
    await shell.openPanel('preferences-input', 'Sending and editing');
    page.querySelector('[role="switch"]').click();
    assert.equal(document.getElementById('quick_continue').checked, true);
    const restoredFocus = new Promise(resolve => {
        const listener = event => {
            if (event.target.dataset.ttSettingKey !== 'page:preferences-input:') return;
            document.removeEventListener('focusin', listener);
            resolve();
        };
        document.addEventListener('focusin', listener);
    });
    shell.back();
    await restoredFocus;
    assert.equal(document.getElementById('tt-chat-title').textContent, 'User Settings');
    assert.equal(page.scrollTop, 140);
    assert.equal(page.querySelector('.tt-sp-search input').value, 'Sending');
    assert.equal(document.activeElement.dataset.ttSettingKey, 'page:preferences-input:');
});

async function fixture() {
    const window = new Window({ width: 375, height: 812 });
    const document = window.document;
    document.body.innerHTML = '<div id="top-settings-holder"></div><main id="sheld"><div id="chat"></div><form id="send_form"><textarea id="send_textarea"></textarea></form></main>';
    const calls = [];
    let busy = '';
    let title = '角色甲';
    let chatChanged;
    let panelFailed = false;
    let legacyEscapes = 0;
    document.addEventListener('keydown', event => { if (event.key === 'Escape') legacyEscapes++; });
    const shell = installMobileChatShell({
        document,
        getChat: () => ({ title, status: '连接就绪' }),
        busy: () => busy,
        closePanels: () => calls.push('close'),
        showCharacters: async () => calls.push('roles'),
        showHistory: async () => calls.push('history'),
        showPanel: async (id) => {
            if (id === 'bad' || id === 'retry' && !panelFailed) {
                panelFailed = true;
                throw Error('panel unavailable');
            }
            calls.push(id);
        },
        notify: text => calls.push(text),
        subscribeChatChanged: listener => { chatChanged = listener; return () => { chatChanged = undefined; }; },
    });
    await shell.ready;
    return { window, document, calls, shell, getLegacyEscapes: () => legacyEscapes, setBusy: value => { busy = value; }, changeChat: value => { title = value; chatChanged(); } };
}

test('角色入口与返回共用原生面板，选卡成功后回到聊天', async () => {
    const f = await fixture();
    assert.equal(f.document.body.dataset.ttChatView, 'roles');
    assert.equal(f.document.body.dataset.ttRootTab, 'true');
    assert.ok(f.calls.includes('roles'));
    assert.equal(f.document.querySelector('#tt-chat-tabs').hidden, false);
    assert.equal(f.shell.back(), false, 'The conversation list is the navigation root');
    const loaded = f.calls.filter(call => call === 'roles').length;
    f.document.querySelector('[data-tt-route="roles"]').click();
    assert.equal(f.calls.filter(call => call === 'roles').length, loaded, 'Tapping the current navigation destination does not fetch and render the same list again');
    f.changeChat('角色乙');
    assert.equal(f.document.body.dataset.ttChatView, 'chat');
    assert.equal(f.document.body.dataset.ttRootTab, 'false');
    assert.equal(f.document.querySelector('#tt-chat-tabs').hidden, true, 'Bottom tab bar hides inside active conversation');
    assert.match(f.document.querySelector('#tt-chat-title').textContent, /角色乙/);
    assert.equal(f.document.querySelector('#tt-chat-back').hidden, false);
    assert.equal(f.shell.back(), true);
    assert.equal(f.document.body.dataset.ttChatView, 'roles');
    assert.equal(f.document.body.dataset.ttRootTab, 'true');
    f.shell.dispose();
});

test('生成或保存中拒绝角色和历史跳转，避免丢失当前聊天', async () => {
    const f = await fixture();
    await f.shell.navigate('chat');
    f.calls.length = 0;
    for (const busy of ['正在生成，请先停止生成。', '正在保存，请稍候。']) {
        f.setBusy(busy);
        await f.shell.navigate('roles');
        await f.shell.navigate('history');
    }
    assert.ok(!f.calls.includes('roles'));
    assert.ok(!f.calls.includes('history'));
    assert.equal(f.document.body.dataset.ttChatView, 'chat');
    f.shell.dispose();
});

test('四栏底导按语义聚合模型、工坊与设置，并提供稳定返回路径', async () => {
    const f = await fixture();
    await f.shell.navigate('library');
    assert.equal(f.document.querySelector('#tt-library-panel').hidden, false);
    assert.ok(f.document.querySelector('#tt-library-panel [data-tt-panel="WorldInfo"]'));
    assert.ok(f.document.querySelector('#tt-library-panel [data-tt-panel="rm_extensions_block"]'));
    await f.shell.navigate('ai');
    assert.equal(f.document.querySelector('#tt-ai-panel').hidden, false);
    assert.ok(f.document.querySelector('#tt-ai-panel [data-tt-panel="left-nav-panel"]'));
    await f.shell.navigate('more');
    assert.equal(f.document.querySelector('#tt-more-panel').hidden, false);
    const search = f.document.querySelector('#tt-settings-search input');
    search.value = 'User Settings';
    search.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    assert.equal(f.document.querySelector('#tt-more-panel [data-tt-panel="user-settings-block"]').hidden, false);
    search.value = 'no such setting';
    search.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    assert.equal(f.document.querySelector('#tt-settings-empty').hidden, false);
    search.value = '';
    search.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    await f.shell.openPanel('WorldInfo', '世界书');
    assert.equal(f.document.body.dataset.ttChatView, 'panel');
    await f.shell.back();
    assert.equal(f.document.body.dataset.ttChatView, 'more');
    await f.shell.back();
    assert.equal(f.document.body.dataset.ttChatView, 'roles');
    f.shell.dispose();
});

test('底部导航与设置中心提供四栏路由、当前会话恢复和三态外观切换', async () => {
    const f = await fixture();
    const tabs = f.document.querySelector('#tt-chat-tabs');
    assert.equal(tabs.querySelectorAll('.tt-nav-routes button').length, 4);
    assert.equal(tabs.querySelector('[data-tt-route="history"]'), null, 'History belongs to the chat menu, not the tab bar');
    await f.shell.navigate('more');
    const nightBtn = f.document.querySelector('[data-tt-scheme="night"]');
    const oledBtn = f.document.querySelector('[data-tt-scheme="oled"]');
    const dayBtn = f.document.querySelector('[data-tt-scheme="day"]');
    nightBtn.click();
    assert.equal(f.document.body.dataset.ttColorScheme, 'night');
    assert.equal(nightBtn.getAttribute('aria-checked'), 'true');
    oledBtn.click();
    assert.equal(f.document.body.dataset.ttColorScheme, 'oled');
    assert.equal(oledBtn.getAttribute('aria-checked'), 'true');
    dayBtn.click();
    assert.equal(f.document.body.dataset.ttColorScheme, 'day');
    assert.match(f.document.querySelector('#tt-nav-chat-name').textContent, /角色甲/);
    f.shell.dispose();
});

test('列表搜索收在顶栏，返回先退出搜索并清空原生筛选', async context => {
    const f = await fixture();
    context.after(async () => {
        f.shell.dispose();
        await f.window.happyDOM.close();
    });
    const field = f.document.createElement('input');
    field.id = 'character_search_bar';
    f.document.body.append(field);
    let inputs = 0;
    field.addEventListener('input', () => inputs++);
    const searchButton = f.document.querySelector('#tt-chat-search');
    assert.equal(f.document.body.dataset.ttRolesSearch, 'false');
    searchButton.click();
    assert.equal(f.document.body.dataset.ttRolesSearch, 'true');
    assert.equal(searchButton.getAttribute('aria-expanded'), 'true');
    const box = f.document.querySelector('#tt-chat-search-input');
    assert.equal(box.hidden, false, 'The query is typed in the app bar');
    box.value = '角色';
    box.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    assert.equal(field.value, '角色', 'The native field stays the query owner');
    for (const flags of [{ isComposing: true }, { isComposing: false, keyCode: 229 }]) {
        box.focus();
        box.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...flags }));
        assert.equal(f.document.activeElement === box, true, 'Confirming an IME candidate must retain search focus');
        box.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...flags }));
        assert.equal(f.document.body.dataset.ttRolesSearch, 'true', 'IME cancellation must not close role search');
        assert.equal(field.value, '角色', 'IME cancellation must retain the native query');
    }
    assert.equal(f.shell.back(), true, 'Back closes search before leaving the list root');
    assert.equal(f.document.body.dataset.ttRolesSearch, 'false');
    assert.equal(field.value, '');
    assert.equal(box.value, '');
    assert.equal(inputs, 2, 'Typing and clearing each re-run the native filter once');
    assert.equal(f.shell.back(), false);
});

test('聊天菜单和设置返回到打开它们的页面，关闭菜单不改变聊天', async context => {
    const f = await fixture();
    context.after(async () => {
        f.shell.dispose();
        await f.window.happyDOM.close();
    });
    f.changeChat('角色甲');
    f.document.querySelector('#tt-chat-more').click();
    const actions = f.document.querySelector('#tt-chat-actions');
    assert.equal(actions.hidden, false);
    const last = actions.querySelector('button:last-child');
    last.focus();
    for (const flags of [{ isComposing: true }, { isComposing: false, keyCode: 229 }]) {
        last.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, ...flags }));
        assert.equal(f.document.activeElement === last, true, 'IME candidate navigation must not move the menu selection');
        last.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...flags }));
        assert.equal(actions.hidden, false, 'IME cancellation must not close the menu');
    }
    const legacyEscapesBeforeClose = f.getLegacyEscapes();
    last.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    assert.equal(f.document.activeElement === actions.querySelector('button'), true);
    actions.querySelector('button').dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    assert.equal(f.document.activeElement === actions.querySelectorAll('button')[1], true);
    f.document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(f.getLegacyEscapes(), legacyEscapesBeforeClose, 'Closing the menu consumes Escape before legacy drawer hotkeys');
    assert.equal(actions.hidden, true);
    f.document.querySelector('#tt-chat-more').click();
    assert.equal(f.shell.back(), true);
    assert.equal(f.document.querySelector('#tt-chat-actions').hidden, true);
    assert.equal(f.document.body.dataset.ttChatView, 'chat');
    await f.shell.navigate('more');
    f.shell.back();
    assert.equal(f.document.body.dataset.ttChatView, 'chat');
    await f.shell.navigate('history');
    f.shell.back();
    assert.equal(f.document.body.dataset.ttChatView, 'chat');
    f.shell.back();
    assert.equal(f.document.body.dataset.ttChatView, 'roles');
});

test('原生面板失败时保留更多入口并显示可恢复的错误', async () => {
    const f = await fixture();
    await f.shell.navigate('more');
    await f.shell.openPanel('bad', '测试');
    assert.equal(f.document.body.dataset.ttChatView, 'more');
    assert.match(f.document.querySelector('#tt-chat-feedback').textContent, /panel unavailable/);
    const retryFixture = await fixture();
    await retryFixture.shell.navigate('more');
    await retryFixture.shell.openPanel('retry', 'Retry panel');
    retryFixture.document.querySelector('#tt-chat-feedback button').click();
    await retryFixture.window.happyDOM.waitUntilComplete();
    assert.equal(retryFixture.document.body.dataset.ttChatView, 'panel');
    retryFixture.shell.back();
    assert.equal(retryFixture.document.body.dataset.ttChatView, 'more', 'Successful retry preserves the settings return layer');
    retryFixture.shell.dispose();
    f.shell.dispose();
});

test('非聊天根栏返回键回到聊天列表根页，会话顶栏点击直达角色资料页', async () => {
    const f = await fixture();
    await f.shell.navigate('ai');
    assert.equal(f.document.body.dataset.ttChatView, 'ai');
    assert.equal(f.shell.back(), true);
    assert.equal(f.document.body.dataset.ttChatView, 'roles');
    f.changeChat('角色甲');
    f.document.querySelector('.tt-chat-heading').click();
    await f.window.happyDOM.waitUntilComplete();
    assert.equal(f.calls.includes('character-card'), true);
    f.shell.dispose();
});

test('手机设置页只读写原生控件，并用原生事件触发保存', () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = `<label><input type="checkbox" id="flag">原生开关</label>
        <select id="pick"><option value="a">甲</option><option value="b">乙</option></select>
        <input type="range" id="size" min="1" max="9" value="3"><input type="number" id="size_counter" value="3">`;
    const events = [];
    for (const id of ['flag', 'pick', 'size']) {
        document.getElementById(id).addEventListener('change', () => events.push(`${id}:change`));
        document.getElementById(id).addEventListener('input', () => events.push(`${id}:input`));
    }
    let nativeOpened = 0;
    const page = renderSettingsPage({
        document,
        schema: { sections: [{ title: '组', rows: [{ id: 'flag' }, { id: 'pick', label: '选择' }, { id: 'size', label: '大小' }, { id: 'missing' }] }] },
        openNative: () => { nativeOpened++; },
    });
    document.body.append(page.element);
    const rows = page.element.querySelectorAll('.tt-sp-group:first-child .tt-sp-row');
    assert.equal(rows.length, 3, 'Rows for absent native controls are skipped');
    assert.match(rows[0].textContent, /原生开关/, 'Checkbox rows reuse the native label');
    rows[0].click();
    assert.equal(document.getElementById('flag').checked, true);
    assert.equal(rows[0].getAttribute('aria-checked'), 'true');
    assert.match(rows[1].textContent, /甲/);
    rows[1].click();
    const options = page.element.querySelectorAll('.tt-sp-option');
    assert.equal(options.length, 2);
    options[1].click();
    assert.equal(document.getElementById('pick').value, 'b');
    assert.match(rows[1].textContent, /乙/);
    assert.equal(page.closeSheet(), false, 'Choosing an option closes the sheet');
    const range = rows[2].querySelector('input');
    Object.assign(document.getElementById('size'), { min: '2', max: '100', step: '0.5' });
    page.refresh();
    assert.deepEqual([range.min, range.max, range.step], ['2', '100', '0.5'],
        'A native model or setting update changes the mobile slider constraints too');
    range.value = '7';
    range.dispatchEvent(new window.Event('input'));
    range.dispatchEvent(new window.Event('change'));
    assert.equal(document.getElementById('size').value, '7');
    assert.deepEqual(events, ['flag:input', 'flag:change', 'pick:input', 'pick:change', 'size:input', 'size:change']);
    page.element.querySelector('.tt-sp-link').click();
    assert.equal(nativeOpened, 1, 'All settings still reaches the native panel');
    page.dispose();
});

test('设置弹窗保留键盘焦点，Escape 只关闭当前编辑器', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<button id="outside">外部按钮</button><input id="name" value="原文">';
    let escaped = 0;
    document.addEventListener('keydown', event => { if (event.key === 'Escape') escaped++; });
    const page = renderSettingsPage({
        document, schema: { sections: [{ title: '组', rows: [{ id: 'name', label: '名称' }] }] },
    });
    context.after(() => page.dispose());
    document.body.append(page.element);
    const row = page.element.querySelector('.tt-sp-row');
    row.click();
    const dialog = page.element.querySelector('[role="dialog"]');
    const field = page.element.querySelector('.tt-sp-field');
    const submit = page.element.querySelector('.tt-sp-actions button:last-child');
    submit.focus();
    submit.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    assert.ok(document.activeElement === field, 'Tab from the last dialog control returns to its first field');
    assert.equal(document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, '名称');
    field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, true);
    assert.ok(document.activeElement === row, 'Closing restores the control that opened the editor');
    assert.equal(escaped, 0, 'The same Escape cannot also close the underlying native panel');
    assert.equal(document.getElementById('name').value, '原文');
});

test('设置页重新分组后焦点仍回到原生来源对应的行', context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<select id="source"><option value="a">API A</option><option value="b">API B</option></select><input id="a" value="地址A"><input id="b" value="地址B">';
    const page = renderSettingsPage({
        document, schema: { sections: () => [{ title: '连接', rows: [
            { id: 'source', label: '来源' }, { id: document.getElementById('source').value },
        ] }] },
    });
    context.after(() => page.dispose());
    document.body.append(page.element);
    page.element.querySelector('.tt-sp-select').click();
    [...page.element.querySelectorAll('.tt-sp-option')].find(option => option.textContent.includes('API B')).click();
    page.refresh();
    const sourceRow = page.element.querySelector('.tt-sp-select');
    assert.ok(document.activeElement === sourceRow, 'Native form regrouping keeps focus on its replacement source row');
    assert.match(sourceRow.textContent, /API B/);
});

test('原生编辑入口和手机概览归属同一工坊底导项', async context => {
    const window = new Window({ width: 1024, height: 768 });
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<main id="sheld"></main><input id="lore">';
    const shell = installMobileChatShell({
        document, getChat: () => ({ title: '', status: '' }), busy: () => '',
        closePanels: () => {}, showCharacters: async () => {}, showPanel: async () => {},
        subscribeChatChanged: () => () => {},
        settingsPages: { WorldInfo: { sections: [{ title: '世界书', rows: [{ id: 'lore' }] }] } },
    });
    context.after(() => shell.dispose());
    await shell.ready;
    await shell.openPanel('WorldInfo', '世界书');
    assert.equal(document.querySelector('[data-tt-route="library"]').getAttribute('aria-current'), 'page');
    await shell.openPanel('native:WorldInfo', '世界书');
    assert.equal(document.querySelector('[data-tt-route="library"]').getAttribute('aria-current'), 'page',
        'The full native editor remains grouped under the Library tab');
    assert.equal(document.querySelector('[data-tt-route="more"]').hasAttribute('aria-current'), false);
});

test('数字编辑打开后原生范围改变时，保存按最新范围拒绝越界并保留草稿', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<input type="range" id="context" min="512" max="8192" step="1" value="4096">';
    const stored = [];
    const page = renderSettingsPage({
        document, schema: { sections: [{ title: '参数', rows: [{ id: 'context' }] }] },
        save: element => { stored.push(Number(element.value)); },
    });
    context.after(() => page.dispose());
    document.body.append(page.element);
    page.element.querySelector('.tt-sp-slider button').click();
    const native = document.getElementById('context');
    const editor = page.element.querySelector('.tt-sp-field');
    native.max = '2048';
    native.value = '1536';
    page.refresh();
    page.element.querySelector('.tt-sp-actions button:last-child').click();
    await window.happyDOM.waitUntilComplete();
    assert.deepEqual(stored, [], 'The editor cannot silently save the native range’s clamped value');
    assert.equal(native.value, '1536');
    assert.equal(editor.value, '4096', 'Invalid input remains visible for correction');
    assert.equal(editor.validity.rangeOverflow, true);
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, false);
    editor.value = '1800';
    page.element.querySelector('.tt-sp-actions button:last-child').click();
    await window.happyDOM.waitUntilComplete();
    assert.deepEqual(stored, [1800]);
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, true);
});

test('选项搜索无结果时明确提示并保留当前选择', context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    const select = document.createElement('select');
    select.id = 'model';
    for (let index = 0; index < 12; index++) {
        const option = document.createElement('option');
        option.textContent = `model-${index}`;
        option.value = String(index);
        select.append(option);
    }
    select.value = '4';
    document.body.append(select);
    const page = renderSettingsPage({
        document, schema: { sections: [{ title: '模型', rows: [{ id: 'model' }] }] },
    });
    context.after(() => page.dispose());
    document.body.append(page.element);
    page.element.querySelector('.tt-sp-row').click();
    const filter = page.element.querySelector('.tt-sp-filter');
    filter.value = 'missing-model';
    filter.dispatchEvent(new window.Event('input', { bubbles: true }));
    const result = page.element.querySelector('.tt-sp-options-empty');
    assert.ok(result && !result.hidden && result.textContent, 'An empty option list explains that the search found nothing');
    assert.equal(select.value, '4');
    filter.value = 'model-11';
    filter.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(result.hidden, true);
    assert.equal(page.element.querySelectorAll('.tt-sp-option:not([hidden])').length, 1);
    page.element.querySelector('.tt-sp-actions button').click();
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, true, 'The picker has a visible close control');
    assert.equal(select.value, '4');
});

test('纯换行模板的摘要可见，编辑保存仍保留原始字符', context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    const suffix = document.createElement('textarea');
    suffix.id = 'suffix';
    suffix.value = '\n\n';
    document.body.append(suffix);
    const page = renderSettingsPage({
        document, schema: { sections: [{ title: '模板', rows: [{ id: 'suffix', label: '后缀' }] }] },
    });
    context.after(() => page.dispose());
    document.body.append(page.element);
    const row = page.element.querySelector('.tt-sp-row');
    assert.match(row.textContent, /\\n\\n/, 'Newline-only content has a readable escaped preview');
    row.click();
    const editor = page.element.querySelector('.tt-sp-field');
    assert.equal(editor.value, '\n\n', 'Escaped previews do not change the text being edited');
    editor.value = '\n\t\n';
    page.element.querySelector('.tt-sp-actions button:last-child').click();
    assert.equal(suffix.value, '\n\t\n');
    assert.match(row.textContent, /\\n\\t\\n/);
});

test('慢设置页准备和取消期间不呈现上一页的可编辑内容', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<main id="sheld"></main><input id="old" value="上一页"><input id="new" value="新页">';
    const entered = Promise.withResolvers();
    const pending = Promise.withResolvers();
    context.after(() => pending.resolve());
    const shell = installMobileChatShell({
        document, getChat: () => ({ title: '', status: '' }), busy: () => '',
        closePanels: () => {}, showCharacters: async () => {}, showPanel: async () => {},
        subscribeChatChanged: () => () => {},
        settingsPages: {
            old: { sections: [{ title: '旧页', rows: [{ id: 'old' }] }] },
            new: { sections: [{ title: '新页', rows: [{ id: 'new' }] }] },
        },
        preparePage: async id => {
            if (id === 'new') { entered.resolve(); await pending.promise; }
        },
    });
    context.after(() => shell.dispose());
    await shell.ready;
    await shell.openPanel('old', '旧页');
    const loading = shell.openPanel('new', '新页');
    await entered.promise;
    const page = document.getElementById('tt-settings-page');
    assert.equal(page.querySelectorAll('.tt-sp-row').length, 0, 'A new title cannot describe still-editable fields from the previous page');
    await shell.navigate('more');
    pending.resolve();
    await loading;
    assert.equal(document.body.dataset.ttChatView, 'more');
    assert.equal(page.querySelectorAll('.tt-sp-row').length, 0, 'Cancelled page preparation cannot publish a late editor');
});

test('连接页只列出当前来源显示的字段，密钥不回显，按钮点击原生连接', () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = `
        <select id="main_api"><option value="openai">Chat</option><option value="novel">Novel</option></select>
        <div id="openai_api">
            <select id="chat_completion_source"><option value="custom">Custom</option><option value="claude">Claude</option></select>
            <div data-source="custom"><h4 id="url_label">接口地址</h4><input id="custom_api_url_text" aria-labelledby="url_label" value="http://localhost:1234/v1"></div>
            <div data-source="claude" style="display: none"><input id="api_key_claude" aria-label="Claude 密钥"></div>
            <h4 id="key_label">自定义密钥</h4><input id="api_key_custom" aria-labelledby="key_label" value="sk-secret">
            <div id="api_button_openai">连接</div><div id="test_api_button">测试</div>
            <div class="online_status"><span class="online_status_text">未连接</span></div>
        </div>
        <div id="novel_api" style="display: none"><input id="api_key_novel"><div id="api_button_novel">连接</div></div>`;
    let connects = 0;
    document.getElementById('api_button_openai').addEventListener('click', () => {
        connects++;
        document.querySelector('#openai_api .online_status_text').textContent = '有效';
    });
    const page = renderSettingsPage({ document, schema: connectionPage });
    document.body.append(page.element);
    const text = () => page.element.textContent;
    assert.match(text(), /接口地址/);
    assert.match(text(), /localhost:1234/);
    assert.doesNotMatch(text(), /Claude 密钥/, 'Fields of other sources stay hidden');
    assert.doesNotMatch(text(), /sk-secret/, 'Keys are never echoed back');
    assert.match(text(), /未连接/);
    [...page.element.querySelectorAll('.tt-sp-action')].find(row => /Connect/.test(row.textContent)).click();
    assert.equal(connects, 1);
    assert.match(text(), /有效/, 'Status follows the native indicator');
    document.getElementById('main_api').value = 'novel';
    page.refresh();
    assert.ok(page.element.querySelector('.tt-sp-text'), 'Switching API rebuilds the rows');
    assert.doesNotMatch(text(), /接口地址/);
    page.dispose();
});

test('设置编辑保留输入约束和说明，等待保存确认，失败后可重试', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = `<input id="endpoint" type="url" required inputmode="url" aria-describedby="endpoint_help" value="https://example.com/v1">
        <p id="endpoint_help">填写服务商的 Base URL，保留 /v1。</p>
        <input id="key" type="text" data-tt-sensitive data-secret-saved="true" aria-label="API Key">`;
    const saved = Promise.withResolvers();
    let attempts = 0;
    const page = renderSettingsPage({ document, schema: { sections: [{ title: '连接', rows: [
        { id: 'endpoint', label: '地址' }, { id: 'key', label: 'API Key' },
    ] }] }, save: () => ++attempts === 1 ? saved.promise : Promise.resolve() });
    document.body.append(page.element);
    const key = page.element.querySelectorAll('.tt-sp-row')[1];
    assert.match(key.textContent, /Saved/, 'A stored key stays visibly saved when its plaintext field is empty');
    page.element.querySelector('.tt-sp-text').click();
    const field = page.element.querySelector('.tt-sp-field');
    assert.equal(field.tagName, 'TEXTAREA', 'Long service addresses wrap instead of hiding their beginning');
    assert.equal(field.required, true);
    assert.equal(field.inputMode, 'url');
    assert.match(document.getElementById(field.getAttribute('aria-describedby')).textContent, /Base URL/);
    assert.equal(field.selectionStart, 0, 'Long addresses open at their beginning');
    field.value = 'invalid address';
    const submit = [...page.element.querySelectorAll('.tt-sp-actions button')].find(button => button.textContent === 'Save');
    submit.click();
    assert.equal(attempts, 0, 'Invalid inputs never reach the native save');
    field.value = 'https://example.com/new/v1';
    submit.click();
    assert.equal(submit.disabled, true);
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, false, 'The editor stays open until persistence acknowledges');
    saved.reject(new Error('Disk unavailable'));
    await window.happyDOM.waitUntilComplete();
    assert.match(page.element.querySelector('[role="alert"]').textContent, /Disk unavailable/);
    assert.equal(field.value, 'https://example.com/new/v1', 'A failed save keeps the draft');
    assert.equal(submit.disabled, false);
    submit.click();
    await window.happyDOM.waitUntilComplete();
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, true);
    key.click();
    assert.equal(page.element.querySelector('.tt-sp-field').type, 'password', 'Credential editors mask new input');
    page.dispose();
});

test('设置选择等待保存确认，失败后保留选择并允许重试', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = `<select id="source">
        <option value="custom">OpenAI-compatible</option>
        <option value="custom_openai_responses" selected>OpenAI Responses</option>
    </select>`;
    const pending = Promise.withResolvers();
    context.after(() => pending.resolve());
    const saved = [];
    const page = renderSettingsPage({
        document,
        schema: { sections: [{ title: 'Connection', rows: [{ id: 'source' }] }] },
        save: element => {
            saved.push(element.value);
            return saved.length === 1 ? pending.promise : Promise.resolve();
        },
    });
    document.body.append(page.element);
    page.element.querySelector('.tt-sp-row').click();
    const compatible = page.element.querySelector('.tt-sp-option');
    compatible.click();
    assert.deepEqual(saved, ['custom'], 'Selecting a protocol must reach the shared save boundary');
    assert.equal(document.getElementById('source').value, 'custom');
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, false,
        'The choice stays open while its save is unconfirmed');
    assert.equal(compatible.disabled, true);
    pending.reject(new Error('Storage unavailable'));
    await window.happyDOM.waitUntilComplete();
    assert.match(page.element.querySelector('[role="alert"]').textContent, /Storage unavailable/);
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, false);
    assert.equal(compatible.disabled, false);
    compatible.click();
    await window.happyDOM.waitUntilComplete();
    assert.deepEqual(saved, ['custom', 'custom'], 'Retry saves the selected value without another edit');
    assert.equal(page.element.querySelector('.tt-sp-sheet').hidden, true);
    page.dispose();
});

test('选项保留允许的空值与原生说明，高级字段按组折叠', async context => {
    const window = new Window();
    context.after(() => window.happyDOM.close());
    const document = window.document;
    document.body.innerHTML = '<select id="option"><option value="">自动</option><option value="manual" selected>手动</option></select>';
    const page = renderSettingsPage({ document, schema: { sections: [{ title: '高级选项', collapsed: true, rows: [
        { id: 'option', help: '自动使用服务商默认行为。' },
    ] }] } });
    document.body.append(page.element);
    const details = page.element.querySelector('details');
    assert.ok(details);
    assert.equal(details.open, false);
    assert.equal(page.element.querySelector('.tt-sp-row'), null, 'Closed groups do not construct editable controls');
    await expandGroups(page.element);
    page.element.querySelector('.tt-sp-row').click();
    const options = page.element.querySelectorAll('.tt-sp-option');
    assert.equal(options.length, 2, 'Empty value may be a real automatic choice');
    options[0].click();
    assert.equal(document.getElementById('option').value, '');
    assert.match(page.element.querySelector('.tt-sp-row').textContent, /自动/);
    page.dispose();
});

test('生成参数页跟随当前 API，只列出显示的参数，不重复滑块数字框', async () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = `
        <select id="main_api"><option value="openai">Chat</option><option value="textgenerationwebui">Text</option></select>
        <div id="left-nav-panel">
            <div id="openai_api-presets"><select id="settings_preset_openai" data-preset-manager-for="openai"><option>默认</option></select>
                <div id="update_oai_preset">更新</div><div id="new_oai_preset">另存</div></div>
            <div id="textgenerationwebui_api-presets" style="display: none"><select id="settings_preset_textgenerationwebui" data-preset-manager-for="textgenerationwebui"></select></div>
            <div id="common-gen-settings-block"><span id="ctx_label">上下文长度</span>
                <input type="range" id="max_context" aria-labelledby="ctx_label" min="512" max="8192" value="4096">
                <input type="number" id="max_context_counter" data-for="max_context" value="4096"></div>
            <div id="range_block_openai"><span id="temp_label">温度</span>
                <input type="range" id="temp_openai" aria-labelledby="temp_label" min="0" max="2" step="0.01" value="1">
                <input type="number" id="temp_counter_openai" data-for="temp_openai" value="1">
                <div data-source="claude" style="display: none"><input type="range" id="top_k_openai" aria-label="Top K"></div></div>
            <div id="range_block_textgenerationwebui" style="display: none"><input type="range" id="temp_textgenerationwebui" aria-label="文本温度"></div>
            <div id="openai_settings"><label><input type="checkbox" id="stream_toggle">流式</label></div>
        </div>`;
    const page = renderSettingsPage({ document, schema: generationPage });
    document.body.append(page.element);
    await expandGroups(page.element);
    const text = page.element.textContent;
    for (const shown of ['Preset', 'Update current preset', 'Save preset as', '上下文长度', '温度', '流式']) assert.match(text, new RegExp(shown));
    assert.doesNotMatch(text, /Top K/, 'Samplers of other sources stay hidden');
    assert.doesNotMatch(text, /文本温度/, 'Blocks of other APIs stay hidden');
    assert.equal(page.element.querySelectorAll('.tt-sp-slider').length, 2, 'Number boxes mirroring sliders are not separate rows');
    assert.match(page.element.querySelector('.tt-sp-slider .tt-sp-value').textContent, /4096/);
    page.dispose();
});

test('高级格式页按原生分组列出模板，隐藏原生藏起的字段，模板按钮点击原生按钮', async () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = `<div id="AdvancedFormatting">
        <select id="context_presets"><option>Default</option><option>ChatML</option></select>
        <i data-preset-manager-update="context">保存</i>
        <textarea id="context_story_string">{{description}}</textarea>
        <label><input type="checkbox" id="trim_spaces">修剪空格</label>
        <div style="display: none"><label><input type="checkbox" id="instruct_wrap">换行包裹</label></div>
    </div>`;
    let saved = 0;
    document.querySelector('[data-preset-manager-update="context"]').addEventListener('click', () => { saved++; });
    const page = renderSettingsPage({ document, schema: formattingPage });
    document.body.append(page.element);
    await expandGroups(page.element);
    const text = page.element.textContent;
    assert.match(text, /Context Template/);
    assert.match(text, /Template.*Default/);
    assert.match(text, /\{\{description\}\}/, 'Template text is previewed');
    assert.match(text, /修剪空格/);
    assert.doesNotMatch(text, /换行包裹/, 'Fields the native panel hides stay hidden');
    [...page.element.querySelectorAll('.tt-sp-action')].find(row => /Update current template/.test(row.textContent)).click();
    assert.equal(saved, 1);
    const editor = [...page.element.querySelectorAll('.tt-sp-text')].find(row => /Story String/.test(row.textContent));
    editor.click();
    const field = page.element.querySelector('textarea.tt-sp-field');
    field.value = '{{persona}}';
    [...page.element.querySelectorAll('.tt-sp-actions button')].find(b => /Save/.test(b.textContent)).click();
    assert.equal(document.getElementById('context_story_string').value, '{{persona}}');
    page.dispose();
});

test('用户设定页把原生卡片列成会话式行，点击即选择，当前设定带勾', () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = `<div id="PersonaManagement">
        <div id="user_avatar_block">
            <div class="avatar-container selected" data-avatar-id="a.png"><img src="/a.png"><span class="ch_name">旅人</span><div class="ch_description">走过很多地方</div></div>
            <div class="avatar-container" data-avatar-id="b.png"><img src=""><span class="ch_name">夜读</span><div class="ch_description"></div></div>
        </div>
        <button id="create_dummy_persona">新建</button>
        <h5 id="your_name">旅人</h5><button id="persona_rename_button"></button>
        <textarea id="persona_description">走过很多地方</textarea>
    </div>`;
    const picked = [];
    for (const card of document.querySelectorAll('.avatar-container')) {
        card.addEventListener('click', () => {
            picked.push(card.dataset.avatarId);
            for (const other of document.querySelectorAll('.avatar-container')) other.classList.toggle('selected', other === card);
        });
    }
    const page = renderSettingsPage({ document, schema: personaPage });
    document.body.append(page.element);
    const rows = page.element.querySelectorAll('.tt-sp-pick');
    assert.equal(rows.length, 2);
    assert.match(rows[0].textContent, /旅人/);
    assert.match(rows[0].textContent, /走过很多地方/);
    assert.equal(rows[0].getAttribute('aria-current'), 'true');
    assert.equal(rows[1].querySelector('.tt-sp-avatar').textContent, '夜', 'Personas without an image show an initial');
    rows[1].click();
    assert.deepEqual(picked, ['b.png']);
    assert.equal(rows[1].getAttribute('aria-current'), 'true');
    assert.equal(rows[0].getAttribute('aria-current'), 'false');
    assert.match(page.element.textContent, /Create a dummy persona/);
    assert.match(page.element.textContent, /Rename Persona/);
    page.dispose();
});

test('世界信息页的多选框逐项切换启用的世界书，并直接渲染条目开关与编辑', () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = `<div id="WorldInfo">
        <select id="world_info" multiple><option value="">-- 无 --</option><option value="0" selected>森林</option><option value="1">海岸</option></select>
        <select id="world_editor_select"><option value="0">森林</option></select>
        <div id="world_popup_new">新条目</div>
        <div id="world_popup_entries_list">
            <div class="world_entry">
                <div class="killSwitch fa-solid fa-toggle-on"></div>
                <textarea name="comment">北境地图</textarea>
                <textarea name="key">北境, 冰原</textarea>
                <textarea name="content">寒冷的北方群山。</textarea>
            </div>
        </div>
    </div>`;
    let changes = 0;
    let toggled = 0;
    document.getElementById('world_info').addEventListener('change', () => { changes++; });
    document.querySelector('.killSwitch').addEventListener('click', function () {
        toggled++;
        this.classList.toggle('fa-toggle-off');
    });
    const page = renderSettingsPage({ document, schema: worldInfoPage, openNative() {} });
    document.body.append(page.element);
    const row = [...page.element.querySelectorAll('.tt-sp-row')].find(node => /Active lorebooks/.test(node.textContent));
    assert.match(row.textContent, /森林/);
    row.click();
    const options = page.element.querySelectorAll('.tt-sp-option');
    assert.equal(options.length, 2, 'The empty placeholder option is not offered');
    assert.equal(options[0].getAttribute('role'), 'checkbox');
    options[1].click();
    assert.equal(document.querySelector('#world_info option[value="1"]').selected, true);
    assert.equal(document.querySelector('#world_info option[value="0"]').selected, true, 'Other lorebooks stay active');
    assert.equal(changes, 1);
    assert.equal(page.closeSheet(), true, 'The sheet stays open for more choices');
    assert.match(row.textContent, /森林, 海岸/);
    const loreRow = page.element.querySelector('.tt-sp-lore-row');
    assert.ok(loreRow, 'Lorebook entries render directly as Telegram list rows');
    assert.match(loreRow.textContent, /北境地图/);
    loreRow.querySelector('.tt-sp-lore-toggle').click();
    assert.equal(toggled, 1);
    assert.equal(loreRow.querySelector('.tt-sp-lore-toggle').getAttribute('aria-checked'), 'false');
    assert.match(page.element.querySelector('.tt-sp-link').textContent, /Advanced lorebook editor/);
    page.dispose();
});

test('设置入口打开手机设置页，返回先关闭选项框', async () => {
    const f = await fixture();
    f.shell.dispose();
    const document = f.document;
    document.body.insertAdjacentHTML('beforeend', '<label><input type="checkbox" id="flag">开关</label><select id="pick"><option>甲</option><option>乙</option></select>');
    const calls = [];
    const shell = installMobileChatShell({
        document, getChat: () => ({ title: '', status: '' }), busy: () => '', closePanels() {},
        showCharacters: async () => {}, showHistory: async () => {}, showPanel: async id => calls.push(id),
        notify() {}, subscribeChatChanged: () => () => {},
        settingsPages: { 'user-settings-block': { sections: [{ title: '组', rows: [{ id: 'flag' }, { id: 'pick' }] }] } },
    });
    await shell.ready;
    await shell.navigate('more');
    await shell.openPanel('user-settings-block', '用户设置');
    assert.equal(document.body.dataset.ttChatView, 'page');
    assert.equal(document.querySelector('#tt-settings-page').hidden, false);
    assert.deepEqual(calls, [], 'The native panel is not opened');
    document.querySelectorAll('#tt-settings-page .tt-sp-row')[1].click();
    assert.equal(shell.back(), true);
    assert.equal(document.body.dataset.ttChatView, 'page', 'Back first closes the option sheet');
    document.querySelector('#tt-settings-page .tt-sp-link').click();
    await f.window.happyDOM.waitUntilComplete();
    assert.deepEqual(calls, ['native:user-settings-block']);
    assert.equal(document.body.dataset.ttChatView, 'panel');
    shell.back();
    assert.equal(document.body.dataset.ttChatView, 'page');
    shell.back();
    assert.equal(document.body.dataset.ttChatView, 'more');
    shell.dispose();
    assert.equal(document.querySelector('#tt-settings-page'), null);
});

test('移动端语言行与原生单选 select 通过 Bottom Sheet 选择且支持返回关闭', async () => {
    const f = await fixture();
    const { document, shell } = f;
    document.body.insertAdjacentHTML('beforeend', '<select id="ui_language_select" aria-label="界面语言"><option value="zh-cn" selected>简体中文</option><option value="en">English</option></select>');
    document.body.insertAdjacentHTML('beforeend', '<select id="page_size" aria-label="每页数量"><option value="25">25</option><option value="50" selected>50</option></select>');
    await shell.navigate('more');
    const langRow = document.querySelector('#tt-language-row');
    assert.equal(langRow.hidden, false);
    assert.equal(document.querySelector('#tt-language-proxy'), null);
    langRow.click();
    const sheet = document.querySelector('#tt-global-select-sheet');
    assert.equal(sheet.hidden, false);
    let langChanged = 0;
    document.querySelector('#ui_language_select').addEventListener('change', () => { langChanged += 1; });
    sheet.querySelectorAll('.tt-sp-option')[1].click();
    assert.equal(document.querySelector('#ui_language_select').value, 'en');
    assert.equal(langChanged, 1);
    assert.equal(sheet.hidden, true);
    assert.equal(document.querySelector('#tt-language-current').textContent, 'English');

    const nativeSelect = document.querySelector('#page_size');
    const clickEvent = new f.window.MouseEvent('click', { bubbles: true, cancelable: true });
    nativeSelect.dispatchEvent(clickEvent);
    assert.equal(clickEvent.defaultPrevented, true);
    assert.equal(sheet.hidden, false);
    assert.equal(shell.back(), true);
    assert.equal(sheet.hidden, true);
});

test('聊天菜单支持置顶并收藏且随当前收藏状态切换文案', async () => {
    const f = await fixture();
    const { document } = f;
    let favorite = false;
    let toggled = 0;
    f.shell.dispose();
    const shell = installMobileChatShell({
        document,
        getChat: () => ({ title: '小汐', status: '在线', favorite }),
        busy: () => '',
        closePanels() {},
        showCharacters: async () => {},
        showHistory: async () => {},
        showPanel: async () => {},
        notify() {},
        subscribeChatChanged: () => () => {},
        toggleFavorite: async () => {
            toggled += 1;
            favorite = !favorite;
        },
    });
    await shell.ready;
    await shell.navigate('chat');
    document.querySelector('#tt-chat-more').click();
    const firstAction = document.querySelector('#tt-chat-actions button');
    assert.equal(firstAction.textContent, 'Pin & favorite');
    await firstAction.click();
    assert.equal(toggled, 1);
    assert.equal(favorite, true);

    document.querySelector('#tt-chat-more').click();
    assert.equal(document.querySelector('#tt-chat-actions button').textContent, 'Unpin & unfavorite');
    shell.dispose();
});

test('生成状态栏清晰区分生成中与失败重试，并在切换会话时自动清理', async () => {
    const f = await fixture();
    const { document } = f;
    f.shell.dispose();
    if (!document.getElementById('form_sheld')) {
        const formSheld = document.createElement('div');
        formSheld.id = 'form_sheld';
        document.getElementById('sheld').append(formSheld);
    }
    const calls = [];
    const shell = installMobileChatShell({
        document,
        getChat: () => ({ title: '小汐', status: '在线', favorite: false }),
        busy: () => '',
        closePanels() {},
        showCharacters: async () => {},
        showHistory: async () => {},
        showPanel: async () => {},
        notify() {},
        subscribeChatChanged: () => () => {},
        generation: {
            stop: () => calls.push('stop'),
            retry: type => calls.push(`retry:${type}`),
            continueGen: () => calls.push('continue'),
            regenerate: () => calls.push('regenerate'),
        },
    });
    await shell.ready;
    await shell.navigate('chat');

    const statusEl = document.getElementById('tt-gen-status');
    assert.ok(statusEl);
    assert.equal(statusEl.hidden, true);

    shell.setGenerating(true);
    assert.equal(statusEl.hidden, false);
    assert.equal(statusEl.dataset.state, 'generating');
    statusEl.querySelector('.tt-gen-btn-stop').click();
    assert.deepEqual(calls, ['stop']);

    shell.setGenerating(false);
    assert.equal(statusEl.hidden, true);

    shell.showGenerationError({ message: 'HTTP 429 rate limit', type: 'normal', partial: false });
    assert.equal(statusEl.hidden, false);
    assert.equal(statusEl.dataset.state, 'failed');
    assert.match(statusEl.textContent, /HTTP 429 rate limit/);
    const buttons = [...statusEl.querySelectorAll('button')];
    assert.deepEqual(buttons.map(btn => btn.textContent), ['Retry', 'Dismiss']);
    buttons[0].click();
    assert.deepEqual(calls, ['stop', 'retry:normal']);
    assert.equal(statusEl.hidden, true);

    shell.showGenerationError({ message: 'Stream interrupted', type: 'normal', partial: true });
    assert.deepEqual([...statusEl.querySelectorAll('button')].map(btn => btn.textContent), ['Continue', 'Regenerate', 'Dismiss']);
    shell.chatChanged();
    assert.equal(statusEl.hidden, true);

    shell.dispose();
    assert.equal(document.getElementById('tt-gen-status'), null);
});

test('原生图标按钮自动附加中文标签且第三方全局悬浮窗仅在聊天视图显示并支持清理', async () => {
    const f = await fixture();
    const { document } = f;
    f.shell.dispose();

    const importBtn = document.createElement('button');
    importBtn.id = 'ui_preset_import_button';
    const createBtn = document.createElement('button');
    createBtn.id = 'rm_button_create';
    const foreignWidget = document.createElement('div');
    foreignWidget.id = 'third_party_phone_widget';
    foreignWidget.style.position = 'fixed';
    document.body.append(importBtn, createBtn, foreignWidget);

    const notes = [];
    const shell = installMobileChatShell({
        document,
        getChat: () => ({ title: '小汐', status: '在线', favorite: false }),
        busy: () => '',
        closePanels() {},
        showCharacters: async () => {},
        showHistory: async () => {},
        showPanel: async () => {},
        notify: text => notes.push(text),
        subscribeChatChanged: () => () => {},
    });
    await shell.ready;

    assert.equal(importBtn.getAttribute('data-tt-mobile-label'), 'Import');
    assert.equal(createBtn.getAttribute('data-tt-mobile-label'), 'Create');
    assert.equal(foreignWidget.dataset.ttHiddenOverlay, 'true');

    await shell.navigate('chat');
    assert.equal(foreignWidget.dataset.ttHiddenOverlay, undefined);

    document.querySelector('#tt-chat-more').click();
    const clearBtn = [...document.querySelectorAll('#tt-chat-actions button')]
        .find(btn => btn.textContent === 'Clear floating widgets');
    assert.ok(clearBtn);
    clearBtn.click();
    assert.equal(document.getElementById('third_party_phone_widget'), null);
    assert.deepEqual(notes, ['Cleared floating widgets']);

    shell.dispose();
    assert.equal(importBtn.hasAttribute('data-tt-mobile-label'), false);
    assert.equal(createBtn.hasAttribute('data-tt-mobile-label'), false);
});

test('点击角色行立即乐观切入聊天顶栏，不回闪旧角色名并在数据就绪后清除加载态', async () => {
    const f = await fixture();
    const { document } = f;
    f.shell.dispose();

    let list = document.getElementById('rm_print_characters_block');
    if (!list) {
        list = document.createElement('div');
        list.id = 'rm_print_characters_block';
        document.body.append(list);
    }
    const row = document.createElement('div');
    row.className = 'character_select';
    row.dataset.chid = '9';
    row.innerHTML = '<div class="avatar"><img src="/chars/new.png"></div><div class="ch_name">新角色</div>';
    list.append(row);

    let currentTitle = '旧角色';
    let onChanged;
    const shell = installMobileChatShell({
        document,
        getChat: () => ({ title: currentTitle, status: '在线', avatar: '/chars/old.png' }),
        busy: () => '',
        closePanels() {},
        openChat: async () => {},
        showCharacters: async () => {},
        showHistory: async () => {},
        showPanel: async () => {},
        notify() {},
        subscribeChatChanged: cb => { onChanged = cb; return () => {}; },
    });
    await shell.ready;

    row.click();
    await Promise.resolve();
    assert.equal(document.body.dataset.ttChatView, 'chat');
    assert.equal(document.body.dataset.ttChatLoading, 'true');
    assert.equal(document.getElementById('tt-chat-title').textContent, '新角色');

    currentTitle = '新角色';
    onChanged();
    await new Promise(resolve => f.window.requestAnimationFrame(resolve));
    assert.equal(document.body.dataset.ttChatLoading, undefined);
    assert.equal(document.getElementById('tt-chat-title').textContent, '新角色');

    shell.dispose();
});

test('movingDivs 内的第三方悬浮窗、roles 工具栏状态属性与外观设置精简均符合预期', async () => {
    const f = await fixture();
    const { document } = f;
    f.shell.dispose();

    const movingDivs = document.createElement('div');
    movingDivs.id = 'movingDivs';
    const extBall = document.createElement('div');
    extBall.id = 'wave_floating_ball';
    extBall.style.position = 'fixed';
    movingDivs.append(extBall);
    document.body.append(movingDivs);

    const shell = installMobileChatShell({
        document,
        getChat: () => ({ title: '小汐', status: '在线', favorite: false }),
        busy: () => '',
        closePanels() {},
        showCharacters: async () => {},
        showHistory: async () => {},
        showPanel: async () => {},
        notify() {},
        subscribeChatChanged: () => () => {},
    });
    await shell.ready;

    assert.equal(extBall.dataset.ttHiddenOverlay, 'true');
    assert.equal(document.body.dataset.ttRolesToolbar, 'false');

    await shell.navigate('chat');
    assert.equal(extBall.dataset.ttHiddenOverlay, undefined);
    document.querySelector('#tt-chat-more').click();
    const clearBtn = [...document.querySelectorAll('#tt-chat-actions button')]
        .find(btn => btn.textContent === 'Clear floating widgets');
    assert.ok(clearBtn);
    clearBtn.click();
    assert.equal(document.getElementById('wave_floating_ball'), null);

    const appearance = mobileSettingsPages['preferences-appearance'];
    const appearanceRows = appearance.sections.flatMap(section => section.rows);
    assert.equal(appearanceRows.some(row => row.id === 'chat_width_slider'), false);
    assert.equal(appearanceRows.some(row => row.action === 'ui-preset-update-button'), true);
    assert.equal(mobileSettingsPages['preferences-language'], undefined);

    shell.dispose();
    assert.equal(document.body.dataset.ttRolesToolbar, undefined);
});

test('释放界面后恢复原生导航，不遗留订阅或重复节点', async () => {
    const f = await fixture();
    f.shell.dispose();
    assert.ok(!f.document.body.classList.contains('tt-mobile-chat-shell'));
    assert.equal(f.document.querySelector('#tt-chat-tabs'), null);
    assert.equal(f.document.querySelector('#tt-more-panel'), null);
    assert.equal(f.document.querySelector('#tt-global-select-sheet'), null);
});
