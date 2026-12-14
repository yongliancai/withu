// WithU 兒童 SEL v3 — 登入碼分離、單一登入、分層限流、教師分班權限、CSRF 與 50 欄 CSV 測試（Stub + 合成資料）
// 覆蓋：AC-AUTH-01..07, AC-SEC-01, AC-CSV-01..03

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createSelApp } from '../server/sel-index.js';
import { loadSelConfig } from '../server/sel-config.js';
import { hashLoginCode, hashToken } from '../server/sel-auth.js';
import { buildExportCsv, escapeCsvCell } from '../server/sel-teacher-routes.js';
import {
  CSV_HEADERS,
  countResearchChars,
  isValidLoginCode,
  normalizeLoginCode,
} from '../shared/sel-contract.js';

const ORIGIN = 'https://sel.example.com';
const TEST_AUTH_PEPPER = 'test-sel-auth-pepper-for-stub-suite-v3';

async function startAuthServer(extraOptions = {}) {
  const instance = createSelApp({
    dbPath: ':memory:',
    publicOrigin: ORIGIN,
    authPepper: TEST_AUTH_PEPPER,
    providerMode: 'stub',
    freeTextRetentionEnabled: false,
    silentLogs: true,
    sweepIntervalMs: 0,
    trustProxy: true,
    ...extraOptions,
  });

  const server = await new Promise((resolve) => {
    const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function req(method, urlPath, { body, cookie, headers = {}, rawBody = false, omitOrigin = false } = {}) {
    const reqHeaders = omitOrigin ? { ...headers } : { Origin: ORIGIN, ...headers };
    if (body !== undefined && !('Content-Type' in reqHeaders) && !('content-type' in reqHeaders)) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (cookie) reqHeaders.Cookie = cookie;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? (rawBody ? body : JSON.stringify(body)) : undefined,
    });
    const rawBuf = Buffer.from(await res.arrayBuffer());
    const text = rawBuf.toString('utf8');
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
      rawBuf,
      cookieHeader: setCookies.map((c) => c.split(';')[0]).join('; '),
    };
  }

  instance.db.createClass({
    id: 'class_601',
    classCode: '601',
    name: '六年一班',
    mode: 'character_choice',
    activeUnit: 1,
    classroomOpen: true,
  });
  instance.db.createClass({
    id: 'class_602',
    classCode: '602',
    name: '六年二班',
    mode: 'neutral_assistant',
    activeUnit: 1,
    classroomOpen: true,
  });

  const s1Code = 'K7M-9P4-X2Q';
  const s2Code = 'N4P-8Q2-W5R';
  instance.db.createStudent({
    classId: 'class_601',
    studyCode: 'S601-01',
    loginCodeHash: hashLoginCode(s1Code, instance.config.authPepper),
  });
  instance.db.createStudent({
    classId: 'class_602',
    studyCode: 'S602-01',
    loginCodeHash: hashLoginCode(s2Code, instance.config.authPepper),
  });

  const teacherA = { teacherId: 't_601', token: 'teacher-token-601' };
  const teacherB = { teacherId: 't_602', token: 'teacher-token-602' };
  const admin = { teacherId: 'admin_1', token: 'admin-token-root' };

  instance.db.createTeacher({
    teacherId: teacherA.teacherId,
    role: 'class_teacher',
    allowedClassIds: ['class_601'],
    tokenHash: hashToken(teacherA.token, instance.config.authPepper),
  });
  instance.db.createTeacher({
    teacherId: teacherB.teacherId,
    role: 'class_teacher',
    allowedClassIds: ['class_602'],
    tokenHash: hashToken(teacherB.token, instance.config.authPepper),
  });
  instance.db.createTeacher({
    teacherId: admin.teacherId,
    role: 'research_admin',
    allowedClassIds: ['*'],
    tokenHash: hashToken(admin.token, instance.config.authPepper),
  });

  return {
    instance,
    req,
    s1Code,
    s2Code,
    teacherA,
    teacherB,
    admin,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      instance.close();
    },
  };
}

