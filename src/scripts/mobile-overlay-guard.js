const CORE_BODY_IDS = new Set([
    'sheld', 'top-settings-holder', 'top-bar', 'movingDivs', 'bg1', 'bg_custom', 'bg_tabs',
    'toast-container', 'shadow_popup', 'dialogue_popup', 'select_chat_popup', 'loading-overlay',
    'curtain', 'world_popup', 'character_popup', 'zoomed_avatar_template',
]);

function isCoreElement(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'TEMPLATE' || tag === 'DIALOG') return true;
    if (el.id && (el.id.startsWith('tt-') || CORE_BODY_IDS.has(el.id))) return true;
    return el.matches?.('.popup, .popup_outer, .tt-select-sheet, .tt-hub-panel, [name="templatesAndPopupsWrapper"], .drawer, .drawer-content') || false;
}

function isFixedOverlay(el, win) {
    if (el.style?.position === 'fixed') return true;
    try {
        if (win?.getComputedStyle?.(el)?.position === 'fixed') return true;
    } catch {}
    return Boolean(el.querySelector?.('[style*="fixed"]'));
}

/**
 * Auto-hides third-party `position: fixed` overlays (e.g. card/extension floating balls)
 * on `document.body` and `#movingDivs` whenever the mobile shell is outside `chat` view,
 * and allows explicit removal via `clearAll()`.
 */
export function createMobileOverlayGuard({ document, isChatView }) {
    const body = document.body;
    let disposed = false;

    const findForeignFixedOverlays = () => {
        const win = document.defaultView;
        const movingDivs = document.getElementById('movingDivs');
        const candidates = [
            ...Array.from(body.children || []),
            ...(movingDivs ? Array.from(movingDivs.children || []) : []),
        ];
        return candidates.filter(el => !isCoreElement(el) && isFixedOverlay(el, win));
    };

    const sync = () => {
        if (disposed) return;
        if (!isChatView()) {
            for (const el of findForeignFixedOverlays()) {
                el.dataset.ttHiddenOverlay = 'true';
            }
        } else {
            for (const el of document.querySelectorAll('[data-tt-hidden-overlay="true"]')) {
                delete el.dataset.ttHiddenOverlay;
            }
        }
    };

    const clearAll = () => {
        const overlays = findForeignFixedOverlays();
        for (const el of overlays) el.remove();
        return overlays.length;
    };

    const Observer = document.defaultView?.MutationObserver;
    const observer = Observer
        ? new Observer(() => {
            if (!disposed && !isChatView()) sync();
        })
        : null;

    if (observer) {
        observer.observe(body, { childList: true });
        const movingDivs = document.getElementById('movingDivs');
        if (movingDivs) observer.observe(movingDivs, { childList: true });
    }

    const dispose = () => {
        disposed = true;
        observer?.disconnect();
        for (const el of document.querySelectorAll('[data-tt-hidden-overlay="true"]')) {
            delete el.dataset.ttHiddenOverlay;
        }
    };

    return { sync, clearAll, dispose };
}
