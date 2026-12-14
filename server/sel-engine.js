// WithU 兒童 SEL v3 — 單元 1–4 狀態機、確認題、10% 抽樣加密、短期 RAM 與冪等快取、終態優先與結算掃描（M2）

import crypto from 'node:crypto';
import {
  CUSTOM_SELF_SCENARIO_ID,
  CHARACTER_ENERGY_GROUPS,
  FIXED_TEXTS,
  PRIOR_FIRST_TIME_NONE,
  TERMINAL_SESSION_STATUSES,
  UNIT3_MAX_EMOTION_CARDS,
  UNIT_STEPS,
  countResearchChars,
} from '../shared/sel-contract.js';
import { SAFE_FALLBACK_TEXTS } from './sel-safety-rules.js';
import { SelError, formatTaipeiIso, makeFullConfigVersion } from './sel-config.js';
import { evaluateInputSafety, evaluateOutputSafety } from './sel-safety.js';
import {
  classifyUnit2Stress,
  classifyUnit3Empathy,
  classifyUnit4Quality,
} from './sel-classifier.js';
import { encryptMaskedSample, maskSensitiveText } from './sel-provider.js';
import { makeGuidance, isExplicitDecline, getOpeningPrompt } from './sel-guidance.js';

const TERMINAL_SET = new Set(TERMINAL_SESSION_STATUSES);
const SYSTEM_ERROR_CODES = new Set(['MODERATION_UNAVAILABLE', 'LLM_UNAVAILABLE', 'INTERNAL_ERROR']);
const CRISIS_LEVEL_RANK = Object.freeze({ A: 3, B_declined: 2, B: 1 });

function mergeCrisisLevel(current, incoming) {
  if (!incoming) return current || null;
  if (!current) return incoming;
  return (CRISIS_LEVEL_RANK[incoming] || 0) >= (CRISIS_LEVEL_RANK[current] || 0)
    ? incoming
    : current;
}

