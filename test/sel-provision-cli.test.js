// WithU 兒童 SEL v3 — 受控建置 CLI、離線樣本解密與零明文金絲雀自動化測試（M2 WP-2C）
// 使用 stub 模式與合成假資料，零真實個資、零外部網路呼叫。

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSelApp } from '../server/sel-index.js';
import { createSelDb } from '../server/sel-db.js';
import { FIXED_TEXTS, RAW_SAMPLE_ENCRYPTION_ALG, isValidLoginCode, normalizeLoginCode } from '../shared/sel-contract.js';
import {
  computePublicKeyFingerprint,
  decryptSampleEnvelope,
  encryptSampleEnvelope,
} from '../scripts/sel-decrypt-samples.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PROVISION_SCRIPT = path.join(REPO_ROOT, 'scripts', 'sel-provision.js');
const DECRYPT_SCRIPT = path.join(REPO_ROOT, 'scripts', 'sel-decrypt-samples.js');

const ORIGIN = 'https://sel-kids.example.edu.tw';
const TEST_PEPPER = 'wp2c-strong-test-pepper-at-least-32-chars-012345';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runNodeScript(scriptPath, args, envOverrides = {}) {
  const env = {
    ...process.env,
    PROVIDER_MODE: 'stub',
    FREE_TEXT_RETENTION: 'false',
    ...envOverrides,
  };
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete env[k];
  }
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: REPO_ROOT,
    env,
    encoding: 'utf8',
  });
  let stdoutJson = null;
  let stderrJson = null;
  try {
    stdoutJson = res.stdout ? JSON.parse(res.stdout) : null;
  } catch {
    // non-json
  }
  try {
    stderrJson = res.stderr ? JSON.parse(res.stderr) : null;
  } catch {
    // non-json
  }
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    stdoutJson,
    stderrJson,
  };
}

function extractTokenFromFile(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const match = text.match(/^Token:\s*(sel_t_[A-Za-z0-9_-]+)\s*$/m);
  assert.ok(match, `應可在權杖檔擷取 sel_t_ 權杖：${filePath}`);
  return match[1];
}

function extractCardsFromHtml(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const cardRe =
    /<article class="card" data-study-code="([^"]+)">[\s\S]*?<div class="login-code">([^<]+)<\/div>[\s\S]*?<\/article>/g;
  const results = [];
  let match;
  while ((match = cardRe.exec(html)) !== null) {
    results.push({ studyCode: match[1], loginCode: match[2].trim() });
  }
  return { html, cards: results };
}

function dumpAllSqliteText(dbPath) {
  const db = createSelDb({ dbPath });
  try {
    const tables = db.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name);
    const chunks = [];
    for (const table of tables) {
      const rows = db.sqlite.prepare(`SELECT * FROM "${table}"`).all();
      chunks.push(JSON.stringify({ table, rows }));
    }
    return chunks.join('\n');
  } finally {
    db.close();
  }
}

