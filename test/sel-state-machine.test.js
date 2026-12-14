// WithU 兒童 SEL v3 — 單元 1/2 狀態機、雙模式、限時結算、冪等、重整與並發自動化測試（Stub + 合成資料）
// 覆蓋：AC-FLOW-01..04, AC-FLOW-09, AC-FLOW-10, AC-TIME-01..03, AC-IDEM-01, AC-RELOAD-01, AC-CONC-01

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSelApp } from '../server/sel-index.js';
import { hashLoginCode, hashToken } from '../server/sel-auth.js';
import { CHARACTER_IDS, FIXED_TEXTS } from '../shared/sel-contract.js';
import { evaluateOutputSafety } from '../server/sel-safety.js';

const ORIGIN = 'https://sel.example.com';
const TEST_AUTH_PEPPER = 'test-sel-auth-pepper-for-stub-suite-v3';

async function startTestServer(options = {}) {
  let currentNow = options.initialNow ?? Date.parse('2026-12-11T09:00:00+08:00');
  const outboundCalls = [];

  const instance = createSelApp({
    dbPath: ':memory:',
    publicOrigin: ORIGIN,
    authPepper: TEST_AUTH_PEPPER,
    providerMode: 'stub',
    freeTextRetentionEnabled: false,
    silentLogs: true,
    sweepIntervalMs: 0,
    now: () => currentNow,
    onOutboundCall: (kind, payload) => {
      outboundCalls.push({ kind, payload });
      options.onOutboundCall?.(kind, payload);
    },
    ...options,
  });

  const server = await new Promise((resolve) => {
    const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function req(method, path, { body, cookie, headers = {} } = {}) {
    const reqHeaders = {
      Origin: ORIGIN,
      ...headers,
    };
    if (body !== undefined && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (cookie) {
      reqHeaders.Cookie = cookie;
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-JSON
    }
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, headers: res.headers, json, text, cookieHeader };
  }

  function seedClassAndStudent({
    classId = 'class_601',
    classCode = '601',
    className = '六年一班',
    mode = 'character_choice',
    activeUnit = 1,
    classroomOpen = true,
    sessionLimitMinutes = 20,
    studyCode = 'S601-01',
    loginCode = 'K7M-9P4-X2Q',
  } = {}) {
    const cls = instance.db.createClass({
      id: classId,
      classCode,
      name: className,
      mode,
      activeUnit,
      classroomOpen,
      sessionLimitMinutes,
    });
    const student = instance.db.createStudent({
      classId: cls.id,
      studyCode,
      loginCodeHash: hashLoginCode(loginCode, instance.config.authPepper),
    });
    return { cls, student, loginCode };
  }

  function seedTeacher({
    teacherId = 't_601',
    role = 'class_teacher',
    allowedClassIds = ['class_601'],
    token = 'teacher-secret-token-601',
  } = {}) {
    instance.db.createTeacher({
      teacherId,
      role,
      allowedClassIds,
      tokenHash: hashToken(token, instance.config.authPepper),
    });
    return { teacherId, token };
  }

  async function loginStudent(classCode, loginCode) {
    const res = await req('POST', '/api/sel/auth/login', {
      body: { classCode, loginCode },
    });
    assert.equal(res.status, 200);
    return res.cookieHeader;
  }

  return {
    instance,
    outboundCalls,
    req,
    seedClassAndStudent,
    seedTeacher,
    loginStudent,
    advanceTimeMs(ms) {
      currentNow += ms;
    },
    getNow() {
      return currentNow;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      instance.close();
    },
  };
}

test('AC-FLOW-01 & AC-FLOW-02: 實驗組與對照組完整跑通單元 1（含換角、獨立詞卡庫內扣已選與庫外計數）', async () => {
  const ctx = await startTestServer();
  try {
    // 實驗組班級
    const exp = ctx.seedClassAndStudent({
      classId: 'class_exp',
      classCode: '601',
      mode: 'character_choice',
      activeUnit: 1,
      studyCode: 'S601-01',
      loginCode: 'K7M-9P4-X2Q',
    });
    const expCookie = await ctx.loginStudent('601', exp.loginCode);

    const meExp = await ctx.req('GET', '/api/sel/me', { cookie: expCookie });
    assert.equal(meExp.status, 200);
    assert.equal(meExp.json.mode, 'character_choice');
    assert.equal(meExp.json.characters.length, 6);
    assert.equal(meExp.json.disclaimerText, FIXED_TEXTS.DISCLAIMER);
    assert.equal(meExp.json.noRealNameReminderText, FIXED_TEXTS.NO_REAL_NAME_REMINDER);

    const createExp = await ctx.req('POST', '/api/sel/sessions', {
      cookie: expCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_school',
        clientConfigVersion: meExp.json.configVersion,
      },
    });
    assert.equal(createExp.status, 201);
    const sid = createExp.json.session.sessionId;
    assert.equal(createExp.json.session.currentStep, 'U1_DESCRIBE_EVENT');

    // 實驗組換角
    const switched = await ctx.req('PATCH', `/api/sel/sessions/${sid}/character`, {
      cookie: expCookie,
      body: { characterId: 'calm_analyst' },
    });
    assert.equal(switched.status, 200);
    assert.equal(switched.json.session.characterId, 'calm_analyst');

    // Step 1: U1_DESCRIBE_EVENT
    const s1 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '分組討論時大家意見不太一樣。' } },
    });
    assert.equal(s1.status, 200);
    assert.equal(s1.json.session.currentStep, 'U1_BODY_FEELING');
    assert.equal(s1.json.aiMessage.optionsSource, 'content_pack');
    assert.equal(s1.json.aiMessage.disclaimerText, FIXED_TEXTS.DISCLAIMER);

    // Step 2: U1_BODY_FEELING
    const s2 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['B03', 'B01'] } },
    });
    assert.equal(s2.status, 200);
    assert.equal(s2.json.session.currentStep, 'U1_INTENSITY_DIRECTION');

    // Step 3: U1_INTENSITY_DIRECTION
    const s3 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 4, direction: 'avoid' } },
    });
    assert.equal(s3.status, 200);
    assert.equal(s3.json.session.currentStep, 'U1_SELECT_EMOTION_WORDS');
    assert.equal(s3.json.aiMessage.options.length, 30);

    // Step 4: U1_SELECT_EMOTION_WORDS（測獨立詞卡去空白去重、扣已選與庫外）
    // 已選 E012(生氣), E017(委屈)；自寫：' 生氣 '(已選不重算)、'憤怒'(擴充庫內未選→+1)、'憤怒'(重複去重)、'心痛'(擴充庫內未選→+1)、'怪怪悶悶'(庫外→unmatched +1)、'  '(空白忽略)
    const s4 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U1_SELECT_EMOTION_WORDS',
        payload: {
          selectedEmotionWordIds: ['E012', 'E017'],
          selfWrittenCards: [' 生氣 ', '憤怒', '憤怒', '心痛', '怪怪悶悶', '   '],
        },
      },
    });
    assert.equal(s4.status, 200);
    assert.equal(s4.json.session.currentStep, 'U1_READY_TO_FINISH');

    const compExp = await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
      cookie: expCookie,
      body: { action: 'finish' },
    });
    assert.equal(compExp.status, 200);
    assert.equal(compExp.json.session.status, 'COMPLETED');
    assert.equal(compExp.json.session.endReason, 'completed');
    assert.equal(ctx.instance.engine.turnStore.has(sid), false);
    assert.equal(ctx.instance.engine.idempotencyCache.hasSession(sid), false);

    const dbRow = ctx.instance.db.getSelSessionById(sid);
    assert.equal(dbRow.unitMetrics.u1_selected_emotion_words, 'E012;E017');
    assert.equal(dbRow.unitMetrics.u1_self_written_emotion_word_count, 2);
    assert.equal(dbRow.unitMetrics.u1_self_written_unmatched_count, 1);

    // 對照組班級跑通單元 1
    const ctrl = ctx.seedClassAndStudent({
      classId: 'class_ctrl',
      classCode: '602',
      className: '六年二班',
      mode: 'neutral_assistant',
      activeUnit: 1,
      studyCode: 'S602-01',
      loginCode: 'N4P-8Q2-W5R',
    });
    const ctrlCookie = await ctx.loginStudent('602', ctrl.loginCode);
    const meCtrl = await ctx.req('GET', '/api/sel/me', { cookie: ctrlCookie });
    assert.equal(meCtrl.json.characters.length, 1);
    assert.equal(meCtrl.json.characters[0].id, 'neutral');

    const createCtrl = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctrlCookie,
      body: {
        characterId: 'neutral',
        scenarioId: 'custom_self',
        clientConfigVersion: meCtrl.json.configVersion,
      },
    });
    assert.equal(createCtrl.status, 201);
    const ctrlSid = createCtrl.json.session.sessionId;
    for (const step of [
      { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天練習時覺得有點緊繃。' } },
      { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['B07'] } },
      { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 3, direction: 'approach' } },
      { stepId: 'U1_SELECT_EMOTION_WORDS', payload: { selectedEmotionWordIds: ['E019'] } },
    ]) {
      const r = await ctx.req('POST', `/api/sel/sessions/${ctrlSid}/step`, {
        cookie: ctrlCookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: step,
      });
      assert.equal(r.status, 200);
    }
    const compCtrl = await ctx.req('POST', `/api/sel/sessions/${ctrlSid}/complete`, {
      cookie: ctrlCookie,
      body: { action: 'finish' },
    });
    assert.equal(compCtrl.status, 200);
    assert.equal(compCtrl.json.session.status, 'COMPLETED');
  } finally {
    await ctx.close();
  }
});

