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
        group.hidden = ![...group.querySelectorAll('.mes_button, .swipe_left, .swipe_right, .swipes-counter')]
            .some(control => !control.hidden && win.getComputedStyle(control).display !== 'none');
    }
}
