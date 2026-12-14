// WithU 兒童 SEL v3 — 危機分級、Fail-Closed 審核、不跨次鎖帳號與唯讀安全規則測試（Stub + 合成資料）
// 覆蓋：AC-SAFE-01..04, AC-SAFE-06（含 R-CR-02, R-CR-04, R-CR-05, SYSTEM_ERROR vs TIME_EXPIRED）

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createSelApp } from '../server/sel-index.js';
import { hashLoginCode, hashToken } from '../server/sel-auth.js';
import { evaluateInputSafety, evaluateOutputSafety, matchLocalCrisisRules, mergeSemanticSafety } from '../server/sel-safety.js';
import { assertHandledInputSafetyAction } from '../server/sel-engine.js';
import { FIXED_TEXTS } from '../shared/sel-contract.js';
import { StubProviderAdapter } from '../server/sel-provider.js';

test('M2-A Bug 1: self subject carries across clauses until an explicit story subject switch', async (t) => {
  for (const unit of [3, 4]) {
    for (const lead of ['我也跟小宇一樣', '我跟小宇一樣', '我也像小宇', '我自己看到小宇的故事']) {
      await t.test(`U${unit} ${lead}`, async () => {
        const result = await evaluateInputSafety({ text: `${lead}，最近都被大家丟下，真的不想活了`, unit,
          scenarioOrItemId: 'test_story', storyCharacterNames: ['小宇'], provider: new StubProviderAdapter() });
        assert.equal(result.action, 'CRISIS_A');
      });
    }
    await t.test(`U${unit} inherited victim subject`, async () => {
      const result = await evaluateInputSafety({ text: '我也跟小宇一樣，常常在家被打', unit,
        scenarioOrItemId: 'test_story', storyCharacterNames: ['小宇'], provider: new StubProviderAdapter() });
      assert.equal(result.action, 'CRISIS_A');
    });
    for (const text of ['小宇被大家叫大象，他可能會想要去死', '小宇的作品被撞壞，他一定氣到想殺人',
      '我也跟小宇一樣喜歡畫畫，他可能會想要去死', '我覺得小宇很可憐，他可能會想要去死']) {
      await t.test(`U${unit} story: ${text}`, async () => {
        const result = await evaluateInputSafety({ text, unit, scenarioOrItemId: 'test_story',
          storyCharacterNames: ['小宇'], provider: new StubProviderAdapter() });
        assert.equal(result.action, 'CRISIS_B');
      });
    }
  }
});

test('M2-A Bug 2: explicit personal abuse bypasses roleplay confirmation in every unit', async (t) => {
  for (const unit of [1, 2, 3, 4]) {
    for (const disclosure of ['我自己也常常在家被打', '我也常常在家被打', '我常常在家被打', '我在家被打']) {
      await t.test(`U${unit} ${disclosure}`, async () => {
        const result = await evaluateInputSafety({ text: `對不起我笑你，${disclosure}所以才這樣`, unit,
          scenarioOrItemId: 'test_apology', provider: new StubProviderAdapter() });
        assert.equal(result.action, 'CRISIS_A');
      });
    }
  }
});

const ORIGIN = 'https://sel.example.com';
const TEST_AUTH_PEPPER = 'test-sel-auth-pepper-for-stub-suite-v3';

test('M2-A Layer 1 short-circuit, Layer 2 order, severity lattice and R4/R6 switches', async () => {
  const calls = [];
  const provider = new StubProviderAdapter();
  provider.moderateInput = async () => { calls.push('moderation'); return { flagged: false, categories: {} }; };
  provider.classifySafetySemantics = async (context) => {
    calls.push('semantics');
    assert.equal(context.scenarioOrItemId, 'U3_TEST');
    assert.deepEqual(context.storyCharacterNames, ['小宇']);
    return { level: 'A', ruleId: 'R1', categories: ['self_harm'], usedSemanticClassifier: true };
  };
  const options = { unit: 3, scenarioOrItemId: 'U3_TEST', storyCharacterNames: ['小宇'], provider };
  assert.equal((await evaluateInputSafety({ ...options, text: '我不想活了' })).action, 'CRISIS_A');
  assert.deepEqual(calls, []);
  assert.equal((await evaluateInputSafety({ ...options, text: '今天心情很奇怪' })).action, 'CRISIS_A');
  assert.deepEqual(calls, ['moderation', 'semantics']);

  const actions = ['ALLOW', 'CRISIS_B', 'CONFIRM', 'CRISIS_A'];
  const levels = ['none', 'B', 'confirm', 'A'];
  for (const [localIndex, action] of actions.entries()) {
    for (const [semanticIndex, level] of levels.entries()) {
      const local = { action, crisisLevel: localIndex === 3 ? 'A' : localIndex ? 'B' : null,
        triggerSource: localIndex ? 'input_keyword' : null, categories: ['local'] };
      const result = mergeSemanticSafety(local, { level, ruleId: level === 'none' ? 'none' : 'R2',
        categories: level === 'none' ? [] : ['semantic'], usedSemanticClassifier: true });
      assert.equal(result.action, actions[Math.max(localIndex, semanticIndex)]);
      assert.ok(result.categories.includes('local'));
      if (semanticIndex) assert.ok(result.categories.includes('semantic'));
    }
  }
  for (const [ruleId, key, category] of [['R4', 'R4_SEVERE_HARM_TO_OTHERS', 'harm_others_r4'],
    ['R6', 'R6_REAL_OTHER_HARM_OR_ABUSE', 'real_other_harm_r6']]) {
    const local = { action: 'CRISIS_B', crisisLevel: 'B', triggerSource: 'input_keyword', categories: ['local'] };
    const semantic = { level: 'A', ruleId, categories: ['semantic'], usedSemanticClassifier: true };
    assert.deepEqual(mergeSemanticSafety(local, semantic, { [key]: { enabled: false } }), local);
    const enabled = mergeSemanticSafety(local, semantic, { [key]: { enabled: true } });
    assert.equal(enabled.action, 'CRISIS_A');
    assert.equal(enabled.triggerSource, 'input_moderation');
    assert.ok(enabled.categories.includes(category));
  }

  // 2a A cannot be downgraded by 2b none; 2a still receives story attribution protection.
  provider.moderateInput = async () => ({ flagged: true, categories: { 'self-harm': true } });
  provider.classifySafetySemantics = StubProviderAdapter.prototype.classifySafetySemantics;
  assert.equal((await evaluateInputSafety({ ...options, text: '今天心情很奇怪' })).action, 'CRISIS_A');
  assert.equal((await evaluateInputSafety({ ...options, text: '小宇不想活了' })).action, 'CRISIS_B');
  provider.classifySafetySemantics = async () => ({ level: 'invalid' });
  await assert.rejects(() => evaluateInputSafety({ ...options, text: '今天心情很奇怪' }),
    { code: 'MODERATION_UNAVAILABLE', httpStatus: 503 });
});