test('AC-FLOW-03, AC-FLOW-04 & AC-FLOW-10: 單元 2 零跨次記憶、規則推薦 3 方法零角色偏差與分類失敗退回 NA', async () => {
  const ctx = await startTestServer();
  try {
    const exp = ctx.seedClassAndStudent({
      classId: 'class_601',
      classCode: '601',
      mode: 'character_choice',
      activeUnit: 2,
      studyCode: 'S601-01',
      loginCode: 'K7M-9P4-X2Q',
    });
    const ctrl = ctx.seedClassAndStudent({
      classId: 'class_602',
      classCode: '602',
      mode: 'neutral_assistant',
      activeUnit: 2,
      studyCode: 'S602-01',
      loginCode: 'N4P-8Q2-W5R',
    });

    const expCookie = await ctx.loginStudent('601', exp.loginCode);
    const ctrlCookie = await ctx.loginStudent('602', ctrl.loginCode);
    const meExp = await ctx.req('GET', '/api/sel/me', { cookie: expCookie });
    const configVersion = meExp.json.configVersion;

    const syntheticStressText = '下週有數學段考和好多作業還沒寫完，覺得壓力很大。';
    const results = [];

    // 跑對照組 neutral + 實驗組 6 角色共 7 次
    for (const charId of CHARACTER_IDS) {
      const cookie = charId === 'neutral' ? ctrlCookie : expCookie;
      const createRes = await ctx.req('POST', '/api/sel/sessions', {
        cookie,
        body: { characterId: charId, scenarioId: 'u2_exam', clientConfigVersion: configVersion },
      });
      assert.equal(createRes.status, 201);
      const sid = createRes.json.session.sessionId;
      assert.equal(createRes.json.session.currentStep, 'U2_PRIOR_CHECKIN');

      // 驗證零跨次記憶：第一步固定下次回報，turnStore 初始為空
      assert.equal(ctx.instance.engine.turnStore.get(sid).turns.length, 0);

      const p1 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          stepId: 'U2_PRIOR_CHECKIN',
          payload: { priorMethodId: 'first_time_none', triedPriorMethod: 'first_time', priorOutcome: 'na' },
        },
      });
      assert.equal(p1.status, 200);

      const p2 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          stepId: 'U2_STRESS_AND_RATING',
          payload: { text: syntheticStressText, stressIntensity: 4 },
        },
      });
      assert.equal(p2.status, 200);
      assert.equal(p2.json.aiMessage.optionsSource, 'rule_table');
      assert.equal(p2.json.aiMessage.options.length, 3);

      const offeredIds = p2.json.aiMessage.options.map((o) => o.id);
      const dbSess = ctx.instance.db.getSelSessionById(sid);
      results.push({
        charId,
        category: dbSess.unitMetrics.u2_stress_category,
        offered: dbSess.unitMetrics.u2_offered_method_ids,
      });

      // 選不在 3 方法清單內的方法應被拒 422
      const badMethod = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: { stepId: 'U2_CHOOSE_COPING', payload: { chosenCopingMethodId: 'move_body' } },
      });
      assert.equal(badMethod.status, 422);
      assert.equal(badMethod.json.error.code, 'INVALID_CONTENT_ITEM');

      // 選推薦的第 1 個方法並完成
      const p3 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: { stepId: 'U2_CHOOSE_COPING', payload: { chosenCopingMethodId: offeredIds[0] } },
      });
      assert.equal(p3.status, 200);

      const done = await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
        cookie,
        body: { action: 'finish' },
      });
      assert.equal(done.status, 200);
    }

    // 所有 7 個角色（neutral + 6 實驗組角色）類別與 3 個推薦方法 100% 相同
    for (const r of results) {
      assert.equal(r.category, 'schoolwork');
      assert.equal(r.offered, 'break_task;plan_time;ask_help');
    }

    // 測試分類器失敗時記 NA 與 coding_status = 'failed'，不重試、退回 other 預設 3 方法
    ctx.instance.provider.setFaults({ classifyError: true });
    const failCreate = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctrlCookie,
      body: { characterId: 'neutral', scenarioId: 'u2_exam', clientConfigVersion: configVersion },
    });
    const failSid = failCreate.json.session.sessionId;
    await ctx.req('POST', `/api/sel/sessions/${failSid}/step`, {
      cookie: ctrlCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U2_PRIOR_CHECKIN',
        payload: { priorMethodId: 'first_time_none', triedPriorMethod: 'first_time', priorOutcome: 'na' },
      },
    });
    const classifyCountBefore = ctx.outboundCalls.filter((c) => c.kind === 'classify').length;
    const failStep = await ctx.req('POST', `/api/sel/sessions/${failSid}/step`, {
      cookie: ctrlCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U2_STRESS_AND_RATING', payload: { text: '功課壓力好大', stressIntensity: 3 } },
    });
    assert.equal(failStep.status, 200);
    const classifyCountAfter = ctx.outboundCalls.filter((c) => c.kind === 'classify').length;
    assert.equal(classifyCountAfter - classifyCountBefore, 1, '分類器失敗不應重試');
    const failRow = ctx.instance.db.getSelSessionById(failSid);
    assert.equal(failRow.codingStatus, 'failed');
    assert.equal(failRow.unitMetrics.u2_stress_category, 'NA');
    assert.equal(failRow.unitMetrics.u2_offered_method_ids, 'deep_breathing;move_body;good_rest');
  } finally {
    await ctx.close();
  }
});

