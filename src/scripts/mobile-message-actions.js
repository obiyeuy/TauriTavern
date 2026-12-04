/** Arrange the existing message actions once; native handlers keep owning them. */
export function arrangeMobileMessageActions(message, translate) {
    const actions = message.querySelector('.extraMesButtons');
    if (actions.dataset.ttGrouped) return;
    actions.dataset.ttGrouped = 'true';
    for (const [title, variant, selectors] of [
        ['Common actions', 'quick', ['.mes_edit', '.mes_copy', '.mes_embed', '.mes_bookmark']],
        ['Reply versions', 'swipes', ['.swipe_left', '.swipeRightBlock', '.mes_swipe_picker']],
        ['Story branches', 'list', ['.mes_create_branch', '.mes_create_bookmark']],
        ['Tools', 'list', ['.mes_translate', '.sd_message_gen', '.mes_narrate', '.mes_prompt', '.mes_hide', '.mes_unhide', '.mes_media_gallery', '.mes_media_list']],
    ]) {
        const group = message.ownerDocument.createElement(title === 'Tools' ? 'details' : 'section');
        group.className = `tt-message-action-group tt-ma-${variant}`;
        const heading = message.ownerDocument.createElement(title === 'Tools' ? 'summary' : 'h3');
        heading.textContent = translate(title);
        const content = message.ownerDocument.createElement('div');
        group.append(heading, content);
        for (const selector of selectors) {
            const control = message.querySelector(selector);
            if (selector === '.mes_bookmark' && control) control.title = translate('Open checkpoint chat');
            if (control) content.append(control);
        }
        actions.append(group);
    }
}

export function refreshMobileMessageActionGroups(message) {
    const win = message.ownerDocument.defaultView;
    const tools = message.querySelector('.tt-message-action-group:last-child > div');
    // Extensions may add native actions after the message was mounted.
    for (const control of message.querySelectorAll('.mes_buttons > .mes_button:not(.extraMesButtonsHint), .extraMesButtons > .mes_button')) {
        tools.append(control);
    }
    for (const group of message.querySelectorAll('.tt-message-action-group')) {
        // The swipe counter alone is no action: the group needs a usable arrow.
        // ST hides unavailable swipe arrows with visibility, other actions with display.
        group.hidden = ![...group.querySelectorAll('.mes_button, .swipe_left, .swipe_right')].some(control => {
            if (control.hidden) return false;
            const style = win.getComputedStyle(control);
            return style.display !== 'none' && style.visibility !== 'hidden';
        });
    }
}

/**
 * Drag the open message sheet down to dismiss it, as Android bottom sheets do.
 * The gesture starts only while the sheet is scrolled to its top, so its list
 * keeps scrolling normally. @returns {() => void} dispose
 */
export function installMessageSheetDismiss(document, close) {
    const DISMISS_DISTANCE = 90;
    const DISMISS_VELOCITY = 0.6; // px per ms
    let sheet = null;
    let startY = 0;
    let startTime = 0;
    let offset = 0;
    let dragging = false;

    const reset = () => {
        if (sheet) {
            sheet.style.transition = '';
            sheet.style.transform = '';
        }
        sheet = null;
        dragging = false;
        offset = 0;
    };
    const onStart = event => {
        const target = event.target instanceof Element ? event.target.closest('#chat .extraMesButtons.visible') : null;
        if (!target || event.touches.length !== 1) return;
        sheet = target;
        startY = event.touches[0].clientY;
        startTime = event.timeStamp;
        dragging = false;
    };
    const onMove = event => {
        if (!sheet) return;
        const delta = event.touches[0].clientY - startY;
        if (!dragging) {
            if (delta < 8 || sheet.scrollTop > 0) {
                if (delta < -8 || sheet.scrollTop > 0) sheet = null;
                return;
            }
            dragging = true;
            sheet.style.transition = 'none';
        }
        offset = Math.max(0, delta - 8);
        sheet.style.transform = `translateY(${offset}px)`;
        if (event.cancelable) event.preventDefault();
    };
    const onEnd = event => {
        if (!sheet || !dragging) {
            sheet = null;
            return;
        }
        const current = sheet;
        const velocity = offset / Math.max(1, event.timeStamp - startTime);
        if (offset > DISMISS_DISTANCE || velocity > DISMISS_VELOCITY) {
            current.style.transition = 'transform 160ms ease-in';
            current.style.transform = 'translateY(100%)';
            sheet = null;
            dragging = false;
            document.defaultView.setTimeout(() => {
                close();
                current.style.transition = '';
                current.style.transform = '';
            }, 160);
        } else {
            current.style.transition = 'transform 180ms cubic-bezier(.2,.8,.2,1)';
            current.style.transform = '';
            sheet = null;
            dragging = false;
            current.addEventListener('transitionend', () => { current.style.transition = ''; }, { once: true });
        }
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', reset);
    return () => {
        reset();
        document.removeEventListener('touchstart', onStart);
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onEnd);
        document.removeEventListener('touchcancel', reset);
    };
}
