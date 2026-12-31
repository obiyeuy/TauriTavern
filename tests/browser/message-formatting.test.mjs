import assert from 'node:assert/strict';
import test from 'node:test';
import { computeAccessibleDescription, computeAccessibleName } from 'dom-accessibility-api';
import { applyV8RegexTasks } from '../../src/scripts/tauri/regex/v8-regex-worker.js';
import { createBrowserRuntime } from './runtime.mjs';
import { HOSTS } from '../helpers/host-identity.mjs';

async function openRuntime(t, options, dispatchFormatting = complete => complete()) {
    const runtime = await createBrowserRuntime(options);
    const { window, getModule, load, startHost } = runtime;
    t.after(() => window.happyDOM.close());
    // Run the real regex evaluator; only the worker transport is replaced.
    window.Worker = class {
        postMessage({ tasks }) {
            dispatchFormatting(() => {
                const result = applyV8RegexTasks(tasks, script => this.onmessage({ data: { type: 'script-start', ...script } }));
                queueMicrotask(() => this.onmessage({ data: { type: 'result', tasks: result } }));
            });
        }
        terminate() {}
    };
    await startHost();
    const script = (await load('script.js')).namespace;
    script.reloadMarkdownProcessor();
    getModule('scripts/chats.js').namespace.addDOMPurifyHooks();
    getModule('tauri/main/services/chat-surface/chat-virtualization-state.js').namespace
        .initializeChatVirtualization({ chat_virtualization_enabled: false });
    const { power_user } = getModule('scripts/power-user.js').namespace;
    const { extension_settings } = getModule('scripts/extensions.js').namespace;
    const formatter = getModule('scripts/st-context.js').namespace.getContext().messageFormatter;
    return { ...runtime, script, power_user, extension_settings, formatter };
}

function controlFormattingTransport() {
    let next;
    return {
        dispatch(complete) {
            if (!next) {
                complete();
                return;
            }
            const gate = next;
            next = null;
            gate.resolve(complete);
        },
        holdNext() {
            const gate = Promise.withResolvers();
            next = gate;
            return {
                entered: gate.promise,
                async release() { (await gate.promise)(); },
            };
        },
    };
}

function enableFormattingWorker(getModule, extension_settings) {
    const { regex_placement } = getModule('scripts/extensions/regex/engine.js').namespace;
    extension_settings.regex = [{
        id: 'render-lifetime', scriptName: 'render-lifetime',
        findRegex: '/ORIGINAL/g', replaceString: 'PREPARED_OLD', trimStrings: [],
        placement: [regex_placement.AI_OUTPUT], markdownOnly: true, substituteRegex: 0,
    }];
}

const message = (mes, extra = {}) => ({
    name: 'Alice', mes, is_user: false, is_system: false,
    send_date: '2026-01-01T12:00:00Z', extra,
});
const PREPARED_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=';
const PENDING_VIDEO = '/user/images/Alice/pending-video.mp4';

function trackAudioObservers(window) {
    const active = new Set();
    const Observer = window.MutationObserver;
    window.MutationObserver = class extends Observer {
        observe(target, options) {
            super.observe(target, options);
            active.add(this);
        }
        disconnect() {
            super.disconnect();
            active.delete(this);
        }
    };
    return active;
}

function controlMediaLoading(window, initialReadyState = 0) {
    // happy-dom has no decoder or HAVE_* constants. Control that browser boundary,
    // while leaving the actual renderer, DOM events and AudioPlayer intact.
    const readiness = new WeakMap();
    const paused = new WeakMap();
    const plays = [];
    for (const [name, value] of Object.entries({ HAVE_NOTHING: 0, HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2 })) {
        Object.defineProperty(window.HTMLMediaElement, name, { configurable: true, value });
    }
    Object.defineProperties(window.HTMLMediaElement.prototype, {
        readyState: { configurable: true, get() { return readiness.get(this) ?? initialReadyState; } },
        currentSrc: { configurable: true, get() { return this.src; } },
        paused: { configurable: true, get() { return paused.get(this) ?? true; } },
        play: { configurable: true, value() {
            plays.push(this);
            paused.set(this, false);
            return Promise.resolve();
        } },
        pause: { configurable: true, value() { paused.set(this, true); } },
    });
    return {
        plays,
        seed(element, time, playing) {
            readiness.set(element, 2);
            paused.set(element, !playing);
            element.currentTime = time;
        },
        metadata(element) {
            readiness.set(element, 1);
            element.dispatchEvent(new window.Event('loadedmetadata'));
        },
    };
}

async function openPlayback(t, { type = 'video', detached = false, preview = false, playing = true, initialReadyState = 0 } = {}) {
    const runtime = await openRuntime(t, { identity: HOSTS.android });
    const { window, script } = runtime;
    const loading = controlMediaLoading(window, initialReadyState);
    const current = message('Playback restoration', {
        media: [{ type, url: type === 'video' ? PENDING_VIDEO : '/user/images/Alice/pending-audio.wav' }],
    });
    script.chat.push(current);
    let root;
    if (detached) {
        root = script.updateMessageElement(current, { messageId: 0 })[0];
    } else {
        await script.printMessages();
        root = window.document.querySelector('#chat > .mes');
    }
    await window.happyDOM.waitUntilComplete();
    const roots = [root];
    if (preview) {
        roots.push(root.cloneNode(true));
        window.document.body.append(roots[1]);
    }
    const originals = roots.map(target => target.querySelector(type));
    originals.forEach((element, index) => {
        assert.ok(element, 'The actual renderer must prepare the original media');
        loading.seed(element, preview && index === 0 ? 99 : 17.8, playing);
    });
    script.appendMediaToMessage(current, window.jQuery(roots), 'none');
    await window.happyDOM.waitUntilComplete();
    const media = roots.map(target => target.querySelector(type));
    media.forEach((element, index) => {
        assert.ok(element && element !== originals[index], 'Restoration must target an actual newly committed element');
    });
    return { ...runtime, current, roots, root, media, loading };
}