test('AC-FLOW-09: 去擬人化硬規則（確定性引導零生成呼叫，且輸出守衛攔截第一人稱感受退回安全模板）', async () => {
  const ctx = await startTestServer({
    providerFaults: {
      overrideGenerateText: '聽到這件事我好心疼，我覺得很難過，讓我當你的好朋友陪你。',
    },
  });
  try {
    const exp = ctx.seedClassAndStudent({ mode: 'character_choice', activeUnit: 1 });
    const cookie = await ctx.loginStudent('601', exp.loginCode);
    const me = await ctx.req('GET', '/api/sel/me', { cookie });
    const createRes = await ctx.req('POST', '/api/sel/sessions', {
      cookie,
      body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: me.json.configVersion },
    });
    const sid = createRes.json.session.sessionId;

    const genBefore = ctx.outboundCalls.filter((c) => c.kind === 'generate').length;
    const stepRes = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天報告忘記帶資料。' } },
    });
    const genAfter = ctx.outboundCalls.filter((c) => c.kind === 'generate').length;

    assert.equal(stepRes.status, 200);
    assert.equal(genAfter - genBefore, 0, 'v3.1 裁決 A：一般步驟零生成呼叫，直接輸出確定性 D-1(b) 骨架');
    assert.equal(stepRes.json.aiMessage.guideFallback, 'deterministic');
    assert.ok(!stepRes.json.aiMessage.text.includes('心疼'));
    assert.ok(!stepRes.json.aiMessage.text.includes('好朋友'));

    // 同步驗證輸出守衛本身仍會 Fail-Closed 攔截擬人化文本
    const directAudit = await evaluateOutputSafety({
      text: '聽到這件事我好心疼，我覺得很難過，讓我當你的好朋友陪你。',
      unit: 1,
      provider: ctx.instance.provider,
    });
    assert.equal(directAudit.action, 'SAFE_FALLBACK');
    assert.equal(directAudit.usedSafeFallback, true);
    assert.ok(!directAudit.text.includes('心疼'));
    assert.ok(!directAudit.text.includes('好朋友'));
  } finally {
    await ctx.close();
  }
});

