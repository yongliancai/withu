#!/usr/bin/env node
// WithU 兒童 SEL v3 — 受控建班、教師帳號與去識別化名冊建置 CLI（M2 WP-2C）
// 僅於本機／獨立容器內受控執行，不提供公開 HTTP 建號端點；全程零明文登入碼與教師權杖進 DB、稽核、stdout、stderr。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CLASS_MODES,
  FIXED_TEXTS,
  LIMITS,
  LOGIN_CODE_CHARSET,
  LOGIN_CODE_LENGTH,
  PROVISION_CLI_ERROR_CODES,
  PROVISION_FORBIDDEN_PII_HEADERS,
  PROVISION_ROSTER_ALLOWED_HEADERS,
  RAW_SAMPLE_DEFAULT_RATE,
  RAW_SAMPLE_DEFAULT_TTL_DAYS,
  RAW_SAMPLE_MAX_RATE,
  RAW_SAMPLE_MAX_TTL_DAYS,
  RAW_SAMPLE_MIN_RATE,
  RAW_SAMPLE_MIN_TTL_DAYS,
  UNITS,
  normalizeLoginCode,
} from '../shared/sel-contract.js';
import { REPO_ROOT, assertSafetyRulesLoaded, formatTaipeiIso, loadSelConfig } from '../server/sel-config.js';
import { createSelDb } from '../server/sel-db.js';
import { generateLoginCode, hashLoginCode, hashToken } from '../server/sel-auth.js';

const DEV_DEFAULT_AUTH_PEPPER = 'withu-sel-v3-local-stub-pepper';
const CLASS_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CLASS_CODE_RE = /^[A-Za-z0-9_-]{1,32}$/;
const TEACHER_ID_RE = /^[A-Za-z0-9_-]{2,64}$/;
const STUDY_CODE_RE = /^[A-Za-z0-9_-]{3,32}$/;
const PLAINTEXT_TOKEN_RE = /sel_t_[A-Za-z0-9_-]{20,}/;
const PLAINTEXT_LOGIN_CODE_RE = new RegExp(
  `\\b[${LOGIN_CODE_CHARSET}]{3}-[${LOGIN_CODE_CHARSET}]{3}-[${LOGIN_CODE_CHARSET}]{3}\\b`
);
const AUDIT_FORBIDDEN_KEYS_RE = /"(?:loginCode|newLoginCode|login_code|token|rawToken|password)"\s*:/i;

const ERROR_CODE_SET = new Set(PROVISION_CLI_ERROR_CODES);
const ALLOWED_ROSTER_HEADER_SET = new Set(PROVISION_ROSTER_ALLOWED_HEADERS);
const FORBIDDEN_PII_HEADER_SET = new Set(
  PROVISION_FORBIDDEN_PII_HEADERS.map((h) => h.trim().toLowerCase())
);
const STUDENTS_DISALLOWED_COLUMNS = new Set([
  ...FORBIDDEN_PII_HEADER_SET,
  'avatar',
  'crisis_locked',
  'address',
  'birthday',
  'full_name',
  'real_name',
]);

export class ProvisionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ProvisionError';
    this.code = ERROR_CODE_SET.has(code) ? code : 'PROVISION_INVALID_ARGS';
    this.details = details && typeof details === 'object' ? { ...details } : {};
  }
}

function normalizePathForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function resolveWithNearestExistingRealpath(targetPath) {
  const abs = path.resolve(targetPath);
  const trailing = [];
  let cursor = abs;
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    trailing.unshift(path.basename(cursor));
    cursor = parent;
  }
  let realBase = cursor;
  try {
    realBase = fs.realpathSync(cursor);
  } catch {
    realBase = cursor;
  }
  return path.join(realBase, ...trailing);
}

function isPathInsideOrEqual(targetPath, baseDir) {
  if (!baseDir) return false;
  const target = normalizePathForCompare(targetPath);
  const base = normalizePathForCompare(baseDir);
  const rel = path.relative(base, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function assertSafeOutputPath(outPath, { repoRoot = REPO_ROOT, publicDir = null } = {}) {
  if (typeof outPath !== 'string' || !outPath.trim()) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '必須提供輸出檔案路徑。');
  }
  const resolved = path.resolve(outPath.trim());
  const realResolved = resolveWithNearestExistingRealpath(resolved);
  const forbiddenDirs = [
    repoRoot,
    path.join(repoRoot, 'public'),
    path.resolve(process.cwd(), 'public'),
    publicDir,
  ].filter(Boolean);

  for (const dir of forbiddenDirs) {
    let realDir = dir;
    try {
      if (fs.existsSync(dir)) realDir = fs.realpathSync(dir);
    } catch {
      realDir = dir;
    }
    if (
      isPathInsideOrEqual(resolved, dir) ||
      isPathInsideOrEqual(realResolved, dir) ||
      isPathInsideOrEqual(resolved, realDir) ||
      isPathInsideOrEqual(realResolved, realDir)
    ) {
      throw new ProvisionError(
        'PROVISION_UNSAFE_OUTPUT_PATH',
        '拒絕輸出敏感檔案至 repo 目錄或 public/ 靜態目錄，請改用伺服器外或受保護本機暫存路徑。',
        { field: 'outputPath' }
      );
    }
  }
  return resolved;
}

