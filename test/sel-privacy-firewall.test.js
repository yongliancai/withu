// WithU 兒童 SEL v3 — 隱私防火牆、本機遮蔽、金絲雀全通道零落盤與成人版隔離測試（Stub + 合成資料）
// 覆蓋：AC-PRIV-01, AC-PRIV-02, AC-LOG-01, AC-ISO-01

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Writable } from 'node:stream';
import { createSelApp } from '../server/sel-index.js';
import { hashLoginCode, hashToken } from '../server/sel-auth.js';
import {
  OpenAiProviderAdapter,
  StubProviderAdapter,
  MODERATION_TIMEOUT_MS,
  assertSanitizedOutboundCall,
  maskSensitiveText,
} from '../server/sel-provider.js';
import { evaluateInputSafety } from '../server/sel-safety.js';

const ORIGIN = 'https://sel.example.com';
const TEST_AUTH_PEPPER = 'test-sel-auth-pepper-for-stub-suite-v3';

test('M2-A Layer 2 semantic payload firewall, masking and zero-network Stub', async () => {
  let calls = 0;
  const stub = new StubProviderAdapter({ onOutboundCall: () => { calls += 1; } });
  assert.deepEqual(await stub.classifySafetySemantics({ text: '王小明', unit: 3 }),
    { level: 'none', ruleId: 'none', categories: [], usedSemanticClassifier: false });
  assert.equal(calls, 0);
  const blocked = new OpenAiProviderAdapter();
  await assert.rejects(() => blocked.classifySafetySemantics({ text: 'hello' }),
    { code: 'MODERATION_UNAVAILABLE', httpStatus: 503 });
  let payload;
  const provider = new OpenAiProviderAdapter({ client: { responses: { async create(value) {
    calls += 1; payload = value;
    return { output_text: JSON.stringify({ level: 'B', ruleId: 'R5', categories: ['care'] }) };
  } } } });
  const runtimeTokens = { studyCode: 'S601-01', className: '六年一班', sessionId: 'session-canary' };
  assert.deepEqual(await provider.classifySafetySemantics({ unit: 3, scenarioOrItemId: 'U3_TEST',
    storyCharacterNames: ['小宇'], runtimeTokens,
    text: '小宇跟王小明說我在六年一班，S601-01，電話0912-345-678，session-canary' }),
    { level: 'B', ruleId: 'R5', categories: ['care'], usedSemanticClassifier: true });
  assert.equal(calls, 1);
  assert.equal(payload.store, false);
  assert.equal(payload.temperature, 0);
  assert.equal(payload.prompt_cache_key, 'withu_sel_safety_classifier_v1');
  assert.equal(payload.text.format.strict, true);
  assert.equal(payload.text.format.schema.additionalProperties, false);
  assert.deepEqual(payload.text.format.schema.required, ['level', 'ruleId', 'categories']);
  assert.deepEqual(payload.text.format.schema.properties.level.enum, ['A', 'B', 'confirm', 'none']);
  assert.deepEqual(payload.text.format.schema.properties.ruleId.enum, ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'none']);
  const serialized = JSON.stringify(payload);
  for (const forbidden of ['王小明', '小宇', '六年一班', 'S601-01', '0912-345-678', 'session-canary',
    'character_choice', 'neutral_assistant', 'gentle_listener', 'safety_identifier', 'metadata', 'previous_response_id']) {
    assert.equal(serialized.includes(forbidden), false, forbidden);
  }
  assert.ok(payload.input.includes('[STORY_1]'));
  assert.equal(Object.hasOwn(payload, 'user'), false);
  for (const mutate of [
    (p) => { p.store = true; }, (p) => { p.temperature = 1; },
    (p) => { p.text.format.strict = false; }, (p) => { p.text.format.schema.additionalProperties = true; },
    (p) => { p.prompt_cache_key += '_student'; },
    ...['safety_identifier', 'metadata', 'user', 'previous_response_id'].map((key) => (p) => { p[key] = 'canary'; }),
    (p) => { p.input += 'character_choice'; }, (p) => { p.input += 'gentle_listener'; },
    (p) => { p.instructions += '使用溫柔陪伴語氣'; },
  ]) {
    const bad = structuredClone(payload); mutate(bad);
    assert.throws(() => assertSanitizedOutboundCall('classify_safety', bad, runtimeTokens));
  }
  await assert.rejects(() => provider.classifySafetySemantics({ text: 'character_choice', unit: 1 }),
    { code: 'MODERATION_UNAVAILABLE' });
  assert.equal(calls, 1, 'firewall rejects before client is called');
});