test('sync and batch formatting produce the same sanitized HTML, including empty regex results', async t => {
    const { window, script, getModule, extension_settings, formatter } = await openRuntime(t);
    const { regex_placement } = getModule('scripts/extensions/regex/engine.js').namespace;
    extension_settings.regex = [
        ['before', '/BEFORE/g', '**REGEX**'], ['erase', '/ERASE/g', ''],
    ].map(([id, findRegex, replaceString]) => ({
        id, scriptName: id, findRegex, replaceString, trimStrings: [],
        placement: [regex_placement.AI_OUTPUT], markdownOnly: true, substituteRegex: 0,
    }));
    formatter.addHook(text => text.replace('RAW', 'BEFORE'), { stage: formatter.stage.BEFORE_REGEX });
    formatter.addHook(text => text.replace('REGEX', 'DISPLAY') || '**restored**', { stage: formatter.stage.AFTER_REGEX });
    formatter.addHook(html => html + '<span onclick="bad()">formatted</span><script>bad()</script>');
    script.chat.push(message('RAW'), message('ERASE'));
    const expected = script.chat.map((item, id) => formatter.format(item.mes, item.name, false, false, id));
    await script.printMessages();
    const bodies = [...window.document.querySelectorAll('#chat > .mes .mes_text')];
    assert.deepEqual(bodies.map(body => body.innerHTML), Array.from(expected));
    assert.deepEqual(bodies.map(body => body.querySelector('strong')?.textContent), ['DISPLAY', 'restored']);
    assert.equal(bodies[0].querySelector('span')?.textContent, 'formatted');
    assert.ok(bodies.every(body => !body.querySelector('script, [onclick]')));
});

test('refresh applies a late formatter hook to already displayed body and reasoning', async t => {
    const { window, script, formatter } = await openRuntime(t);
    script.chat.push(message('Answer', { reasoning: 'Thought' }));
    await script.printMessages();
    formatter.addHook(html => html + '<b>late hook</b>');
    await script.refreshChatContent();
    assert.match(window.document.querySelector('#chat .mes_text').textContent, /late hook/);
    assert.match(window.document.querySelector('#chat .mes_reasoning').textContent, /late hook/);
});

test('pending chat formatting cannot commit after its chat or message is replaced', async t => {
    for (const mode of ['clear only', 'same length chat', 'shorter chat', 'message replaced without reset', 'message edited']) {
        await t.test(mode, async t => {
            const transport = controlFormattingTransport();
            const { window, script, getModule, extension_settings, power_user } = await openRuntime(
                t, { identity: HOSTS.android }, transport.dispatch,
            );
            enableFormattingWorker(getModule, extension_settings);
            const originalArray = script.chat;
            const current = message('ORIGINAL first');
            script.chat.push(current);
            if (mode === 'shorter chat') script.chat.push(message('ORIGINAL second'));
            power_user.auto_scroll_chat_to_bottom = true;
            const chatRoot = window.document.querySelector('#chat');
            const scrollWrites = [];
            let top = 73;
            Object.defineProperty(chatRoot, 'scrollTop', {
                configurable: true,
                get: () => top,
                set(value) { top = value; scrollWrites.push(value); },
            });
            const gate = transport.holdNext();
            const pending = script.printMessages().then(
                value => ({ ok: true, value }),
                error => ({ ok: false, error: error.message }),
            );
            await gate.entered;
            if (mode === 'message edited') {
                current.mes = 'CURRENT edited';
            } else if (mode === 'message replaced without reset') {
                script.replaceChatContents([message('CURRENT replacement')]);
            } else {
                await script.clearChat({ clearData: mode !== 'clear only' });
                if (mode !== 'clear only') script.chat.push(message('CURRENT replacement'));
            }
            scrollWrites.length = 0;
            await gate.release();
            const outcome = await pending;
            await window.happyDOM.waitUntilComplete();

            assert.equal(outcome.ok, true, outcome.error);
            assert.equal(outcome.value, undefined, 'The public print entry remains void');
            assert.equal(window.document.querySelectorAll('#chat > .mes').length, 0,
                'Superseded preparation must not mount a stale message');
            assert.equal(scrollWrites.length, 0, 'Superseded printing must not scroll the current view');
            assert.equal(script.chat === originalArray, true);
            const wanted = mode === 'clear only' ? 'PREPARED_OLD first'
                : mode === 'message edited' ? 'CURRENT edited' : 'CURRENT replacement';
            assert.equal(await script.printMessages(), undefined);
            assert.deepEqual(
                [...window.document.querySelectorAll('#chat > .mes .mes_text')].map(element => element.textContent),
                [wanted],
                'A current retry must render the actual current message',
            );
            assert.equal(await script.redisplayChat({ fade: false }), undefined,
                'The public redisplay entry remains void');
        });
    }
});