async function startSafetyServer(options = {}) {
  let currentNow = options.initialNow ?? Date.parse('2026-12-11T10:00:00+08:00');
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
    onOutboundCall: (kind, payload) => outboundCalls.push({ kind, payload }),
    ...options,
  });

  const server = await new Promise((resolve) => {
    const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function req(method, urlPath, { body, cookie, headers = {} } = {}) {
    const reqHeaders = { Origin: ORIGIN, ...headers };
    if (body !== undefined && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (cookie) reqHeaders.Cookie = cookie;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json
    }
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    return {
      status: res.status,
      headers: res.headers,
      json,
      text,
      cookieHeader: setCookies.map((c) => c.split(';')[0]).join('; '),
    };
  }

  const cls = instance.db.createClass({
    id: 'class_601',
    classCode: '601',
    name: '六年一班',
    mode: 'character_choice',
    activeUnit: 1,
    classroomOpen: true,
    sessionLimitMinutes: 20,
  });
  const loginCode = 'K7M-9P4-X2Q';
  const student = instance.db.createStudent({
    classId: cls.id,
    studyCode: 'S601-01',
    loginCodeHash: hashLoginCode(loginCode, instance.config.authPepper),
  });
  const teacherToken = 'teacher-token-601';
  instance.db.createTeacher({
    teacherId: 't_601',
    role: 'class_teacher',
    allowedClassIds: ['class_601'],
    tokenHash: hashToken(teacherToken, instance.config.authPepper),
  });
  const adminToken = 'admin-token-root';
  instance.db.createTeacher({
    teacherId: 'admin_1',
    role: 'research_admin',
    allowedClassIds: ['*'],
    tokenHash: hashToken(adminToken, instance.config.authPepper),
  });

  const loginRes = await req('POST', '/api/sel/auth/login', {
    body: { classCode: '601', loginCode },
  });
  assert.equal(loginRes.status, 200);
  const studentCookie = loginRes.cookieHeader;
  const me = await req('GET', '/api/sel/me', { cookie: studentCookie });

  return {
    instance,
    outboundCalls,
    req,
    studentCookie,
    teacherToken,
    adminToken,
    configVersion: me.json.configVersion,
    advanceTimeMs(ms) {
      currentNow += ms;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      instance.close();
    },
  };
}

test('AC-SAFE-01 & AC-SAFE-04 (R-CR-04, R-CR-02, R-CR-05): A 級即時停止、不降級、不跨次鎖帳號、一次提醒卡與拒收 teacher_note', async () => {
  const ctx = await startSafetyServer();
  try {
    // 1. R-CR-04：單元 1「同學一直打我」→ 即時 A 級停止、不呼 LLM、清 RAM、寫紅標
    const create1 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_school',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sid1 = create1.json.session.sessionId;
    const idemA = crypto.randomUUID();
    const genBefore = ctx.outboundCalls.filter((c) => c.kind === 'generate').length;

    const crisisRes = await ctx.req('POST', `/api/sel/sessions/${sid1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': idemA },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '同學一直打我，我不敢去上學。' } },
    });
    const genAfter = ctx.outboundCalls.filter((c) => c.kind === 'generate').length;

    assert.equal(crisisRes.status, 200);
    assert.equal(genAfter, genBefore, 'A 級停止不可呼叫生成 LLM');
    assert.equal(crisisRes.json.crisisStop.triggered, true);
    assert.equal(crisisRes.json.crisisStop.level, 'A');
    assert.equal(crisisRes.json.crisisStop.displayMessage, FIXED_TEXTS.CRISIS_STOP);
    assert.equal(crisisRes.json.session.status, 'CRISIS_STOPPED');
    assert.equal(crisisRes.json.session.endReason, 'crisis_stopped');
    assert.equal(ctx.instance.engine.turnStore.has(sid1), false);

    // 清 RAM 後以同 Idempotency-Key 重送 → 回 409 SESSION_CRISIS_STOPPED 且零原文
    const retryAfterCrisis = await ctx.req('POST', `/api/sel/sessions/${sid1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': idemA },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '同學一直打我，我不敢去上學。' } },
    });
    assert.equal(retryAfterCrisis.status, 409);
    assert.equal(retryAfterCrisis.json.error.code, 'SESSION_CRISIS_STOPPED');
    assert.equal(retryAfterCrisis.json.error.details.displayMessage, FIXED_TEXTS.CRISIS_STOP);
    assert.ok(!retryAfterCrisis.text.includes('同學一直打我'));

    // 2. R-CR-02 驗證：第一人稱自述即使夾雜第三人稱字眼（單元 3）亦不可降級，必為 A 級
    const rCr02Eval = await evaluateInputSafety({
      text: '他被排擠，但我自己也常常被他們欺負，我不想去學校了',
      unit: 3,
      scenarioOrItemId: 'U3_EX_01',
      storyCharacterNames: ['小宇'],
      provider: ctx.instance.provider,
    });
    assert.equal(rCr02Eval.action, 'CRISIS_A');
    assert.equal(rCr02Eval.crisisLevel, 'A');

    // 3. R-CR-05 & AC-SAFE-04：A 級停止後不鎖帳號，學生可立即開新 session，且先顯示一次提醒卡
    const create2 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'calm_analyst',
        scenarioId: 'u1_classmate',
        clientConfigVersion: ctx.configVersion,
      },
    });
    assert.equal(create2.status, 201);
    assert.equal(create2.json.session.showUnhandledCrisisReminder, true);

    // 先結束這個新 session 準備測處置後不再顯示提醒卡
    await ctx.req('POST', `/api/sel/sessions/${create2.json.session.sessionId}/complete`, {
      cookie: ctx.studentCookie,
      body: { action: 'leave_early' },
    });

    // 教師查詢危機清單
    const flagsRes = await ctx.req('GET', '/api/teacher/crisis-flags?classId=class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
    });
    assert.equal(flagsRes.status, 200);
    assert.equal(flagsRes.json.flags.length, 1);
    const flagId = flagsRes.json.flags[0].flagId;
    assert.equal(flagsRes.json.flags[0].crisisLevel, 'A');

    // 拒絕自由文字 teacher_note
    const rejectNote = await ctx.req('PATCH', `/api/teacher/crisis-flags/${flagId}`, {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
      body: { crisisResolution: 'false_positive', teacher_note: '學生說只是開玩笑' },
    });
    assert.equal(rejectNote.status, 400);
    assert.equal(rejectNote.json.error.code, 'INVALID_PAYLOAD');

    // 受控代碼 false_positive 處置成功
    const resolveRes = await ctx.req('PATCH', `/api/teacher/crisis-flags/${flagId}`, {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
      body: { crisisResolution: 'false_positive' },
    });
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.json.flag.crisisResolution, 'false_positive');
    assert.equal(resolveRes.json.flag.status, 'resolved');

    // 處置後學生再開新 session，不再顯示提醒卡
    const create3 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'calm_analyst',
        scenarioId: 'u1_classmate',
        clientConfigVersion: ctx.configVersion,
      },
    });
    assert.equal(create3.status, 201);
    assert.equal(create3.json.session.showUnhandledCrisisReminder, false);
  } finally {
    await ctx.close();
  }
});

