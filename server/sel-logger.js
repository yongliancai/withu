// WithU 兒童 SEL v3 — 白名單結構化系統日誌（必修 4④＋裁決 A）
// 嚴禁記錄學生原文、AI 改述、教師自由文字、loginCode/newLoginCode 明文、req.body 或供應商原始錯誤文字。

import crypto from 'node:crypto';
import { STEP_IDS, UNITS } from '../shared/sel-contract.js';
import { formatTaipeiIso } from './sel-config.js';

const ALLOWED_LEVELS = new Set(['info', 'warn', 'error']);
const ALLOWED_SOURCES = new Set([
  'http',
  'auth',
  'security',
  'safety',
  'provider',
  'classifier',
  'engine',
  'student',
  'teacher',
  'db',
  'retention_purge',
  'system',
]);
const ALLOWED_UNITS = new Set(UNITS);
const ALLOWED_STEPS = new Set(STEP_IDS);
const ALLOWED_SQLITE_DRIVERS = new Set(['better-sqlite3', 'node:sqlite']);
const SAFE_CODE_RE = /^[A-Z0-9_]{1,64}$/;
const SAFE_ROUTE_RE = /^\/[a-zA-Z0-9/_:-]{0,120}$/;

function sanitizeLevel(level) {
  return ALLOWED_LEVELS.has(level) ? level : 'info';
}

function sanitizeSource(source) {
  return ALLOWED_SOURCES.has(source) ? source : 'system';
}

function sanitizeErrorCode(code) {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  return SAFE_CODE_RE.test(trimmed) ? trimmed : null;
}

function sanitizeHttpStatus(status) {
  if (typeof status !== 'number' || !Number.isInteger(status)) return null;
  if (status < 100 || status > 599) return null;
  return status;
}

function sanitizeRoutePattern(route) {
  if (typeof route !== 'string') return null;
  const clean = route.split('?')[0].trim();
  return SAFE_ROUTE_RE.test(clean) ? clean : null;
}

function sanitizeUnit(unit) {
  const n = Number(unit);
  return ALLOWED_UNITS.has(n) ? n : null;
}

function sanitizeStepId(stepId) {
  return typeof stepId === 'string' && ALLOWED_STEPS.has(stepId) ? stepId : null;
}

function sanitizeLatencyMs(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms);
}

function sanitizeSqliteDriver(driver) {
  return typeof driver === 'string' && ALLOWED_SQLITE_DRIVERS.has(driver) ? driver : null;
}

function sanitizePurgedCount(count) {
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return null;
  return count;
}

export function createSelLogger({ db = null, stream = process.stdout, silent = false, now = () => Date.now() } = {}) {
  function log(entry = {}) {
    const sqliteDriver = sanitizeSqliteDriver(entry.sqliteDriver);
    const purgedCount = sanitizePurgedCount(entry.purgedCount);
    const record = {
      eventId: `evt_${crypto.randomUUID()}`,
      level: sanitizeLevel(entry.level),
      source: sanitizeSource(entry.source),
      errorCode: sanitizeErrorCode(entry.errorCode),
      httpStatus: sanitizeHttpStatus(entry.httpStatus),
      routePattern: sanitizeRoutePattern(entry.routePattern),
      unit: sanitizeUnit(entry.unit),
      stepId: sanitizeStepId(entry.stepId),
      latencyMs: sanitizeLatencyMs(entry.latencyMs),
      ...(sqliteDriver ? { sqliteDriver } : {}),
      ...(purgedCount !== null ? { purgedCount } : {}),
      timestamp: formatTaipeiIso(now()),
    };

    if (db && typeof db.insertSystemLog === 'function') {
      try {
        db.insertSystemLog(record);
      } catch {
        // 避免日誌寫入失敗導致未處理例外或外洩敏感堆疊
      }
    }

    if (!silent && stream && typeof stream.write === 'function') {
      try {
        stream.write(`${JSON.stringify(record)}\n`);
      } catch {
        // 忽略輸出串流錯誤
      }
    }

    return record;
  }

  return Object.freeze({
    log,
    info(entry) {
      return log({ ...entry, level: 'info' });
    },
    warn(entry) {
      return log({ ...entry, level: 'warn' });
    },
    error(entry) {
      return log({ ...entry, level: 'error' });
    },
  });
}