test('pending chat formatting refresh cannot overwrite a newer body edit', async t => {
    const transport = controlFormattingTransport();
    const { window, script, getModule, extension_settings } = await openRuntime(
        t, { identity: HOSTS.android }, transport.dispatch,
    );
    enableFormattingWorker(getModule, extension_settings);
    const current = message('ORIGINAL first');
    script.chat.push(current);
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const root = window.document.querySelector('#chat > .mes');
    const gate = transport.holdNext();
    const pending = script.refreshChatContent();
    await gate.entered;
    current.mes = 'CURRENT edited';
    script.updateMessageElement(current, { messageId: 0, messageElement: window.jQuery(root) });
    assert.equal(root.querySelector('.mes_text').textContent, 'CURRENT edited');
    await gate.release();
    assert.equal(await pending, undefined);
    assert.equal(root.querySelector('.mes_text').textContent, 'CURRENT edited',
        'The old refresh must leave the newer body intact');
    await script.refreshChatContent();
    assert.equal(root.querySelector('.mes_text').textContent, 'CURRENT edited');
});

test('pending chat formatting content processing cannot scroll after a reset', async t => {
    const { window, script, power_user } = await openRuntime(t, { identity: HOSTS.android });
    const entered = Promise.withResolvers();
    const released = Promise.withResolvers();
    let hold = true;
    window.__TAURITAVERN__.api.chatSurface.registerContentProcessor({
        id: 'test/held-content-render',
        async prepare(_context, renderBase) {
            const html = await renderBase();
            if (hold) {
                entered.resolve();
                await released.promise;
                hold = false;
            }
            return html;
        },
    });
    script.chat.push(message('Current content'));
    power_user.auto_scroll_chat_to_bottom = true;
    const root = window.document.querySelector('#chat');
    const writes = [];
    let top = 73;
    Object.defineProperty(root, 'scrollTop', {
        configurable: true, get: () => top,
        set(value) { top = value; writes.push(value); },
    });
    const pending = script.printMessages();
    await entered.promise;
    await script.clearChat();
    writes.length = 0;
    released.resolve();
    assert.equal(await pending, undefined);
    await window.happyDOM.waitUntilComplete();
    assert.equal(root.querySelectorAll(':scope > .mes').length, 0);
    assert.equal(writes.length, 0, 'Retired content completion must not restart print scrolling');
    await script.printMessages();
    assert.equal(root.querySelector('.mes_text').textContent, 'Current content');
});

test('content processor raw edits finish a current print with normal scrolling', async t => {
    const { window, script, power_user } = await openRuntime(t, { identity: HOSTS.android });
    window.__TAURITAVERN__.api.chatSurface.registerContentProcessor({
        id: 'test/raw-edit-print',
        prepare({ message }, renderBase) {
            message.mes = '**NORMALIZED**';
            return renderBase();
        },
    });
    const current = message('Unprocessed body');
    script.chat.push(current);
    power_user.auto_scroll_chat_to_bottom = true;
    const root = window.document.querySelector('#chat');
    const writes = [];
    let top = 73;
    Object.defineProperty(root, 'scrollTop', {
        configurable: true, get: () => top,
        set(value) { top = value; writes.push(value); },
    });

    assert.equal(await script.printMessages(), undefined);
    await window.happyDOM.waitUntilComplete();
    assert.equal(current.mes, '**NORMALIZED**');
    assert.equal(root.querySelector('.mes_text strong').textContent, 'NORMALIZED');
    assert.equal(writes.length > 0, true, 'A current processed print must perform its normal scrolling');
});

test('completed printing and late media readiness cannot scroll a retired chat view', async t => {
    const { window, script, power_user } = await openRuntime(t, { identity: HOSTS.android });
    controlMediaLoading(window);
    const frames = new Map();
    let nextFrame = 0;
    window.requestAnimationFrame = callback => { frames.set(++nextFrame, callback); return nextFrame; };
    window.cancelAnimationFrame = id => frames.delete(id);
    const root = window.document.querySelector('#chat');
    const writes = [];
    let top = 73;
    Object.defineProperty(root, 'scrollTop', {
        configurable: true, get: () => top,
        set(value) { top = value; writes.push(value); },
    });
    power_user.auto_scroll_chat_to_bottom = true;
    script.chat.push(message('Retiring after print completes', {
        media: [{ type: 'video', url: PENDING_VIDEO }],
    }));
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const video = root.querySelector('video');
    assert.ok(video);
    assert.ok(frames.size > 0, 'The completed print must still have its real scroll frame queued');
    await script.clearChat();
    writes.length = 0;
    video.dispatchEvent(new window.Event('loadeddata'));
    for (const [id, callback] of frames) {
        frames.delete(id);
        callback(window.performance.now());
    }
    assert.deepEqual(writes, [], 'Retirement must stop both the queued frame and late readiness scroll');
});