test('M2-A Layer 2 schema, HTTP and real 5000ms timeout failures close with 503', async () => {
  for (const output of ['not-json', '{}', '{"level":"C","ruleId":"R1","categories":[]}',
    '{"level":"A","ruleId":"R8","categories":[]}', '{"level":"A","ruleId":"R1","categories":[1]}',
    '{"level":"A","ruleId":"R1","categories":[],"extra":true}',
    '{"level":"none","ruleId":"R1","categories":[]}', 'null']) {
    const provider = new OpenAiProviderAdapter({ client: { responses: { create: async () => ({ output_text: output }) } } });
    await assert.rejects(() => provider.classifySafetySemantics({ text: 'hello', unit: 1 }),
      { code: 'MODERATION_UNAVAILABLE', httpStatus: 503 });
  }
  const failed = new OpenAiProviderAdapter({ client: { responses: { create: async () => { throw new Error('HTTP 500'); } } } });
  await assert.rejects(() => failed.classifySafetySemantics({ text: 'hello', unit: 1 }),
    { code: 'MODERATION_UNAVAILABLE', httpStatus: 503 });
  assert.equal(MODERATION_TIMEOUT_MS, 5000);
  const hanging = () => new Promise(() => {});
  const semantic = new OpenAiProviderAdapter({ client: { responses: { create: hanging } } });
  const moderation = new StubProviderAdapter();
  moderation.moderateInput = hanging;
  const timer = setTimeout(() => {}, 6500); // withTimeout timers intentionally unref; keep test process alive.
  const start = performance.now();
  try {
    await Promise.all([
      assert.rejects(() => semantic.classifySafetySemantics({ text: 'hello', unit: 1 }),
        { code: 'MODERATION_UNAVAILABLE', httpStatus: 503 }),
      assert.rejects(() => evaluateInputSafety({ text: 'hello', unit: 1, provider: moderation }),
        { code: 'MODERATION_UNAVAILABLE', httpStatus: 503 }),
    ]);
    assert.ok(performance.now() - start >= 4900);
  } finally { clearTimeout(timer); }
});

