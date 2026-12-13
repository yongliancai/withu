// WithU 兒童 SEL v3 — 家長同意後 10% 原文抽樣、信封加密匯出與到期銷毀測試（Stub + 合成資料）
// 覆蓋：AC-SAMPLE-01..05（對齊 01-raw-text-10pct-sampling-spec.md）

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { createSelApp } from '../server/sel-index.js';
import { loadSelConfig } from '../server/sel-config.js';
import { hashLoginCode, hashToken } from '../server/sel-auth.js';
import { RAW_SAMPLE_ENCRYPTION_ALG } from '../shared/sel-contract.js';

const ORIGIN = 'https://sel.example.com';
const TEST_AUTH_PEPPER = 'test-sel-auth-pepper-for-sampling-suite-v3';

function generateRsaKeyPair(modulusLength = 2048) {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

function decryptEnvelopeSample(row, privateKeyPem) {
  const dek = crypto.privateDecrypt(
    {
      key: privateKeyPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(row.wrappedDekB64, 'base64')
  );
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      dek,
      Buffer.from(row.ivB64, 'base64')
    );
    decipher.setAuthTag(Buffer.from(row.authTagB64, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(row.ciphertextB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return JSON.parse(plain);
  } finally {
    dek.fill(0);
  }
}

async function startSamplingServer(options = {}) {
  let currentNow = options.initialNow ?? Date.parse('2026-12-13T10:00:00+08:00');
  const logLines = [];
  const logStream = new Writable({
    write(chunk, _enc, cb) {
      logLines.push(chunk.toString('utf8'));
      cb();
    },
  });

  const instance = createSelApp({
    dbPath: options.dbPath ?? ':memory:',
    publicOrigin: ORIGIN,
    authPepper: TEST_AUTH_PEPPER,
    providerMode: 'stub',
    freeTextRetentionEnabled: false,
    logStream,
    silentLogs: false,
    sweepIntervalMs: 0,
    retentionPurgeIntervalMs: 0,
    now: () => currentNow,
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
      // ndjson or non-json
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

  return {
    instance,
    logLines,
    req,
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

test('AC-SAMPLE-01: 四重門檻 Fail-Closed（預設關閉零寫入、缺公鑰／弱公鑰／私鑰／越界 TTL／越界抽樣率啟動拒啟、未同意學生 100 次 0 筆）', async () => {
  const { publicKey, privateKey } = generateRsaKeyPair(2048);
  const weakKey = generateRsaKeyPair(1024);

  // 1. 預設 FREE_TEXT_RETENTION=false 啟動正常
  const defaultCfg = loadSelConfig({
    publicOrigin: ORIGIN,
    authPepper: TEST_AUTH_PEPPER,
  });
  assert.equal(defaultCfg.freeTextRetentionEnabled, false);
  assert.equal(defaultCfg.rawSampleRate, 0.1);
  assert.equal(defaultCfg.rawSampleTtlDays, 30);

  // 2. 開啟 FREE_TEXT_RETENTION=true 但缺公鑰 → 啟動直接拋錯
  assert.throws(
    () =>
      loadSelConfig({
        publicOrigin: ORIGIN,
        authPepper: TEST_AUTH_PEPPER,
        freeTextRetentionEnabled: true,
        rawExportPubkeyPem: '',
        rawExportPubkeyPath: '',
      }),
    /MISSING_SEL_RAW_EXPORT_PUBKEY/
  );

  // 3. 誤傳私鑰或弱金鑰 (<2048-bit) → 啟動直接拋錯
  assert.throws(
    () =>
      loadSelConfig({
        publicOrigin: ORIGIN,
        authPepper: TEST_AUTH_PEPPER,
        freeTextRetentionEnabled: true,
        rawExportPubkeyPem: privateKey,
      }),
    /INVALID_SEL_RAW_EXPORT_PUBKEY/
  );
  assert.throws(
    () =>
      loadSelConfig({
        publicOrigin: ORIGIN,
        authPepper: TEST_AUTH_PEPPER,
        freeTextRetentionEnabled: true,
        rawExportPubkeyPem: weakKey.publicKey,
      }),
    /WEAK_SEL_RAW_EXPORT_PUBKEY/
  );

  // 4. TTL 越界（0、6、31、91、非整數）與抽樣率越界（0、0.21）→ 啟動直接拋錯；TTL=30（上限）正常通過
  for (const badTtl of [0, 6, 31, 91, 15.5]) {
    assert.throws(
      () =>
        loadSelConfig({
          publicOrigin: ORIGIN,
          authPepper: TEST_AUTH_PEPPER,
          freeTextRetentionEnabled: true,
          rawExportPubkeyPem: publicKey,
          rawSampleTtlDays: badTtl,
        }),
      /INVALID_SEL_RAW_SAMPLE_TTL_DAYS/
    );
  }
  const maxTtlCfg = loadSelConfig({
    publicOrigin: ORIGIN,
    authPepper: TEST_AUTH_PEPPER,
    freeTextRetentionEnabled: true,
    rawExportPubkeyPem: publicKey,
    rawSampleTtlDays: 30,
  });
  assert.equal(maxTtlCfg.rawSampleTtlDays, 30);
  for (const badRate of [0, 0.005, 0.21, 1]) {
    assert.throws(
      () =>
        loadSelConfig({
          publicOrigin: ORIGIN,
          authPepper: TEST_AUTH_PEPPER,
          freeTextRetentionEnabled: true,
          rawExportPubkeyPem: publicKey,
          rawSampleRate: badRate,
        }),
      /INVALID_SEL_RAW_SAMPLE_RATE/
    );
  }

  // 5. 四重門檻開前 3 關但學生 parent_sampling_consent = 0：跑 100 次 session 必寫入 0 筆
  const ctx = await startSamplingServer({
    freeTextRetentionEnabled: true,
    rawExportPubkeyPem: publicKey,
    rawSampleRate: 0.2,
    rawSampleTtlDays: 30,
  });
  try {
    ctx.instance.db.createClass({
      id: 'class_601',
      classCode: '601',
      name: '六年一班',
      mode: 'neutral_assistant',
      activeUnit: 4,
      classroomOpen: true,
    });
    const loginCode = 'K7M-9P4-X2Q';
    ctx.instance.db.createStudent({
      classId: 'class_601',
      studyCode: 'S601-NO-CONSENT',
      loginCodeHash: hashLoginCode(loginCode, ctx.instance.config.authPepper),
      parentSamplingConsent: false,
    });
    const login = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode },
    });
    const me = await ctx.req('GET', '/api/sel/me', { cookie: login.cookieHeader });

    for (let i = 0; i < 100; i += 1) {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: login.cookieHeader,
        body: {
          characterId: 'neutral',
          scenarioId: 'U4_INV_01',
          clientConfigVersion: me.json.configVersion,
        },
      });
      const sid = created.json.session.sessionId;
      await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie: login.cookieHeader,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: { stepId: 'U4_FIRST_DRAFT', payload: { text: `未同意測試文字 ${i}` } },
      });
      await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
        cookie: login.cookieHeader,
        body: { action: 'finish' },
      });
    }

    assert.equal(ctx.instance.db.countRawCodingSamples(), 0, '未同意學生跑 100 次 session 必寫入 0 筆');
  } finally {
    await ctx.close();
  }
});