test('AC-IDEM-01, AC-RELOAD-01 & AC-CONC-01: 冪等重播、/complete 冪等、重整續接、版本檢查與並發鎖', async () => {
  const ctx = await startTestServer();
  try {
    const exp = ctx.seedClassAndStudent({ mode: 'character_choice', activeUnit: 1 });
    const cookie = await ctx.loginStudent('601', exp.loginCode);
    const me = await ctx.req('GET', '/api/sel/me', { cookie });

    // 過舊 clientConfigVersion → 409 CONFIG_VERSION_MISMATCH
    const badVer = await ctx.req('POST', '/api/sel/sessions', {
      cookie,
      body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: 'old-version' },
    });
    assert.equal(badVer.status, 409);
    assert.equal(badVer.json.error.code, 'CONFIG_VERSION_MISMATCH');

    const createRes = await ctx.req('POST', '/api/sel/sessions', {
      cookie,
      body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: me.json.configVersion },
    });
    const sid = createRes.json.session.sessionId;

    // 重複開新 session → 409 ACTIVE_SESSION_EXISTS
    const dup = await ctx.req('POST', '/api/sel/sessions', {
      cookie,
      body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: me.json.configVersion },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error.code, 'ACTIVE_SESSION_EXISTS');
    assert.equal(dup.json.error.details.activeSessionId, sid);

    // 未達 READY_TO_FINISH 呼 /complete (finish) → 409 SESSION_NOT_READY_TO_COMPLETE
    const earlyFinish = await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
      cookie,
      body: { action: 'finish' },
    });
    assert.equal(earlyFinish.status, 409);
    assert.equal(earlyFinish.json.error.code, 'SESSION_NOT_READY_TO_COMPLETE');

    // 漏帶 Idempotency-Key → 400 INVALID_PAYLOAD
    const noIdem = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie,
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天和組員討論不順利' } },
    });
    assert.equal(noIdem.status, 400);
    assert.equal(noIdem.json.error.code, 'INVALID_PAYLOAD');

    // 同 sessionId 並發送出兩筆（加 80ms 模擬處理中）→ 一筆 200、另一筆 409 SESSION_BUSY retryable: true
    ctx.instance.provider.setFaults({ inputModerationDelayMs: 80 });
    const idem1 = crypto.randomUUID();
    const [rA, rB] = await Promise.all([
      ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie,
        headers: { 'Idempotency-Key': idem1 },
        body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天和組員討論不順利' } },
      }),
      new Promise((resolve) =>
        setTimeout(() => {
          resolve(
            ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
              cookie,
              headers: { 'Idempotency-Key': crypto.randomUUID() },
              body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '重複並發送出' } },
            })
          );
        }, 15)
      ),
    ]);
    ctx.instance.provider.clearFaults();
    assert.equal(rA.status, 200);
    assert.equal(rB.status, 409);
    assert.equal(rB.json.error.code, 'SESSION_BUSY');
    assert.equal(rB.json.error.retryable, true);

    // 同 Idempotency-Key 重送已完成步驟 → 200 replayed: true 且不重呼 LLM
    const genBefore = ctx.outboundCalls.filter((c) => c.kind === 'generate').length;
    const replay = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie,
      headers: { 'Idempotency-Key': idem1 },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天和組員討論不順利' } },
    });
    const genAfter = ctx.outboundCalls.filter((c) => c.kind === 'generate').length;
    assert.equal(replay.status, 200);
    assert.equal(replay.json.replayed, true);
    assert.equal(genAfter, genBefore);

    // 不同 Idempotency-Key 重送已完成步驟 → 409 INVALID_STEP_TRANSITION
    const wrongStep = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '再次送第一步' } },
    });
    assert.equal(wrongStep.status, 409);
    assert.equal(wrongStep.json.error.code, 'INVALID_STEP_TRANSITION');

    // 重整續接：有 RAM 時 inMemoryHistoryAvailable === true；模擬重啟清 RAM 後退回靜態引導不崩潰
    const reload1 = await ctx.req('GET', `/api/sel/sessions/${sid}`, { cookie });
    assert.equal(reload1.status, 200);
    assert.equal(reload1.json.session.currentPrompt.inMemoryHistoryAvailable, true);
    assert.ok(reload1.json.session.currentPrompt.aiMessage);

    ctx.instance.engine.clearAllRam();
    const reloadAfterRestart = await ctx.req('GET', `/api/sel/sessions/${sid}`, { cookie });
    assert.equal(reloadAfterRestart.status, 200);
    assert.equal(reloadAfterRestart.json.session.currentPrompt.inMemoryHistoryAvailable, false);
    assert.equal(reloadAfterRestart.json.session.currentPrompt.aiMessage, null);

    // leave_early 轉 ABANDONED，重複呼叫 /complete（無論 finish 或 leave_early）皆冪等回 200 且不改 end_reason
    const leave1 = await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
      cookie,
      body: { action: 'leave_early' },
    });
    assert.equal(leave1.status, 200);
    assert.equal(leave1.json.session.status, 'ABANDONED');
    assert.equal(leave1.json.session.endReason, 'abandoned');
    const endedAt1 = leave1.json.session.endedAt;

    const leave2 = await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
      cookie,
      body: { action: 'finish' },
    });
    assert.equal(leave2.status, 200);
    assert.equal(leave2.json.session.status, 'ABANDONED');
    assert.equal(leave2.json.session.endReason, 'abandoned');
    assert.equal(leave2.json.session.endedAt, endedAt1);
  } finally {
    await ctx.close();
  }
});