test('an older media preparation cannot restore images after the current projection is cleared', async t => {
    const { window, script, getModule } = await openRuntime(t, { identity: HOSTS.android });
    const current = message('Current message');
    script.chat.push(current);
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const root = window.document.querySelector('#chat > .mes');
    const { appendMediaToMessage } = getModule('scripts/st-context.js').namespace.getContext();

    current.extra.media = [{ type: 'image', url: '/user/images/Alice/obsolete.png' }];
    appendMediaToMessage(current, window.jQuery(root), 'none');
    current.extra.media = [];
    appendMediaToMessage(current, window.jQuery(root), 'none');
    await window.happyDOM.waitUntilComplete();

    assert.equal(current.extra.media.length, 0);
    assert.equal(root.querySelectorAll('.mes_media_wrapper .mes_media_container').length, 0,
        'The empty current projection must not be replaced by an older image preparation');
});

test('a slow earlier video cannot replace a later prepared image on the same message', async t => {
    const { window, script, getModule } = await openRuntime(t, { identity: HOSTS.android });
    const current = message('Current message');
    script.chat.push(current);
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const root = window.document.querySelector('#chat > .mes');
    const { appendMediaToMessage } = getModule('scripts/st-context.js').namespace.getContext();

    current.extra.media = [{ type: 'video', url: PENDING_VIDEO }];
    appendMediaToMessage(current, window.jQuery(root), 'none');
    current.extra.media = [{ type: 'image', url: PREPARED_IMAGE }];
    appendMediaToMessage(current, window.jQuery(root), 'none');
    await window.happyDOM.waitUntilComplete();

    assert.equal(root.querySelector('.mes_img')?.getAttribute('src'), PREPARED_IMAGE);
    assert.equal(root.querySelectorAll('.mes_video').length, 0);
});

test('updating one target preserves the still-current media preparation on another target', async t => {
    const { window, script, getModule } = await openRuntime(t, { identity: HOSTS.android });
    const current = message('Current message');
    script.chat.push(current);
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const root = window.document.querySelector('#chat > .mes');
    const preview = root.cloneNode(true);
    window.document.body.append(preview);
    const { appendMediaToMessage } = getModule('scripts/st-context.js').namespace.getContext();

    current.extra.media = [{ type: 'video', url: PENDING_VIDEO }];
    script.appendImageToMessage(current, window.jQuery(root).add(preview), 'none');
    current.extra.media = [{ type: 'image', url: PREPARED_IMAGE }];
    appendMediaToMessage(current, window.jQuery(root), 'none');
    await window.happyDOM.waitUntilComplete();

    assert.equal(root.querySelector('.mes_img')?.getAttribute('src'), PREPARED_IMAGE);
    assert.equal(root.querySelectorAll('.mes_video').length, 0);
    assert.equal(preview.querySelector('.mes_video')?.getAttribute('src'), PENDING_VIDEO);
    assert.equal(preview.querySelectorAll('.mes_img').length, 0);
});

test('media completion in a moved preview cannot reset the current chat scroll', async t => {
    const { window, script, getModule } = await openRuntime(t, { identity: HOSTS.android });
    const old = message('Moving to a preview');
    script.chat.push(old, message('The current chat remains visible'));
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const chatRoot = window.document.getElementById('chat');
    // happy-dom does not calculate layout; model a current chat with a usable scroll range.
    Object.defineProperties(chatRoot, {
        scrollHeight: { configurable: true, value: 1200 },
        clientHeight: { configurable: true, value: 400 },
    });
    script.setChatScrollTop(0);
    const root = chatRoot.querySelector('.mes[mesid="0"]');
    const { appendMediaToMessage } = getModule('scripts/st-context.js').namespace.getContext();
    old.extra.media = [{ type: 'video', url: PENDING_VIDEO }];
    appendMediaToMessage(old, window.jQuery(root), 'keep');
    window.document.body.append(root);
    script.setChatScrollTop(145);
    assert.equal(script.getChatScrollTop(), 145);
    await window.happyDOM.waitUntilComplete();

    assert.equal(root.querySelector('.mes_video')?.getAttribute('src'), PENDING_VIDEO);
    assert.equal(script.getChatScrollTop(), 145, 'A preview has no ownership of the current chat scroll');
});

test('detached message construction still prepares its media before mounting', async t => {
    const { window, script } = await openRuntime(t, { identity: HOSTS.android });
    const current = message('Detached message', { media: [{ type: 'image', url: PREPARED_IMAGE }] });
    script.chat.push(current);
    const prepared = script.updateMessageElement(current, { messageId: 0 });
    await window.happyDOM.waitUntilComplete();

    assert.equal(prepared[0].isConnected, false);
    assert.equal(prepared.find('.mes_img').attr('src'), PREPARED_IMAGE);
});

test('superseded audio preparation leaves no live DOM observers after media is cleared', async t => {
    const { window, script } = await openRuntime(t, { identity: HOSTS.android });
    const current = message('Audio preparation');
    script.chat.push(current);
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const root = window.document.querySelector('#chat > .mes');
    const activeObservers = trackAudioObservers(window);

    current.extra.media = [{ type: 'audio', url: '/user/images/Alice/pending-audio.wav' }];
    script.appendMediaToMessage(current, window.jQuery(root), 'none');
    current.extra.media = [];
    script.appendMediaToMessage(current, window.jQuery(root), 'none');
    await window.happyDOM.waitUntilComplete();

    assert.equal(root.querySelectorAll('.mes_media_container').length, 0);
    assert.equal(activeObservers.size, 0, 'Discarded preparations must not retain document observers');
});