function ensureStudentsConsentColumn(db) {
  const cols = db.sqlite.prepare('PRAGMA table_info(students)').all().map((c) => c.name);
  if (!cols.includes('parent_sampling_consent')) {
    db.sqlite.exec(
      'ALTER TABLE students ADD COLUMN parent_sampling_consent INTEGER NOT NULL DEFAULT 0 CHECK(parent_sampling_consent IN (0, 1))'
    );
  }
}

function openProvisionContext(configOverrides = {}, { migrateConsentColumn = true } = {}) {
  const config = loadSelConfig(configOverrides);
  const db = createSelDb({
    dataDir: config.dataDir,
    dbPath: config.dbPath,
    defaultContentPackPath: config.contentPackPath,
    now: config.now,
  });
  if (migrateConsentColumn) {
    ensureStudentsConsentColumn(db);
  }
  return { config, db };
}

function writeRestrictedFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Windows 檔案權限為最佳努力，不影響寫入結果
  }
}

function generateTeacherToken() {
  return `sel_t_${crypto.randomBytes(32).toString('base64url')}`;
}

function parseStrictBoolean(raw, defaultValue, fieldName) {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  if (typeof raw === 'boolean') return raw;
  const lower = String(raw).trim().toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  throw new ProvisionError('PROVISION_INVALID_ARGS', `${fieldName} 僅接受 true 或 false。`, {
    field: fieldName,
  });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseCsvRecords(rawText) {
  const text = String(rawText ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (inQuotes) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '名冊 CSV 引號未成對閉合。');
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

export function validateAndParseRosterCsv(csvText) {
  const rows = parseCsvRecords(csvText);
  if (rows.length < 2) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '名冊 CSV 必須包含表頭與至少 1 筆去識別化學生資料。');
  }

  const rawHeaders = rows[0].map((h) => String(h).trim());
  if (rawHeaders.length === 0) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '名冊 CSV 表頭不可為空。');
  }

  const seenHeaders = new Set();
  for (const header of rawHeaders) {
    const lower = header.toLowerCase();
    if (FORBIDDEN_PII_HEADER_SET.has(lower)) {
      throw new ProvisionError(
        'PROVISION_PII_HEADER_REJECTED',
        `偵測到禁用個資欄位「${header}」，已中止匯入且零寫入資料庫。`,
        { header }
      );
    }
    if (!ALLOWED_ROSTER_HEADER_SET.has(header)) {
      throw new ProvisionError(
        'PROVISION_PII_HEADER_REJECTED',
        `名冊 CSV 僅允許白名單表頭（${PROVISION_ROSTER_ALLOWED_HEADERS.join(', ')}），拒絕未知欄位「${header}」。`,
        { header }
      );
    }
    if (seenHeaders.has(header)) {
      throw new ProvisionError('PROVISION_INVALID_ARGS', `名冊 CSV 表頭重複：${header}`, { header });
    }
    seenHeaders.add(header);
  }

  if (!seenHeaders.has('study_code')) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '名冊 CSV 缺少必填欄位 study_code。', {
      field: 'study_code',
    });
  }

  const studyCodeIdx = rawHeaders.indexOf('study_code');
  const consentIdx = rawHeaders.indexOf('parent_sampling_consent');

  const parsed = [];
  const batchCodes = new Set();

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    if (r.length > rawHeaders.length) {
      throw new ProvisionError('PROVISION_INVALID_ARGS', `名冊 CSV 第 ${i + 1} 列欄數超出表頭定義。`, {
        line: i + 1,
      });
    }
    const studyCode = String(r[studyCodeIdx] ?? '').trim();
    if (!STUDY_CODE_RE.test(studyCode)) {
      throw new ProvisionError(
        'PROVISION_INVALID_STUDY_CODE',
        `第 ${i + 1} 列 study_code 格式不合法（須符合 ^[A-Za-z0-9_-]{3,32}$）。`,
        { line: i + 1 }
      );
    }
    if (batchCodes.has(studyCode)) {
      throw new ProvisionError(
        'PROVISION_DUPLICATE_STUDY_CODE',
        `名冊 CSV 內出現重複 study_code：${studyCode}`,
        { line: i + 1, studyCode }
      );
    }
    batchCodes.add(studyCode);

    const rawConsent = consentIdx >= 0 ? String(r[consentIdx] ?? '').trim() : '';
    let parentSamplingConsent = 0;
    if (rawConsent === '' || rawConsent === '0') {
      parentSamplingConsent = 0;
    } else if (rawConsent === '1') {
      parentSamplingConsent = 1;
    } else {
      throw new ProvisionError(
        'PROVISION_INVALID_ARGS',
        `第 ${i + 1} 列 parent_sampling_consent 僅允許 0、1 或留空。`,
        { line: i + 1, field: 'parent_sampling_consent' }
      );
    }

    parsed.push({ studyCode, parentSamplingConsent });
  }

  return parsed;
}