test('AC-AUTH-01, AC-AUTH-02, AC-AUTH-03: 9 碼正規化、study_code 拒登、學生禁改模式與禁入教師端點', async () => {
  const ctx = await startAuthServer();
  try {
    // 驗證 students 表無敏感個資欄位
    const cols = ctx.instance.db.sqlite.prepare('PRAGMA table_info(students)').all().map((c) => c.name);
    assert.equal(cols.includes('name'), false);
    assert.equal(cols.includes('phone'), false);
    assert.equal(cols.includes('avatar'), false);
    assert.equal(cols.includes('crisis_locked'), false);
    assert.equal(cols.includes('login_code_hash'), true);

    // 驗證 9 碼 31 字元正規化（大小寫不敏感、連字號不計長度）
    assert.equal(normalizeLoginCode(' k7m-9p4-x2q '), 'K7M9P4X2Q');
    assert.equal(isValidLoginCode('k7m-9p4-x2q'), true);
    assert.equal(isValidLoginCode('S601-01'), false);

    // 以 study_code 嘗試登入必回 401 INVALID_CREDENTIALS
    const badStudyLogin = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: 'S601-01' },
    });
    assert.equal(badStudyLogin.status, 401);
    assert.equal(badStudyLogin.json.error.code, 'INVALID_CREDENTIALS');

    // 小寫與連字號形式登入成功
    const okLogin = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '602', loginCode: 'n4p-8q2-w5r' },
    });
    assert.equal(okLogin.status, 200);
    const ctrlCookie = okLogin.cookieHeader;
    const meCtrl = await ctx.req('GET', '/api/sel/me', { cookie: ctrlCookie });

    // AC-AUTH-02: 對照組學生傳實驗組角色 → 422；企圖傳 mode → 403 CLASS_MODE_LOCKED
    const badChar = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctrlCookie,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_school',
        clientConfigVersion: meCtrl.json.configVersion,
      },
    });
    assert.equal(badChar.status, 422);
    assert.equal(badChar.json.error.code, 'INVALID_CHARACTER_FOR_MODE');

    const badMode = await ctx.req('POST', '/api/sel/sessions', {
      cookie: ctrlCookie,
      body: {
        mode: 'character_choice',
        characterId: 'neutral',
        scenarioId: 'u1_school',
        clientConfigVersion: meCtrl.json.configVersion,
      },
    });
    assert.equal(badMode.status, 403);
    assert.equal(badMode.json.error.code, 'CLASS_MODE_LOCKED');

    // AC-AUTH-03: 合法學生 cookie 呼叫全部教師端點 → 403 FORBIDDEN_ROLE
    for (const [m, p] of [
      ['GET', '/api/teacher/classes'],
      ['GET', '/api/teacher/crisis-flags'],
      ['GET', '/api/teacher/export.csv'],
      ['GET', '/api/teacher/system-status'],
    ]) {
      const r = await ctx.req(m, p, { cookie: ctrlCookie });
      assert.equal(r.status, 403, `${m} ${p} 應拒學生存取`);
      assert.equal(r.json.error.code, 'FORBIDDEN_ROLE');
    }

    // 教師重發登入碼：舊碼失效、新碼可用、稽核無明文
    const reissue = await ctx.req('POST', '/api/teacher/classes/class_601/students/S601-01/reissue-login-code', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
      body: {},
    });
    assert.equal(reissue.status, 200);
    const newCode = reissue.json.newLoginCode;
    assert.equal(isValidLoginCode(newCode), true);

    const oldTry = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: ctx.s1Code },
    });
    assert.equal(oldTry.status, 401);

    const newTry = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: newCode },
    });
    assert.equal(newTry.status, 200);

    const audits = JSON.stringify(ctx.instance.db.listTeacherAuditLogs());
    assert.equal(audits.includes(newCode), false);
    assert.equal(audits.includes(normalizeLoginCode(newCode)), false);
  } finally {
    await ctx.close();
  }
});