test('retired message roots cannot accept pending media', async t => {
    for (const operation of ['clear', 'delete', 'remount']) {
        await t.test(operation, async t => {
            const { window, script } = await openRuntime(t, { identity: HOSTS.android });
            controlMediaLoading(window);
            const current = message('Retiring a pending media view');
            script.chat.push(current);
            await script.printMessages();
            await window.happyDOM.waitUntilComplete();
            const root = window.document.querySelector('#chat > .mes');
            const activeObservers = trackAudioObservers(window);

            current.extra.media = [{ type: 'audio', url: '/user/images/Alice/pending-retired.wav' }];
            script.appendMediaToMessage(current, window.jQuery(root), 'none');
            assert.equal(root.querySelectorAll('audio').length, 0, 'The original media acceptance must still be pending');
            let retiring;
            if (operation === 'remount') {
                current.extra.media = [];
                retiring = script.redisplayChat({ fade: false });
                await retiring;
            } else {
                retiring = operation === 'clear' ? script.clearChat() : script.deleteMessage(0);
            }
            assert.equal(root.isConnected, false, 'The real chat operation must unmount before media acceptance');
            await retiring;
            await window.happyDOM.waitUntilComplete();

            assert.equal(root.querySelectorAll('audio').length, 0, 'A retired root must not accept a new player');
            assert.equal(activeObservers.size, 0, 'A retired pending target must not create page observers');
        });
    }
});

test('a failed message preparation cannot accept pending media', async t => {
    const { window, script } = await openRuntime(t, { identity: HOSTS.android });
    controlMediaLoading(window);
    const activeObservers = trackAudioObservers(window);
    let root;
    window.__TAURITAVERN__.api.chatSurface.registerParticipant({
        id: 'test/pending-media-fault',
        protocolVersion: 1,
        prepareContent({ content }) {
            root = content.closest('.mes');
            throw new Error('Pending media preparation failed');
        },
    });
    script.chat.push(message('A failed prepared view', {
        media: [{ type: 'audio', url: '/user/images/Alice/pending-failed.wav' }],
    }));

    await assert.rejects(script.printMessages());
    assert.ok(root, 'The actual participant must have received the materialized message');
    assert.equal(root.isConnected, false);
    await window.happyDOM.waitUntilComplete();

    assert.equal(root.querySelectorAll('audio').length, 0, 'Discarding a preparation must prevent its pending player');
    assert.equal(activeObservers.size, 0);
});

test('retiring one root preserves another target of the same pending media request', async t => {
    const { window, script } = await openRuntime(t, { identity: HOSTS.android });
    controlMediaLoading(window);
    const current = message('A pending media request in two views');
    script.chat.push(current);
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const root = window.document.querySelector('#chat > .mes');
    const preview = root.cloneNode(true);
    window.document.body.append(preview);
    const activeObservers = trackAudioObservers(window);

    current.extra.media = [{ type: 'audio', url: '/user/images/Alice/pending-shared.wav', title: 'Shared pending audio' }];
    script.appendImageToMessage(current, window.jQuery(root).add(preview), 'none');
    assert.equal(root.querySelectorAll('audio').length, 0);
    assert.equal(preview.querySelectorAll('audio').length, 0);
    await script.clearChat();
    await window.happyDOM.waitUntilComplete();

    assert.equal(root.querySelectorAll('audio').length, 0);
    const audio = preview.querySelector('audio');
    assert.ok(audio, 'The independent preview must still accept the shared preparation');
    assert.equal(preview.querySelector('.audio-player-title').textContent, 'Shared pending audio');
    preview.querySelector('.audio-player-volume').click();
    assert.equal(audio.muted, true);
    assert.equal(activeObservers.size, 1, 'Only the still-current preview may retain a player observer');

    preview.remove();
    await window.happyDOM.waitUntilComplete();
    assert.equal(activeObservers.size, 0);
});

test('retiring prepared audio views releases their resources without retiring another target', async t => {
    const { window, script } = await openRuntime(t, { identity: HOSTS.android });
    await window.happyDOM.waitUntilComplete();
    const activeObservers = trackAudioObservers(window);
    const current = message('Prepared audio views');
    script.chat.push(current);
    const root = script.updateMessageElement(current, { messageId: 0 })[0];
    const roots = [root, root.cloneNode(true), root.cloneNode(true)];
    current.extra.media = [{ type: 'audio', url: '/user/images/Alice/prepared-audio.wav', title: 'Prepared audio' }];
    script.appendMediaToMessage(current, window.jQuery(roots), 'none');
    await window.happyDOM.waitUntilComplete();
    const audio = roots.map(target => target.querySelector('audio'));
    for (const target of roots) {
        assert.equal(target.isConnected, false);
        assert.equal(target.querySelector('.audio-player-title')?.textContent, 'Prepared audio');
        target.querySelector('.audio-player-volume').click();
    }
    assert.ok(audio.every(element => element.muted), 'All prepared controls must operate on their actual media');

    current.extra.media = [];
    script.appendImageToMessage(current, window.jQuery(roots[0]), 'none');
    window.jQuery(roots[2]).empty();
    await window.happyDOM.waitUntilComplete();

    assert.equal(roots[0].querySelector('audio'), null);
    assert.ok(!audio[0].getAttribute('src'), 'Clearing detached media must release its resource');
    assert.ok(!audio[2].getAttribute('src'), 'Clearing the entire detached root must release its resource');
    assert.equal(activeObservers.size, 1, 'Only the still-current target may retain its observer');
    assert.equal(audio[1].getAttribute('src'), '/user/images/Alice/prepared-audio.wav');
    roots[1].querySelector('.audio-player-volume').click();
    assert.equal(audio[1].muted, false, 'Another target remains usable after the two retirements');

    window.jQuery(roots[1]).empty();
    await window.happyDOM.waitUntilComplete();
    assert.equal(activeObservers.size, 0);
    assert.ok(!audio[1].getAttribute('src'));
});

