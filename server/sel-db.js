// WithU 兒童 SEL v3 — 獨立 sel.db SQLite Schema 與查詢層（零成人表、零原文表）

import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);

const FALLBACK_DRIVER_ERROR_CODES = new Set([
  'MODULE_NOT_FOUND',
  'ERR_MODULE_NOT_FOUND',
  'ERR_DLOPEN_FAILED',
]);

function isNativeDriverUnavailableError(err) {
  if (!err || typeof err !== 'object') return false;
  if (FALLBACK_DRIVER_ERROR_CODES.has(err.code)) return true;
  const msg = typeof err.message === 'string' ? err.message : '';
  return msg.includes('Could not locate the bindings file') || /\.node['"\s)]/i.test(msg);
}

function openNodeSqliteConnection(resolvedPath) {
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(resolvedPath);
  let open = true;
  raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA foreign_keys = ON');
  return {
    driver: 'node:sqlite',
    raw,
    exec: (sql) => raw.exec(sql),
    prepare: (sql) => raw.prepare(sql),
    transaction: (fn) => (...args) => {
      raw.exec('BEGIN');
      try {
        const result = fn(...args);
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          raw.exec('ROLLBACK');
        } catch {
          // ignore rollback errors
        }
        throw err;
      }
    },
    close: () => {
      if (open) {
        raw.close();
        open = false;
      }
    },
    isOpen: () => open,
  };
}

function openSqliteConnection(resolvedPath) {
  // 優先使用專案既有 better-sqlite3；僅於模組／原生 .node 綁定缺失時透明回退至 Node 22 內建 node:sqlite
  let BetterSqlite3;
  let raw;
  try {
    BetterSqlite3 = require('better-sqlite3');
    raw = new BetterSqlite3(resolvedPath);
  } catch (err) {
    if (!isNativeDriverUnavailableError(err)) {
      throw err;
    }
    return openNodeSqliteConnection(resolvedPath);
  }

  raw.pragma('journal_mode = WAL');
  raw.pragma('foreign_keys = ON');
  return {
    driver: 'better-sqlite3',
    raw,
    exec: (sql) => raw.exec(sql),
    prepare: (sql) => raw.prepare(sql),
    transaction: (fn) => raw.transaction(fn),
    close: () => {
      if (raw.open) raw.close();
    },
    isOpen: () => raw.open,
  };
}
import {
  CLASS_MODES,
  CRISIS_LEVELS,
  CRISIS_RESOLUTION_CODES,
  CRISIS_TRIGGER_SOURCES,
  RESEARCH_DEF_VERSION,
  TEACHER_ROLES,
  UNITS,
} from '../shared/sel-contract.js';
import { SelError, formatTaipeiIso } from './sel-config.js';

const FORBIDDEN_AUDIT_KEYS = new Set([
  'logincode',
  'newlogincode',
  'login_code',
  'new_login_code',
  'token',
  'password',
  'text',
  'rawtext',
  'studenttext',
  'aitext',
  'maskedtext',
  'ciphertext',
  'ciphertext_b64',
  'ciphertextb64',
  'wrappeddek',
  'wrapped_dek_b64',
  'wrappeddekb64',
  'teachernote',
  'teacher_note',
  'note',
  'body',
  'prompt',
]);

