import { syncText } from './mobile-chat-dom.js';

/**
 * Ephemeral generation progress & failure banner mounted above `#form_sheld`.
 * Never writes failed states into `chat[]` and cleans up on retry, send, or chat switch.
 */
export function createMobileGenStatus({ document, translate: t = text => text, generation = {} }) {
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

    const clearTimer = () => {
        if (!genTimer) return;
        const clearInt = document.defaultView?.clearInterval || clearInterval;
        clearInt(genTimer);
        genTimer = null;
    };

    const clear = () => {
        clearTimer();
        genStatus.hidden = true;
        delete genStatus.dataset.state;
        genStatus.replaceChildren();
    };

    const setGenerating = active => {
        if (!active) {
            clearTimer();
            if (genStatus.dataset.state === 'generating') clear();
            return;
        }
        clearTimer();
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
        clearTimer();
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
                clear();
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

    const dispose = () => {
        clear();
        genStatus.remove();
    };

    return { setGenerating, showGenerationError, clear, dispose };
}