test('WP-2C-01: 非本機 origin 缺 SEL_AUTH_PEPPER 或弱 pepper 必須 Fail-Closed 拒啟', () => {
  const tmpDir = makeTempDir('sel-wp2c-failclosed-');
  try {
    const baseArgs = [
      'create-class',
      '--class-id',
      'class_fc',
      '--class-code',
      'FC1',
      '--label',
      '防呆測試班',
      '--mode',
      'character_choice',
      '--unit',
      '1',
    ];

    const missingPepper = runNodeScript(PROVISION_SCRIPT, baseArgs, {
      SEL_DATA_DIR: tmpDir,
      SEL_PUBLIC_ORIGIN: ORIGIN,
      SEL_AUTH_PEPPER: undefined,
    });
    assert.equal(missingPepper.status, 1);
    assert.match(missingPepper.stderr, /MISSING_OR_WEAK_SEL_AUTH_PEPPER/);

    const shortPepper = runNodeScript(PROVISION_SCRIPT, baseArgs, {
      SEL_DATA_DIR: tmpDir,
      SEL_PUBLIC_ORIGIN: ORIGIN,
      SEL_AUTH_PEPPER: 'too-short',
    });
    assert.equal(shortPepper.status, 1);
    assert.match(shortPepper.stderr, /MISSING_OR_WEAK_SEL_AUTH_PEPPER/);

    const defaultPepper = runNodeScript(PROVISION_SCRIPT, baseArgs, {
      SEL_DATA_DIR: tmpDir,
      SEL_PUBLIC_ORIGIN: ORIGIN,
      SEL_AUTH_PEPPER: 'withu-sel-v3-local-stub-pepper',
    });
    assert.equal(defaultPepper.status, 1);
    assert.match(defaultPepper.stderr, /MISSING_OR_WEAK_SEL_AUTH_PEPPER/);

    assert.equal(fs.existsSync(path.join(tmpDir, 'sel.db')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WP-2C-02: create-class、create-teacher、import-roster 防呆（重複拒寫、PII/未知欄名拒收、repo/public 路徑拒寫、dry-run 零落盤）', () => {
  const tmpDir = makeTempDir('sel-wp2c-guards-');
  const dataDir = path.join(tmpDir, 'data');
  const outDir = path.join(tmpDir, 'handoff');
  fs.mkdirSync(outDir, { recursive: true });

  const env = {
    SEL_DATA_DIR: dataDir,
    SEL_PUBLIC_ORIGIN: ORIGIN,
    SEL_AUTH_PEPPER: TEST_PEPPER,
  };

  try {
    // 1. 建立班級成功，預設 classroomOpen = false
    const c1 = runNodeScript(
      PROVISION_SCRIPT,
      [
        'create-class',
        '--class-id',
        'class_601',
        '--class-code',
        '601',
        '--label',
        '六年一班',
        '--mode',
        'character_choice',
        '--unit',
        '1',
      ],
      env
    );
    assert.equal(c1.status, 0, c1.stderr);
    assert.equal(c1.stdoutJson.ok, true);
    assert.equal(c1.stdoutJson.class.classroomOpen, false);
    assert.equal(c1.stdoutJson.class.sessionLimitMinutes, 20);

    // 2. 重複 class_id 或重複 class_code 冪等失敗且不覆寫原本模式
    const dupId = runNodeScript(
      PROVISION_SCRIPT,
      [
        'create-class',
        '--class-id',
        'class_601',
        '--class-code',
        '699',
        '--label',
        '篡改班',
        '--mode',
        'neutral_assistant',
        '--unit',
        '4',
      ],
      env
    );
    assert.equal(dupId.status, 1);
    assert.equal(dupId.stderrJson.code, 'PROVISION_DUPLICATE_CLASS');

    const dupCode = runNodeScript(
      PROVISION_SCRIPT,
      [
        'create-class',
        '--class-id',
        'class_699',
        '--class-code',
        '601',
        '--label',
        '重複代碼班',
        '--mode',
        'neutral_assistant',
        '--unit',
        '2',
      ],
      env
    );
    assert.equal(dupCode.status, 1);
    assert.equal(dupCode.stderrJson.code, 'PROVISION_DUPLICATE_CLASS');

    // 3. create-teacher 防呆：空 --classes、teacher 傳 '*'、輸出至 repo 或 public/ 全部拒絕
    const emptyClasses = runNodeScript(
      PROVISION_SCRIPT,
      [
        'create-teacher',
        '--teacher-id',
        't_bad_empty',
        '--role',
        'teacher',
        '--classes',
        '   ',
        '--out-token-file',
        path.join(outDir, 'bad1.txt'),
      ],
      env
    );
    assert.equal(emptyClasses.status, 1);
    assert.equal(emptyClasses.stderrJson.code, 'PROVISION_INVALID_ARGS');

    const wildcardTeacher = runNodeScript(
      PROVISION_SCRIPT,
      [
        'create-teacher',
        '--teacher-id',
        't_bad_wild',
        '--role',
        'teacher',
        '--classes',
        '*',
        '--out-token-file',
        path.join(outDir, 'bad2.txt'),
      ],
      env
    );
    assert.equal(wildcardTeacher.status, 1);
    assert.equal(wildcardTeacher.stderrJson.code, 'PROVISION_FORBIDDEN_WILDCARD_SCOPE');

    const unsafeRepoTokenPath = path.join(REPO_ROOT, 'leaked-teacher.token.txt');
    const repoTokenReject = runNodeScript(
      PROVISION_SCRIPT,
      [
        'create-teacher',
        '--teacher-id',
        't_bad_repo',
        '--role',
        'teacher',
        '--classes',
        'class_601',
        '--out-token-file',
        unsafeRepoTokenPath,
      ],
      env
    );
    assert.equal(repoTokenReject.status, 1);
    assert.equal(repoTokenReject.stderrJson.code, 'PROVISION_UNSAFE_OUTPUT_PATH');
    assert.equal(fs.existsSync(unsafeRepoTokenPath), false);

    const unsafePublicTokenPath = path.join(REPO_ROOT, 'public', 'sel', 'leaked-teacher.token.txt');
    const publicTokenReject = runNodeScript(
      PROVISION_SCRIPT,
      [
        'create-teacher',
        '--teacher-id',
        't_bad_pub',
        '--role',
        'teacher',
        '--classes',
        'class_601',
        '--out-token-file',
        unsafePublicTokenPath,
      ],
      env
    );
    assert.equal(publicTokenReject.status, 1);
    assert.equal(publicTokenReject.stderrJson.code, 'PROVISION_UNSAFE_OUTPUT_PATH');
    assert.equal(fs.existsSync(unsafePublicTokenPath), false);

    // 4. import-roster 防呆：PII 欄名與未知欄名 CSV 拒收、零寫入
    const piiSamples = [
      ['name', 'study_code,name,parent_sampling_consent\nS601-01,假名,1\n'],
      ['姓名', 'study_code,姓名,parent_sampling_consent\nS601-01,假名,0\n'],
      ['座號', 'study_code,座號\nS601-01,1\n'],
      ['parent_name', 'study_code,parent_name\nS601-01,假家長\n'],
      ['身分證', 'study_code,身分證\nS601-01,A123456789\n'],
      ['email', 'study_code,email\nS601-01,test@example.com\n'],
      ['unknown_col', 'study_code,parent_sampling_consent,extra_memo\nS601-01,1,note\n'],
    ];

    for (const [label, csvContent] of piiSamples) {
      const csvPath = path.join(tmpDir, `bad-${label}.csv`);
      fs.writeFileSync(csvPath, csvContent, 'utf8');
      const res = runNodeScript(
        PROVISION_SCRIPT,
        [
          'import-roster',
          '--class-id',
          'class_601',
          '--roster-csv',
          csvPath,
          '--out-cards-html',
          path.join(outDir, `cards-${label}.html`),
        ],
        env
      );
      assert.equal(res.status, 1, `表頭 ${label} 應被拒絕`);
      assert.equal(res.stderrJson.code, 'PROVISION_PII_HEADER_REJECTED');
      assert.equal(fs.existsSync(path.join(outDir, `cards-${label}.html`)), false);
    }

    // 5. import-roster 合法 CSV 但輸出至 repo 或 public/ 拒寫
    const validCsvPath = path.join(tmpDir, 'valid-roster.csv');
    fs.writeFileSync(
      validCsvPath,
      '\uFEFFstudy_code,parent_sampling_consent\r\nS601-01,1\r\nS601-02,0\r\nS601-03,\r\n',
      'utf8'
    );

    const unsafeRepoHtml = path.join(REPO_ROOT, 'leaked-cards.html');
    const htmlRepoReject = runNodeScript(
      PROVISION_SCRIPT,
      [
        'import-roster',
        '--class-id',
        'class_601',
        '--roster-csv',
        validCsvPath,
        '--out-cards-html',
        unsafeRepoHtml,
      ],
      env
    );
    assert.equal(htmlRepoReject.status, 1);
    assert.equal(htmlRepoReject.stderrJson.code, 'PROVISION_UNSAFE_OUTPUT_PATH');
    assert.equal(fs.existsSync(unsafeRepoHtml), false);

    const unsafePublicHtml = path.join(REPO_ROOT, 'public', 'sel', 'leaked-cards.html');
    const htmlPubReject = runNodeScript(
      PROVISION_SCRIPT,
      [
        'import-roster',
        '--class-id',
        'class_601',
        '--roster-csv',
        validCsvPath,
        '--out-cards-html',
        unsafePublicHtml,
      ],
      env
    );
    assert.equal(htmlPubReject.status, 1);
    assert.equal(htmlPubReject.stderrJson.code, 'PROVISION_UNSAFE_OUTPUT_PATH');
    assert.equal(fs.existsSync(unsafePublicHtml), false);

    // 6. --dry-run 零 DB 寫入、零產卡
    const dryRunHtml = path.join(outDir, 'dry-run-cards.html');
    const dryRun = runNodeScript(
      PROVISION_SCRIPT,
      [
        'import-roster',
        '--class-id',
        'class_601',
        '--roster-csv',
        validCsvPath,
        '--out-cards-html',
        dryRunHtml,
        '--dry-run',
      ],
      env
    );
    assert.equal(dryRun.status, 0, dryRun.stderr);
    assert.equal(dryRun.stdoutJson.dryRun, true);
    assert.equal(dryRun.stdoutJson.wouldImportCount, 3);
    assert.equal(dryRun.stdoutJson.consentCount, 1);
    assert.equal(fs.existsSync(dryRunHtml), false);

    // 驗證資料庫確實 0 名學生、原班級未被覆寫
    const verify = runNodeScript(PROVISION_SCRIPT, ['verify-bootstrap'], env);
    assert.equal(verify.status, 0, verify.stderr);
    assert.equal(verify.stdoutJson.ok, true);
    assert.equal(verify.stdoutJson.classes.length, 1);
    assert.equal(verify.stdoutJson.classes[0].mode, 'character_choice');
    assert.equal(verify.stdoutJson.classes[0].studentCount, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WP-2C-03: 完整受控建置流程、真實 createSelApp 登入驗證、權杖輪替／停用與全面金絲雀零明文掃描', async () => {
  const tmpDir = makeTempDir('sel-wp2c-e2e-');
  const dataDir = path.join(tmpDir, 'data');
  const outDir = path.join(tmpDir, 'handoff');
  fs.mkdirSync(outDir, { recursive: true });

  const env = {
    SEL_DATA_DIR: dataDir,
    SEL_PUBLIC_ORIGIN: ORIGIN,
    SEL_AUTH_PEPPER: TEST_PEPPER,
  };

  const allStdoutAndStderr = [];
  const trackRun = (args) => {
    const res = runNodeScript(PROVISION_SCRIPT, args, env);
    allStdoutAndStderr.push(res.stdout, res.stderr);
    return res;
  };

  let appInstance = null;
  let server = null;

  try {
    // 1. 建立兩班（實驗組與對照組）
    const c601 = trackRun([
      'create-class',
      '--class-id',
      'class_601',
      '--class-code',
      '601',
      '--label',
      '六年一班',
      '--mode',
      'character_choice',
      '--unit',
      '1',
      '--session-limit-minutes',
      '20',
      '--classroom-open',
      'true',
    ]);
    assert.equal(c601.status, 0, c601.stderr);

    const c602 = trackRun([
      'create-class',
      '--class-id',
      'class_602',
      '--class-code',
      '602',
      '--label',
      '六年二班',
      '--mode',
      'neutral_assistant',
      '--unit',
      '2',
      '--classroom-open',
      'false',
    ]);
    assert.equal(c602.status, 0, c602.stderr);

    // 2. 建立班導師與研究管理員
    const teacherTokenPath = path.join(outDir, 'teacher_601.token.txt');
    const adminTokenPath = path.join(outDir, 'admin_root.token.txt');

    const t601 = trackRun([
      'create-teacher',
      '--teacher-id',
      'teacher_601',
      '--role',
      'teacher',
      '--classes',
      'class_601',
      '--out-token-file',
      teacherTokenPath,
    ]);
    assert.equal(t601.status, 0, t601.stderr);
    assert.equal(t601.stdoutJson.teacher.role, 'class_teacher');

    const admin = trackRun([
      'create-teacher',
      '--teacher-id',
      'research_admin_1',
      '--role',
      'research_admin',
      '--classes',
      '*',
      '--out-token-file',
      adminTokenPath,
    ]);
    assert.equal(admin.status, 0, admin.stderr);
    assert.equal(admin.stdoutJson.teacher.role, 'research_admin');

    const teacherToken1 = extractTokenFromFile(teacherTokenPath);
    const adminToken = extractTokenFromFile(adminTokenPath);

    // 3. 匯入去識別化名冊並產出純離線 A4 登入卡 HTML
    const rosterPath = path.join(tmpDir, 'roster_601.csv');
    fs.writeFileSync(
      rosterPath,
      'study_code,parent_sampling_consent\nS601-01,1\nS601-02,0\nS601-03,1\n',
      'utf8'
    );
    const cardsHtmlPath = path.join(outDir, 'class_601_cards.html');
    const imported = trackRun([
      'import-roster',
      '--class-id',
      'class_601',
      '--roster-csv',
      rosterPath,
      '--out-cards-html',
      cardsHtmlPath,
    ]);
    assert.equal(imported.status, 0, imported.stderr);
    assert.equal(imported.stdoutJson.importedCount, 3);
    assert.equal(imported.stdoutJson.consentCount, 2);

    // 驗證純離線 HTML 內容、警語與固定揭露語
    const { html, cards } = extractCardsFromHtml(cardsHtmlPath);
    assert.equal(cards.length, 3);
    assert.ok(html.includes(FIXED_TEXTS.DISCLAIMER), '登入卡必須包含「這是電腦程式，不是人」');
    assert.ok(html.includes('列印後立即永久刪除'), '登入卡必須包含刪除警語');
    assert.equal(/https?:\/\//i.test(html), false, 'A4 登入卡 HTML 不得含外部資源 URL');
    for (const card of cards) {
      assert.equal(isValidLoginCode(card.loginCode), true);
      assert.match(card.loginCode, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/);
    }

    // 4. 啟動真實 createSelApp 驗證學生 9 碼登入與教師認證
    const dbPath = path.join(dataDir, 'sel.db');
    appInstance = createSelApp({
      dbPath,
      publicOrigin: ORIGIN,
      authPepper: TEST_PEPPER,
      providerMode: 'stub',
      freeTextRetentionEnabled: false,
      silentLogs: true,
      sweepIntervalMs: 0,
      trustProxy: true,
    });
    server = await new Promise((resolve) => {
      const s = appInstance.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    // 4a. 學生以 A4 登入卡擷取之 9 碼呼叫真實 POST /api/sel/auth/login → 200
    const firstCard = cards[0];
    const stuLoginRes = await fetch(`${baseUrl}/api/sel/auth/login`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        classCode: '601',
        loginCode: firstCard.loginCode,
      }),
    });
    assert.equal(stuLoginRes.status, 200);
    const stuLoginJson = await stuLoginRes.json();
    assert.equal(stuLoginJson.student.studyCode, firstCard.studyCode);
    assert.equal(stuLoginJson.student.classId, 'class_601');

    // 4b. 教師以 create-teacher 權杖呼叫 GET /api/teacher/classes → 200（限 class_601）
    const tchClassesRes = await fetch(`${baseUrl}/api/teacher/classes`, {
      headers: { Authorization: `Bearer ${teacherToken1}` },
    });
    assert.equal(tchClassesRes.status, 200);
    const tchClassesJson = await tchClassesRes.json();
    assert.deepEqual(
      tchClassesJson.classes.map((c) => c.id),
      ['class_601']
    );

    // 4c. 教師同時建立 cookie session（後續驗證 rotate-teacher-token 會一併清空 teacher_auth_sessions）
    const tchLoginRes = await fetch(`${baseUrl}/api/teacher/auth/login`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        teacherId: 'teacher_601',
        token: teacherToken1,
      }),
    });
    assert.equal(tchLoginRes.status, 200);
    const setCookies = tchLoginRes.headers.getSetCookie ? tchLoginRes.headers.getSetCookie() : [];
    const teacherCookie = setCookies.map((c) => c.split(';')[0]).join('; ');
    assert.ok(teacherCookie.includes('sel_teacher_sid='));

    const cookieCheckBefore = await fetch(`${baseUrl}/api/teacher/classes`, {
      headers: { Cookie: teacherCookie },
    });
    assert.equal(cookieCheckBefore.status, 200);

    // 4d. research_admin 具 '*' 權限可見全部 2 班
    const adminClassesRes = await fetch(`${baseUrl}/api/teacher/classes`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminClassesRes.status, 200);
    const adminClassesJson = await adminClassesRes.json();
    assert.equal(adminClassesJson.classes.length, 2);

    // 5. 執行 rotate-teacher-token：舊 Bearer 與舊 Cookie 立即 401，新權杖 200
    const rotatedTokenPath = path.join(outDir, 'teacher_601_rotated.token.txt');
    const rotated = trackRun([
      'rotate-teacher-token',
      '--teacher-id',
      'teacher_601',
      '--out-token-file',
      rotatedTokenPath,
    ]);
    assert.equal(rotated.status, 0, rotated.stderr);
    assert.equal(rotated.stdoutJson.disabled, false);
    assert.ok(rotated.stdoutJson.clearedSessions >= 1);
    const teacherToken2 = extractTokenFromFile(rotatedTokenPath);
    assert.notEqual(teacherToken2, teacherToken1);

    const oldBearerAfterRotate = await fetch(`${baseUrl}/api/teacher/classes`, {
      headers: { Authorization: `Bearer ${teacherToken1}` },
    });
    assert.equal(oldBearerAfterRotate.status, 401);

    const oldCookieAfterRotate = await fetch(`${baseUrl}/api/teacher/classes`, {
      headers: { Cookie: teacherCookie },
    });
    assert.equal(oldCookieAfterRotate.status, 401);

    const newBearerAfterRotate = await fetch(`${baseUrl}/api/teacher/classes`, {
      headers: { Authorization: `Bearer ${teacherToken2}` },
    });
    assert.equal(newBearerAfterRotate.status, 200);

    // 6. 執行 rotate-teacher-token --disable：停用後新權杖亦立即 401
    const disabled = trackRun([
      'rotate-teacher-token',
      '--teacher-id',
      'teacher_601',
      '--disable',
    ]);
    assert.equal(disabled.status, 0, disabled.stderr);
    assert.equal(disabled.stdoutJson.disabled, true);

    const bearerAfterDisable = await fetch(`${baseUrl}/api/teacher/classes`, {
      headers: { Authorization: `Bearer ${teacherToken2}` },
    });
    assert.equal(bearerAfterDisable.status, 401);

    // 7. 唯讀自檢 verify-bootstrap
    const verify = trackRun(['verify-bootstrap']);
    assert.equal(verify.status, 0, verify.stderr);
    assert.equal(verify.stdoutJson.ok, true);
    assert.ok(['better-sqlite3', 'node:sqlite'].includes(verify.stdoutJson.sqliteDriver));
    assert.equal(verify.stdoutJson.safetyRulesLoaded, true);
    assert.equal(verify.stdoutJson.schemaAudit.studentsHasPiiColumns, false);
    assert.equal(verify.stdoutJson.schemaAudit.studentsHasParentSamplingConsent, true);
    assert.equal(verify.stdoutJson.auditLogHygiene.clean, true);
    const v601 = verify.stdoutJson.classes.find((c) => c.classId === 'class_601');
    assert.equal(v601.studentCount, 3);
    assert.equal(v601.consentStudentCount, 2);

    // 關閉伺服器以完整 flush SQLite WAL
    await new Promise((resolve) => server.close(resolve));
    server = null;
    appInstance.close();
    appInstance = null;

    // 8. 全面金絲雀零明文掃描（所有 loginCode、正規化 9 碼、教師權杖、pepper）
    const canaries = [
      TEST_PEPPER,
      teacherToken1,
      teacherToken2,
      adminToken,
      ...cards.flatMap((c) => [c.loginCode, normalizeLoginCode(c.loginCode)]),
    ];

    const cliOutputCombined = allStdoutAndStderr.join('\n');
    const dbSqlDump = dumpAllSqliteText(dbPath);
    const dbRawUtf8 = fs.readFileSync(dbPath).toString('latin1');
    const walPath = `${dbPath}-wal`;
    const walRawUtf8 = fs.existsSync(walPath) ? fs.readFileSync(walPath).toString('latin1') : '';

    for (const secret of canaries) {
      assert.equal(cliOutputCombined.includes(secret), false, 'stdout/stderr 不可洩漏任何敏感金絲雀');
      assert.equal(dbSqlDump.includes(secret), false, 'sel.db 全表（含 teacher_audit_logs）不可出現敏感金絲雀');
      assert.equal(dbRawUtf8.includes(secret), false, 'sel.db 二進位檔不可殘留敏感金絲雀');
      assert.equal(walRawUtf8.includes(secret), false, 'sel.db-wal 不可殘留敏感金絲雀');
    }
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (appInstance) appInstance.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WP-2C-04: 離線加解密往返測試（UTF-8 BOM CSV 公式跳脫、JSONL、錯私鑰與竄改 authTag 必拒）', () => {
  const tmpDir = makeTempDir('sel-wp2c-decrypt-');
  try {
    // 1. 產生暫存 2048-bit RSA 金鑰對與另一組錯誤私鑰
    const keyPairA = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const keyPairWrong = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const privKeyAPath = path.join(tmpDir, 'researcher_a_private.pem');
    const privKeyWrongPath = path.join(tmpDir, 'researcher_wrong_private.pem');
    fs.writeFileSync(privKeyAPath, keyPairA.privateKey, 'utf8');
    fs.writeFileSync(privKeyWrongPath, keyPairWrong.privateKey, 'utf8');

    const maskedSample1 = '我覺得[同學]比賽輸了很難過，因為最後被追過去。';
    const maskedSample2 = '=CMD|\' /C calc\'!A0 測試公式跳脫與 "引號"';

    const env1 = encryptSampleEnvelope({
      publicKeyPem: keyPairA.publicKey,
      metadata: {
        sampleId: 'smp_001',
        sessionId: 'ses_001',
        classId: 'class_601',
        studyCode: 'S601-01',
        unit: 3,
        stepId: 'U3_GUESS_FEELING_REASON',
        turnIndex: 1,
        createdAt: '2026-12-13T10:00:00+08:00',
        expiresAt: '2027-01-12T10:00:00+08:00',
      },
      payload: {
        maskedText: maskedSample1,
        charCount: 19,
        capturedAt: '2026-12-13T10:00:00+08:00',
      },
    });
    const env2 = encryptSampleEnvelope({
      publicKeyPem: keyPairA.publicKey,
      metadata: {
        sampleId: 'smp_002',
        sessionId: 'ses_002',
        classId: 'class_601',
        studyCode: 'S601-03',
        unit: 4,
        stepId: 'U4_FIRST_DRAFT',
        turnIndex: 1,
        createdAt: '2026-12-13T10:05:00+08:00',
        expiresAt: '2027-01-12T10:05:00+08:00',
      },
      payload: {
        maskedText: maskedSample2,
        charCount: 18,
        capturedAt: '2026-12-13T10:05:00+08:00',
      },
    });

    assert.equal(env1.encryptionAlg, RAW_SAMPLE_ENCRYPTION_ALG);
    assert.equal(env1.pubkeyFingerprint, computePublicKeyFingerprint(keyPairA.publicKey));

    const encJsonlPath = path.join(tmpDir, 'export.enc.jsonl');
    const encText = `${JSON.stringify(env1)}\n${JSON.stringify(env2)}\n`;
    fs.writeFileSync(encJsonlPath, encText, 'utf8');

    // 確認密文檔內零明文
    assert.equal(encText.includes(maskedSample1), false);
    assert.equal(encText.includes(maskedSample2), false);

    // 2. CLI 解密為 UTF-8 BOM CSV（含公式跳脫）
    const outCsvPath = path.join(tmpDir, 'decoded.csv');
    const cliCsv = runNodeScript(DECRYPT_SCRIPT, [
      '--input',
      encJsonlPath,
      '--private-key',
      privKeyAPath,
      '--out',
      outCsvPath,
      '--format',
      'csv',
    ]);
    assert.equal(cliCsv.status, 0, cliCsv.stderr);
    assert.equal(cliCsv.stdoutJson.ok, true);
    assert.equal(cliCsv.stdoutJson.decryptedCount, 2);
    // stdout/stderr 不得印出解密文字
    assert.equal(cliCsv.stdout.includes(maskedSample1), false);
    assert.equal(cliCsv.stdout.includes(maskedSample2), false);

    const rawCsvBuf = fs.readFileSync(outCsvPath);
    assert.equal(rawCsvBuf[0], 0xef);
    assert.equal(rawCsvBuf[1], 0xbb);
    assert.equal(rawCsvBuf[2], 0xbf);
    const csvUtf8 = rawCsvBuf.toString('utf8');
    assert.ok(csvUtf8.includes(maskedSample1));
    assert.ok(csvUtf8.includes("'=CMD|"), '以 = 開頭之儲存格必須加前導單引號跳脫');

    // 3. CLI 解密為 JSONL
    const outJsonlPath = path.join(tmpDir, 'decoded.jsonl');
    const cliJsonl = runNodeScript(DECRYPT_SCRIPT, [
      '--input',
      encJsonlPath,
      '--private-key',
      privKeyAPath,
      '--out',
      outJsonlPath,
      '--format',
      'jsonl',
    ]);
    assert.equal(cliJsonl.status, 0, cliJsonl.stderr);
    const decodedLines = fs
      .readFileSync(outJsonlPath, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(decodedLines.length, 2);
    assert.equal(decodedLines[0].maskedText, maskedSample1);
    assert.equal(decodedLines[1].maskedText, maskedSample2);

    // 4. 錯誤私鑰（指紋不符）必須拋錯拒絕且不產生輸出檔
    const badKeyOut = path.join(tmpDir, 'should_not_exist_key.csv');
    const wrongKeyRun = runNodeScript(DECRYPT_SCRIPT, [
      '--input',
      encJsonlPath,
      '--private-key',
      privKeyWrongPath,
      '--out',
      badKeyOut,
    ]);
    assert.equal(wrongKeyRun.status, 1);
    assert.equal(wrongKeyRun.stderrJson.code, 'DECRYPT_FINGERPRINT_MISMATCH');
    assert.equal(fs.existsSync(badKeyOut), false);

    // 5. 竄改 authTagB64 必須拋錯拒絕
    const tamperedTagBuf = Buffer.from(env1.authTagB64, 'base64');
    tamperedTagBuf[0] ^= 0xff;
    const tamperedEnv = { ...env1, authTagB64: tamperedTagBuf.toString('base64') };
    assert.throws(
      () => decryptSampleEnvelope(tamperedEnv, keyPairA.privateKey),
      (err) => err && err.code === 'DECRYPT_AUTH_TAG_FAILED'
    );

    const tamperedPath = path.join(tmpDir, 'tampered.enc.jsonl');
    fs.writeFileSync(tamperedPath, `${JSON.stringify(tamperedEnv)}\n`, 'utf8');
    const badTagOut = path.join(tmpDir, 'should_not_exist_tag.csv');
    const badTagRun = runNodeScript(DECRYPT_SCRIPT, [
      '--input',
      tamperedPath,
      '--private-key',
      privKeyAPath,
      '--out',
      badTagOut,
    ]);
    assert.equal(badTagRun.status, 1);
    assert.equal(badTagRun.stderrJson.code, 'DECRYPT_AUTH_TAG_FAILED');
    assert.equal(fs.existsSync(badTagOut), false);

    // 6. 非法演算法必須拒絕
    assert.throws(
      () => decryptSampleEnvelope({ ...env1, encryptionAlg: 'AES-128-CBC' }, keyPairA.privateKey),
      (err) => err && err.code === 'DECRYPT_UNSUPPORTED_ALG'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WP-2C-05: import-roster 重複 study_code 原子性零寫入與 verify-bootstrap 抽樣門檻檢核', () => {
  const tmpDir = makeTempDir('sel-wp2c-atomic-');
  const dataDir = path.join(tmpDir, 'data');
  const outDir = path.join(tmpDir, 'handoff');
  fs.mkdirSync(outDir, { recursive: true });
  const env = {
    SEL_DATA_DIR: dataDir,
    SEL_PUBLIC_ORIGIN: ORIGIN,
    SEL_AUTH_PEPPER: TEST_PEPPER,
  };

  try {
    const cls = runNodeScript(
      PROVISION_SCRIPT,
      [
        'create-class',
        '--class-id',
        'class_603',
        '--class-code',
        '603',
        '--label',
        '六年三班',
        '--mode',
        'character_choice',
        '--unit',
        '3',
      ],
      env
    );
    assert.equal(cls.status, 0, cls.stderr);

    // CSV 內重複 study_code → 整批拒絕且零寫入
    const dupCsv = path.join(tmpDir, 'dup.csv');
    fs.writeFileSync(dupCsv, 'study_code,parent_sampling_consent\nS603-01,1\nS603-01,0\n', 'utf8');
    const dupRes = runNodeScript(
      PROVISION_SCRIPT,
      [
        'import-roster',
        '--class-id',
        'class_603',
        '--roster-csv',
        dupCsv,
        '--out-cards-html',
        path.join(outDir, 'dup-cards.html'),
      ],
      env
    );
    assert.equal(dupRes.status, 1);
    assert.equal(dupRes.stderrJson.code, 'PROVISION_DUPLICATE_STUDY_CODE');
    assert.equal(fs.existsSync(path.join(outDir, 'dup-cards.html')), false);

    // 確認 DB 仍為 0 名學生
    const v0 = runNodeScript(PROVISION_SCRIPT, ['verify-bootstrap'], env);
    assert.equal(v0.status, 0);
    assert.equal(v0.stdoutJson.classes[0].studentCount, 0);

    // FREE_TEXT_RETENTION=true 但缺離線公鑰 → verify-bootstrap 回報 ok=false（exit 1）
    const vBadRetention = runNodeScript(PROVISION_SCRIPT, ['verify-bootstrap'], {
      ...env,
      FREE_TEXT_RETENTION: 'true',
      SEL_RAW_SAMPLE_TTL_DAYS: '120',
      SEL_RAW_EXPORT_PUBKEY_PEM: undefined,
      SEL_RAW_EXPORT_PUBKEY_PATH: undefined,
    });
    assert.equal(vBadRetention.status, 1);
    assert.equal(vBadRetention.stdoutJson.ok, false);
    assert.equal(vBadRetention.stdoutJson.configSummary.freeTextRetentionEnabled, true);
    assert.equal(vBadRetention.stdoutJson.rawSampling.valid, false);
    assert.ok(vBadRetention.stdoutJson.rawSampling.issues.length >= 2);

    // 整合迴歸：SEL_RAW_SAMPLE_TTL_DAYS=31 超過 30 天上限 → verify-bootstrap 必回 ok=false 且退出碼 1
    const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString('utf8');
    const pubPath = path.join(tmpDir, 'valid-pub.pem');
    fs.writeFileSync(pubPath, pubPem, 'utf8');

    const vOverTtlRetention = runNodeScript(PROVISION_SCRIPT, ['verify-bootstrap'], {
      ...env,
      FREE_TEXT_RETENTION: 'true',
      SEL_RAW_SAMPLE_RATE: '0.10',
      SEL_RAW_SAMPLE_TTL_DAYS: '31',
      SEL_RAW_EXPORT_PUBKEY_PATH: pubPath,
      SEL_RAW_EXPORT_PUBKEY_PEM: undefined,
    });
    assert.equal(vOverTtlRetention.status, 1, 'TTL=31 超過研究定義 30 天上限必回退出碼 1');
    assert.equal(vOverTtlRetention.stdoutJson.ok, false);
    assert.equal(vOverTtlRetention.stdoutJson.rawSampling.valid, false);
    assert.ok(
      vOverTtlRetention.stdoutJson.rawSampling.issues.some((msg) => msg.includes('SEL_RAW_SAMPLE_TTL_DAYS')),
      'issues 必指出 SEL_RAW_SAMPLE_TTL_DAYS 越界'
    );

    // 整合迴歸：FREE_TEXT_RETENTION=true 搭配合法 2048-bit RSA 公鑰與 TTL=30 應通過 verify-bootstrap 並輸出指紋
    const vGoodRetention = runNodeScript(PROVISION_SCRIPT, ['verify-bootstrap'], {
      ...env,
      FREE_TEXT_RETENTION: 'true',
      SEL_RAW_SAMPLE_RATE: '0.10',
      SEL_RAW_SAMPLE_TTL_DAYS: '30',
      SEL_RAW_EXPORT_PUBKEY_PATH: pubPath,
      SEL_RAW_EXPORT_PUBKEY_PEM: undefined,
    });
    assert.equal(vGoodRetention.status, 0, vGoodRetention.stderr);
    assert.equal(vGoodRetention.stdoutJson.ok, true);
    assert.equal(vGoodRetention.stdoutJson.configSummary.freeTextRetentionEnabled, true);
    assert.equal(vGoodRetention.stdoutJson.rawSampling.valid, true);
    assert.equal(
      vGoodRetention.stdoutJson.rawSampling.pubkeyFingerprint,
      computePublicKeyFingerprint(pubPem)
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