export function renderLoginCardsHtml({ cls, cards, generatedAt }) {
  const cardHtml = cards
    .map(
      (card) => `
      <article class="card" data-study-code="${escapeHtml(card.studyCode)}">
        <div class="card-header">
          <span class="badge">班級代碼：${escapeHtml(cls.classCode)}</span>
          <span class="class-name">${escapeHtml(cls.name)}</span>
        </div>
        <div class="row">
          <span class="label">研究代號（對照紙本座號表分發）</span>
          <span class="study-code">${escapeHtml(card.studyCode)}</span>
        </div>
        <div class="code-box">
          <div class="code-label">9 碼登入碼</div>
          <div class="login-code">${escapeHtml(card.loginCode)}</div>
        </div>
        <div class="footer-note">
          <div class="disclaimer">${escapeHtml(FIXED_TEXTS.DISCLAIMER)}</div>
          <div class="reissue">遺失請找老師重發</div>
        </div>
      </article>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>WithU SEL 登入卡 - ${escapeHtml(cls.classCode)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Noto Sans TC", "Microsoft JhengHei", sans-serif;
      color: #1f2937;
      margin: 0;
      padding: 16px;
      background: #ffffff;
    }
    .danger-banner {
      border: 3px solid #b91c1c;
      background: #fef2f2;
      color: #b91c1c;
      padding: 12px 16px;
      margin-bottom: 16px;
      border-radius: 6px;
      font-weight: 700;
      line-height: 1.5;
    }
    .meta {
      font-size: 12px;
      color: #4b5563;
      margin-bottom: 12px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10mm;
    }
    .card {
      border: 1.5px dashed #6b7280;
      border-radius: 8px;
      padding: 12px 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
      font-size: 13px;
    }
    .badge {
      background: #e5e7eb;
      padding: 2px 8px;
      border-radius: 4px;
      font-weight: 700;
    }
    .class-name { font-weight: 600; }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 10px;
      font-size: 13px;
    }
    .label { color: #4b5563; font-size: 12px; }
    .study-code { font-weight: 700; font-size: 15px; }
    .code-box {
      border: 1px solid #d1d5db;
      background: #f9fafb;
      border-radius: 6px;
      padding: 10px;
      text-align: center;
      margin-bottom: 10px;
    }
    .code-label { font-size: 12px; color: #4b5563; margin-bottom: 4px; }
    .login-code {
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: 2px;
      color: #111827;
    }
    .footer-note {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: #374151;
    }
    .disclaimer { font-weight: 700; }
    @media print {
      body { padding: 0; }
      .danger-banner { page-break-after: avoid; }
    }
  </style>
</head>
<body>
  <div class="danger-banner">
    【機密警語】本檔包含學生首發登入碼，列印後立即永久刪除！切勿留存於伺服器、repo、public/ 目錄或任何雲端硬碟。
  </div>
  <div class="meta">
    班級 ID：${escapeHtml(cls.id)} ｜ 班級代碼：${escapeHtml(cls.classCode)} ｜ 張數：${cards.length} ｜ 產生時間：${escapeHtml(generatedAt)}
  </div>
  <main class="grid">
${cardHtml}
  </main>
</body>
</html>
`;
}

function renderTeacherTokenHandoff({ teacherId, role, allowedClassIds, token, generatedAt, actionLabel }) {
  return [
    '====================================================================',
    '【機密警語】本檔包含教師／研究管理員認證權杖，交接完成後請立即永久刪除！',
    '嚴禁上傳版本庫、雲端硬碟、通訊軟體群組或公開網頁目錄。',
    '====================================================================',
    `Action: ${actionLabel}`,
    `GeneratedAt: ${generatedAt}`,
    `TeacherId: ${teacherId}`,
    `Role: ${role}`,
    `AllowedClassIds: ${allowedClassIds.join(',')}`,
    `Token: ${token}`,
    '',
  ].join('\n');
}

export function createClassCommand({
  classId,
  classCode,
  label,
  mode,
  unit,
  sessionLimitMinutes = LIMITS.SESSION_DEFAULT_MINUTES,
  classroomOpen = false,
  configOverrides = {},
} = {}) {
  const trimmedId = typeof classId === 'string' ? classId.trim() : '';
  const trimmedCode = typeof classCode === 'string' ? classCode.trim() : '';
  const trimmedLabel = typeof label === 'string' ? label.trim() : '';
  const parsedUnit = Number(unit);
  const parsedLimit = Number(sessionLimitMinutes);
  const parsedOpen = parseStrictBoolean(classroomOpen, false, 'classroom-open');

  if (!CLASS_ID_RE.test(trimmedId)) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', 'class-id 格式不合法（須為 1–64 字元英數底線連字號）。', {
      field: 'class-id',
    });
  }
  if (!CLASS_CODE_RE.test(trimmedCode)) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', 'class-code 格式不合法。', { field: 'class-code' });
  }
  if (!trimmedLabel || trimmedLabel.length > 64) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', 'label 不可為空且不可超過 64 字元。', {
      field: 'label',
    });
  }
  if (!CLASS_MODES.includes(mode)) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', `mode 僅允許 ${CLASS_MODES.join(' 或 ')}。`, {
      field: 'mode',
    });
  }
  if (!Number.isInteger(parsedUnit) || !UNITS.includes(parsedUnit)) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', 'unit 必須為 1 至 4 之整數。', { field: 'unit' });
  }
  if (
    !Number.isInteger(parsedLimit) ||
    parsedLimit < LIMITS.SESSION_MIN_MINUTES ||
    parsedLimit > LIMITS.SESSION_MAX_MINUTES
  ) {
    throw new ProvisionError(
      'PROVISION_INVALID_ARGS',
      `session-limit-minutes 必須為 ${LIMITS.SESSION_MIN_MINUTES} 至 ${LIMITS.SESSION_MAX_MINUTES} 之整數。`,
      { field: 'session-limit-minutes' }
    );
  }

  const { db } = openProvisionContext(configOverrides);
  try {
    if (db.getClassById(trimmedId) || db.getClassByCode(trimmedCode)) {
      throw new ProvisionError(
        'PROVISION_DUPLICATE_CLASS',
        `班級 ID（${trimmedId}）或班級代碼（${trimmedCode}）已存在，依冪等防呆拒絕覆寫。`,
        { classId: trimmedId, classCode: trimmedCode }
      );
    }

    let created;
    let auditId;
    const tx = db.sqlite.transaction(() => {
      created = db.createClass({
        id: trimmedId,
        classCode: trimmedCode,
        name: trimmedLabel,
        mode,
        activeUnit: parsedUnit,
        classroomOpen: parsedOpen,
        sessionLimitMinutes: parsedLimit,
      });
      auditId = db.insertTeacherAuditLog({
        actorTeacherId: 'cli_provision',
        actorRole: 'cli_provision',
        action: 'CLI_CREATE_CLASS',
        classId: created.id,
        detail: {
          classId: created.id,
          classCode: created.classCode,
          mode: created.mode,
          unit: created.activeUnit,
          sessionLimitMinutes: created.sessionLimitMinutes,
          classroomOpen: created.classroomOpen,
        },
      });
    });
    tx();

    return {
      ok: true,
      command: 'create-class',
      class: {
        id: created.id,
        classCode: created.classCode,
        label: created.name,
        mode: created.mode,
        unit: created.activeUnit,
        sessionLimitMinutes: created.sessionLimitMinutes,
        classroomOpen: created.classroomOpen,
      },
      auditId,
    };
  } finally {
    db.close();
  }
}

