// WithU 兒童 SEL v3 — 登入碼分離、單一登入、分層限流、教師分班權限、CSRF 與 50 欄 CSV 測試（Stub + 合成資料）
// 覆蓋：AC-AUTH-01..07, AC-SEC-01, AC-CSV-01..03

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createSelApp } from '../server/sel-index.js';
import { hashLoginCode, hashToken } from '../server/sel-auth.js';
import { buildExportCsv, escapeCsvCell } from '../server/sel-teacher-routes.js';
import {
  CSV_HEADERS,
  countResearchChars,
  isValidLoginCode,
  normalizeLoginCode,
} from '../shared/sel-contract.js';

const ORIGIN = 'https://sel.example.com';

async function startAuthServer() {
  const instance = createSelApp({
    dbPath: ':memory:',
    publicOrigin: ORIGIN,
    providerMode: 'stub',
    freeTextRetentionEnabled: false,
    silentLogs: true,
    sweepIntervalMs: 0,
    trustProxy: true,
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
        scenarioId: 'u1_s1',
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
        scenarioId: 'u1_s1',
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
        scenarioId: 'u1_s1',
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

test('AC-CSV-01, AC-CSV-02 & AC-CSV-03: 50 欄表頭兩模式零差異、R-N-01 字數公式、UTF-8 BOM 與公式跳脫', async () => {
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
        body: { characterId: charId, scenarioId: 'u1_s1', clientConfigVersion: me.json.configVersion },
      });
      const sid = created.json.session.sessionId;
      for (const step of [
        { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '我好生氣！！😡 abc 123' } },
        { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['bf_chest'], text: '。。。　' } },
        { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 4, direction: 'avoid' } },
        {
          stepId: 'U1_SELECT_EMOTION_WORDS',
          payload: { selectedEmotionWordIds: ['E011'], selfWrittenCards: ['憤怒', '怪怪詞'] },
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

    // 兩模式 50 欄表頭完全零差異
    assert.equal(expLines[0], ctrlLines[0]);
    const headers = expLines[0].split(',');
    assert.equal(headers.length, 50);
    assert.deepEqual(headers, [...CSV_HEADERS]);
    assert.ok(expLines[1].includes('research_def_v1'));

    // 驗證合成公式資料列跳脫
    const syntheticCsv = buildExportCsv([
      {
        id: 'ses_formula',
        configVersion: 'example-20261211-v0+research_def_v1',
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
