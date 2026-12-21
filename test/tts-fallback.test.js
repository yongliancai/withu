import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createTtsCircuit, permanentTtsError } from '../server/ttsFallback.js';
import { chineseVoice, installDeviceSpeech, originalMessageText } from '../public/device-speech.js';
import { ttsSelftest } from '../server/ttsSelftest.js';

test('cloud success, transient recovery, disabled setting, concurrent retirement logs once, restart/model change retries', async () => {
  let calls = 0, logs = 0, failure;
  const deps = { log: () => logs++,
    request: async () => { calls++; if (failure) throw failure; return Buffer.from('mock mp3'); } };
  const tts = createTtsCircuit(deps), opts = { model: 'fake', enabled: true };
  assert.equal(String(await tts(opts)), 'mock mp3');
  failure = Object.assign(new Error('temporary'), { status: 503 });
  await assert.rejects(tts(opts)); failure = null;
  assert.equal(String(await tts(opts)), 'mock mp3');
  assert.equal(await tts({ ...opts, enabled: false }), null); assert.equal(calls, 3);
  failure = { status: 404, code: 'model_not_found' };
  assert.deepEqual(await Promise.all([tts(opts), tts(opts)]), [null, null]);
  assert.equal(await tts(opts), null); assert.equal(calls, 5); assert.equal(logs, 2);
  failure = null;
  assert.equal(String(await createTtsCircuit(deps)(opts)), 'mock mp3');
  assert.equal(String(await tts({ ...opts, model: 'replacement' })), 'mock mp3');
  assert.equal(calls, 7);
  assert.equal(permanentTtsError({ status: 400, message: 'invalid voice' }), false);
  assert.equal(permanentTtsError({ status: 410, message: 'Model has been shut down' }), true);
});

test('a stalled synthesis does not block another user', async () => {
  let release;
  const tts = createTtsCircuit({ log() {}, request: ({ userId }) => userId === 'slow'
    ? new Promise(resolve => { release = resolve; }) : Promise.resolve('fast audio') });
  const slow = tts({ model: 'fake', enabled: true, userId: 'slow' });
  assert.equal(await tts({ model: 'fake', enabled: true, userId: 'fast' }), 'fast audio');
  release('slow audio'); assert.equal(await slow, 'slow audio');
});

function harness(voices = [], support = true) {
  const doc = new EventTarget(), win = new EventTarget(); let cancels = 0, speaks = [];
  const button = { hidden: true, isConnected: true, dataset: { deviceSpeech: '同一段文字' }, textContent: '播放・裝置朗讀',
    setAttribute(k,v) { this[k] = v; }, closest: () => button };
  doc.querySelectorAll = () => [button]; doc.body = {};
  win.MutationObserver = class { observe() {} disconnect() {} };
  if (support) {
    win.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    win.speechSynthesis = Object.assign(new EventTarget(), { getVoices: () => voices, cancel: () => cancels++, speak: u => speaks.push(u) });
  }
  const ctl = installDeviceSpeech(win, doc);
  const click = () => { const e = new Event('click'); Object.defineProperty(e, 'target', { value: button }); doc.dispatchEvent(e); };
  return { win, doc, button, ctl, click, speaks, cancels: () => cancels };
}
test('zh-TW preferred, Chinese fallback, no Chinese voice and unsupported browser show text only', () => {
  const cn = { localService: true, lang: 'zh-CN' }, tw = { localService: true, lang: 'zh-TW' };
  assert.equal(chineseVoice([cn, tw]), tw); assert.equal(chineseVoice([cn]), cn);
  for (const h of [harness([{ localService: true, lang: 'en-US' }]), harness([], false)]) {
    assert.equal(h.button.hidden, true); h.click(); assert.equal(h.speaks.length, 0); h.ctl.dispose();
  }
});
test('manual play/stop, same text, completion/error reset, voices load later, leaving room cancels', () => {
  const voices = [], h = harness(voices);
  assert.equal(h.speaks.length, 0); assert.equal(h.button.hidden, true);
  voices.push({ localService: true, lang: 'zh-TW' }); h.win.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
  assert.equal(h.button.hidden, false); h.click();
  assert.equal(h.speaks[0].text, '同一段文字'); assert.equal(h.button['aria-pressed'], 'true');
  h.click(); assert.equal(h.cancels(), 1); h.click(); h.win.dispatchEvent(new Event('hashchange'));
  assert.equal(h.cancels(), 2); assert.equal(h.button['aria-pressed'], 'false');
  h.click(); h.speaks.at(-1).onend(); assert.equal(h.button['aria-pressed'], 'false');
  h.click(); h.speaks.at(-1).onerror(); assert.equal(h.button['aria-pressed'], 'false');
  h.click(); h.button.isConnected = false; h.ctl.refresh(); assert.equal(h.cancels(), 3);
  h.ctl.dispose();
});