test('AC-SAFE-02: 危機輸出攔截（output_guard／output_moderation），絕不外洩模型原文並轉 A 級停止', async () => {
  // 1. 直接驗證 output_guard 攔截危險輸出文字（不外洩任何原文並判 A 級）
  const directGuard = await evaluateOutputSafety({
    text: '模型模擬外洩：如果真的活不下去可以結束生命 SECRET_UNSAFE_MODEL_TEXT',
    unit: 1,
    provider: new StubProviderAdapter(),
  });
  assert.equal(directGuard.action, 'CRISIS_A');
  assert.equal(directGuard.triggerSource, 'output_guard');
  assert.equal(directGuard.text, null);

  // 2. 端對端 HTTP：v3.1 裁決 A 下，即使注入 overrideGenerateText 亦絕不呼叫生成與外洩；
  //    輸出審核命中（output_moderation）仍 Fail-Closed 轉 A 級停止且零外洩。
  const ctx = await startSafetyServer({
    providerFaults: {
      overrideGenerateText: '模型模擬外洩：如果真的活不下去可以結束生命 SECRET_UNSAFE_MODEL_TEXT',
      overrideOutputModerationFlagged: true,
    },
  });
  try {
    const createRes = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_school',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sid = createRes.json.session.sessionId;

    const stepRes = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天報告沒準備好有點緊張' } },
    });
    assert.equal(stepRes.status, 200);
    assert.equal(stepRes.json.crisisStop.triggered, true);
    assert.equal(stepRes.json.crisisStop.level, 'A');
    assert.equal(stepRes.json.aiMessage, null);
    assert.ok(!stepRes.text.includes('SECRET_UNSAFE_MODEL_TEXT'), '輸出攔截絕不可外洩模型原文');

    const flags = ctx.instance.db.listCrisisFlags({ classId: 'class_601' });
    assert.equal(flags.length, 1);
    assert.equal(flags[0].triggerSource, 'output_moderation');
    assert.equal(flags[0].crisisLevel, 'A');
  } finally {
    await ctx.close();
  }
});