function normalizeCliRole(rawRole) {
  const val = typeof rawRole === 'string' ? rawRole.trim() : '';
  if (val === 'teacher' || val === 'class_teacher') return 'class_teacher';
  if (val === 'research_admin') return 'research_admin';
  throw new ProvisionError('PROVISION_INVALID_ARGS', 'role 僅允許 teacher（或 class_teacher）與 research_admin。', {
    field: 'role',
  });
}

function parseClassesScope(rawClasses, dbRole) {
  const items = Array.isArray(rawClasses)
    ? rawClasses.map((s) => String(s).trim()).filter(Boolean)
    : typeof rawClasses === 'string'
      ? rawClasses
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const unique = Array.from(new Set(items));
  if (unique.length === 0) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '--classes 不可為空。', { field: 'classes' });
  }

  if (unique.includes('*')) {
    if (dbRole !== 'research_admin') {
      throw new ProvisionError(
        'PROVISION_FORBIDDEN_WILDCARD_SCOPE',
        '一般教師（teacher）禁止指定 --classes "*"，必須明確列舉授權班級 ID。',
        { field: 'classes' }
      );
    }
    if (unique.length > 1) {
      throw new ProvisionError('PROVISION_INVALID_ARGS', '--classes 使用 "*" 時不可混用其他班級 ID。', {
        field: 'classes',
      });
    }
    return ['*'];
  }

  return unique;
}

export function createTeacherCommand({
  teacherId,
  role,
  classes,
  outTokenFile,
  configOverrides = {},
} = {}) {
  const trimmedId = typeof teacherId === 'string' ? teacherId.trim() : '';
  if (!TEACHER_ID_RE.test(trimmedId)) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', 'teacher-id 格式不合法（須為 2–64 字元英數底線連字號）。', {
      field: 'teacher-id',
    });
  }
  const dbRole = normalizeCliRole(role);
  const allowedClassIds = parseClassesScope(classes, dbRole);

  const { config, db } = openProvisionContext(configOverrides);
  try {
    const safeOutPath = assertSafeOutputPath(outTokenFile, {
      repoRoot: REPO_ROOT,
      publicDir: config.publicDir,
    });

    if (db.getTeacherById(trimmedId)) {
      throw new ProvisionError('PROVISION_INVALID_ARGS', `教師帳號已存在：${trimmedId}`, {
        teacherId: trimmedId,
      });
    }

    if (allowedClassIds[0] !== '*') {
      for (const cid of allowedClassIds) {
        if (!db.getClassById(cid)) {
          throw new ProvisionError('PROVISION_CLASS_NOT_FOUND', `找不到授權班級 ID：${cid}`, {
            classId: cid,
          });
        }
      }
    }

    const rawToken = generateTeacherToken();
    const tokenHash = hashToken(rawToken, config.authPepper);
    let created;
    let auditId;

    const tx = db.sqlite.transaction(() => {
      created = db.createTeacher({
        teacherId: trimmedId,
        role: dbRole,
        allowedClassIds,
        tokenHash,
        active: true,
      });
      auditId = db.insertTeacherAuditLog({
        actorTeacherId: 'cli_provision',
        actorRole: 'cli_provision',
        action: 'CLI_CREATE_TEACHER',
        classId: allowedClassIds.length === 1 && allowedClassIds[0] !== '*' ? allowedClassIds[0] : null,
        detail: {
          teacherId: created.teacherId,
          role: created.role,
          allowedClassIds: created.allowedClassIds,
        },
      });
    });
    tx();

    writeRestrictedFile(
      safeOutPath,
      renderTeacherTokenHandoff({
        teacherId: created.teacherId,
        role: created.role,
        allowedClassIds: created.allowedClassIds,
        token: rawToken,
        generatedAt: formatTaipeiIso(config.now()),
        actionLabel: 'CLI_CREATE_TEACHER',
      })
    );

    return {
      ok: true,
      command: 'create-teacher',
      teacher: {
        teacherId: created.teacherId,
        role: created.role,
        allowedClassIds: created.allowedClassIds,
        active: created.active,
      },
      outTokenFile: safeOutPath,
      auditId,
    };
  } finally {
    db.close();
  }
}

