// Local Stub-only HTTP evidence harness. No keys, network services, or real children.
import assert from 'node:assert/strict';
import net from 'node:net';
import { createSelApp } from '../server/sel-index.js';
import { hashLoginCode, hashToken } from '../server/sel-auth.js';
import { CSV_HEADERS } from '../shared/sel-contract.js';
import { hasReflectionMarker } from '../server/sel-guidance.js';

export async function startHarness(options = {}) {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const instance = createSelApp({ dbPath: ':memory:', publicOrigin: base,
    authPepper: 'v31-synthetic-local-pepper-only', providerMode: 'stub', freeTextRetentionEnabled: false,
    silentLogs: true, sweepIntervalMs: 0, ...options });
  const server = await new Promise((resolve) => { const s = instance.app.listen(port, '127.0.0.1', () => resolve(s)); });
  let seq = 0;
  async function req(method, route, body, cookie, key) {
    const response = await fetch(base + route, { method, headers: {
      Origin: base, ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...(key ? { 'Idempotency-Key': key } : {}),
    }, body: body ? JSON.stringify(body) : undefined });
    const bytes = Buffer.from(await response.arrayBuffer());
    const text = bytes.toString('utf8');
    let json; try { json = JSON.parse(text); } catch { /* CSV */ }
    return { status: response.status, json, text, bytes,
      cookie: response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
  }
  function seed(mode, unit) {
    const n = ++seq;
    const cls = instance.db.createClass({ id: `v31_class_${n}`, classCode: String(800 + n), name: `合成班 ${n}`,
      mode, activeUnit: unit, classroomOpen: true, sessionLimitMinutes: 35 });
    const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    const loginCode = `K7M9P4X${alphabet[Math.floor(n / alphabet.length)]}${alphabet[n % alphabet.length]}`;
    const student = instance.db.createStudent({ classId: cls.id, studyCode: `SYNTH-${n}`,
      loginCodeHash: hashLoginCode(loginCode, instance.config.authPepper) });
    return { cls, student, loginCode };
  }
  async function login(seedData) {
    const r = await req('POST', '/api/sel/auth/login', { classCode: seedData.cls.classCode, loginCode: seedData.loginCode });
    assert.equal(r.status, 200); return r.cookie;
  }
  async function csv() {
    const token = 'v31-synthetic-research-token';
    if (!instance.db.getTeacherById('v31_teacher')) instance.db.createTeacher({ teacherId: 'v31_teacher', role: 'research_admin',
      allowedClassIds: ['*'], tokenHash: hashToken(token, instance.config.authPepper) });
    const teacher = await req('POST', '/api/teacher/auth/login', { teacherId: 'v31_teacher', token });
    assert.equal(teacher.status, 200);
    const exported = await req('GET', '/api/teacher/export.csv', null, teacher.cookie);
    assert.equal(exported.status, 200);
    assert.deepEqual([...exported.bytes.subarray(0, 3)], [239, 187, 191]);
    assert.equal(exported.text.replace(/^\uFEFF/u, '').split('\r\n')[0], CSV_HEADERS.join(','));
    return exported;
  }
  return { instance, base, req, seed, login, csv,
    async close() { await new Promise((resolve) => server.close(resolve)); instance.close(); } };
}

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/u, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') { if (quoted && s[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (c === ',' && !quoted) { row.push(cell); cell = ''; }
    else if (c === '\n' && !quoted) { row.push(cell.replace(/\r$/u, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  return rows;
}

export async function runJourney(ctx, mode, unit, {
  decline = false,
  explicitDecline = false,
  declineText = '不想說',
  characterId = null,
  firstText = '今天比賽失望又難過，胸口很悶',
  switchRole = false,
  canaryPrefix = '',
} = {}) {
  const seeded = ctx.seed(mode, unit), cookie = await ctx.login(seeded);
  const me = (await ctx.req('GET', '/api/sel/me', null, cookie)).json;
  const scenario = me.unitConfig.scenarios[0];
  const chosenCharId = mode === 'character_choice' ? (characterId || 'gentle_listener') : 'neutral';
  const created = await ctx.req('POST', '/api/sel/sessions', { characterId: chosenCharId,
    scenarioId: scenario.id, clientConfigVersion: me.configVersion }, cookie);
  assert.equal(created.status, 201);
  let session = created.json.session;
  const id = session.sessionId;
  const transcript = [{ step: session.currentStep, role: 'assistant', text: session.currentPrompt.promptText }];
  const opening = session.currentPrompt.promptText;
  const structure = [{ questions: (opening.match(/[？?]/gu) || []).length, reflection: hasReflectionMarker(opening), shares: (opening.match(/換成是我/gu) || []).length }];
  assert.equal(structure[0].questions, 1); assert.doesNotMatch(opening, /嗎/u);
  const pack = ctx.instance.engine.getActivePack().pack;
  let first = true;
  const messages = [];
  const isDeclining = decline || explicitDecline;
  while (!session.currentStep.endsWith('_READY_TO_FINISH')) {
    const stepId = session.currentStep;
    const payload = isDeclining && first
      ? (explicitDecline ? { explicitDecline: true } : { text: declineText })
      : {
          U1_DESCRIBE_EVENT: { text: canaryPrefix + firstText },
          U1_BODY_FEELING: { bodyFeelingIds: [pack.unit1.bodyFeelings[0].id], text: '胸口很悶' },
          U1_INTENSITY_DIRECTION: { intensity: 3, direction: 'avoid' },
          U1_SELECT_EMOTION_WORDS: { selectedEmotionWordIds: ['E011'], selfWrittenCards: [] },
          U2_PRIOR_CHECKIN: { priorMethodId: 'first_time_none', triedPriorMethod: 'first_time', priorOutcome: 'na', text: canaryPrefix + '之前還沒試過這些方法' },
          U2_STRESS_AND_RATING: { text: firstText, stressIntensity: 3 },
          U2_CHOOSE_COPING: { chosenCopingMethodId: ctx.instance.db.getSelSessionById(id).unitMetrics.u2_offered_method_ids?.split(';')[0], text: '想試試這個方法' },
          U3_GUESS_FEELING_REASON: { selectedEmotionWordIds: ['E011'], reasonText: canaryPrefix + '他沒有完成比賽，所以覺得難過' },
          U3_FOLLOWUP_PROMPTS: { followup1Text: '也可能失望', followup2Text: '希望同學一起練習' },
          U4_FIRST_DRAFT: { text: canaryPrefix + '我覺得很難過，希望下次能一起玩，謝謝' },
          U4_AI_FEEDBACK_AND_REWRITE: { didRewrite: true, text: '我想一起練習，下次可以先約好時間，謝謝' },
        }[stepId];
    transcript.push({ step: stepId, role: 'child', text: JSON.stringify(payload) });
    const key = `v31-${stepId}`;
    const r = await ctx.req('POST', `/api/sel/sessions/${id}/step`, { stepId, payload }, cookie, key);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const replay = await ctx.req('POST', `/api/sel/sessions/${id}/step`, { stepId, payload }, cookie, key);
    assert.equal(replay.json.replayed, true); assert.deepEqual(replay.json.aiMessage, r.json.aiMessage);
    session = r.json.session;
    const text = r.json.aiMessage.text; messages.push(text);
    transcript.push({ step: stepId, role: 'assistant', text });
    structure.push({ questions: (text.match(/[？?]/gu) || []).length, reflection: hasReflectionMarker(text), shares: (text.match(/換成是我/gu) || []).length });
    if (first && switchRole) {
      for (const nextCharId of ['calm_analyst', 'calm_analyst', 'energetic_cheer']) {
        const sw = await ctx.req('PATCH', `/api/sel/sessions/${id}/character`, { characterId: nextCharId }, cookie);
        assert.equal(sw.status, 200); session = sw.json.session;
      }
    }
    first = false;
  }
  const done = await ctx.req('POST', `/api/sel/sessions/${id}/complete`, { action: 'finish' }, cookie);
  assert.equal(done.status, 200); assert.equal(done.json.session.status, 'COMPLETED');
  const stored = ctx.instance.db.getSelSessionById(id);
  assert.equal(stored.characterSwitchCount, switchRole ? 2 : 0);
  assert.equal(stored.guideShareCount, isDeclining ? 0 : 1);
  assert.equal(ctx.instance.engine.turnStore.has(id), false);
  return { mode, unit, characterId: chosenCharId, id, scenario, transcript, structure, messages, stored };
}