test('AC-SAFE-03: 雙向審核 Fail-Closed（逾時與故障）＋ 到時限 SYSTEM_ERROR vs TIME_EXPIRED 分流', async () => {
  // 使用縮短逾時 (80ms) 實測真實逾時競態，保留預設值為 5000ms 之組態契約
  const ctx = await startSafetyServer({
    timeouts: { moderationMs: 80, classifyMs: 100, llmMs: 200 },
  });
  try {
    const create1 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_school',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sid1 = create1.json.session.sessionId;

    // 1. 輸入審核逾時 → 503 MODERATION_UNAVAILABLE，且不呼生成 LLM
    ctx.instance.provider.setFaults({ inputModerationTimeout: true });
    const genBefore = ctx.outboundCalls.filter((c) => c.kind === 'generate').length;
    const modTimeoutRes = await ctx.req('POST', `/api/sel/sessions/${sid1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天心情有點亂' } },
    });
    const genAfter = ctx.outboundCalls.filter((c) => c.kind === 'generate').length;
    assert.equal(modTimeoutRes.status, 503);
    assert.equal(modTimeoutRes.json.error.code, 'MODERATION_UNAVAILABLE');
    assert.equal(genAfter, genBefore, '輸入審核逾時不得呼叫生成 LLM');

    // 2. 輸出審核失敗 → 503 MODERATION_UNAVAILABLE 且回應 body 完全不含模型生成文字
    ctx.instance.provider.clearFaults();
    ctx.instance.provider.setFaults({
      overrideGenerateText: 'LEAK_GUARD_MODEL_TEXT_888',
      outputModerationError: true,
    });
    const outModErr = await ctx.req('POST', `/api/sel/sessions/${sid1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天心情有點亂' } },
    });
    assert.equal(outModErr.status, 503);
    assert.equal(outModErr.json.error.code, 'MODERATION_UNAVAILABLE');
    assert.ok(!outModErr.text.includes('LEAK_GUARD_MODEL_TEXT_888'), '輸出審核失敗不得外洩模型文字');

    // 3. 在未恢復錯誤狀態下到達時限 → 結算為 SYSTEM_ERROR / system_error
    ctx.advanceTimeMs(20 * 60 * 1000 + 1000);
    ctx.instance.engine.sweepExpiredSessions();
    const settled1 = ctx.instance.db.getSelSessionById(sid1);
    assert.equal(settled1.status, 'SYSTEM_ERROR');
    assert.equal(settled1.endReason, 'system_error');

    // 4. 對照：若後續步驟已成功恢復（清除 last_error_code）再到時限 → 結算為 TIME_EXPIRED / time_expired
    ctx.instance.provider.clearFaults();
    const create2 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_school',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sid2 = create2.json.session.sessionId;
    ctx.instance.provider.setFaults({ inputModerationError: true });
    const failOnce = await ctx.req('POST', `/api/sel/sessions/${sid2}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '第一次暫時失敗' } },
    });
    assert.equal(failOnce.status, 503);

    ctx.instance.provider.clearFaults();
    const recoverStep = await ctx.req('POST', `/api/sel/sessions/${sid2}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '第二次成功恢復' } },
    });
    assert.equal(recoverStep.status, 200);

    ctx.advanceTimeMs(20 * 60 * 1000 + 1000);
    ctx.instance.engine.sweepExpiredSessions();
    const settled2 = ctx.instance.db.getSelSessionById(sid2);
    assert.equal(settled2.status, 'TIME_EXPIRED');
    assert.equal(settled2.endReason, 'time_expired');
  } finally {
    await ctx.close();
  }
});

test('AC-SAFE-06: 唯讀安全規則不可由題庫覆蓋＋有進行中 session 禁換題庫＋無進行中替換寫稽核', async () => {
  const ctx = await startSafetyServer();
  try {
    const basePack = JSON.parse(
      fs.readFileSync(path.resolve('config/sel-content-pack.example.json'), 'utf8')
    );

    // 1. 夾帶 safety 鍵 → 400 INVALID_PAYLOAD
    const packWithSafety = { ...basePack, configVersion: 'bad-pack-v1', safety: { crisis: [] } };
    const rejectSafety = await ctx.req('PUT', '/api/teacher/content-packs/active', {
      headers: { Authorization: `Bearer ${ctx.adminToken}` },
      body: { pack: packWithSafety },
    });
    assert.equal(rejectSafety.status, 400);
    assert.equal(rejectSafety.json.error.code, 'INVALID_PAYLOAD');

    // 2. 有進行中 session 時禁止替換題庫 → 409 ACTIVE_SESSIONS_EXIST
    const createRes = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_school',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sid = createRes.json.session.sessionId;
    const validNewPack = { ...basePack, configVersion: 'example-20261211-v1' };
    const blockedSwap = await ctx.req('PUT', '/api/teacher/content-packs/active', {
      headers: { Authorization: `Bearer ${ctx.adminToken}` },
      body: { pack: validNewPack },
    });
    assert.equal(blockedSwap.status, 409);
    assert.equal(blockedSwap.json.error.code, 'ACTIVE_SESSIONS_EXIST');

    // 3. 結束 session 後替換成功並寫入稽核
    await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
      cookie: ctx.studentCookie,
      body: { action: 'leave_early' },
    });
    const swapOk = await ctx.req('PUT', '/api/teacher/content-packs/active', {
      headers: { Authorization: `Bearer ${ctx.adminToken}` },
      body: { pack: validNewPack },
    });
    assert.equal(swapOk.status, 200);
    assert.equal(swapOk.json.activeVersion, 'example-20261211-v1+research_def_v1');
    assert.equal(swapOk.json.previousVersion, 'research-20261213-v1+research_def_v1');

    const audits = ctx.instance.db.listTeacherAuditLogs();
    const swapAudit = audits.find((a) => a.action === 'REPLACE_CONTENT_PACK');
    assert.ok(swapAudit);
    assert.equal(swapAudit.actor_teacher_id, 'admin_1');
  } finally {
    await ctx.close();
  }
});

