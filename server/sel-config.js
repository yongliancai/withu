// WithU 兒童 SEL v3 — 兒童版組態載入與統一錯誤工具（M2，預設鎖定 stub 與留存關閉、正式內容包 v1）
// 嚴禁讀取 .env* 或真實 API 金鑰。

import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ERROR_CODES,
  LIMITS,
  RAW_SAMPLE_DEFAULT_RATE,
  RAW_SAMPLE_DEFAULT_TTL_DAYS,
  RAW_SAMPLE_MAX_RATE,
  RAW_SAMPLE_MAX_TTL_DAYS,
  RAW_SAMPLE_MIN_RATE,
  RAW_SAMPLE_MIN_TTL_DAYS,
  RESEARCH_DEF_VERSION,
  TIMEOUTS_MS,
  UNITS,
} from '../shared/sel-contract.js';
import { assertSafetyRulesLoaded } from './sel-safety-rules.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_ERROR_MESSAGES = Object.freeze({
  INVALID_PAYLOAD: '送出的資料格式不正確，請檢查後再試。',
  UNAUTHENTICATED: '請先登入後再繼續。',
  INVALID_CREDENTIALS: '班級代號、登入碼或教師權杖不正確。',
  SESSION_SUPERSEDED: '這個帳號已在其他地方重新登入，請確認後再試。',
  CSRF_REJECTED: '請求來源或格式不符安全規則。',
  FORBIDDEN_ROLE: '目前身分沒有權限執行這項操作。',
  FORBIDDEN_CLASS_SCOPE: '沒有權限存取這個班級的資料。',
  CLASSROOM_CLOSED: '現在不是課堂開放時間，請等老師開放後再開始。',
  SESSION_TIME_EXPIRED: '這次練習時間已經到了，下次課堂可以再開始新的練習。',
  CLASS_MODE_LOCKED: '班級模式由老師固定，學生端無法切換。',
  CLASS_MODE_LOCKED_AFTER_START: '這個班級已經開始使用，無法直接變更模式。',
  SESSION_CRISIS_STOPPED: '這次練習已停止，請告訴老師。',
  CRISIS_CONFIRM_REQUIRED: '請先回答畫面上的確認問題再繼續。',
  ACTIVE_SESSION_EXISTS: '你還有正在進行中的練習，請繼續完成原本的練習。',
  ACTIVE_SESSIONS_EXIST: '目前尚有進行中的練習，請等待結束後再進行這項變更。',
  CONFIG_VERSION_MISMATCH: '題庫設定已更新，請重新整理畫面。',
  INVALID_STEP_TRANSITION: '目前的練習步驟與請求不符，請重新整理畫面。',
  SESSION_NOT_READY_TO_COMPLETE: '目前的練習狀態無法完成結束操作。',
  SESSION_BUSY: '上一筆送出正在處理中，請稍後再試。',
  UNIT3_CUSTOM_SCENARIO_FORBIDDEN: '這個單元必須從題庫選擇題目，不能選擇自訂情境。',
  INVALID_CHARACTER_FOR_MODE: '選擇的角色不符合本班模式設定。',
  INVALID_CONTENT_ITEM: '選擇的情境、題目或選項不在啟用清單內。',
  RATE_LIMITED: '嘗試次數過多，請稍後再試。',
  MODERATION_UNAVAILABLE: '安全檢查服務暫時無法使用，請稍後重試或告知老師。',
  LLM_UNAVAILABLE: '對話服務暫時無法使用，請稍後再試。',
  NOT_FOUND: '找不到此資源。',
});

export class SelError extends Error {
  constructor(code, message, details = {}, httpStatusOverride = null) {
    const spec = ERROR_CODES[code];
    const resolvedCode = spec ? spec.code : code || 'INVALID_PAYLOAD';
    const resolvedStatus =
      httpStatusOverride ?? (spec ? spec.status : resolvedCode === 'NOT_FOUND' ? 404 : 500);
    const resolvedRetryable = spec ? spec.retryable : false;
    const resolvedMessage =
      message || DEFAULT_ERROR_MESSAGES[resolvedCode] || '發生系統錯誤，請稍後再試。';

    super(resolvedMessage);
    this.name = 'SelError';
    this.code = resolvedCode;
    this.httpStatus = resolvedStatus;
    this.retryable = resolvedRetryable;
    this.details = details && typeof details === 'object' ? { ...details } : {};
  }
}