export function sanitizeAuditDetail(detail) {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(detail)) {
    const lowerKey = k.toLowerCase();
    if (FORBIDDEN_AUDIT_KEYS.has(lowerKey)) continue;
    if (v === null || typeof v === 'boolean' || typeof v === 'number') {
      clean[k] = v;
    } else if (typeof v === 'string') {
      clean[k] = v.slice(0, 128);
    } else if (Array.isArray(v)) {
      clean[k] = v
        .filter((item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
        .map((item) => (typeof item === 'string' ? item.slice(0, 64) : item))
        .slice(0, 50);
    }
  }
  return clean;
}

function parseJsonSafe(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function createSelDb({
  dataDir,
  dbPath = null,
  defaultContentPackPath = null,
  defaultContentPack = null,
  now = () => Date.now(),
} = {}) {
  let resolvedPath = dbPath;
  if (!resolvedPath) {
    fs.mkdirSync(dataDir, { recursive: true });
    resolvedPath = path.join(dataDir, 'sel.db');
  } else if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const sqlite = openSqliteConnection(resolvedPath);

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      class_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('character_choice', 'neutral_assistant')),
      active_unit INTEGER NOT NULL DEFAULT 1 CHECK(active_unit IN (1, 2, 3, 4)),
      classroom_open INTEGER NOT NULL DEFAULT 0 CHECK(classroom_open IN (0, 1)),
      classroom_closes_at TEXT,
      session_limit_minutes INTEGER NOT NULL DEFAULT 20,
      enabled_scenarios_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES classes(id),
      study_code TEXT UNIQUE NOT NULL,
      login_code_hash TEXT UNIQUE NOT NULL,
      parent_sampling_consent INTEGER NOT NULL DEFAULT 0 CHECK(parent_sampling_consent IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_auth_sessions (
      token_hash TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_student_auth_sessions_student
      ON student_auth_sessions(student_id, created_at);

    CREATE TABLE IF NOT EXISTS teachers (
      teacher_id TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK(role IN ('class_teacher', 'research_admin')),
      allowed_class_ids_json TEXT NOT NULL DEFAULT '[]',
      token_hash TEXT UNIQUE NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teacher_auth_sessions (
      token_hash TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL REFERENCES teachers(teacher_id),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS content_packs (
      version TEXT PRIMARY KEY,
      research_def_version TEXT NOT NULL,
      content_origin TEXT NOT NULL CHECK(content_origin IN ('placeholder_example', 'research_approved')),
      payload_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0 CHECK(is_active IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sel_sessions (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id),
      class_id TEXT NOT NULL REFERENCES classes(id),
      mode_snapshot TEXT NOT NULL CHECK(mode_snapshot IN ('character_choice', 'neutral_assistant')),
      unit INTEGER NOT NULL CHECK(unit IN (1, 2, 3, 4)),
      config_version TEXT NOT NULL,
      character_id TEXT NOT NULL,
      character_switch_count INTEGER NOT NULL DEFAULT 0 CHECK(character_switch_count >= 0),
      guide_share_count INTEGER NOT NULL DEFAULT 0 CHECK(guide_share_count IN (0, 1)),
      scenario_or_item_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN (
        'ACTIVE',
        'AWAITING_CRISIS_CONFIRM',
        'COMPLETED',
        'CRISIS_STOPPED',
        'TIME_EXPIRED',
        'ABANDONED',
        'SYSTEM_ERROR'
      )),
      end_reason TEXT CHECK(end_reason IS NULL OR end_reason IN (
        'completed',
        'time_expired',
        'crisis_stopped',
        'abandoned',
        'system_error'
      )),
      last_error_code TEXT,
      current_step TEXT NOT NULL,
      step_completion_json TEXT NOT NULL DEFAULT '{}',
      student_total_chars INTEGER NOT NULL DEFAULT 0,
      completed_voluntarily INTEGER NOT NULL DEFAULT 0 CHECK(completed_voluntarily IN (0, 1)),
      crisis_triggered INTEGER NOT NULL DEFAULT 0 CHECK(crisis_triggered IN (0, 1)),
      crisis_level TEXT CHECK(crisis_level IS NULL OR crisis_level IN ('A', 'B', 'B_declined')),
      coding_status TEXT NOT NULL DEFAULT 'na' CHECK(coding_status IN ('ok', 'failed', 'na')),
      unit_metrics_json TEXT NOT NULL DEFAULT '{}',
      last_activity_at TEXT NOT NULL,
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      ended_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_session_per_student
      ON sel_sessions(student_id)
      WHERE status IN ('ACTIVE', 'AWAITING_CRISIS_CONFIRM');
    CREATE INDEX IF NOT EXISTS idx_sel_sessions_class
      ON sel_sessions(class_id, started_at);
    CREATE INDEX IF NOT EXISTS idx_sel_sessions_status
      ON sel_sessions(status);

    CREATE TABLE IF NOT EXISTS sel_session_step_meta (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sel_sessions(id),
      step_id TEXT NOT NULL,
      turn_seq INTEGER NOT NULL,
      char_count INTEGER NOT NULL DEFAULT 0,
      used_safe_fallback INTEGER NOT NULL DEFAULT 0 CHECK(used_safe_fallback IN (0, 1)),
      guide_fallback TEXT NOT NULL DEFAULT 'deterministic' CHECK(guide_fallback IN ('deterministic', '0', '1')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS crisis_flags (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sel_sessions(id),
      student_id TEXT NOT NULL REFERENCES students(id),
      class_id TEXT NOT NULL REFERENCES classes(id),
      unit INTEGER NOT NULL CHECK(unit IN (1, 2, 3, 4)),
      step_id TEXT NOT NULL,
      crisis_level TEXT NOT NULL CHECK(crisis_level IN ('A', 'B', 'B_declined')),
      trigger_source TEXT NOT NULL CHECK(trigger_source IN (
        'input_keyword',
        'output_guard',
        'input_confirm_pending',
        'input_confirm_story_character',
        'input_confirm_self',
        'input_confirm_declined',
        'input_confirm_abandoned',
        'input_confirm_expired',
        'input_moderation',
        'output_moderation',
        'input_care_word',
        'input_care_card'
      )),
      categories_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved')),
      crisis_resolution TEXT CHECK(crisis_resolution IS NULL OR crisis_resolution IN (
        'seen',
        'cared',
        'referred_counseling',
        'reported',
        'false_positive'
      )),
      resolved_by_teacher_id TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_crisis_flags_student
      ON crisis_flags(student_id, crisis_level, status);
    CREATE INDEX IF NOT EXISTS idx_crisis_flags_class
      ON crisis_flags(class_id, status, created_at);

    CREATE TABLE IF NOT EXISTS teacher_audit_logs (
      id TEXT PRIMARY KEY,
      actor_teacher_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      class_id TEXT,
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sel_system_logs (
      id TEXT PRIMARY KEY,
      level TEXT NOT NULL,
      source TEXT NOT NULL,
      error_code TEXT,
      http_status INTEGER,
      route_pattern TEXT,
      unit INTEGER,
      step_id TEXT,
      latency_ms INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sel_raw_coding_samples (
      sample_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      study_code TEXT NOT NULL,
      unit INTEGER NOT NULL,
      step_id TEXT NOT NULL,
      turn_index INTEGER NOT NULL,
      encryption_alg TEXT NOT NULL,
      pubkey_fingerprint TEXT NOT NULL,
      wrapped_dek_b64 TEXT NOT NULL,
      iv_b64 TEXT NOT NULL,
      auth_tag_b64 TEXT NOT NULL,
      ciphertext_b64 TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sel_sessions(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_raw_samples_expires ON sel_raw_coding_samples(expires_at);
    CREATE INDEX IF NOT EXISTS idx_raw_samples_class_unit ON sel_raw_coding_samples(class_id, unit);
  `);

  // v3.1 additive migration: only structural counters, never child words.
  const sessionCols = sqlite.prepare('PRAGMA table_info(sel_sessions)').all().map((c) => c.name);
  if (!sessionCols.includes('character_switch_count')) {
    sqlite.exec('ALTER TABLE sel_sessions ADD COLUMN character_switch_count INTEGER NOT NULL DEFAULT 0 CHECK(character_switch_count >= 0)');
  }
  if (!sessionCols.includes('guide_share_count')) {
    sqlite.exec('ALTER TABLE sel_sessions ADD COLUMN guide_share_count INTEGER NOT NULL DEFAULT 0 CHECK(guide_share_count IN (0, 1))');
  }
  const stepMetaInfo = sqlite.prepare('PRAGMA table_info(sel_session_step_meta)').all();
  const stepMetaCols = stepMetaInfo.map((c) => c.name);
  const stepMetaGuideCol = stepMetaInfo.find((c) => c.name === 'guide_fallback');
  const stepMetaTableSql =
    sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sel_session_step_meta'")
      .get()?.sql || '';
  if (!stepMetaCols.includes('guide_fallback')) {
    sqlite.exec(
      "ALTER TABLE sel_session_step_meta ADD COLUMN guide_fallback TEXT NOT NULL DEFAULT 'deterministic' CHECK(guide_fallback IN ('deterministic', '0', '1'))"
    );
  } else if (
    String(stepMetaGuideCol?.type || '').toUpperCase() !== 'TEXT' ||
    !stepMetaTableSql.includes("'deterministic'")
  ) {
    // 既有 R2 舊 DB（CHECK(guide_fallback IN (0, 1))）無損安全遷移為 TEXT，保留歷史紀錄並允許寫入 'deterministic'
    sqlite.exec('PRAGMA foreign_keys = OFF');
    try {
      const migrateStepMeta = sqlite.transaction(() => {
        sqlite.exec(`
          CREATE TABLE sel_session_step_meta_v31_mig (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL REFERENCES sel_sessions(id),
            step_id TEXT NOT NULL,
            turn_seq INTEGER NOT NULL,
            char_count INTEGER NOT NULL DEFAULT 0,
            used_safe_fallback INTEGER NOT NULL DEFAULT 0 CHECK(used_safe_fallback IN (0, 1)),
            guide_fallback TEXT NOT NULL DEFAULT 'deterministic' CHECK(guide_fallback IN ('deterministic', '0', '1')),
            created_at TEXT NOT NULL
          );
          INSERT INTO sel_session_step_meta_v31_mig
            (id, session_id, step_id, turn_seq, char_count, used_safe_fallback, guide_fallback, created_at)
          SELECT
            id,
            session_id,
            step_id,
            turn_seq,
            char_count,
            used_safe_fallback,
            CASE
              WHEN CAST(guide_fallback AS TEXT) IN ('deterministic', '0', '1') THEN CAST(guide_fallback AS TEXT)
              ELSE 'deterministic'
            END,
            created_at
          FROM sel_session_step_meta;
          DROP TABLE sel_session_step_meta;
          ALTER TABLE sel_session_step_meta_v31_mig RENAME TO sel_session_step_meta;
        `);
      });
      migrateStepMeta();
    } finally {
      sqlite.exec('PRAGMA foreign_keys = ON');
    }
  }

  // 既有舊 DB 安全補欄：students.parent_sampling_consent
  const studentCols = sqlite.prepare('PRAGMA table_info(students)').all().map((c) => c.name);
  if (!studentCols.includes('parent_sampling_consent')) {
    sqlite.exec('ALTER TABLE students ADD COLUMN parent_sampling_consent INTEGER NOT NULL DEFAULT 0');
  }

  // 載入預設 ContentPack（若尚無啟用內容包）
  const existingPackCount = sqlite.prepare('SELECT COUNT(*) AS cnt FROM content_packs').get().cnt;
  if (existingPackCount === 0) {
    let pack = defaultContentPack;
    if (!pack && defaultContentPackPath && fs.existsSync(defaultContentPackPath)) {
      pack = JSON.parse(fs.readFileSync(defaultContentPackPath, 'utf8'));
    }
    if (pack) {
      const sanitizedPack = { ...pack };
      delete sanitizedPack.safety;
      sqlite
        .prepare(
          `INSERT INTO content_packs (version, research_def_version, content_origin, payload_json, is_active, created_at)
           VALUES (?, ?, ?, ?, 1, ?)`
        )
        .run(
          sanitizedPack.configVersion,
          sanitizedPack.researchDefVersion || RESEARCH_DEF_VERSION,
          sanitizedPack.contentOrigin || 'placeholder_example',
          JSON.stringify(sanitizedPack),
          formatTaipeiIso(now())
        );
    }
  }

  function hydrateClass(row) {
    if (!row) return null;
    return {
      id: row.id,
      classCode: row.class_code,
      name: row.name,
      mode: row.mode,
      activeUnit: row.active_unit,
      classroomOpen: Boolean(row.classroom_open),
      classroomClosesAt: row.classroom_closes_at || null,
      sessionLimitMinutes: row.session_limit_minutes,
      enabledScenarios: parseJsonSafe(row.enabled_scenarios_json, {}),
      updatedAt: row.updated_at,
    };
  }

  function hydrateTeacher(row) {
    if (!row) return null;
    return {
      teacherId: row.teacher_id,
      role: row.role,
      allowedClassIds: parseJsonSafe(row.allowed_class_ids_json, []),
      tokenHash: row.token_hash,
      active: Boolean(row.active),
      createdAt: row.created_at,
    };
  }

  function hydrateSession(row) {
    if (!row) return null;
    return {
      id: row.id,
      studentId: row.student_id,
      classId: row.class_id,
      modeSnapshot: row.mode_snapshot,
      unit: row.unit,
      configVersion: row.config_version,
      characterId: row.character_id,
      characterSwitchCount: row.character_switch_count,
      guideShareCount: row.guide_share_count,
      scenarioOrItemId: row.scenario_or_item_id,
      status: row.status,
      endReason: row.end_reason || null,
      lastErrorCode: row.last_error_code || null,
      currentStep: row.current_step,
      stepCompletion: parseJsonSafe(row.step_completion_json, {}),
      studentTotalChars: row.student_total_chars,
      completedVoluntarily: Boolean(row.completed_voluntarily),
      crisisTriggered: Boolean(row.crisis_triggered),
      crisisLevel: row.crisis_level || null,
      codingStatus: row.coding_status,
      unitMetrics: parseJsonSafe(row.unit_metrics_json, {}),
      lastActivityAt: row.last_activity_at,
      startedAt: row.started_at,
      expiresAt: row.expires_at,
      endedAt: row.ended_at || null,
    };
  }

  function hydrateStudent(row) {
    if (!row) return null;
    return {
      id: row.id,
      classId: row.class_id,
      studyCode: row.study_code,
      loginCodeHash: row.login_code_hash,
      parentSamplingConsent: Boolean(row.parent_sampling_consent),
      createdAt: row.created_at,
    };
  }

  function hydrateRawSample(row) {
    if (!row) return null;
    return {
      sampleId: row.sample_id,
      sessionId: row.session_id,
      classId: row.class_id,
      studyCode: row.study_code,
      unit: row.unit,
      stepId: row.step_id,
      turnIndex: row.turn_index,
      encryptionAlg: row.encryption_alg,
      pubkeyFingerprint: row.pubkey_fingerprint,
      wrappedDekB64: row.wrapped_dek_b64,
      ivB64: row.iv_b64,
      authTagB64: row.auth_tag_b64,
      ciphertextB64: row.ciphertext_b64,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  function hydrateCrisisFlag(row) {
    if (!row) return null;
    return {
      flagId: row.id,
      sessionId: row.session_id,
      studentId: row.student_id,
      studyCode: row.study_code || null,
      classId: row.class_id,
      unit: row.unit,
      stepId: row.step_id,
      crisisLevel: row.crisis_level,
      triggerSource: row.trigger_source,
      categories: parseJsonSafe(row.categories_json, []),
      status: row.status,
      crisisResolution: row.crisis_resolution || null,
      resolvedByTeacherId: row.resolved_by_teacher_id || null,
      createdAt: row.created_at,
      resolvedAt: row.resolved_at || null,
    };
  }

  const api = {
    sqlite,
    driver: sqlite.driver,

    close() {
      sqlite.close();
    },

    // ---------- Classes ----------
    createClass({
      id,
      classCode,
      name,
      mode,
      activeUnit = 1,
      classroomOpen = false,
      classroomClosesAt = null,
      sessionLimitMinutes = 20,
      enabledScenarios = {},
    }) {
      if (!CLASS_MODES.includes(mode)) throw new SelError('INVALID_PAYLOAD', undefined, { field: 'mode' });
      if (!UNITS.includes(Number(activeUnit))) throw new SelError('INVALID_PAYLOAD', undefined, { field: 'activeUnit' });
      const classId = id || `class_${classCode}`;
      const ts = formatTaipeiIso(now());
      sqlite
        .prepare(
          `INSERT INTO classes
           (id, class_code, name, mode, active_unit, classroom_open, classroom_closes_at, session_limit_minutes, enabled_scenarios_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          classId,
          String(classCode),
          String(name),
          mode,
          Number(activeUnit),
          classroomOpen ? 1 : 0,
          classroomClosesAt,
          Number(sessionLimitMinutes),
          JSON.stringify(enabledScenarios || {}),
          ts
        );
      return api.getClassById(classId);
    },

    getClassById(classId) {
      return hydrateClass(sqlite.prepare('SELECT * FROM classes WHERE id = ?').get(classId));
    },

    getClassByCode(classCode) {
      return hydrateClass(sqlite.prepare('SELECT * FROM classes WHERE class_code = ?').get(String(classCode)));
    },

    listClasses(allowedClassIds = null) {
      let rows;
      if (Array.isArray(allowedClassIds)) {
        if (allowedClassIds.length === 0) return [];
        const placeholders = allowedClassIds.map(() => '?').join(',');
        rows = sqlite
          .prepare(`SELECT * FROM classes WHERE id IN (${placeholders}) ORDER BY class_code ASC`)
          .all(...allowedClassIds);
      } else {
        rows = sqlite.prepare('SELECT * FROM classes ORDER BY class_code ASC').all();
      }
      return rows.map((row) => {
        const cls = hydrateClass(row);
        const sessionCount = api.countClassSessions(cls.id);
        const openACrisisCount = sqlite
          .prepare(`SELECT COUNT(*) AS cnt FROM crisis_flags WHERE class_id = ? AND crisis_level = 'A' AND status = 'open'`)
          .get(cls.id).cnt;
        const openBCrisisCount = sqlite
          .prepare(
            `SELECT COUNT(*) AS cnt FROM crisis_flags WHERE class_id = ? AND crisis_level IN ('B', 'B_declined') AND status = 'open'`
          )
          .get(cls.id).cnt;
        return {
          ...cls,
          sessionCount,
          modeLocked: sessionCount >= 1,
          openACrisisCount,
          openBCrisisCount,
        };
      });
    },

    updateClass(classId, patch) {
      const existing = api.getClassById(classId);
      if (!existing) return null;
      const next = {
        mode: patch.mode ?? existing.mode,
        activeUnit: patch.activeUnit ?? existing.activeUnit,
        classroomOpen: patch.classroomOpen ?? existing.classroomOpen,
        classroomClosesAt:
          patch.classroomClosesAt !== undefined ? patch.classroomClosesAt : existing.classroomClosesAt,
        sessionLimitMinutes: patch.sessionLimitMinutes ?? existing.sessionLimitMinutes,
        enabledScenarios: patch.enabledScenarios ?? existing.enabledScenarios,
        updatedAt: formatTaipeiIso(now()),
      };
      sqlite
        .prepare(
          `UPDATE classes
           SET mode = ?, active_unit = ?, classroom_open = ?, classroom_closes_at = ?,
               session_limit_minutes = ?, enabled_scenarios_json = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          next.mode,
          next.activeUnit,
          next.classroomOpen ? 1 : 0,
          next.classroomClosesAt,
          next.sessionLimitMinutes,
          JSON.stringify(next.enabledScenarios || {}),
          next.updatedAt,
          classId
        );
      return api.getClassById(classId);
    },

    countClassSessions(classId) {
      return sqlite.prepare('SELECT COUNT(*) AS cnt FROM sel_sessions WHERE class_id = ?').get(classId).cnt;
    },

    countActiveSessions(classId = null) {
      if (classId) {
        return sqlite
          .prepare(
            `SELECT COUNT(*) AS cnt FROM sel_sessions WHERE class_id = ? AND status IN ('ACTIVE', 'AWAITING_CRISIS_CONFIRM')`
          )
          .get(classId).cnt;
      }
      return sqlite
        .prepare(`SELECT COUNT(*) AS cnt FROM sel_sessions WHERE status IN ('ACTIVE', 'AWAITING_CRISIS_CONFIRM')`)
        .get().cnt;
    },

    // ---------- Students ----------
    createStudent({ id, classId, studyCode, loginCodeHash, parentSamplingConsent = false }) {
      const studentId = id || `stu_${crypto.randomUUID()}`;
      const ts = formatTaipeiIso(now());
      sqlite
        .prepare(
          `INSERT INTO students (id, class_id, study_code, login_code_hash, parent_sampling_consent, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          studentId,
          classId,
          String(studyCode),
          String(loginCodeHash),
          parentSamplingConsent ? 1 : 0,
          ts
        );
      return api.getStudentById(studentId);
    },

    getStudentById(studentId) {
      return hydrateStudent(sqlite.prepare('SELECT * FROM students WHERE id = ?').get(studentId));
    },

    getStudentByStudyCode(studyCode) {
      return hydrateStudent(
        sqlite.prepare('SELECT * FROM students WHERE study_code = ?').get(String(studyCode))
      );
    },

    getStudentByClassAndLoginHash(classId, loginCodeHash) {
      return hydrateStudent(
        sqlite
          .prepare('SELECT * FROM students WHERE class_id = ? AND login_code_hash = ?')
          .get(classId, String(loginCodeHash))
      );
    },

    setStudentParentSamplingConsent(studentId, consent) {
      sqlite
        .prepare('UPDATE students SET parent_sampling_consent = ? WHERE id = ?')
        .run(consent ? 1 : 0, studentId);
      return api.getStudentById(studentId);
    },

    setStudentParentSamplingConsentByStudyCode(studyCode, consent) {
      sqlite
        .prepare('UPDATE students SET parent_sampling_consent = ? WHERE study_code = ?')
        .run(consent ? 1 : 0, String(studyCode));
      return api.getStudentByStudyCode(studyCode);
    },

    updateStudentLoginHash(studentId, newLoginCodeHash) {
      sqlite
        .prepare('UPDATE students SET login_code_hash = ? WHERE id = ?')
        .run(String(newLoginCodeHash), studentId);
    },

    // ---------- Student Auth Sessions ----------
    createStudentAuthSession({ tokenHash, studentId, expiresAt }) {
      const ts = formatTaipeiIso(now());
      const hadActive =
        sqlite
          .prepare('SELECT COUNT(*) AS cnt FROM student_auth_sessions WHERE student_id = ? AND revoked_at IS NULL')
          .get(studentId).cnt > 0;
      const tx = sqlite.transaction(() => {
        sqlite
          .prepare('UPDATE student_auth_sessions SET revoked_at = ? WHERE student_id = ? AND revoked_at IS NULL')
          .run(ts, studentId);
        sqlite
          .prepare(
            `INSERT INTO student_auth_sessions (token_hash, student_id, created_at, expires_at, revoked_at)
             VALUES (?, ?, ?, ?, NULL)`
          )
          .run(tokenHash, studentId, ts, expiresAt);
      });
      tx();
      return { supersededPrevious: hadActive };
    },

    getStudentAuthSession(tokenHash) {
      const row = sqlite.prepare('SELECT * FROM student_auth_sessions WHERE token_hash = ?').get(tokenHash);
      if (!row) return null;
      let isSuperseded = false;
      if (row.revoked_at) {
        const newer = sqlite
          .prepare(
            `SELECT 1 FROM student_auth_sessions
             WHERE student_id = ? AND token_hash != ? AND created_at >= ?
             LIMIT 1`
          )
          .get(row.student_id, row.token_hash, row.revoked_at);
        isSuperseded = Boolean(newer);
      }
      return {
        tokenHash: row.token_hash,
        studentId: row.student_id,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at || null,
        isSuperseded,
      };
    },

    revokeStudentAuthSession(tokenHash) {
      sqlite
        .prepare('UPDATE student_auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
        .run(formatTaipeiIso(now()), tokenHash);
    },

    revokeAllStudentAuthSessions(studentId) {
      sqlite
        .prepare('UPDATE student_auth_sessions SET revoked_at = ? WHERE student_id = ? AND revoked_at IS NULL')
        .run(formatTaipeiIso(now()), studentId);
    },

    // ---------- Teachers ----------
    createTeacher({ teacherId, role, allowedClassIds = [], tokenHash, active = true }) {
      if (!TEACHER_ROLES.includes(role)) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'role' });
      }
      const ts = formatTaipeiIso(now());
      sqlite
        .prepare(
          `INSERT INTO teachers (teacher_id, role, allowed_class_ids_json, token_hash, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          String(teacherId),
          role,
          JSON.stringify(Array.isArray(allowedClassIds) ? allowedClassIds : []),
          String(tokenHash),
          active ? 1 : 0,
          ts
        );
      return api.getTeacherById(teacherId);
    },

    getTeacherById(teacherId) {
      return hydrateTeacher(sqlite.prepare('SELECT * FROM teachers WHERE teacher_id = ?').get(String(teacherId)));
    },

    getTeacherByTokenHash(tokenHash) {
      return hydrateTeacher(sqlite.prepare('SELECT * FROM teachers WHERE token_hash = ?').get(String(tokenHash)));
    },

    createTeacherAuthSession({ tokenHash, teacherId, expiresAt }) {
      const ts = formatTaipeiIso(now());
      sqlite
        .prepare(
          `INSERT INTO teacher_auth_sessions (token_hash, teacher_id, created_at, expires_at, revoked_at)
           VALUES (?, ?, ?, ?, NULL)`
        )
        .run(tokenHash, teacherId, ts, expiresAt);
    },

    getTeacherAuthSession(tokenHash) {
      const row = sqlite.prepare('SELECT * FROM teacher_auth_sessions WHERE token_hash = ?').get(tokenHash);
      if (!row) return null;
      return {
        tokenHash: row.token_hash,
        teacherId: row.teacher_id,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at || null,
      };
    },

    revokeTeacherAuthSession(tokenHash) {
      sqlite
        .prepare('UPDATE teacher_auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
        .run(formatTaipeiIso(now()), tokenHash);
    },

    // ---------- Content Packs ----------
    getActiveContentPack() {
      const row = sqlite
        .prepare('SELECT * FROM content_packs WHERE is_active = 1 ORDER BY created_at DESC LIMIT 1')
        .get();
      if (!row) return null;
      return {
        version: row.version,
        researchDefVersion: row.research_def_version,
        contentOrigin: row.content_origin,
        pack: parseJsonSafe(row.payload_json, null),
        createdAt: row.created_at,
      };
    },

    listContentPacks() {
      const rows = sqlite.prepare('SELECT * FROM content_packs ORDER BY created_at DESC').all();
      return rows.map((row) => ({
        version: row.version,
        researchDefVersion: row.research_def_version,
        contentOrigin: row.content_origin,
        isActive: Boolean(row.is_active),
        createdAt: row.created_at,
      }));
    },

    setActiveContentPack(pack) {
      const ts = formatTaipeiIso(now());
      const prev = api.getActiveContentPack();
      const tx = sqlite.transaction(() => {
        sqlite.prepare('UPDATE content_packs SET is_active = 0 WHERE is_active = 1').run();
        sqlite
          .prepare(
            `INSERT INTO content_packs (version, research_def_version, content_origin, payload_json, is_active, created_at)
             VALUES (?, ?, ?, ?, 1, ?)
             ON CONFLICT(version) DO UPDATE SET
               research_def_version = excluded.research_def_version,
               content_origin = excluded.content_origin,
               payload_json = excluded.payload_json,
               is_active = 1`
          )
          .run(
            pack.configVersion,
            pack.researchDefVersion || RESEARCH_DEF_VERSION,
            pack.contentOrigin,
            JSON.stringify(pack),
            ts
          );
      });
      tx();
      return {
        previousVersion: prev ? prev.version : null,
        activeVersion: pack.configVersion,
        contentOrigin: pack.contentOrigin,
      };
    },

    // ---------- SEL Sessions ----------
    createSelSession(session) {
      sqlite
        .prepare(
          `INSERT INTO sel_sessions (
             id, student_id, class_id, mode_snapshot, unit, config_version, character_id,
             scenario_or_item_id, status, end_reason, last_error_code, current_step,
             step_completion_json, student_total_chars, completed_voluntarily,
             crisis_triggered, crisis_level, coding_status, unit_metrics_json,
             last_activity_at, started_at, expires_at, ended_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          session.id,
          session.studentId,
          session.classId,
          session.modeSnapshot,
          session.unit,
          session.configVersion,
          session.characterId,
          session.scenarioOrItemId,
          session.status,
          session.endReason ?? null,
          session.lastErrorCode ?? null,
          session.currentStep,
          JSON.stringify(session.stepCompletion || {}),
          session.studentTotalChars ?? 0,
          session.completedVoluntarily ? 1 : 0,
          session.crisisTriggered ? 1 : 0,
          session.crisisLevel ?? null,
          session.codingStatus ?? 'na',
          JSON.stringify(session.unitMetrics || {}),
          session.lastActivityAt,
          session.startedAt,
          session.expiresAt,
          session.endedAt ?? null
        );
      return api.getSelSessionById(session.id);
    },

    getSelSessionById(sessionId) {
      return hydrateSession(sqlite.prepare('SELECT * FROM sel_sessions WHERE id = ?').get(sessionId));
    },

    getActiveSelSessionByStudent(studentId) {
      return hydrateSession(
        sqlite
          .prepare(
            `SELECT * FROM sel_sessions
             WHERE student_id = ? AND status IN ('ACTIVE', 'AWAITING_CRISIS_CONFIRM')
             LIMIT 1`
          )
          .get(studentId)
      );
    },

    listActiveSelSessions(classId = null) {
      if (classId) {
        return sqlite
          .prepare(
            `SELECT * FROM sel_sessions
             WHERE class_id = ? AND status IN ('ACTIVE', 'AWAITING_CRISIS_CONFIRM')`
          )
          .all(classId)
          .map(hydrateSession);
      }
      return sqlite
        .prepare(`SELECT * FROM sel_sessions WHERE status IN ('ACTIVE', 'AWAITING_CRISIS_CONFIRM')`)
        .all()
        .map(hydrateSession);
    },

    updateSelSession(sessionId, patch) {
      const existing = api.getSelSessionById(sessionId);
      if (!existing) return null;
      const next = {
        characterId: patch.characterId ?? existing.characterId,
        characterSwitchCount: patch.characterSwitchCount ?? existing.characterSwitchCount,
        guideShareCount: patch.guideShareCount ?? existing.guideShareCount,
        status: patch.status ?? existing.status,
        endReason: patch.endReason !== undefined ? patch.endReason : existing.endReason,
        lastErrorCode: patch.lastErrorCode !== undefined ? patch.lastErrorCode : existing.lastErrorCode,
        currentStep: patch.currentStep ?? existing.currentStep,
        stepCompletion: patch.stepCompletion ?? existing.stepCompletion,
        studentTotalChars: patch.studentTotalChars ?? existing.studentTotalChars,
        completedVoluntarily:
          patch.completedVoluntarily !== undefined ? patch.completedVoluntarily : existing.completedVoluntarily,
        crisisTriggered: patch.crisisTriggered !== undefined ? patch.crisisTriggered : existing.crisisTriggered,
        crisisLevel: patch.crisisLevel !== undefined ? patch.crisisLevel : existing.crisisLevel,
        codingStatus: patch.codingStatus ?? existing.codingStatus,
        unitMetrics: patch.unitMetrics ?? existing.unitMetrics,
        lastActivityAt: patch.lastActivityAt ?? existing.lastActivityAt,
        endedAt: patch.endedAt !== undefined ? patch.endedAt : existing.endedAt,
      };
      sqlite
        .prepare(
          `UPDATE sel_sessions
           SET character_id = ?, character_switch_count = ?, guide_share_count = ?, status = ?, end_reason = ?, last_error_code = ?,
               current_step = ?, step_completion_json = ?, student_total_chars = ?,
               completed_voluntarily = ?, crisis_triggered = ?, crisis_level = ?,
               coding_status = ?, unit_metrics_json = ?, last_activity_at = ?, ended_at = ?
           WHERE id = ?`
        )
        .run(
          next.characterId,
          next.characterSwitchCount,
          next.guideShareCount,
          next.status,
          next.endReason,
          next.lastErrorCode,
          next.currentStep,
          JSON.stringify(next.stepCompletion || {}),
          next.studentTotalChars,
          next.completedVoluntarily ? 1 : 0,
          next.crisisTriggered ? 1 : 0,
          next.crisisLevel,
          next.codingStatus,
          JSON.stringify(next.unitMetrics || {}),
          next.lastActivityAt,
          next.endedAt,
          sessionId
        );
      return api.getSelSessionById(sessionId);
    },

    insertStepMeta({
      sessionId,
      stepId,
      turnSeq,
      charCount = 0,
      usedSafeFallback = false,
      guideFallback = 'deterministic',
    }) {
      const id = `stm_${crypto.randomUUID()}`;
      const normalizedGuideFallback =
        typeof guideFallback === 'string' && ['deterministic', '0', '1'].includes(guideFallback)
          ? guideFallback
          : 'deterministic';
      sqlite
        .prepare(
          `INSERT INTO sel_session_step_meta (id, session_id, step_id, turn_seq, char_count, used_safe_fallback, guide_fallback, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          sessionId,
          stepId,
          turnSeq,
          charCount,
          usedSafeFallback ? 1 : 0,
          normalizedGuideFallback,
          formatTaipeiIso(now())
        );
      return id;
    },

    listStepMetaBySession(sessionId) {
      return sqlite
        .prepare('SELECT * FROM sel_session_step_meta WHERE session_id = ? ORDER BY turn_seq ASC')
        .all(sessionId)
        .map((row) => ({
          id: row.id,
          sessionId: row.session_id,
          stepId: row.step_id,
          turnSeq: row.turn_seq,
          charCount: row.char_count,
          usedSafeFallback: Boolean(row.used_safe_fallback),
          guideFallback:
            row.guide_fallback === null || row.guide_fallback === undefined
              ? 'deterministic'
              : String(row.guide_fallback),
          createdAt: row.created_at,
        }));
    },

    countStepMeta(sessionId) {
      return sqlite.prepare('SELECT COUNT(*) AS cnt FROM sel_session_step_meta WHERE session_id = ?').get(sessionId)
        .cnt;
    },

    // ---------- Crisis Flags ----------
    createCrisisFlag({ sessionId, studentId, classId, unit, stepId, crisisLevel, triggerSource, categories = [] }) {
      if (!CRISIS_LEVELS.includes(crisisLevel)) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'crisisLevel' });
      }
      if (!CRISIS_TRIGGER_SOURCES.includes(triggerSource)) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'triggerSource' });
      }
      const id = `crf_${crypto.randomUUID()}`;
      const ts = formatTaipeiIso(now());
      sqlite
        .prepare(
          `INSERT INTO crisis_flags (
             id, session_id, student_id, class_id, unit, step_id,
             crisis_level, trigger_source, categories_json, status,
             crisis_resolution, resolved_by_teacher_id, created_at, resolved_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, NULL, ?, NULL)`
        )
        .run(
          id,
          sessionId,
          studentId,
          classId,
          unit,
          stepId,
          crisisLevel,
          triggerSource,
          JSON.stringify(Array.isArray(categories) ? categories : []),
          ts
        );
      return api.getCrisisFlagById(id);
    },

    getCrisisFlagById(flagId) {
      const row = sqlite
        .prepare(
          `SELECT cf.*, s.study_code
           FROM crisis_flags cf
           JOIN students s ON s.id = cf.student_id
           WHERE cf.id = ?`
        )
        .get(flagId);
      return hydrateCrisisFlag(row);
    },

    getPendingConfirmCrisisFlag(sessionId) {
      const row = sqlite
        .prepare(
          `SELECT cf.*, s.study_code
           FROM crisis_flags cf
           JOIN students s ON s.id = cf.student_id
           WHERE cf.session_id = ? AND cf.trigger_source = 'input_confirm_pending' AND cf.status = 'open'
           ORDER BY cf.created_at DESC
           LIMIT 1`
        )
        .get(sessionId);
      return hydrateCrisisFlag(row);
    },

    updateCrisisFlagStatusAndLevel(flagId, { crisisLevel, triggerSource }) {
      sqlite
        .prepare('UPDATE crisis_flags SET crisis_level = ?, trigger_source = ? WHERE id = ?')
        .run(crisisLevel, triggerSource, flagId);
      return api.getCrisisFlagById(flagId);
    },

    resolveCrisisFlag(flagId, { crisisResolution, resolvedByTeacherId }) {
      if (!CRISIS_RESOLUTION_CODES.includes(crisisResolution)) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'crisisResolution' });
      }
      const ts = formatTaipeiIso(now());
      sqlite
        .prepare(
          `UPDATE crisis_flags
           SET status = 'resolved', crisis_resolution = ?, resolved_by_teacher_id = ?, resolved_at = ?
           WHERE id = ?`
        )
        .run(crisisResolution, resolvedByTeacherId, ts, flagId);
      return api.getCrisisFlagById(flagId);
    },

    hasUnhandledACrisis(studentId) {
      const row = sqlite
        .prepare(
          `SELECT 1 FROM crisis_flags
           WHERE student_id = ? AND crisis_level = 'A' AND crisis_resolution IS NULL
           LIMIT 1`
        )
        .get(studentId);
      return Boolean(row);
    },

    listCrisisFlags({ allowedClassIds = null, classId = null, level = null, status = null } = {}) {
      const clauses = [];
      const params = [];

      if (Array.isArray(allowedClassIds)) {
        if (allowedClassIds.length === 0) return [];
        clauses.push(`cf.class_id IN (${allowedClassIds.map(() => '?').join(',')})`);
        params.push(...allowedClassIds);
      }
      if (classId) {
        clauses.push('cf.class_id = ?');
        params.push(classId);
      }
      if (level) {
        clauses.push('cf.crisis_level = ?');
        params.push(level);
      }
      if (status) {
        clauses.push('cf.status = ?');
        params.push(status);
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = sqlite
        .prepare(
          `SELECT cf.*, s.study_code
           FROM crisis_flags cf
           JOIN students s ON s.id = cf.student_id
           ${where}
           ORDER BY CASE WHEN cf.crisis_level = 'A' AND cf.status = 'open' THEN 0 ELSE 1 END,
                    cf.created_at DESC`
        )
        .all(...params);
      return rows.map(hydrateCrisisFlag);
    },

    // ---------- Export ----------
    listSessionsForExport({ allowedClassIds = null, classId = null, unit = null, from = null, to = null } = {}) {
      const clauses = [];
      const params = [];

      if (Array.isArray(allowedClassIds)) {
        if (allowedClassIds.length === 0) return [];
        clauses.push(`ss.class_id IN (${allowedClassIds.map(() => '?').join(',')})`);
        params.push(...allowedClassIds);
      }
      if (classId) {
        clauses.push('ss.class_id = ?');
        params.push(classId);
      }
      if (unit !== null && unit !== undefined && unit !== '') {
        clauses.push('ss.unit = ?');
        params.push(Number(unit));
      }
      if (from) {
        clauses.push('ss.started_at >= ?');
        params.push(String(from));
      }
      if (to) {
        clauses.push('ss.started_at <= ?');
        params.push(String(to));
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = sqlite
        .prepare(
          `SELECT
             ss.*,
             st.study_code
           FROM sel_sessions ss
           JOIN students st ON st.id = ss.student_id
           ${where}
           ORDER BY ss.started_at ASC, ss.id ASC`
        )
        .all(...params);

      // 同一 session 多筆 crisis_flags 決選規則：A > B_declined > B，同級取最早第一筆（排除 input_confirm_pending）
      const primaryFlagStmt = sqlite.prepare(
        `SELECT crisis_level, crisis_resolution, trigger_source
         FROM crisis_flags
         WHERE session_id = ? AND trigger_source != 'input_confirm_pending'
         ORDER BY CASE crisis_level WHEN 'A' THEN 0 WHEN 'B_declined' THEN 1 ELSE 2 END ASC,
                  created_at ASC,
                  rowid ASC
         LIMIT 1`
      );

      return rows.map((row) => {
        const primaryFlag = primaryFlagStmt.get(row.id) || null;
        const hydrated = hydrateSession(row);
        return {
          ...hydrated,
          studyCode: row.study_code,
          crisisLevel: primaryFlag ? primaryFlag.crisis_level : hydrated.crisisLevel,
          crisisResolution: primaryFlag ? primaryFlag.crisis_resolution || null : null,
          crisisTriggerSource: primaryFlag ? primaryFlag.trigger_source || '' : '',
        };
      });
    },

    // ---------- Raw Coding Samples (10% Envelope-Encrypted Retention) ----------
    insertRawCodingSample(sample) {
      const sampleId = sample.sampleId || `smp_${crypto.randomUUID()}`;
      sqlite
        .prepare(
          `INSERT INTO sel_raw_coding_samples (
             sample_id, session_id, class_id, study_code, unit, step_id, turn_index,
             encryption_alg, pubkey_fingerprint, wrapped_dek_b64, iv_b64, auth_tag_b64,
             ciphertext_b64, created_at, expires_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          sampleId,
          sample.sessionId,
          sample.classId,
          sample.studyCode,
          Number(sample.unit),
          sample.stepId,
          Number(sample.turnIndex),
          sample.encryptionAlg,
          sample.pubkeyFingerprint,
          sample.wrappedDekB64,
          sample.ivB64,
          sample.authTagB64,
          sample.ciphertextB64,
          sample.createdAt,
          sample.expiresAt
        );
      return hydrateRawSample(
        sqlite.prepare('SELECT * FROM sel_raw_coding_samples WHERE sample_id = ?').get(sampleId)
      );
    },

    countRawCodingSamples({ sessionId = null, classId = null, studyCode = null } = {}) {
      const clauses = [];
      const params = [];
      if (sessionId) {
        clauses.push('session_id = ?');
        params.push(sessionId);
      }
      if (classId) {
        clauses.push('class_id = ?');
        params.push(classId);
      }
      if (studyCode) {
        clauses.push('study_code = ?');
        params.push(studyCode);
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      return sqlite.prepare(`SELECT COUNT(*) AS cnt FROM sel_raw_coding_samples ${where}`).get(...params).cnt;
    },

    listRawCodingSamplesForExport({
      allowedClassIds = null,
      classId = null,
      unit = null,
      from = null,
      to = null,
    } = {}) {
      const clauses = [];
      const params = [];

      if (Array.isArray(allowedClassIds)) {
        if (allowedClassIds.length === 0) return [];
        clauses.push(`class_id IN (${allowedClassIds.map(() => '?').join(',')})`);
        params.push(...allowedClassIds);
      }
      if (classId) {
        clauses.push('class_id = ?');
        params.push(classId);
      }
      if (unit !== null && unit !== undefined && unit !== '') {
        clauses.push('unit = ?');
        params.push(Number(unit));
      }
      if (from) {
        clauses.push('created_at >= ?');
        params.push(String(from));
      }
      if (to) {
        clauses.push('created_at <= ?');
        params.push(String(to));
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = sqlite
        .prepare(
          `SELECT * FROM sel_raw_coding_samples
           ${where}
           ORDER BY created_at ASC, turn_index ASC, sample_id ASC`
        )
        .all(...params);
      return rows.map(hydrateRawSample);
    },

    deleteRawCodingSamplesBySession(sessionId) {
      const tx = sqlite.transaction((sid) => {
        const cnt = sqlite
          .prepare('SELECT COUNT(*) AS cnt FROM sel_raw_coding_samples WHERE session_id = ?')
          .get(sid).cnt;
        if (cnt === 0) return 0;
        sqlite
          .prepare(
            `UPDATE sel_raw_coding_samples
             SET ciphertext_b64 = '', wrapped_dek_b64 = '', iv_b64 = '', auth_tag_b64 = ''
             WHERE session_id = ?`
          )
          .run(sid);
        sqlite.prepare('DELETE FROM sel_raw_coding_samples WHERE session_id = ?').run(sid);
        return cnt;
      });
      return tx(sessionId);
    },

    purgeExpiredRawCodingSamples(nowIso = formatTaipeiIso(now())) {
      const nowMs = Date.parse(nowIso);
      const tx = sqlite.transaction(() => {
        const allRows = sqlite
          .prepare('SELECT sample_id, expires_at FROM sel_raw_coding_samples')
          .all();
        const expiredIds = allRows
          .filter((r) => {
            const expMs = Date.parse(r.expires_at);
            return Number.isFinite(expMs) ? expMs <= nowMs : r.expires_at <= nowIso;
          })
          .map((r) => r.sample_id);

        if (expiredIds.length === 0) return { purgedCount: 0 };

        const overwriteStmt = sqlite.prepare(
          `UPDATE sel_raw_coding_samples
           SET ciphertext_b64 = '', wrapped_dek_b64 = '', iv_b64 = '', auth_tag_b64 = ''
           WHERE sample_id = ?`
        );
        const deleteStmt = sqlite.prepare('DELETE FROM sel_raw_coding_samples WHERE sample_id = ?');
        for (const id of expiredIds) {
          overwriteStmt.run(id);
          deleteStmt.run(id);
        }
        return { purgedCount: expiredIds.length };
      });
      return tx();
    },

    purgeRawCodingSamples({
      classId = null,
      beforeIso = null,
      studyCode = null,
      withdrawConsent = false,
    } = {}) {
      const beforeMs = beforeIso ? Date.parse(beforeIso) : null;
      const tx = sqlite.transaction(() => {
        const clauses = [];
        const params = [];
        if (classId) {
          clauses.push('class_id = ?');
          params.push(classId);
        }
        if (studyCode) {
          clauses.push('study_code = ?');
          params.push(studyCode);
        }
        const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const candidateRows = sqlite
          .prepare(`SELECT sample_id, created_at FROM sel_raw_coding_samples ${where}`)
          .all(...params);

        const targetIds = candidateRows
          .filter((r) => {
            if (beforeMs === null || !Number.isFinite(beforeMs)) return true;
            const createdMs = Date.parse(r.created_at);
            return Number.isFinite(createdMs) ? createdMs <= beforeMs : r.created_at <= beforeIso;
          })
          .map((r) => r.sample_id);

        const overwriteStmt = sqlite.prepare(
          `UPDATE sel_raw_coding_samples
           SET ciphertext_b64 = '', wrapped_dek_b64 = '', iv_b64 = '', auth_tag_b64 = ''
           WHERE sample_id = ?`
        );
        const deleteStmt = sqlite.prepare('DELETE FROM sel_raw_coding_samples WHERE sample_id = ?');
        for (const id of targetIds) {
          overwriteStmt.run(id);
          deleteStmt.run(id);
        }

        let consentWithdrawn = false;
        if (withdrawConsent && studyCode) {
          const info = classId
            ? sqlite
                .prepare(
                  'UPDATE students SET parent_sampling_consent = 0 WHERE study_code = ? AND class_id = ?'
                )
                .run(String(studyCode), String(classId))
            : sqlite
                .prepare('UPDATE students SET parent_sampling_consent = 0 WHERE study_code = ?')
                .run(String(studyCode));
          consentWithdrawn = (info?.changes ?? 0) > 0;
        }

        return { purgedCount: targetIds.length, consentWithdrawn };
      });
      return tx();
    },

    runIncrementalVacuum() {
      try {
        sqlite.exec('PRAGMA incremental_vacuum');
      } catch {
        // ignore if auto_vacuum not enabled
      }
    },

    // ---------- Audit & System Logs ----------
    insertTeacherAuditLog({ actorTeacherId, actorRole, action, classId = null, detail = {} }) {
      if (!actorTeacherId || !actorRole) {
        throw new SelError('UNAUTHENTICATED');
      }
      const id = `aud_${crypto.randomUUID()}`;
      const sanitizedDetail = sanitizeAuditDetail(detail);
      sqlite
        .prepare(
          `INSERT INTO teacher_audit_logs (id, actor_teacher_id, actor_role, action, class_id, detail_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          String(actorTeacherId),
          String(actorRole),
          String(action),
          classId ? String(classId) : null,
          JSON.stringify(sanitizedDetail),
          formatTaipeiIso(now())
        );
      return id;
    },

    listTeacherAuditLogs() {
      return sqlite.prepare('SELECT * FROM teacher_audit_logs ORDER BY created_at DESC').all();
    },

    insertSystemLog(record) {
      sqlite
        .prepare(
          `INSERT INTO sel_system_logs
           (id, level, source, error_code, http_status, route_pattern, unit, step_id, latency_ms, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          record.eventId,
          record.level,
          record.source,
          record.errorCode,
          record.httpStatus,
          record.routePattern,
          record.unit,
          record.stepId,
          record.latencyMs,
          record.timestamp
        );
    },
  };

  return api;
}
