import { eventSource, event_types } from './events.js';
import { isMobileHost } from './util/host-identity.js';
import {
    characters,
    this_chid,
    getCurrentChatDetails,
    flushPendingSettingsSave,
    isChatSaving,
    isGenerating,
    online_status,
    setChatHistoryOpen,
    select_rm_characters,
    selectRightMenuWithAnimation,
    closeMessageActions,
    setCharacterFavorite,
    Generate,
    stopGeneration,
    selectCharacterById,
    startupReady,
} from '../script.js';
import { groups, selected_group, editGroup, openGroupById } from './group-chats.js';
import { favsToHotswap } from './RossAscends-mods.js';
import { flushPendingSecretWrites } from './secrets.js';
import { getPresetApplicationPromise, validateVertexAIServiceAccount } from './openai.js';
import { isTopLevelDrawerOpen, setInlineDrawerOpen, setTopLevelDrawerOpen, subscribeDrawerState } from './drawers.js';
import { installMobileChatShell } from './mobile-chat-shell.js';
import { installMessageSheetDismiss } from './mobile-message-actions.js';
import { mobileSettingsPages } from './mobile-settings-schema.js';
import { translate } from './i18n.js';
import { getOpenBogusFolders, isFavoriteFilterSelected, selectCharacterGroup } from './tags.js';
import { pushBackNavigationHandler } from '../tauri/main/services/back-navigation/back-handler-stack.js';
import { handleBackNavigation } from '../tauri/main/back-navigation.js';
import { applyWindowBackdrop } from './window-backdrop.js';

let installedShell;
let closingPanels = false;
let rolesDirty = true;
let lastCharacterCount = -1;

/** Reveal the page hidden by the startup script in index.html. */
export function endMobileBoot() {
    document.documentElement.classList.remove('tt-mobile-booting');
    delete document.documentElement.dataset.ttBootScheme;
}

function panelToggle(panelId) {
    const panel = document.getElementById(panelId);
    if (!(panel instanceof HTMLElement)) {
        throw new Error(`Mobile navigation panel not found: #${panelId}`);
    }
    const toggle = panel.closest('.drawer')?.querySelector(':scope > .drawer-toggle');
    if (!(toggle instanceof HTMLElement)) {
        throw new Error(`Mobile navigation toggle not found for #${panelId}`);
    }
    return { panel, toggle };
}

/**
 * Open a native drawer synchronously for instant Android page transitions.
 * Skips desktop drawer animation delays and global textarea height reflows.
 */
function openDrawerSync(panelId) {
    const { panel } = panelToggle(panelId);
    if (isTopLevelDrawerOpen(panel)) return;
    closingPanels = true;
    try {
        for (const openPanel of document.querySelectorAll('#top-settings-holder .drawer-content.openDrawer:not(.pinnedOpen)')) {
            if (openPanel !== panel) setTopLevelDrawerOpen(openPanel, false);
        }
        setTopLevelDrawerOpen(panel, true);
    } finally {
        closingPanels = false;
    }
}

function closeNativePanels() {
    closingPanels = true;
    try {
        closeMessageActions();
        for (const panel of document.querySelectorAll('#top-settings-holder > .drawer > .drawer-content')) {
            delete panel.dataset.ttActiveSection;
            for (const section of panel.querySelectorAll('[data-tt-active-section]')) {
                delete section.dataset.ttActiveSection;
                if (section.dataset.ttMobileFocus === 'true') {
                    section.removeAttribute('tabindex');
                    delete section.dataset.ttMobileFocus;
                }
            }
            for (const drawer of panel.querySelectorAll('[data-tt-mobile-section-root]')) delete drawer.dataset.ttMobileSectionRoot;
            if (isTopLevelDrawerOpen(panel)) setTopLevelDrawerOpen(panel, false);
        }
        void setChatHistoryOpen(false);
    } finally {
        closingPanels = false;
    }
}

function hasRenderedCharacters() {
    const list = document.getElementById('rm_print_characters_block');
    return Boolean(list && list.childElementCount > 0);
}