test('AC-SAMPLE-02: 200 次 session ~10% 抽樣率、sel.db 二進位與 .enc.jsonl 暗記明文 0 命中、離線私鑰精確還原遮蔽後文字', async (t) => {
  const { publicKey, privateKey } = generateRsaKeyPair(2048);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'withu-sel-sample-'));
  const dbFile = path.join(tmpDir, 'sel.db');

  const ctx = await startSamplingServer({
    dbPath: dbFile,
    freeTextRetentionEnabled: true,
    rawExportPubkeyPem: publicKey,
    rawSampleRate: 0.1,
    rawSampleTtlDays: 30,
  });

  try {
    ctx.instance.db.createClass({
      id: 'class_601',
      classCode: '601',
      name: '六年一班',
      mode: 'neutral_assistant',
      activeUnit: 4,
      classroomOpen: true,
    });
    const loginCode = 'K7M-9P4-X2Q';
    ctx.instance.db.createStudent({
      classId: 'class_601',
      studyCode: 'S601-CONSENT',
      loginCodeHash: hashLoginCode(loginCode, ctx.instance.config.authPepper),
      parentSamplingConsent: true,
    });
    const adminToken = 'admin-sample-token';
    ctx.instance.db.createTeacher({
      teacherId: 'admin_1',
      role: 'research_admin',
      allowedClassIds: ['*'],
      tokenHash: hashToken(adminToken, ctx.instance.config.authPepper),
    });

    const login = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode },
    });
    const me = await ctx.req('GET', '/api/sel/me', { cookie: login.cookieHeader });

    const SECRET_CANARY = 'RAW_SAMPLE_SECRET_CANARY_7788';
    const REAL_NAME_PHRASE = `歐陽娜娜跟司馬光吵架 ${SECRET_CANARY}`;

    let sampledSessions = 0;
    const totalSessions = 200;
    for (let i = 0; i < totalSessions; i += 1) {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: login.cookieHeader,
        body: {
          characterId: 'neutral',
          scenarioId: 'U4_INV_01',
          clientConfigVersion: me.json.configVersion,
        },
      });
      const sid = created.json.session.sessionId;
      await ctx.req('POST', `/api/sel/sessions/${sid}/step`, {
        cookie: login.cookieHeader,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: { stepId: 'U4_FIRST_DRAFT', payload: { text: REAL_NAME_PHRASE } },
      });
      await ctx.req('POST', `/api/sel/sessions/${sid}/complete`, {
        cookie: login.cookieHeader,
        body: { action: 'finish' },
      });
      if (ctx.instance.db.countRawCodingSamples({ sessionId: sid }) > 0) {
        sampledSessions += 1;
      }
    }

    t.diagnostic(`[AC-SAMPLE-02] 200 次同意 session 抽樣數=${sampledSessions} (${((sampledSessions / totalSessions) * 100).toFixed(1)}%)`);
    // 10% 二項分佈 N=200 (mean=20, sd=4.24)，合理區間 [5, 42]（> 3.5 sigma，避免 flaky）
    assert.ok(
      sampledSessions >= 5 && sampledSessions <= 42,
      `200 次 session 抽樣數應合理落於 ~10% 區間，實際=${sampledSessions}`
    );

    // 匯出加密 NDJSON
    const exportRes = await ctx.req('GET', '/api/teacher/samples/export.enc.jsonl?classId=class_601', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.headers.get('cache-control'), 'no-store');
    assert.ok(exportRes.headers.get('content-type').includes('application/x-ndjson'));

    // 1. 掃描 .enc.jsonl 輸出對暗記明文與真實姓名 0 命中
    assert.equal(exportRes.text.includes(SECRET_CANARY), false, '.enc.jsonl 不可含任何明文暗記');
    assert.equal(exportRes.text.includes('歐陽娜娜'), false, '.enc.jsonl 不可含真實姓名');
    assert.equal(exportRes.text.includes('司馬光'), false, '.enc.jsonl 不可含真實姓名');

    // 2. 掃描磁碟上 sel.db 二進位檔（含 WAL）對暗記明文 0 命中
    try {
      ctx.instance.db.sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      // ignore
    }
    const dbBytes = fs.readFileSync(dbFile);
    assert.equal(
      dbBytes.includes(Buffer.from(SECRET_CANARY, 'utf8')),
      false,
      'sel.db 二進位檔絕對不可包含明文暗記'
    );
    assert.equal(
      dbBytes.includes(Buffer.from('歐陽娜娜', 'utf8')),
      false,
      'sel.db 二進位檔絕對不可包含真實姓名'
    );

    // 3. 以離線私鑰解密每筆封包，精確還原遮蔽後文字（不含真實姓名）
    const rows = exportRes.text
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.equal(rows.length, sampledSessions);

    for (const row of rows) {
      assert.equal(row.encryptionAlg, RAW_SAMPLE_ENCRYPTION_ALG);
      assert.equal(row.pubkeyFingerprint, ctx.instance.config.rawExportPubkeyFingerprint);
      const decrypted = decryptEnvelopeSample(row, privateKey);
      assert.equal(decrypted.maskedText, `[同學]跟[同學]吵架 ${SECRET_CANARY}`);
      assert.equal(decrypted.maskedText.includes('歐陽娜娜'), false);
      assert.equal(decrypted.maskedText.includes('司馬光'), false);
      assert.ok(decrypted.charCount > 0);
      assert.ok(decrypted.capturedAt);
    }

    // 4. 確認一般 CSV 與系統日誌零明文零密文
    const csvRes = await ctx.req('GET', '/api/teacher/export.csv?classId=class_601', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(csvRes.text.includes(SECRET_CANARY), false);
    assert.equal(csvRes.text.includes(rows[0].ciphertextB64), false);
    const allLogs = ctx.logLines.join('');
    assert.equal(allLogs.includes(SECRET_CANARY), false);
    assert.equal(allLogs.includes(rows[0].ciphertextB64), false);
  } finally {
    await ctx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AC-SAMPLE-03, AC-SAMPLE-04 & AC-SAMPLE-05: A 級／未完成剔除樣本保留 crisis_flags、權限隔離、到期自動清掃與撤回同意', async () => {
  const { publicKey } = generateRsaKeyPair(2048);
  const ctx = await startSamplingServer({
    freeTextRetentionEnabled: true,
    rawExportPubkeyPem: publicKey,
    rawSampleRate: 0.2,
    rawSampleTtlDays: 7,
  });

  try {
    ctx.instance.db.createClass({
      id: 'class_601',
      classCode: '601',
      name: '六年一班',
      mode: 'neutral_assistant',
      activeUnit: 1,
      classroomOpen: true,
    });
    const loginCode = 'K7M-9P4-X2Q';
    ctx.instance.db.createStudent({
      classId: 'class_601',
      studyCode: 'S601-01',
      loginCodeHash: hashLoginCode(loginCode, ctx.instance.config.authPepper),
      parentSamplingConsent: true,
    });
    const teacherToken = 'teacher-601-token';
    const adminToken = 'admin-root-token';
    ctx.instance.db.createTeacher({
      teacherId: 't_601',
      role: 'class_teacher',
      allowedClassIds: ['class_601'],
      tokenHash: hashToken(teacherToken, ctx.instance.config.authPepper),
    });
    ctx.instance.db.createTeacher({
      teacherId: 'admin_1',
      role: 'research_admin',
      allowedClassIds: ['*'],
      tokenHash: hashToken(adminToken, ctx.instance.config.authPepper),
    });

    const login = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode },
    });
    const me = await ctx.req('GET', '/api/sel/me', { cookie: login.cookieHeader });

    // Helper: 建立 session 並強制標記 RAM sampled=true 以確定性驗證 AC-SAMPLE-03/04/05
    async function createSampledSession() {
      const created = await ctx.req('POST', '/api/sel/sessions', {
        cookie: login.cookieHeader,
        body: {
          characterId: 'neutral',
          scenarioId: 'u1_school',
          clientConfigVersion: me.json.configVersion,
        },
      });
      assert.equal(created.status, 201);
      const sid = created.json.session.sessionId;
      ctx.instance.engine.turnStore.get(sid).sampled = true;
      return sid;
    }

    // 1. AC-SAMPLE-03(a)：被抽樣 session 第一步寫入樣本，第二步觸發 A 級停止 → 樣本歸零且保留 crisis_flags
    const sidCrisis = await createSampledSession();
    await ctx.req('POST', `/api/sel/sessions/${sidCrisis}/step`, {
      cookie: login.cookieHeader,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天數學考試好緊張' } },
    });
    assert.equal(ctx.instance.db.countRawCodingSamples({ sessionId: sidCrisis }), 1);

    const hitA = await ctx.req('POST', `/api/sel/sessions/${sidCrisis}/step`, {
      cookie: login.cookieHeader,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['B01'], text: '我真的不想活了' } },
    });
    assert.equal(hitA.json.crisisStop.triggered, true);
    assert.equal(ctx.instance.db.countRawCodingSamples({ sessionId: sidCrisis }), 0, 'A 級停止必刪除該 session 全數樣本');
    assert.equal(ctx.instance.db.listCrisisFlags({ classId: 'class_601' }).length, 1, 'crisis_flags 必須完整保留');

    // 2. AC-SAMPLE-03(b)：未完成即離場（ABANDONED）→ 樣本歸零
    const sidAbandoned = await createSampledSession();
    await ctx.req('POST', `/api/sel/sessions/${sidAbandoned}/step`, {
      cookie: login.cookieHeader,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '上台報告前好緊張' } },
    });
    assert.equal(ctx.instance.db.countRawCodingSamples({ sessionId: sidAbandoned }), 1);
    await ctx.req('POST', `/api/sel/sessions/${sidAbandoned}/complete`, {
      cookie: login.cookieHeader,
      body: { action: 'leave_early' },
    });
    assert.equal(ctx.instance.db.countRawCodingSamples({ sessionId: sidAbandoned }), 0, '未完成離場必刪除該 session 全數樣本');

    // 3. 建立 2 筆正常完成之被抽樣 session（1 筆留待到期測試，1 筆留待撤回同意測試）
    const sidCompleted1 = await createSampledSession();
    for (const step of [
      { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '完成樣本一號文字' } },
      { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['B01'] } },
      { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 3, direction: 'approach' } },
      { stepId: 'U1_SELECT_EMOTION_WORDS', payload: { selectedEmotionWordIds: ['E001'] } },
    ]) {
      await ctx.req('POST', `/api/sel/sessions/${sidCompleted1}/step`, {
        cookie: login.cookieHeader,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: step,
      });
    }
    await ctx.req('POST', `/api/sel/sessions/${sidCompleted1}/complete`, {
      cookie: login.cookieHeader,
      body: { action: 'finish' },
    });
    assert.equal(ctx.instance.db.countRawCodingSamples({ sessionId: sidCompleted1 }), 1);

    // 4. AC-SAMPLE-04：一般 class_teacher 呼 export.enc.jsonl 與 purge 必回 403 FORBIDDEN_ROLE
    const teacherExport = await ctx.req('GET', '/api/teacher/samples/export.enc.jsonl?classId=class_601', {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.equal(teacherExport.status, 403);
    assert.equal(teacherExport.json.error.code, 'FORBIDDEN_ROLE');

    const teacherPurge = await ctx.req('POST', '/api/teacher/samples/purge', {
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: { classId: 'class_601', confirmCode: 'PURGE_CONFIRMED', reasonCode: 'coding_completed' },
    });
    assert.equal(teacherPurge.status, 403);
    assert.equal(teacherPurge.json.error.code, 'FORBIDDEN_ROLE');

    // research_admin 匯出成功＋Cache-Control: no-store＋完整稽核
    const adminExport = await ctx.req('GET', '/api/teacher/samples/export.enc.jsonl?classId=class_601', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminExport.status, 200);
    assert.equal(adminExport.headers.get('cache-control'), 'no-store');
    assert.equal(adminExport.text.trim().split('\n').length, 1);

    const auditsAfterExport = ctx.instance.db.listTeacherAuditLogs();
    const expAudit = auditsAfterExport.find((a) => a.action === 'EXPORT_ENCRYPTED_RAW_SAMPLES');
    assert.ok(expAudit, '必寫入 EXPORT_ENCRYPTED_RAW_SAMPLES 稽核');
    const expDetail = JSON.parse(expAudit.detail_json);
    assert.equal(expDetail.exportedCount, 1);
    assert.ok(expDetail.batchSha256 && expDetail.batchSha256.length === 64);

    // 5. AC-SAMPLE-05(a)：模擬超過 7 天 TTL → 自動清掃歸零並寫 retention_purge 白名單日誌
    ctx.advanceTimeMs(7 * 24 * 60 * 60 * 1000 + 1000);
    const purgedCount = ctx.instance.runRetentionPurge();
    assert.equal(purgedCount, 1);
    assert.equal(ctx.instance.db.countRawCodingSamples(), 0);
    const purgeLog = ctx.logLines
      .map((l) => JSON.parse(l))
      .find((r) => r.source === 'retention_purge' && r.purgedCount === 1);
    assert.ok(purgeLog, '到期清掃必寫入 source=retention_purge 與 purgedCount 白名單日誌');

    // 6. AC-SAMPLE-05(b)：超過 7 天後重新登入學生，建立已完成樣本後呼叫 parent_consent_withdrawn → 銷毀該生樣本且重設 parent_sampling_consent=0
    const login2 = await ctx.req('POST', '/api/sel/auth/login', {
      body: { classCode: '601', loginCode },
    });
    assert.equal(login2.status, 200);
    const cookie2 = login2.cookieHeader;
    const created2 = await ctx.req('POST', '/api/sel/sessions', {
      cookie: cookie2,
      body: {
        characterId: 'neutral',
        scenarioId: 'u1_school',
        clientConfigVersion: me.json.configVersion,
      },
    });
    assert.equal(created2.status, 201);
    const sidCompleted2 = created2.json.session.sessionId;
    ctx.instance.engine.turnStore.get(sidCompleted2).sampled = true;
    for (const step of [
      { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '撤回同意前的樣本文字' } },
      { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: ['B02'] } },
      { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 2, direction: 'approach' } },
      { stepId: 'U1_SELECT_EMOTION_WORDS', payload: { selectedEmotionWordIds: ['E001'] } },
    ]) {
      await ctx.req('POST', `/api/sel/sessions/${sidCompleted2}/step`, {
        cookie: cookie2,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: step,
      });
    }
    await ctx.req('POST', `/api/sel/sessions/${sidCompleted2}/complete`, {
      cookie: cookie2,
      body: { action: 'finish' },
    });
    assert.equal(ctx.instance.db.countRawCodingSamples({ studyCode: 'S601-01' }), 1);

    // 確認碼錯誤必拒 400
    const badConfirm = await ctx.req('POST', '/api/teacher/samples/purge', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        classId: 'class_601',
        studyCode: 'S601-01',
        confirmCode: 'WRONG',
        reasonCode: 'parent_consent_withdrawn',
      },
    });
    assert.equal(badConfirm.status, 400);

    const withdrawRes = await ctx.req('POST', '/api/teacher/samples/purge', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        classId: 'class_601',
        studyCode: 'S601-01',
        confirmCode: 'PURGE_CONFIRMED',
        reasonCode: 'parent_consent_withdrawn',
      },
    });
    assert.equal(withdrawRes.status, 200);
    assert.equal(withdrawRes.headers.get('cache-control'), 'no-store');
    assert.equal(withdrawRes.json.purgedCount, 1);
    assert.equal(withdrawRes.json.consentWithdrawn, true);
    assert.equal(ctx.instance.db.countRawCodingSamples({ studyCode: 'S601-01' }), 0);
    assert.equal(ctx.instance.db.getStudentByStudyCode('S601-01').parentSamplingConsent, false);

    const purgeAudit = ctx.instance.db
      .listTeacherAuditLogs()
      .find((a) => a.action === 'PURGE_RAW_SAMPLES');
    assert.ok(purgeAudit, '必寫入 PURGE_RAW_SAMPLES 稽核');
  } finally {
    await ctx.close();
  }
});