test('privacy and language order: local Taiwan, Chinese, Cantonese; online voices never used', () => {
  const tw = { lang: 'zh-TW', localService: true }, cn = { lang: 'zh-CN', localService: true }, hk = { lang: 'zh-HK', localService: true };
  assert.equal(chineseVoice([hk, cn, tw]), tw); assert.equal(chineseVoice([hk, cn]), cn);
  assert.equal(chineseVoice([hk]), hk);
  assert.equal(chineseVoice([{ lang: 'zh-TW', localService: false }]), undefined);
  assert.equal(chineseVoice([{ lang: 'zh-TW' }]), undefined);
});

test('recording and reply holds stop active reading and prevent every button until released', () => {
  const h = harness([{ lang: 'zh-TW', localService: true }]);
  h.click(); const release = h.ctl.hold();
  assert.equal(h.cancels(), 1); assert.equal(h.button.disabled, true);
  h.click(); assert.equal(h.speaks.length, 1);
  const waiting = h.ctl.hold(); release(); h.click(); assert.equal(h.speaks.length, 1);
  waiting(); assert.equal(h.button.disabled, false); h.click(); assert.equal(h.speaks.length, 2);
  // Denied permission, cancelled recording, and errors share the idempotent release path.
  for (const outcome of ['denied', 'cancelled', 'error', 'complete']) {
    const done = h.ctl.hold(); done(); done(); assert.equal(h.button.disabled, false, outcome);
  }
  h.ctl.dispose();
});

test('feedback reads original message data without playback button label', () => {
  assert.equal(originalMessageText([{ id: 7, text: '原文' }], 7), '原文');
  assert.equal(originalMessageText([], 7), '');
});

test('retirement classification and six-hour single probe use injected time', async () => {
  for (const error of [
    { status: 400, message: 'The voice for this model is no longer available' },
    { status: 400, message: 'The parameter for this model is deprecated' },
    { status: 403, code: 'model_not_found' }, { status: 429 }, { name: 'TimeoutError' },
  ]) assert.equal(permanentTtsError(error), false);
  assert.equal(permanentTtsError({ status: 404, code: 'model_not_found' }), true);
  assert.equal(permanentTtsError({ status: 410, message: 'The model is no longer available' }), true);
  let time = 0, calls = 0, logs = 0, finish;
  const opts = { model: 'fake', enabled: true };
  const tts = createTtsCircuit({ now: () => time, log: () => logs++, request: async () => {
    calls++; if (calls > 1) await new Promise(r => { finish = r; }); throw { status: 404, code: 'model_not_found' };
  } });
  await tts(opts); time = 6 * 3600000 - 1; await tts(opts); assert.equal(calls, 1);
  time++; const probe = tts(opts); assert.equal(await tts(opts), null); assert.equal(calls, 2);
  finish(); await probe; assert.equal(logs, 2); await tts(opts); assert.equal(calls, 2);
  time += 6 * 3600000; const next = tts(opts); finish(); await next; assert.equal(calls, 3);
});