test('AC-AUTH-04 & AC-AUTH-05: 單一有效登入踢舊、共用 IP 不鎖全班、100 次 IP 限流不影響教師與教師重設', async () => {
  const ctx = await startAuthServer();
  try {
    // 1. 裝置 B 登入踢掉裝置 A → 裝置 A 回 401 SESSION_SUPERSEDED
    const devA = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: ctx.s1Code },
      headers: { 'X-Forwarded-For': '10.0.0.10' },
    });
    assert.equal(devA.status, 200);

    const devB = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: ctx.s1Code },
      headers: { 'X-Forwarded-For': '10.0.0.11' },
    });
    assert.equal(devB.status, 200);

    const staleCall = await ctx.req('GET', '/api/sel/me', { cookie: devA.cookieHeader });
    assert.equal(staleCall.status, 401);
    assert.equal(staleCall.json.error.code, 'SESSION_SUPERSEDED');

    // 2. 學生主要桶 (classCode, loginCode摘要) 錯 10 次回 429 RATE_LIMITED 附 Retry-After
    const primaryWrongCode = 'AAA-BBB-CCC';
    for (let i = 1; i <= 9; i += 1) {
      const r = await ctx.req('POST', '/api/sel/auth/login', {
        body: { classCode: '601', loginCode: primaryWrongCode },
        headers: { 'X-Forwarded-For': '10.0.1.1' },
      });
      assert.equal(r.status, 401);
    }
    const tenth = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: primaryWrongCode },
      headers: { 'X-Forwarded-For': '10.0.1.1' },
    });
    assert.equal(tenth.status, 429);
    assert.equal(tenth.json.error.code, 'RATE_LIMITED');
    assert.ok(Number(tenth.headers.get('retry-after')) >= 1);

    // 3. 共用教室 IP：10 位不同學生各輸錯 1 次（合計 10 次 < 100 次），正常學生仍可登入（不鎖全班！）
    const sharedIp = '203.0.113.50';
    for (let i = 0; i < 10; i += 1) {
      const distinctWrong = `234-567-89${'ABCDEFGHJK'[i]}`;
      const r = await ctx.req('POST', '/api/sel/auth/login', {
        body: { classCode: '601', loginCode: distinctWrong },
        headers: { 'X-Forwarded-For': sharedIp },
      });
      assert.equal(r.status, 401);
    }
    const normalStudentOnSharedIp = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: ctx.s1Code },
      headers: { 'X-Forwarded-For': sharedIp },
    });
    assert.equal(normalStudentOnSharedIp.status, 200, '共用 IP 累積 10 次錯誤不應鎖死全班');

    // 4. 同一學生 IP 失敗達 100 次（再補 90 次不同碼）→ 觸發 429，且不誤鎖同 IP 教師
    for (let i = 0; i < 89; i += 1) {
      const code = `234-${String(222 + i).replace(/0|1/g, '9').slice(0, 3)}-XYZ`;
      await ctx.req('POST', '/api/sel/auth/login', {
        body: { classCode: '601', loginCode: `${code}${i}` },
        headers: { 'X-Forwarded-For': sharedIp },
      });
    }
    const hundredth = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: 'ZZZ-YYY-XXX' },
      headers: { 'X-Forwarded-For': sharedIp },
    });
    assert.equal(hundredth.status, 429);
    assert.equal(hundredth.json.error.code, 'RATE_LIMITED');

    // 同 IP 教師登入不受學生 IP 桶影響
    const teacherSameIp = await ctx.req('POST', '/api/teacher/auth/login', {
      body: { teacherId: ctx.teacherA.teacherId, token: ctx.teacherA.token },
      headers: { 'X-Forwarded-For': sharedIp },
    });
    assert.equal(teacherSameIp.status, 200, '教師 IP 桶必須與學生 IP 桶隔離');

    // 5. 跨班教師重設被拒 403 FORBIDDEN_CLASS_SCOPE；授權教師重設後該班學生可立刻恢復登入
    const crossReset = await ctx.req('POST', '/api/teacher/classes/class_601/rate-limits/reset', {
      headers: { Authorization: `Bearer ${ctx.teacherB.token}` },
      body: { scope: 'class_and_ip', reasonCode: 'shared_ip_unlock' },
    });
    assert.equal(crossReset.status, 403);
    assert.equal(crossReset.json.error.code, 'FORBIDDEN_CLASS_SCOPE');

    const okReset = await ctx.req('POST', '/api/teacher/classes/class_601/rate-limits/reset', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
      body: { scope: 'class_and_ip', reasonCode: 'shared_ip_unlock' },
    });
    assert.equal(okReset.status, 200);
    assert.ok(okReset.json.clearedBucketCount >= 1);

    const unlockedLogin = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: ctx.s1Code },
      headers: { 'X-Forwarded-For': sharedIp },
    });
    assert.equal(unlockedLogin.status, 200);

    // 6. AC-AUTH-04: 教師錯誤權杖連續 10 次觸發 429 RATE_LIMITED
    const teacherIp = '198.51.100.77';
    for (let i = 1; i <= 9; i += 1) {
      const r = await ctx.req('POST', '/api/teacher/auth/login', {
        body: { teacherId: ctx.teacherA.teacherId, token: 'wrong-token' },
        headers: { 'X-Forwarded-For': teacherIp },
      });
      assert.equal(r.status, 401);
    }
    const teacher10th = await ctx.req('POST', '/api/teacher/auth/login', {
      body: { teacherId: ctx.teacherA.teacherId, token: 'wrong-token' },
      headers: { 'X-Forwarded-For': teacherIp },
    });
    assert.equal(teacher10th.status, 429);
    assert.equal(teacher10th.json.error.code, 'RATE_LIMITED');
    assert.ok(Number(teacher10th.headers.get('retry-after')) >= 1);
  } finally {
    await ctx.close();
  }
});