async function showCharacters(signal, { cached = false } = {}) {
    openDrawerSync('right-nav-panel');
    if (signal?.aborted) return;
    const countChanged = characters.length !== lastCharacterCount;
    if (cached && !rolesDirty && !countChanged && hasRenderedCharacters()) {
        selectRightMenuWithAnimation('rm_characters_block');
        return;
    }
    rolesDirty = false;
    lastCharacterCount = characters.length;
    await select_rm_characters({ signal, preservePage: true });
}

async function showHistory(signal) {
    const details = getCurrentChatDetails();
    if (!details.characterName) throw new Error(translate('Choose a character first.'));
    await setChatHistoryOpen(true, { signal });
}

async function showPanel(requestedPanel, signal, { anchor: anchorId } = {}) {
    // "native:<id>" opens the native panel even where a mobile page replaces it.
    const panelId = requestedPanel.replace(/^native:/, '');
    if (panelId === 'app-settings') {
        const { openTauriTavernSettingsPopup } = await import('./tauri/setting/setting-panel/settings-popup.js');
        await openTauriTavernSettingsPopup({ signal });
        return;
    }
    if (panelId === 'right-nav-panel') {
        await showCharacters(signal, { cached: false });
        return;
    }
    if (panelId === 'character-card' || panelId === 'character-create') {
        openDrawerSync('right-nav-panel');
        if (signal?.aborted) return;
        document.getElementById(panelId === 'character-card' ? 'rm_button_selected_ch' : 'rm_button_create')?.click();
        return;
    }
    openDrawerSync(panelId);
    if (signal?.aborted || !anchorId) return;
    const anchor = document.getElementById(anchorId);
    if (!anchor || !document.getElementById(panelId).contains(anchor)) {
        throw new Error(`Mobile navigation destination not found: #${anchorId}`);
    }
    const panel = document.getElementById(panelId);
    panel.dataset.ttActiveSection = anchorId;
    anchor.dataset.ttActiveSection = 'true';
    const drawer = anchor.querySelector('.inline-drawer');
    if (drawer) {
        drawer.dataset.ttMobileSectionRoot = 'true';
        setInlineDrawerOpen(drawer, true);
    }
    if (!anchor.hasAttribute('tabindex')) {
        anchor.tabIndex = -1;
        anchor.dataset.ttMobileFocus = 'true';
    }
    anchor.scrollIntoView({ block: 'start' });
    anchor.focus({ preventScroll: true });
}

/** Render native lists or populate character form fields before a mobile page mirrors them. */
async function preparePage(panelId) {
    if (panelId === 'character-card' || panelId === 'character-create') {
        document.getElementById(panelId === 'character-card' ? 'rm_button_selected_ch' : 'rm_button_create')?.click();
        return;
    }
    if (panelId === 'PersonaManagement') {
        const { getUserAvatars } = await import('./personas.js');
        const hasAvatars = Boolean(document.querySelector('#user_avatar_block .avatar-container'));
        if (hasAvatars) {
            void getUserAvatars(true).then(() => installedShell?.refresh());
            return;
        }
        await getUserAvatars(true);
    }
}

function isCurrentFavorite() {
    if (selected_group) {
        return Boolean(groups.find(g => g.id === selected_group)?.fav);
    }
    const ch = this_chid !== undefined ? characters[this_chid] : undefined;
    return Boolean(ch && (ch.fav === true || ch.fav === 'true'));
}

async function toggleFavoriteEntity({ chId, groupId } = {}) {
    const targetGroupId = groupId ?? (chId === undefined ? selected_group : undefined);
    if (targetGroupId) {
        const group = groups.find(g => g.id == targetGroupId);
        if (!group) return false;
        group.fav = !Boolean(group.fav);
        await editGroup(group.id, false, false);
        favsToHotswap();
    } else {
        const targetChId = chId ?? this_chid;
        const character = targetChId !== undefined ? characters[targetChId] : undefined;
        if (!character) return false;
        const nextFav = !(character.fav === true || character.fav === 'true');
        await setCharacterFavorite(character, nextFav);
    }
    rolesDirty = true;
    await select_rm_characters({ preservePage: true });
    return true;
}