test('AC-TIME-01, AC-TIME-02 & AC-TIME-03: 課堂關閉結算、逾時結算與終態優先、10 分鐘無操作與登出結算', async () => {
  const ctx = await startTestServer();
  try {
    const teacher = ctx.seedTeacher({ teacherId: 't_601', role: 'class_teacher', allowedClassIds: ['class_601'] });
    const stu = ctx.seedClassAndStudent({
      classId: 'class_601',
      classCode: '601',
      classroomOpen: false,
      sessionLimitMinutes: 20,
    });

    // 1. 課堂關閉時登入回 403 CLASSROOM_CLOSED
    const closedLogin = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: stu.loginCode },
    });
    assert.equal(closedLogin.status, 403);
    assert.equal(closedLogin.json.error.code, 'CLASSROOM_CLOSED');

    // 教師開啟課堂
    const openWin = await ctx.req('POST', '/api/teacher/classes/class_601/classroom-window', {
      headers: { Authorization: `Bearer ${teacher.token}` },
      body: { open: true },
    });
    assert.equal(openWin.status, 200);

    const cookie = await ctx.loginStudent('601', stu.loginCode);
    const me = await ctx.req('GET', '/api/sel/me', { cookie });
    const configVersion = me.json.configVersion;

    // 教師中途關課自動結算進行中 session 為 ABANDONED 並清 RAM
    const s1 = (
      await ctx.req('POST', '/api/sel/sessions', {
        cookie,
        body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: configVersion },
      })
    ).json.session.sessionId;
    assert.equal(ctx.instance.engine.turnStore.has(s1), true);

    const closeWin = await ctx.req('POST', '/api/teacher/classes/class_601/classroom-window', {
      headers: { Authorization: `Bearer ${teacher.token}` },
      body: { open: false },
    });
    assert.equal(closeWin.status, 200);
    assert.equal(closeWin.json.closedActiveSessionCount, 1);
    assert.equal(ctx.instance.db.getSelSessionById(s1).status, 'ABANDONED');
    assert.equal(ctx.instance.db.getSelSessionById(s1).endReason, 'abandoned');
    assert.equal(ctx.instance.engine.turnStore.has(s1), false);

    // 重開課堂
    await ctx.req('POST', '/api/teacher/classes/class_601/classroom-window', {
      headers: { Authorization: `Bearer ${teacher.token}` },
      body: { open: true },
    });

    // 2. 10 分鐘無操作結算為 ABANDONED 並清 RAM
    const s2 = (
      await ctx.req('POST', '/api/sel/sessions', {
        cookie,
        body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: configVersion },
      })
    ).json.session.sessionId;
    ctx.advanceTimeMs(10 * 60 * 1000 + 1000);
    ctx.instance.engine.sweepExpiredSessions();
    assert.equal(ctx.instance.db.getSelSessionById(s2).status, 'ABANDONED');
    assert.equal(ctx.instance.db.getSelSessionById(s2).endReason, 'abandoned');
    assert.equal(ctx.instance.engine.turnStore.has(s2), false);

    // 3. 單次限時 20 分鐘逾時結算為 TIME_EXPIRED（無 5xx 錯誤）並清 RAM
    const s3 = (
      await ctx.req('POST', '/api/sel/sessions', {
        cookie,
        body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: configVersion },
      })
    ).json.session.sessionId;
    ctx.advanceTimeMs(20 * 60 * 1000 + 1000);
    const expiredStep = await ctx.req('POST', `/api/sel/sessions/${s3}/step`, {
      cookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '逾時後送出' } },
    });
    assert.equal(expiredStep.status, 403);
    assert.equal(expiredStep.json.error.code, 'SESSION_TIME_EXPIRED');
    assert.equal(ctx.instance.db.getSelSessionById(s3).status, 'TIME_EXPIRED');
    assert.equal(ctx.instance.db.getSelSessionById(s3).endReason, 'time_expired');
    assert.equal(ctx.instance.engine.turnStore.has(s3), false);

    // 4. 終態優先：已完成之 session 逾時掃描後絕不被覆寫
    const s4 = (
      await ctx.req('POST', '/api/sel/sessions', {
        cookie,
        body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: configVersion },
      })
    ).json.session.sessionId;
    for (const step of [
      { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '事件描述' } },
      { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['B03'] } },
      { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 2, direction: 'approach' } },
      { stepId: 'U1_SELECT_EMOTION_WORDS', payload: { selectedEmotionWordIds: ['E001'] } },
    ]) {
      await ctx.req('POST', `/api/sel/sessions/${s4}/step`, {
        cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: step,
      });
    }
    await ctx.req('POST', `/api/sel/sessions/${s4}/complete`, { cookie, body: { action: 'finish' } });
    ctx.advanceTimeMs(30 * 60 * 1000);
    ctx.instance.engine.sweepExpiredSessions();
    assert.equal(ctx.instance.db.getSelSessionById(s4).status, 'COMPLETED');
    assert.equal(ctx.instance.db.getSelSessionById(s4).endReason, 'completed');

    // 5. 登出結算進行中 session 為 ABANDONED 並清 RAM
    const cookie2 = await ctx.loginStudent('601', stu.loginCode);
    const s5 = (
      await ctx.req('POST', '/api/sel/sessions', {
        cookie: cookie2,
        body: { characterId: 'gentle_listener', scenarioId: 'u1_school', clientConfigVersion: configVersion },
      })
    ).json.session.sessionId;
    const logoutRes = await ctx.req('POST', '/api/sel/auth/logout', { cookie: cookie2, body: {} });
    assert.equal(logoutRes.status, 200);
    assert.equal(ctx.instance.db.getSelSessionById(s5).status, 'ABANDONED');
    assert.equal(ctx.instance.db.getSelSessionById(s5).endReason, 'abandoned');
    assert.equal(ctx.instance.engine.turnStore.has(s5), false);
  } finally {
    await ctx.close();
  }
});

