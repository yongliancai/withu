// WithU 兒童 SEL v3 — 教師分班控制台 API、51 欄 CSV 匯出與 10% 抽樣加密匯出／銷毀（M2）

import crypto from 'node:crypto';
import express from 'express';
import {
  CLASS_MODES,
  CRISIS_LEVELS,
  CRISIS_RESOLUTION_CODES,
  CSV_CRISIS_TRIGGER_SOURCES,
  CSV_HEADERS,
  LIMITS,
  RAW_SAMPLE_PURGE_CONFIRM_CODE,
  RAW_SAMPLE_PURGE_REASON_CODES,
  RESEARCH_DEF_VERSION,
  UNITS,
} from '../shared/sel-contract.js';
import { SelError, assertSafetyRulesLoaded, formatTaipeiIso, makeFullConfigVersion } from './sel-config.js';
import {
  TEACHER_COOKIE_NAME,
  clearAuthCookie,
  generateLoginCode,
  hashLoginCode,
  setAuthCookie,
} from './sel-auth.js';
import { extractClientIp } from './sel-security.js';

const FORBIDDEN_CRISIS_NOTE_KEYS = new Set([
  'teacher_note',
  'teachernote',
  'note',
  'notes',
  'comment',
  'freetext',
  'free_text',
  'memo',
]);

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function metricOrEmpty(metrics, key) {
  if (!metrics || metrics[key] === undefined || metrics[key] === null) return '';
  return metrics[key];
}