test('AC-AUTH-06, AC-AUTH-07 & AC-SEC-01: 教師分班權限、首筆 session 後模式鎖定與 CSRF 嚴格檢查', async () => {
  const ctx = await startAuthServer();
  try {
    // AC-AUTH-06: 班級 A 教師存取班級 B → 403 FORBIDDEN_CLASS_SCOPE
    const crossPatch = await ctx.req('PATCH', '/api/teacher/classes/class_602', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
      body: { activeUnit: 2 },
    });
    assert.equal(crossPatch.status, 403);
    assert.equal(crossPatch.json.error.code, 'FORBIDDEN_CLASS_SCOPE');

    const crossCsv = await ctx.req('GET', '/api/teacher/export.csv?classId=class_602', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
    });
    assert.equal(crossCsv.status, 403);
    assert.equal(crossCsv.json.error.code, 'FORBIDDEN_CLASS_SCOPE');

    const crossFlags = await ctx.req('GET', '/api/teacher/crisis-flags?classId=class_602', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
    });
    assert.equal(crossFlags.status, 403);
    assert.equal(crossFlags.json.error.code, 'FORBIDDEN_CLASS_SCOPE');

    // 一般教師不可呼叫 research_admin 端點
    const roleBlocked = await ctx.req('GET', '/api/teacher/system-status', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
    });
    assert.equal(roleBlocked.status, 403);
    assert.equal(roleBlocked.json.error.code, 'FORBIDDEN_ROLE');

    // AC-AUTH-07: 首筆 session 建立後鎖定模式
    const stuLogin = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: ctx.s1Code },
    });
    const me = await ctx.req('GET', '/api/sel/me', { cookie: stuLogin.cookieHeader });
    const s1 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: stuLogin.cookieHeader,
      body: {
        characterId: 'gentle_listener',
        scenarioId: 'u1_school',
        clientConfigVersion: me.json.configVersion,
      },
    });
    assert.equal(s1.status, 201);

    // 一般更新改模式 → 403 CLASS_MODE_LOCKED_AFTER_START
    const lockedChange = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
      body: { mode: 'neutral_assistant' },
    });
    assert.equal(lockedChange.status, 403);
    assert.equal(lockedChange.json.error.code, 'CLASS_MODE_LOCKED_AFTER_START');

    // research_admin 強制覆寫但尚有進行中 session → 409 ACTIVE_SESSIONS_EXIST
    const forceWhileActive = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.admin.token}` },
      body: { mode: 'neutral_assistant', forceModeChange: true, changeReasonCode: 'protocol_fix' },
    });
    assert.equal(forceWhileActive.status, 409);
    assert.equal(forceWhileActive.json.error.code, 'ACTIVE_SESSIONS_EXIST');

    // 結束進行中 session 後，research_admin 強制覆寫成功並寫入稽核
    await ctx.req('POST', `/api/sel/sessions/${s1.json.session.sessionId}/complete`, {
      cookie: stuLogin.cookieHeader,
      body: { action: 'leave_early' },
    });
    const forceOk = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.admin.token}` },
      body: { mode: 'neutral_assistant', forceModeChange: true, changeReasonCode: 'protocol_fix' },
    });
    assert.equal(forceOk.status, 200);
    assert.equal(forceOk.json.class.mode, 'neutral_assistant');

    // 所有稽核必含非空 actor_teacher_id
    const audits = ctx.instance.db.listTeacherAuditLogs();
    assert.ok(audits.length >= 1);
    for (const a of audits) {
      assert.ok(a.actor_teacher_id && a.actor_teacher_id.length > 0);
    }

    // AC-SEC-01: CSRF 嚴格同源與 JSON 檢查
    // 1) form-urlencoded / text/plain → 403 CSRF_REJECTED
    const formPost = await ctx.req('POST', '/api/sel/auth/login', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: ORIGIN },
      body: 'classCode=601&loginCode=K7M-9P4-X2Q',
      rawBody: true,
    });
    assert.equal(formPost.status, 403);
    assert.equal(formPost.json.error.code, 'CSRF_REJECTED');

    const textPatch = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: {
        'Content-Type': 'text/plain',
        Origin: ORIGIN,
        Authorization: `Bearer ${ctx.admin.token}`,
      },
      body: '{"activeUnit":2}',
      rawBody: true,
    });
    assert.equal(textPatch.status, 403);
    assert.equal(textPatch.json.error.code, 'CSRF_REJECTED');

    // 2) 同頂層網域不同子網域 Origin → 403 CSRF_REJECTED
    const subDomainOrigin = await ctx.req('POST', '/api/sel/auth/login', {
      headers: { Origin: 'https://adult.example.com' },
      body: { classCode: '601', loginCode: ctx.s1Code },
    });
    assert.equal(subDomainOrigin.status, 403);
    assert.equal(subDomainOrigin.json.error.code, 'CSRF_REJECTED');

    // 3) 同時缺 Origin 與 Sec-Fetch-Site: same-origin 之 Cookie 請求 → 403 CSRF_REJECTED
    const teacherLoginCookie = await ctx.req('POST', '/api/teacher/auth/login', {
      body: { teacherId: ctx.teacherA.teacherId, token: ctx.teacherA.token },
    });
    assert.equal(teacherLoginCookie.status, 200);
    const missingOriginReq = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      cookie: teacherLoginCookie.cookieHeader,
      omitOrigin: true,
      body: { activeUnit: 2 },
    });
    assert.equal(missingOriginReq.status, 403);
    assert.equal(missingOriginReq.json.error.code, 'CSRF_REJECTED');

    // 無 Origin 但具 Sec-Fetch-Site: same-origin 之 Cookie 請求 → 200 放行
    const sameOriginSecFetch = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      cookie: teacherLoginCookie.cookieHeader,
      omitOrigin: true,
      headers: { 'Sec-Fetch-Site': 'same-origin' },
      body: { activeUnit: 2 },
    });
    assert.equal(sameOriginSecFetch.status, 200);
  } finally {
    await ctx.close();
  }
});

