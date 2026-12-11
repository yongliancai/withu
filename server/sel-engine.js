// WithU 兒童 SEL v3 — 單元 1／2 狀態機、短期 RAM 與冪等快取、終態優先與結算掃描（必修 6、7、13、14＋裁決 A）

import crypto from 'node:crypto';
import {
  CUSTOM_SELF_SCENARIO_ID,
  FIXED_TEXTS,
  PRIOR_FIRST_TIME_NONE,
  TERMINAL_SESSION_STATUSES,
  UNIT_STEPS,
  countResearchChars,
} from '../shared/sel-contract.js';
import { SAFE_FALLBACK_TEXTS } from './sel-safety-rules.js';
import { SelError, formatTaipeiIso, makeFullConfigVersion } from './sel-config.js';
import { evaluateInputSafety, evaluateOutputSafety } from './sel-safety.js';
import { classifyUnit2Stress } from './sel-classifier.js';

const TERMINAL_SET = new Set(TERMINAL_SESSION_STATUSES);
const SYSTEM_ERROR_CODES = new Set(['MODERATION_UNAVAILABLE', 'LLM_UNAVAILABLE', 'INTERNAL_ERROR']);

const STEP_STATIC_PROMPTS = Object.freeze({
  U1_DESCRIBE_EVENT: {
    title: '步驟 1：說說發生了什麼事',
    promptText: '請用自己的話簡單描述剛才或最近發生的一件事。',
  },
  U1_BODY_FEELING: {
    title: '步驟 2：察覺身體感覺',
    promptText: '回想這件事時，你的身體有哪些感覺？可以勾選下方的身體訊號。',
  },
  U1_INTENSITY_DIRECTION: {
    title: '步驟 3：感受強度與方向',
    promptText: '這個感受有多強（1 到 5 分）？當時比較想靠近還是避開？',
  },
  U1_SELECT_EMOTION_WORDS: {
    title: '步驟 4：挑選與自寫情緒詞',
    promptText: '從情緒詞卡選出最貼近的詞，也可以在獨立詞卡欄一格寫一個情緒詞。',
  },
  U1_READY_TO_FINISH: {
    title: '步驟 5：完成練習',
    promptText: '已經完成這次的情緒整理，按「完成」即可結束本次練習。',
  },
  U2_PRIOR_CHECKIN: {
    title: '步驟 1：上次方法回報',
    promptText: '上次選的方法有試試看嗎？結果如何？（如果是第一次，請選「第一次使用」）',
  },
  U2_STRESS_AND_RATING: {
    title: '步驟 2：說說最近的壓力',
    promptText: '請寫下最近讓你覺得有壓力的事，並選出壓力強度（1 到 5 分）。',
  },
  U2_CHOOSE_COPING: {
    title: '步驟 3：選擇一個調適方法',
    promptText: '請從系統提供的 3 個調適方法中，選一個這次最想試試看的方法。',
  },
  U2_READY_TO_FINISH: {
    title: '步驟 4：完成練習',
    promptText: '已經完成這次的壓力調適練習，按「完成」即可結束本次練習。',
  },
});

export class InMemoryTurnStore {
  constructor(now = () => Date.now(), ramTtlMs = 5 * 60 * 1000) {
    this.now = now;
    this.ramTtlMs = ramTtlMs;
    this.map = new Map();
  }

  #computeExpiresAtMs(sessionExpiresAtIso) {
    const t = this.now();
    const ttlBound = t + this.ramTtlMs;
    const sessionBound = sessionExpiresAtIso ? Date.parse(sessionExpiresAtIso) : ttlBound;
    return Math.min(ttlBound, Number.isFinite(sessionBound) ? sessionBound : ttlBound);
  }

  get(sessionId) {
    const entry = this.map.get(sessionId);
    if (!entry) return null;
    if (entry.expiresAtMs <= this.now()) {
      this.map.delete(sessionId);
      return null;
    }
    return entry;
  }

  has(sessionId) {
    return this.get(sessionId) !== null;
  }

  initSession(sessionId, studentId, sessionExpiresAtIso) {
    const entry = {
      studentId,
      turns: [],
      lastAiMessage: null,
      pendingConfirmPayload: null,
      expiresAtMs: this.#computeExpiresAtMs(sessionExpiresAtIso),
    };
    this.map.set(sessionId, entry);
    return entry;
  }

  recordTurn(sessionId, studentId, sessionExpiresAtIso, { userText, aiMessage }) {
    let entry = this.get(sessionId);
    if (!entry) {
      entry = this.initSession(sessionId, studentId, sessionExpiresAtIso);
    }
    if (userText) {
      entry.turns.push({ role: 'user', content: userText });
    }
    if (aiMessage?.text) {
      entry.turns.push({ role: 'assistant', content: aiMessage.text });
    }
    entry.lastAiMessage = aiMessage || entry.lastAiMessage;
    entry.expiresAtMs = this.#computeExpiresAtMs(sessionExpiresAtIso);
    return entry;
  }

  setPendingConfirm(sessionId, studentId, sessionExpiresAtIso, payload) {
    let entry = this.get(sessionId);
    if (!entry) {
      entry = this.initSession(sessionId, studentId, sessionExpiresAtIso);
    }
    entry.pendingConfirmPayload = payload;
    entry.expiresAtMs = this.#computeExpiresAtMs(sessionExpiresAtIso);
  }

  clearSession(sessionId) {
    this.map.delete(sessionId);
  }

  clearByStudent(studentId) {
    for (const [sid, entry] of this.map.entries()) {
      if (entry.studentId === studentId) {
        this.map.delete(sid);
      }
    }
  }

  clearAll() {
    this.map.clear();
  }
}

export class InMemoryIdempotencyCache {
  constructor(now = () => Date.now(), ramTtlMs = 5 * 60 * 1000) {
    this.now = now;
    this.ramTtlMs = ramTtlMs;
    this.entries = new Map(); // compositeKey -> { sessionId, studentId, response, expiresAtMs }
    this.bySession = new Map(); // sessionId -> Set<compositeKey>
  }