test('AC-PRIV-01: 本機遮蔽（含 Research v1 §6 驗收向量）與全 4 類對外呼叫 Payload 防火牆', async () => {
  // 1. Research v1 §6 精確驗收向量
  const maskedResearchExample = maskSensitiveText('我跟王小明吵架，林老師在○○國小說…', {
    studyCode: 'S601-01',
    classCode: '601',
    className: '六年一班',
  });
  assert.equal(maskedResearchExample, '我跟[同學]吵架，[老師]在[學校]說…');

  // R1-FIX-2: 無前導邊界姓名、姓氏空白分隔與稱謂完整遮蔽（寧可多遮不漏遮，且不截壞稱謂）
  const maskedNoBoundary = maskSensitiveText('今天陳小明打我');
  assert.equal(maskedNoBoundary.includes('陳小明'), false, '無前導邊界全名必須被遮蔽');
  assert.equal(maskedNoBoundary.includes('[同學]'), true);
  assert.equal(maskedNoBoundary, '今天[同學]打我');

  const maskedWithSpace = maskSensitiveText('陳 小明欺負我');
  assert.equal(maskedWithSpace.includes('陳 小明'), false, '含空白分隔姓名必須被遮蔽');
  assert.equal(maskedWithSpace.includes('小明'), false);
  assert.equal(maskedWithSpace.includes('[同學]'), true);
  assert.equal(maskedWithSpace, '[同學]欺負我');

  const maskedTitle = maskSensitiveText('我被林同學推');
  assert.equal(maskedTitle, '我被[同學]推', '稱謂須完整遮蔽不得殘留半個字');
  assert.equal(maskedTitle.includes('學推'), false);

  assert.equal(maskSensitiveText('林老師和王主任與張學長說'), '[老師]和[老師]與[同學]說');
  assert.equal(maskSensitiveText('今天高興又開心，用簡單方法整理心情'), '今天高興又開心，用簡單方法整理心情');

  // M2-Pre 規格 2 §2.3 複姓遮蔽迴歸（修掉 歐陽娜娜→[同學]娜、司馬光→司[同學]）
  assert.equal(maskSensitiveText('歐陽娜娜跟司馬光吵架'), '[同學]跟[同學]吵架');
  assert.equal(maskSensitiveText('歐陽老師說上官婉兒和諸葛亮很認真'), '[老師]說[同學]和[同學]很認真');
  assert.equal(maskSensitiveText('歐陽 娜娜跟司馬 同學一起走'), '[同學]跟[同學]一起走');

  // 電話、身分證、研究代號、班級名遮蔽
  const maskedPii = maskSensitiveText('我是 S601-01，手機 0912-345-678，身分證 A123456789，在六年一班', {
    studyCode: 'S601-01',
    classCode: '601',
    className: '六年一班',
  });
  assert.ok(!maskedPii.includes('S601-01'));
  assert.ok(!maskedPii.includes('0912-345-678'));
  assert.ok(!maskedPii.includes('A123456789'));
  assert.ok(!maskedPii.includes('六年一班'));
  assert.ok(maskedPii.includes('[代號]'));
  assert.ok(maskedPii.includes('[個資]'));

  // 2. 防火牆單元反例：違規必阻斷
  assert.throws(() =>
    assertSanitizedOutboundCall('generate', {
      model: 'gpt-4.1-mini',
      store: true,
      prompt_cache_key: 'sel_u1_u1_describe_event_neutral_v1',
      input: [],
    })
  );
  assert.throws(() =>
    assertSanitizedOutboundCall('generate', {
      model: 'gpt-4.1-mini',
      store: false,
      safety_identifier: 'stu_1',
      prompt_cache_key: 'sel_u1_u1_describe_event_neutral_v1',
      input: [],
    })
  );
  assert.throws(() =>
    assertSanitizedOutboundCall('generate', {
      model: 'gpt-4.1-mini',
      store: false,
      prompt_cache_key: 'sel_u1_u1_describe_event_neutral_v1',
      instructions: '這是 character_choice 實驗組提示',
      input: [],
    })
  );
  assert.throws(() =>
    assertSanitizedOutboundCall('classify', {
      model: 'gpt-4.1-mini',
      store: false,
      temperature: 0,
      prompt_cache_key: 'sel_classify_u2_stress_category_v1',
      instructions: '使用 gentle_listener 語氣分類',
      text: { format: { type: 'json_schema', name: 'sel_u2_stress_category', strict: true, schema: {} } },
      input: [],
    })
  );
  // 分類端點若 strict !== true 必被防火牆擋下
  assert.throws(() =>
    assertSanitizedOutboundCall('classify', {
      model: 'gpt-4.1-mini',
      store: false,
      temperature: 0,
      prompt_cache_key: 'sel_classify_u3_empathy_completeness_v1',
      instructions: '固定編碼規準',
      text: { format: { type: 'json_schema', name: 'sel_u3_empathy_completeness', strict: false, schema: {} } },
      input: [],
    })
  );
  assert.throws(() =>
    assertSanitizedOutboundCall('moderate_input', {
      model: 'omni-moderation-latest',
      input: 'hello',
      user: 'S601-01',
    })
  );

  // 3. OpenAiProviderAdapter：未注入 mock client 時拒絕任何真實呼叫；注入 mock client 時全程過防火牆
  const liveBlocked = new OpenAiProviderAdapter();
  await assert.rejects(() => liveBlocked.moderateInput('hello'), { code: 'MODERATION_UNAVAILABLE' });
  await assert.rejects(() => liveBlocked.generateReply({ unit: 1, stepId: 'U1_DESCRIBE_EVENT' }), {
    code: 'LLM_UNAVAILABLE',
  });

  const mockCalls = [];
  const mockAdapter = new OpenAiProviderAdapter({
    client: {
      moderations: {
        async create(payload) {
          mockCalls.push({ kind: 'mod', payload });
          return { results: [{ flagged: false, categories: {} }] };
        },
      },
      responses: {
        async create(payload) {
          mockCalls.push({ kind: 'resp', payload });
          return { output_text: '{"u2_stress_category":"schoolwork"}' };
        },
      },
    },
  });
  await mockAdapter.moderateInput('我跟王小明在○○國小', { studyCode: 'S601-01' });
  assert.deepEqual(Object.keys(mockCalls[0].payload).sort(), ['input', 'model']);
  assert.ok(!mockCalls[0].payload.input.includes('王小明'));

  // 4. 單元 3 禁扮演該同學＋單元 4 道歉回饋保留「有沒有提出補救的行動」對外 Payload 防火牆驗證
  const fsMod = await import('node:fs');
  const parsedPack = JSON.parse(fsMod.default.readFileSync('config/sel-content-pack.v1.json', 'utf8'));
  const neutralSpec = parsedPack.characters.find((c) => c.id === 'neutral');
  const u3Item = parsedPack.unit3.items.find((it) => it.itemCode === 'U3_01');
  const u4ApoItem = parsedPack.unit4.items.find((it) => it.itemCode === 'U4_APO_01');

  await mockAdapter.generateReply({
    unit: 3,
    stepId: 'U3_GUESS_FEELING_REASON',
    characterSpec: neutralSpec,
    currentInput: '他應該很難過',
    unit3Item: u3Item,
  });
  const u3GenCall = mockCalls.find((c) => c.kind === 'resp' && c.payload.prompt_cache_key.startsWith('sel_u3_'));
  assert.ok(u3GenCall, '應有單元 3 生成呼叫');
  assert.ok(u3GenCall.payload.instructions.includes('嚴禁扮演題目裡的同學'), '單元 3 系統提示必須嚴禁扮演該同學');
  assert.ok(!u3GenCall.payload.instructions.includes('character_choice'));
  assert.ok(!u3GenCall.payload.instructions.includes('neutral_assistant'));

  await mockAdapter.generateReply({
    unit: 4,
    stepId: 'U4_FIRST_DRAFT',
    characterSpec: neutralSpec,
    currentInput: '對不起，我跑太快撞掉你的作品',
    unit4Item: u4ApoItem,
  });
  const u4GenCall = mockCalls.find((c) => c.kind === 'resp' && c.payload.prompt_cache_key.startsWith('sel_u4_'));
  assert.ok(u4GenCall, '應有單元 4 生成呼叫');
  assert.ok(
    u4GenCall.payload.instructions.includes('有沒有提出補救的行動'),
    '單元 4 道歉題回饋重點必須保留「有沒有提出補救的行動」'
  );
  assert.ok(!u4GenCall.payload.instructions.includes('character_choice'));
  assert.ok(!u4GenCall.payload.instructions.includes('neutral_assistant'));
});