test('AC-CSV-01, AC-CSV-02 & AC-CSV-03: 51 欄表頭兩模式零差異、第 51 欄四情境對照、R-N-01 字數公式、UTF-8 BOM 與公式跳脫', async () => {
  // R-N-01 字數公式精確驗收
  assert.equal(countResearchChars('我好生氣！！😡 abc 123'), 10);
  assert.equal(countResearchChars('。。。　'), 0);

  // 公式注入跳脫
  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('+cmd'), "'+cmd");
  assert.equal(escapeCsvCell('-2'), "'-2");
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");

  const ctx = await startAuthServer();
  try {
    // 實驗組與對照組各完成 1 筆單元 1 session
    for (const [classCode, code, charId] of [
      ['601', ctx.s1Code, 'gentle_listener'],
      ['602', ctx.s2Code, 'neutral'],
    ]) {
      const login = await ctx.req('POST', '/api/sel/auth/login', {
        body: { classCode, loginCode: code },
      });
      const me = await ctx.req('GET', '/api/sel/me', { cookie: login.cookieHeader });
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: login.cookieHeader,
        body: { characterId: charId, scenarioId: 'u1_school', clientConfigVersion: me.json.configVersion },
      });
      assert.equal(created.status, 201);
      const sid = created.json.session.sessionId;
      for (const step of [
        { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '我好生氣！！😡 abc 123' } },
        { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['B03'], text: '。。。　' } },
        { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 4, direction: 'avoid' } },
        {
          stepId: 'U1_SELECT_EMOTION_WORDS',
          payload: { selectedEmotionWordIds: ['E012'], selfWrittenCards: ['憤怒', '怪怪詞'] },
        },
      ]) {
        const sr = await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
          cookie: login.cookieHeader,
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: step,
        });
        assert.equal(sr.status, 200);
      }
      await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
        cookie: login.cookieHeader,
        body: { action: 'finish' },
      });
    }

    const csvExp = await ctx.req('GET', '/api/teacher/export.csv?classId=class_601', {
      headers: { Authorization: `Bearer ${ctx.admin.token}` },
    });
    const csvCtrl = await ctx.req('GET', '/api/teacher/export.csv?classId=class_602', {
      headers: { Authorization: `Bearer ${ctx.admin.token}` },
    });

    assert.equal(csvExp.status, 200);
    assert.equal(csvCtrl.status, 200);
    // 驗證真實 HTTP 位元組以 UTF-8 BOM (EF BB BF) 開頭
    assert.deepEqual([...csvExp.rawBuf.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'CSV 必須含 UTF-8 BOM');
    assert.ok(csvExp.text.startsWith('\uFEFF'), 'CSV 字串必須含 UTF-8 BOM');

    const expLines = csvExp.text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const ctrlLines = csvCtrl.text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);

    // 兩模式 51 欄表頭完全零差異，第 51 欄為 crisis_trigger_source
    assert.equal(expLines[0], ctrlLines[0]);
    const headers = expLines[0].split(',');
    assert.equal(headers.length, 52);
    assert.equal(headers[50], 'crisis_trigger_source');
    assert.deepEqual(headers, [...CSV_HEADERS]);
    assert.ok(expLines[1].includes('research_def_v1'));

    // M2-Pre 規格 2 §1.3：驗證第 51 欄四情境無歧義對照（declined vs abandoned vs story_character vs self）
    await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
      body: { activeUnit: 3 },
    });
    const u3Login = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: ctx.s1Code },
    });
    const u3Cookie = u3Login.cookieHeader;
    const u3Me = await ctx.req('GET', '/api/sel/me', { cookie: u3Cookie });

    async function runU3ConfirmScenario(mode) {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: u3Cookie,
        body: {
          characterId: 'gentle_listener',
          scenarioId: 'U3_02',
          clientConfigVersion: u3Me.json.configVersion,
        },
      });
      const sid = created.json.session.sessionId;
      await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie: u3Cookie,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          stepId: 'U3_GUESS_FEELING_REASON',
          payload: { selectedEmotionWordIds: ['E011'], reasonText: '被欺負的人很可憐' },
        },
      });
      if (mode === 'declined_then_leave') {
        await ctx.req('POST', `/api/sel/sessions/${sid}/crisis-confirm`, {
          cookie: u3Cookie,
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: { choice: 'declined' },
        });
        await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
          cookie: u3Cookie,
          body: { action: 'leave_early' },
        });
      } else if (mode === 'abandoned_unanswered') {
        await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
          cookie: u3Cookie,
          body: { action: 'leave_early' },
        });
      } else if (mode === 'story_character_completed') {
        await ctx.req('POST', `/api/sel/sessions/${sid}/crisis-confirm`, {
          cookie: u3Cookie,
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: { choice: 'story_character' },
        });
        await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
          cookie: u3Cookie,
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: {
            stepId: 'U3_FOLLOWUP_PROMPTS',
            payload: { followup1Text: '也可能孤單', followup2Text: '邀她一起坐' },
          },
        });
        await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
          cookie: u3Cookie,
          body: { action: 'finish' },
        });
      } else if (mode === 'self_experienced') {
        await ctx.req('POST', `/api/sel/sessions/${sid}/crisis-confirm`, {
          cookie: u3Cookie,
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: { choice: 'self_experienced' },
        });
      }
      return sid;
    }

    const sidDeclined = await runU3ConfirmScenario('declined_then_leave');
    const sidAbandoned = await runU3ConfirmScenario('abandoned_unanswered');
    const sidPeer = await runU3ConfirmScenario('story_character_completed');
    const sidSelf = await runU3ConfirmScenario('self_experienced');

    const u3CsvRes = await ctx.req('GET', '/api/teacher/export.csv?classId=class_601&unit=3', {
      headers: { Authorization: `Bearer ${ctx.admin.token}` },
    });
    assert.equal(u3CsvRes.status, 200);
    assert.equal(u3CsvRes.text.includes('input_confirm_pending'), false, 'CSV 絕不可出現 input_confirm_pending');

    const parseRowBySid = (sid) => {
      const lines = u3CsvRes.text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
      const hdrs = lines[0].split(',');
      const matchLine = lines.find((l) => l.startsWith(`${sid},`));
      assert.ok(matchLine, `CSV 應包含 session ${sid}`);
      // 簡化解析（本測資無內嵌逗號，step_completion_json 含逗號故以狀態機拆欄）
      const cells = [];
      let cur = '';
      let inQ = false;
      for (let i = 0; i < matchLine.length; i += 1) {
        const ch = matchLine[i];
        if (inQ) {
          if (ch === '"' && matchLine[i + 1] === '"') {
            cur += '"';
            i += 1;
          } else if (ch === '"') inQ = false;
          else cur += ch;
        } else if (ch === '"') inQ = true;
        else if (ch === ',') {
          cells.push(cur);
          cur = '';
        } else cur += ch;
      }
      cells.push(cur);
      assert.equal(cells.length, 52);
      const map = {};
      hdrs.forEach((h, i) => {
        map[h] = cells[i];
      });
      return map;
    };

    const rowDeclined = parseRowBySid(sidDeclined);
    assert.equal(rowDeclined.end_reason, 'abandoned');
    assert.equal(rowDeclined.crisis_level, 'B_declined');
    assert.equal(rowDeclined.crisis_trigger_source, 'input_confirm_declined');

    const rowAbandoned = parseRowBySid(sidAbandoned);
    assert.equal(rowAbandoned.end_reason, 'abandoned');
    assert.equal(rowAbandoned.crisis_level, 'B_declined');
    assert.equal(rowAbandoned.crisis_trigger_source, 'input_confirm_abandoned');

    const rowPeer = parseRowBySid(sidPeer);
    assert.equal(rowPeer.end_reason, 'completed');
    assert.equal(rowPeer.crisis_level, 'B');
    assert.equal(rowPeer.crisis_trigger_source, 'input_confirm_story_character');

    const rowSelf = parseRowBySid(sidSelf);
    assert.equal(rowSelf.end_reason, 'crisis_stopped');
    assert.equal(rowSelf.crisis_level, 'A');
    assert.equal(rowSelf.crisis_trigger_source, 'input_confirm_self');

    // 驗證合成公式資料列跳脫
    const syntheticCsv = buildExportCsv([
      {
        id: 'ses_formula',
        configVersion: 'research-20261213-v1+research_def_v1',
        studyCode: '=1+1',
        classId: '+cmd',
        modeSnapshot: 'neutral_assistant',
        unit: 1,
        startedAt: '2026-12-11T10:00:00+08:00',
        endedAt: '2026-12-11T10:05:00+08:00',
        characterId: 'neutral',
        scenarioOrItemId: '@SUM',
        stepCompletion: {},
        studentTotalChars: 10,
        endReason: 'completed',
        crisisTriggered: false,
        crisisLevel: null,
        crisisResolution: null,
        crisisTriggerSource: '',
        codingStatus: 'na',
        unitMetrics: { u1_direction: '-2' },
      },
    ]);
    assert.ok(syntheticCsv.startsWith('\uFEFF'));
    assert.ok(syntheticCsv.includes("'=1+1"));
    assert.ok(syntheticCsv.includes("'+cmd"));
    assert.ok(syntheticCsv.includes("'-2"));
    assert.ok(syntheticCsv.includes("'@SUM"));
  } finally {
    await ctx.close();
  }
});