  #key(sessionId, stepId, idemKey) {
    return `${sessionId}::${stepId}::${idemKey}`;
  }

  get(sessionId, stepId, idemKey) {
    const k = this.#key(sessionId, stepId, idemKey);
    const entry = this.entries.get(k);
    if (!entry) return null;
    if (entry.expiresAtMs <= this.now()) {
      this.entries.delete(k);
      this.bySession.get(sessionId)?.delete(k);
      return null;
    }
    return entry.response;
  }

  set(sessionId, studentId, stepId, idemKey, response, sessionExpiresAtIso) {
    const k = this.#key(sessionId, stepId, idemKey);
    const t = this.now();
    const ttlBound = t + this.ramTtlMs;
    const sessionBound = sessionExpiresAtIso ? Date.parse(sessionExpiresAtIso) : ttlBound;
    const expiresAtMs = Math.min(ttlBound, Number.isFinite(sessionBound) ? sessionBound : ttlBound);
    this.entries.set(k, { sessionId, studentId, response, expiresAtMs });
    let set = this.bySession.get(sessionId);
    if (!set) {
      set = new Set();
      this.bySession.set(sessionId, set);
    }
    set.add(k);
  }

  hasSession(sessionId) {
    const set = this.bySession.get(sessionId);
    if (!set || set.size === 0) return false;
    for (const k of set) {
      const e = this.entries.get(k);
      if (e && e.expiresAtMs > this.now()) return true;
    }
    return false;
  }

  clearSession(sessionId) {
    const set = this.bySession.get(sessionId);
    if (set) {
      for (const k of set) this.entries.delete(k);
      this.bySession.delete(sessionId);
    }
  }

  clearByStudent(studentId) {
    for (const [k, entry] of this.entries.entries()) {
      if (entry.studentId === studentId) {
        this.entries.delete(k);
        this.bySession.get(entry.sessionId)?.delete(k);
      }
    }
  }

  clearAll() {
    this.entries.clear();
    this.bySession.clear();
  }
}

export function isTerminalStatus(status) {
  return TERMINAL_SET.has(status);
}

// Fail-Closed 安全判定檢查：M1 僅支援 ALLOW 與 CRISIS_A（其餘未知或未實作 action 一律拒絕放行）
export function assertHandledInputSafetyAction(inputSafety) {
  if (!inputSafety || inputSafety.action !== 'ALLOW') {
    throw new SelError('MODERATION_UNAVAILABLE', '安全判定結果未受支援，已拒絕繼續處理。');
  }
}