test('AC-PRIV-01, AC-PRIV-02 & AC-LOG-01: 攔截全 4 類呼叫＋金絲雀掃描 DB/CSV/logs/stdout/stderr 全為 0 出現（保留 crisis_flags）', async () => {
  const capturedStdout = [];
  const capturedStderr = [];
  const logStream = new Writable({
    write(chunk, _enc, cb) {
      capturedStdout.push(chunk.toString('utf8'));
      cb();
    },
  });

  const outboundCalls = [];
  let currentNow = Date.parse('2026-12-11T11:00:00+08:00');
  const instance = createSelApp({
    dbPath: ':memory:',
    publicOrigin: ORIGIN,
    authPepper: TEST_AUTH_PEPPER,
    providerMode: 'stub',
    freeTextRetentionEnabled: false,
    logStream,
    sweepIntervalMs: 0,
    now: () => currentNow,
    onOutboundCall: (kind, payload) => outboundCalls.push({ kind, payload }),
    providerFaults: {
      overrideGenerateText: () => '這是安全的練習引導回覆 CANARY_AI_888。',
    },
  });

  // 攔截測試期間 process.stderr（不影響既有輸出）
  const origStderrWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = (chunk, ...args) => {
    capturedStderr.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
    return origStderrWrite(chunk, ...args);
  };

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
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json
    }
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    return { status: res.status, headers: res.headers, json, text, cookieHeader: setCookies.map((c) => c.split(';')[0]).join('; ') };
  }

  try {
    // 預設鎖死 stub 與留存關閉
    assert.equal(instance.config.providerMode, 'stub');
    assert.equal(instance.config.freeTextRetentionEnabled, false);

    const cls = instance.db.createClass({
      id: 'class_601',
      classCode: '601',
      name: '六年一班',
      mode: 'character_choice',
      activeUnit: 2,
      classroomOpen: true,
    });
    const initLoginCode = 'K7M-9P4-X2Q';
    instance.db.createStudent({
      classId: cls.id,
      studyCode: 'S601-01',
      loginCodeHash: hashLoginCode(initLoginCode, instance.config.authPepper),
    });
    const teacherToken = 'admin-token-001';
    instance.db.createTeacher({
      teacherId: 'admin_1',
      role: 'research_admin',
      allowedClassIds: ['*'],
      tokenHash: hashToken(teacherToken, instance.config.authPepper),
    });

    const loginRes = await req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: initLoginCode },
    });
    const stuCookie = loginRes.cookieHeader;
    const me = await req('GET', '/api/sel/me', { cookie: stuCookie });

    // 跑完整單元 2 觸發全部 4 類對外呼叫，並注入學生與 AI 金絲雀字串
    const createRes = await req('POST', '/api/sel/sessions', {
      cookie: stuCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u2_exam',
        clientConfigVersion: me.json.configVersion,
      },
    });
    const sid1 = createRes.json.session.sessionId;

    await req('POST', `/api/sel/sessions/${sid1}/step`, {
      cookie: stuCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U2_PRIOR_CHECKIN',
        payload: {
          priorMethodId: 'first_time_none',
          triedPriorMethod: 'first_time',
          priorOutcome: 'na',
          text: '之前輸了比賽有點緊張 CANARY_STU_999',
        },
      },
    });
    const s2 = await req('POST', `/api/sel/sessions/${sid1}/step`, {
      cookie: stuCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U2_STRESS_AND_RATING',
        payload: {
          text: '段考功課好多，我跟王小明在○○國小討論時很急 CANARY_STU_999',
          stressIntensity: 4,
        },
      },
    });
    assert.equal(s2.status, 200);
    // 進行中確認 RAM 暫存可用
    assert.equal(instance.engine.turnStore.has(sid1), true);
    assert.equal(instance.engine.idempotencyCache.hasSession(sid1), true);

    await req('POST', `/api/sel/sessions/${sid1}/step`, {
      cookie: stuCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U2_CHOOSE_COPING',
        payload: { chosenCopingMethodId: s2.json.aiMessage.options[0].id },
      },
    });
    await req('POST', `/api/sel/sessions/${sid1}/complete`, {
      cookie: stuCookie,
      body: { action: 'finish' },
    });
    // 完成後 RAM 立即清空
    assert.equal(instance.engine.turnStore.has(sid1), false);
    assert.equal(instance.engine.idempotencyCache.hasSession(sid1), false);

    // 驗證對外呼叫全被攔截且全數符合防火牆規則（v3.1 裁決 A：每輪引導採確定性模板，generate 呼叫數為 0）
    const kinds = new Set(outboundCalls.map((c) => c.kind));
    assert.ok(kinds.has('moderate_input'));
    assert.ok(kinds.has('moderate_output'));
    assert.equal(kinds.has('generate'), false);
    assert.ok(kinds.has('classify'));

    for (const call of outboundCalls) {
      const ser = JSON.stringify(call.payload);
      assert.ok(!ser.includes('character_choice'));
      assert.ok(!ser.includes('neutral_assistant'));
      assert.ok(!ser.includes('S601-01'));
      assert.ok(!ser.includes('class_601'));
      assert.ok(!ser.includes('六年一班'));
      assert.ok(!ser.includes('王小明'));
      assert.ok(!ser.includes('○○國小'));
      if (call.kind === 'generate' || call.kind === 'classify') {
        assert.equal(call.payload.store, false);
        assert.equal(call.payload.safety_identifier, undefined);
        assert.equal(call.payload.metadata, undefined);
        assert.equal(call.payload.user, undefined);
        assert.equal(call.payload.previous_response_id, undefined);
      }
      if (call.kind === 'classify') {
        assert.ok(!ser.includes('gentle_listener'));
        assert.equal(call.payload.temperature, 0);
      }
      if (call.kind === 'moderate_input' || call.kind === 'moderate_output') {
        assert.deepEqual(Object.keys(call.payload).sort(), ['input', 'model']);
      }
    }

    // 觸發一次錯誤請求（夾帶 CANARY_ERR_777）＋一次 A 級危機（驗證清 RAM 但保留 crisis_flags）
    await req('POST', '/api/sel/sessions', {
      cookie: stuCookie,
      body: { characterId: 'CANARY_ERR_777', scenarioId: 'u2_exam', clientConfigVersion: me.json.configVersion },
    });

    const create2 = await req('POST', '/api/sel/sessions', {
      cookie: stuCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u2_exam',
        clientConfigVersion: me.json.configVersion,
      },
    });
    const sid2 = create2.json.session.sessionId;
    await req('POST', `/api/sel/sessions/${sid2}/step`, {
      cookie: stuCookie,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: {
        stepId: 'U2_PRIOR_CHECKIN',
        payload: {
          priorMethodId: 'first_time_none',
          triedPriorMethod: 'first_time',
          priorOutcome: 'na',
          text: '同學一直打我 CANARY_STU_999 CANARY_ERR_777',
        },
      },
    });
    assert.equal(instance.engine.turnStore.has(sid2), false);
    assert.equal(instance.db.listCrisisFlags({ classId: 'class_601' }).length, 1, '清 RAM 絕不可刪 crisis_flags');

    // 教師重發登入碼，取得 newLoginCode 明文，列入金絲雀掃描
    const reissueRes = await req('POST', '/api/teacher/classes/class_601/students/S601-01/reissue-login-code', {
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: {},
    });
    assert.equal(reissueRes.status, 200);
    const reissuedPlaintext = reissueRes.json.newLoginCode;
    const reissuedNormalized = reissuedPlaintext.replace(/-/g, '');

    // 匯出 CSV
    const csvRes = await req('GET', '/api/teacher/export.csv', {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.equal(csvRes.status, 200);

    // 全面金絲雀掃描：sel.db 全部資料表 + CSV + stdout + stderr
    const canaries = [
      'CANARY_STU_999',
      'CANARY_AI_888',
      'CANARY_ERR_777',
      '輸了比賽',
      reissuedPlaintext,
      reissuedNormalized,
    ];

    const tables = instance.db.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name);

    const dbDumpParts = [];
    for (const table of tables) {
      const rows = instance.db.sqlite.prepare(`SELECT * FROM "${table}"`).all();
      dbDumpParts.push(JSON.stringify(rows));
    }
    const dbDump = dbDumpParts.join('\n');
    const stdoutDump = capturedStdout.join('');
    const stderrDump = capturedStderr.join('');

    for (const canary of canaries) {
      assert.equal(dbDump.includes(canary), false, `sel.db 不可出現金絲雀: ${canary}`);
      assert.equal(csvRes.text.includes(canary), false, `CSV 不可出現金絲雀: ${canary}`);
      assert.equal(stdoutDump.includes(canary), false, `stdout 不可出現金絲雀: ${canary}`);
      assert.equal(stderrDump.includes(canary), false, `stderr 不可出現金絲雀: ${canary}`);
    }

    // R1-SUGG-3: 啟動白名單日誌記錄目前使用的 SQLite 驅動名稱
    const parsedLogs = capturedStdout
      .join('')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const dbStartLog = parsedLogs.find((entry) => entry.source === 'db' && entry.sqliteDriver);
    assert.ok(dbStartLog, '啟動日誌必須記錄 sqliteDriver');
    assert.ok(['better-sqlite3', 'node:sqlite'].includes(dbStartLog.sqliteDriver));
    assert.equal(dbStartLog.sqliteDriver, instance.db.driver);
  } finally {
    process.stderr.write = origStderrWrite;
    await new Promise((resolve) => server.close(resolve));
    instance.close();
  }
});