export function formatErrorResponse(err) {
  if (err instanceof SelError) {
    return {
      status: err.httpStatus,
      body: {
        error: {
          code: err.code,
          message: err.message,
          retryable: err.retryable,
          details: err.details,
        },
      },
    };
  }
  return {
    status: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: '系統暫時發生錯誤，請稍後再試。',
        retryable: true,
        details: {},
      },
    },
  };
}

export function formatTaipeiIso(ms = Date.now()) {
  const date = new Date(ms);
  const taipeiMs = date.getTime() + 8 * 60 * 60 * 1000;
  const d = new Date(taipeiMs);
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const yyyy = d.getUTCFullYear();
  const mm = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const hh = pad(d.getUTCHours());
  const mi = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+08:00`;
}

export function makeFullConfigVersion(packConfigVersion, researchDefVersion = RESEARCH_DEF_VERSION) {
  const base = String(packConfigVersion || '').trim();
  const suffix = `+${researchDefVersion}`;
  if (base.endsWith(suffix)) return base;
  return `${base}${suffix}`;
}

function normalizeOrigin(raw) {
  const value = String(raw || 'http://localhost:3100').trim();
  return value.replace(/\/+$/, '');
}

function parseBoolEnv(raw, defaultValue) {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  if (typeof raw === 'boolean') return raw;
  const lower = String(raw).trim().toLowerCase();
  if (lower === 'true' || lower === '1') return true;
  if (lower === 'false' || lower === '0') return false;
  return defaultValue;
}

const DEV_DEFAULT_AUTH_PEPPER = 'withu-sel-v3-local-stub-pepper';
const MIN_AUTH_PEPPER_LENGTH = 16;
const TRUST_PROXY_PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isLocalHttpOrigin(origin) {
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

function isValidTrustProxyToken(token) {
  const lower = token.toLowerCase();
  if (TRUST_PROXY_PRESETS.has(lower)) return true;
  const parts = token.split('/');
  if (parts.length > 2) return false;
  const ipVersion = net.isIP(parts[0]);
  if (ipVersion === 0) return false;
  if (parts.length === 1) return true;
  if (!/^\d+$/.test(parts[1])) return false;
  const prefix = Number(parts[1]);
  return ipVersion === 4 ? prefix >= 0 && prefix <= 32 : prefix >= 0 && prefix <= 128;
}

export function parseTrustProxy(raw) {
  if (raw === undefined || raw === null || raw === '') return false;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 0) {
      throw new Error('INVALID_SEL_TRUST_PROXY: SEL_TRUST_PROXY 數字必須為非負整數。');
    }
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return false;
    const lower = trimmed.toLowerCase();
    if (lower === 'false') return false;
    if (lower === 'true') return true;
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    const tokens = trimmed
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length > 0 && tokens.every(isValidTrustProxyToken)) {
      return trimmed;
    }
  }
  throw new Error('INVALID_SEL_TRUST_PROXY: 不合法的 SEL_TRUST_PROXY 設定。');
}

function resolveAuthPepper(rawPepper, publicOrigin) {
  const trimmed =
    rawPepper === undefined || rawPepper === null ? '' : String(rawPepper).trim();
  const localHttp = isLocalHttpOrigin(publicOrigin);

  if (!localHttp) {
    if (
      !trimmed ||
      trimmed === DEV_DEFAULT_AUTH_PEPPER ||
      trimmed.length < MIN_AUTH_PEPPER_LENGTH
    ) {
      throw new Error(
        `MISSING_OR_WEAK_SEL_AUTH_PEPPER: 非本機 HTTP 或 HTTPS 環境（${publicOrigin}）必須設定至少 ${MIN_AUTH_PEPPER_LENGTH} 字元且非預設值之 SEL_AUTH_PEPPER。`
      );
    }
    return trimmed;
  }

  if (trimmed && trimmed.length < MIN_AUTH_PEPPER_LENGTH) {
    throw new Error(
      `WEAK_SEL_AUTH_PEPPER: SEL_AUTH_PEPPER 長度不可少於 ${MIN_AUTH_PEPPER_LENGTH} 字元。`
    );
  }
  return trimmed || DEV_DEFAULT_AUTH_PEPPER;
}

function parseRawSampleRate(raw) {
  if (raw === undefined || raw === null || raw === '') return RAW_SAMPLE_DEFAULT_RATE;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < RAW_SAMPLE_MIN_RATE || num > RAW_SAMPLE_MAX_RATE) {
    throw new Error(
      `INVALID_SEL_RAW_SAMPLE_RATE: SEL_RAW_SAMPLE_RATE 必須介於 ${RAW_SAMPLE_MIN_RATE} 與 ${RAW_SAMPLE_MAX_RATE} 之間。`
    );
  }
  return num;
}

function parseRawSampleTtlDays(raw) {
  if (raw === undefined || raw === null || raw === '') return RAW_SAMPLE_DEFAULT_TTL_DAYS;
  const num = Number(raw);
  if (
    !Number.isInteger(num) ||
    num < RAW_SAMPLE_MIN_TTL_DAYS ||
    num > RAW_SAMPLE_MAX_TTL_DAYS
  ) {
    throw new Error(
      `INVALID_SEL_RAW_SAMPLE_TTL_DAYS: SEL_RAW_SAMPLE_TTL_DAYS 必須為 ${RAW_SAMPLE_MIN_TTL_DAYS}～${RAW_SAMPLE_MAX_TTL_DAYS} 之整數（禁止 0 或無限期）。`
    );
  }
  return num;
}

function parseRawSampleUnits(raw) {
  if (raw === undefined || raw === null || raw === '') return Object.freeze([...UNITS]);
  const tokens = Array.isArray(raw)
    ? raw
    : String(raw)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  if (tokens.length === 0) {
    throw new Error('INVALID_SEL_RAW_SAMPLE_UNITS: SEL_RAW_SAMPLE_UNITS 不可為空。');
  }
  const units = [];
  const seen = new Set();
  for (const t of tokens) {
    const n = Number(t);
    if (!Number.isInteger(n) || !UNITS.includes(n)) {
      throw new Error('INVALID_SEL_RAW_SAMPLE_UNITS: SEL_RAW_SAMPLE_UNITS 僅允許 1..4 整數。');
    }
    if (!seen.has(n)) {
      seen.add(n);
      units.push(n);
    }
  }
  return Object.freeze(units);
}

function resolveRawExportPubkey({ rawPem, rawPath, freeTextRetentionEnabled }) {
  let pemText = '';
  if (typeof rawPem === 'string' && rawPem.trim()) {
    pemText = rawPem.replace(/\\n/g, '\n').trim();
  } else if (typeof rawPath === 'string' && rawPath.trim()) {
    const resolved = path.resolve(rawPath.trim());
    if (!fs.existsSync(resolved)) {
      throw new Error('MISSING_SEL_RAW_EXPORT_PUBKEY: 指定的 SEL_RAW_EXPORT_PUBKEY_PATH 檔案不存在。');
    }
    pemText = fs.readFileSync(resolved, 'utf8').trim();
  }

  if (!pemText) {
    if (freeTextRetentionEnabled) {
      throw new Error(
        'MISSING_SEL_RAW_EXPORT_PUBKEY: 啟用 FREE_TEXT_RETENTION=true 時必須設定合法 RSA-OAEP (>=2048-bit) 公鑰。'
      );
    }
    return { pem: null, fingerprint: null };
  }

  if (/PRIVATE KEY/i.test(pemText)) {
    throw new Error(
      'INVALID_SEL_RAW_EXPORT_PUBKEY: 伺服器端嚴禁存放私鑰，僅允許設定離線研究員公鑰。'
    );
  }

  let keyObj;
  try {
    keyObj = crypto.createPublicKey(pemText);
  } catch {
    throw new Error('INVALID_SEL_RAW_EXPORT_PUBKEY: 公鑰 PEM 格式不合法。');
  }

  if (keyObj.type !== 'public' || keyObj.asymmetricKeyType !== 'rsa') {
    throw new Error('INVALID_SEL_RAW_EXPORT_PUBKEY: 僅接受合法 RSA 公鑰。');
  }

  const modulusLength = keyObj.asymmetricKeyDetails?.modulusLength ?? 0;
  if (modulusLength < 2048) {
    throw new Error(
      `WEAK_SEL_RAW_EXPORT_PUBKEY: RSA 公鑰長度至少須 2048-bit（目前 ${modulusLength}-bit）。`
    );
  }

  const spkiDer = keyObj.export({ type: 'spki', format: 'der' });
  const normalizedPem = keyObj.export({ type: 'spki', format: 'pem' }).toString('utf8');
  const fingerprint = crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);

  return { pem: normalizedPem, fingerprint };
}

export function loadSelConfig(overrides = {}) {
  // 啟動強制驗證唯讀安全規則模組
  assertSafetyRulesLoaded();

  const port = Number(overrides.port ?? process.env.SEL_PORT ?? 3100);
  const dataDir = overrides.dataDir ?? process.env.SEL_DATA_DIR ?? path.join(REPO_ROOT, 'data', 'sel');
  const publicOrigin = normalizeOrigin(
    overrides.publicOrigin ?? process.env.SEL_PUBLIC_ORIGIN ?? `http://localhost:${port}`
  );

  // M2 預設仍強制 stub 與不留存自由文字
  const rawProviderMode = overrides.providerMode ?? process.env.PROVIDER_MODE ?? 'stub';
  const providerMode = rawProviderMode === 'openai' ? 'openai' : 'stub';

  const freeTextRetentionEnabled = parseBoolEnv(
    overrides.freeTextRetentionEnabled ?? process.env.FREE_TEXT_RETENTION,
    false
  );

  const rawSampleRate = parseRawSampleRate(
    overrides.rawSampleRate !== undefined ? overrides.rawSampleRate : process.env.SEL_RAW_SAMPLE_RATE
  );
  const rawSampleTtlDays = parseRawSampleTtlDays(
    overrides.rawSampleTtlDays !== undefined
      ? overrides.rawSampleTtlDays
      : process.env.SEL_RAW_SAMPLE_TTL_DAYS
  );
  const rawSampleUnits = parseRawSampleUnits(
    overrides.rawSampleUnits !== undefined
      ? overrides.rawSampleUnits
      : process.env.SEL_RAW_SAMPLE_UNITS
  );
  const resolvedPubkey = resolveRawExportPubkey({
    rawPem:
      overrides.rawExportPubkeyPem !== undefined
        ? overrides.rawExportPubkeyPem
        : process.env.SEL_RAW_EXPORT_PUBKEY_PEM,
    rawPath:
      overrides.rawExportPubkeyPath !== undefined
        ? overrides.rawExportPubkeyPath
        : process.env.SEL_RAW_EXPORT_PUBKEY_PATH,
    freeTextRetentionEnabled,
  });

  const authPepper = resolveAuthPepper(
    overrides.authPepper !== undefined ? overrides.authPepper : process.env.SEL_AUTH_PEPPER,
    publicOrigin
  );

  const trustProxy = parseTrustProxy(
    overrides.trustProxy !== undefined ? overrides.trustProxy : process.env.SEL_TRUST_PROXY
  );

  const teacherIpsRaw = overrides.teacherIps ?? process.env.TEACHER_IPS ?? '';
  const teacherIps = Array.isArray(teacherIpsRaw)
    ? teacherIpsRaw.map((s) => String(s).trim()).filter(Boolean)
    : String(teacherIpsRaw)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

  const timeouts = Object.freeze({
    moderationMs: Number(overrides.timeouts?.moderationMs ?? TIMEOUTS_MS.MODERATION),
    classifyMs: Number(overrides.timeouts?.classifyMs ?? TIMEOUTS_MS.CLASSIFY),
    llmMs: Number(overrides.timeouts?.llmMs ?? TIMEOUTS_MS.LLM),
    maxRetries: TIMEOUTS_MS.MAX_RETRIES,
  });

  const limits = Object.freeze({
    ...LIMITS,
    ...(overrides.limits || {}),
  });

  const now = typeof overrides.now === 'function' ? overrides.now : () => Date.now();
  const envPackPath = process.env.SEL_CONTENT_PACK_PATH?.trim() || null;

  return Object.freeze({
    port,
    dataDir,
    dbPath: overrides.dbPath ?? null,
    publicOrigin,
    isHttps: publicOrigin.startsWith('https://'),
    providerMode,
    freeTextRetentionEnabled,
    rawSampleRate,
    rawSampleTtlDays,
    rawSampleUnits,
    rawExportPubkeyPem: resolvedPubkey.pem,
    rawExportPubkeyFingerprint: resolvedPubkey.fingerprint,
    pubkeyFingerprint: resolvedPubkey.fingerprint,
    authPepper,
    trustProxy,
    teacherIps: Object.freeze(teacherIps),
    timeouts,
    limits,
    contentPackPath:
      overrides.contentPackPath ??
      envPackPath ??
      path.join(REPO_ROOT, 'config', 'sel-content-pack.v1.json'),
    publicDir: overrides.publicDir ?? path.join(REPO_ROOT, 'public', 'sel'),
    sweepIntervalMs: Number(overrides.sweepIntervalMs ?? 30_000),
    retentionPurgeIntervalMs: Number(overrides.retentionPurgeIntervalMs ?? 6 * 60 * 60 * 1000),
    now,
  });
}

export { assertSafetyRulesLoaded };
