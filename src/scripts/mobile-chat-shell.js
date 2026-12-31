import { mobileChatIcon as icon } from './mobile-chat-icons.js';
import { syncAttribute, syncBooleanProperty, syncText } from './mobile-chat-dom.js';
import { renderSettingsPage } from './mobile-settings-page.js';
import { isComposingKeyboardEvent } from './util/keyboard-event.js';

const ROOT_TABS = new Set(['roles', 'ai', 'library', 'more']);
const COLOR_SCHEMES = ['day', 'night', 'oled'];

/**
 * Telegram Android navigation shell.
 * Native drawers, settings controls and chat history remain the single source
 * of truth; this shell owns presentation, keep-alive view switching and back stack.
 */
export function installMobileChatShell({
    document, getChat, busy, closePanels, showCharacters, showHistory, showPanel,
    notify, subscribeChatChanged, requestBack, translate = text => text, settingsPages = {},
    preparePage = async () => {}, saveSettings, resolveBackgroundThumbnail,
}) {
    const body = document.body;
    const t = translate;

    const header = document.createElement('header');
    header.id = 'tt-chat-header';
    header.innerHTML = `<button type="button" id="tt-chat-back">${icon('back')}</button>
        <div id="tt-chat-avatar" aria-hidden="true"></div><div class="tt-chat-heading"><h1 id="tt-chat-title"></h1><span id="tt-chat-subtitle"></span></div>
        <input type="search" id="tt-chat-search-input" autocomplete="off" enterkeyhint="search" hidden>
        <button type="button" id="tt-chat-search" aria-controls="form_character_search_form"></button>
        <button type="button" id="tt-chat-more" aria-haspopup="dialog" aria-controls="tt-chat-actions">${icon('more')}</button>
        <div id="tt-chat-feedback" role="status" hidden><span></span><button type="button"></button></div>`;

    const tabs = document.createElement('nav');
    tabs.id = 'tt-chat-tabs';
    tabs.setAttribute('aria-label', t('Main navigation'));

    const routes = [
        ['roles', 'Chats', 'chat'],
        ['ai', 'AI', 'cpu'],
        ['library', 'Library', 'layers'],
        ['more', 'Settings', 'settings'],
        ['chat', 'Current conversation', 'chat'],
        ['history', 'History', 'history'],
    ];
    const bottomTabs = [
        ['roles', 'Chats', 'chat'],
        ['ai', 'AI', 'cpu'],
        ['library', 'Library', 'layers'],
        ['more', 'Settings', 'settings'],
    ];

    const routeList = document.createElement('div');
    routeList.className = 'tt-nav-routes';
    for (const [target, label, glyph] of bottomTabs) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.ttRoute = target;
        button.innerHTML = `<span class="tt-tab-icon">${icon(glyph)}</span><span class="tt-tab-label"></span>`;
        button.querySelector('.tt-tab-label').textContent = t(label);
        button.addEventListener('click', () => void navigate(target));
        routeList.append(button);
    }
    tabs.append(routeList);

    const panelDefs = [
        // AI tab
        ['rm_api_block', 'API Connections', 'Choose your connection and model.', 'connection', 'Connection and model', 'ai'],
        ['left-nav-panel', 'AI Response Configuration', 'Presets and generation parameters.', 'sliders', 'Connection and model', 'ai'],
        ['AdvancedFormatting', 'Advanced Formatting', 'Context and prompt formatting.', 'format', 'Connection and model', 'ai'],
        // Library tab
        ['WorldInfo', 'World Info', 'Manage lorebooks and character knowledge.', 'book', 'Stories and characters', 'library'],
        ['PersonaManagement', 'Persona Management', 'Choose who you are in the chat.', 'user', 'Stories and characters', 'library'],
        ['right-nav-panel', 'Character Management', 'Import, export and edit character cards.', 'users', 'Stories and characters', 'library'],
        ['rm_extensions_block', 'Extensions', 'Regex, assistants and installed extensions.', 'puzzle', 'Extensions and media', 'library'],
        ['Backgrounds', 'Backgrounds', 'Choose a chat wallpaper.', 'image', 'Extensions and media', 'library'],
        // Settings tab
        ['user-settings-block', 'User Settings', 'Theme, appearance and chat preferences.', 'settings', 'Appearance and app', 'more'],
        ['app-settings', 'TauriTavern Settings', 'App performance, data migration and backups.', 'phone', 'Appearance and app', 'more'],
    ];

    function buildHubGroup(container, items) {
        let section;
        let previousGroup;
        for (const [id, label, description, glyph, group] of items) {
            if (group !== previousGroup) {
                const heading = document.createElement('h2');
                heading.textContent = t(group);
                section = document.createElement('div');
                section.className = 'tt-settings-group';
                section.append(heading);
                container.append(section);
                previousGroup = group;
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.ttPanel = id;
            button.innerHTML = `<span class="tt-settings-icon" data-icon="${glyph}">${icon(glyph)}</span><span class="tt-settings-copy"><strong></strong><small></small></span>${icon('chevron')}`;
            button.querySelector('strong').textContent = t(label);
            button.querySelector('small').textContent = t(description);
            button.addEventListener('click', () => void openPanel(id, t(label)));
            section.append(button);
        }
    }

    // AI Hub (Keep-Alive root tab)
    const aiPanel = document.createElement('section');
    aiPanel.id = 'tt-ai-panel';
    aiPanel.className = 'tt-hub-panel';
    aiPanel.hidden = true;
    aiPanel.setAttribute('aria-label', t('AI'));
    aiPanel.tabIndex = -1;
    const aiStatusGroup = document.createElement('div');
    aiStatusGroup.className = 'tt-settings-group';
    const aiStatusCard = document.createElement('button');
    aiStatusCard.type = 'button';
    aiStatusCard.id = 'tt-ai-status-card';
    aiStatusCard.className = 'tt-status-row';
    aiStatusCard.innerHTML = `<span class="tt-status-dot-wrap"><span class="tt-status-dot" aria-hidden="true"></span></span><span class="tt-settings-copy"><strong id="tt-ai-status-title"></strong><small id="tt-ai-status-sub"></small></span>${icon('chevron')}`;
    aiStatusCard.addEventListener('click', () => void openPanel('rm_api_block', t('API Connections')));
    aiStatusGroup.append(aiStatusCard);
    aiPanel.append(aiStatusGroup);
    buildHubGroup(aiPanel, panelDefs.filter(item => item[5] === 'ai'));

    // Library Hub (Keep-Alive root tab — clean flat Telegram sections)
    const libraryPanel = document.createElement('section');
    libraryPanel.id = 'tt-library-panel';
    libraryPanel.className = 'tt-hub-panel';
    libraryPanel.hidden = true;
    libraryPanel.setAttribute('aria-label', t('Library'));
    libraryPanel.tabIndex = -1;
    buildHubGroup(libraryPanel, panelDefs.filter(item => item[5] === 'library'));

    // Settings Hub (Keep-Alive root tab — clean Telegram profile + flat sections)
    const more = document.createElement('section');
    more.id = 'tt-more-panel';
    more.className = 'tt-hub-panel';
    more.hidden = true;
    more.setAttribute('aria-label', t('Settings'));
    more.tabIndex = -1;

    const settingsIntro = document.createElement('div');
    settingsIntro.className = 'tt-settings-profile';
    settingsIntro.innerHTML = `<span class="tt-settings-avatar" aria-hidden="true">${icon('chat')}</span><div class="tt-settings-profile-copy"><strong>TauriTavern</strong><small></small></div>`;
    settingsIntro.querySelector('small').textContent = t('Make yourself at home');

    const settingsSearchWrap = document.createElement('div');
    settingsSearchWrap.className = 'tt-settings-search-wrap';
    const settingsSearch = document.createElement('label');
    settingsSearch.id = 'tt-settings-search';
    settingsSearch.innerHTML = `${icon('search')}<input type="search">`;
    settingsSearch.querySelector('input').placeholder = t('Search settings');
    settingsSearch.querySelector('input').setAttribute('aria-label', t('Search settings'));
    settingsSearchWrap.append(settingsSearch);

    const themeGroup = document.createElement('div');
    themeGroup.className = 'tt-settings-group';
    const themeHeading = document.createElement('h2');
    themeHeading.textContent = t('Color theme');
    const themeControl = document.createElement('div');
    themeControl.id = 'tt-theme-switcher';
    themeControl.className = 'tt-segmented';
    themeControl.setAttribute('role', 'radiogroup');
    themeControl.setAttribute('aria-label', t('Color theme'));
    const schemeLabels = [
        ['day', 'Day', 'sun'],
        ['night', 'Night', 'moon'],
        ['oled', 'OLED', 'contrast'],
    ];
    for (const [scheme, label, glyph] of schemeLabels) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.ttScheme = scheme;
        button.setAttribute('role', 'radio');
        button.innerHTML = `${icon(glyph)}<span></span>`;
        button.querySelector('span').textContent = t(label);
        button.addEventListener('click', () => setTheme(scheme));
        themeControl.append(button);
    }
    themeControl.addEventListener('keydown', event => {
        if (isComposingKeyboardEvent(event)) return;
        const index = COLOR_SCHEMES.indexOf(theme);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? COLOR_SCHEMES.length - 1
            : ['ArrowRight', 'ArrowDown'].includes(event.key) ? (index + 1) % COLOR_SCHEMES.length
                : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? (index + COLOR_SCHEMES.length - 1) % COLOR_SCHEMES.length : null;
        if (next === null) return;
        event.preventDefault();
        setTheme(COLOR_SCHEMES[next]);
        themeControl.querySelector(`[data-tt-scheme="${theme}"]`).focus();
    });
    themeGroup.append(themeHeading, themeControl);

    const languageRow = document.createElement('label');
    languageRow.id = 'tt-language-row';
    languageRow.className = 'tt-language-row';
    languageRow.hidden = true;
    languageRow.innerHTML = `<span class="tt-settings-icon" data-icon="globe">${icon('globe')}</span><span class="tt-settings-copy"><strong></strong></span><span id="tt-language-current" class="tt-row-value"></span><select id="tt-language-proxy"></select>`;
    languageRow.querySelector('strong').textContent = t('Interface language');
    const languageProxy = languageRow.querySelector('#tt-language-proxy');
    languageProxy.setAttribute('aria-label', t('Interface language'));
    languageProxy.addEventListener('change', () => {
        const nativeLang = document.getElementById('ui_language_select');
        if (!nativeLang || nativeLang.value === languageProxy.value) return;
        nativeLang.value = languageProxy.value;
        nativeLang.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
        syncLanguageRow();
    });
    function syncLanguageRow() {
        const nativeLang = document.getElementById('ui_language_select');
        const available = Boolean(nativeLang && nativeLang.options?.length);
        syncBooleanProperty(languageRow, 'hidden', !available);
        if (!available) return;
        if (languageProxy.options.length !== nativeLang.options.length) {
            languageProxy.replaceChildren(...[...nativeLang.options].map(opt => {
                const clone = document.createElement('option');
                clone.value = opt.value;
                clone.textContent = opt.textContent;
                return clone;
            }));
        }
        languageProxy.value = nativeLang.value;
        const selectedText = nativeLang.selectedOptions?.[0]?.textContent?.trim() || nativeLang.value;
        syncText(languageRow.querySelector('#tt-language-current'), selectedText);
    }
    themeGroup.append(languageRow);

    const currentChatGroup = document.createElement('div');
    currentChatGroup.className = 'tt-settings-group';
    const currentChatHeading = document.createElement('h2');
    currentChatHeading.textContent = t('Current conversation');
    const currentChat = document.createElement('button');
    currentChat.type = 'button';
    currentChat.id = 'tt-nav-chat';
    currentChat.className = 'tt-current-chat-row';
    currentChat.innerHTML = `<span class="tt-nav-chat-avatar" aria-hidden="true"></span><span class="tt-settings-copy"><strong id="tt-nav-chat-name"></strong><small id="tt-nav-chat-status"></small></span>${icon('chevron')}`;
    currentChat.addEventListener('click', () => void navigate('chat'));
    currentChatGroup.append(currentChatHeading, currentChat);

    const settingsDefaultGroups = document.createElement('div');
    settingsDefaultGroups.className = 'tt-settings-default-groups';
    settingsDefaultGroups.append(themeGroup, currentChatGroup);
    buildHubGroup(settingsDefaultGroups, panelDefs.filter(item => item[5] === 'more'));

    const settingsSearchResults = document.createElement('div');
    settingsSearchResults.className = 'tt-settings-search-results';
    settingsSearchResults.hidden = true;
    buildHubGroup(settingsSearchResults, panelDefs);

    const settingsEmpty = document.createElement('p');
    settingsEmpty.id = 'tt-settings-empty';
    settingsEmpty.setAttribute('role', 'status');
    settingsEmpty.textContent = t('No matching settings');
    settingsEmpty.hidden = true;

    more.append(settingsIntro, settingsSearchWrap, settingsDefaultGroups, settingsSearchResults, settingsEmpty);

    settingsSearch.querySelector('input').addEventListener('input', event => {
        const query = event.target.value.trim().toLocaleLowerCase();
        const searching = Boolean(query);
        settingsDefaultGroups.hidden = searching;
        settingsSearchResults.hidden = !searching;
        if (!searching) {
            settingsEmpty.hidden = true;
            return;
        }
        let found = false;
        for (const group of settingsSearchResults.querySelectorAll('.tt-settings-group')) {
            let groupFound = false;
            for (const button of group.querySelectorAll('button')) {
                button.hidden = !button.textContent.toLocaleLowerCase().includes(query);
                groupFound ||= !button.hidden;
            }
            group.hidden = !groupFound;
            found ||= groupFound;
        }
        settingsEmpty.hidden = found;
    });

    body.prepend(header);

    // Keep-alive container for Telegram-style settings pages.
    const pageSection = document.createElement('section');
    pageSection.id = 'tt-settings-page';
    pageSection.hidden = true;
    pageSection.tabIndex = -1;
    const pageCache = new Map();
    let settingsPage;

    // Dedicated single-extension Telegram subpage container (parks & restores cleanly).
    const extensionSection = document.createElement('section');
    extensionSection.id = 'tt-extension-page';
    extensionSection.hidden = true;
    extensionSection.tabIndex = -1;
    let activeExtensionLease = null;

    function releaseExtensionSubpage() {
        if (!activeExtensionLease) return;
        const { node, parent, nextSibling, previousDisplay } = activeExtensionLease;
        if (previousDisplay !== undefined) {
            if (previousDisplay) node.style.display = previousDisplay;
            else node.style.removeProperty('display');
        }
        if (parent) parent.insertBefore(node, nextSibling?.parentNode === parent ? nextSibling : null);
        activeExtensionLease = null;
        extensionSection.replaceChildren();
    }

    function mountExtensionSubpage(extKey) {
        releaseExtensionSubpage();
        const index = Number(extKey.split(':')[1]);
        const containers = [...document.querySelectorAll('#extensions_settings > .extension_container, #extensions_settings2 > .extension_container')];
        const container = containers[index];
        if (!container) throw new Error('Extension panel not found.');
        const target = container.querySelector(':scope > .inline-drawer > .inline-drawer-content')
            || container.querySelector('.inline-drawer-content')
            || container;
        activeExtensionLease = {
            node: target,
            parent: target.parentNode,
            nextSibling: target.nextSibling,
            previousDisplay: target.style.display,
        };
        target.style.display = 'block';
        const group = document.createElement('div');
        group.className = 'tt-ext-subpage-card drawer-content';
        group.append(target);
        extensionSection.replaceChildren(group);
        extensionSection.scrollTop = 0;
    }

    const actions = document.createElement('section');
    actions.id = 'tt-chat-actions';
    actions.hidden = true;
    actions.setAttribute('role', 'dialog');
    actions.setAttribute('aria-modal', 'true');
    actions.setAttribute('aria-label', t('Chat actions'));
    const actionScrim = document.createElement('button');
    actionScrim.id = 'tt-chat-action-scrim';
    actionScrim.type = 'button';
    actionScrim.hidden = true;
    actionScrim.setAttribute('aria-label', t('Close'));

    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'tt-roles-fab';
    fab.hidden = true;
    fab.setAttribute('aria-label', t('Create'));
    fab.setAttribute('aria-haspopup', 'dialog');
    fab.setAttribute('aria-controls', 'tt-chat-actions');
    fab.setAttribute('aria-expanded', 'false');
    fab.innerHTML = icon('pencil');

    body.append(aiPanel, libraryPanel, more, pageSection, extensionSection, tabs, actionScrim, actions, fab);

    const connectButton = document.createElement('button');
    connectButton.type = 'button';
    connectButton.id = 'tt-compose-connect';
    connectButton.setAttribute('aria-label', t('API Connections'));
    connectButton.innerHTML = icon('connection');
    connectButton.addEventListener('click', () => void openPanel('rm_api_block', t('API Connections')));
    document.getElementById('rightSendForm')?.append(connectButton);

    body.classList.add('tt-mobile-chat-shell');
    let view = 'roles';
    let activeRootTab = 'roles';
    let actionsOrigin;
    let searchingRoles = false;
    let panelTitle = '';
    let panelId = '';
    let rolesLoaded = false;
    const trail = [];
    let operation = 0;
    let disposed = false;
    let retry;
    let controller;

    const storedTheme = document.defaultView.localStorage.getItem('tt-chat-color-scheme');
    let theme = COLOR_SCHEMES.includes(storedTheme) ? storedTheme : 'day';
    const previousTheme = body.dataset.ttColorScheme;
    const chatSurface = document.getElementById('sheld');
    const previousInert = chatSurface.inert;

    const title = header.querySelector('#tt-chat-title');
    title.tabIndex = -1;
    const subtitle = header.querySelector('#tt-chat-subtitle');
    const backButton = header.querySelector('#tt-chat-back');
    const searchButton = header.querySelector('#tt-chat-search');
    const moreButton = header.querySelector('#tt-chat-more');
    const avatar = header.querySelector('#tt-chat-avatar');
    const feedback = header.querySelector('#tt-chat-feedback');
    const retryButton = feedback.querySelector('button');
    const heading = header.querySelector('.tt-chat-heading');
    const searchInput = header.querySelector('#tt-chat-search-input');

    searchInput.placeholder = t('Search');
    searchInput.setAttribute('aria-label', t('Search'));
    backButton.setAttribute('aria-label', t('Back'));
    moreButton.setAttribute('aria-label', t('Chat actions'));
    retryButton.textContent = t('Retry');

    function setTheme(next) {
        if (!COLOR_SCHEMES.includes(next)) return;
        theme = next;
        document.defaultView.localStorage.setItem('tt-chat-color-scheme', theme);
        renderTheme();
    }

    function renderTheme() {
        body.dataset.ttColorScheme = theme;
        for (const button of themeControl.querySelectorAll('button[data-tt-scheme]')) {
            const active = button.dataset.ttScheme === theme;
            button.setAttribute('aria-checked', String(active));
            button.tabIndex = active ? 0 : -1;
        }
    }

    function setActions(open, { restoreFocus = false } = {}) {
        actions.hidden = !open;
        actionScrim.hidden = !open;
        for (const origin of [moreButton, fab]) origin.setAttribute('aria-expanded', String(open && origin === actionsOrigin));
        chatSurface.inert = open || view !== 'chat';
        if (open) actions.querySelector('button')?.focus({ preventScroll: true });
        else if (restoreFocus) actionsOrigin?.focus({ preventScroll: true });
    }

    function openActions(items, origin) {
        actions.replaceChildren();
        for (const [label, glyph, action] of items) {
            const button = document.createElement('button');
            button.type = 'button';
            button.innerHTML = `${icon(glyph)}<span></span>`;
            button.querySelector('span').textContent = t(label);
            button.addEventListener('click', () => { setActions(false); void action(); });
            actions.append(button);
        }
        actionsOrigin = origin;
        actions.dataset.ttAnchor = origin === fab ? 'fab' : 'bar';
        setActions(true);
    }

    function changeView(target, direction = 'forward') {
        body.dataset.ttMotion = direction;
        if (target.view !== 'roles') closeRoleSearch({ render: false });
        view = target.view;
        if (ROOT_TABS.has(view)) activeRootTab = view;
        panelId = target.panelId || '';
        panelTitle = target.title || '';
        setActions(false);
    }

    function render() {
        if (disposed) return;
        const chat = getChat();
        const isRoot = ROOT_TABS.has(view);
        const connected = chat.connected !== false;
        syncBooleanProperty(connectButton, 'hidden', connected);
        syncAttribute(body, 'data-tt-connected', String(connected));
        syncAttribute(body, 'data-tt-chat-view', view);
        syncAttribute(body, 'data-tt-root-tab', String(isRoot));
        syncAttribute(body, 'data-tt-roles-search', String(view === 'roles' && searchingRoles));
        syncAttribute(body, 'data-tt-group-chat', String(Boolean(chat.group)));
        syncBooleanProperty(chatSurface, 'inert', view !== 'chat' || !actions.hidden);

        syncBooleanProperty(aiPanel, 'hidden', view !== 'ai');
        syncBooleanProperty(libraryPanel, 'hidden', view !== 'library');
        syncBooleanProperty(more, 'hidden', view !== 'more');
        syncBooleanProperty(pageSection, 'hidden', view !== 'page');
        syncBooleanProperty(extensionSection, 'hidden', view !== 'extension');
        syncBooleanProperty(tabs, 'hidden', !isRoot);

        if (view === 'page') settingsPage?.refresh();

        // Update AI tab live connection status row.
        syncText(aiStatusCard.querySelector('#tt-ai-status-title'), connected ? t('API Connected') : t('API Disconnected'));
        syncText(aiStatusCard.querySelector('#tt-ai-status-sub'), connected ? t('Ready to generate replies') : t('Tap to configure your API connection'));
        syncAttribute(aiStatusCard, 'data-tt-connected', String(connected));

        const routeMeta = routes.find(([route]) => route === view);
        const currentPanel = panelId.replace(/^native:/, '');
        syncText(title, view === 'chat' ? chat.title || t('Choose a character')
            : (view === 'panel' || view === 'page' || view === 'extension') ? panelTitle : t(routeMeta ? routeMeta[1] : 'Chats'));
        syncText(subtitle, view === 'chat' ? chat.status
            : view === 'history' ? chat.title
                : view === 'panel' ? t(panelDefs.find(([id]) => id === currentPanel)?.[2] || '') : '');

        const searching = view === 'roles' && searchingRoles;
        syncBooleanProperty(backButton, 'hidden', isRoot && !searching);
        syncBooleanProperty(heading, 'hidden', searching);
        const profileAvailable = view === 'chat' && !chat.group && Boolean(chat.title);
        syncAttribute(heading, 'role', profileAvailable ? 'button' : null);
        syncAttribute(heading, 'aria-label', profileAvailable ? `${t('Character profile')}: ${chat.title}` : null);
        heading.tabIndex = profileAvailable ? 0 : -1;
        syncBooleanProperty(searchInput, 'hidden', !searching);
        syncBooleanProperty(avatar, 'hidden', view !== 'chat');
        syncBooleanProperty(searchButton, 'hidden', view !== 'roles');
        if (syncAttribute(searchButton, 'aria-expanded', String(searchingRoles))) {
            searchButton.innerHTML = icon(searchingRoles ? 'close' : 'search');
        }
        syncAttribute(searchButton, 'aria-label', t(searchingRoles ? 'Close search' : 'Search'));
        syncBooleanProperty(moreButton, 'hidden', view !== 'chat');
        syncBooleanProperty(fab, 'hidden', view !== 'roles' || searchingRoles);

        const image = chat.avatar ? `url(${JSON.stringify(chat.avatar)})` : '';
        const initial = chat.title ? [...chat.title][0].toUpperCase() : 'T';
        syncText(avatar, image ? '' : initial);
        avatar.style.backgroundImage = image;
        syncText(currentChat.querySelector('.tt-nav-chat-avatar'), image ? '' : initial);
        currentChat.querySelector('.tt-nav-chat-avatar').style.backgroundImage = image;
        syncText(currentChat.querySelector('strong'), chat.title || t('Choose a character'));
        syncText(currentChat.querySelector('small'), chat.status);
        syncBooleanProperty(currentChatGroup, 'hidden', !chat.title);
        syncLanguageRow();

        const ownerTab = view === 'extension' ? 'library'
            : (view === 'panel' || view === 'page')
                ? (panelDefs.find(([id]) => id === currentPanel)?.[5] || activeRootTab)
                : (isRoot ? view : activeRootTab);
        for (const button of routeList.querySelectorAll('button')) {
            const active = button.dataset.ttRoute === ownerTab;
            syncAttribute(button, 'aria-current', active ? 'page' : null);
        }
    }

    function message(text, action) {
        feedback.hidden = !text;
        feedback.querySelector('span').textContent = text;
        retry = action;
        retryButton.hidden = !action;
    }

    /** Leave list search mode and clear the native filter it drove. */
    function closeRoleSearch({ render: rerender = true } = {}) {
        if (!searchingRoles) return false;
        searchingRoles = false;
        searchInput.value = '';
        const field = document.getElementById('character_search_bar');
        if (field && field.value) {
            field.value = '';
            field.dispatchEvent(new document.defaultView.Event('input', { bubbles: true }));
        }
        if (rerender) render();
        return true;
    }

    function startNewChat() {
        const reason = busy();
        if (reason) { message(reason); notify(reason); return; }
        document.getElementById('option_start_new_chat')?.click();
    }

    /** Things you do to this conversation, as in Telegram's chat menu. */
    function chatActionItems() {
        return [
            ['Start new chat', 'newChat', startNewChat],
            ['History', 'history', () => navigate('history')],
            ...(getChat().group ? [] : [['Character profile', 'user', () => openPanel('character-card', t('Character profile'))]]),
            ['World Info', 'book', () => openPanel('WorldInfo', t('World Info'))],
            ['API Connections', 'connection', () => openPanel('rm_api_block', t('API Connections'))],
        ];
    }

    function createActionItems() {
        return [
            ['Create New Character', 'userPlus', () => openPanel('character-create', t('Create New Character'))],
            ['Import Character from File', 'import', () => document.getElementById('character_import_button')?.click()],
            ['Import content from external URL', 'globe', () => document.getElementById('external_import_button')?.click()],
        ];
    }

    /**
     * Mount a Telegram-style settings page immediately from keep-alive cache
     * (0ms), or prepare first-time async lists safely before mounting.
     */
    async function showSettingsPage(id, signal) {
        let cached = pageCache.get(id);
        if (cached) {
            settingsPage = cached;
            if (pageSection.firstElementChild !== cached.element) {
                pageSection.replaceChildren(cached.element);
                pageSection.scrollTop = 0;
            }
            cached.refresh();
            await preparePage(id, signal);
            if (!disposed && !signal?.aborted && settingsPage === cached) cached.refresh();
            return;
        }
        pageSection.replaceChildren();
        await preparePage(id, signal);
        if (disposed || signal?.aborted) return;
        cached = renderSettingsPage({
            document, schema: settingsPages[id], translate: t,
            save: saveSettings,
            resolveBackgroundThumbnail,
            openNative: () => openPanel(`native:${id}`, panelTitle),
            openSubpage: (subId, label) => openPanel(subId, label),
        });
        pageCache.set(id, cached);
        settingsPage = cached;
        pageSection.replaceChildren(cached.element);
        pageSection.scrollTop = 0;
    }

    function currentRoute() {
        return { view, panelId, title: panelTitle };
    }

    function canOpen(target) {
        if (target !== 'roles' && target !== 'history') return true;
        const reason = busy();
        if (!reason) return true;
        message(reason);
        notify(reason);
        return false;
    }

    async function present(target, { direction = 'forward', history = 'push', recovering = false } = {}) {
        if (disposed) return;
        const previous = currentRoute();
        const previousTrail = [...trail];
        const changed = previous.view !== target.view || previous.panelId !== (target.panelId || '');
        if (changed && history === 'back') {
            trail.pop();
        } else if (changed && history === 'push') {
            if (ROOT_TABS.has(target.view)) {
                trail.length = 0;
            } else if (target.view === 'chat') {
                trail.splice(0, trail.length, { view: 'roles' });
            } else {
                trail.push(previous);
            }
        }
        const ticket = ++operation;
        controller?.abort();
        const request = new document.defaultView.AbortController();
        controller = request;

        if (previous.view === 'extension' && target.view !== 'extension') {
            releaseExtensionSubpage();
        }
        if (previous.view === 'panel' || previous.view === 'history' || (previous.view === 'roles' && target.view !== 'roles')) {
            closePanels();
        }
        if (changed) settingsPage?.closeSheet();
        if (target.view !== 'page') {
            settingsPage = undefined;
            pageSection.replaceChildren();
        }

        const effectiveDirection = ROOT_TABS.has(target.view) && ROOT_TABS.has(previous.view) ? 'tab' : direction;
        changeView(target, effectiveDirection);

        let action = null;
        let showLoading = false;
        if (target.view === 'roles') {
            const cached = rolesLoaded;
            action = async signal => {
                await showCharacters(signal, { cached });
                if (!signal?.aborted) rolesLoaded = true;
            };
            showLoading = !cached;
        } else if (target.view === 'history') {
            action = showHistory;
            showLoading = true;
        } else if (target.view === 'panel') {
            action = signal => showPanel(target.panelId, signal);
            showLoading = false;
        } else if (target.view === 'page') {
            action = signal => showSettingsPage(target.panelId, signal);
            showLoading = false;
        } else if (target.view === 'extension') {
            action = async () => mountExtensionSubpage(target.panelId);
            showLoading = false;
        }

        message(showLoading ? t('Loading…') : '');
        pageSection.setAttribute('aria-busy', 'false');
        render();
        try {
            if (action) await action(request.signal);
            if (disposed || ticket !== operation) return;
            message('');
            render();
            if (changed && !ROOT_TABS.has(target.view)) title.focus({ preventScroll: true });
        } catch (error) {
            if (disposed || ticket !== operation || request.signal.aborted) return;
            closePanels();
            if (changed && !recovering) {
                trail.splice(0, trail.length, ...previousTrail);
                await present(previous, { direction: 'back', history: 'replace', recovering: true });
            }
            message(`${t('Could not open this view.')} ${error.message}`,
                () => present(target, { direction, history }));
            render();
        }
    }

    async function navigate(target, { direction = 'forward' } = {}) {
        if (disposed) return;
        if (!routes.some(([route]) => route === target)) throw new Error(`Unknown chat view: ${target}`);
        if (!canOpen(target)) return;
        await present({ view: target }, { direction });
    }

    async function openPanel(id, label) {
        if (disposed) return;
        if (id === 'app-settings') {
            const signal = controller?.signal;
            try { await showPanel(id, signal); }
            catch (error) {
                if (!disposed && !signal?.aborted) message(`${t('Could not open this view.')} ${error.message}`, () => openPanel(id, label));
            }
            return;
        }
        if (id.startsWith('extension:')) {
            await present({ view: 'extension', panelId: id, title: label });
            return;
        }
        if (settingsPages[id]) {
            await present({ view: 'page', panelId: id, title: label });
            return;
        }
        await present({ view: 'panel', panelId: id, title: label });
    }

    function back() {
        if (!actions.hidden) {
            setActions(false, { restoreFocus: true });
            return true;
        }
        if (view === 'page' && settingsPage?.closeSheet()) return true;
        if (view === 'roles' && closeRoleSearch()) {
            searchButton.focus({ preventScroll: true });
            return true;
        }
        if (disposed || view === 'roles') return false;
        if (ROOT_TABS.has(view)) {
            void present({ view: 'roles' }, { direction: 'tab', history: 'replace' });
            return true;
        }
        const target = trail.at(-1) || { view: activeRootTab || 'roles' };
        if (!canOpen(target.view)) return true;
        void present(target, { direction: 'back', history: 'back' });
        return true;
    }

    function chatChanged() {
        if (view === 'roles' || view === 'history') void present({ view: 'chat' });
        else render();
    }

    // Telegram-style header tap opens Character Profile from an active 1-on-1 chat.
    const openChatProfile = () => {
        if (heading.getAttribute('role') === 'button') {
            void openPanel('character-card', t('Character profile'));
        }
    };
    avatar.addEventListener('click', openChatProfile);
    heading.addEventListener('click', openChatProfile);
    heading.addEventListener('keydown', event => {
        if (isComposingKeyboardEvent(event) || !['Enter', ' '].includes(event.key)) return;
        if (heading.getAttribute('role') !== 'button') return;
        event.preventDefault();
        openChatProfile();
    });

    backButton.addEventListener('click', () => (requestBack || back)());
    actionScrim.addEventListener('click', () => setActions(false, { restoreFocus: true }));

    const onKeyDown = event => {
        if (isComposingKeyboardEvent(event)) return;
        if (event.key === 'Escape' && !actions.hidden) {
            event.preventDefault();
            event.stopImmediatePropagation();
            back();
            return;
        }
        if (!actions.hidden) {
            const buttons = [...actions.querySelectorAll('button')];
            const index = buttons.indexOf(document.activeElement);
            if (event.key === 'Tab' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                event.stopImmediatePropagation();
                const delta = event.key === 'ArrowUp' || event.key === 'Tab' && event.shiftKey ? -1 : 1;
                buttons[(index + delta + buttons.length) % buttons.length].focus();
            }
        }
    };
    document.addEventListener('keydown', onKeyDown, true);

    for (const surface of [header, tabs, actions, fab]) {
        for (const event of ['mousedown', 'touchstart']) {
            surface.addEventListener(event, event => event.stopPropagation());
        }
    }

    const toggleActions = (origin, items) => {
        if (!actions.hidden && actionsOrigin === origin) setActions(false, { restoreFocus: true });
        else openActions(items(), origin);
    };
    moreButton.addEventListener('click', () => toggleActions(moreButton, chatActionItems));
    fab.addEventListener('click', () => toggleActions(fab, createActionItems));

    const nativeSearch = () => document.getElementById('character_search_bar');
    /** Mirror the app-bar query into the native field, which owns filtering. */
    function syncSearch() {
        const field = nativeSearch();
        if (!field || field.value === searchInput.value) return;
        field.value = searchInput.value;
        field.dispatchEvent(new document.defaultView.Event('input', { bubbles: true }));
    }
    searchInput.addEventListener('input', syncSearch);
    searchInput.addEventListener('keydown', event => {
        if (isComposingKeyboardEvent(event)) return;
        if (event.key === 'Enter') searchInput.blur();
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeRoleSearch();
        searchButton.focus({ preventScroll: true });
    });
    searchButton.addEventListener('click', () => {
        if (searchingRoles && searchInput.value) {
            searchInput.value = '';
            syncSearch();
            searchInput.focus({ preventScroll: true });
            return;
        }
        if (searchingRoles) {
            closeRoleSearch();
            searchButton.focus({ preventScroll: true });
            return;
        }
        searchingRoles = true;
        searchInput.value = nativeSearch()?.value || '';
        render();
        searchInput.focus({ preventScroll: true });
    });
    retryButton.addEventListener('click', () => void retry?.());
    const unsubscribe = subscribeChatChanged(chatChanged);
    renderTheme();
    render();
    const ready = navigate('roles');

    return {
        ready, navigate, openPanel, back, refresh: render, chatChanged, setTheme,
        panelClosed() {
            if (view === 'roles') void present({ view: 'roles' }, { history: 'replace' });
            else if (view === 'history' || view === 'panel') back();
        },
        dispose() {
            disposed = true;
            operation++;
            controller?.abort();
            unsubscribe();
            releaseExtensionSubpage();
            closePanels();
            document.removeEventListener('keydown', onKeyDown, true);
            header.remove();
            tabs.remove();
            aiPanel.remove();
            libraryPanel.remove();
            more.remove();
            actions.remove();
            actionScrim.remove();
            fab.remove();
            for (const page of pageCache.values()) page.dispose();
            pageCache.clear();
            settingsPage = undefined;
            pageSection.remove();
            extensionSection.remove();
            connectButton.remove();
            body.classList.remove('tt-mobile-chat-shell');
            delete body.dataset.ttChatView;
            delete body.dataset.ttRootTab;
            delete body.dataset.ttConnected;
            delete body.dataset.ttMotion;
            delete body.dataset.ttRolesSearch;
            delete body.dataset.ttGroupChat;
            if (previousTheme === undefined) delete body.dataset.ttColorScheme;
            else body.dataset.ttColorScheme = previousTheme;
            chatSurface.inert = previousInert;
        },
    };
}