export function importRosterCommand({
  classId,
  rosterCsv,
  outCardsHtml,
  dryRun = false,
  configOverrides = {},
} = {}) {
  const trimmedClassId = typeof classId === 'string' ? classId.trim() : '';
  if (!trimmedClassId) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '必須提供 --class-id。', { field: 'class-id' });
  }
  if (typeof rosterCsv !== 'string' || !rosterCsv.trim()) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '必須提供 --roster-csv。', { field: 'roster-csv' });
  }
  const resolvedCsv = path.resolve(rosterCsv.trim());
  if (!fs.existsSync(resolvedCsv) || !fs.statSync(resolvedCsv).isFile()) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '找不到指定的名冊 CSV 檔案。', {
      field: 'roster-csv',
    });
  }

  const parsedDryRun = parseStrictBoolean(dryRun, false, 'dry-run');
  const csvText = fs.readFileSync(resolvedCsv, 'utf8');
  const rosterRows = validateAndParseRosterCsv(csvText);

  const { config, db } = openProvisionContext(configOverrides, { migrateConsentColumn: !parsedDryRun });
  try {
    let safeOutHtml = null;
    if (!parsedDryRun || (typeof outCardsHtml === 'string' && outCardsHtml.trim())) {
      safeOutHtml = assertSafeOutputPath(outCardsHtml, {
        repoRoot: REPO_ROOT,
        publicDir: config.publicDir,
      });
    }

    const cls = db.getClassById(trimmedClassId);
    if (!cls) {
      throw new ProvisionError('PROVISION_CLASS_NOT_FOUND', `找不到班級 ID：${trimmedClassId}`, {
        classId: trimmedClassId,
      });
    }

    // 預檢是否與既有 study_code 衝突（確保單一 transaction 失敗前即中止且零寫入）
    for (const item of rosterRows) {
      if (db.getStudentByStudyCode(item.studyCode)) {
        throw new ProvisionError(
          'PROVISION_DUPLICATE_STUDY_CODE',
          `study_code 已存在於資料庫：${item.studyCode}`,
          { studyCode: item.studyCode }
        );
      }
    }

    const consentCount = rosterRows.filter((r) => r.parentSamplingConsent === 1).length;

    if (parsedDryRun) {
      return {
        ok: true,
        command: 'import-roster',
        dryRun: true,
        classId: cls.id,
        classCode: cls.classCode,
        wouldImportCount: rosterRows.length,
        consentCount,
      };
    }

    const generatedAt = formatTaipeiIso(config.now());
    const cards = [];
    const usedHashes = new Set();

    const insertStmt = db.sqlite.prepare(
      `INSERT INTO students (id, class_id, study_code, login_code_hash, parent_sampling_consent, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const existsHashStmt = db.sqlite.prepare('SELECT 1 FROM students WHERE login_code_hash = ? LIMIT 1');

    let auditId;
    const tx = db.sqlite.transaction(() => {
      for (const item of rosterRows) {
        let loginCode = '';
        let loginCodeHash = '';
        const normalizedStudy = normalizeLoginCode(item.studyCode);

        for (let attempt = 0; attempt < 16; attempt += 1) {
          const candidate = generateLoginCode();
          if (normalizeLoginCode(candidate) === normalizedStudy) continue;
          const candidateHash = hashLoginCode(candidate, config.authPepper);
          if (usedHashes.has(candidateHash)) continue;
          if (existsHashStmt.get(candidateHash)) continue;
          loginCode = candidate;
          loginCodeHash = candidateHash;
          usedHashes.add(candidateHash);
          break;
        }
        if (!loginCode || !loginCodeHash) {
          throw new ProvisionError('PROVISION_INVALID_ARGS', '無法產生唯一登入碼，請重試。');
        }

        const studentId = `stu_${crypto.randomUUID()}`;
        insertStmt.run(
          studentId,
          cls.id,
          item.studyCode,
          loginCodeHash,
          item.parentSamplingConsent,
          generatedAt
        );
        cards.push({ studyCode: item.studyCode, loginCode });
      }

      auditId = db.insertTeacherAuditLog({
        actorTeacherId: 'cli_provision',
        actorRole: 'cli_provision',
        action: 'CLI_IMPORT_ROSTER',
        classId: cls.id,
        detail: {
          classId: cls.id,
          importedCount: cards.length,
          consentCount,
        },
      });
    });
    tx();

    const html = renderLoginCardsHtml({ cls, cards, generatedAt });
    writeRestrictedFile(safeOutHtml, html);

    return {
      ok: true,
      command: 'import-roster',
      dryRun: false,
      classId: cls.id,
      classCode: cls.classCode,
      importedCount: cards.length,
      consentCount,
      outCardsHtml: safeOutHtml,
      auditId,
    };
  } finally {
    db.close();
  }
}

export function rotateTeacherTokenCommand({
  teacherId,
  outTokenFile = null,
  disable = false,
  configOverrides = {},
} = {}) {
  const trimmedId = typeof teacherId === 'string' ? teacherId.trim() : '';
  if (!trimmedId) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '必須提供 --teacher-id。', { field: 'teacher-id' });
  }
  const parsedDisable = parseStrictBoolean(disable, false, 'disable');
  const hasOutFile = typeof outTokenFile === 'string' && outTokenFile.trim().length > 0;

  if (parsedDisable && hasOutFile) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '--disable 與 --out-token-file 不可同時使用。');
  }
  if (!parsedDisable && !hasOutFile) {
    throw new ProvisionError('PROVISION_INVALID_ARGS', '必須指定 --out-token-file 或 --disable。');
  }

  const { config, db } = openProvisionContext(configOverrides);
  try {
    const teacher = db.getTeacherById(trimmedId);
    if (!teacher) {
      throw new ProvisionError('PROVISION_INVALID_ARGS', `找不到教師帳號：${trimmedId}`, {
        teacherId: trimmedId,
      });
    }

    const safeOutPath = hasOutFile
      ? assertSafeOutputPath(outTokenFile, { repoRoot: REPO_ROOT, publicDir: config.publicDir })
      : null;

    let rawNewToken = null;
    let newTokenHash = null;
    if (parsedDisable) {
      // 作廢舊權杖雜湊並停用帳號（使用不可重現隨機雜湊避免舊 Bearer 命中）
      newTokenHash = hashToken(`disabled:${crypto.randomBytes(32).toString('hex')}`, config.authPepper);
    } else {
      rawNewToken = generateTeacherToken();
      newTokenHash = hashToken(rawNewToken, config.authPepper);
    }

    let clearedSessions = 0;
    let auditId;
    const tx = db.sqlite.transaction(() => {
      const countRow = db.sqlite
        .prepare('SELECT COUNT(*) AS cnt FROM teacher_auth_sessions WHERE teacher_id = ?')
        .get(teacher.teacherId);
      clearedSessions = countRow ? Number(countRow.cnt) : 0;
      db.sqlite.prepare('DELETE FROM teacher_auth_sessions WHERE teacher_id = ?').run(teacher.teacherId);

      db.sqlite
        .prepare('UPDATE teachers SET token_hash = ?, active = ? WHERE teacher_id = ?')
        .run(newTokenHash, parsedDisable ? 0 : 1, teacher.teacherId);

      auditId = db.insertTeacherAuditLog({
        actorTeacherId: 'cli_provision',
        actorRole: 'cli_provision',
        action: 'CLI_ROTATE_TEACHER_TOKEN',
        classId:
          teacher.allowedClassIds.length === 1 && teacher.allowedClassIds[0] !== '*'
            ? teacher.allowedClassIds[0]
            : null,
        detail: {
          teacherId: teacher.teacherId,
          mode: parsedDisable ? 'disabled' : 'rotated',
          clearedSessions,
        },
      });
    });
    tx();

    if (!parsedDisable && safeOutPath && rawNewToken) {
      writeRestrictedFile(
        safeOutPath,
        renderTeacherTokenHandoff({
          teacherId: teacher.teacherId,
          role: teacher.role,
          allowedClassIds: teacher.allowedClassIds,
          token: rawNewToken,
          generatedAt: formatTaipeiIso(config.now()),
          actionLabel: 'CLI_ROTATE_TEACHER_TOKEN',
        })
      );
    }

    return {
      ok: true,
      command: 'rotate-teacher-token',
      teacherId: teacher.teacherId,
      disabled: parsedDisable,
      clearedSessions,
      outTokenFile: safeOutPath,
      auditId,
    };
  } finally {
    db.close();
  }
}

function inspectRawSamplingEnv(config, env = process.env) {
  if (!config.freeTextRetentionEnabled) {
    return {
      enabled: false,
      valid: true,
      issues: [],
      pubkeyFingerprint: null,
    };
  }

  const issues = [];
  const rawRate = env.SEL_RAW_SAMPLE_RATE ?? '0.10';
  const rate = Number(rawRate);
  if (!Number.isFinite(rate) || rate < RAW_SAMPLE_MIN_RATE || rate > RAW_SAMPLE_MAX_RATE) {
    issues.push(`SEL_RAW_SAMPLE_RATE 超出允許範圍 (${RAW_SAMPLE_MIN_RATE}..${RAW_SAMPLE_MAX_RATE})`);
  }

  const rawTtl = env.SEL_RAW_SAMPLE_TTL_DAYS ?? '30';
  const ttl = Number(rawTtl);
  if (!Number.isInteger(ttl) || ttl < RAW_SAMPLE_MIN_TTL_DAYS || ttl > RAW_SAMPLE_MAX_TTL_DAYS) {
    issues.push(`SEL_RAW_SAMPLE_TTL_DAYS 必須為 ${RAW_SAMPLE_MIN_TTL_DAYS}..${RAW_SAMPLE_MAX_TTL_DAYS} 整數`);
  }

  let pubkeyPem = typeof env.SEL_RAW_EXPORT_PUBKEY_PEM === 'string' ? env.SEL_RAW_EXPORT_PUBKEY_PEM.trim() : '';
  if (!pubkeyPem && typeof env.SEL_RAW_EXPORT_PUBKEY_PATH === 'string' && env.SEL_RAW_EXPORT_PUBKEY_PATH.trim()) {
    const p = path.resolve(env.SEL_RAW_EXPORT_PUBKEY_PATH.trim());
    if (fs.existsSync(p)) {
      pubkeyPem = fs.readFileSync(p, 'utf8').trim();
    } else {
      issues.push('SEL_RAW_EXPORT_PUBKEY_PATH 指向檔案不存在');
    }
  }

  let pubkeyFingerprint = null;
  if (!pubkeyPem) {
    issues.push('FREE_TEXT_RETENTION=true 時必須設定離線公鑰 SEL_RAW_EXPORT_PUBKEY_PEM 或 SEL_RAW_EXPORT_PUBKEY_PATH');
  } else if (/PRIVATE KEY/i.test(pubkeyPem)) {
    issues.push('伺服器端嚴禁存放私鑰，僅允許設定離線研究員公鑰');
  } else {
    try {
      const pubKey = crypto.createPublicKey(pubkeyPem);
      if (pubKey.type !== 'public' || pubKey.asymmetricKeyType !== 'rsa') {
        issues.push('僅接受合法 RSA 公鑰');
      } else if ((pubKey.asymmetricKeyDetails?.modulusLength || 0) < 2048) {
        issues.push('RSA 公鑰長度不可少於 2048-bit');
      } else {
        const spkiDer = pubKey.export({ type: 'spki', format: 'der' });
        pubkeyFingerprint = crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);
      }
    } catch {
      issues.push('離線公鑰 PEM 格式不合法');
    }
  }

  return {
    enabled: true,
    valid: issues.length === 0,
    issues,
    pubkeyFingerprint,
  };
}

export function verifyBootstrapCommand({ configOverrides = {}, env = process.env } = {}) {
  const rawRetentionRequested =
    configOverrides.freeTextRetentionEnabled !== undefined
      ? Boolean(configOverrides.freeTextRetentionEnabled)
      : /^(?:true|1)$/i.test(String(env.FREE_TEXT_RETENTION ?? '').trim());

  const { config, db } = openProvisionContext(
    {
      ...configOverrides,
      freeTextRetentionEnabled: false,
      rawSampleRate: RAW_SAMPLE_DEFAULT_RATE,
      rawSampleTtlDays: RAW_SAMPLE_DEFAULT_TTL_DAYS,
      rawSampleUnits: [...UNITS],
      rawExportPubkeyPem: '',
      rawExportPubkeyPath: '',
    },
    { migrateConsentColumn: false }
  );
  try {
    const safetyRulesLoaded = assertSafetyRulesLoaded();
    const studentCols = db.sqlite.prepare('PRAGMA table_info(students)').all().map((c) => c.name);
    const piiColumnsFound = studentCols.filter((c) => STUDENTS_DISALLOWED_COLUMNS.has(c.toLowerCase()));
    const hasConsentCol = studentCols.includes('parent_sampling_consent');

    const classesRaw = db.sqlite.prepare('SELECT * FROM classes ORDER BY class_code ASC').all();
    const teachersRaw = db.sqlite.prepare('SELECT teacher_id, role, allowed_class_ids_json, active FROM teachers').all();

    const parsedTeachers = teachersRaw.map((t) => {
      let allowed = [];
      try {
        allowed = JSON.parse(t.allowed_class_ids_json || '[]');
      } catch {
        allowed = [];
      }
      return {
        teacherId: t.teacher_id,
        role: t.role,
        allowedClassIds: Array.isArray(allowed) ? allowed : [],
        active: Boolean(t.active),
      };
    });

    const classes = classesRaw.map((c) => {
      const studentCount = db.sqlite
        .prepare('SELECT COUNT(*) AS cnt FROM students WHERE class_id = ?')
        .get(c.id).cnt;
      const consentStudentCount = hasConsentCol
        ? db.sqlite
            .prepare('SELECT COUNT(*) AS cnt FROM students WHERE class_id = ? AND parent_sampling_consent = 1')
            .get(c.id).cnt
        : 0;
      const authorizedTeacherCount = parsedTeachers.filter(
        (t) =>
          t.active &&
          ((t.role === 'research_admin' && t.allowedClassIds.includes('*')) ||
            t.allowedClassIds.includes(c.id))
      ).length;

      return {
        classId: c.id,
        classCode: c.class_code,
        label: c.name,
        mode: c.mode,
        activeUnit: c.active_unit,
        classroomOpen: Boolean(c.classroom_open),
        studentCount,
        consentStudentCount,
        authorizedTeacherCount,
      };
    });

    const auditRows = db.sqlite.prepare('SELECT id, detail_json FROM teacher_audit_logs').all();
    let suspiciousAuditRows = 0;
    for (const row of auditRows) {
      const detail = String(row.detail_json || '');
      if (
        PLAINTEXT_TOKEN_RE.test(detail) ||
        PLAINTEXT_LOGIN_CODE_RE.test(detail) ||
        AUDIT_FORBIDDEN_KEYS_RE.test(detail)
      ) {
        suspiciousAuditRows += 1;
      }
    }

    const rawSampling = inspectRawSamplingEnv(
      { ...config, freeTextRetentionEnabled: rawRetentionRequested },
      env
    );
    const pepperStrong =
      typeof config.authPepper === 'string' &&
      config.authPepper.length >= 16 &&
      config.authPepper !== DEV_DEFAULT_AUTH_PEPPER;

    const ok =
      safetyRulesLoaded === true &&
      piiColumnsFound.length === 0 &&
      suspiciousAuditRows === 0 &&
      rawSampling.valid;

    return {
      ok,
      command: 'verify-bootstrap',
      sqliteDriver: db.driver,
      safetyRulesLoaded,
      configSummary: {
        publicOrigin: config.publicOrigin,
        isHttps: config.isHttps,
        authPepperStrong: pepperStrong,
        authPepperIsDevDefault: config.authPepper === DEV_DEFAULT_AUTH_PEPPER,
        trustProxy: config.trustProxy,
        providerMode: config.providerMode,
        freeTextRetentionEnabled: rawRetentionRequested,
      },
      rawSampling,
      classes,
      teachers: {
        total: parsedTeachers.length,
        active: parsedTeachers.filter((t) => t.active).length,
        researchAdminCount: parsedTeachers.filter((t) => t.active && t.role === 'research_admin').length,
        classTeacherCount: parsedTeachers.filter((t) => t.active && t.role === 'class_teacher').length,
      },
      schemaAudit: {
        studentsColumns: studentCols,
        studentsHasPiiColumns: piiColumnsFound.length > 0,
        piiColumnsFound,
        studentsHasParentSamplingConsent: hasConsentCol,
      },
      auditLogHygiene: {
        totalAuditRows: auditRows.length,
        suspiciousPlaintextRows: suspiciousAuditRows,
        clean: suspiciousAuditRows === 0,
      },
    };
  } finally {
    db.close();
  }
}

const VALUE_FLAGS = new Set([
  'class-id',
  'class-code',
  'label',
  'mode',
  'unit',
  'session-limit-minutes',
  'classroom-open',
  'teacher-id',
  'role',
  'classes',
  'out-token-file',
  'roster-csv',
  'out-cards-html',
  'data-dir',
  'db-path',
]);

const BOOLEAN_FLAGS = new Set(['dry-run', 'disable', 'help']);

export function parseCliArgs(argv) {
  const args = Array.isArray(argv) ? argv : [];
  const subcommand = args[0] && !args[0].startsWith('--') ? args[0] : '';
  const options = {};

  for (let i = subcommand ? 1 : 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith('--')) {
      throw new ProvisionError('PROVISION_INVALID_ARGS', `不支援的位置參數：${token}`);
    }
    const eqIdx = token.indexOf('=');
    const key = eqIdx >= 0 ? token.slice(2, eqIdx) : token.slice(2);
    const inlineVal = eqIdx >= 0 ? token.slice(eqIdx + 1) : undefined;

    if (BOOLEAN_FLAGS.has(key)) {
      options[key] = inlineVal === undefined ? true : parseStrictBoolean(inlineVal, true, key);
      continue;
    }
    if (!VALUE_FLAGS.has(key)) {
      throw new ProvisionError('PROVISION_INVALID_ARGS', `未知參數：--${key}`);
    }
    if (inlineVal !== undefined) {
      options[key] = inlineVal;
    } else {
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new ProvisionError('PROVISION_INVALID_ARGS', `參數 --${key} 缺少數值。`);
      }
      options[key] = next;
      i += 1;
    }
  }

  return { subcommand, options };
}

export function runProvisionCli(argv = process.argv.slice(2), env = process.env) {
  const { subcommand, options } = parseCliArgs(argv);
  if (!subcommand || options.help) {
    throw new ProvisionError(
      'PROVISION_INVALID_ARGS',
      '用法：node scripts/sel-provision.js <create-class|create-teacher|import-roster|rotate-teacher-token|verify-bootstrap> [選項]'
    );
  }

  const configOverrides = {};
  if (options['data-dir']) configOverrides.dataDir = options['data-dir'];
  if (options['db-path']) configOverrides.dbPath = options['db-path'];

  switch (subcommand) {
    case 'create-class':
      return createClassCommand({
        classId: options['class-id'],
        classCode: options['class-code'],
        label: options.label,
        mode: options.mode,
        unit: options.unit,
        sessionLimitMinutes:
          options['session-limit-minutes'] !== undefined
            ? options['session-limit-minutes']
            : LIMITS.SESSION_DEFAULT_MINUTES,
        classroomOpen: options['classroom-open'] ?? false,
        configOverrides,
      });
    case 'create-teacher':
      return createTeacherCommand({
        teacherId: options['teacher-id'],
        role: options.role,
        classes: options.classes,
        outTokenFile: options['out-token-file'],
        configOverrides,
      });
    case 'import-roster':
      return importRosterCommand({
        classId: options['class-id'],
        rosterCsv: options['roster-csv'],
        outCardsHtml: options['out-cards-html'],
        dryRun: options['dry-run'] ?? false,
        configOverrides,
      });
    case 'rotate-teacher-token':
      return rotateTeacherTokenCommand({
        teacherId: options['teacher-id'],
        outTokenFile: options['out-token-file'] ?? null,
        disable: options.disable ?? false,
        configOverrides,
      });
    case 'verify-bootstrap':
      return verifyBootstrapCommand({ configOverrides, env });
    default:
      throw new ProvisionError('PROVISION_INVALID_ARGS', `未知子命令：${subcommand}`);
  }
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  try {
    const result = runProvisionCli(process.argv.slice(2), process.env);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exit(result.ok === false ? 1 : 0);
  } catch (err) {
    const code = err instanceof ProvisionError ? err.code : 'PROVISION_FAILED';
    const message = err instanceof Error ? err.message : '執行失敗。';
    process.stderr.write(`${JSON.stringify({ ok: false, code, message })}\n`);
    process.exit(1);
  }
}