test('prepared audio survives Fragment and preview moves and releases at its new owner', async t => {
    const { window, script } = await openRuntime(t, { identity: HOSTS.android });
    await window.happyDOM.waitUntilComplete();
    const activeObservers = trackAudioObservers(window);
    const roots = [];
    const fragments = [];
    for (let id = 0; id < 2; id++) {
        const current = message('Moving prepared audio', {
            media: [{ type: 'audio', url: '/user/images/Alice/moving-audio.wav', title: 'Moving audio' }],
        });
        script.chat.push(current);
        const root = script.updateMessageElement(current, { messageId: id })[0];
        const fragment = window.document.createDocumentFragment();
        fragment.append(root);
        roots.push(root);
        fragments.push(fragment);
    }
    await window.happyDOM.waitUntilComplete();
    const audio = roots.map(target => target.querySelector('audio'));
    for (const root of roots) {
        assert.equal(root.querySelector('.audio-player-title')?.textContent, 'Moving audio');
        root.querySelector('.audio-player-volume').click();
    }
    assert.ok(audio.every(element => element.muted));

    window.document.getElementById('chat').append(fragments[0]);
    await window.happyDOM.waitUntilComplete();
    roots[0].querySelector('.audio-player-volume').click();
    assert.equal(audio[0].muted, false, 'Fragment mounting must retain the prepared player');
    window.document.body.append(roots[0]);
    await window.happyDOM.waitUntilComplete();
    roots[0].querySelector('.audio-player-volume').click();
    assert.equal(audio[0].muted, true, 'Moving a connected root into a preview must retain its player');
    assert.equal(audio[0].getAttribute('src'), '/user/images/Alice/moving-audio.wav');

    const nextPreparation = window.document.createDocumentFragment();
    nextPreparation.append(roots[1]);
    await window.happyDOM.waitUntilComplete();
    roots[1].querySelector('.audio-player-volume').click();
    assert.equal(audio[1].muted, false, 'Moving into another preparation tree must retain its player');

    roots[0].remove();
    nextPreparation.replaceChildren();
    await window.happyDOM.waitUntilComplete();
    assert.equal(activeObservers.size, 0, 'The moved players must observe retirement at their new owners');
    assert.ok(audio.every(element => !element.getAttribute('src')));
});

test('accepted detached audio releases after its first caller-owned Fragment is cleared', async t => {
    const { window, script } = await openRuntime(t, { identity: HOSTS.android });
    await window.happyDOM.waitUntilComplete();
    const activeObservers = trackAudioObservers(window);
    const roots = [0, 1].map(id => {
        const current = message('Accepted before Fragment assignment', {
            media: [{ type: 'audio', url: '/user/images/Alice/accepted-audio.wav' }],
        });
        script.chat.push(current);
        const root = script.updateMessageElement(current, { messageId: id })[0];
        assert.equal(root.parentNode, null, 'The synchronous materializer still returns a parentless root');
        return root;
    });
    await window.happyDOM.waitUntilComplete();
    const audio = roots.map(root => root.querySelector('audio'));
    for (const [index, root] of roots.entries()) {
        assert.ok(audio[index]);
        assert.equal(root.isConnected, false);
        assert.equal(root.parentElement, null);
        root.querySelector('.audio-player-volume').click();
        assert.equal(audio[index].muted, true);

        const fragment = window.document.createDocumentFragment();
        fragment.append(root);
        if (index === 1) await window.happyDOM.waitUntilComplete();
        fragment.replaceChildren();
        assert.equal(fragment.querySelector('audio'), null);
        assert.equal(root.parentNode, null);
    }
    await window.happyDOM.waitUntilComplete();

    assert.equal(activeObservers.size, 0, 'A retired preparation must release its page observer');
    assert.ok(audio.every(element => !element.getAttribute('src')), 'Both retirement orderings must release their source');
});

test('parking a mounted audio view outside the document retires its playback resources', async t => {
    const { window, script, media: [audio], loading } = await openPlayback(t, {
        type: 'audio', initialReadyState: 2,
    });
    const root = window.document.querySelector('#chat > .mes');
    loading.seed(audio, 17.8, true);
    assert.equal(audio.paused, false);

    const fragment = window.document.createDocumentFragment();
    fragment.append(root);
    await window.happyDOM.waitUntilComplete();

    assert.equal(root.isConnected, false);
    assert.equal(audio.paused, true, 'Unmounting must stop the original active playback');
    assert.ok(!audio.getAttribute('src'), 'Unmounting must release the original media source');
});