function currentChat() {
    const details = getCurrentChatDetails();
    return {
        title: details.characterName || details.sessionName || '',
        avatar: details.avatarImgURL || '',
        group: Boolean(details.group),
        favorite: isCurrentFavorite(),
        connected: online_status !== 'no_connection',
        status: isGenerating() ? translate('Generating reply…') : online_status === 'no_connection'
            ? translate('Connect to start chatting') : translate('Ready to chat'),
    };
}

function busyReason() {
    if (isGenerating()) return translate('A reply is being generated. Stop generation before switching.');
    if (isChatSaving) return translate('Your chat is still saving. Please wait a moment.');
    return '';
}

/** Install once the character list is printed; no-op on desktop and web fixtures. */
export function installMobileChatShellRuntime() {
    if (!isMobileHost() || installedShell) return installedShell;
    if (!startupReady) throw new Error('Mobile chat navigation requires application startup to have begun');
    rolesDirty = true;
    lastCharacterCount = -1;
    installedShell = installMobileChatShell({
        document,
        getChat: currentChat,
        startupReady,
        openChat: row => {
            if (row.matches('.group_select')) return openGroupById(row.dataset.chid || row.dataset.grid);
            const id = characters.findIndex(character => character.avatar === row.dataset.avatar);
            if (id < 0) throw new Error('Selected character is no longer available');
            return selectCharacterById(id, { chatFile: $(row).data('tt-chat-file') });
        },
        busy: busyReason,
        closePanels: closeNativePanels,
        showCharacters,
        showHistory,
        showPanel,
        getCharacterGroup: () => (isFavoriteFilterSelected()
            ? translate('Favorites')
            : getOpenBogusFolders().map(group => group.name).join(' + ')),
        clearCharacterGroup: () => selectCharacterGroup(),
        toggleFavorite: toggleFavoriteEntity,
        onBackdropChange: () => applyWindowBackdrop(),
        generation: {
            stop: () => stopGeneration(),
            retry: type => void Generate(type === 'swipe' ? 'swipe' : 'normal'),
            continueGen: () => void Generate('continue'),
            regenerate: () => void Generate('regenerate'),
        },
        notify: text => toastr.info(text),
        requestBack: handleBackNavigation,
        settingsPages: mobileSettingsPages,
        preparePage,
        saveSettings: async element => {
            let application;
            do {
                application = getPresetApplicationPromise();
                await application;
            } while (application !== getPresetApplicationPromise());
            if (element?.id === 'vertexai_service_account_json' && element.value.trim()) await validateVertexAIServiceAccount();
            await flushPendingSecretWrites();
            if (await flushPendingSettingsSave(true) === false) throw new Error(translate('Settings could not be saved.'));
        },
        subscribeChatChanged: listener => {
            const events = [event_types.CHAT_CHANGED, event_types.CHARACTER_SELECTED];
            for (const event of events) eventSource.makeFirst(event, listener);
            return () => { for (const event of events) eventSource.removeListener(event, listener); };
        },
        translate,
    });
    const shell = installedShell;
    void shell.ready.finally(endMobileBoot);
    setTimeout(endMobileBoot, 8000);
    const openMobileMore = event => {
        event.preventDefault();
        void shell.navigate('more');
    };
    document.addEventListener('tt-mobile-chat-more-request', openMobileMore);
    const openMobilePanel = event => {
        event.preventDefault();
        const { toggle } = panelToggle(event.detail.panelId);
        const label = toggle.getAttribute('aria-label')
            || toggle.querySelector('.drawer-icon')?.getAttribute('title')
            || translate('Settings');
        void shell.openPanel(event.detail.panelId, label);
    };
    document.addEventListener('tt-mobile-chat-panel-request', openMobilePanel);
    const openMobileHistory = event => {
        if (!installedShell || event.defaultPrevented) return;
        event.preventDefault();
        void installedShell.navigate('history');
    };
    document.addEventListener('tt-mobile-chat-history-request', openMobileHistory);
    const removeBackHandler = pushBackNavigationHandler(() => {
        if (document.querySelector('#chat .extraMesButtons.visible')) {
            closeMessageActions();
            return true;
        }
        return shell.back();
    }, { layer: 'navigation' });
    const removeSheetDismiss = installMessageSheetDismiss(document, closeMessageActions);
    const markRolesDirty = () => { rolesDirty = true; };
    const roleMutationEvents = [
        event_types.SETTINGS_UPDATED,
        event_types.CHARACTER_EDITED,
        event_types.CHARACTER_DELETED,
        event_types.CHARACTER_DUPLICATED,
        event_types.GROUP_UPDATED,
    ].filter(Boolean);
    for (const event of roleMutationEvents) eventSource.on(event, markRolesDirty);
    const refreshEvents = [event_types.ONLINE_STATUS_CHANGED, event_types.GENERATION_STARTED,
        event_types.GENERATION_ENDED, event_types.GENERATION_STOPPED, event_types.CHARACTER_EDITED,
        event_types.CHARACTER_PAGE_LOADED].filter(Boolean);
    for (const event of refreshEvents) eventSource.on(event, shell.refresh);
    const onGenStarted = (type, _options, dryRun) => { if (type !== 'quiet' && !dryRun) shell.setGenerating(true); };
    const onGenStopped = () => shell.setGenerating(false);
    const onGenFailed = detail => shell.showGenerationError(detail);
    const onMessageSent = () => shell.clearGenerationStatus();
    eventSource.on(event_types.GENERATION_STARTED, onGenStarted);
    eventSource.on(event_types.GENERATION_ENDED, onGenStopped);
    eventSource.on(event_types.GENERATION_STOPPED, onGenStopped);
    if (event_types.GENERATION_FAILED) eventSource.on(event_types.GENERATION_FAILED, onGenFailed);
    if (event_types.MESSAGE_SENT) eventSource.on(event_types.MESSAGE_SENT, onMessageSent);
    const subscriptions = Array.from(document.querySelectorAll('#top-settings-holder > .drawer > .drawer-content'),
        panel => subscribeDrawerState(panel, () => {
            if (!closingPanels && !isTopLevelDrawerOpen(panel)) shell.panelClosed();
        }));
    const historyChanged = event => {
        if (!closingPanels && !event.detail.open) shell.panelClosed();
    };
    document.addEventListener('tt-chat-history-state-change', historyChanged);
    const disposeShell = installedShell.dispose;
    installedShell.dispose = () => {
        removeBackHandler();
        removeSheetDismiss();
        for (const unsubscribe of subscriptions) unsubscribe();
        document.removeEventListener('tt-chat-history-state-change', historyChanged);
        for (const event of roleMutationEvents) eventSource.removeListener(event, markRolesDirty);
        for (const event of refreshEvents) eventSource.removeListener(event, shell.refresh);
        eventSource.removeListener(event_types.GENERATION_STARTED, onGenStarted);
        eventSource.removeListener(event_types.GENERATION_ENDED, onGenStopped);
        eventSource.removeListener(event_types.GENERATION_STOPPED, onGenStopped);
        if (event_types.GENERATION_FAILED) eventSource.removeListener(event_types.GENERATION_FAILED, onGenFailed);
        if (event_types.MESSAGE_SENT) eventSource.removeListener(event_types.MESSAGE_SENT, onMessageSent);
        document.removeEventListener('tt-mobile-chat-more-request', openMobileMore);
        document.removeEventListener('tt-mobile-chat-panel-request', openMobilePanel);
        document.removeEventListener('tt-mobile-chat-history-request', openMobileHistory);
        disposeShell();
        installedShell = undefined;
    };
    return installedShell;
}

export function disposeMobileChatShellRuntime() {
    installedShell?.dispose();
}