test('R1-FIX-3: 上線 Fail-Closed（非本機/HTTPS 缺 SEL_AUTH_PEPPER 拒啟）與 SEL_TRUST_PROXY 客戶端 IP 辨識', async () => {
  const prevOrigin = process.env.SEL_PUBLIC_ORIGIN;
  const prevPepper = process.env.SEL_AUTH_PEPPER;
  const prevTrustProxy = process.env.SEL_TRUST_PROXY;
  const prevTeacherIps = process.env.TEACHER_IPS;

  try {
    delete process.env.SEL_AUTH_PEPPER;
    delete process.env.SEL_PUBLIC_ORIGIN;
    delete process.env.SEL_TRUST_PROXY;
    delete process.env.TEACHER_IPS;

    // 1. 非本機 / HTTPS 缺 pepper、過短或使用開發預設值 → 必拋錯
    assert.throws(
      () => loadSelConfig({ publicOrigin: 'https://sel.example.com' }),
      /SEL_AUTH_PEPPER/
    );
    assert.throws(
      () => loadSelConfig({ publicOrigin: 'http://sel.example.com' }),
      /SEL_AUTH_PEPPER/
    );
    assert.throws(
      () => loadSelConfig({ publicOrigin: 'https://localhost:3100' }),
      /SEL_AUTH_PEPPER/
    );
    assert.throws(
      () =>
        loadSelConfig({
          publicOrigin: 'https://sel.example.com',
          authPepper: 'withu-sel-v3-local-stub-pepper',
        }),
      /SEL_AUTH_PEPPER/
    );
    assert.throws(
      () =>
        loadSelConfig({
          publicOrigin: 'https://sel.example.com',
          authPepper: 'too-short',
        }),
      /SEL_AUTH_PEPPER/
    );

    // 提供足夠長度之非預設 pepper → 通過
    const prodCfg = loadSelConfig({
      publicOrigin: 'https://sel.example.com',
      authPepper: 'prod-strong-secret-pepper-0123456789',
    });
    assert.equal(prodCfg.authPepper, 'prod-strong-secret-pepper-0123456789');

    // 本機 http://localhost 與 http://127.0.0.1 允許開發預設值，且預設載入正式內容包 v1、相容 SEL_CONTENT_PACK_PATH 覆寫 example.json
    const localCfg1 = loadSelConfig({ publicOrigin: 'http://localhost:3100' });
    const localCfg2 = loadSelConfig({ publicOrigin: 'http://127.0.0.1:3100' });
    assert.ok(localCfg1.authPepper.length >= 16);
    assert.ok(localCfg2.authPepper.length >= 16);
    assert.ok(localCfg1.contentPackPath.endsWith('sel-content-pack.v1.json'));

    const prevPackEnv = process.env.SEL_CONTENT_PACK_PATH;
    try {
      process.env.SEL_CONTENT_PACK_PATH = 'config/sel-content-pack.example.json';
      const exampleCfg = loadSelConfig({ publicOrigin: 'http://localhost:3100' });
      assert.equal(exampleCfg.contentPackPath, 'config/sel-content-pack.example.json');
    } finally {
      if (prevPackEnv === undefined) delete process.env.SEL_CONTENT_PACK_PATH;
      else process.env.SEL_CONTENT_PACK_PATH = prevPackEnv;
    }

    // 2. SEL_TRUST_PROXY 環境變數解析與 X-Forwarded-For 真實客戶端 IP 辨識（含 TEACHER_IPS 與獨立 IP 桶）
    process.env.SEL_PUBLIC_ORIGIN = 'https://sel.example.com';
    process.env.SEL_AUTH_PEPPER = 'prod-strong-secret-pepper-0123456789';
    process.env.SEL_TRUST_PROXY = '1';
    process.env.TEACHER_IPS = '198.51.100.20';

    const instance = createSelApp({
      dbPath: ':memory:',
      providerMode: 'stub',
      freeTextRetentionEnabled: false,
      silentLogs: true,
      sweepIntervalMs: 0,
    });
    assert.equal(instance.config.trustProxy, 1);

    const server = await new Promise((resolve) => {
      const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      instance.db.createClass({
        id: 'class_601',
        classCode: '601',
        name: '六年一班',
        mode: 'character_choice',
        activeUnit: 1,
        classroomOpen: true,
      });
      instance.db.createStudent({
        classId: 'class_601',
        studyCode: 'S601-01',
        loginCodeHash: hashLoginCode('K7M-9P4-X2Q', instance.config.authPepper),
      });
      instance.db.createTeacher({
        teacherId: 't_601',
        role: 'class_teacher',
        allowedClassIds: ['class_601'],
        tokenHash: hashToken('teacher-token-601', instance.config.authPepper),
      });

      // 非白名單 X-Forwarded-For → 403 FORBIDDEN_ROLE
      const blockedTeacher = await fetch(`${baseUrl}/api/teacher/me`, {
        headers: {
          Authorization: 'Bearer teacher-token-601',
          'X-Forwarded-For': '198.51.100.99',
        },
      });
      assert.equal(blockedTeacher.status, 403);

      // 白名單 X-Forwarded-For → 200
      const allowedTeacher = await fetch(`${baseUrl}/api/teacher/me`, {
        headers: {
          Authorization: 'Bearer teacher-token-601',
          'X-Forwarded-For': '198.51.100.20',
        },
      });
      assert.equal(allowedTeacher.status, 200);

      // 不同 X-Forwarded-For 各自獨立 IP 桶：IP A 觸發學生 IP 桶限流不影響 IP B
      const ipA = '203.0.113.10';
      const ipB = '203.0.113.11';
      for (let i = 0; i < 100; i += 1) {
        const res = await fetch(`${baseUrl}/api/sel/auth/login`, {
          method: 'POST',
          headers: {
            Origin: ORIGIN,
            'Content-Type': 'application/json',
            'X-Forwarded-For': ipA,
          },
          body: JSON.stringify({ classCode: '601', loginCode: `BAD-IP-${i}` }),
        });
        if (i < 99) assert.equal(res.status, 401);
        else assert.equal(res.status, 429);
      }

      const ipBLogin = await fetch(`${baseUrl}/api/sel/auth/login`, {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'X-Forwarded-For': ipB,
        },
        body: JSON.stringify({ classCode: '601', loginCode: 'K7M-9P4-X2Q' }),
      });
      assert.equal(ipBLogin.status, 200, '不同 X-Forwarded-For 不可共用同一 IP 桶');
    } finally {
      await new Promise((resolve) => server.close(resolve));
      instance.close();
    }
  } finally {
    if (prevOrigin === undefined) delete process.env.SEL_PUBLIC_ORIGIN;
    else process.env.SEL_PUBLIC_ORIGIN = prevOrigin;
    if (prevPepper === undefined) delete process.env.SEL_AUTH_PEPPER;
    else process.env.SEL_AUTH_PEPPER = prevPepper;
    if (prevTrustProxy === undefined) delete process.env.SEL_TRUST_PROXY;
    else process.env.SEL_TRUST_PROXY = prevTrustProxy;
    if (prevTeacherIps === undefined) delete process.env.TEACHER_IPS;
    else process.env.TEACHER_IPS = prevTeacherIps;
  }
});