test('audio controls operate on each actual container in a target collection', async t => {
    const { window, script } = await openRuntime(t, { identity: HOSTS.android });
    const loading = controlMediaLoading(window);
    const current = message('Audio in multiple views');
    script.chat.push(current);
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const root = window.document.querySelector('#chat > .mes');
    const preview = root.cloneNode(true);
    window.document.body.append(preview);

    current.extra.media = [{ type: 'audio', url: '/user/images/Alice/pending-audio.wav', title: 'Shared audio' }];
    script.appendMediaToMessage(current, window.jQuery(root).add(preview), 'none');
    await window.happyDOM.waitUntilComplete();

    const audio = [root, preview].map(target => target.querySelector('.mes_audio'));
    for (const [index, target] of [root, preview].entries()) {
        assert.ok(audio[index]);
        assert.equal(target.querySelector('.audio-player-title')?.textContent, 'Shared audio');
        target.querySelector('.audio-player-volume').click();
        assert.equal(audio[index].muted, true, 'Each view must control its own rendered audio');
        loading.seed(audio[index], 17.8, true);
    }

    current.extra.media = [];
    script.appendMediaToMessage(current, window.jQuery(root).add(preview), 'none');
    await window.happyDOM.waitUntilComplete();
    assert.ok(audio.every(element => !element.getAttribute('src')), 'Both accepted resources must be retired');
    assert.ok(audio.every(element => element.paused), 'Retirement must pause media before clearing its source');
});

test('late metadata cannot restore retired media playback', async t => {
    const cases = [
        {
            name: 'video projection cleared',
            retire({ current, root, script, window }) {
                current.extra.media = [];
                script.appendMediaToMessage(current, window.jQuery(root), 'none');
            },
        },
        {
            name: 'audio projection cleared before observer cleanup',
            type: 'audio',
            retire({ current, root, script, window }) {
                current.extra.media = [];
                script.appendMediaToMessage(current, window.jQuery(root), 'none');
            },
        },
        {
            name: 'new preparation owns the still-connected old media',
            retire({ current, root, script, window, media }) {
                current.extra.media = [{ type: 'video', url: '/user/images/Alice/later-video.mp4' }];
                script.appendMediaToMessage(current, window.jQuery(root), 'none');
                assert.equal(media[0].isConnected, true);
                assert.ok(root.querySelector('.mes_media_wrapper').contains(media[0]));
            },
        },
        {
            name: 'media moved out of its original container remains connected',
            retire({ root, window, media }) {
                const destination = window.document.createElement('div');
                window.document.body.append(destination);
                destination.append(media[0]);
                assert.equal(media[0].isConnected, true);
                assert.equal(root.querySelector('.mes_media_wrapper').contains(media[0]), false);
            },
        },
        {
            name: 'clearChat retires the whole message while its container still holds the media',
            retire({ root, script, media }) {
                const clearing = script.clearChat({ clearData: true });
                assert.equal(root.isConnected, false);
                assert.ok(root.querySelector('.mes_media_wrapper').contains(media[0]));
                return clearing;
            },
        },
    ];
    for (const scenario of cases) {
        await t.test(scenario.name, async t => {
            const runtime = await openPlayback(t, { type: scenario.type });
            const { window, media: [element], loading } = runtime;
            assert.equal(element.currentTime, 0, 'The new media must still be waiting for metadata');
            const retired = scenario.retire(runtime);
            // Dispatch synchronously: audio's removal observer must not mask a stale restoration.
            loading.metadata(element);
            assert.deepEqual({ time: element.currentTime, plays: loading.plays.length }, { time: 0, plays: 0 });
            await retired;
            await window.happyDOM.waitUntilComplete();
        });
    }
});

test('current media restores playback across metadata readiness and mounting', async t => {
    for (const scenario of [
        { name: 'mounted and playing', expectedTime: 17.8, expectedPlays: 1 },
        { name: 'mounted and paused', playing: false, expectedTime: 17.8, expectedPlays: 0 },
        { name: 'metadata already available', initialReadyState: 1, expectedTime: 17.8, expectedPlays: 1 },
        { name: 'prepared detached then mounted before metadata', detached: true, mount: true, expectedTime: 17.8, expectedPlays: 1 },
        { name: 'still detached when metadata arrives', detached: true, expectedTime: 0, expectedPlays: 0 },
    ]) {
        await t.test(scenario.name, async t => {
            const { window, root, media: [element], loading } = await openPlayback(t, scenario);
            if (scenario.mount) {
                window.document.body.append(root);
            }
            loading.metadata(element);
            assert.equal(element.currentTime, scenario.expectedTime);
            assert.equal(loading.plays.length, scenario.expectedPlays);
            if (scenario.expectedPlays) {
                assert.equal(loading.plays[0], element);
            }
        });
    }
});

test('late restoration remains valid for the other target when one target is updated', async t => {
    const { window, script, current, root, roots, media, loading } = await openPlayback(t, { preview: true });
    current.extra.media = [{ type: 'video', url: '/user/images/Alice/later-video.mp4' }];
    script.appendImageToMessage(current, window.jQuery(root), 'none');
    media.forEach(element => loading.metadata(element));

    assert.equal(media[0].currentTime, 0);
    assert.equal(media[1].currentTime, 17.8, 'Keep the existing URL-keyed state shared by accepted targets');
    assert.equal(loading.plays.length, 1);
    assert.equal(loading.plays[0], media[1]);
    assert.equal(roots[1].querySelector('video'), media[1], 'The connected preview remains a valid target outside the chat');
    await window.happyDOM.waitUntilComplete();
});

