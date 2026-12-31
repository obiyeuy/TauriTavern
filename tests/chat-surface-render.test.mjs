import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
import { installFakeDom } from './helpers/fake-dom.mjs';
import { initializeChatVirtualization } from '../src/tauri/main/services/chat-surface/chat-virtualization-state.js';

// Use the installed virtualizer through the frontend vendor facade.
register(`data:text/javascript,${encodeURIComponent(`
    export function load(url, context, nextLoad) {
        return url === ${JSON.stringify(new URL('../src/lib.js', import.meta.url).href)}
            ? { format: 'module', source: "import * as core from '@tanstack/virtual-core'; export default core;", shortCircuit: true }
            : nextLoad(url, context);
    }
`)}`, import.meta.url);

const { installChatSurfaceRuntime } = await import('../src/tauri/main/services/chat-surface/install.js');

test('bounded redraw follows the remaining messages after deletions', async t => {
    const dom = installFakeDom();
    try {
        initializeChatVirtualization({ chat_virtualization_enabled: true });
        const messages = ['first', 'second', 'third'].map(mes => ({ mes }));
        const root = document.createElement('div');
        root.id = 'chat';
        root._setRect({ width: 800, height: 600 });
        document.body.append(root);
        let heldPreparation;
        let afterPreparation;
        let preparationError;
        const surface = installChatSurfaceRuntime({
            root,
            getMessages: () => messages,
            prepareMaterializeOptions({ messages, messageIds }) {
                const options = new Map(messageIds.map(id => [id, { text: messages[id].mes, messageHtml: messages[id].mes }]));
                if (heldPreparation) {
                    const gate = heldPreparation;
                    heldPreparation = null;
                    gate.entered.resolve();
                    return gate.released.promise.then(() => options);
                }
                const ready = preparationError ? Promise.reject(preparationError) : Promise.resolve(options);
                preparationError = null;
                if (afterPreparation) {
                    const change = afterPreparation;
                    afterPreparation = null;
                    ready.then(() => Promise.resolve().then(change), () => Promise.resolve().then(change));
                }
                return ready;
            },
            materializeMessage({ messageId, materializeOptions }) {
                const element = document.createElement('div');
                element.className = 'mes';
                element.setAttribute('mesid', String(messageId));
                element.innerHTML = '<div class="mes_text"></div>';
                element.firstElementChild.textContent = materializeOptions.text;
                element._setRect({ height: 200 });
                return element;
            },
            refreshMessageDetails() {},
            prepareContentTransaction(element, html) {
                const liveContent = element.querySelector('.mes_text');
                const content = liveContent.cloneNode(false);
                content.textContent = html;
                return { content, commit() { liveContent.replaceChildren(...content.childNodes); return liveContent; } };
            },
            syncMountedViewState() {},
            onFault(error) { throw error; },
        });
        await surface.render();

        for (const remove of [() => messages.shift(), () => messages.pop(), () => messages.pop()]) {
            remove();
            await surface.render();
            assert.deepEqual(surface.getMountedMessageIds(), messages.map((_, id) => id));
            assert.deepEqual(
                [...root.querySelectorAll(':scope > .mes .mes_text')].map(element => element.textContent),
                messages.map(message => message.mes),
            );
        }
        surface.resetEpoch();
        await t.test('pending bounded formatting cannot mount a departed chat', async () => {
            messages.push({ mes: 'departed' });
            const gate = { entered: Promise.withResolvers(), released: Promise.withResolvers() };
            heldPreparation = gate;
            const pending = surface.render();
            await gate.entered.promise;
            surface.resetEpoch();
            messages.splice(0, messages.length, { mes: 'current' });
            gate.released.resolve();
            await pending;
            assert.equal(root.querySelectorAll(':scope > .mes').length, 0,
                'The original bounded preparation must not mount into the new epoch');
            await surface.render();
            assert.equal(root.querySelector('.mes_text').textContent, 'current');
            surface.resetEpoch();
        });
        await t.test('formatting failures belong to the view consuming the result', async () => {
            const failure = new Error('Formatter failed');
            messages.splice(0, messages.length, { mes: 'departed failure' });
            for (const operation of ['render', 'refreshContent']) {
                await surface.render();
                preparationError = failure;
                afterPreparation = () => surface.resetEpoch();
                const result = await surface[operation]();
                if (operation === 'render') {
                    assert.equal(result.committed, false, 'A retired preparation cannot publish a late error');
                }

                await surface.render();
                preparationError = failure;
                await assert.rejects(surface[operation](), error => error === failure,
                    'The current view must still receive the original formatter error');
                await surface[operation]();
                assert.equal(root.querySelector('.mes_text').textContent, 'departed failure');
            }
            surface.resetEpoch();
        });
        await t.test('formatting stays owned through the final asynchronous handoff', async () => {
            messages.splice(0, messages.length, { mes: 'before handoff' });
            afterPreparation = () => { messages[0].mes = 'edited at handoff'; };
            const result = await surface.render();
            assert.equal(messages[0].mes, 'edited at handoff');
            assert.equal(result.committed, false, 'An edit before the actual commit must retire the prepared body');
            assert.equal(root.querySelectorAll(':scope > .mes').length, 0);
            await surface.render();
            assert.equal(root.querySelector('.mes_text').textContent, 'edited at handoff');

            afterPreparation = () => {
                messages[0].mes = 'newer visible edit';
                root.querySelector('.mes_text').textContent = messages[0].mes;
            };
            await surface.refreshContent();
            assert.equal(root.querySelector('.mes_text').textContent, 'newer visible edit',
                'A refresh must validate at its write boundary as well');
            surface.resetEpoch();
        });
    } finally {
        dom.cleanup();
    }
});