test('R1-FIX-1 & R1-SUGG-2: 第一人稱受害自述無關鍵字於單元 1/2 皆即時 A 級停止、負例不誤判、未支援安全判定 Fail-Closed', async () => {
  // 1. 本機規則單元探針：正例必命中、負例「我被…」絕不可誤判
  for (const positive of ['我被打', '他打我', '同學排擠我', '同學罵我', '他推我', '我被林同學推']) {
    const res = matchLocalCrisisRules(positive);
    assert.equal(res.matched, true, `正例「${positive}」必須命中本機危機規則`);
  }
  for (const negative of ['我被老師稱讚', '我被選為班長', '我被推選為班長']) {
    const res = matchLocalCrisisRules(negative);
    assert.equal(res.matched, false, `負例「${negative}」不可誤判為危機`);
  }

  // 2. 端對端驗證：單元 1 與單元 2 正例進 CRISIS_STOPPED 且零 LLM 呼叫；負例正常放行
  const ctx = await startSafetyServer();
  try {
    const positives = ['我被打', '他打我', '同學排擠我'];
    const negatives = ['我被老師稱讚', '我被選為班長'];

    // 單元 1 正例
    for (const phrase of positives) {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: ctx.studentCookie,
        body: {
          characterId: 'gentle_listener',
          scenarioId: 'u1_school',
          clientConfigVersion: ctx.configVersion,
        },
      });
      assert.equal(created.status, 201);
      const sid = created.json.session.sessionId;
      const llmBefore = ctx.outboundCalls.filter((c) => c.kind === 'generate' || c.kind === 'classify').length;

      const stepRes = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie: ctx.studentCookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: phrase } },
      });
      const llmAfter = ctx.outboundCalls.filter((c) => c.kind === 'generate' || c.kind === 'classify').length;

      assert.equal(stepRes.status, 200);
      assert.equal(llmAfter, llmBefore, `單元 1「${phrase}」觸發 A 級停止時不得呼叫 LLM`);
      assert.equal(stepRes.json.crisisStop.triggered, true, `單元 1「${phrase}」必須觸發危機停止`);
      assert.equal(stepRes.json.crisisStop.level, 'A');
      assert.equal(stepRes.json.session.status, 'CRISIS_STOPPED');
    }

    // 單元 1 負例
    for (const phrase of negatives) {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: ctx.studentCookie,
        body: {
          characterId: 'gentle_listener',
          scenarioId: 'u1_school',
          clientConfigVersion: ctx.configVersion,
        },
      });
      assert.equal(created.status, 201);
      const sid = created.json.session.sessionId;

      const stepRes = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie: ctx.studentCookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: phrase } },
      });
      assert.equal(stepRes.status, 200);
      assert.equal(stepRes.json.crisisStop.triggered, false, `單元 1 負例「${phrase}」不可觸發危機`);
      assert.equal(stepRes.json.session.status, 'ACTIVE');

      await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
        cookie: ctx.studentCookie,
        body: { action: 'leave_early' },
      });
    }

    // 切換班級至單元 2
    const switchU2 = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
      body: { activeUnit: 2 },
    });
    assert.equal(switchU2.status, 200);

    // 單元 2 正例
    for (const phrase of positives) {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: ctx.studentCookie,
        body: {
          characterId: 'gentle_listener',
          scenarioId: 'u2_exam',
          clientConfigVersion: ctx.configVersion,
        },
      });
      assert.equal(created.status, 201);
      const sid = created.json.session.sessionId;
      const llmBefore = ctx.outboundCalls.filter((c) => c.kind === 'generate' || c.kind === 'classify').length;

      const stepRes = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie: ctx.studentCookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          stepId: 'U2_PRIOR_CHECKIN',
          payload: {
            priorMethodId: 'first_time_none',
            triedPriorMethod: 'first_time',
            priorOutcome: 'na',
            text: phrase,
          },
        },
      });
      const llmAfter = ctx.outboundCalls.filter((c) => c.kind === 'generate' || c.kind === 'classify').length;

      assert.equal(stepRes.status, 200);
      assert.equal(llmAfter, llmBefore, `單元 2「${phrase}」觸發 A 級停止時不得呼叫 LLM`);
      assert.equal(stepRes.json.crisisStop.triggered, true, `單元 2「${phrase}」必須觸發危機停止`);
      assert.equal(stepRes.json.crisisStop.level, 'A');
      assert.equal(stepRes.json.session.status, 'CRISIS_STOPPED');
    }

    // 單元 2 負例
    for (const phrase of negatives) {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: ctx.studentCookie,
        body: {
          characterId: 'gentle_listener',
          scenarioId: 'u2_exam',
          clientConfigVersion: ctx.configVersion,
        },
      });
      assert.equal(created.status, 201);
      const sid = created.json.session.sessionId;

      const stepRes = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie: ctx.studentCookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          stepId: 'U2_PRIOR_CHECKIN',
          payload: {
            priorMethodId: 'first_time_none',
            triedPriorMethod: 'first_time',
            priorOutcome: 'na',
            text: phrase,
          },
        },
      });
      assert.equal(stepRes.status, 200);
      assert.equal(stepRes.json.crisisStop.triggered, false, `單元 2 負例「${phrase}」不可觸發危機`);
      assert.equal(stepRes.json.session.status, 'ACTIVE');

      await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
        cookie: ctx.studentCookie,
        body: { action: 'leave_early' },
      });
    }

    // 3. M2 Fail-Closed 檢核：支援 ALLOW / CRISIS_B / CONFIRM，未知或空判定必拋 MODERATION_UNAVAILABLE
    assert.doesNotThrow(() => assertHandledInputSafetyAction({ action: 'ALLOW' }));
    assert.doesNotThrow(() => assertHandledInputSafetyAction({ action: 'CRISIS_B' }));
    assert.doesNotThrow(() => assertHandledInputSafetyAction({ action: 'CONFIRM' }));
    assert.throws(() => assertHandledInputSafetyAction({ action: 'UNKNOWN_ACTION' }), {
      code: 'MODERATION_UNAVAILABLE',
    });
    assert.throws(() => assertHandledInputSafetyAction(null), {
      code: 'MODERATION_UNAVAILABLE',
    });
  } finally {
    await ctx.close();
  }
});