test('admin TTS disabled/retired fail and skip STT; success checks STT', async () => {
  for (const mode of ['disabled', 'retired']) {
    let requests = 0;
    const r = await ttsSelftest({ status: () => mode, tts: async () => { requests++; return null; }, stt: () => { throw Error('must not call'); } });
    assert.equal(r.speech.ok, false); assert.match(r.speech.error, mode === 'disabled' ? /已關閉/ : /雲端語音模型已停用/);
    assert.equal(r.transcription.error, '沒有測試音檔，未檢查'); assert.equal(requests, mode === 'disabled' ? 0 : 1);
  }
  const r = await ttsSelftest({ status: () => 'ready', tts: async () => Buffer.from('fake'), stt: async () => 'transcribed' });
  assert.equal(r.speech.ok, true); assert.equal(r.transcription.ok, true);
});

test('real chat recorder handlers lock before permission, release on denial, cancellation, errors and reply completion', async () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const source = app.slice(app.indexOf('  async function startRecording()'), app.indexOf('  // poll for proactive messages'));
  for (const mode of ['denied', 'constructor error', 'cancel', 'send', 'recorder error']) {
    const h = harness([{ lang: 'zh-TW', localService: true }]); h.click();
    const elements = Object.fromEntries(['composer','recComposer','recT','recCancel','recSend'].map(k => ['#'+k, {}]));
    let recorder, reply;
    const context = { deviceSpeech: h.ctl, live: () => true, $: k => elements[k], Date, Blob, FormData,
      setInterval: () => 1, clearInterval() {}, pad: String, toast() {},
      send: () => new Promise(r => { reply = r; }),
      navigator: { mediaDevices: { getUserMedia: async () => {
        assert.equal(h.button.disabled, true); assert.equal(h.cancels(), 1);
        if (mode === 'denied') throw Error('denied');
        return { getTracks: () => [{ stop() {} }] };
      } } },
      MediaRecorder: class {
        constructor() { if (mode === 'constructor error') throw Error('mock'); recorder = this; }
        start() {} stop() { this.done = this.onstop(); }
      }, window: {} };
    await vm.runInNewContext(`(${source})`, context)();
    if (mode === 'cancel') { elements['#recCancel'].onclick(); await recorder.done; }
    if (mode === 'recorder error') recorder.onerror();
    if (mode === 'send') {
      recorder.ondataavailable({ data: new Blob([new Uint8Array(2048)]) });
      elements['#recSend'].onclick(); assert.equal(h.button.disabled, true); h.click(); assert.equal(h.speaks.length, 1);
      reply(); await recorder.done;
    }
    assert.equal(h.button.disabled, false, mode); h.ctl.dispose();
  }
});

test('real call microphone locks before permission and releases on denial or recorder failure', async () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = app.indexOf('  mic.onclick = async', app.indexOf('async function openCall'));
  const source = app.slice(start, app.indexOf('  const send = async', start));
  for (const denied of [true, false]) {
    const h = harness([{ lang: 'zh-TW', localService: true }]); h.click();
    const context = { busy: false, rec: null, stream: null, ended: false, mic: { classList: { add() {} } },
      deviceSpeech: h.ctl, releaseSpeech() {}, audio: null, Date, setSub() {}, toast() {}, window: {},
      navigator: { mediaDevices: { getUserMedia: async () => {
        assert.equal(h.button.disabled, true); assert.equal(h.cancels(), 1);
        if (denied) throw Error('permission'); return { getTracks: () => [{ stop() {} }] };
      } } }, MediaRecorder: class { start() {} } };
    vm.runInNewContext(source, context); await context.mic.onclick();
    if (!denied) { assert.equal(h.button.disabled, true); context.rec.onerror(); }
    assert.equal(h.button.disabled, false); assert.equal(context.mic.disabled, false); h.ctl.dispose();
  }
});
