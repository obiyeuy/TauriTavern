import { eventSource, event_types } from './events.js';
import { isMobileHost } from './util/host-identity.js';
import {
    characters,
    getCurrentChatDetails,
    flushPendingSettingsSave,
    isChatSaving,
    isGenerating,
    online_status,
    setChatHistoryOpen,
    select_rm_characters,
} from '../script.js';
import { flushPendingSecretWrites } from './secrets.js';
import { getPresetApplicationPromise, validateVertexAIServiceAccount } from './openai.js';
import { getBackgroundThumbnailUrl } from './backgrounds.js';
import { flushWorldInfoSaves } from './world-info-persistence.js';
import { isTopLevelDrawerOpen, setTopLevelDrawerOpen, subscribeDrawerState } from './drawers.js';
import { installMobileChatShell } from './mobile-chat-shell.js';
import { mobileSettingsPages } from './mobile-settings-schema.js';
import { translate } from './i18n.js';
import { pushBackNavigationHandler } from '../tauri/main/services/back-navigation/back-handler-stack.js';
import { handleBackNavigation } from '../tauri/main/back-navigation.js';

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
        for (const panel of document.querySelectorAll('#top-settings-holder .drawer-content.openDrawer')) {
            setTopLevelDrawerOpen(panel, false);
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
        return;
    }
    const targetCount = characters.length;
    await select_rm_characters({ signal, preservePage: true });
    if (signal?.aborted) return;
    rolesDirty = false;
    lastCharacterCount = targetCount;
}

async function showHistory(signal) {
    const details = getCurrentChatDetails();
    if (!details.characterName) throw new Error(translate('Choose a character first.'));
    await setChatHistoryOpen(true, { signal });
}

async function showPanel(requestedPanel, signal) {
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
    // Character profile and creation are tabs of the native character drawer;
    // its own buttons switch the tab so no form state is duplicated here.
    if (panelId === 'character-card' || panelId === 'character-create') {
        openDrawerSync('right-nav-panel');
        if (signal?.aborted) return;
        document.getElementById(panelId === 'character-card' ? 'rm_button_selected_ch' : 'rm_button_create')?.click();
        return;
    }
    openDrawerSync(panelId);
}

/** Render native lists or populate character form fields before a mobile page mirrors them. */
async function preparePage(panelId) {
    if (panelId === 'character-card' || panelId === 'character-create') {
        document.getElementById(panelId === 'character-card' ? 'rm_button_selected_ch' : 'rm_button_create')?.click();
        return;
    }
    if (panelId === 'PersonaManagement') {
        const { getUserAvatars } = await import('./personas.js');
        await getUserAvatars(true);
    }
}

function currentChat() {
    const details = getCurrentChatDetails();
    return {
        title: details.characterName || details.sessionName || '',
        avatar: details.avatarImgURL || '',
        group: Boolean(details.group),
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

/** Install once after APP_READY; no-op on desktop and web fixtures. */
export function installMobileChatShellRuntime() {
    if (!isMobileHost() || installedShell) return installedShell;
    rolesDirty = true;
    lastCharacterCount = -1;
    installedShell = installMobileChatShell({
        document,
        getChat: currentChat,
        busy: busyReason,
        closePanels: closeNativePanels,
        showCharacters,
        showHistory,
        showPanel,
        notify: text => toastr.info(text),
        requestBack: handleBackNavigation,
        settingsPages: mobileSettingsPages,
        preparePage,
        resolveBackgroundThumbnail: source => getBackgroundThumbnailUrl(
            source.getAttribute('bgfile'),
            source.getAttribute('custom') === 'true',
            source.getAttribute('animated') === 'true',
        ),
        saveSettings: async element => {
            // A user acknowledgement waits for the native selection operation.
            // Its event subscribers can save the already-published state independently.
            let application;
            do {
                application = getPresetApplicationPromise();
                await application;
            } while (application !== getPresetApplicationPromise());
            if (element?.id === 'vertexai_service_account_json' && element.value.trim()) await validateVertexAIServiceAccount();
            await flushPendingSecretWrites();
            if (element?.closest('#world_popup_entries_list')) await flushWorldInfoSaves('mobile_entry_save');
            if (await flushPendingSettingsSave(true) === false) throw new Error(translate('Settings could not be saved.'));
        },
        subscribeChatChanged: listener => {
            const events = [event_types.CHAT_CHANGED, event_types.CHARACTER_SELECTED];
            // Reveal the chat as soon as core state is ready. Awaited extension
            // hooks can load scripts and media after the route becomes usable.
            for (const event of events) eventSource.makeFirst(event, listener);
            return () => { for (const event of events) eventSource.removeListener(event, listener); };
        },
        translate,
    });
    const shell = installedShell;
    // A slow first list load must not keep a working app hidden.
    const bootFallbackTimer = setTimeout(endMobileBoot, 8000);
    const finishBoot = () => {
        clearTimeout(bootFallbackTimer);
        endMobileBoot();
    };
    // Show the page once the conversation list is in place, or as soon as it fails.
    void shell.ready.finally(finishBoot);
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
    const removeBackHandler = pushBackNavigationHandler(() => shell.back(), { layer: 'navigation' });
    const markRolesDirty = () => { rolesDirty = true; };
    const roleMutationEvents = [
        event_types.CHARACTER_EDITED,
        event_types.CHARACTER_DELETED,
        event_types.CHARACTER_DUPLICATED,
        event_types.GROUP_UPDATED,
    ].filter(Boolean);
    for (const event of roleMutationEvents) eventSource.on(event, markRolesDirty);
    const refreshEvents = [event_types.ONLINE_STATUS_CHANGED, event_types.GENERATION_STARTED,
        event_types.GENERATION_ENDED, event_types.GENERATION_STOPPED, event_types.CHARACTER_EDITED];
    for (const event of refreshEvents) eventSource.on(event, shell.refresh);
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
        clearTimeout(bootFallbackTimer);
        removeBackHandler();
        for (const unsubscribe of subscriptions) unsubscribe();
        document.removeEventListener('tt-chat-history-state-change', historyChanged);
        for (const event of roleMutationEvents) eventSource.removeListener(event, markRolesDirty);
        for (const event of refreshEvents) eventSource.removeListener(event, shell.refresh);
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