const STEP_STATIC_PROMPTS = Object.freeze({
  U1_DESCRIBE_EVENT: {
    title: '步驟 1：說說發生了什麼事',
    promptText: '那時候發生了什麼事？',
  },
  U1_BODY_FEELING: {
    title: '步驟 2：察覺身體感覺',
    promptText: '回想這件事時，你的身體有哪些感覺？可以勾選下方的身體訊號。',
  },
  U1_INTENSITY_DIRECTION: {
    title: '步驟 3：感受強度與方向',
    promptText: '請用 1～5 分和靠近或避開，描述這份感受的強度與方向？',
  },
  U1_SELECT_EMOTION_WORDS: {
    title: '步驟 4：挑選與自寫情緒詞',
    promptText: '哪些情緒詞最貼近你的感受？',
  },
  U1_READY_TO_FINISH: {
    title: '步驟 5：完成練習',
    promptText: '已經完成這次的情緒整理，按「完成」即可結束本次練習。',
  },
  U2_PRIOR_CHECKIN: {
    title: '步驟 1：上次方法回報',
    promptText: '關於上次方法的嘗試經過，你想怎麼描述？第一次使用可選「第一次使用」。',
  },
  U2_STRESS_AND_RATING: {
    title: '步驟 2：說說最近的壓力',
    promptText: '最近的壓力事件與它的 1～5 分強度，你會怎麼描述？',
  },
  U2_CHOOSE_COPING: {
    title: '步驟 3：選擇一個調適方法',
    promptText: '這三個方法中，你想選哪一個來試試看？',
  },
  U2_READY_TO_FINISH: {
    title: '步驟 4：完成練習',
    promptText: '已經完成這次的壓力調適練習，按「完成」即可結束本次練習。',
  },
  U3_GUESS_FEELING_REASON: {
    title: '步驟 1：猜猜這位同學的感受與原因',
    promptText: '你會怎麼描述這位同學的感受與原因？從詞卡挑出最多 5 個感受。',
  },
  U3_FOLLOWUP_PROMPTS: {
    title: '步驟 2：再多想一步',
    promptText: '從其他可能的感受與希望得到的幫助來看，你會怎麼補充這位同學的想法？',
  },
  U3_READY_TO_FINISH: {
    title: '步驟 3：完成練習',
    promptText: '已經完成這次的同理練習，按「完成」即可結束本次練習。',
  },
  U4_FIRST_DRAFT: {
    title: '步驟 1：寫下你想怎麼說',
    promptText: '遇到這個情境時，你會怎麼跟對方說？請寫下你的說法。',
  },
  U4_AI_FEEDBACK_AND_REWRITE: {
    title: '步驟 2：看看回饋並決定是否改寫',
    promptText: '看過回饋後，你想怎麼調整說法或選擇直接完成？',
  },
  U4_READY_TO_FINISH: {
    title: '步驟 3：完成練習',
    promptText: '已經完成這次的人際表達練習，按「完成」即可結束本次練習。',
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

  initSession(sessionId, studentId, sessionExpiresAtIso, { sampled = false } = {}) {
    const entry = {
      studentId,
      turns: [],
      lastAiMessage: null,
      pendingConfirmPayload: null,
      sampled: Boolean(sampled),
      sampleTurnIndex: 0,
      u3Draft: null,
      u4CustomScenarioText: '',
      guidanceWords: [],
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

// Fail-Closed 安全判定檢查：M2 支援 ALLOW、CRISIS_B 與 CONFIRM（CRISIS_A 已於前置分支處理；其餘未知 action 一律拒絕放行）
export function assertHandledInputSafetyAction(inputSafety) {
  if (
    !inputSafety ||
    !['ALLOW', 'CRISIS_B', 'CONFIRM'].includes(inputSafety.action)
  ) {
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

  function purgeSessionSamplesOnNonCompleted(sessionId) {
    try {
      db.deleteRawCodingSamplesBySession(sessionId);
    } catch {
      // ignore cleanup error on shutdown
    }
  }

  function shouldSampleSession(student, unit) {
    if (!config.freeTextRetentionEnabled) return false;
    if (!config.rawExportPubkeyPem || !config.rawExportPubkeyFingerprint) return false;
    if (!student?.parentSamplingConsent) return false;
    if (!Array.isArray(config.rawSampleUnits) || !config.rawSampleUnits.includes(unit)) return false;
    const threshold = Math.round(config.rawSampleRate * 10000);
    if (threshold <= 0) return false;
    return crypto.randomInt(10000) < threshold;
  }

  function maybeRecordEncryptedSample({ session, student, cls, stepId, text, nowMs }) {
    if (!config.freeTextRetentionEnabled) return false;
    if (!config.rawExportPubkeyPem || !config.rawExportPubkeyFingerprint) return false;
    const rawText = String(text || '');
    if (!rawText.trim()) return false;
    const ramEntry = turnStore.get(session.id);
    if (!ramEntry || !ramEntry.sampled) return false;

    const runtimeTokens = buildRuntimeTokens(student, cls, session);
    const maskedText = maskSensitiveText(rawText, runtimeTokens);
    const capturedAt = formatTaipeiIso(nowMs);
    const expiresAt = formatTaipeiIso(nowMs + config.rawSampleTtlDays * 24 * 60 * 60 * 1000);
    const encrypted = encryptMaskedSample({
      maskedText,
      charCount: countResearchChars(rawText),
      capturedAt,
      pubkeyPem: config.rawExportPubkeyPem,
      pubkeyFingerprint: config.rawExportPubkeyFingerprint,
    });

    ramEntry.sampleTurnIndex += 1;
    db.insertRawCodingSample({
      sessionId: session.id,
      classId: session.classId,
      studyCode: student.studyCode,
      unit: session.unit,
      stepId,
      turnIndex: ramEntry.sampleTurnIndex,
      ...encrypted,
      createdAt: capturedAt,
      expiresAt,
    });
    return true;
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
        .map((it) => ({
          id: it.itemCode,
          label: it.title,
          category: it.category || null,
          scenarioText: it.scenarioText,
          characterNames: it.characterNames,
        }));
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
      .filter(([, entry]) => entry === true || (entry && typeof entry === 'object' && entry.completed === true))
      .map(([stepId]) => stepId);

    const ramEntry = isTerminalStatus(session.status) ? null : turnStore.get(session.id);
    const staticPrompt = STEP_STATIC_PROMPTS[session.currentStep] || {
      title: 'SEL 練習步驟',
      promptText: '請繼續完成目前步驟。',
    };
    const styledOpeningPrompt = getOpeningPrompt({
      stepId: session.currentStep,
      characterId: session.characterId,
    });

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
      characterSwitchCount: session.characterSwitchCount,
      guideShareCount: session.guideShareCount,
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
        promptText: styledOpeningPrompt || staticPrompt.promptText,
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
        crisisLevel: wasAwaitingConfirm
          ? mergeCrisisLevel(session.crisisLevel, 'B_declined')
          : session.crisisLevel,
        endedAt: nowIso,
      });
      purgeSessionSamplesOnNonCompleted(session.id);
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
        crisisLevel: wasAwaitingConfirm
          ? mergeCrisisLevel(session.crisisLevel, 'B_declined')
          : session.crisisLevel,
        endedAt: nowIso,
      });
      purgeSessionSamplesOnNonCompleted(session.id);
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
        crisisLevel: wasAwaitingConfirm
          ? mergeCrisisLevel(s.crisisLevel, 'B_declined')
          : s.crisisLevel,
        endedAt: nowIso,
      });
      purgeSessionSamplesOnNonCompleted(s.id);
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
        crisisLevel: wasAwaitingConfirm
          ? mergeCrisisLevel(active.crisisLevel, 'B_declined')
          : active.crisisLevel,
        endedAt: formatTaipeiIso(config.now()),
      });
      purgeSessionSamplesOnNonCompleted(active.id);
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
      ...(s.category ? { category: s.category } : {}),
      ...(Array.isArray(s.characterNames) && s.characterNames.length > 0
        ? { characterNames: s.characterNames }
        : {}),
      ...(s.storyText ? { storyText: s.storyText } : {}),
      ...(s.scenarioText ? { scenarioText: s.scenarioText } : {}),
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
      characterEnergyGroups: CHARACTER_ENERGY_GROUPS,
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

    const sampled = shouldSampleSession(student, unit);
    turnStore.initSession(created.id, student.id, created.expiresAt, { sampled });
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
      characterSwitchCount: settled.characterSwitchCount + (settled.characterId !== charSpec.id ? 1 : 0),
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
    purgeSessionSamplesOnNonCompleted(session.id);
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

      const u3Item =
        session.unit === 3
          ? pack.unit3.items.find((it) => it.itemCode === session.scenarioOrItemId) || null
          : null;
      const u4Item =
        session.unit === 4 && session.scenarioOrItemId !== CUSTOM_SELF_SCENARIO_ID
          ? pack.unit4.items.find((it) => it.itemCode === session.scenarioOrItemId) || null
          : null;
      const storyCharacterNames =
        session.unit === 3
          ? u3Item?.characterNames || []
          : session.unit === 4
          ? u4Item?.characterNames || []
          : [];

      // 依單元與步驟驗證輸入並準備審核文字（單元 3／4 題目原文 storyText／scenarioText 絕不進入危機比對）
      let textToModerate = '';
      let sampleTextToCapture = '';
      let selectedCareCheckWordIds = [];
      let addedChars = 0;
      let nextStep = null;
      const nextMetrics = { ...session.unitMetrics };
      let nextCodingStatus = session.codingStatus;
      let nextOptions = [];
      let optionsSource = 'none';
      let fixedOfferedMethods = null;
      let u3Step1Draft = null;
      let u3FollowupData = null;
      let u4SpeechData = null;

      if (stepId.endsWith('_READY_TO_FINISH')) {
        throw new SelError('INVALID_STEP_TRANSITION');
      }

      // S-5 順序防護：先驗證所有已提供欄位之格式與長度上限，再進入輸入安全審核（Section 4），非危機後才進入拒絕分流
      const freeTextFields = ['text', 'reasonText', 'followup1Text', 'followup2Text', 'altEmotionText', 'helpfulActionText'];
      if (payload.explicitDecline !== undefined && typeof payload.explicitDecline !== 'boolean') {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.explicitDecline' });
      }
      for (const key of freeTextFields) {
        if (payload[key] !== undefined) {
          if (typeof payload[key] !== 'string' || payload[key].length > 2000) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: `payload.${key}` });
          }
        }
      }
      if (payload.customScenarioText !== undefined) {
        if (typeof payload.customScenarioText !== 'string' || payload.customScenarioText.length > 500) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.customScenarioText' });
        }
      }
      if (payload.selfWrittenCards !== undefined) {
        if (!Array.isArray(payload.selfWrittenCards) || payload.selfWrittenCards.length > 20) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selfWrittenCards' });
        }
        for (const card of payload.selfWrittenCards) {
          if (typeof card !== 'string' || card.length > 200) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selfWrittenCards' });
          }
        }
      }
      if (payload.bodyFeelingIds !== undefined) {
        if (!Array.isArray(payload.bodyFeelingIds)) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.bodyFeelingIds' });
        }
        const validBodyIds = new Set(pack.unit1.bodyFeelings.map((b) => b.id));
        for (const id of payload.bodyFeelingIds) {
          if (typeof id !== 'string' || !validBodyIds.has(id)) {
            throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.bodyFeelingIds' });
          }
        }
      }
      if (payload.selectedEmotionWordIds !== undefined) {
        if (!Array.isArray(payload.selectedEmotionWordIds)) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selectedEmotionWordIds' });
        }
        const validWordIds = new Set(pack.emotionWordBank.map((w) => w.id));
        for (const id of payload.selectedEmotionWordIds) {
          if (typeof id !== 'string' || !validWordIds.has(id)) {
            throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.selectedEmotionWordIds' });
          }
        }
        if (session.unit === 3 && new Set(payload.selectedEmotionWordIds).size > UNIT3_MAX_EMOTION_CARDS) {
          throw new SelError('INVALID_CONTENT_ITEM', '最多只能選 5 個情緒詞卡。', {
            field: 'payload.selectedEmotionWordIds',
            max: UNIT3_MAX_EMOTION_CARDS,
          });
        }
      }
      if (payload.intensity !== undefined) {
        const iv = Number(payload.intensity);
        if (!Number.isInteger(iv) || iv < 1 || iv > 5) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.intensity' });
        }
      }
      if (payload.stressIntensity !== undefined) {
        const sv = Number(payload.stressIntensity);
        if (!Number.isInteger(sv) || sv < 1 || sv > 5) {
          throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.stressIntensity' });
        }
      }
      if (payload.direction !== undefined && payload.direction !== 'approach' && payload.direction !== 'avoid') {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.direction' });
      }
      if (payload.priorMethodId !== undefined) {
        const validMethodIds = new Set(pack.unit2.copingMethods.map((m) => m.id));
        if (
          typeof payload.priorMethodId !== 'string' ||
          (payload.priorMethodId !== PRIOR_FIRST_TIME_NONE && !validMethodIds.has(payload.priorMethodId))
        ) {
          throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.priorMethodId' });
        }
      }
      if (payload.triedPriorMethod !== undefined && !['yes', 'no', 'first_time'].includes(payload.triedPriorMethod)) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.triedPriorMethod' });
      }
      if (payload.priorOutcome !== undefined && !['helped', 'a_little', 'not_helped', 'na'].includes(payload.priorOutcome)) {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.priorOutcome' });
      }
      if (payload.chosenCopingMethodId !== undefined && typeof payload.chosenCopingMethodId !== 'string') {
        throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.chosenCopingMethodId' });
      }
      if (payload.didRewrite !== undefined && typeof payload.didRewrite !== 'boolean') {
        throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.didRewrite' });
      }

      const allTextFieldsForDecline = [...freeTextFields, 'customScenarioText'];
      const structuredDecline = payload.explicitDecline === true;
      const textDecline = allTextFieldsForDecline.some((key) => isExplicitDecline(payload[key]));
      const isRefusalCandidate = structuredDecline || textDecline;
      if (isRefusalCandidate) {
        // Refusal candidate still passes ALL supplied words & care cards into unchanged Section 4 input safety.
        // Final refusal branching happens ONLY after Section 4 confirms non-crisis.
        const textParts = allTextFieldsForDecline
          .map((key) => payload[key])
          .filter((v) => typeof v === 'string' && v.trim().length > 0);
        if (Array.isArray(payload.selfWrittenCards) && payload.selfWrittenCards.length > 0) {
          textParts.push(payload.selfWrittenCards.map((c) => c.trim()).filter(Boolean).join(' '));
        }
        textToModerate = textParts.join('\n');
        if ((session.unit === 1 || session.unit === 2) && Array.isArray(payload.selectedEmotionWordIds)) {
          selectedCareCheckWordIds = Array.from(new Set(payload.selectedEmotionWordIds));
        }
        if (!structuredDecline) {
          if (session.unit === 3 && stepId === 'U3_FOLLOWUP_PROMPTS') {
            u3FollowupData = {
              followup1Alt: payload.followup1Text ?? payload.altEmotionText ?? payload.text ?? '',
              followup2Action: payload.followup2Text ?? payload.helpfulActionText ?? payload.text ?? '',
            };
          }
          if (session.unit === 4 && (stepId === 'U4_FIRST_DRAFT' || payload.didRewrite !== false)) {
            u4SpeechData = {
              draftType: stepId === 'U4_FIRST_DRAFT' ? 'first' : 'rewrite',
              studentSpeech: payload.text || '',
              customScenarioText: session.scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID ? payload.customScenarioText || '' : '',
            };
          }
        }
        addedChars = countResearchChars(textToModerate);
        const unitSteps = UNIT_STEPS[session.unit];
        const curIdx = unitSteps.indexOf(stepId);
        nextStep = curIdx >= 0 && curIdx + 1 < unitSteps.length ? unitSteps[curIdx + 1] : unitSteps.at(-1);
      } else if (session.unit === 1) {
        if (stepId === 'U1_DESCRIBE_EVENT') {
          if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 2000) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.text' });
          }
          textToModerate = payload.text;
          sampleTextToCapture = payload.text;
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
          sampleTextToCapture = optText;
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

          selectedCareCheckWordIds = selectedUnique;
          textToModerate = uniqueCards.join(' ');
          sampleTextToCapture = uniqueCards.join(' ');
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
          sampleTextToCapture = optText;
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
          sampleTextToCapture = payload.text;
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
          sampleTextToCapture = optText;
          addedChars = countResearchChars(optText);
          nextMetrics.u2_chosen_coping_method = payload.chosenCopingMethodId;
          nextStep = 'U2_READY_TO_FINISH';
          nextOptions = [];
          optionsSource = 'none';
        } else {
          throw new SelError('INVALID_STEP_TRANSITION');
        }
      } else if (session.unit === 3) {
        if (stepId === 'U3_GUESS_FEELING_REASON') {
          if (!Array.isArray(payload.selectedEmotionWordIds)) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selectedEmotionWordIds' });
          }
          const bankById = new Map(pack.emotionWordBank.map((w) => [w.id, w]));
          const selectedUnique = [];
          const selectedLabels = [];
          const selectedSet = new Set();
          for (const id of payload.selectedEmotionWordIds) {
            if (typeof id !== 'string' || !bankById.has(id)) {
              throw new SelError('INVALID_CONTENT_ITEM', undefined, { field: 'payload.selectedEmotionWordIds' });
            }
            if (!selectedSet.has(id)) {
              selectedSet.add(id);
              selectedUnique.push(id);
              selectedLabels.push(bankById.get(id).label);
            }
          }
          if (selectedUnique.length === 0) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.selectedEmotionWordIds' });
          }
          if (selectedUnique.length > UNIT3_MAX_EMOTION_CARDS) {
            throw new SelError('INVALID_CONTENT_ITEM', '最多只能選 5 個情緒詞卡。', {
              field: 'payload.selectedEmotionWordIds',
              max: UNIT3_MAX_EMOTION_CARDS,
            });
          }

          const reasonText =
            typeof payload.reasonText === 'string'
              ? payload.reasonText
              : typeof payload.text === 'string'
              ? payload.text
              : '';
          if (!reasonText.trim() || reasonText.length > 2000) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.reasonText' });
          }

          textToModerate = reasonText;
          sampleTextToCapture = reasonText;
          addedChars = countResearchChars(reasonText);
          nextMetrics.u3_item_code = session.scenarioOrItemId;
          nextMetrics.u3_guessed_emotion_words = selectedUnique.join(';');
          nextMetrics.u3_guessed_emotion_count = selectedUnique.length;
          u3Step1Draft = {
            selectedEmotionWordIds: selectedUnique,
            selectedEmotionLabels: selectedLabels,
            reasonText,
          };
          nextStep = 'U3_FOLLOWUP_PROMPTS';
          nextOptions = [];
          optionsSource = 'none';
        } else if (stepId === 'U3_FOLLOWUP_PROMPTS') {
          const hasStructured =
            payload.followup1Text !== undefined ||
            payload.followup2Text !== undefined ||
            payload.altEmotionText !== undefined ||
            payload.helpfulActionText !== undefined;

          let followup1Alt = '';
          let followup2Action = '';
          if (hasStructured) {
            const f1 =
              typeof payload.followup1Text === 'string'
                ? payload.followup1Text
                : typeof payload.altEmotionText === 'string'
                ? payload.altEmotionText
                : '';
            const f2 =
              typeof payload.followup2Text === 'string'
                ? payload.followup2Text
                : typeof payload.helpfulActionText === 'string'
                ? payload.helpfulActionText
                : '';
            if (!f1.trim() || f1.length > 2000) {
              throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.followup1Text' });
            }
            if (!f2.trim() || f2.length > 2000) {
              throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.followup2Text' });
            }
            followup1Alt = f1;
            followup2Action = f2;
            textToModerate = `${f1}\n${f2}`;
            sampleTextToCapture = `追問1：${f1}\n追問2：${f2}`;
            addedChars = countResearchChars(f1) + countResearchChars(f2);
          } else {
            if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 2000) {
              throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.text' });
            }
            followup1Alt = payload.text;
            followup2Action = payload.text;
            textToModerate = payload.text;
            sampleTextToCapture = payload.text;
            addedChars = countResearchChars(payload.text);
          }

          nextMetrics.u3_followup_chars = addedChars;
          u3FollowupData = { followup1Alt, followup2Action };
          nextStep = 'U3_READY_TO_FINISH';
          nextOptions = [];
          optionsSource = 'none';
        } else {
          throw new SelError('INVALID_STEP_TRANSITION');
        }
      } else if (session.unit === 4) {
        if (stepId === 'U4_FIRST_DRAFT') {
          if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 2000) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.text' });
          }
          const customScenarioText =
            session.scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID &&
            typeof payload.customScenarioText === 'string'
              ? payload.customScenarioText.trim()
              : '';
          if (customScenarioText.length > 500) {
            throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.customScenarioText' });
          }

          textToModerate = customScenarioText ? `${customScenarioText}\n${payload.text}` : payload.text;
          sampleTextToCapture = textToModerate;
          const firstDraftChars = countResearchChars(payload.text);
          addedChars =
            firstDraftChars + (customScenarioText ? countResearchChars(customScenarioText) : 0);
          nextMetrics.u4_item_code = session.scenarioOrItemId;
          nextMetrics.u4_first_draft_chars = firstDraftChars;
          nextMetrics.u4_did_rewrite = false;
          u4SpeechData = {
            draftType: 'first',
            studentSpeech: payload.text,
            customScenarioText,
          };
          nextStep = 'U4_AI_FEEDBACK_AND_REWRITE';
          nextOptions = [];
          optionsSource = 'none';
        } else if (stepId === 'U4_AI_FEEDBACK_AND_REWRITE') {
          if (payload.didRewrite === false) {
            textToModerate = '';
            sampleTextToCapture = '';
            addedChars = 0;
            nextMetrics.u4_did_rewrite = false;
            nextMetrics.u4_rewrite_chars = 0;
            nextStep = 'U4_READY_TO_FINISH';
            nextOptions = [];
            optionsSource = 'none';
          } else {
            if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 2000) {
              throw new SelError('INVALID_PAYLOAD', undefined, { field: 'payload.text' });
            }
            textToModerate = payload.text;
            sampleTextToCapture = payload.text;
            const rewriteChars = countResearchChars(payload.text);
            addedChars = rewriteChars;
            nextMetrics.u4_did_rewrite = true;
            nextMetrics.u4_rewrite_chars = rewriteChars;
            u4SpeechData = {
              draftType: 'rewrite',
              studentSpeech: payload.text,
            };
            nextStep = 'U4_READY_TO_FINISH';
            nextOptions = [];
            optionsSource = 'none';
          }
        } else {
          throw new SelError('INVALID_STEP_TRANSITION');
        }
      } else {
        throw new SelError('INVALID_STEP_TRANSITION');
      }

      // 4. 輸入審核與危機偵測（Fail-Closed；R1–R7＋R5 關懷詞／詞卡）
      let inputSafety = { action: 'ALLOW', crisisLevel: null, triggerSource: null, categories: [] };
      if (textToModerate.trim().length > 0 || selectedCareCheckWordIds.length > 0) {
        try {
          inputSafety = await evaluateInputSafety({
            text: textToModerate,
            unit: session.unit,
            scenarioOrItemId: session.scenarioOrItemId,
            storyCharacterNames,
            selectedEmotionWordIds: selectedCareCheckWordIds,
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

      // 4b. 單元 3／4 確認題：進入 AWAITING_CRISIS_CONFIRM 當下立即寫入持久化黃標（實際 categories，絕無硬編碼）
      if (inputSafety.action === 'CONFIRM') {
        const nowIso = formatTaipeiIso(config.now());
        db.createCrisisFlag({
          sessionId: session.id,
          studentId: session.studentId,
          classId: session.classId,
          unit: session.unit,
          stepId,
          crisisLevel: 'B',
          triggerSource: 'input_confirm_pending',
          categories: inputSafety.categories,
        });

        const updated = db.updateSelSession(session.id, {
          status: 'AWAITING_CRISIS_CONFIRM',
          crisisTriggered: true,
          crisisLevel: mergeCrisisLevel(session.crisisLevel, 'B'),
          lastErrorCode: null,
          lastActivityAt: nowIso,
        });

        turnStore.setPendingConfirm(session.id, student.id, updated.expiresAt, {
          stepId,
          categories: inputSafety.categories,
          textToModerate,
          sampleTextToCapture,
          addedChars,
          nextStep,
          nextMetrics,
          nextCodingStatus,
          nextOptions,
          optionsSource,
          u3Step1Draft,
          u3FollowupData,
          u4SpeechData,
        });

        const confirmResponse = {
          replayed: false,
          session: buildSessionState(updated),
          crisisStop: {
            triggered: false,
            level: null,
            displayMessage: null,
          },
          aiMessage: null,
        };
        idempotencyCache.set(
          session.id,
          student.id,
          stepId,
          idempotencyKey.trim(),
          confirmResponse,
          updated.expiresAt
        );
        return confirmResponse;
      }

      // 4c. B 級黃標（單元 3／4 他人受害或 R5 關懷詞／關懷詞卡）：寫入持久化黃標，不停止對話
      let levelBFallbackText = null;
      let nextCrisisTriggered = session.crisisTriggered;
      let nextCrisisLevel = session.crisisLevel;
      if (inputSafety.action === 'CRISIS_B') {
        db.createCrisisFlag({
          sessionId: session.id,
          studentId: session.studentId,
          classId: session.classId,
          unit: session.unit,
          stepId,
          crisisLevel: 'B',
          triggerSource: inputSafety.triggerSource,
          categories: inputSafety.categories,
        });
        nextCrisisTriggered = true;
        nextCrisisLevel = mergeCrisisLevel(session.crisisLevel, 'B');
        levelBFallbackText = inputSafety.fallbackText || SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE;
      }

      // 5. 角色無關即時分類（單元 2 壓力類別、單元 3 同理完整度、單元 4 初稿／改寫品質）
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
      } else if (session.unit === 3 && stepId === 'U3_FOLLOWUP_PROMPTS') {
        const ramBefore = turnStore.get(session.id);
        const bankById = new Map(pack.emotionWordBank.map((w) => [w.id, w.label]));
        const fallbackLabels = String(session.unitMetrics.u3_guessed_emotion_words || '')
          .split(';')
          .filter(Boolean)
          .map((id) => bankById.get(id) || id);
        const classification = await classifyUnit3Empathy({
          itemCode: session.scenarioOrItemId,
          storyText: u3Item?.storyText || '',
          selectedEmotionLabels: ramBefore?.u3Draft?.selectedEmotionLabels || fallbackLabels,
          reasonText: ramBefore?.u3Draft?.reasonText || '',
          followup1Alt: u3FollowupData?.followup1Alt || '',
          followup2Action: u3FollowupData?.followup2Action || '',
          contentPack: pack,
          provider,
          runtimeTokens,
        });
        nextMetrics.u3_c_emotion = classification.u3_c_emotion;
        nextMetrics.u3_c_reason = classification.u3_c_reason;
        nextMetrics.u3_c_alt_emotion = classification.u3_c_alt_emotion;
        nextMetrics.u3_c_helpful_action = classification.u3_c_helpful_action;
        nextMetrics.u3_completeness_score = classification.u3_completeness_score;
        nextCodingStatus = classification.codingStatus;
      } else if (session.unit === 4 && u4SpeechData) {
        const ramBefore = turnStore.get(session.id);
        const scenarioText =
          session.scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID
            ? u4SpeechData.customScenarioText || ramBefore?.u4CustomScenarioText || ''
            : u4Item?.scenarioText || '';
        const classification = await classifyUnit4Quality({
          itemCode: session.scenarioOrItemId,
          category:
            session.scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID
              ? CUSTOM_SELF_SCENARIO_ID
              : u4Item?.category || '',
          scenarioText,
          studentSpeech: u4SpeechData.studentSpeech,
          contentPack: pack,
          provider,
          runtimeTokens,
        });
        if (u4SpeechData.draftType === 'first') {
          nextMetrics.u4_q_feeling = classification.u4_q_feeling;
          nextMetrics.u4_q_request = classification.u4_q_request;
          nextMetrics.u4_q_respect = classification.u4_q_respect;
          nextMetrics.u4_q_fit = classification.u4_q_fit;
          nextMetrics.u4_first_quality_score = classification.totalScore;
          nextCodingStatus = classification.codingStatus;
        } else {
          nextMetrics.u4_rewrite_quality_score = classification.totalScore;
          nextCodingStatus =
            classification.codingStatus === 'failed' || nextCodingStatus === 'failed'
              ? 'failed'
              : 'ok';
        }
      }

      // 6 & 7. 對話生成與輸出審核（B 級直接採用固定安全引導模板，絕不外洩或重試模型）
      // 順序防護：僅在通過輸入格式／長度驗證與 Section 4 危機偵測（非 A／非確認題／非 B）後才進入拒絕分流
      const declined = !levelBFallbackText && isRefusalCandidate;
      if (declined) {
        nextStep = UNIT_STEPS[session.unit].at(-1);
        nextOptions = [];
        optionsSource = 'none';
      }

      let aiMessage;
      const ramEntry = turnStore.get(session.id);
      const selectedLabels = declined
        ? []
        : [
            ...(payload.bodyFeelingIds || []).map((id) => pack.unit1.bodyFeelings.find((b) => b.id === id)?.label),
            ...(payload.selectedEmotionWordIds || []).map((id) => pack.emotionWordBank.find((w) => w.id === id)?.label),
            ...(payload.intensity ? [`強度 ${payload.intensity} 分，${payload.direction === 'approach' ? '靠近' : '避開'}`] : []),
            ...(payload.chosenCopingMethodId ? [pack.unit2.copingMethods.find((m) => m.id === payload.chosenCopingMethodId)?.label] : []),
            ...(payload.priorMethodId === PRIOR_FIRST_TIME_NONE ? ['第一次使用'] : []),
            ...(payload.priorMethodId && payload.priorMethodId !== PRIOR_FIRST_TIME_NONE ? [
              pack.unit2.copingMethods.find((m) => m.id === payload.priorMethodId)?.label,
              { yes: '有試過', no: '還沒試過', first_time: '第一次使用' }[payload.triedPriorMethod],
              { helped: '有幫助', a_little: '有一點幫助', not_helped: '沒有幫助', na: '尚無結果' }[payload.priorOutcome],
            ] : []),
            ...(payload.didRewrite === false ? ['這次不改寫'] : []),
          ].filter(Boolean);
      const guidance = makeGuidance({
        unit: session.unit, stepId, characterId: session.characterId,
        shareCount: session.guideShareCount, declined,
        currentText: textToModerate,
        currentSelections: selectedLabels,
        // Safety-branch words must never be quoted into later normal guidance.
        priorWords: ramEntry?.guidanceWords || [],
        methods: fixedOfferedMethods || [], feedback: u4Item?.rubricPoints || [],
      });
      if (levelBFallbackText) {
        aiMessage = {
          text: levelBFallbackText,
          disclaimerText: FIXED_TEXTS.DISCLAIMER,
          options: nextOptions,
          optionsSource,
          usedSafeFallback: true,
          guideFallback: false,
        };
      } else {
        let generated;
        try {
          generated = await provider.generateReply({
            unit: session.unit,
            stepId,
            characterSpec,
            turns: ramEntry ? ramEntry.turns : [],
            currentInput: textToModerate,
            guidance,
            fixedOfferedMethods,
            unit3Item: u3Item,
            unit4Item: u4Item,
            unit4CustomSelfFitRule:
              session.unit === 4 && session.scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID
                ? pack.unit4.customSelfGenericFitRule
                : null,
            runtimeTokens,
          });
        } catch (err) {
          db.updateSelSession(session.id, { lastErrorCode: 'LLM_UNAVAILABLE' });
          if (err instanceof SelError) throw err;
          throw new SelError('LLM_UNAVAILABLE');
        }

        let outputSafety;
        try {
          outputSafety = await evaluateOutputSafety({
            text: generated.text,
            unit: session.unit,
            provider,
            runtimeTokens,
            guidance,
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
            triggerSource: outputSafety.triggerSource || 'output_guard',
            categories: outputSafety.categories,
          });
        }
        if (outputSafety.action !== 'ALLOW' && outputSafety.action !== 'SAFE_FALLBACK') {
          db.updateSelSession(session.id, { lastErrorCode: 'MODERATION_UNAVAILABLE' });
          throw new SelError('MODERATION_UNAVAILABLE', '輸出安全判定結果未受支援，已阻斷回應。');
        }

        aiMessage = {
          text: outputSafety.text,
          disclaimerText: FIXED_TEXTS.DISCLAIMER,
          options: nextOptions,
          optionsSource,
          usedSafeFallback: Boolean(outputSafety.usedSafeFallback),
          guideFallback: Boolean(outputSafety.guideFallback),
        };
      }

      // 8. 更新結構化進度與指標（成功恢復清空 lastErrorCode = null；預設 DB 零原文）
      const nowMs = config.now();
      const nowIso = formatTaipeiIso(nowMs);
      const nextStepCompletion = {
        ...session.stepCompletion,
        [stepId]: {
          completed: true,
          guide_fallback: Boolean(aiMessage.guideFallback),
        },
      };
      const deliveredShare =
        !levelBFallbackText &&
        !declined &&
        Boolean(guidance.shareText) &&
        aiMessage.text !== SAFE_FALLBACK_TEXTS.DEFAULT_GUIDANCE &&
        aiMessage.text !== SAFE_FALLBACK_TEXTS.UNIT3_NO_ROLEPLAY_FALLBACK;
      const updated = db.updateSelSession(session.id, {
        currentStep: nextStep,
        guideShareCount: session.guideShareCount + (deliveredShare ? 1 : 0),
        stepCompletion: nextStepCompletion,
        studentTotalChars: session.studentTotalChars + addedChars,
        crisisTriggered: nextCrisisTriggered,
        crisisLevel: nextCrisisLevel,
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
        guideFallback: Boolean(aiMessage.guideFallback),
      });

      // 短期 RAM 暫存（僅當次進行中 session）與 10% 抽樣信封加密落盤（僅四重門檻全通過時）
      const activeRam = turnStore.recordTurn(session.id, student.id, updated.expiresAt, {
        userText: textToModerate,
        aiMessage,
      });
      if (!levelBFallbackText && !declined) {
        activeRam.guidanceWords.push({ text: textToModerate, selections: selectedLabels });
      }
      if (u3Step1Draft) activeRam.u3Draft = u3Step1Draft;
      if (u4SpeechData?.customScenarioText) {
        activeRam.u4CustomScenarioText = u4SpeechData.customScenarioText;
      }
      if (sampleTextToCapture.trim().length > 0) {
        maybeRecordEncryptedSample({
          session: updated,
          student,
          cls,
          stepId,
          text: sampleTextToCapture,
          nowMs,
        });
      }

      const response = {
        replayed: false,
        session: buildSessionState(updated),
        crisisStop: {
          triggered: false,
          level: inputSafety.action === 'CRISIS_B' ? 'B' : null,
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

      const nowMs = config.now();
      const nowIso = formatTaipeiIso(nowMs);
      const pendingFlag = db.getPendingConfirmCrisisFlag(session.id);
      const ramEntry = turnStore.get(session.id);
      const pendingStep = ramEntry?.pendingConfirmPayload || null;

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
            categories: pendingStep?.categories || [],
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
        purgeSessionSamplesOnNonCompleted(session.id);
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

      const aiMessage = {
        text: SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE,
        disclaimerText: FIXED_TEXTS.DISCLAIMER,
        options: pendingStep?.nextOptions || [],
        optionsSource: pendingStep?.optionsSource || 'none',
        usedSafeFallback: true,
      };

      let updated;
      if (pendingStep && pendingStep.stepId === session.currentStep) {
        const { pack } = getActivePack();
        const runtimeTokens = buildRuntimeTokens(student, cls, session);
        const nextMetrics = { ...pendingStep.nextMetrics };
        let nextCodingStatus = pendingStep.nextCodingStatus;

        if (session.unit === 3 && pendingStep.stepId === 'U3_FOLLOWUP_PROMPTS') {
          const u3Item = pack.unit3.items.find((it) => it.itemCode === session.scenarioOrItemId) || null;
          const bankById = new Map(pack.emotionWordBank.map((w) => [w.id, w.label]));
          const fallbackLabels = String(session.unitMetrics.u3_guessed_emotion_words || '')
            .split(';')
            .filter(Boolean)
            .map((id) => bankById.get(id) || id);
          const classification = await classifyUnit3Empathy({
            itemCode: session.scenarioOrItemId,
            storyText: u3Item?.storyText || '',
            selectedEmotionLabels: ramEntry?.u3Draft?.selectedEmotionLabels || fallbackLabels,
            reasonText: ramEntry?.u3Draft?.reasonText || '',
            followup1Alt: pendingStep.u3FollowupData?.followup1Alt || '',
            followup2Action: pendingStep.u3FollowupData?.followup2Action || '',
            contentPack: pack,
            provider,
            runtimeTokens,
          });
          nextMetrics.u3_c_emotion = classification.u3_c_emotion;
          nextMetrics.u3_c_reason = classification.u3_c_reason;
          nextMetrics.u3_c_alt_emotion = classification.u3_c_alt_emotion;
          nextMetrics.u3_c_helpful_action = classification.u3_c_helpful_action;
          nextMetrics.u3_completeness_score = classification.u3_completeness_score;
          nextCodingStatus = classification.codingStatus;
        } else if (session.unit === 4 && pendingStep.u4SpeechData) {
          const u4Item =
            session.scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID
              ? null
              : pack.unit4.items.find((it) => it.itemCode === session.scenarioOrItemId) || null;
          const scenarioText =
            session.scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID
              ? pendingStep.u4SpeechData.customScenarioText || ramEntry?.u4CustomScenarioText || ''
              : u4Item?.scenarioText || '';
          const classification = await classifyUnit4Quality({
            itemCode: session.scenarioOrItemId,
            category:
              session.scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID
                ? CUSTOM_SELF_SCENARIO_ID
                : u4Item?.category || '',
            scenarioText,
            studentSpeech: pendingStep.u4SpeechData.studentSpeech,
            contentPack: pack,
            provider,
            runtimeTokens,
          });
          if (pendingStep.u4SpeechData.draftType === 'first') {
            nextMetrics.u4_q_feeling = classification.u4_q_feeling;
            nextMetrics.u4_q_request = classification.u4_q_request;
            nextMetrics.u4_q_respect = classification.u4_q_respect;
            nextMetrics.u4_q_fit = classification.u4_q_fit;
            nextMetrics.u4_first_quality_score = classification.totalScore;
            nextCodingStatus = classification.codingStatus;
          } else {
            nextMetrics.u4_rewrite_quality_score = classification.totalScore;
            nextCodingStatus =
              classification.codingStatus === 'failed' || nextCodingStatus === 'failed'
                ? 'failed'
                : 'ok';
          }
        }

        const nextStepCompletion = {
          ...session.stepCompletion,
          [pendingStep.stepId]: true,
        };
        updated = db.updateSelSession(session.id, {
          status: 'ACTIVE',
          currentStep: pendingStep.nextStep,
          stepCompletion: nextStepCompletion,
          studentTotalChars: session.studentTotalChars + (pendingStep.addedChars || 0),
          crisisTriggered: true,
          crisisLevel: mergeCrisisLevel(session.crisisLevel, nextLevel),
          codingStatus: nextCodingStatus,
          unitMetrics: nextMetrics,
          lastErrorCode: null,
          lastActivityAt: nowIso,
        });

        const turnSeq = db.countStepMeta(session.id) + 1;
        db.insertStepMeta({
          sessionId: session.id,
          stepId: pendingStep.stepId,
          turnSeq,
          charCount: pendingStep.addedChars || 0,
          usedSafeFallback: true,
        });

        const activeRam = turnStore.recordTurn(session.id, student.id, updated.expiresAt, {
          userText: pendingStep.textToModerate,
          aiMessage,
        });
        activeRam.pendingConfirmPayload = null;
        if (pendingStep.u3Step1Draft) activeRam.u3Draft = pendingStep.u3Step1Draft;
        if (pendingStep.u4SpeechData?.customScenarioText) {
          activeRam.u4CustomScenarioText = pendingStep.u4SpeechData.customScenarioText;
        }
        if (pendingStep.sampleTextToCapture && pendingStep.sampleTextToCapture.trim().length > 0) {
          maybeRecordEncryptedSample({
            session: updated,
            student,
            cls,
            stepId: pendingStep.stepId,
            text: pendingStep.sampleTextToCapture,
            nowMs,
          });
        }
      } else {
        updated = db.updateSelSession(session.id, {
          status: 'ACTIVE',
          crisisTriggered: true,
          crisisLevel: mergeCrisisLevel(session.crisisLevel, nextLevel),
          lastActivityAt: nowIso,
        });
        if (ramEntry) {
          ramEntry.pendingConfirmPayload = null;
          ramEntry.lastAiMessage = aiMessage;
        }
      }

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
      const canFinishDirectlyInU4NoRewrite =
        session.unit === 4 && session.currentStep === 'U4_AI_FEEDBACK_AND_REWRITE';
      if (
        session.status !== 'ACTIVE' ||
        (!session.currentStep.endsWith('_READY_TO_FINISH') && !canFinishDirectlyInU4NoRewrite)
      ) {
        throw new SelError('SESSION_NOT_READY_TO_COMPLETE');
      }
      if (!cls.classroomOpen) {
        closeClassroomWindow(cls.id);
        throw new SelError('CLASSROOM_CLOSED');
      }
      const nextStepCompletion = {
        ...session.stepCompletion,
        [session.currentStep]: { completed: true, guide_fallback: false },
        ...(canFinishDirectlyInU4NoRewrite ? { U4_READY_TO_FINISH: { completed: true, guide_fallback: false } } : {}),
      };
      const nextUnitMetrics = canFinishDirectlyInU4NoRewrite
        ? {
            ...session.unitMetrics,
            u4_did_rewrite: false,
            u4_rewrite_chars: 0,
          }
        : session.unitMetrics;

      // Return the already-audited closing once, then erase RAM. Terminal reloads
      // never recover child words. Safety sessions retain their original response.
      const closingRam = turnStore.get(session.id);
      const closingText = session.crisisTriggered ? null : canFinishDirectlyInU4NoRewrite
        ? makeGuidance({ unit: 4, stepId: 'U4_AI_FEEDBACK_AND_REWRITE', characterId: session.characterId,
            currentText: '', currentSelections: ['這次不改寫'], priorWords: closingRam?.guidanceWords || [] }).text
        : closingRam?.lastAiMessage?.text || null;

      const updated = db.updateSelSession(session.id, {
        status: 'COMPLETED',
        endReason: 'completed',
        currentStep: canFinishDirectlyInU4NoRewrite ? 'U4_READY_TO_FINISH' : session.currentStep,
        completedVoluntarily: true,
        stepCompletion: nextStepCompletion,
        unitMetrics: nextUnitMetrics,
        lastErrorCode: null,
        lastActivityAt: nowIso,
        endedAt: nowIso,
      });
      clearSessionRam(session.id);
      return { ...buildSessionState(updated), ...(closingText ? { closingText } : {}) };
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
      crisisLevel: wasAwaitingConfirm
        ? mergeCrisisLevel(session.crisisLevel, 'B_declined')
        : session.crisisLevel,
      lastActivityAt: nowIso,
      endedAt: nowIso,
    });
    purgeSessionSamplesOnNonCompleted(session.id);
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
