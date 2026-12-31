// @ts-check

import { createResourceLease } from './resource-lease.js';

/**
 * @typedef {(input: {
 *   message: any;
 *   messageId: number;
 *   frontendSourceHandoffEvent: string | null;
 *   materializeOptions: any;
 *   signal: AbortSignal;
 * }) => any} MessageMaterializer
 */

/** @param {any} result */
function normalizeMaterializedElement(result) {
    const element = result instanceof HTMLElement ? result : result?.[0];
    if (!(element instanceof HTMLElement) || !element.matches('.mes')) {
        throw new Error('ChatSurface materializer must return a .mes HTMLElement');
    }
    if (element.isConnected || element.parentNode !== null) {
        throw new Error('ChatSurface materializer must return a parentless .mes element');
    }
    return element;
}

/** @param {HTMLElement} element */
export function requireMessageContent(element) {
    const content = element.querySelector('.mes_text');
    if (!(content instanceof HTMLElement)) {
        throw new Error('ChatSurface message is missing .mes_text');
    }
    return content;
}

/** @param {any[]} entries @param {boolean} connected */
export function assertResidencyContents(entries, connected) {
    for (const { record } of entries) {
        try {
            const content = requireMessageContent(record.element);
            if (
                content !== record.contentElement
                || content.parentElement !== record.contentParent
                || (connected && !content.isConnected)
            ) {
                throw new Error('content root changed');
            }
        } catch (cause) {
            const error = /** @type {Error & { cause?: unknown }} */ (
                new Error(`ChatSurface message ${record.messageId} content ownership diverged`)
            );
            error.cause = cause;
            throw error;
        }
    }
}

/** @param {any[]} entries */
export function assertActiveRuntimeSources(entries) {
    for (const { record } of entries) {
        for (const source of record.runtimeSources) {
            if (!source.isConnected || !record.contentElement.contains(source)) {
                throw new Error(`ChatSurface message ${record.messageId} runtime source ownership diverged`);
            }
        }
    }
}

/** @param {any[]} entries */
export function assertReleasedRuntimeSources(entries) {
    for (const { record } of entries) {
        for (const source of record.runtimeSources) {
            if (!record.contentElement.contains(source) && source.parentNode !== null) {
                throw new Error(`ChatSurface message ${record.messageId} cleanup exported a runtime source`);
            }
        }
    }
}

/** @param {any} residencies @param {any} projection @param {any} domAdapter */
export function assertCommittedResidencies(residencies, projection, domAdapter) {
    if (residencies.size !== projection.indices.length) {
        throw new Error('ChatSurface projection and residency counts diverged');
    }
    const desired = projection.indices.map(/** @param {number} messageId */ messageId => {
        const record = residencies.getByMessageId(messageId);
        if (!record) {
            throw new Error(`ChatSurface projection is missing residency ${messageId}`);
        }
        return { messageId, element: record.element, record };
    });
    domAdapter.assertCommitted(desired);
    assertResidencyContents(desired, true);
    assertActiveRuntimeSources(desired);
}

export function createContentLease() {
    return createResourceLease();
}

/**
 * @param {{
 *   mountKey: string;
 *   messageId: number;
 *   message: any;
 *   frontendSourceHandoffEvent: string | null;
 *   materializeOptions: any;
 * }} input
 * @param {MessageMaterializer} materializeMessage
 */
export function materializeMessageResidency({
    mountKey,
    messageId,
    message,
    frontendSourceHandoffEvent,
    materializeOptions,
}, materializeMessage) {
    const mountLease = createResourceLease();
    try {
        const element = normalizeMaterializedElement(materializeMessage({
            message,
            messageId,
            frontendSourceHandoffEvent,
            materializeOptions,
            signal: mountLease.signal,
        }));
        const content = requireMessageContent(element);
        return {
            mountKey,
            messageId,
            message,
            element,
            contentElement: content,
            contentParent: content.parentElement,
            runtimeSources: Object.freeze([]),
            mountLease,
            contentLease: createContentLease(),
        };
    } catch (error) {
        try {
            mountLease.close('mount-materialization-failed');
        } catch {
            // Preserve the materialization error which caused the discard.
        }
        throw error;
    }
}

/**
 * Content resources are always released before root-mount resources. Both
 * scopes are attempted even if one cleanup fails.
 *
 * @param {any} record
 * @param {string} reason
 */
export function closeMessageResidency(record, reason) {
    /** @type {unknown} */
    let firstFailure;
    for (const lease of [record.contentLease, record.mountLease]) {
        try {
            lease.close(reason);
        } catch (error) {
            firstFailure ??= error;
        }
    }
    if (firstFailure !== undefined) {
        throw firstFailure;
    }
}

/** @param {any[]} records @param {string} reason */
export function closeMessageResidencies(records, reason) {
    /** @type {unknown} */
    let firstFailure;
    for (const record of records) {
        try {
            closeMessageResidency(record, reason);
        } catch (error) {
            firstFailure ??= error;
        }
    }
    if (firstFailure !== undefined) {
        throw firstFailure;
    }
}