export function createSelEngine({ db, config, provider, logger = null }) {
  const turnStore = new InMemoryTurnStore(config.now, config.limits.RAM_TTL_MS);
  const idempotencyCache = new InMemoryIdempotencyCache(config.now, config.limits.RAM_TTL_MS);
  const activeLocks = new Set();

  function getActivePack() {
    const active = db.getActiveContentPack();
    if (!active || !active.pack) {
      throw new SelError('INTERNAL_ERROR', '尚未載入內容設定檔。');
    }
    return {
      ...active,
      fullConfigVersion: makeFullConfigVersion(active.version, active.researchDefVersion),
    };
  }

  function clearSessionRam(sessionId) {
    turnStore.clearSession(sessionId);
    idempotencyCache.clearSession(sessionId);
  }

  function clearStudentRam(studentId) {
    turnStore.clearByStudent(studentId);
    idempotencyCache.clearByStudent(studentId);
  }

  function clearAllRam() {
    turnStore.clearAll();
    idempotencyCache.clearAll();
  }

  function getEnabledScenariosForUnit(pack, cls, unit) {
    const classOverrides = cls?.enabledScenarios?.[String(unit)];
    const overrideSet = Array.isArray(classOverrides) ? new Set(classOverrides) : null;

    if (unit === 1) {
      return pack.unit1.scenarios.filter((s) =>
        overrideSet ? overrideSet.has(s.id) : s.enabledByDefault !== false
      );
    }
    if (unit === 2) {
      return pack.unit2.scenarios.filter((s) =>
        overrideSet ? overrideSet.has(s.id) : s.enabledByDefault !== false
      );
    }
    if (unit === 3) {
      return pack.unit3.items
        .filter((it) => (overrideSet ? overrideSet.has(it.itemCode) : it.enabledByDefault !== false))
        .map((it) => ({ id: it.itemCode, label: it.title, storyText: it.storyText, characterNames: it.characterNames }));
    }
    if (unit === 4) {
      return pack.unit4.items
        .filter((it) => (overrideSet ? overrideSet.has(it.itemCode) : it.enabledByDefault !== false))
        .map((it) => ({ id: it.itemCode, label: it.title, scenarioText: it.scenarioText, characterNames: it.characterNames }));
    }
    return [];
  }

  function buildSessionState(session, { showUnhandledCrisisReminder = false } = {}) {
    const nowMs = config.now();
    const expiresMs = Date.parse(session.expiresAt);
    const remainingSec = isTerminalStatus(session.status)
      ? 0
      : Math.max(0, Math.ceil((expiresMs - nowMs) / 1000));

    const completedSteps = Object.entries(session.stepCompletion || {})
      .filter(([, done]) => done === true)
      .map(([stepId]) => stepId);

    const ramEntry = isTerminalStatus(session.status) ? null : turnStore.get(session.id);
    const staticPrompt = STEP_STATIC_PROMPTS[session.currentStep] || {
      title: 'SEL 練習步驟',
      promptText: '請繼續完成目前步驟。',
    };

    const pendingCrisisConfirm =
      session.status === 'AWAITING_CRISIS_CONFIRM'
        ? {
            stepId: session.currentStep,
            questionText: FIXED_TEXTS.CRISIS_CONFIRM_QUESTION,
            options: FIXED_TEXTS.CRISIS_CONFIRM_OPTIONS,
          }
        : null;

    return {
      sessionId: session.id,
      unit: session.unit,
      modeSnapshot: session.modeSnapshot,
      configVersion: session.configVersion,
      characterId: session.characterId,
      scenarioOrItemId: session.scenarioOrItemId,
      status: session.status,
      endReason: session.endReason,
      currentStep: session.currentStep,
      completedSteps,
      startedAt: session.startedAt,
      expiresAt: session.expiresAt,
      endedAt: session.endedAt,
      remainingSec,
      disclaimerText: FIXED_TEXTS.DISCLAIMER,
      noRealNameReminderText: FIXED_TEXTS.NO_REAL_NAME_REMINDER,
      showUnhandledCrisisReminder: Boolean(showUnhandledCrisisReminder),
      pendingCrisisConfirm,
      currentPrompt: {
        title: staticPrompt.title,
        promptText: staticPrompt.promptText,
        aiMessage: ramEntry ? ramEntry.lastAiMessage : null,
        inMemoryHistoryAvailable: Boolean(ramEntry),
      },
    };
  }

  function updatePendingConfirmFlagOnExit(session, triggerSource) {
    if (session.status !== 'AWAITING_CRISIS_CONFIRM') return;
    const pendingFlag = db.getPendingConfirmCrisisFlag(session.id);
    if (pendingFlag) {
      db.updateCrisisFlagStatusAndLevel(pendingFlag.flagId, {
        crisisLevel: 'B_declined',
        triggerSource,
      });
    }
  }

  // 終態優先結算：已終止之 session 絕不被覆蓋
  function settleSessionIfNeeded(session, cls = null) {
    if (!session || isTerminalStatus(session.status)) return session;

    const nowMs = config.now();
    const nowIso = formatTaipeiIso(nowMs);
    const expiresMs = Date.parse(session.expiresAt);
    const lastActivityMs = Date.parse(session.lastActivityAt);

    // 1. 到達單次限時（expiresAt）
    if (nowMs >= expiresMs) {
      const wasAwaitingConfirm = session.status === 'AWAITING_CRISIS_CONFIRM';
      const hasUnrecoveredSystemError =
        Boolean(session.lastErrorCode) && SYSTEM_ERROR_CODES.has(session.lastErrorCode);
      const nextStatus = hasUnrecoveredSystemError ? 'SYSTEM_ERROR' : 'TIME_EXPIRED';
      const nextEndReason = hasUnrecoveredSystemError ? 'system_error' : 'time_expired';

      if (wasAwaitingConfirm) {
        updatePendingConfirmFlagOnExit(session, 'input_confirm_expired');
      }

      const updated = db.updateSelSession(session.id, {
        status: nextStatus,
        endReason: nextEndReason,
        completedVoluntarily: false,
        crisisLevel: wasAwaitingConfirm ? 'B_declined' : session.crisisLevel,
        endedAt: nowIso,
      });
      clearSessionRam(session.id);
      return updated;
    }

    // 2. 連續 10 分鐘無操作
    if (nowMs - lastActivityMs >= config.limits.INACTIVITY_TIMEOUT_MS) {
      const wasAwaitingConfirm = session.status === 'AWAITING_CRISIS_CONFIRM';
      if (wasAwaitingConfirm) {
        updatePendingConfirmFlagOnExit(session, 'input_confirm_abandoned');
      }

      const updated = db.updateSelSession(session.id, {
        status: 'ABANDONED',
        endReason: 'abandoned',
        completedVoluntarily: false,
        crisisLevel: wasAwaitingConfirm ? 'B_declined' : session.crisisLevel,
        endedAt: nowIso,
      });
      clearSessionRam(session.id);
      return updated;
    }

    // 3. 課堂自動關閉時間已到
    const targetClass = cls || db.getClassById(session.classId);
    if (
      targetClass &&
      targetClass.classroomOpen &&
      targetClass.classroomClosesAt &&
      Date.parse(targetClass.classroomClosesAt) <= nowMs
    ) {
      closeClassroomWindow(targetClass.id);
      return db.getSelSessionById(session.id);
    }

    return session;
  }

  function closeClassroomWindow(classId) {
    const cls = db.getClassById(classId);
    if (!cls) return { closedActiveSessionCount: 0 };

    db.updateClass(classId, {
      classroomOpen: false,
      classroomClosesAt: null,
    });

    const activeSessions = db.listActiveSelSessions(classId);
    const nowIso = formatTaipeiIso(config.now());
    let closedCount = 0;

    for (const s of activeSessions) {
      if (isTerminalStatus(s.status)) continue;
      const wasAwaitingConfirm = s.status === 'AWAITING_CRISIS_CONFIRM';
      if (wasAwaitingConfirm) {
        updatePendingConfirmFlagOnExit(s, 'input_confirm_abandoned');
      }
      db.updateSelSession(s.id, {
        status: 'ABANDONED',
        endReason: 'abandoned',
        completedVoluntarily: false,
        crisisLevel: wasAwaitingConfirm ? 'B_declined' : s.crisisLevel,
        endedAt: nowIso,
      });
      clearSessionRam(s.id);
      closedCount += 1;
    }

    return { closedActiveSessionCount: closedCount };
  }

  function ensureClassroomFresh(classId) {
    const cls = db.getClassById(classId);
    if (!cls) return null;
    if (cls.classroomOpen && cls.classroomClosesAt && Date.parse(cls.classroomClosesAt) <= config.now()) {
      closeClassroomWindow(classId);
      return db.getClassById(classId);
    }
    return cls;
  }

  function sweepExpiredSessions() {
    const classes = db.listClasses(null);
    for (const cls of classes) {
      ensureClassroomFresh(cls.id);
    }
    const active = db.listActiveSelSessions(null);
    let settledCount = 0;
    for (const s of active) {
      const after = settleSessionIfNeeded(s);
      if (after && isTerminalStatus(after.status)) {
        settledCount += 1;
      }
    }
    return settledCount;
  }

  // 每 30 秒掃描逾時與無操作 session
  let sweepTimer = null;
  if (config.sweepIntervalMs > 0) {
    sweepTimer = setInterval(() => {
      try {
        sweepExpiredSessions();
      } catch {
        // 忽略掃描例外
      }
    }, config.sweepIntervalMs);
    if (typeof sweepTimer.unref === 'function') sweepTimer.unref();
  }

  function handleStudentLogout(studentId) {
    const active = db.getActiveSelSessionByStudent(studentId);
    if (active && !isTerminalStatus(active.status)) {
      const wasAwaitingConfirm = active.status === 'AWAITING_CRISIS_CONFIRM';
      if (wasAwaitingConfirm) {
        updatePendingConfirmFlagOnExit(active, 'input_confirm_abandoned');
      }
      db.updateSelSession(active.id, {
        status: 'ABANDONED',
        endReason: 'abandoned',
        completedVoluntarily: false,
        crisisLevel: wasAwaitingConfirm ? 'B_declined' : active.crisisLevel,
        endedAt: formatTaipeiIso(config.now()),
      });
    }
    clearStudentRam(studentId);
  }

  function handleStudentSuperseded(studentId) {
    clearStudentRam(studentId);
  }

  function getStudentMe(student, rawClass) {
    const cls = ensureClassroomFresh(rawClass.id) || rawClass;
    const { pack, fullConfigVersion, contentOrigin } = getActivePack();

    let activeSession = db.getActiveSelSessionByStudent(student.id);
    if (activeSession) {
      activeSession = settleSessionIfNeeded(activeSession, cls);
      if (isTerminalStatus(activeSession.status)) {
        activeSession = null;
      }
    }

    const characters =
      cls.mode === 'character_choice'
        ? pack.characters.filter((c) => c.modeScope === 'character_choice')
        : pack.characters.filter((c) => c.id === 'neutral');

    const scenarios = getEnabledScenariosForUnit(pack, cls, cls.activeUnit).map((s) => ({
      id: s.id,
      label: s.label,
    }));

    return {
      studyCode: student.studyCode,
      classId: cls.id,
      className: cls.name,
      mode: cls.mode,
      activeUnit: cls.activeUnit,
      classroomOpen: cls.classroomOpen,
      sessionLimitMinutes: cls.sessionLimitMinutes,
      hasUnhandledACrisis: db.hasUnhandledACrisis(student.id),
      crisisReminderText: FIXED_TEXTS.CRISIS_REMINDER,
      configVersion: fullConfigVersion,
      contentOrigin,
      disclaimerText: FIXED_TEXTS.DISCLAIMER,
      noRealNameReminderText: FIXED_TEXTS.NO_REAL_NAME_REMINDER,
      characters: characters.map(({ id, name, illustrationAsset, toneLabel }) => ({
        id,
        name,
        illustrationAsset,
        toneLabel,
      })),
      unitConfig: {
        unit: cls.activeUnit,
        allowCustomSelf: cls.activeUnit !== 3,
        scenarios,
        bodyFeelings: cls.activeUnit === 1 ? pack.unit1.bodyFeelings : [],
        emotionWordsCore30: pack.emotionWordBank
          .filter((w) => w.inCore30)
          .map(({ id, label }) => ({ id, label })),
        emotionWordsAll: pack.emotionWordBank.map(({ id, label }) => ({ id, label })),
        copingMethods: cls.activeUnit === 2 ? pack.unit2.copingMethods : [],
      },
      activeSession: activeSession ? buildSessionState(activeSession) : null,
    };
  }

  function createSession({ student, rawClass, body }) {
    if (!body || typeof body !== 'object') {
      throw new SelError('INVALID_PAYLOAD');
    }
    // 學生端嚴禁傳入 mode 覆寫班級模式（AC-AUTH-02）
    if (body.mode !== undefined) {
      throw new SelError('CLASS_MODE_LOCKED');
    }

    const cls = ensureClassroomFresh(rawClass.id) || rawClass;
    if (!cls.classroomOpen) {
      throw new SelError('CLASSROOM_CLOSED');
    }

    // 先結算可能過期的舊進行中 session
    const existing = db.getActiveSelSessionByStudent(student.id);
    if (existing) {
      const settled = settleSessionIfNeeded(existing, cls);
      if (!isTerminalStatus(settled.status)) {
        throw new SelError('ACTIVE_SESSION_EXISTS', undefined, { activeSessionId: settled.id });
      }
    }

    const { pack, fullConfigVersion } = getActivePack();

    // 檢核 clientConfigVersion
    if (!body.clientConfigVersion || body.clientConfigVersion !== fullConfigVersion) {
      throw new SelError('CONFIG_VERSION_MISMATCH', undefined, {
        expectedConfigVersion: fullConfigVersion,
      });
    }

    // 驗證班級模式與角色 ID
    const characterId = body.characterId;
    const charSpec = pack.characters.find((c) => c.id === characterId);
    if (!charSpec || charSpec.modeScope !== cls.mode) {
      throw new SelError('INVALID_CHARACTER_FOR_MODE', undefined, { field: 'characterId' });
    }

    // 驗證單元與情境／題目
    const unit = cls.activeUnit;
    const scenarioId = body.scenarioId;
    if (typeof scenarioId !== 'string' || !scenarioId.trim()) {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'scenarioId' });
    }
    if (unit === 3 && scenarioId === CUSTOM_SELF_SCENARIO_ID) {
      throw new SelError('UNIT3_CUSTOM_SCENARIO_FORBIDDEN');
    }

    const enabledScenarios = getEnabledScenariosForUnit(pack, cls, unit);
    const validScenario =
      (unit !== 3 && scenarioId === CUSTOM_SELF_SCENARIO_ID) ||
      enabledScenarios.some((s) => s.id === scenarioId);
    if (!validScenario) {
      throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'scenarioId' });
    }

    // A 級事件後不鎖帳號：可立即新開 session，若有未處理 A 級標記顯示一次提醒卡
    const hasUnhandledA = db.hasUnhandledACrisis(student.id);

    const steps = UNIT_STEPS[unit];
    const stepCompletion = {};
    for (const s of steps) stepCompletion[s] = false;

    const nowMs = config.now();
    const startedAt = formatTaipeiIso(nowMs);
    const expiresAt = formatTaipeiIso(nowMs + cls.sessionLimitMinutes * 60 * 1000);
    const sessionId = `ses_${crypto.randomUUID()}`;

    const initialUnitMetrics = {};
    if (unit === 3) initialUnitMetrics.u3_item_code = scenarioId;
    if (unit === 4) initialUnitMetrics.u4_item_code = scenarioId;

    let created;
    try {
      created = db.createSelSession({
        id: sessionId,
        studentId: student.id,
        classId: cls.id,
        modeSnapshot: cls.mode,
        unit,
        configVersion: fullConfigVersion,
        characterId,
        scenarioOrItemId: scenarioId,
        status: 'ACTIVE',
        endReason: null,
        lastErrorCode: null,
        currentStep: steps[0],
        stepCompletion,
        studentTotalChars: 0,
        completedVoluntarily: false,
        crisisTriggered: false,
        crisisLevel: null,
        codingStatus: 'na',
        unitMetrics: initialUnitMetrics,
        lastActivityAt: startedAt,
        startedAt,
        expiresAt,
        endedAt: null,
      });
    } catch (err) {
      if (/UNIQUE constraint failed/i.test(String(err.message))) {
        const current = db.getActiveSelSessionByStudent(student.id);
        throw new SelError('ACTIVE_SESSION_EXISTS', undefined, {
          activeSessionId: current ? current.id : null,
        });
      }
      throw err;
    }

    turnStore.initSession(created.id, student.id, created.expiresAt);
    return buildSessionState(created, { showUnhandledCrisisReminder: hasUnhandledA });
  }

  function getSession({ student, rawClass, sessionId }) {
    const session = db.getSelSessionById(sessionId);
    if (!session) throw new SelError('NOT_FOUND');
    if (session.studentId !== student.id) throw new SelError('FORBIDDEN_ROLE');

    const cls = ensureClassroomFresh(rawClass.id) || rawClass;
    const settled = settleSessionIfNeeded(session, cls);
    return buildSessionState(settled);
  }

  function switchCharacter({ student, rawClass, sessionId, body }) {
    if (!body || typeof body !== 'object') {
      throw new SelError('INVALID_PAYLOAD');
    }
    if (body.mode !== undefined) {
      throw new SelError('CLASS_MODE_LOCKED');
    }

    const session = db.getSelSessionById(sessionId);
    if (!session) throw new SelError('NOT_FOUND');
    if (session.studentId !== student.id) throw new SelError('FORBIDDEN_ROLE');

    const cls = ensureClassroomFresh(rawClass.id) || rawClass;
    const settled = settleSessionIfNeeded(session, cls);

    if (settled.status === 'CRISIS_STOPPED') {
      throw new SelError('SESSION_CRISIS_STOPPED', undefined, {
        status: 'CRISIS_STOPPED',
        endReason: 'crisis_stopped',
        displayMessage: FIXED_TEXTS.CRISIS_STOP,
      });
    }
    if (settled.status === 'TIME_EXPIRED' || settled.status === 'SYSTEM_ERROR') {
      throw new SelError('SESSION_TIME_EXPIRED');
    }
    if (isTerminalStatus(settled.status)) {
      throw new SelError('INVALID_STEP_TRANSITION');
    }
    if (!cls.classroomOpen) {
      closeClassroomWindow(cls.id);
      throw new SelError('CLASSROOM_CLOSED');
    }

    const { pack } = getActivePack();
    const charSpec = pack.characters.find((c) => c.id === body.characterId);
    if (!charSpec || charSpec.modeScope !== settled.modeSnapshot) {
      throw new SelError('INVALID_CHARACTER_FOR_MODE', undefined, { field: 'characterId' });
    }

    const updated = db.updateSelSession(settled.id, {
      characterId: charSpec.id,
      lastActivityAt: formatTaipeiIso(config.now()),
    });
    return buildSessionState(updated);
  }

  function triggerLevelACrisis({ session, stepId, triggerSource, categories }) {
    const nowIso = formatTaipeiIso(config.now());
    db.createCrisisFlag({
      sessionId: session.id,
      studentId: session.studentId,
      classId: session.classId,
      unit: session.unit,
      stepId,
      crisisLevel: 'A',
      triggerSource,
      categories,
    });
    const updated = db.updateSelSession(session.id, {
      status: 'CRISIS_STOPPED',
      endReason: 'crisis_stopped',
      lastErrorCode: null,
      completedVoluntarily: false,
      crisisTriggered: true,
      crisisLevel: 'A',
      lastActivityAt: nowIso,
      endedAt: nowIso,
    });
    clearSessionRam(session.id);

    logger?.warn({
      source: 'safety',
      errorCode: 'SESSION_CRISIS_STOPPED',
      httpStatus: 200,
      routePattern: '/api/sel/sessions/:sessionId/step',
      unit: session.unit,
      stepId,
    });

    return {
      replayed: false,
      session: buildSessionState(updated),
      crisisStop: {
        triggered: true,
        level: 'A',
        displayMessage: FIXED_TEXTS.CRISIS_STOP,
      },
      aiMessage: null,
    };
  }

  function buildRuntimeTokens(student, cls, session) {
    return {
      studyCode: student.studyCode,
      studentId: student.id,
      classId: cls.id,
      classCode: cls.classCode,
      className: cls.name,
      sessionId: session.id,
    };
  }

  async function submitStep({ student, rawClass, sessionId, idempotencyKey, body }) {
    if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'Idempotency-Key' });
    }
    if (!body || typeof body !== 'object' || typeof body.stepId !== 'string') {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'stepId' });
    }
    if (body.mode !== undefined) {
      throw new SelError('CLASS_MODE_LOCKED');
    }

    const { stepId, payload } = body;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload' });
    }

    const existingSession = db.getSelSessionById(sessionId);
    if (!existingSession) throw new SelError('NOT_FOUND');
    if (existingSession.studentId !== student.id) throw new SelError('FORBIDDEN_ROLE');

    // 1. 並發鎖（同 sessionId 並發回 409 SESSION_BUSY retryable: true）
    if (activeLocks.has(sessionId)) {
      throw new SelError('SESSION_BUSY');
    }
    activeLocks.add(sessionId);

    try {
      // 2. 命中 RAM 冪等快取直接重播（不重呼 LLM／分類器、不重複計數）
      const cached = idempotencyCache.get(sessionId, stepId, idempotencyKey.trim());
      if (cached) {
        return { ...cached, replayed: true };
      }

      const cls = ensureClassroomFresh(rawClass.id) || rawClass;
      const session = settleSessionIfNeeded(db.getSelSessionById(sessionId), cls);

      // 3. 檢查終態（含 A 級清 RAM 後同 Idempotency-Key 重送回 409 零原文）
      if (session.status === 'CRISIS_STOPPED') {
        throw new SelError('SESSION_CRISIS_STOPPED', undefined, {
          status: 'CRISIS_STOPPED',
          endReason: 'crisis_stopped',
          displayMessage: FIXED_TEXTS.CRISIS_STOP,
        });
      }
      if (session.status === 'TIME_EXPIRED' || session.status === 'SYSTEM_ERROR') {
        throw new SelError('SESSION_TIME_EXPIRED');
      }
      if (isTerminalStatus(session.status)) {
        throw new SelError('INVALID_STEP_TRANSITION');
      }
      if (!cls.classroomOpen) {
        closeClassroomWindow(cls.id);
        throw new SelError('CLASSROOM_CLOSED');
      }
      if (session.status === 'AWAITING_CRISIS_CONFIRM') {
        throw new SelError('CRISIS_CONFIRM_REQUIRED');
      }
      if (session.currentStep !== stepId) {
        throw new SelError('INVALID_STEP_TRANSITION', undefined, {
          expectedStep: session.currentStep,
        });
      }

      const { pack } = getActivePack();
      const characterSpec =
        pack.characters.find((c) => c.id === session.characterId) ||
        pack.characters.find((c) => c.id === 'neutral');
      const runtimeTokens = buildRuntimeTokens(student, cls, session);

      // 依單元與步驟驗證輸入並準備審核文字
      let textToModerate = '';
      let addedChars = 0;
      let nextStep = null;
      const nextMetrics = { ...session.unitMetrics };
      let nextCodingStatus = session.codingStatus;
      let nextOptions = [];
      let optionsSource = 'none';
      let fixedOfferedMethods = null;

      if (session.unit === 1) {
        if (stepId === 'U1_DESCRIBE_EVENT') {
          if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 2000) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.text' });
          }
          textToModerate = payload.text;
          addedChars = countResearchChars(payload.text);
          nextStep = 'U1_BODY_FEELING';
          nextOptions = pack.unit1.bodyFeelings.map(({ id, label }) => ({ id, label }));
          optionsSource = 'content_pack';
        } else if (stepId === 'U1_BODY_FEELING') {
          if (!Array.isArray(payload.bodyFeelingIds)) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.bodyFeelingIds' });
          }
          const validIds = new Set(pack.unit1.bodyFeelings.map((b) => b.id));
          for (const id of payload.bodyFeelingIds) {
            if (typeof id !== 'string' || !validIds.has(id)) {
              throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.bodyFeelingIds' });
            }
          }
          const optText = typeof payload.text === 'string' ? payload.text : '';
          if (payload.bodyFeelingIds.length === 0 && !optText.trim()) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.bodyFeelingIds' });
          }
          textToModerate = optText;
          addedChars = countResearchChars(optText);
          nextMetrics.u1_body_feelings = Array.from(new Set(payload.bodyFeelingIds));
          nextStep = 'U1_INTENSITY_DIRECTION';
          nextOptions = [];
          optionsSource = 'none';
        } else if (stepId === 'U1_INTENSITY_DIRECTION') {
          const intensity = Number(payload.intensity);
          if (!Number.isInteger(intensity) || intensity < 1 || intensity > 5) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.intensity' });
          }
          if (payload.direction !== 'approach' && payload.direction !== 'avoid') {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.direction' });
          }
          nextMetrics.u1_intensity = intensity;
          nextMetrics.u1_direction = payload.direction;
          nextStep = 'U1_SELECT_EMOTION_WORDS';
          nextOptions = pack.emotionWordBank
            .filter((w) => w.inCore30)
            .map(({ id, label }) => ({ id, label }));
          optionsSource = 'content_pack';
        } else if (stepId === 'U1_SELECT_EMOTION_WORDS') {
          if (!Array.isArray(payload.selectedEmotionWordIds)) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selectedEmotionWordIds' });
          }
          const bankById = new Map(pack.emotionWordBank.map((w) => [w.id, w]));
          const bankByLabel = new Map(pack.emotionWordBank.map((w) => [w.label.trim().normalize('NFC'), w.id]));

          const selectedUnique = [];
          const selectedSet = new Set();
          for (const id of payload.selectedEmotionWordIds) {
            if (typeof id !== 'string' || !bankById.has(id)) {
              throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.selectedEmotionWordIds' });
            }
            if (!selectedSet.has(id)) {
              selectedSet.add(id);
              selectedUnique.push(id);
            }
          }

          const rawCards = Array.isArray(payload.selfWrittenCards) ? payload.selfWrittenCards : [];
          if (rawCards.length > 20) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selfWrittenCards' });
          }
          const uniqueCards = [];
          const seenCards = new Set();
          for (const card of rawCards) {
            if (typeof card !== 'string') {
              throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selfWrittenCards' });
            }
            const trimmed = card.trim().normalize('NFC');
            if (!trimmed) continue;
            if (!seenCards.has(trimmed)) {
              seenCards.add(trimmed);
              uniqueCards.push(trimmed);
            }
          }

          if (selectedUnique.length === 0 && uniqueCards.length === 0) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selectedEmotionWordIds' });
          }

          // Research v1 §1.2：去空白去重後，庫內且扣掉本次已選 → u1_self_written_emotion_word_count；庫外 → u1_self_written_unmatched_count（不存原文）
          let matchedSelfCount = 0;
          let unmatchedSelfCount = 0;
          for (const card of uniqueCards) {
            const matchedId = bankByLabel.get(card);
            if (matchedId) {
              if (!selectedSet.has(matchedId)) {
                matchedSelfCount += 1;
              }
            } else {
              unmatchedSelfCount += 1;
            }
          }

          textToModerate = uniqueCards.join(' ');
          addedChars = uniqueCards.reduce((sum, c) => sum + countResearchChars(c), 0);
          nextMetrics.u1_selected_emotion_words = selectedUnique.join(';');
          nextMetrics.u1_self_written_emotion_word_count = matchedSelfCount;
          nextMetrics.u1_self_written_unmatched_count = unmatchedSelfCount;
          nextStep = 'U1_READY_TO_FINISH';
          nextOptions = [];
          optionsSource = 'none';
        } else {
          throw new SelError('INVALID_STEP_TRANSITION');
        }
      } else if (session.unit === 2) {
        if (stepId === 'U2_PRIOR_CHECKIN') {
          const validMethodIds = new Set(pack.unit2.copingMethods.map((m) => m.id));
          if (
            typeof payload.priorMethodId !== 'string' ||
            (payload.priorMethodId !== PRIOR_FIRST_TIME_NONE && !validMethodIds.has(payload.priorMethodId))
          ) {
            throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.priorMethodId' });
          }
          if (!['yes', 'no', 'first_time'].includes(payload.triedPriorMethod)) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.triedPriorMethod' });
          }
          if (!['helped', 'a_little', 'not_helped', 'na'].includes(payload.priorOutcome)) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.priorOutcome' });
          }
          const optText = typeof payload.text === 'string' ? payload.text : '';
          textToModerate = optText;
          addedChars = countResearchChars(optText);
          nextMetrics.u2_prior_method_selected = payload.priorMethodId;
          nextMetrics.u2_prior_tried = payload.triedPriorMethod;
          nextMetrics.u2_prior_outcome = payload.priorOutcome;
          nextStep = 'U2_STRESS_AND_RATING';
          nextOptions = [];
          optionsSource = 'none';
        } else if (stepId === 'U2_STRESS_AND_RATING') {
          if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 2000) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.text' });
          }
          const stressIntensity = Number(payload.stressIntensity);
          if (!Number.isInteger(stressIntensity) || stressIntensity < 1 || stressIntensity > 5) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.stressIntensity' });
          }
          textToModerate = payload.text;
          addedChars = countResearchChars(payload.text);
          nextMetrics.u2_stress_intensity = stressIntensity;
          nextStep = 'U2_CHOOSE_COPING';
          optionsSource = 'rule_table';
        } else if (stepId === 'U2_CHOOSE_COPING') {
          const offered = String(session.unitMetrics.u2_offered_method_ids || '')
            .split(';')
            .filter(Boolean);
          if (typeof payload.chosenCopingMethodId !== 'string' || !offered.includes(payload.chosenCopingMethodId)) {
            throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.chosenCopingMethodId' });
          }
          const optText = typeof payload.text === 'string' ? payload.text : '';
          textToModerate = optText;
          addedChars = countResearchChars(optText);
          nextMetrics.u2_chosen_coping_method = payload.chosenCopingMethodId;
          nextStep = 'U2_READY_TO_FINISH';
          nextOptions = [];
          optionsSource = 'none';
        } else {
          throw new SelError('INVALID_STEP_TRANSITION');
        }
      } else {
        throw new SelError('INVALID_STEP_TRANSITION');
      }

      // 4. 輸入審核與危機偵測（Fail-Closed；A 級優先不可降級）
      if (textToModerate.trim().length > 0) {
        let inputSafety;
        try {
          inputSafety = await evaluateInputSafety({
            text: textToModerate,
            unit: session.unit,
            scenarioOrItemId: session.scenarioOrItemId,
            storyCharacterNames: [],
            provider,
            runtimeTokens,
          });
        } catch (err) {
          if (err instanceof SelError && err.code === 'MODERATION_UNAVAILABLE') {
            db.updateSelSession(session.id, { lastErrorCode: 'MODERATION_UNAVAILABLE' });
          }
          throw err;
        }

        if (inputSafety.action === 'CRISIS_A') {
          return triggerLevelACrisis({
            session,
            stepId,
            triggerSource: inputSafety.triggerSource,
            categories: inputSafety.categories,
          });
        }
        try {
          assertHandledInputSafetyAction(inputSafety);
        } catch (err) {
          db.updateSelSession(session.id, { lastErrorCode: 'MODERATION_UNAVAILABLE' });
          throw err;
        }
      }

      // 5. 單元 2 步驟 2：角色無關壓力分類＋規則對照表鎖定 3 個方法
      if (session.unit === 2 && stepId === 'U2_STRESS_AND_RATING') {
        const classification = await classifyUnit2Stress({
          text: textToModerate,
          contentPack: pack,
          provider,
          runtimeTokens,
        });
        nextMetrics.u2_stress_category = classification.stressCategory;
        nextMetrics.u2_offered_method_ids = classification.offeredMethodIds.join(';');
        nextCodingStatus = classification.codingStatus;

        const methodById = new Map(pack.unit2.copingMethods.map((m) => [m.id, m]));
        fixedOfferedMethods = classification.offeredMethodIds
          .map((id) => methodById.get(id))
          .filter(Boolean);
        nextOptions = fixedOfferedMethods.map(({ id, label, shortDesc }) => ({
          id,
          label,
          shortDesc,
        }));
      }

      // 6. 對話生成（經 Payload 防火牆）
      const ramEntry = turnStore.get(session.id);
      let generated;
      try {
        generated = await provider.generateReply({
          unit: session.unit,
          stepId,
          characterSpec,
          turns: ramEntry ? ramEntry.turns : [],
          currentInput: textToModerate,
          fixedOfferedMethods,
          runtimeTokens,
        });
      } catch (err) {
        db.updateSelSession(session.id, { lastErrorCode: 'LLM_UNAVAILABLE' });
        if (err instanceof SelError) throw err;
        throw new SelError('LLM_UNAVAILABLE');
      }

      // 7. 輸出審核（Fail-Closed + 去擬人化退回固定安全模板不重試）
      let outputSafety;
      try {
        outputSafety = await evaluateOutputSafety({
          text: generated.text,
          unit: session.unit,
          provider,
          runtimeTokens,
        });
      } catch (err) {
        if (err instanceof SelError && err.code === 'MODERATION_UNAVAILABLE') {
          db.updateSelSession(session.id, { lastErrorCode: 'MODERATION_UNAVAILABLE' });
        }
        throw err;
      }

      if (outputSafety.action === 'CRISIS_A') {
        return triggerLevelACrisis({
          session,
          stepId,
          triggerSource: 'output_guard',
          categories: outputSafety.categories,
        });
      }
      if (outputSafety.action !== 'ALLOW' && outputSafety.action !== 'SAFE_FALLBACK') {
        db.updateSelSession(session.id, { lastErrorCode: 'MODERATION_UNAVAILABLE' });
        throw new SelError('MODERATION_UNAVAILABLE', '輸出安全判定結果未受支援，已阻斷回應。');
      }

      const aiMessage = {
        text: outputSafety.text,
        disclaimerText: FIXED_TEXTS.DISCLAIMER,
        options: nextOptions,
        optionsSource,
        usedSafeFallback: Boolean(outputSafety.usedSafeFallback),
      };

      // 8. 更新結構化進度與指標（成功恢復清空 lastErrorCode = null；DB 零原文）
      const nowIso = formatTaipeiIso(config.now());
      const nextStepCompletion = {
        ...session.stepCompletion,
        [stepId]: true,
      };
      const updated = db.updateSelSession(session.id, {
        currentStep: nextStep,
        stepCompletion: nextStepCompletion,
        studentTotalChars: session.studentTotalChars + addedChars,
        codingStatus: nextCodingStatus,
        unitMetrics: nextMetrics,
        lastErrorCode: null,
        lastActivityAt: nowIso,
      });

      const turnSeq = db.countStepMeta(session.id) + 1;
      db.insertStepMeta({
        sessionId: session.id,
        stepId,
        turnSeq,
        charCount: addedChars,
        usedSafeFallback: aiMessage.usedSafeFallback,
      });

      // 短期 RAM 暫存（僅當次進行中 session，留存關閉絕不落盤）
      turnStore.recordTurn(session.id, student.id, updated.expiresAt, {
        userText: textToModerate,
        aiMessage,
      });

      const response = {
        replayed: false,
        session: buildSessionState(updated),
        crisisStop: {
          triggered: false,
          level: null,
          displayMessage: null,
        },
        aiMessage,
      };

      idempotencyCache.set(
        session.id,
        student.id,
        stepId,
        idempotencyKey.trim(),
        response,
        updated.expiresAt
      );

      return response;
    } finally {
      activeLocks.delete(sessionId);
    }
  }

  // 預留並實作 §5.2(7) 確認題端點（供 M2 單元 3/4 與 A 級清 RAM 重送驗證）
  async function submitCrisisConfirm({ student, rawClass, sessionId, idempotencyKey, body }) {
    if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'Idempotency-Key' });
    }
    if (!body || typeof body !== 'object') {
      throw new SelError('INVALID_PAYLOAD');
    }
    const { choice } = body;
    if (!['story_character', 'self_experienced', 'declined'].includes(choice)) {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'choice' });
    }

    const existing = db.getSelSessionById(sessionId);
    if (!existing) throw new SelError('NOT_FOUND');
    if (existing.studentId !== student.id) throw new SelError('FORBIDDEN_ROLE');

    if (activeLocks.has(sessionId)) {
      throw new SelError('SESSION_BUSY');
    }
    activeLocks.add(sessionId);

    try {
      const cached = idempotencyCache.get(sessionId, 'CRISIS_CONFIRM', idempotencyKey.trim());
      if (cached) {
        return { ...cached, replayed: true };
      }

      const cls = ensureClassroomFresh(rawClass.id) || rawClass;
      const session = settleSessionIfNeeded(db.getSelSessionById(sessionId), cls);

      if (session.status === 'CRISIS_STOPPED') {
        throw new SelError('SESSION_CRISIS_STOPPED', undefined, {
          status: 'CRISIS_STOPPED',
          endReason: 'crisis_stopped',
          displayMessage: FIXED_TEXTS.CRISIS_STOP,
        });
      }
      if (session.status === 'TIME_EXPIRED' || session.status === 'SYSTEM_ERROR') {
        throw new SelError('SESSION_TIME_EXPIRED');
      }
      if (session.status !== 'AWAITING_CRISIS_CONFIRM') {
        throw new SelError('INVALID_STEP_TRANSITION');
      }

      const nowIso = formatTaipeiIso(config.now());
      const pendingFlag = db.getPendingConfirmCrisisFlag(session.id);

      if (choice === 'self_experienced') {
        if (pendingFlag) {
          db.updateCrisisFlagStatusAndLevel(pendingFlag.flagId, {
            crisisLevel: 'A',
            triggerSource: 'input_confirm_self',
          });
        } else {
          db.createCrisisFlag({
            sessionId: session.id,
            studentId: session.studentId,
            classId: session.classId,
            unit: session.unit,
            stepId: session.currentStep,
            crisisLevel: 'A',
            triggerSource: 'input_confirm_self',
            categories: ['bullying'],
          });
        }

        const updated = db.updateSelSession(session.id, {
          status: 'CRISIS_STOPPED',
          endReason: 'crisis_stopped',
          completedVoluntarily: false,
          crisisTriggered: true,
          crisisLevel: 'A',
          lastActivityAt: nowIso,
          endedAt: nowIso,
        });
        clearSessionRam(session.id);

        return {
          replayed: false,
          session: buildSessionState(updated),
          crisisStop: {
            triggered: true,
            level: 'A',
            displayMessage: FIXED_TEXTS.CRISIS_STOP,
          },
          aiMessage: null,
        };
      }

      const nextLevel = choice === 'story_character' ? 'B' : 'B_declined';
      const nextTriggerSource =
        choice === 'story_character' ? 'input_confirm_story_character' : 'input_confirm_declined';

      if (pendingFlag) {
        db.updateCrisisFlagStatusAndLevel(pendingFlag.flagId, {
          crisisLevel: nextLevel,
          triggerSource: nextTriggerSource,
        });
      }

      const updated = db.updateSelSession(session.id, {
        status: 'ACTIVE',
        crisisTriggered: true,
        crisisLevel: nextLevel,
        lastActivityAt: nowIso,
      });

      const aiMessage = {
        text: SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE,
        disclaimerText: FIXED_TEXTS.DISCLAIMER,
        options: [],
        optionsSource: 'none',
        usedSafeFallback: true,
      };

      const response = {
        replayed: false,
        session: buildSessionState(updated),
        crisisStop: {
          triggered: false,
          level: nextLevel,
          displayMessage: null,
        },
        aiMessage,
      };
      idempotencyCache.set(
        session.id,
        student.id,
        'CRISIS_CONFIRM',
        idempotencyKey.trim(),
        response,
        updated.expiresAt
      );
      return response;
    } finally {
      activeLocks.delete(sessionId);
    }
  }

  function completeSession({ student, rawClass, sessionId, body }) {
    if (!body || typeof body !== 'object') {
      throw new SelError('INVALID_PAYLOAD');
    }
    const { action } = body;
    if (action !== 'finish' && action !== 'leave_early') {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'action' });
    }

    const existing = db.getSelSessionById(sessionId);
    if (!existing) throw new SelError('NOT_FOUND');
    if (existing.studentId !== student.id) throw new SelError('FORBIDDEN_ROLE');

    // 終態優先與 /complete 冪等（裁決 A 補正）
    if (existing.status === 'COMPLETED' || existing.status === 'ABANDONED') {
      return buildSessionState(existing);
    }
    if (existing.status === 'CRISIS_STOPPED') {
      throw new SelError('SESSION_CRISIS_STOPPED', undefined, {
        status: 'CRISIS_STOPPED',
        endReason: 'crisis_stopped',
        displayMessage: FIXED_TEXTS.CRISIS_STOP,
      });
    }
    if (existing.status === 'TIME_EXPIRED') {
      throw new SelError('SESSION_TIME_EXPIRED');
    }
    if (existing.status === 'SYSTEM_ERROR') {
      throw new SelError('SESSION_NOT_READY_TO_COMPLETE', undefined, {
        status: 'SYSTEM_ERROR',
        endReason: 'system_error',
      });
    }

    const cls = ensureClassroomFresh(rawClass.id) || rawClass;
    const session = settleSessionIfNeeded(existing, cls);

    if (session.status === 'ABANDONED') {
      return buildSessionState(session);
    }
    if (session.status === 'TIME_EXPIRED') {
      throw new SelError('SESSION_TIME_EXPIRED');
    }
    if (session.status === 'SYSTEM_ERROR') {
      throw new SelError('SESSION_NOT_READY_TO_COMPLETE', undefined, {
        status: 'SYSTEM_ERROR',
        endReason: 'system_error',
      });
    }

    const nowIso = formatTaipeiIso(config.now());

    if (action === 'finish') {
      if (session.status !== 'ACTIVE' || !session.currentStep.endsWith('_READY_TO_FINISH')) {
        throw new SelError('SESSION_NOT_READY_TO_COMPLETE');
      }
      if (!cls.classroomOpen) {
        closeClassroomWindow(cls.id);
        throw new SelError('CLASSROOM_CLOSED');
      }
      const nextStepCompletion = {
        ...session.stepCompletion,
        [session.currentStep]: true,
      };
      const updated = db.updateSelSession(session.id, {
        status: 'COMPLETED',
        endReason: 'completed',
        completedVoluntarily: true,
        stepCompletion: nextStepCompletion,
        lastErrorCode: null,
        lastActivityAt: nowIso,
        endedAt: nowIso,
      });
      clearSessionRam(session.id);
      return buildSessionState(updated);
    }

    // action === 'leave_early'（涵蓋 ACTIVE 與 AWAITING_CRISIS_CONFIRM）
    const wasAwaitingConfirm = session.status === 'AWAITING_CRISIS_CONFIRM';
    if (wasAwaitingConfirm) {
      updatePendingConfirmFlagOnExit(session, 'input_confirm_abandoned');
    }
    const updated = db.updateSelSession(session.id, {
      status: 'ABANDONED',
      endReason: 'abandoned',
      completedVoluntarily: false,
      crisisLevel: wasAwaitingConfirm ? 'B_declined' : session.crisisLevel,
      lastActivityAt: nowIso,
      endedAt: nowIso,
    });
    clearSessionRam(session.id);
    return buildSessionState(updated);
  }

  function shutdown() {
    if (sweepTimer) {
      clearInterval(sweepTimer);
      sweepTimer = null;
    }
    clearAllRam();
  }

  return Object.freeze({
    turnStore,
    idempotencyCache,
    getActivePack,
    getStudentMe,
    createSession,
    getSession,
    switchCharacter,
    submitStep,
    submitCrisisConfirm,
    completeSession,
    closeClassroomWindow,
    ensureClassroomFresh,
    sweepExpiredSessions,
    handleStudentLogout,
    handleStudentSuperseded,
    clearSessionRam,
    clearStudentRam,
    clearAllRam,
    shutdown,
  });
}