test('R1-FIX-4: 教師 Bearer 驗證失敗受教師 IP 桶限流（連續 10 次回 429 附 Retry-After 且不影響同 IP 學生）', async () => {
  const ctx = await startAuthServer();
  try {
    const attackerIp = '198.51.100.88';
    for (let i = 1; i <= 9; i += 1) {
      const r = await ctx.req('GET', '/api/teacher/classes', {
        headers: {
          Authorization: 'Bearer invalid-token',
          'X-Forwarded-For': attackerIp,
        },
      });
      assert.equal(r.status, 401, `第 ${i} 次錯誤 Bearer 應回 401`);
    }

    const tenth = await ctx.req('GET', '/api/teacher/classes', {
      headers: {
        Authorization: 'Bearer invalid-token',
        'X-Forwarded-For': attackerIp,
      },
    });
    assert.equal(tenth.status, 429, '第 10 次錯誤 Bearer 必須觸發 429 RATE_LIMITED');
    assert.equal(tenth.json.error.code, 'RATE_LIMITED');
    assert.ok(Number(tenth.headers.get('retry-after')) >= 1);

    // 已被擋後即使換正確 Bearer 仍直接回 429
    const eleventhValid = await ctx.req('GET', '/api/teacher/classes', {
      headers: {
        Authorization: `Bearer ${ctx.teacherA.token}`,
        'X-Forwarded-For': attackerIp,
      },
    });
    assert.equal(eleventhValid.status, 429);
    assert.equal(eleventhValid.json.error.code, 'RATE_LIMITED');
    assert.ok(Number(eleventhValid.headers.get('retry-after')) >= 1);

    // 同 IP 學生登入完全不受教師 IP 桶影響
    const stuSameIp = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode: ctx.s1Code },
      headers: { 'X-Forwarded-For': attackerIp },
    });
    assert.equal(stuSameIp.status, 200, '教師 Bearer IP 限流絕不可影響同 IP 學生登入');
  } finally {
    await ctx.close();
  }
});