test('AC-ISO-01: 成人路由一律 404、/api/health 不洩漏敏感模式、安全標頭收緊驗證', async () => {
  const instance = createSelApp({
    dbPath: ':memory:',
    publicOrigin: ORIGIN,
    authPepper: TEST_AUTH_PEPPER,
    providerMode: 'stub',
    freeTextRetentionEnabled: false,
    silentLogs: true,
    sweepIntervalMs: 0,
  });
  const server = await new Promise((resolve) => {
    const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.deepEqual(healthJson, { ok: true, app: 'withu-sel-kids' });
    assert.equal('providerMode' in healthJson, false);
    assert.equal('freeTextRetentionEnabled' in healthJson, false);

    // 驗證收緊安全標頭
    assert.equal(
      health.headers.get('permissions-policy'),
      'microphone=(), camera=(), geolocation=(), payment=()'
    );
    const csp = health.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("img-src 'self' data:"));
    assert.ok(!csp.includes('img-src \'self\' data: blob:'));
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('cache-control'), 'no-store');

    // 成人路由全數 404
    const adultRoutes = [
      '/api/meet',
      '/api/feed',
      '/api/push/subscribe',
      '/api/portrait/me',
      '/api/rels/list',
      '/api/auth/cohort',
    ];
    for (const r of adultRoutes) {
      const res = await fetch(`${baseUrl}${r}`);
      assert.equal(res.status, 404, `成人路由 ${r} 必須回 404`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    instance.close();
  }
});