export function buildExportCsv(rows) {
  const lines = [CSV_HEADERS.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    const m = row.unitMetrics || {};
    const startedMs = Date.parse(row.startedAt);
    const endedMs = row.endedAt ? Date.parse(row.endedAt) : NaN;
    const durationSec =
      Number.isFinite(startedMs) && Number.isFinite(endedMs)
        ? Math.max(0, Math.round((endedMs - startedMs) / 1000))
        : '';

    const recordByHeader = {
      session_id: row.id,
      config_version: row.configVersion,
      study_code: row.studyCode,
      class_id: row.classId,
      class_mode: row.modeSnapshot,
      unit: row.unit,
      started_at: row.startedAt,
      ended_at: row.endedAt || '',
      duration_sec: durationSec,
      character_id: row.characterId,
      character_switch_count: row.characterSwitchCount ?? 0,
      scenario_or_item_id: row.scenarioOrItemId,
      step_completion_json: JSON.stringify(row.stepCompletion || {}),
      student_total_chars: row.studentTotalChars ?? 0,
      completed_voluntarily: row.endReason === 'completed' ? 'true' : 'false',
      end_reason: row.endReason || '',
      crisis_triggered: row.crisisTriggered ? 'true' : 'false',
      u1_intensity: row.unit === 1 ? metricOrEmpty(m, 'u1_intensity') : '',
      u1_direction: row.unit === 1 ? metricOrEmpty(m, 'u1_direction') : '',
      u1_selected_emotion_words: row.unit === 1 ? metricOrEmpty(m, 'u1_selected_emotion_words') : '',
      u1_self_written_emotion_word_count:
        row.unit === 1 ? metricOrEmpty(m, 'u1_self_written_emotion_word_count') : '',
      u2_stress_intensity: row.unit === 2 ? metricOrEmpty(m, 'u2_stress_intensity') : '',
      u2_chosen_coping_method: row.unit === 2 ? metricOrEmpty(m, 'u2_chosen_coping_method') : '',
      u2_prior_method_selected: row.unit === 2 ? metricOrEmpty(m, 'u2_prior_method_selected') : '',
      u2_prior_tried: row.unit === 2 ? metricOrEmpty(m, 'u2_prior_tried') : '',
      u2_prior_outcome: row.unit === 2 ? metricOrEmpty(m, 'u2_prior_outcome') : '',
      u3_item_code: row.unit === 3 ? metricOrEmpty(m, 'u3_item_code') : '',
      u3_guessed_emotion_words: row.unit === 3 ? metricOrEmpty(m, 'u3_guessed_emotion_words') : '',
      u3_followup_chars: row.unit === 3 ? metricOrEmpty(m, 'u3_followup_chars') : '',
      u4_item_code: row.unit === 4 ? metricOrEmpty(m, 'u4_item_code') : '',
      u4_first_draft_chars: row.unit === 4 ? metricOrEmpty(m, 'u4_first_draft_chars') : '',
      u4_rewrite_chars: row.unit === 4 ? metricOrEmpty(m, 'u4_rewrite_chars') : '',
      u4_did_rewrite:
        row.unit === 4 && m.u4_did_rewrite !== undefined && m.u4_did_rewrite !== null
          ? String(Boolean(m.u4_did_rewrite))
          : '',
      u1_self_written_unmatched_count:
        row.unit === 1 ? metricOrEmpty(m, 'u1_self_written_unmatched_count') : '',
      u2_offered_method_ids: row.unit === 2 ? metricOrEmpty(m, 'u2_offered_method_ids') : '',
      u2_stress_category: row.unit === 2 ? metricOrEmpty(m, 'u2_stress_category') : '',
      u3_guessed_emotion_count: row.unit === 3 ? metricOrEmpty(m, 'u3_guessed_emotion_count') : '',
      u3_c_emotion: row.unit === 3 ? metricOrEmpty(m, 'u3_c_emotion') : '',
      u3_c_reason: row.unit === 3 ? metricOrEmpty(m, 'u3_c_reason') : '',
      u3_c_alt_emotion: row.unit === 3 ? metricOrEmpty(m, 'u3_c_alt_emotion') : '',
      u3_c_helpful_action: row.unit === 3 ? metricOrEmpty(m, 'u3_c_helpful_action') : '',
      u3_completeness_score: row.unit === 3 ? metricOrEmpty(m, 'u3_completeness_score') : '',
      u4_q_feeling: row.unit === 4 ? metricOrEmpty(m, 'u4_q_feeling') : '',
      u4_q_request: row.unit === 4 ? metricOrEmpty(m, 'u4_q_request') : '',
      u4_q_respect: row.unit === 4 ? metricOrEmpty(m, 'u4_q_respect') : '',
      u4_q_fit: row.unit === 4 ? metricOrEmpty(m, 'u4_q_fit') : '',
      u4_first_quality_score: row.unit === 4 ? metricOrEmpty(m, 'u4_first_quality_score') : '',
      u4_rewrite_quality_score: row.unit === 4 ? metricOrEmpty(m, 'u4_rewrite_quality_score') : '',
      crisis_level: row.crisisLevel || '',
      crisis_resolution: row.crisisResolution || '',
      coding_status: row.codingStatus || 'na',
      crisis_trigger_source:
        row.crisisTriggerSource &&
        row.crisisTriggerSource !== 'input_confirm_pending' &&
        CSV_CRISIS_TRIGGER_SOURCES.includes(row.crisisTriggerSource)
          ? row.crisisTriggerSource
          : '',
    };

    lines.push(CSV_HEADERS.map((h) => escapeCsvCell(recordByHeader[h])).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function validateContentPack(pack) {
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) {
    throw new SelError('INVALID_PAYLOAD', undefined, { field: 'pack' });
  }
  // 必修 10：安全規則唯讀隔離，ContentPack 嚴禁夾帶 safety 鍵
  if (Object.prototype.hasOwnProperty.call(pack, 'safety')) {
    throw new SelError('INVALID_PAYLOAD', '安全規則為系統唯讀模組，禁止於題庫包夾帶 safety 欄位。', {
      field: 'pack.safety',
    });
  }
  if (typeof pack.configVersion !== 'string' || !pack.configVersion.trim()) {
    throw new SelError('INVALID_PAYLOAD', undefined, { field: 'pack.configVersion' });
  }
  if (pack.researchDefVersion !== RESEARCH_DEF_VERSION) {
    throw new SelError('INVALID_PAYLOAD', undefined, { field: 'pack.researchDefVersion' });
  }
  if (pack.contentOrigin !== 'placeholder_example' && pack.contentOrigin !== 'research_approved') {
    throw new SelError('INVALID_PAYLOAD', undefined, { field: 'pack.contentOrigin' });
  }
  if (!Array.isArray(pack.characters) || pack.characters.length === 0) {
    throw new SelError('INVALID_PAYLOAD', undefined, { field: 'pack.characters' });
  }
  if (!Array.isArray(pack.emotionWordBank) || pack.emotionWordBank.length === 0) {
    throw new SelError('INVALID_PAYLOAD', undefined, { field: 'pack.emotionWordBank' });
  }
  if (!pack.unit1 || !pack.unit2 || !pack.unit3 || !pack.unit4) {
    throw new SelError('INVALID_PAYLOAD', undefined, { field: 'pack.units' });
  }
}

export function createSelTeacherRouter({ config, db, auth, engine, rateLimiter, logger }) {
  const router = express.Router();

  // 1. POST /api/teacher/auth/login
  router.post('/auth/login', (req, res, next) => {
    try {
      const clientIp = extractClientIp(req);
      const { teacherId, token } = req.body || {};
      const result = auth.loginTeacher({ teacherId, token, clientIp });

      setAuthCookie(
        res,
        TEACHER_COOKIE_NAME,
        result.sessionToken,
        config.limits.TEACHER_COOKIE_TTL_MS,
        config.isHttps
      );

      logger?.info({
        source: 'teacher',
        httpStatus: 200,
        routePattern: '/api/teacher/auth/login',
      });

      return res.status(200).json({ teacher: result.teacher });
    } catch (err) {
      return next(err);
    }
  });

  // 2. POST /api/teacher/auth/logout
  router.post('/auth/logout', auth.requireTeacherAuth(), (req, res, next) => {
    try {
      if (req.teacherSessionTokenHash) {
        db.revokeTeacherAuthSession(req.teacherSessionTokenHash);
      }
      clearAuthCookie(res, TEACHER_COOKIE_NAME, config.isHttps);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/teacher/me
  router.get('/me', auth.requireTeacherAuth(), (req, res) => {
    return res.status(200).json({ teacher: req.teacher });
  });

  // 3. GET /api/teacher/system-status（限 research_admin）
  router.get('/system-status', auth.requireTeacherAuth({ role: 'research_admin' }), (req, res, next) => {
    try {
      engine.sweepExpiredSessions();
      const active = db.getActiveContentPack();
      return res.status(200).json({
        configVersion: active
          ? makeFullConfigVersion(active.version, active.researchDefVersion)
          : null,
        contentOrigin: active ? active.contentOrigin : null,
        providerMode: config.providerMode,
        freeTextRetentionEnabled: config.freeTextRetentionEnabled,
        safetyRulesLoaded: assertSafetyRulesLoaded(),
        activeSessionCount: db.countActiveSessions(),
      });
    } catch (err) {
      return next(err);
    }
  });

  // 4. GET /api/teacher/classes（依 allowedClassIds 過濾）
  router.get('/classes', auth.requireTeacherAuth(), (req, res, next) => {
    try {
      const allowed = auth.getTeacherAllowedClassIdsForQuery(req.teacher);
      const classes = db.listClasses(allowed);
      return res.status(200).json({ classes });
    } catch (err) {
      return next(err);
    }
  });

  // 5. PATCH /api/teacher/classes/:classId（含首筆 session 後強制模式鎖定與 research_admin 覆寫稽核）
  router.patch('/classes/:classId', auth.requireTeacherAuth(), (req, res, next) => {
    try {
      const { classId } = req.params;
      auth.assertTeacherClassScope(req.teacher, classId);

      const cls = db.getClassById(classId);
      if (!cls) throw new SelError('NOT_FOUND');

      const body = req.body || {};
      const patch = {};
      const auditDetail = {};

      if (body.mode !== undefined) {
        if (!CLASS_MODES.includes(body.mode)) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'mode' });
        }
        if (body.mode !== cls.mode) {
          const sessionCount = db.countClassSessions(classId);
          if (sessionCount >= 1) {
            const canForce =
              req.teacher.role === 'research_admin' &&
              body.forceModeChange === true &&
              typeof body.changeReasonCode === 'string' &&
              body.changeReasonCode.trim().length > 0;
            if (!canForce) {
              throw new SelError('CLASS_MODE_LOCKED_AFTER_START');
            }
            engine.sweepExpiredSessions();
            if (db.countActiveSessions(classId) > 0) {
              throw new SelError('ACTIVE_SESSIONS_EXIST');
            }
            auditDetail.forceModeChange = true;
            auditDetail.changeReasonCode = body.changeReasonCode.trim();
            auditDetail.previousMode = cls.mode;
          }
          patch.mode = body.mode;
          auditDetail.mode = body.mode;
        }
      }

      if (body.activeUnit !== undefined) {
        const unitNum = Number(body.activeUnit);
        if (!UNITS.includes(unitNum)) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'activeUnit' });
        }
        patch.activeUnit = unitNum;
        auditDetail.activeUnit = unitNum;
      }

      if (body.sessionLimitMinutes !== undefined) {
        const mins = Number(body.sessionLimitMinutes);
        if (
          !Number.isInteger(mins) ||
          mins < LIMITS.SESSION_MIN_MINUTES ||
          mins > LIMITS.SESSION_MAX_MINUTES
        ) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'sessionLimitMinutes' });
        }
        patch.sessionLimitMinutes = mins;
        auditDetail.sessionLimitMinutes = mins;
      }

      if (body.enabledScenarioIds !== undefined) {
        if (Array.isArray(body.enabledScenarioIds)) {
          const targetUnit = patch.activeUnit ?? cls.activeUnit;
          patch.enabledScenarios = {
            ...cls.enabledScenarios,
            [String(targetUnit)]: body.enabledScenarioIds.filter((s) => typeof s === 'string'),
          };
          auditDetail.enabledScenarioCount = patch.enabledScenarios[String(targetUnit)].length;
        } else if (body.enabledScenarioIds && typeof body.enabledScenarioIds === 'object') {
          patch.enabledScenarios = { ...cls.enabledScenarios, ...body.enabledScenarioIds };
          auditDetail.enabledScenariosUpdated = true;
        } else {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'enabledScenarioIds' });
        }
      }

      const updated = db.updateClass(classId, patch);
      const auditId = db.insertTeacherAuditLog({
        actorTeacherId: req.teacher.teacherId,
        actorRole: req.teacher.role,
        action: 'UPDATE_CLASS',
        classId,
        detail: auditDetail,
      });

      return res.status(200).json({ class: updated, auditId });
    } catch (err) {
      return next(err);
    }
  });

  // 6. POST /api/teacher/classes/:classId/classroom-window
  router.post('/classes/:classId/classroom-window', auth.requireTeacherAuth(), (req, res, next) => {
    try {
      const { classId } = req.params;
      auth.assertTeacherClassScope(req.teacher, classId);

      const cls = db.getClassById(classId);
      if (!cls) throw new SelError('NOT_FOUND');

      const body = req.body || {};
      if (typeof body.open !== 'boolean') {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'open' });
      }

      let closedActiveSessionCount = 0;
      let classroomClosesAt = null;

      if (body.open) {
        if (body.autoCloseAfterMinutes !== undefined && body.autoCloseAfterMinutes !== null) {
          const mins = Number(body.autoCloseAfterMinutes);
          if (!Number.isFinite(mins) || mins <= 0 || mins > 240) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'autoCloseAfterMinutes' });
          }
          classroomClosesAt = formatTaipeiIso(config.now() + mins * 60 * 1000);
        }
        db.updateClass(classId, {
          classroomOpen: true,
          classroomClosesAt,
        });
      } else {
        const closed = engine.closeClassroomWindow(classId);
        closedActiveSessionCount = closed.closedActiveSessionCount;
      }

      const auditId = db.insertTeacherAuditLog({
        actorTeacherId: req.teacher.teacherId,
        actorRole: req.teacher.role,
        action: 'CLASSROOM_WINDOW_UPDATE',
        classId,
        detail: {
          open: body.open,
          closedActiveSessionCount,
        },
      });

      const refreshed = db.getClassById(classId);
      return res.status(200).json({
        classId,
        classroomOpen: refreshed.classroomOpen,
        classroomClosesAt: refreshed.classroomClosesAt,
        closedActiveSessionCount,
        auditId,
      });
    } catch (err) {
      return next(err);
    }
  });

  // 7. POST /api/teacher/classes/:classId/students/:studyCode/reissue-login-code
  router.post(
    '/classes/:classId/students/:studyCode/reissue-login-code',
    auth.requireTeacherAuth(),
    (req, res, next) => {
      try {
        const { classId, studyCode } = req.params;
        auth.assertTeacherClassScope(req.teacher, classId);

        const cls = db.getClassById(classId);
        if (!cls) throw new SelError('NOT_FOUND');

        const student = db.getStudentByStudyCode(studyCode);
        if (!student || student.classId !== classId) {
          throw new SelError('NOT_FOUND');
        }

        const newLoginCode = generateLoginCode();
        const newHash = hashLoginCode(newLoginCode, config.authPepper);
        db.updateStudentLoginHash(student.id, newHash);
        db.revokeAllStudentAuthSessions(student.id);
        engine.clearStudentRam(student.id);

        // 裁決 A 補正：稽核 detail_json、系統日誌與 stdout/stderr 嚴禁記錄 newLoginCode 明文
        const auditId = db.insertTeacherAuditLog({
          actorTeacherId: req.teacher.teacherId,
          actorRole: req.teacher.role,
          action: 'REISSUE_LOGIN_CODE',
          classId,
          detail: {
            studyCode: student.studyCode,
            reissued: true,
          },
        });

        logger?.info({
          source: 'teacher',
          httpStatus: 200,
          routePattern: '/api/teacher/classes/:classId/students/:studyCode/reissue-login-code',
        });

        return res.status(200).json({
          studyCode: student.studyCode,
          newLoginCode,
          auditId,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  // 13. POST /api/teacher/classes/:classId/rate-limits/reset
  router.post(
    '/classes/:classId/rate-limits/reset',
    auth.requireTeacherAuth(),
    (req, res, next) => {
      try {
        const { classId } = req.params;
        auth.assertTeacherClassScope(req.teacher, classId);

        const cls = db.getClassById(classId);
        if (!cls) throw new SelError('NOT_FOUND');

        const body = req.body || {};
        const scope = body.scope ?? 'class_and_ip';
        if (scope !== 'class_students' && scope !== 'class_and_ip') {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'scope' });
        }
        const reasonCode = body.reasonCode ?? 'shared_ip_unlock';
        if (reasonCode !== 'classroom_typo' && reasonCode !== 'shared_ip_unlock') {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'reasonCode' });
        }

        const resetResult = rateLimiter.resetClassRateLimits(cls.id, cls.classCode, scope);
        const auditId = db.insertTeacherAuditLog({
          actorTeacherId: req.teacher.teacherId,
          actorRole: req.teacher.role,
          action: 'RESET_CLASS_RATE_LIMITS',
          classId: cls.id,
          detail: {
            scope,
            reasonCode,
            clearedBucketCount: resetResult.clearedBucketCount,
          },
        });

        return res.status(200).json({
          classId: cls.id,
          clearedBucketCount: resetResult.clearedBucketCount,
          auditId,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  // 8. GET /api/teacher/content-packs
  router.get('/content-packs', auth.requireTeacherAuth(), (req, res, next) => {
    try {
      const active = db.getActiveContentPack();
      const packs = db.listContentPacks();
      return res.status(200).json({
        activeVersion: active
          ? makeFullConfigVersion(active.version, active.researchDefVersion)
          : null,
        packs,
      });
    } catch (err) {
      return next(err);
    }
  });

  // 9. PUT /api/teacher/content-packs/active（限 research_admin＋無進行中 session＋拒 safety 鍵）
  router.put(
    '/content-packs/active',
    auth.requireTeacherAuth({ role: 'research_admin' }),
    (req, res, next) => {
      try {
        const pack = req.body?.pack;
        validateContentPack(pack);

        engine.sweepExpiredSessions();
        if (db.countActiveSessions() > 0) {
          throw new SelError('ACTIVE_SESSIONS_EXIST');
        }

        const result = db.setActiveContentPack(pack);
        const auditId = db.insertTeacherAuditLog({
          actorTeacherId: req.teacher.teacherId,
          actorRole: req.teacher.role,
          action: 'REPLACE_CONTENT_PACK',
          classId: null,
          detail: {
            previousVersion: result.previousVersion,
            activeVersion: result.activeVersion,
            contentOrigin: result.contentOrigin,
          },
        });

        return res.status(200).json({
          activeVersion: makeFullConfigVersion(result.activeVersion, pack.researchDefVersion),
          previousVersion: result.previousVersion
            ? makeFullConfigVersion(result.previousVersion, RESEARCH_DEF_VERSION)
            : null,
          contentOrigin: result.contentOrigin,
          auditId,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  // 10. GET /api/teacher/crisis-flags
  router.get('/crisis-flags', auth.requireTeacherAuth(), (req, res, next) => {
    try {
      const { classId, level, status } = req.query;
      if (classId) {
        auth.assertTeacherClassScope(req.teacher, String(classId));
      }
      if (level && !CRISIS_LEVELS.includes(String(level))) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'level' });
      }
      if (status && status !== 'open' && status !== 'resolved') {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'status' });
      }

      const allowed = auth.getTeacherAllowedClassIdsForQuery(req.teacher);
      const flags = db.listCrisisFlags({
        allowedClassIds: allowed,
        classId: classId ? String(classId) : null,
        level: level ? String(level) : null,
        status: status ? String(status) : null,
      });

      return res.status(200).json({ flags });
    } catch (err) {
      return next(err);
    }
  });

  // 11. PATCH /api/teacher/crisis-flags/:flagId（受控處置代碼，嚴拒自由文字 teacher_note）
  router.patch('/crisis-flags/:flagId', auth.requireTeacherAuth(), (req, res, next) => {
    try {
      const body = req.body || {};
      for (const k of Object.keys(body)) {
        if (FORBIDDEN_CRISIS_NOTE_KEYS.has(k.toLowerCase())) {
          throw new SelError('INVALID_PAYLOAD', '危機處置僅接受受控代碼，禁止傳入自由文字備註。', {
            field: k,
          });
        }
      }
      if (!CRISIS_RESOLUTION_CODES.includes(body.crisisResolution)) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'crisisResolution' });
      }

      const flag = db.getCrisisFlagById(req.params.flagId);
      if (!flag) throw new SelError('NOT_FOUND');

      auth.assertTeacherClassScope(req.teacher, flag.classId);

      const updated = db.resolveCrisisFlag(flag.flagId, {
        crisisResolution: body.crisisResolution,
        resolvedByTeacherId: req.teacher.teacherId,
      });

      const auditId = db.insertTeacherAuditLog({
        actorTeacherId: req.teacher.teacherId,
        actorRole: req.teacher.role,
        action: 'RESOLVE_CRISIS_FLAG',
        classId: flag.classId,
        detail: {
          flagId: flag.flagId,
          sessionId: flag.sessionId,
          crisisResolution: body.crisisResolution,
        },
      });

      return res.status(200).json({ flag: updated, auditId });
    } catch (err) {
      return next(err);
    }
  });

  // 12. GET /api/teacher/export.csv（51 欄固定表頭＋UTF-8 BOM＋公式跳脫＋匯出稽核）
  router.get('/export.csv', auth.requireTeacherAuth(), (req, res, next) => {
    try {
      const { classId, unit, from, to } = req.query;
      if (classId) {
        auth.assertTeacherClassScope(req.teacher, String(classId));
      }
      if (unit !== undefined && unit !== '' && !UNITS.includes(Number(unit))) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'unit' });
      }

      const allowed = auth.getTeacherAllowedClassIdsForQuery(req.teacher);
      const rows = db.listSessionsForExport({
        allowedClassIds: allowed,
        classId: classId ? String(classId) : null,
        unit: unit !== undefined && unit !== '' ? Number(unit) : null,
        from: from ? String(from) : null,
        to: to ? String(to) : null,
      });

      db.insertTeacherAuditLog({
        actorTeacherId: req.teacher.teacherId,
        actorRole: req.teacher.role,
        action: 'EXPORT_CSV',
        classId: classId ? String(classId) : null,
        detail: {
          rowCount: rows.length,
          unit: unit !== undefined && unit !== '' ? Number(unit) : null,
        },
      });

      const csv = buildExportCsv(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sel-export.csv"');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(csv);
    } catch (err) {
      return next(err);
    }
  });

  // 14. GET /api/teacher/samples/export.enc.jsonl（限 research_admin＋匯出前清掃到期＋零明文＋稽核）
  router.get(
    '/samples/export.enc.jsonl',
    auth.requireTeacherAuth({ role: 'research_admin' }),
    (req, res, next) => {
      try {
        const { classId, unit, from, to } = req.query;
        if (classId && String(classId) !== '*') {
          auth.assertTeacherClassScope(req.teacher, String(classId));
        }
        if (unit !== undefined && unit !== '' && !UNITS.includes(Number(unit))) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'unit' });
        }

        // 匯出前強制清掃逾期樣本列（永不匯出到期資料）
        const purgeRes = db.purgeExpiredRawCodingSamples(formatTaipeiIso(config.now()));
        if (purgeRes.purgedCount > 0) {
          logger?.info({
            source: 'retention_purge',
            purgedCount: purgeRes.purgedCount,
          });
        }

        const allowed = auth.getTeacherAllowedClassIdsForQuery(req.teacher);
        if (Array.isArray(allowed) && allowed.length === 0) {
          throw new SelError('FORBIDDEN_CLASS_SCOPE');
        }

        const effectiveClassId = classId && String(classId) !== '*' ? String(classId) : null;
        const rows = db.listRawCodingSamplesForExport({
          allowedClassIds: allowed,
          classId: effectiveClassId,
          unit: unit !== undefined && unit !== '' ? Number(unit) : null,
          from: from ? String(from) : null,
          to: to ? String(to) : null,
        });

        const ndjson = rows.length > 0 ? `${rows.map((r) => JSON.stringify(r)).join('\n')}\n` : '';
        const batchSha256 = crypto.createHash('sha256').update(ndjson, 'utf8').digest('hex');
        const pubkeyFingerprint =
          rows[0]?.pubkeyFingerprint || config.rawExportPubkeyFingerprint || null;

        db.insertTeacherAuditLog({
          actorTeacherId: req.teacher.teacherId,
          actorRole: req.teacher.role,
          action: 'EXPORT_ENCRYPTED_RAW_SAMPLES',
          classId: effectiveClassId,
          detail: {
            exportedCount: rows.length,
            unitFilter: unit !== undefined && unit !== '' ? Number(unit) : null,
            pubkeyFingerprint,
            batchSha256,
          },
        });

        const yyyymmdd = formatTaipeiIso(config.now()).slice(0, 10).replace(/-/g, '');
        const safeClassSlug = (effectiveClassId || 'all').replace(/[^a-zA-Z0-9_-]/g, '_');
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="withu-sel-samples-${safeClassSlug}-${yyyymmdd}.enc.jsonl"`
        );
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(ndjson);
      } catch (err) {
        return next(err);
      }
    }
  );

  // 15. POST /api/teacher/samples/purge（限 research_admin＋嚴格 CSRF＋確認碼＋撤回同意銷毀＋稽核）
  router.post(
    '/samples/purge',
    auth.requireTeacherAuth({ role: 'research_admin' }),
    (req, res, next) => {
      try {
        const body = req.body || {};
        if (body.confirmCode !== RAW_SAMPLE_PURGE_CONFIRM_CODE) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'confirmCode' });
        }
        if (!RAW_SAMPLE_PURGE_REASON_CODES.includes(body.reasonCode)) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'reasonCode' });
        }

        const allowed = auth.getTeacherAllowedClassIdsForQuery(req.teacher);
        if (Array.isArray(allowed) && allowed.length === 0) {
          throw new SelError('FORBIDDEN_CLASS_SCOPE');
        }

        const rawClassId = body.classId !== undefined && body.classId !== null ? String(body.classId).trim() : '';
        const effectiveClassId = rawClassId && rawClassId !== '*' ? rawClassId : null;
        if (effectiveClassId) {
          auth.assertTeacherClassScope(req.teacher, effectiveClassId);
        } else if (body.reasonCode !== 'study_closed' && !rawClassId) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'classId' });
        }

        const beforeIso = body.beforeIso !== undefined && body.beforeIso !== null ? String(body.beforeIso).trim() : null;
        if (beforeIso && !Number.isFinite(Date.parse(beforeIso))) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'beforeIso' });
        }

        const studyCode = body.studyCode !== undefined && body.studyCode !== null ? String(body.studyCode).trim() : null;
        if (body.reasonCode === 'parent_consent_withdrawn' && !studyCode) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'studyCode' });
        }

        const purgeResult = db.purgeRawCodingSamples({
          classId: effectiveClassId,
          beforeIso,
          studyCode,
          withdrawConsent: body.reasonCode === 'parent_consent_withdrawn',
        });

        const auditId = db.insertTeacherAuditLog({
          actorTeacherId: req.teacher.teacherId,
          actorRole: req.teacher.role,
          action: 'PURGE_RAW_SAMPLES',
          classId: effectiveClassId,
          detail: {
            reasonCode: body.reasonCode,
            purgedCount: purgeResult.purgedCount,
            studyCode: studyCode || null,
            consentWithdrawn: purgeResult.consentWithdrawn,
          },
        });

        logger?.info({
          source: 'retention_purge',
          purgedCount: purgeResult.purgedCount,
        });

        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({
          purgedCount: purgeResult.purgedCount,
          reasonCode: body.reasonCode,
          consentWithdrawn: purgeResult.consentWithdrawn,
          auditId,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