test('obsolete media controls ignore a removed attachment while current enlargement still works', async t => {
    const { window, script, getModule } = await openRuntime(t, { identity: HOSTS.android });
    getModule('scripts/chats.js').namespace.initChatUtilities();
    const { Popup } = getModule('scripts/popup.js').namespace;
    const current = message('Current images', {
        media_display: 'list',
        media: [
            { type: 'image', url: PREPARED_IMAGE, title: 'Kept title' },
            { type: 'image', url: PREPARED_IMAGE, title: 'Removed title' },
        ],
    });
    script.chat.push(current);
    await script.printMessages();
    await window.happyDOM.waitUntilComplete();
    const root = window.document.querySelector('#chat > .mes');
    const obsolete = root.querySelector('.mes_media_container[data-index="1"]');
    assert.ok(obsolete);

    current.extra.media.pop();
    script.appendMediaToMessage(current, window.jQuery(root), 'none');
    const attempts = ['.mes_img', '.mes_media_enlarge'].map(selector => {
        const control = obsolete.querySelector(selector);
        assert.ok(control, 'The original media control must be rendered');
        const event = window.jQuery.Event('click');
        window.jQuery(control).trigger(event);
        return event.result;
    });
    await Promise.all(attempts);
    await window.happyDOM.waitUntilComplete();
    assert.equal(window.document.querySelector('.img_enlarged_container'), null);

    const event = window.jQuery.Event('click');
    window.jQuery(root.querySelector('.mes_media_enlarge')).trigger(event);
    await event.result;
    await window.happyDOM.waitUntilComplete();
    const popup = Popup.util.popups.find(item => item.dlg.isConnected);
    assert.ok(popup, 'The current attachment must still open its normal enlargement');
    const image = popup.dlg.querySelector('.img_enlarged');
    assert.equal(image?.getAttribute('src'), current.extra.media[0].url);
    assert.equal(image.classList.contains('zoomed'), true);
    assert.equal(popup.dlg.querySelector('.img_enlarged_title')?.textContent, current.extra.media[0].title);
    await popup.completeCancelled();
});

test('reasoning opens when content arrives and respects manual collapse during streaming', async t => {
    const { window, script, getModule, power_user } = await openRuntime(t);
    const { ReasoningHandler } = getModule('scripts/reasoning.js').namespace;
    power_user.reasoning.auto_expand = true;
    power_user.trim_spaces = false;
    script.chat.push(message('Answer', { reasoning: '  \n ', reasoning_duration: 1000 }));
    await script.printMessages();
    const root = window.document.querySelector('#chat > .mes');
    const details = root.querySelector('.mes_reasoning_details');
    assert.equal(details.open, false);
    const handler = new ReasoningHandler();
    handler.initHandleMessage(root);
    handler.reasoning = 'First thought';
    handler.updateDom(0);
    assert.equal(details.open, true);
    details.open = false;
    handler.reasoning += ' continued';
    handler.updateDom(0);
    assert.equal(details.open, false);
});

test('cancelling an empty reasoning edit discards the draft and collapses the block', async t => {
    const { window, script, getModule } = await openRuntime(t);
    getModule('scripts/reasoning.js').namespace.initReasoning();
    script.chat.push(message('Answer', { reasoning: '' }));
    await script.printMessages();
    const root = window.document.querySelector('#chat > .mes');
    window.jQuery(root).find('.mes_reasoning_edit').trigger('click');
    root.querySelector('.reasoning_edit_textarea').value = 'unsaved thought';
    window.jQuery(root).find('.mes_reasoning_edit_cancel').trigger('click');
    assert.equal(root.querySelector('.reasoning_edit_textarea'), null);
    assert.equal(root.querySelector('.mes_reasoning_details').open, false);
    assert.equal(script.chat[0].extra.reasoning, '');
});

test('message context stays distinct across clones and follows message renumbering', async t => {
    const { window, script } = await openRuntime(t);
    script.chat.push(message('First'), message('Second'));
    await script.printMessages();
    const roots = [...window.document.querySelectorAll('#chat > .mes')];
    assert.deepEqual(roots.map(root => computeAccessibleName(root)), ['Alice #0', 'Alice #1']);
    script.chat.shift();
    script.updateViewMessageIds();
    const remaining = window.document.querySelector('#chat > .mes');
    assert.equal(computeAccessibleName(remaining), 'Alice #0');
    await script.messageEdit(0);
    const editor = remaining.querySelector('#curEditTextarea');
    assert.equal(computeAccessibleDescription(editor), 'Alice #0');
    assert.equal(editor.value, 'Second');
});

test('code copying uses the shared click activation once for keyboard and direct clicks', async t => {
    const { window, script, getModule } = await openRuntime(t);
    const root = window.document.createElement('div');
    root.innerHTML = '<pre><code class="hljs">a &amp; b</code></pre>';
    window.document.body.append(root);
    const copied = [];
    window.navigator.clipboard.writeText = async text => { copied.push(text); };
    script.addCopyToCodeBlocks(root);
    script.addCopyToCodeBlocks(root);
    getModule('scripts/keyboard.js').namespace.initKeyboard();
    const copy = root.querySelector('.code-copy');
    copy.focus();
    copy.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await Promise.resolve();
    copy.click();
    await Promise.resolve();
    assert.deepEqual(copied, ['a & b', 'a & b']);
});