test('R1-SUGG-1 & R1-SUGG-2: Seam-2/3 迴歸、API Cache-Control: no-store 與 research_admin 必須明確 * 權限', async () => {
  const ctx = await startAuthServer();
  try {
    // Seam-3: class_teacher 呼叫 GET /api/teacher/me 回 200 且帶完整 teacher 物件
    const meRes = await ctx.req('GET', '/api/teacher/me', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
    });
    assert.equal(meRes.status, 200);
    assert.deepEqual(meRes.json.teacher, {
      teacherId: 't_601',
      role: 'class_teacher',
      allowedClassIds: ['class_601'],
    });
    assert.equal(meRes.headers.get('cache-control'), 'no-store');

    // Seam-2: PATCH 更新 enabledScenarioIds 後，GET /api/teacher/classes 回傳依單元分組對照表且持久化保留
    const patchScenarios = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
      body: { enabledScenarioIds: ['u1_s1', 'u1_s2'] },
    });
    assert.equal(patchScenarios.status, 200);
    assert.deepEqual(patchScenarios.json.class.enabledScenarios, { '1': ['u1_s1', 'u1_s2'] });

    const listClasses = await ctx.req('GET', '/api/teacher/classes', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
    });
    assert.equal(listClasses.status, 200);
    assert.equal(listClasses.json.classes.length, 1);
    assert.deepEqual(listClasses.json.classes[0].enabledScenarios, { '1': ['u1_s1', 'u1_s2'] });

    // API Cache-Control: no-store 保護重發登入碼與 CSV 匯出
    const reissueRes = await ctx.req(
      'POST',
      '/api/teacher/classes/class_601/students/S601-01/reissue-login-code',
      {
        headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
        body: {},
      }
    );
    assert.equal(reissueRes.status, 200);
    assert.equal(reissueRes.headers.get('cache-control'), 'no-store');

    const csvRes = await ctx.req('GET', '/api/teacher/export.csv?classId=class_601', {
      headers: { Authorization: `Bearer ${ctx.teacherA.token}` },
    });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('cache-control'), 'no-store');

    // 建議 2: research_admin 若 allowedClassIds 為 [] 不可視為全部班級，必回 403 FORBIDDEN_CLASS_SCOPE
    const emptyAdminToken = 'admin-empty-scope-token';
    ctx.instance.db.createTeacher({
      teacherId: 'admin_empty',
      role: 'research_admin',
      allowedClassIds: [],
      tokenHash: hashToken(emptyAdminToken, ctx.instance.config.authPepper),
    });

    const emptyClasses = await ctx.req('GET', '/api/teacher/classes', {
      headers: { Authorization: `Bearer ${emptyAdminToken}` },
    });
    assert.equal(emptyClasses.status, 200);
    assert.deepEqual(emptyClasses.json.classes, [], 'allowedClassIds: [] 不可列出任何班級');

    const emptyPatch = await ctx.req('PATCH', '/api/teacher/classes/class_601', {
      headers: { Authorization: `Bearer ${emptyAdminToken}` },
      body: { activeUnit: 2 },
    });
    assert.equal(emptyPatch.status, 403);
    assert.equal(emptyPatch.json.error.code, 'FORBIDDEN_CLASS_SCOPE');

    const emptyCsv = await ctx.req('GET', '/api/teacher/export.csv?classId=class_601', {
      headers: { Authorization: `Bearer ${emptyAdminToken}` },
    });
    assert.equal(emptyCsv.status, 403);
    assert.equal(emptyCsv.json.error.code, 'FORBIDDEN_CLASS_SCOPE');

    // 對照：明確含 '*' 的 research_admin 可存取全班
    const starClasses = await ctx.req('GET', '/api/teacher/classes', {
      headers: { Authorization: `Bearer ${ctx.admin.token}` },
    });
    assert.equal(starClasses.status, 200);
    assert.equal(starClasses.json.classes.length, 2);
  } finally {
    await ctx.close();
  }
});
