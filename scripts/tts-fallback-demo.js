// Local PM harness: real app/routes, fake account, temporary SQLite, no paid/external calls.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'withu-tts-demo-'));
// Do not inherit application settings or credentials, and disable config.js's .env loader.
const system = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|SystemRoot|WINDIR|TEMP|TMP|ComSpec)$/i.test(k)));
process.env = { ...system, MOCK_LLM: '1', DATA_DIR: temporary, PORT: '3191', PUBLIC_URL: 'http://127.0.0.1:3190',
  CLOUD_TTS_ENABLED: '1', TURN_PLANNER: '0', CHECK_MODEL: '0' };
process.loadEnvFile = undefined;
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return Promise.reject(new Error('mock: external fetch blocked'));
  return originalFetch(input, init);
};
for (const protocol of [http, https]) {
  const request = protocol.request;
  protocol.request = function(input, ...args) {
    const host = typeof input === 'string' || input instanceof URL ? new URL(input).hostname : input.hostname || input.host;
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) throw new Error('mock: external HTTP blocked');
    return request.call(this, input, ...args);
  };
}
// Every listener is loopback-only. This process is a test harness, never a deployment entry point.
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function(port, ...args) {
  if (typeof port === 'number') return listen.call(this, port, '127.0.0.1', ...args.filter(a => typeof a !== 'string'));
  return listen.call(this, port, ...args);
};
// Use existing mock responses but request a voice bubble to exercise the real engine fallback.
registerHooks({ load(url, context, nextLoad) {
  const loaded = nextLoad(url, context);
  if (url.endsWith('/server/mock.js')) return { ...loaded, source: String(loaded.source).replace('voice: false', 'voice: true') };
  return loaded;
} });
// Keep the fake character awake at local noon; time continues to advance normally.
const realNow = Date.now.bind(Date), began = realNow();
Date.now = () => Date.parse('2026-12-19T04:00:00Z') + realNow() - began;

const { db } = await import('../server/db.js');
const { runTurn } = await import('../server/engine.js');
const { presenceOf } = await import('../server/presence.js');
const persona = { name: '語音測試角色', gender: 'male', job: 'barista', workplace: '測試咖啡店', traits: '自然溫柔',
  archetype: 'gentle', proactivity: 'quiet', voice: 'cedar', home: '台北市', birthday: '01-01', signature: '',
  threads: [], look: {}, schedule: { start: '09:00', end: '18:00', days: [] } };
const settings = { realisticDelay: false, tourDone: true, roomTourDone: true, seenNews: '9999', showSuggestions: false, feedbackConsent: false };
db.prepare(`INSERT INTO users (id,nickname,call_name,recovery_code,settings,created_at,last_active_at) VALUES ('u_tts_pm','PM 假帳號','PM','MOCK-TTS1',?,?,?)`).run(JSON.stringify(settings), Date.now(), Date.now());
db.prepare(`INSERT INTO characters (id,user_id,origin,persona,created_at) VALUES ('c_tts_pm','u_tts_pm','custom',?,?)`).run(JSON.stringify(persona), Date.now());
db.prepare(`INSERT INTO relationships (id,user_id,character_id,stage,affection,last_char_msg_at,created_at) VALUES ('r_tts_pm','u_tts_pm','c_tts_pm',2,40,?,?)`).run(Date.now(), Date.now());
db.prepare(`INSERT INTO sessions (token,user_id,created_at) VALUES ('tts-pm-local-session','u_tts_pm',?)`).run(Date.now());
const user = db.prepare(`SELECT * FROM users WHERE id='u_tts_pm'`).get();
await runTurn({ user, relId: 'r_tts_pm', userText: '請用語音陪我說說話', voiceMoment: true });
assert.ok(db.prepare(`SELECT * FROM messages WHERE rel_id='r_tts_pm' AND card LIKE '%deviceSpeech%'`).get(), 'real engine must produce fallback');
const rel = db.prepare(`SELECT * FROM relationships WHERE id='r_tts_pm'`).get();
assert.equal(presenceOf(rel, persona).code, 'online');
await import('../server/index.js');
const proxy = http.createServer((req, res) => {
  const upstream = http.request({ hostname: '127.0.0.1', port: 3191, path: req.url, method: req.method,
    headers: { ...req.headers, cookie: 'sid=tts-pm-local-session' } }, reply => {
    res.writeHead(reply.statusCode, reply.headers); reply.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('Mock app is starting; refresh.'); });
  req.pipe(upstream);
});
await new Promise(resolve => proxy.listen(3190, resolve));
console.log('PM mock chat: http://127.0.0.1:3190/#/chat/r_tts_pm');
console.log('Temporary data directory: ' + temporary);
console.log('Real app, fake account, mock speech; use the phone button to start/record/end a call. Ctrl+C stops.');

if (process.argv.includes('--verify')) {
  const root = 'http://127.0.0.1:3190';
  const json = async (url, options) => { const r = await fetch(root + url, options); const value = await r.json(); assert.equal(r.ok, true, JSON.stringify(value)); return value; };
  await json('/api/rels/r_tts_pm');
  const messages = await json('/api/rels/r_tts_pm/messages');
  assert.ok(messages.some(m => m.card?.deviceSpeech));
  assert.match(await (await fetch(root + '/')).text(), /src="\/app.js"/);
  assert.equal((await fetch(root + '/device-speech.js')).ok, true);
  await json('/api/rels/r_tts_pm/call/start', { method: 'POST' });
  const form = new FormData();
  const fakeWebm = new Uint8Array(2048); fakeWebm.set([0x1a, 0x45, 0xdf, 0xa3]);
  form.append('voice', new Blob([fakeWebm], { type: 'audio/webm' }), 'mock.webm'); form.append('duration', '3');
  const reply = await json('/api/rels/r_tts_pm/call/turn', { method: 'POST', body: form });
  assert.equal(reply.audio, null); assert.equal(reply.deviceSpeech, true); assert.ok(reply.texts.length);
  await json('/api/rels/r_tts_pm/call/end', { method: 'POST' });
  console.log('PASS: real engine fallback, room JSON, real frontend files, call start/turn/end using mock upload.');
  process.exit(0);
}
