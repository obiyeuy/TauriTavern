import { mobileChatIcon as icon } from './mobile-chat-icons.js';
import { syncAttribute, syncBooleanProperty, syncText } from './mobile-chat-dom.js';
import { renderSettingsPage } from './mobile-settings-page.js';
import { isComposingKeyboardEvent } from './util/keyboard-event.js';
import { mobileSettingsNavigation } from './mobile-settings-schema.js';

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
    preparePage = async () => {}, saveSettings, getCharacterGroup = () => '', clearCharacterGroup = () => {},
    onBackdropChange = () => {}, toggleFavorite = async () => {}, generation = {},
}) {
    const body = document.body;
    const t = translate;
    const panels = mobileSettingsNavigation;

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
        ['history', 'Conversation archives', 'history'],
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
        button.addEventListener('click', () => {
            if (view === target && routeReady) return;
            void navigate(target);
        });
        routeList.append(button);
    }
    tabs.append(routeList);

    function buildHubGroup(container, items) {
        let section;
        let previousGroup;
        for (const { id, title: label, description, icon: glyph, group } of items) {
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
            button.dataset.ttSettingKey = id;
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
    buildHubGroup(aiPanel, panels.filter(item => item.tab === 'ai'));

    // Library Hub (Keep-Alive root tab)
    const libraryPanel = document.createElement('section');
    libraryPanel.id = 'tt-library-panel';
    libraryPanel.className = 'tt-hub-panel';
    libraryPanel.hidden = true;
    libraryPanel.setAttribute('aria-label', t('Library'));
    libraryPanel.tabIndex = -1;
    buildHubGroup(libraryPanel, panels.filter(item => item.tab === 'library'));

    // Settings Hub (Keep-Alive root tab)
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
    themeGroup.append(themeHeading, themeControl);

    const selectSheet = document.createElement('div');
    selectSheet.id = 'tt-global-select-sheet';
    selectSheet.className = 'tt-sp-sheet';
    selectSheet.hidden = true;
    selectSheet.innerHTML = `<button type="button" class="tt-sp-sheet-scrim" tabindex="-1"></button>
        <div class="tt-sp-dialog" role="dialog" aria-modal="true" aria-labelledby="tt-global-select-title" tabindex="-1">
            <div class="tt-sp-grabber" aria-hidden="true"></div>
            <h3 id="tt-global-select-title"></h3>
            <div class="tt-sp-sheet-body"></div>
            <div class="tt-sp-actions"><button type="button"></button></div>
        </div>`;
    const selectSheetTitle = selectSheet.querySelector('#tt-global-select-title');
    const selectSheetBody = selectSheet.querySelector('.tt-sp-sheet-body');
    const selectSheetDialog = selectSheet.querySelector('.tt-sp-dialog');
    const selectSheetCancel = selectSheet.querySelector('.tt-sp-actions button');
    selectSheet.querySelector('.tt-sp-sheet-scrim').setAttribute('aria-label', t('Close'));
    selectSheetCancel.textContent = t('Cancel');
    let selectSheetOrigin = null;

    function closeSelectSheet() {
        if (selectSheet.hidden) return false;
        selectSheet.hidden = true;
        selectSheetBody.replaceChildren();
        selectSheetOrigin?.focus?.({ preventScroll: true });
        selectSheetOrigin = null;
        return true;
    }
    selectSheet.querySelector('.tt-sp-sheet-scrim').addEventListener('click', () => closeSelectSheet());
    selectSheetCancel.addEventListener('click', () => closeSelectSheet());

    function selectTitleOf(select, explicit) {
        if (explicit) return explicit;
        const aria = select.getAttribute('aria-label')?.trim();
        if (aria) return aria;
        if (select.id) {
            const label = document.querySelector(`label[for="${select.id}"]`)?.textContent?.trim();
            if (label) return label;
        }
        const ancestorLabel = select.closest('label')?.querySelector('span, strong')?.textContent?.trim();
        return ancestorLabel || select.title?.trim() || t('Select option');
    }

    function openSelectSheet(select, { title, origin, onSelect } = {}) {
        if (!select || select.multiple) return;
        const options = [...select.options].filter(opt => !opt.hidden);
        if (!options.length) return;
        selectSheetTitle.textContent = selectTitleOf(select, title);
        selectSheetBody.replaceChildren();
        const list = document.createElement('div');
        list.className = 'tt-sp-options';
        list.setAttribute('role', 'radiogroup');
        list.setAttribute('aria-labelledby', selectSheetTitle.id);

        const buttons = [];
        for (const opt of options) {
            const optionBtn = document.createElement('button');
            optionBtn.type = 'button';
            optionBtn.className = 'tt-sp-option';
            optionBtn.setAttribute('role', 'radio');
            optionBtn.setAttribute('aria-checked', String(opt.selected));
            optionBtn.disabled = opt.disabled;
            optionBtn.innerHTML = '<span class="tt-sp-radio" aria-hidden="true"></span><span></span>';
            const label = (opt.textContent || opt.label || opt.value).trim();
            optionBtn.lastElementChild.textContent = label;
            optionBtn.addEventListener('click', () => {
                if (select.value !== opt.value) {
                    select.value = opt.value;
                    select.dispatchEvent(new document.defaultView.Event('input', { bubbles: true }));
                    select.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
                }
                onSelect?.();
                closeSelectSheet();
            });
            buttons.push(optionBtn);
            list.append(optionBtn);
        }

        if (options.length > 8) {
            const searchField = document.createElement('input');
            searchField.type = 'search';
            searchField.className = 'tt-sp-filter';
            searchField.placeholder = t('Filter options');
            searchField.setAttribute('aria-label', t('Filter options'));
            const empty = document.createElement('p');
            empty.className = 'tt-sp-options-empty';
            empty.textContent = t('No matching options.');
            empty.hidden = true;
            searchField.addEventListener('input', () => {
                const query = searchField.value.trim().toLowerCase();
                let visibleCount = 0;
                for (const btn of buttons) {
                    const matched = !query || btn.lastElementChild.textContent.toLowerCase().includes(query);
                    btn.hidden = !matched;
                    if (matched) visibleCount += 1;
                }
                empty.hidden = visibleCount > 0;
            });
            selectSheetBody.append(searchField, list, empty);
        } else {
            selectSheetBody.append(list);
        }

        selectSheetOrigin = origin || select;
        selectSheet.hidden = false;
        const checked = list.querySelector('[aria-checked="true"]');
        (checked || selectSheetDialog).focus?.({ preventScroll: true });
    }

    const languageRow = document.createElement('button');
    languageRow.type = 'button';
    languageRow.id = 'tt-language-row';
    languageRow.className = 'tt-language-row';
    languageRow.hidden = true;
    languageRow.innerHTML = `<span class="tt-settings-icon" data-icon="globe">${icon('globe')}</span><span class="tt-settings-copy"><strong></strong></span><span id="tt-language-current" class="tt-row-value"></span>`;
    languageRow.querySelector('strong').textContent = t('Interface language');
    function syncLanguageRow() {
        const nativeLang = document.getElementById('ui_language_select');
        const available = Boolean(nativeLang && nativeLang.options?.length);
        syncBooleanProperty(languageRow, 'hidden', !available);
        if (!available) return;
        const selectedText = nativeLang.selectedOptions?.[0]?.textContent?.trim() || nativeLang.value;
        syncText(languageRow.querySelector('#tt-language-current'), selectedText);
    }
    languageRow.addEventListener('click', () => {
        const nativeLang = document.getElementById('ui_language_select');
        if (!nativeLang || !nativeLang.options?.length) return;
        openSelectSheet(nativeLang, { title: t('Interface language'), origin: languageRow, onSelect: syncLanguageRow });
    });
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
    buildHubGroup(settingsDefaultGroups, panels.filter(item => item.tab === 'more'));

    const settingsSearchResults = document.createElement('div');
    settingsSearchResults.className = 'tt-settings-search-results';
    settingsSearchResults.hidden = true;
    buildHubGroup(settingsSearchResults, panels);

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

    const pageSection = document.createElement('section');
    pageSection.id = 'tt-settings-page';
    pageSection.hidden = true;
    pageSection.tabIndex = -1;
    const pageCache = new Map();
    let settingsPage;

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

    body.append(aiPanel, libraryPanel, more, pageSection, tabs, actionScrim, actions, fab, selectSheet);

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
    let searchingPage = false;
    let panelTitle = '';
    let panelId = '';
    let panelAnchor = '';
    let rolesLoaded = false;
    let routeReady = false;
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
        }
        onBackdropChange();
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

    const CORE_BODY_IDS = new Set([
        'sheld', 'top-settings-holder', 'top-bar', 'movingDivs', 'bg1', 'bg_custom', 'bg_tabs',
        'toast-container', 'shadow_popup', 'dialogue_popup', 'select_chat_popup', 'loading-overlay',
        'curtain', 'world_popup', 'character_popup',
    ]);
    function isCoreBodyElement(el) {
        if (!el || el.nodeType !== 1) return true;
        const tag = el.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'TEMPLATE' || tag === 'DIALOG') return true;
        if (el.id && (el.id.startsWith('tt-') || CORE_BODY_IDS.has(el.id))) return true;
        return el.matches?.('.popup, .popup_outer, .tt-select-sheet, .tt-hub-panel, [name="templatesAndPopupsWrapper"]') || false;
    }
    function findForeignFixedOverlays() {
        const win = document.defaultView;
        return Array.from(body.children || []).filter(el => {
            if (isCoreBodyElement(el)) return false;
            if (el.style?.position === 'fixed') return true;
            try {
                if (win?.getComputedStyle?.(el)?.position === 'fixed') return true;
            } catch {}
            return Boolean(el.querySelector?.('[style*="fixed"]'));
        });
    }
    function syncForeignOverlays() {
        if (disposed) return;
        if (view !== 'chat') {
            for (const el of findForeignFixedOverlays()) {
                el.dataset.ttHiddenOverlay = 'true';
            }
        } else {
            for (const el of document.querySelectorAll('[data-tt-hidden-overlay="true"]')) {
                delete el.dataset.ttHiddenOverlay;
            }
        }
    }
    const MOBILE_BUTTON_LABELS = [
        ['#ui_preset_import_button', 'Import'],
        ['#ui_preset_export_button', 'Export'],
        ['#ui-preset-delete-button', 'Delete'],
        ['#ui-preset-update-button', 'Save'],
        ['#ui-preset-save-button', 'Save as'],
        ['#rm_button_create', 'Create'],
        ['#character_import_button', 'Import'],
        ['#external_import_button', 'URL'],
        ['#rm_button_group_chats', 'Group'],
        ['#charListGridToggle', 'View'],
        ['#bulkEditButton', 'Bulk'],
        ['.rm_tag_controls .filterByFavorites', 'Favorites'],
        ['.rm_tag_controls .filterByGroups', 'Groups'],
        ['.rm_tag_controls .filterByFolder', 'Folders'],
        ['.rm_tag_controls .manageTags', 'Tags'],
        ['.rm_tag_controls .showTagList', 'Filter'],
        ['.rm_tag_controls .clearAllFilters', 'Clear'],
    ];
    function syncMobileButtonLabels() {
        for (const [selector, key] of MOBILE_BUTTON_LABELS) {
            for (const el of document.querySelectorAll(selector)) {
                syncAttribute(el, 'data-tt-mobile-label', t(key));
            }
        }
    }

    function changeView(target, direction = 'forward') {
        body.dataset.ttMotion = direction;
        if (target.view !== 'roles') closeRoleSearch({ render: false });
        if (target.view !== 'page') searchingPage = false;
        view = target.view;
        if (ROOT_TABS.has(view)) activeRootTab = view;
        panelId = target.panelId || '';
        panelAnchor = target.anchor || '';
        panelTitle = target.title || '';
        setActions(false);
        syncForeignOverlays();
    }

    function render() {
        if (disposed) return;
        const chat = getChat();
        const isRoot = ROOT_TABS.has(view);
        const connected = chat.connected !== false;
        syncBooleanProperty(connectButton, 'hidden', connected);
        syncAttribute(body, 'data-tt-connected', String(connected));
        if (syncAttribute(body, 'data-tt-chat-view', view)) onBackdropChange();
        syncAttribute(body, 'data-tt-root-tab', String(isRoot));
        syncAttribute(body, 'data-tt-roles-search', String(view === 'roles' && searchingRoles));
        const canSearchPage = view === 'page' && Boolean(settingsPage?.searchable);
        syncAttribute(body, 'data-tt-page-search', String(canSearchPage && searchingPage));
        syncAttribute(body, 'data-tt-group-chat', String(Boolean(chat.group)));
        // CHARACTER_PAGE_LOADED refreshes the shell, so the FAB can clear the pager without a body :has().
        syncAttribute(body, 'data-tt-roles-paged', String(Boolean(
            document.querySelector('#rm_print_characters_pagination .paginationjs-pages li:not(.disabled)'))));
        syncBooleanProperty(chatSurface, 'inert', view !== 'chat' || !actions.hidden);

        syncBooleanProperty(aiPanel, 'hidden', view !== 'ai');
        syncBooleanProperty(libraryPanel, 'hidden', view !== 'library');
        if (view === 'panel' || view === 'roles') syncMobileButtonLabels();
        syncBooleanProperty(more, 'hidden', view !== 'more');
        syncBooleanProperty(pageSection, 'hidden', view !== 'page');
        syncBooleanProperty(tabs, 'hidden', !isRoot);

        if (view === 'page') settingsPage?.refresh();

        syncText(aiStatusCard.querySelector('#tt-ai-status-title'), connected ? t('API Connected') : t('API Disconnected'));
        syncText(aiStatusCard.querySelector('#tt-ai-status-sub'), connected ? t('Ready to generate replies') : t('Tap to configure your API connection'));
        syncAttribute(aiStatusCard, 'data-tt-connected', String(connected));

        const routeMeta = routes.find(([route]) => route === view);
        const currentPanel = panelId.replace(/^native:/, '');
        const effectiveTitle = (view === 'chat' && pendingChat?.title) ? pendingChat.title : chat.title;
        const effectiveStatus = (view === 'chat' && pendingChat) ? t('Loading…') : chat.status;
        syncText(title, view === 'roles' ? getCharacterGroup() || t('Chats')
            : view === 'chat' ? effectiveTitle || t('Choose a character')
                : view === 'panel' || view === 'page' ? panelTitle : t(routeMeta ? routeMeta[1] : 'Chats'));
        // A native panel opened at one of its sections is a subpage: its parent's
        // description would mislabel it, so only the panel's own page shows one.
        const panelMeta = view === 'panel' ? panels.find(panel => t(panel.title) === panelTitle
            && (panel.id === currentPanel || panel.target === panelId)) : undefined;
        syncText(subtitle, view === 'chat' ? effectiveStatus
            : view === 'history' ? chat.title
                : panelMeta ? t(panelMeta.description || '') : '');

        const searching = view === 'roles' && searchingRoles;
        syncBooleanProperty(backButton, 'hidden', isRoot && trail.length === 0 && !searching && !(view === 'roles' && getCharacterGroup()));
        syncBooleanProperty(heading, 'hidden', searching);
        syncBooleanProperty(searchInput, 'hidden', !searching);
        syncBooleanProperty(avatar, 'hidden', view !== 'chat');
        syncBooleanProperty(searchButton, 'hidden', view !== 'roles' && !canSearchPage);
        const searchActive = (view === 'roles' && searchingRoles) || (canSearchPage && searchingPage);
        if (syncAttribute(searchButton, 'aria-expanded', String(searchActive))) {
            searchButton.innerHTML = icon(searchActive ? 'close' : 'search');
        }
        syncAttribute(searchButton, 'aria-label', t(searchActive ? 'Close search' : 'Search'));
        syncBooleanProperty(moreButton, 'hidden', view !== 'chat');
        syncBooleanProperty(fab, 'hidden', view !== 'roles' || searchingRoles);

        const headerAvatarSrc = (view === 'chat' && pendingChat?.avatar) ? pendingChat.avatar : chat.avatar;
        const headerImage = headerAvatarSrc ? `url(${JSON.stringify(headerAvatarSrc)})` : '';
        const headerInitial = effectiveTitle ? [...effectiveTitle][0].toUpperCase() : 'T';
        syncText(avatar, headerImage ? '' : headerInitial);
        avatar.style.backgroundImage = headerImage;
        const image = chat.avatar ? `url(${JSON.stringify(chat.avatar)})` : '';
        const initial = chat.title ? [...chat.title][0].toUpperCase() : 'T';
        syncText(currentChat.querySelector('.tt-nav-chat-avatar'), image ? '' : initial);
        currentChat.querySelector('.tt-nav-chat-avatar').style.backgroundImage = image;
        syncText(currentChat.querySelector('strong'), chat.title || t('Choose a character'));
        syncText(currentChat.querySelector('small'), chat.status);
        syncBooleanProperty(currentChatGroup, 'hidden', !chat.title);
        syncLanguageRow();

        const ownerTab = (view === 'panel' || view === 'page')
            ? (panels.find(panel => panel.id === currentPanel)?.tab || activeRootTab)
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

    function chatActionItems() {
        const pinned = Boolean(getChat().favorite);
        return [
            [pinned ? 'Unpin & unfavorite' : 'Pin & favorite', 'pin', async () => { await toggleFavorite(); render(); }],
            ['New conversation', 'newChat', startNewChat],
            ['Conversation archives', 'history', () => navigate('history')],
            ...(getChat().group ? [] : [['Character profile', 'user', () => openPanel('character-card', t('Character profile'))]]),
            ['World Info', 'book', () => openPanel('WorldInfo', t('World Info'))],
            ['API Connections', 'connection', () => openPanel('rm_api_block', t('API Connections'))],
            ['Clear floating widgets', 'close', () => {
                const overlays = findForeignFixedOverlays();
                for (const el of overlays) el.remove();
                notify(overlays.length ? t('Cleared floating widgets') : t('No floating widgets found'));
            }],
        ];
    }

    function createActionItems() {
        return [
            ['Create New Character', 'userPlus', () => openPanel('character-create', t('Create New Character'))],
            ['Import Character from File', 'import', () => document.getElementById('character_import_button')?.click()],
            ['Import content from external URL', 'globe', () => document.getElementById('external_import_button')?.click()],
            ['Manage groups', 'layers', () => document.querySelector('#tt-character-groups .tt-folder-manage')?.click()],
        ];
    }

    async function showSettingsPage(id, signal, state) {
        const schema = settingsPages[id];
        const nativePanel = schema.nativePanel || id;
        searchingPage = Boolean(state?.query);
        let cached = !state && pageCache.get(id);
        if (cached) {
            const prep = preparePage(nativePanel, signal);
            if (prep && typeof prep.then === 'function') {
                void prep.then(() => {
                    if (!disposed && !signal?.aborted && settingsPage === cached) {
                        cached.refresh();
                    }
                });
            }
            settingsPage = cached;
            if (pageSection.firstElementChild !== cached.element) {
                pageSection.replaceChildren(cached.element);
                pageSection.scrollTop = 0;
            }
            cached.refresh();
            return;
        }
        pageSection.replaceChildren();
        await preparePage(nativePanel, signal);
        if (disposed || signal?.aborted) return;
        pageCache.get(id)?.dispose();
        cached = renderSettingsPage({
            document, schema, translate: t, state,
            save: saveSettings,
            openNative: () => openPanel(`native:${nativePanel}`, panelTitle),
            openPage: openPanel,
        });
        pageCache.set(id, cached);
        settingsPage = cached;
        pageSection.replaceChildren(cached.element);
        pageSection.scrollTop = 0;
    }

    function scrollContainer() {
        if (view === 'page') return pageSection;
        if (view === 'ai') return aiPanel;
        if (view === 'library') return libraryPanel;
        if (view === 'more') return more;
        if (view === 'roles') return document.getElementById('rm_print_characters_block');
        if (view === 'chat') return document.getElementById('chat');
        if (view === 'history') return document.getElementById('select_chat_div');
        const panel = document.getElementById(panelId.replace(/^native:/, ''))
            || document.querySelector('#top-settings-holder > .drawer > .drawer-content.openDrawer');
        return panel?.querySelector('.scrollableInner') || panel;
    }

    function currentRoute() {
        return {
            view, panelId, title: panelTitle, anchor: panelAnchor,
            scrollTop: scrollContainer()?.scrollTop || 0,
            focusKey: document.activeElement?.closest('[data-tt-setting-key]')?.dataset.ttSettingKey,
            settingsState: settingsPage?.getState?.(),
        };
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
        const changed = previous.view !== target.view || previous.panelId !== (target.panelId || '') || previous.anchor !== (target.anchor || '');
        routeReady = false;
        if (changed && history === 'back') {
            trail.pop();
        } else if (changed && history === 'push') {
            if (direction === 'tab' || target.view === 'roles' || (ROOT_TABS.has(target.view) && ROOT_TABS.has(previous.view))) {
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

        if (previous.view === 'panel' || previous.view === 'history'
            || (previous.view === 'roles' && target.view !== 'roles')
            || (previous.view === 'chat' && target.view !== 'chat')) {
            closePanels();
        }
        if (target.view !== 'page') {
            settingsPage?.closeSheet();
            settingsPage = undefined;
            pageSection.replaceChildren();
        }

        const effectiveDirection = ROOT_TABS.has(target.view) && ROOT_TABS.has(previous.view) ? 'tab' : direction;
        changeView(target, effectiveDirection);

        let action = null;
        let showLoading = false;
        if (target.view === 'roles') {
            const cached = rolesLoaded && previous.view !== 'roles';
            action = async signal => {
                await showCharacters(signal, { cached });
                rolesLoaded = true;
            };
            showLoading = !cached;
        } else if (target.view === 'history') {
            action = showHistory;
            showLoading = true;
        } else if (target.view === 'panel') {
            action = signal => showPanel(target.panelId, signal, { anchor: target.anchor });
            showLoading = false;
        } else if (target.view === 'page') {
            action = signal => showSettingsPage(target.panelId, signal, target.settingsState);
            showLoading = false;
        }

        message(showLoading ? t('Loading…') : '');
        pageSection.setAttribute('aria-busy', 'false');
        render();
        try {
            if (action) await action(request.signal);
            if (disposed || ticket !== operation) return;
            message('');
            routeReady = true;
            render();
            const scroller = scrollContainer();
            if (scroller && !target.anchor && target.scrollTop !== undefined) scroller.scrollTop = target.scrollTop || 0;
            const restored = target.focusKey && [...document.querySelectorAll('[data-tt-setting-key]')]
                .find(node => node.dataset.ttSettingKey === target.focusKey && !node.closest('[hidden]'));
            if (restored) restored.focus({ preventScroll: true });
            else if (changed && !target.anchor && !ROOT_TABS.has(target.view)) title.focus({ preventScroll: true });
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

    async function openPanel(id, label, options = {}) {
        if (disposed) return;
        const destination = panels.find(panel => panel.id === id);
        const anchor = options.anchor || destination?.anchor;
        const resolvedTitle = label || (destination ? t(destination.title) : t(settingsPages[id]?.title || id));
        id = destination?.target || id;
        if (id === 'app-settings') {
            const signal = controller?.signal;
            try { await showPanel(id, signal); }
            catch (error) {
                if (!signal?.aborted) message(`${t('Could not open this view.')} ${error.message}`, () => openPanel(id, resolvedTitle));
            }
            return;
        }
        if (settingsPages[id] && !anchor) {
            await present({ view: 'page', panelId: id, title: resolvedTitle });
            return;
        }
        await present({ view: 'panel', panelId: id, title: resolvedTitle, anchor });
    }

    function back() {
        if (closeSelectSheet()) return true;
        if (!actions.hidden) {
            setActions(false, { restoreFocus: true });
            return true;
        }
        if (view === 'page' && settingsPage?.closeSheet()) return true;
        if (view === 'page' && searchingPage) {
            searchingPage = false;
            const input = pageSection.querySelector('.tt-sp-search input');
            if (input && input.value) {
                input.value = '';
                input.dispatchEvent(new document.defaultView.Event('input', { bubbles: true }));
            }
            render();
            return true;
        }
        if (view === 'roles' && closeRoleSearch()) {
            searchButton.focus({ preventScroll: true });
            return true;
        }
        if (view === 'roles' && getCharacterGroup()) {
            clearCharacterGroup();
            return true;
        }
        if (disposed || view === 'roles') return false;
        if (trail.length > 0) {
            const target = trail.at(-1);
            if (!canOpen(target.view)) return true;
            void present(target, { direction: 'back', history: 'back' });
            return true;
        }
        if (ROOT_TABS.has(view)) {
            void present({ view: 'roles' }, { direction: 'tab', history: 'replace' });
            return true;
        }
        return false;
    }

    const genStatus = document.createElement('div');
    genStatus.id = 'tt-gen-status';
    genStatus.className = 'tt-gen-status';
    genStatus.setAttribute('role', 'status');
    genStatus.setAttribute('aria-live', 'polite');
    genStatus.hidden = true;
    const sheldEl = document.getElementById('sheld');
    const formSheldEl = document.getElementById('form_sheld');
    if (sheldEl && formSheldEl && formSheldEl.parentNode === sheldEl) {
        sheldEl.insertBefore(genStatus, formSheldEl);
    }

    let genTimer = null;
    let genStartedAt = 0;
    const clearGenTimer = () => {
        if (!genTimer) return;
        const clearInt = document.defaultView?.clearInterval || clearInterval;
        clearInt(genTimer);
        genTimer = null;
    };
    const clearGenerationStatus = () => {
        clearGenTimer();
        genStatus.hidden = true;
        delete genStatus.dataset.state;
        genStatus.replaceChildren();
    };
    const setGenerating = active => {
        if (!active) {
            clearGenTimer();
            if (genStatus.dataset.state === 'generating') clearGenerationStatus();
            return;
        }
        clearGenTimer();
        genStartedAt = Date.now();
        genStatus.dataset.state = 'generating';
        genStatus.hidden = false;
        genStatus.innerHTML = `<div class="tt-gen-status-row"><span class="tt-gen-dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="tt-gen-status-text"></span><span class="tt-gen-status-time">0s</span><button type="button" class="tt-gen-btn tt-gen-btn-stop"></button></div>`;
        genStatus.querySelector('.tt-gen-status-text').textContent = t('Generating reply…');
        const timeEl = genStatus.querySelector('.tt-gen-status-time');
        const stopBtn = genStatus.querySelector('.tt-gen-btn-stop');
        stopBtn.textContent = t('Stop');
        stopBtn.addEventListener('click', () => generation?.stop?.());
        const setInt = document.defaultView?.setInterval || setInterval;
        genTimer = setInt(() => {
            const elapsed = Math.max(0, Math.floor((Date.now() - genStartedAt) / 1000));
            syncText(timeEl, `${elapsed}s`);
        }, 1000);
    };
    const showGenerationError = ({ message: reason, type = 'normal', partial = false } = {}) => {
        clearGenTimer();
        genStatus.dataset.state = 'failed';
        genStatus.hidden = false;
        genStatus.innerHTML = `<div class="tt-gen-status-head"><strong class="tt-gen-status-title"></strong></div><div class="tt-gen-status-reason"></div><div class="tt-gen-status-actions"></div>`;
        genStatus.querySelector('.tt-gen-status-title').textContent = partial ? t('Generation interrupted') : t('Generation failed');
        genStatus.querySelector('.tt-gen-status-reason').textContent = String(reason || t('Generation failed')).trim();
        const actionsRow = genStatus.querySelector('.tt-gen-status-actions');
        const addAction = (label, primary, handler) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = primary ? 'tt-gen-btn tt-gen-btn-primary' : 'tt-gen-btn';
            btn.textContent = label;
            btn.addEventListener('click', () => {
                clearGenerationStatus();
                handler?.();
            });
            actionsRow.append(btn);
        };
        if (partial) {
            addAction(t('Continue'), true, () => generation?.continueGen?.());
            addAction(t('Regenerate'), false, () => generation?.regenerate?.());
        } else {
            addAction(t('Retry'), true, () => generation?.retry?.(type));
        }
        addAction(t('Dismiss'), false, null);
    };

    let chatLoadingTimer = null;
    let pendingChat = null;
    const clearChatLoading = () => {
        if (chatLoadingTimer) {
            const clearTm = document.defaultView?.clearTimeout || clearTimeout;
            clearTm(chatLoadingTimer);
            chatLoadingTimer = null;
        }
        pendingChat = null;
        delete body.dataset.ttChatLoading;
    };

    function chatChanged() {
        clearChatLoading();
        clearGenerationStatus();
        if (view === 'roles' || view === 'history') void present({ view: 'chat' });
        else render();
    }

    // Telegram-style header tap opens Character Profile from an active 1-on-1 chat.
    const openChatProfile = () => {
        if (view === 'chat' && !getChat().group) {
            void openPanel('character-card', t('Character profile'));
        }
    };
    avatar.addEventListener('click', openChatProfile);
    heading.addEventListener('click', openChatProfile);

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

    const isInterceptableSelect = target => Boolean(
        target && target.tagName === 'SELECT' && !target.multiple && !(target.size > 1)
        && !target.disabled && !target.hasAttribute('data-tt-native-select'),
    );
    const onSelectMouseDown = event => {
        if (isInterceptableSelect(event.target)) event.preventDefault();
    };
    const onSelectClick = event => {
        if (!isInterceptableSelect(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        openSelectSheet(event.target, { origin: event.target });
    };
    const onSelectKeyDown = event => {
        if (isComposingKeyboardEvent(event)) return;
        if (!selectSheet.hidden && event.key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            closeSelectSheet();
            return;
        }
        if (isInterceptableSelect(event.target) && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            openSelectSheet(event.target, { origin: event.target });
        }
    };
    document.addEventListener('mousedown', onSelectMouseDown, true);
    document.addEventListener('click', onSelectClick, true);
    document.addEventListener('keydown', onSelectKeyDown, true);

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
        if (view === 'page' && settingsPage?.searchable) {
            searchingPage = !searchingPage;
            const input = pageSection.querySelector('.tt-sp-search input');
            if (!searchingPage && input && input.value) {
                input.value = '';
                input.dispatchEvent(new document.defaultView.Event('input', { bubbles: true }));
            }
            render();
            if (searchingPage) input?.focus({ preventScroll: true });
            return;
        }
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

    function openRowActionSheet(row) {
        const name = row.querySelector('.ch_name')?.textContent?.trim() || t('Chats');
        const isFav = row.classList.contains('is_fav');
        const chId = row.dataset.chid !== undefined ? Number(row.dataset.chid) : undefined;
        const groupId = row.dataset.grid || undefined;
        selectSheetTitle.textContent = name;
        selectSheetBody.replaceChildren();
        const list = document.createElement('div');
        list.className = 'tt-sp-options';
        const items = [
            [isFav ? 'Unpin & unfavorite' : 'Pin & favorite', async () => {
                closeSelectSheet();
                await toggleFavorite({ chId, groupId });
            }],
            ['Open chat', () => {
                closeSelectSheet();
                row.click();
            }],
            ['Manage groups', () => {
                closeSelectSheet();
                document.querySelector('#tt-character-groups .tt-folder-manage')?.click();
            }],
        ];
        for (const [label, handler] of items) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'tt-sp-option';
            const span = document.createElement('span');
            span.textContent = t(label);
            btn.append(span);
            btn.addEventListener('click', () => void handler());
            list.append(btn);
        }
        selectSheetBody.append(list);
        selectSheetOrigin = row;
        selectSheet.hidden = false;
        (list.firstElementChild || selectSheetDialog).focus?.({ preventScroll: true });
    }

    let longPressTimer = null;
    let longPressStart = null;
    let suppressNextRowClick = false;
    const clearLongPress = () => {
        if (longPressTimer !== null) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
        }
        longPressStart = null;
    };
    const rowFromTarget = target => (view === 'roles'
        ? target?.closest?.('#rm_print_characters_block :is(.character_select, .group_select)')
        : null);
    const onRowTouchStart = event => {
        const row = rowFromTarget(event.target);
        if (!row || event.touches?.length !== 1) return;
        const touch = event.touches[0];
        clearLongPress();
        longPressStart = { x: touch.clientX, y: touch.clientY };
        longPressTimer = setTimeout(() => {
            longPressTimer = null;
            longPressStart = null;
            suppressNextRowClick = true;
            openRowActionSheet(row);
        }, 450);
    };
    const onRowTouchMove = event => {
        if (!longPressStart || !event.touches?.length) return;
        const touch = event.touches[0];
        if (Math.hypot(touch.clientX - longPressStart.x, touch.clientY - longPressStart.y) > 10) {
            clearLongPress();
        }
    };
    const onRowTouchEnd = () => clearLongPress();
    const onRowClickSuppress = event => {
        if (suppressNextRowClick) {
            suppressNextRowClick = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const row = rowFromTarget(event.target);
        if (row && view === 'roles' && !busy()) {
            const rowName = row.querySelector('.ch_name')?.textContent?.trim() || '';
            const rowAvatar = row.querySelector('.avatar img')?.getAttribute('src') || '';
            pendingChat = { title: rowName, avatar: rowAvatar };
            body.dataset.ttChatLoading = 'true';
            const setTm = document.defaultView?.setTimeout || setTimeout;
            const clearTm = document.defaultView?.clearTimeout || clearTimeout;
            if (chatLoadingTimer) clearTm(chatLoadingTimer);
            chatLoadingTimer = setTm(clearChatLoading, 6000);
            void present({ view: 'chat' });
        }
    };
    const onRowContextMenu = event => {
        if (rowFromTarget(event.target)) event.preventDefault();
    };
    document.addEventListener('touchstart', onRowTouchStart, { passive: true, capture: true });
    document.addEventListener('touchmove', onRowTouchMove, { passive: true, capture: true });
    document.addEventListener('touchend', onRowTouchEnd, { passive: true, capture: true });
    document.addEventListener('touchcancel', onRowTouchEnd, { passive: true, capture: true });
    document.addEventListener('click', onRowClickSuppress, true);
    document.addEventListener('contextmenu', onRowContextMenu, true);

    const bodyOverlayObserver = document.defaultView?.MutationObserver
        ? new document.defaultView.MutationObserver(() => {
            if (!disposed && view !== 'chat') syncForeignOverlays();
        })
        : null;
    bodyOverlayObserver?.observe(body, { childList: true });

    const unsubscribe = subscribeChatChanged(chatChanged);
    renderTheme();
    render();
    const ready = navigate('roles');

    return {
        ready, navigate, openPanel, back, refresh: render, chatChanged, setTheme,
        setGenerating, showGenerationError, clearGenerationStatus,
        panelClosed() {
            if (view === 'roles') void present({ view: 'roles' }, { history: 'replace' });
            else if (view === 'history' || view === 'panel') back();
        },
        dispose() {
            disposed = true;
            operation++;
            controller?.abort();
            unsubscribe();
            clearChatLoading();
            clearGenerationStatus();
            genStatus.remove();
            bodyOverlayObserver?.disconnect();
            for (const el of document.querySelectorAll('[data-tt-hidden-overlay="true"]')) {
                delete el.dataset.ttHiddenOverlay;
            }
            for (const el of document.querySelectorAll('[data-tt-mobile-label]')) {
                el.removeAttribute('data-tt-mobile-label');
            }
            closePanels();
            document.removeEventListener('keydown', onKeyDown, true);
            document.removeEventListener('mousedown', onSelectMouseDown, true);
            document.removeEventListener('click', onSelectClick, true);
            document.removeEventListener('keydown', onSelectKeyDown, true);
            clearLongPress();
            document.removeEventListener('touchstart', onRowTouchStart, true);
            document.removeEventListener('touchmove', onRowTouchMove, true);
            document.removeEventListener('touchend', onRowTouchEnd, true);
            document.removeEventListener('touchcancel', onRowTouchEnd, true);
            document.removeEventListener('click', onRowClickSuppress, true);
            document.removeEventListener('contextmenu', onRowContextMenu, true);
            selectSheet.remove();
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