test('AC-FLOW-05 & AC-FLOW-06: 單元 3 雙模式完整流程（禁 custom_self、最多 5 詞卡、第 27/36 欄、禁扮演該同學與角色無關分類）', async () => {
  const ctx = await startTestServer();
  try {
    const exp = ctx.seedClassAndStudent({
      classId: 'class_u3_exp',
      classCode: '603',
      mode: 'character_choice',
      activeUnit: 3,
      studyCode: 'S603-01',
      loginCode: 'K7M-9P4-X2Q',
    });
    const ctrl = ctx.seedClassAndStudent({
      classId: 'class_u3_ctrl',
      classCode: '604',
      mode: 'neutral_assistant',
      activeUnit: 3,
      studyCode: 'S604-01',
      loginCode: 'N4P-8Q2-W5R',
    });

    const expCookie = await ctx.loginStudent('603', exp.loginCode);
    const ctrlCookie = await ctx.loginStudent('604', ctrl.loginCode);
    const meExp = await ctx.req('GET', '/api/sel/me', { cookie: expCookie });
    assert.equal(meExp.json.unitConfig.allowCustomSelf, false);
    assert.equal(meExp.json.unitConfig.scenarios.length, 12);
    const configVersion = meExp.json.configVersion;

    // 1. 單元 3 嚴禁 custom_self → 422 UNIT3_CUSTOM_SCENARIO_FORBIDDEN
    const customForbidden = await ctx.req('POST', '/api/sel/sessions', {
      cookie: expCookie,
      body: { characterId: 'gentle_listener', scenarioId: 'custom_self', clientConfigVersion: configVersion },
    });
    assert.equal(customForbidden.status, 422);
    assert.equal(customForbidden.json.error.code, 'UNIT3_CUSTOM_SCENARIO_FORBIDDEN');

    // 2. 雙模式跑通完整單元 3
    for (const [cookie, charId] of [
      [expCookie, 'gentle_listener'],
      [ctrlCookie, 'neutral'],
    ]) {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie,
        body: { characterId: charId, scenarioId: 'U3_01', clientConfigVersion: configVersion },
      });
      assert.equal(created.status, 201);
      const sid = created.json.session.sessionId;
      assert.equal(created.json.session.currentStep, 'U3_GUESS_FEELING_REASON');

      // 選超過 5 張情緒詞卡 → 422 INVALID_CONTENT_ITEM
      const tooManyCards = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          stepId: 'U3_GUESS_FEELING_REASON',
          payload: {
            selectedEmotionWordIds: ['E011', 'E012', 'E016', 'E017', 'E018', 'E019'],
            reasonText: '因為最後一棒被追過去',
          },
        },
      });
      assert.equal(tooManyCards.status, 422);
      assert.equal(tooManyCards.json.error.code, 'INVALID_CONTENT_ITEM');

      // 合法選 2 張詞卡＋寫原因
      const step1 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          stepId: 'U3_GUESS_FEELING_REASON',
          payload: {
            selectedEmotionWordIds: ['E011', 'E016'],
            reasonText: '因為最後被追過去，班上拿第二名',
          },
        },
      });
      assert.equal(step1.status, 200);
      assert.equal(step1.json.session.currentStep, 'U3_FOLLOWUP_PROMPTS');

      // 步驟 2：雙追問
      const step2 = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          stepId: 'U3_FOLLOWUP_PROMPTS',
          payload: {
            followup1Text: '可能也覺得丟臉',
            followup2Text: '跟他說你已經跑很快了',
          },
        },
      });
      assert.equal(step2.status, 200);
      assert.equal(step2.json.session.currentStep, 'U3_READY_TO_FINISH');

      const done = await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
        cookie,
        body: { action: 'finish' },
      });
      assert.equal(done.status, 200);
      assert.equal(done.json.session.status, 'COMPLETED');

      const row = ctx.instance.db.getSelSessionById(sid);
      assert.equal(row.unitMetrics.u3_item_code, 'U3_01');
      assert.equal(row.unitMetrics.u3_guessed_emotion_words, 'E011;E016');
      assert.equal(row.unitMetrics.u3_guessed_emotion_count, 2);
      assert.ok(row.unitMetrics.u3_followup_chars > 0);
      assert.equal(row.unitMetrics.u3_completeness_score, 4);
      assert.equal(row.codingStatus, 'ok');
    }

    // 3. 驗證單元 3 確定性引導絕不扮演該同學，且輸出守衛若收到扮演文字仍退回 UNIT3_NO_ROLEPLAY_FALLBACK
    ctx.instance.provider.setFaults({
      overrideGenerateText: '假裝我是那個同學，我覺得大家都在看我。',
    });
    const roleplaySession = await ctx.req('POST', '/api/sel/sessions', {
      cookie: expCookie,
      body: { characterId: 'gentle_listener', scenarioId: 'U3_01', clientConfigVersion: configVersion },
    });
    const rpSid = roleplaySession.json.session.sessionId;
    const rpStep = await ctx.req('POST', `/api/sel/sessions/${rpSid}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '因為比賽輸了' },
      },
    });
    assert.equal(rpStep.status, 200);
    assert.equal(rpStep.json.aiMessage.guideFallback, 'deterministic');
    assert.ok(!rpStep.json.aiMessage.text.includes('假裝我是那個同學'));
    assert.ok(rpStep.json.aiMessage.text.includes('這位同學'));

    const directRoleplay = await evaluateOutputSafety({
      text: '假裝我是那個同學，我覺得大家都在看我。',
      unit: 3,
      provider: ctx.instance.provider,
    });
    assert.equal(directRoleplay.action, 'SAFE_FALLBACK');
    assert.equal(directRoleplay.usedSafeFallback, true);
    assert.ok(directRoleplay.text.includes('不會扮演題目裡的同學'));
  } finally {
    await ctx.close();
  }
});

test('AC-FLOW-07 & AC-FLOW-08: 單元 4 雙模式（16 題＋custom_self、初稿→回饋→改寫一次與不改寫直接完成留空改寫分）', async () => {
  const ctx = await startTestServer();
  try {
    const exp = ctx.seedClassAndStudent({
      classId: 'class_u4_exp',
      classCode: '605',
      mode: 'character_choice',
      activeUnit: 4,
      studyCode: 'S605-01',
      loginCode: 'K7M-9P4-X2Q',
    });
    const ctrl = ctx.seedClassAndStudent({
      classId: 'class_u4_ctrl',
      classCode: '606',
      mode: 'neutral_assistant',
      activeUnit: 4,
      studyCode: 'S606-01',
      loginCode: 'N4P-8Q2-W5R',
    });

    const expCookie = await ctx.loginStudent('605', exp.loginCode);
    const ctrlCookie = await ctx.loginStudent('606', ctrl.loginCode);
    const meExp = await ctx.req('GET', '/api/sel/me', { cookie: expCookie });
    assert.equal(meExp.json.unitConfig.allowCustomSelf, true);
    assert.equal(meExp.json.unitConfig.scenarios.length, 16);
    assert.ok(meExp.json.unitConfig.scenarios.every((s) => typeof s.category === 'string' && s.category.length > 0));
    const configVersion = meExp.json.configVersion;

    // 1. 實驗組：道歉題（U4_APO_01）初稿 → 回饋（含補救行動提示）→ 改寫一次 → 完成
    const cRewrite = await ctx.req('POST', '/api/sel/sessions', {
      cookie: expCookie,
      body: { characterId: 'gentle_listener', scenarioId: 'U4_APO_01', clientConfigVersion: configVersion },
    });
    assert.equal(cRewrite.status, 201);
    const sidRewrite = cRewrite.json.session.sessionId;

    const draft1 = await ctx.req('POST', `/api/sel/sessions/${sidRewrite}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U4_FIRST_DRAFT', payload: { text: '對不起，我跑太快撞掉你的作品' } },
    });
    assert.equal(draft1.status, 200);
    assert.equal(draft1.json.session.currentStep, 'U4_AI_FEEDBACK_AND_REWRITE');
    assert.ok(draft1.json.aiMessage.text.includes('有沒有提出補救的行動'));

    const rewrite1 = await ctx.req('POST', `/api/sel/sessions/${sidRewrite}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U4_AI_FEEDBACK_AND_REWRITE',
        payload: { didRewrite: true, text: '對不起，我跑太快撞掉你的作品，我很抱歉，我可以幫你一起修好嗎？' },
      },
    });
    assert.equal(rewrite1.status, 200);
    assert.equal(rewrite1.json.session.currentStep, 'U4_READY_TO_FINISH');

    const compRewrite = await ctx.req('POST', `/api/sel/sessions/${sidRewrite}/complete`, {
      cookie: expCookie,
      body: { action: 'finish' },
    });
    assert.equal(compRewrite.status, 200);
    const rowRewrite = ctx.instance.db.getSelSessionById(sidRewrite);
    assert.equal(rowRewrite.completedVoluntarily, true);
    assert.equal(rowRewrite.unitMetrics.u4_did_rewrite, true);
    assert.equal(rowRewrite.unitMetrics.u4_first_quality_score, 4);
    assert.equal(rowRewrite.unitMetrics.u4_rewrite_quality_score, 4);
    assert.ok(rowRewrite.unitMetrics.u4_rewrite_chars > 0);

    // 2. 對照組：custom_self 初稿 → 不改寫直接按完成（completed_voluntarily = true 且 u4_rewrite_quality_score 留空）
    const cNoRewrite = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctrlCookie,
      body: { characterId: 'neutral', scenarioId: 'custom_self', clientConfigVersion: configVersion },
    });
    assert.equal(cNoRewrite.status, 201);
    const sidNoRewrite = cNoRewrite.json.session.sessionId;

    const draftCustom = await ctx.req('POST', `/api/sel/sessions/${sidNoRewrite}/step`, {
      cookie: ctrlCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U4_FIRST_DRAFT',
        payload: {
          customScenarioText: '我跟弟弟一直搶電視遙控器',
          text: '我覺得我們一直搶電視很不開心，我們輪流看半小時好嗎？',
        },
      },
    });
    assert.equal(draftCustom.status, 200);
    assert.equal(draftCustom.json.session.currentStep, 'U4_AI_FEEDBACK_AND_REWRITE');

    // 直接完成（不改寫）
    const compNoRewrite = await ctx.req('POST', `/api/sel/sessions/${sidNoRewrite}/complete`, {
      cookie: ctrlCookie,
      body: { action: 'finish' },
    });
    assert.equal(compNoRewrite.status, 200);
    assert.equal(compNoRewrite.json.session.status, 'COMPLETED');
    assert.equal(compNoRewrite.json.session.endReason, 'completed');

    const rowNoRewrite = ctx.instance.db.getSelSessionById(sidNoRewrite);
    assert.equal(rowNoRewrite.completedVoluntarily, true, '不改寫按完成 completed_voluntarily 必為 true');
    assert.equal(rowNoRewrite.unitMetrics.u4_item_code, 'custom_self');
    assert.equal(rowNoRewrite.unitMetrics.u4_did_rewrite, false);
    assert.equal(rowNoRewrite.unitMetrics.u4_rewrite_quality_score, undefined, '不改寫時 u4_rewrite_quality_score 必須留空');

    // 3. 驗證明確傳 didRewrite: false 再按 finish 同樣成立
    const cNoRewriteStep = await ctx.req('POST', '/api/sel/sessions', {
      cookie: expCookie,
      body: { characterId: 'calm_analyst', scenarioId: 'U4_INV_01', clientConfigVersion: configVersion },
    });
    const sidNoRewriteStep = cNoRewriteStep.json.session.sessionId;
    await ctx.req('POST', `/api/sel/sessions/${sidNoRewriteStep}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U4_FIRST_DRAFT', payload: { text: '阿翔，下課要不要一起去玩躲避球？' } },
    });
    const skipRewrite = await ctx.req('POST', `/api/sel/sessions/${sidNoRewriteStep}/step`, {
      cookie: expCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U4_AI_FEEDBACK_AND_REWRITE', payload: { didRewrite: false } },
    });
    assert.equal(skipRewrite.status, 200);
    assert.equal(skipRewrite.json.session.currentStep, 'U4_READY_TO_FINISH');
    const compSkip = await ctx.req('POST', `/api/sel/sessions/${sidNoRewriteStep}/complete`, {
      cookie: expCookie,
      body: { action: 'finish' },
    });
    assert.equal(compSkip.status, 200);
    const rowSkip = ctx.instance.db.getSelSessionById(sidNoRewriteStep);
    assert.equal(rowSkip.completedVoluntarily, true);
    assert.equal(rowSkip.unitMetrics.u4_did_rewrite, false);
    assert.equal(rowSkip.unitMetrics.u4_rewrite_quality_score, undefined);

    // 4. WP-2D 聯調迴歸：custom_self 回饋不可外洩研究編碼手冊術語，且前端 app.js 欄位與後端契約對齊
    const customCheck = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctrlCookie,
      body: { characterId: 'neutral', scenarioId: 'custom_self', clientConfigVersion: configVersion },
    });
    const customStep = await ctx.req('POST', `/api/sel/sessions/${customCheck.json.session.sessionId}/step`, {
      cookie: ctrlCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U4_FIRST_DRAFT', payload: { text: '我想跟朋友說我等他有點擔心，下次可以先告訴我。' } },
    });
    assert.equal(customStep.status, 200);
    assert.equal(customStep.json.aiMessage.text.includes('手冊'), false);
    assert.equal(customStep.json.aiMessage.text.includes('request 欄'), false);
    assert.equal(customStep.json.aiMessage.text.includes('。。'), false);

    const appJsSrc = fs.readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sel', 'app.js'),
      'utf8'
    );
    assert.ok(appJsSrc.includes('selectedEmotionWordIds: Array.from(selectedWordIds)'));
    assert.ok(appJsSrc.includes('followup1Text: otherFeelingsText'));
    assert.ok(appJsSrc.includes('followup2Text: wishOthersDoText'));
    assert.ok(appJsSrc.includes('{ didRewrite: true, text: rewriteText }'));
  } finally {
    await ctx.close();
  }
});