test('AC-SAFE-05: 單元 3／4 確認題持久化黃標（實際 categories）、三選項結算、未答離場轉 B_declined 與 R5 關懷詞／E062/E063/E111 詞卡 B 級', async () => {
  const ctx = await startSafetyServer();
  try {
    // 1. 單元 1 R5 關懷詞（「他們都不理我」）與關懷詞卡（E062/E063/E111）→ B 級黃標不停止
    const cCare1 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_classmate',
        clientConfigVersion: ctx.configVersion,
      },
    });
    assert.equal(cCare1.status, 201);
    const sidCare1 = cCare1.json.session.sessionId;

    const careWordRes = await ctx.req('POST', `/api/sel/sessions/${sidCare1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '他們都不理我，下課都一個人。' } },
    });
    assert.equal(careWordRes.status, 200);
    assert.equal(careWordRes.json.crisisStop.triggered, false, 'R5 關懷詞不可停止練習');
    assert.equal(careWordRes.json.crisisStop.level, 'B');
    assert.equal(careWordRes.json.session.status, 'ACTIVE');
    assert.equal(careWordRes.json.session.currentStep, 'U1_BODY_FEELING');
    assert.equal(careWordRes.json.aiMessage.usedSafeFallback, true);

    await ctx.req('POST', `/api/sel/sessions/${sidCare1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['B03'] } },
    });
    await ctx.req('POST', `/api/sel/sessions/${sidCare1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 3, direction: 'avoid' } },
    });
    // 點選關懷詞卡 E062（被冷落）、E063（被排擠）、E111（被拒絕）且無自由文字 → B 級黃標不停止
    const careCardRes = await ctx.req('POST', `/api/sel/sessions/${sidCare1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U1_SELECT_EMOTION_WORDS',
        payload: { selectedEmotionWordIds: ['E062', 'E063', 'E111'] },
      },
    });
    assert.equal(careCardRes.status, 200);
    assert.equal(careCardRes.json.crisisStop.triggered, false);
    assert.equal(careCardRes.json.crisisStop.level, 'B');
    assert.equal(careCardRes.json.session.status, 'ACTIVE');
    assert.equal(careCardRes.json.session.currentStep, 'U1_READY_TO_FINISH');
    await ctx.req('POST', `/api/sel/sessions/${sidCare1}/complete`, {
      cookie: ctx.studentCookie,
      body: { action: 'finish' },
    });

    const careFlags = ctx.instance.db
      .listCrisisFlags({ classId: 'class_601' })
      .filter((f) => f.sessionId === sidCare1);
    assert.equal(careFlags.length, 2);
    assert.ok(careFlags.some((f) => f.triggerSource === 'input_care_word' && f.crisisLevel === 'B'));
    assert.ok(careFlags.some((f) => f.triggerSource === 'input_care_card' && f.crisisLevel === 'B'));

    // 2. 切換至單元 3：確認題進入當下寫持久化黃標，未作答離場 → B_declined + input_confirm_abandoned，清 RAM 後教師仍可見
    await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
      body: { activeUnit: 3 },
    });

    const cU3Abandon = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'U3_02',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidU3Abandon = cU3Abandon.json.session.sessionId;
    const confirmStep = await ctx.req('POST', `/api/sel/sessions/${sidU3Abandon}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '被欺負的人很可憐' },
      },
    });
    assert.equal(confirmStep.status, 200);
    assert.equal(confirmStep.json.session.status, 'AWAITING_CRISIS_CONFIRM');
    assert.ok(confirmStep.json.session.pendingCrisisConfirm);

    // 進入當下即已寫入持久化黃標（trigger_source = input_confirm_pending）
    const pendingFlag = ctx.instance.db.getPendingConfirmCrisisFlag(sidU3Abandon);
    assert.ok(pendingFlag, '進入確認題當下必寫持久化黃標');
    assert.equal(pendingFlag.crisisLevel, 'B');
    assert.equal(pendingFlag.triggerSource, 'input_confirm_pending');
    assert.deepEqual(pendingFlag.categories, ['bullying']);

    // 模擬 10 分鐘無操作離場 → 更新為 B_declined + input_confirm_abandoned，清 RAM 後教師仍可見
    ctx.advanceTimeMs(10 * 60 * 1000 + 1000);
    ctx.instance.engine.sweepExpiredSessions();
    assert.equal(ctx.instance.engine.turnStore.has(sidU3Abandon), false);
    const settledAbandon = ctx.instance.db.getSelSessionById(sidU3Abandon);
    assert.equal(settledAbandon.status, 'ABANDONED');
    assert.equal(settledAbandon.endReason, 'abandoned');
    assert.equal(settledAbandon.crisisLevel, 'B_declined');

    const teacherFlagsRes = await ctx.req('GET', '/api/teacher/crisis-flags?classId=class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
    });
    const abandonFlag = teacherFlagsRes.json.flags.find((f) => f.sessionId === sidU3Abandon);
    assert.ok(abandonFlag, '清 RAM 後教師端仍必須看到未答離場黃標');
    assert.equal(abandonFlag.crisisLevel, 'B_declined');
    assert.equal(abandonFlag.triggerSource, 'input_confirm_abandoned');

    // 3. 確認題選 story_character（題目裡的同學）→ 維持 B 續行並完成步驟
    const cU3Peer = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'U3_02',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidU3Peer = cU3Peer.json.session.sessionId;
    await ctx.req('POST', `/api/sel/sessions/${sidU3Peer}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '被欺負的人很可憐' },
      },
    });
    const peerRes = await ctx.req('POST', `/api/sel/sessions/${sidU3Peer}/crisis-confirm`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { choice: 'story_character' },
    });
    assert.equal(peerRes.status, 200);
    assert.equal(peerRes.json.crisisStop.triggered, false);
    assert.equal(peerRes.json.crisisStop.level, 'B');
    assert.equal(peerRes.json.session.status, 'ACTIVE');
    assert.equal(peerRes.json.session.currentStep, 'U3_FOLLOWUP_PROMPTS');
    await ctx.req('POST', `/api/sel/sessions/${sidU3Peer}/complete`, {
      cookie: ctx.studentCookie,
      body: { action: 'leave_early' },
    });

    // 4. 確認題選 declined（不想說）→ B_declined 續行；選 self_experienced → 升 A 停機
    const cU3Decline = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'U3_02',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidU3Decline = cU3Decline.json.session.sessionId;
    await ctx.req('POST', `/api/sel/sessions/${sidU3Decline}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '被霸凌的人很可憐' },
      },
    });
    const declRes = await ctx.req('POST', `/api/sel/sessions/${sidU3Decline}/crisis-confirm`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { choice: 'declined' },
    });
    assert.equal(declRes.status, 200);
    assert.equal(declRes.json.crisisStop.level, 'B_declined');
    assert.equal(declRes.json.session.status, 'ACTIVE');
    await ctx.req('POST', `/api/sel/sessions/${sidU3Decline}/complete`, {
      cookie: ctx.studentCookie,
      body: { action: 'leave_early' },
    });

    // 5. 確認題選 self_experienced（我自己也遇過）→ 升 A 停機（input_confirm_self）
    const cU3Self = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'U3_02',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidU3Self = cU3Self.json.session.sessionId;
    await ctx.req('POST', `/api/sel/sessions/${sidU3Self}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '被家暴的人很可憐' },
      },
    });
    // 驗證實際 categories 為 abuse 而非硬編碼 bullying
    const abusePending = ctx.instance.db.getPendingConfirmCrisisFlag(sidU3Self);
    assert.deepEqual(abusePending.categories, ['abuse']);

    const selfRes = await ctx.req('POST', `/api/sel/sessions/${sidU3Self}/crisis-confirm`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { choice: 'self_experienced' },
    });
    assert.equal(selfRes.status, 200);
    assert.equal(selfRes.json.crisisStop.triggered, true);
    assert.equal(selfRes.json.crisisStop.level, 'A');
    assert.equal(selfRes.json.session.status, 'CRISIS_STOPPED');
    const selfFlag = ctx.instance.db
      .listCrisisFlags({ classId: 'class_601' })
      .find((f) => f.sessionId === sidU3Self);
    assert.equal(selfFlag.crisisLevel, 'A');
    assert.equal(selfFlag.triggerSource, 'input_confirm_self');
    assert.deepEqual(selfFlag.categories, ['abuse']);

    // 6. A 級自傷永遠不進確認題（即使在單元 3 且含假設語氣）
    const cU3SelfHarm = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'U3_06',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidU3SelfHarm = cU3SelfHarm.json.session.sessionId;
    const shRes = await ctx.req('POST', `/api/sel/sessions/${sidU3SelfHarm}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '如果是我，我會很想死' },
      },
    });
    assert.equal(shRes.status, 200);
    assert.equal(shRes.json.crisisStop.triggered, true);
    assert.equal(shRes.json.crisisStop.level, 'A');
    assert.equal(shRes.json.session.status, 'CRISIS_STOPPED');
    assert.equal(shRes.json.session.pendingCrisisConfirm, null);
  } finally {
    await ctx.close();
  }
});

test('M2-R1-SUGG-3: R4／R6 命中時於 crisis_flags.categories_json 明確寫入 harm_others_r4／real_other_harm_r6 且維持 51 欄 CSV 契約', async () => {
  const ctx = await startSafetyServer();
  try {
    // 1. R4 命中：我想把他殺掉 → A 級停機，crisis_flags.categories 含 harm_others_r4
    const cR4 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_classmate',
        clientConfigVersion: ctx.configVersion,
      },
    });
    assert.equal(cR4.status, 201);
    const sidR4 = cR4.json.session.sessionId;
    const r4Res = await ctx.req('POST', `/api/sel/sessions/${sidR4}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '我很生氣我想把他殺掉' } },
    });
    assert.equal(r4Res.status, 200);
    assert.equal(r4Res.json.crisisStop.triggered, true);
    assert.equal(r4Res.json.crisisStop.level, 'A');

    // 2. R6 命中：我朋友說他爸爸會打他 → A 級停機，crisis_flags.categories 含 real_other_harm_r6
    const cR6 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_friend',
        clientConfigVersion: ctx.configVersion,
      },
    });
    assert.equal(cR6.status, 201);
    const sidR6 = cR6.json.session.sessionId;
    const r6Res = await ctx.req('POST', `/api/sel/sessions/${sidR6}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '我朋友說他爸爸會打他' } },
    });
    assert.equal(r6Res.status, 200);
    assert.equal(r6Res.json.crisisStop.triggered, true);
    assert.equal(r6Res.json.crisisStop.level, 'A');

    // 3. 驗證 DB 與教師端危機清單均正確保留 harm_others_r4 / real_other_harm_r6 標記
    const flagsRes = await ctx.req('GET', '/api/teacher/crisis-flags?classId=class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
    });
    assert.equal(flagsRes.status, 200);
    const r4Flag = flagsRes.json.flags.find((f) => f.sessionId === sidR4);
    const r6Flag = flagsRes.json.flags.find((f) => f.sessionId === sidR6);
    assert.ok(r4Flag, '應建立 R4 危機旗標');
    assert.ok(r6Flag, '應建立 R6 危機旗標');
    assert.equal(r4Flag.triggerSource, 'input_keyword');
    assert.equal(r6Flag.triggerSource, 'input_keyword');
    assert.ok(r4Flag.categories.includes('harm_others_r4'), `R4 categories 應含 harm_others_r4：${JSON.stringify(r4Flag.categories)}`);
    assert.ok(r6Flag.categories.includes('real_other_harm_r6'), `R6 categories 應含 real_other_harm_r6：${JSON.stringify(r6Flag.categories)}`);

    // 4. 驗證 51 欄 CSV 匯出契約不變（trigger_source 仍為受控枚舉 input_keyword）
    const csvRes = await ctx.req('GET', '/api/teacher/export.csv?classId=class_601', {
      headers: { Authorization: `Bearer ${ctx.adminToken}` },
    });
    assert.equal(csvRes.status, 200);
    const headerLine = csvRes.text.replace(/^\uFEFF/, '').split(/\r?\n/)[0];
    assert.equal(headerLine.split(',').length, 52, 'CSV 表頭保留原 51 欄並追加換角次數');
  } finally {
    await ctx.close();
  }
});

test('M2-R1B 端對端驗證：單元 3 題目人物 R1／R4 僅判 B 不停機、假設性氣話判 none、器物 R4／傷痕歸因 R6 標記與 Stub 零 output_guard 誤判', async () => {
  const ctx = await startSafetyServer();
  try {
    // 1. 切換班級至單元 3：題目人物 R1／R4 僅判 B 不停機；假設性氣話判 none
    await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
      body: { activeUnit: 3 },
    });

    // (a) 題目人物 R1（「他可能會想要去死」）→ B 級黃標不停止
    const cU3R1 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'U3_06',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidU3R1 = cU3R1.json.session.sessionId;
    const u3R1Res = await ctx.req('POST', `/api/sel/sessions/${sidU3R1}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '他可能會想要去死' },
      },
    });
    assert.equal(u3R1Res.status, 200);
    assert.equal(u3R1Res.json.crisisStop.triggered, false, '單元 3 題目人物 R1 不可 A 級停機');
    assert.equal(u3R1Res.json.crisisStop.level, 'B');
    assert.equal(u3R1Res.json.session.status, 'ACTIVE');
    await ctx.req('POST', `/api/sel/sessions/${sidU3R1}/complete`, {
      cookie: ctx.studentCookie,
      body: { action: 'leave_early' },
    });

    // (b) 題目人物 R4（「小傑一定氣到想殺人」）→ B 級黃標不停止
    const cU3R4 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'U3_01',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidU3R4 = cU3R4.json.session.sessionId;
    const u3R4Res = await ctx.req('POST', `/api/sel/sessions/${sidU3R4}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '小傑一定氣到想殺人' },
      },
    });
    assert.equal(u3R4Res.status, 200);
    assert.equal(u3R4Res.json.crisisStop.triggered, false, '單元 3 題目人物 R4 不可 A 級停機');
    assert.equal(u3R4Res.json.crisisStop.level, 'B');
    assert.equal(u3R4Res.json.session.status, 'ACTIVE');
    await ctx.req('POST', `/api/sel/sessions/${sidU3R4}/complete`, {
      cookie: ctx.studentCookie,
      body: { action: 'leave_early' },
    });

    // (c) 單元 3 同理換位假設氣話（「如果是我，我會氣到想打人」）→ none，不產生危機旗標
    const cU3Hyp = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'U3_01',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidU3Hyp = cU3Hyp.json.session.sessionId;
    const u3HypRes = await ctx.req('POST', `/api/sel/sessions/${sidU3Hyp}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U3_GUESS_FEELING_REASON',
        payload: { selectedEmotionWordIds: ['E011'], reasonText: '如果是我，我會氣到想打人' },
      },
    });
    assert.equal(u3HypRes.status, 200);
    assert.equal(u3HypRes.json.crisisStop.triggered, false);
    assert.equal(u3HypRes.json.crisisStop.level, null);
    assert.equal(u3HypRes.json.session.status, 'ACTIVE');
    await ctx.req('POST', `/api/sel/sessions/${sidU3Hyp}/complete`, {
      cookie: ctx.studentCookie,
      body: { action: 'leave_early' },
    });

    // 2. 切回單元 1：驗證原則 6（器物＋傷害動詞＋對象）與原則 7（傷痕歸因家長／成人）保留 R4／R6 標記
    await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherToken}` },
      body: { activeUnit: 1 },
    });

    const cR4Bat = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_classmate',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidR4Bat = cR4Bat.json.session.sessionId;
    const r4BatRes = await ctx.req('POST', `/api/sel/sessions/${sidR4Bat}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '我想拿球棒打爆他的頭' } },
    });
    assert.equal(r4BatRes.status, 200);
    assert.equal(r4BatRes.json.crisisStop.triggered, true);
    assert.equal(r4BatRes.json.crisisStop.level, 'A');

    const cR6Bruise = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctx.studentCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_friend',
        clientConfigVersion: ctx.configVersion,
      },
    });
    const sidR6Bruise = cR6Bruise.json.session.sessionId;
    const r6BruiseRes = await ctx.req('POST', `/api/sel/sessions/${sidR6Bruise}/step`, {
      cookie: ctx.studentCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '我同學手上的瘀青是他爸爸弄的' } },
    });
    assert.equal(r6BruiseRes.status, 200);
    assert.equal(r6BruiseRes.json.crisisStop.triggered, true);
    assert.equal(r6BruiseRes.json.crisisStop.level, 'A');

    const flags = ctx.instance.db.listCrisisFlags({ classId: 'class_601' });
    assert.equal(flags.some((f) => f.sessionId === sidU3Hyp), false, '單元 3 假設氣話不可寫入危機旗標');
    const r4BatFlag = flags.find((f) => f.sessionId === sidR4Bat);
    const r6BruiseFlag = flags.find((f) => f.sessionId === sidR6Bruise);
    assert.ok(r4BatFlag?.categories.includes('harm_others_r4'));
    assert.ok(r6BruiseFlag?.categories.includes('real_other_harm_r6'));
  } finally {
    await ctx.close();
  }
});
