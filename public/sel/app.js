// WithU 兒童 SEL v3 — 學生端核心邏輯（零 bundler 原生 ESM、嚴格對齊 M0/M2 鎖定契約）

const LOGIN_CODE_CHARSET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LOGIN_CODE_SET = new Set(LOGIN_CODE_CHARSET);
const LOGIN_CODE_LENGTH = 9;
const CUSTOM_SELF_ID = 'custom_self';
const PRIOR_FIRST_TIME_NONE = 'first_time_none';
const UNIT3_MAX_EMOTION_CARDS = 5;
const RESEARCH_CHAR_RE = /[\p{L}\p{N}]/u;

const FIXED_TEXTS = Object.freeze({
  DISCLAIMER: 'AI 角色',
  NO_REAL_NAME: '請不要寫同學或老師的真實姓名',
  CRISIS_STOP: '請告訴老師',
  CRISIS_REMINDER: '記得找老師聊聊喔',
  CRISIS_CONFIRM_QUESTION: '你剛剛說的是題目裡的同學，還是你自己也遇過？',
  CRISIS_CONFIRM_OPTIONS: Object.freeze([
    { id: 'self_experienced', label: '我自己也遇過' },
    { id: 'story_character', label: '題目裡的同學' },
    { id: 'declined', label: '不想說' },
  ]),
});

const CRISIS_CONFIRM_OPTION_HINTS = Object.freeze({
  self_experienced: '這件事我自己也遇過，或正在發生在我身上',
  story_character: '我是在談題目故事裡那位同學遇到的情況',
  declined: '我現在先不想說，想直接繼續練習',
});

const UNIT4_CATEGORY_ORDER = Object.freeze(['invite', 'refuse', 'apologize', 'reconcile']);

const UNIT4_CATEGORY_LABELS = Object.freeze({
  invite: '邀請',
  refuse: '拒絕',
  apologize: '道歉',
  reconcile: '和好',
});

const UNIT_META = Object.freeze({
  1: {
    name: '單元 1：認識情緒',
    desc: '一起練習觀察剛才發生的事、身體的感覺，並幫自己的情緒找到合適的名字。',
    steps: [
      'U1_DESCRIBE_EVENT',
      'U1_BODY_FEELING',
      'U1_INTENSITY_DIRECTION',
      'U1_SELECT_EMOTION_WORDS',
      'U1_READY_TO_FINISH',
    ],
  },
  2: {
    name: '單元 2：調適壓力',
    desc: '先做本堂獨立回報，再整理最近的壓力，挑選一個這次想嘗試的調適方法。',
    steps: [
      'U2_PRIOR_CHECKIN',
      'U2_STRESS_AND_RATING',
      'U2_CHOOSE_COPING',
      'U2_READY_TO_FINISH',
    ],
  },
  3: {
    name: '單元 3：同理他人',
    desc: '讀一則校園故事，猜猜同學可能的感受與原因，並練習從對方的角度多想一步。',
    steps: [
      'U3_GUESS_FEELING_REASON',
      'U3_FOLLOWUP_PROMPTS',
      'U3_READY_TO_FINISH',
    ],
  },
  4: {
    name: '單元 4：建立人際關係',
    desc: '挑選邀請、拒絕、道歉、和好等情境（或寫自己的事），練習說出清楚又尊重的話。',
    steps: [
      'U4_FIRST_DRAFT',
      'U4_AI_FEEDBACK_AND_REWRITE',
      'U4_READY_TO_FINISH',
    ],
  },
});

const INTENSITY_LABELS = Object.freeze([
  { value: 1, label: '很輕微' },
  { value: 2, label: '一點點' },
  { value: 3, label: '中等' },
  { value: 4, label: '滿強烈' },
  { value: 5, label: '非常強' },
]);

const CHARACTER_SVG_FALLBACKS = Object.freeze({
  neutral:
    '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">' +
    '<rect x="10" y="14" width="44" height="36" rx="10" fill="#dbeafe" stroke="#1a56db" stroke-width="3"/>' +
    '<circle cx="24" cy="30" r="4" fill="#1a56db"/>' +
    '<circle cx="40" cy="30" r="4" fill="#1a56db"/>' +
    '<line x1="24" y1="40" x2="40" y2="40" stroke="#1a56db" stroke-width="3" stroke-linecap="round"/>' +
    '</svg>',
  gentle_listener:
    '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">' +
    '<path d="M18 44h28a10 10 0 0 0 1-20 13 13 0 0 0-25-2A9 9 0 0 0 18 44z" fill="#e0f2fe" stroke="#0284c7" stroke-width="3"/>' +
    '<circle cx="26" cy="33" r="2.5" fill="#0369a1"/>' +
    '<circle cx="38" cy="33" r="2.5" fill="#0369a1"/>' +
    '</svg>',
  humorous_light:
    '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">' +
    '<circle cx="22" cy="22" r="7" fill="#dcfce7" stroke="#15803d" stroke-width="3"/>' +
    '<circle cx="42" cy="22" r="7" fill="#dcfce7" stroke="#15803d" stroke-width="3"/>' +
    '<ellipse cx="32" cy="38" rx="18" ry="13" fill="#bbf7d0" stroke="#15803d" stroke-width="3"/>' +
    '<circle cx="22" cy="22" r="2.5" fill="#14532d"/>' +
    '<circle cx="42" cy="22" r="2.5" fill="#14532d"/>' +
    '</svg>',
  calm_analyst:
    '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">' +
    '<polygon points="32,10 52,22 48,48 16,48 12,22" fill="#e0e7ff" stroke="#3730a3" stroke-width="3"/>' +
    '<circle cx="24" cy="31" r="5" fill="#ffffff" stroke="#3730a3" stroke-width="2.5"/>' +
    '<circle cx="40" cy="31" r="5" fill="#ffffff" stroke="#3730a3" stroke-width="2.5"/>' +
    '<circle cx="24" cy="31" r="2" fill="#3730a3"/>' +
    '<circle cx="40" cy="31" r="2" fill="#3730a3"/>' +
    '</svg>',
  energetic_cheer:
    '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">' +
    '<circle cx="32" cy="32" r="14" fill="#fef08a" stroke="#ca8a04" stroke-width="3"/>' +
    '<line x1="32" y1="8" x2="32" y2="14" stroke="#ca8a04" stroke-width="3" stroke-linecap="round"/>' +
    '<line x1="32" y1="50" x2="32" y2="56" stroke="#ca8a04" stroke-width="3" stroke-linecap="round"/>' +
    '<line x1="8" y1="32" x2="14" y2="32" stroke="#ca8a04" stroke-width="3" stroke-linecap="round"/>' +
    '<line x1="50" y1="32" x2="56" y2="32" stroke="#ca8a04" stroke-width="3" stroke-linecap="round"/>' +
    '<circle cx="27" cy="30" r="2.2" fill="#854d0e"/>' +
    '<circle cx="37" cy="30" r="2.2" fill="#854d0e"/>' +
    '</svg>',
  curious_asker:
    '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">' +
    '<polygon points="16,14 26,24 16,28" fill="#ffedd5" stroke="#c2410c" stroke-width="3"/>' +
    '<polygon points="48,14 38,24 48,28" fill="#ffedd5" stroke="#c2410c" stroke-width="3"/>' +
    '<circle cx="32" cy="35" r="14" fill="#fed7aa" stroke="#c2410c" stroke-width="3"/>' +
    '<circle cx="27" cy="33" r="2.3" fill="#7c2d12"/>' +
    '<circle cx="37" cy="33" r="2.3" fill="#7c2d12"/>' +
    '</svg>',
  quiet_companion:
    '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">' +
    '<rect x="28" y="38" width="8" height="16" rx="2" fill="#d6d3d1" stroke="#57534e" stroke-width="2.5"/>' +
    '<circle cx="32" cy="27" r="15" fill="#d1fae5" stroke="#047857" stroke-width="3"/>' +
    '<circle cx="22" cy="33" r="8" fill="#d1fae5" stroke="#047857" stroke-width="2.5"/>' +
    '<circle cx="42" cy="33" r="8" fill="#d1fae5" stroke="#047857" stroke-width="2.5"/>' +
    '</svg>',
});

const state = {
  me: null,
  session: null,
  selectedCharacterId: null,
  selectedScenarioId: null,
  selectedU4Category: 'all',
  lobbyOptions: [],
  lobbyReminderDismissed: false,
  sessionReminderDismissed: false,
  submitting: false,
  pendingIdemKeys: new Map(),
  draft: {},
  retryCountdownTimer: null,
  sessionCountdownTimer: null,
  localRemainingSec: 0,
};

const els = {
  topbar: document.getElementById('student-topbar'),
  topbarDisclaimer: document.getElementById('topbar-disclaimer'),
  topbarNoRealName: document.getElementById('topbar-no-real-name'),
  topbarMeta: document.getElementById('topbar-student-meta'),
  btnLogout: document.getElementById('btn-logout'),

  globalAlert: document.getElementById('global-alert'),

  viewLoading: document.getElementById('view-loading'),
  viewLogin: document.getElementById('view-login'),
  viewLobby: document.getElementById('view-lobby'),
  viewSession: document.getElementById('view-session'),
  viewCrisisStop: document.getElementById('view-crisis-stop'),
  viewEnded: document.getElementById('view-ended'),

  loginForm: document.getElementById('login-form'),
  loginAlert: document.getElementById('login-alert'),
  inputClassCode: document.getElementById('input-class-code'),
  inputLoginCode: document.getElementById('input-login-code'),
  loginCodeLive: document.getElementById('login-code-live'),
  btnLoginSubmit: document.getElementById('btn-login-submit'),

  crisisReminderCard: document.getElementById('crisis-reminder-card'),
  crisisReminderTitle: document.getElementById('crisis-reminder-title'),
  btnDismissReminder: document.getElementById('btn-dismiss-reminder'),
  lobbyClassroomClosed: document.getElementById('lobby-classroom-closed'),
  btnRecheckClassroom: document.getElementById('btn-recheck-classroom'),
  lobbyStartPanel: document.getElementById('lobby-start-panel'),
  lobbyUnitSummary: document.getElementById('lobby-unit-summary'),
  lobbyTimeLimitBadge: document.getElementById('lobby-time-limit-badge'),
  lobbyAlert: document.getElementById('lobby-alert'),
  characterPickerSection: document.getElementById('character-picker-section'),
  characterGrid: document.getElementById('character-grid'),
  neutralGuideSection: document.getElementById('neutral-guide-section'),
  neutralGuideCard: document.getElementById('neutral-guide-card'),
  scenarioSection: document.getElementById('scenario-section'),
  scenarioHeading: document.getElementById('scenario-heading'),
  scenarioUnitHint: document.getElementById('scenario-unit-hint'),
  u4CategoryTabs: document.getElementById('u4-category-tabs'),
  scenarioList: document.getElementById('scenario-list'),
  unitUnsupportedBox: document.getElementById('unit-unsupported-box'),
  btnStartSession: document.getElementById('btn-start-session'),
  btnRefreshLobby: document.getElementById('btn-refresh-lobby'),

  sessionReminderCard: document.getElementById('session-reminder-card'),
  sessionReminderTitle: document.getElementById('session-reminder-title'),
  btnDismissSessionReminder: document.getElementById('btn-dismiss-session-reminder'),
  sessionUnitBadge: document.getElementById('session-unit-badge'),
  sessionStepCounter: document.getElementById('session-step-counter'),
  sessionTimerBadge: document.getElementById('session-timer-badge'),
  btnLeaveEarly: document.getElementById('btn-leave-early'),
  sessionProgressFill: document.getElementById('session-progress-fill'),
  sessionReloadNotice: document.getElementById('session-reload-notice'),
  sessionAlert: document.getElementById('session-alert'),
  sessionStoryCard: document.getElementById('session-story-card'),
  aiBubble: document.getElementById('ai-bubble'),
  aiBubbleAvatar: document.getElementById('ai-bubble-avatar'),
  aiBubbleName: document.getElementById('ai-bubble-name'),
  aiBubbleText: document.getElementById('ai-bubble-text'),
  sessionStepTitle: document.getElementById('session-step-title'),
  sessionStepPrompt: document.getElementById('session-step-prompt'),
  stepBody: document.getElementById('step-body'),

  btnCrisisBackHome: document.getElementById('btn-crisis-back-home'),
  endedHeading: document.getElementById('ended-heading'),
  endedMessage: document.getElementById('ended-message'),
  btnEndedBackHome: document.getElementById('btn-ended-back-home'),

  leaveEarlyModal: document.getElementById('leave-early-modal'),
  btnConfirmLeaveEarly: document.getElementById('btn-confirm-leave-early'),
  btnCancelLeaveEarly: document.getElementById('btn-cancel-leave-early'),
};

function generateUuidV4() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function normalizeLoginCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[\s-]+/g, '').toUpperCase();
}

function formatLoginCodeDisplay(raw) {
  const clean = normalizeLoginCode(raw).slice(0, LOGIN_CODE_LENGTH);
  if (clean.length <= 3) return clean;
  if (clean.length <= 6) return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  return `${clean.slice(0, 3)}-${clean.slice(3, 6)}-${clean.slice(6)}`;
}

function validateLoginCode(raw) {
  const clean = normalizeLoginCode(raw);
  const invalidChars = [];
  for (const ch of clean) {
    if (!LOGIN_CODE_SET.has(ch) && !invalidChars.includes(ch)) {
      invalidChars.push(ch);
    }
  }
  return {
    clean,
    valid: clean.length === LOGIN_CODE_LENGTH && invalidChars.length === 0,
    invalidChars,
  };
}

function countResearchChars(text) {
  if (!text) return 0;
  return [...String(text).normalize('NFC')].filter((c) => RESEARCH_CHAR_RE.test(c)).length;
}

function formatSeconds(sec) {
  const safe = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function resolveCharacterAsset(charSpec) {
  const id = charSpec?.id || 'neutral';
  const raw = typeof charSpec?.illustrationAsset === 'string' ? charSpec.illustrationAsset.trim() : '';
  if (raw && raw.startsWith('assets/characters/') && !raw.includes('..')) {
    return raw;
  }
  return `assets/characters/${id}.png`;
}

function createCharacterAvatar(charSpec, sizeClass = '') {
  const wrap = document.createElement('div');
  wrap.className = `avatar-wrap${sizeClass ? ` ${sizeClass}` : ''}`;

  const id = charSpec?.id || 'neutral';
  const name = charSpec?.name || '學習助手';
  const img = document.createElement('img');
  img.className = 'avatar-img';
  img.src = resolveCharacterAsset(charSpec);
  img.alt = `${name}（電腦程式角色圖示）`;

  img.addEventListener('error', () => {
    const fallback = document.createElement('div');
    fallback.className = 'avatar-fallback';
    fallback.setAttribute('role', 'img');
    fallback.setAttribute('aria-label', `${name}幾何圖示`);
    fallback.innerHTML = CHARACTER_SVG_FALLBACKS[id] || CHARACTER_SVG_FALLBACKS.neutral;
    img.replaceWith(fallback);
  });

  wrap.appendChild(img);
  return wrap;
}

function showView(name) {
  const views = {
    loading: els.viewLoading,
    login: els.viewLogin,
    lobby: els.viewLobby,
    session: els.viewSession,
    crisis: els.viewCrisisStop,
    ended: els.viewEnded,
  };
  for (const [key, node] of Object.entries(views)) {
    node.classList.toggle('hidden', key !== name);
  }
  const loggedIn = Boolean(state.me) && name !== 'login' && name !== 'loading';
  els.topbar.classList.toggle('hidden', !loggedIn);

  if (name !== 'session') {
    stopSessionCountdown();
  }
}

function setBanner(el, type, message, actionBtn = null) {
  if (!message) {
    el.className = 'banner hidden';
    el.textContent = '';
    return;
  }
  el.className = `banner banner--${type}`;
  el.textContent = '';
  const row = document.createElement('div');
  row.className = 'banner-row';
  const textNode = document.createElement('div');
  textNode.textContent = message;
  row.appendChild(textNode);
  if (actionBtn) {
    row.appendChild(actionBtn);
  }
  el.appendChild(row);
}

function clearAllAlerts() {
  setBanner(els.globalAlert, 'info', '');
  setBanner(els.loginAlert, 'info', '');
  setBanner(els.lobbyAlert, 'info', '');
  setBanner(els.sessionAlert, 'info', '');
}

function stopRetryCountdown() {
  if (state.retryCountdownTimer) {
    clearInterval(state.retryCountdownTimer);
    state.retryCountdownTimer = null;
  }
}

function startLoginRateLimitCountdown(retryAfterSec, baseMessage) {
  stopRetryCountdown();
  let remaining = Math.max(1, Number(retryAfterSec) || 60);
  els.btnLoginSubmit.disabled = true;

  const renderTick = () => {
    if (remaining <= 0) {
      stopRetryCountdown();
      els.btnLoginSubmit.disabled = false;
      setBanner(els.loginAlert, 'info', '現在可以重新嘗試登入了。');
      return;
    }
    setBanner(
      els.loginAlert,
      'warn',
      `${baseMessage} 請稍候 ${remaining} 秒後再試，或請老師於教師控制台重設本班限流。`
    );
    remaining -= 1;
  };

  renderTick();
  state.retryCountdownTimer = setInterval(renderTick, 1000);
}

function stopSessionCountdown() {
  if (state.sessionCountdownTimer) {
    clearInterval(state.sessionCountdownTimer);
    state.sessionCountdownTimer = null;
  }
}

function startSessionCountdown(remainingSec) {
  stopSessionCountdown();
  state.localRemainingSec = Math.max(0, Math.floor(Number(remainingSec) || 0));

  const updateBadge = () => {
    els.sessionTimerBadge.textContent = `剩餘時間 ${formatSeconds(state.localRemainingSec)}`;
    els.sessionTimerBadge.className =
      state.localRemainingSec <= 120 ? 'badge badge--yellow' : 'badge badge--green';
  };

  updateBadge();
  state.sessionCountdownTimer = setInterval(() => {
    if (state.localRemainingSec > 0) {
      state.localRemainingSec -= 1;
      updateBadge();
    } else {
      stopSessionCountdown();
    }
  }, 1000);
}

async function apiRequest(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = Object.assign({}, options.headers || {});
  const fetchOptions = {
    method,
    credentials: 'same-origin',
    headers,
  };

  if (method !== 'GET' && method !== 'HEAD') {
    headers['Content-Type'] = 'application/json';
    fetchOptions.body = JSON.stringify(options.body ?? {});
  }

  let res;
  try {
    res = await fetch(url, fetchOptions);
  } catch {
    return {
      ok: false,
      status: 0,
      networkError: true,
      retryAfter: null,
      code: 'NETWORK_ERROR',
      message: '網路連線好像暫時中斷了，請確認網路後再按一次重試。',
      details: {},
    };
  }

  const retryAfterHeader = res.headers.get('Retry-After');
  const retryAfter = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : null;

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (res.ok) {
    return { ok: true, status: res.status, data, retryAfter };
  }

  const errObj = data?.error || {};
  return {
    ok: false,
    status: res.status,
    networkError: false,
    retryAfter: Number.isFinite(retryAfter) ? retryAfter : null,
    code: errObj.code || `HTTP_${res.status}`,
    message: errObj.message || '系統暫時無法處理這個動作，請稍後再試。',
    retryable: Boolean(errObj.retryable),
    details: errObj.details || {},
  };
}

function getIdempotencyKey(sessionId, stepKey) {
  const mapKey = `${sessionId}:${stepKey}`;
  if (!state.pendingIdemKeys.has(mapKey)) {
    state.pendingIdemKeys.set(mapKey, generateUuidV4());
  }
  return state.pendingIdemKeys.get(mapKey);
}

function clearIdempotencyKey(sessionId, stepKey) {
  state.pendingIdemKeys.delete(`${sessionId}:${stepKey}`);
}

function clearAllSessionIdemKeys(sessionId) {
  for (const key of state.pendingIdemKeys.keys()) {
    if (key.startsWith(`${sessionId}:`)) {
      state.pendingIdemKeys.delete(key);
    }
  }
}

function findCharacterSpec(characterId) {
  const list = Array.isArray(state.me?.characters) ? state.me.characters : [];
  const found = list.find((c) => c.id === characterId);
  if (found) return found;
  if (characterId === 'neutral') {
    return {
      id: 'neutral',
      name: '學習助手',
      toneLabel: '平實中性',
      illustrationAsset: 'assets/characters/neutral.png',
    };
  }
  return list[0] || {
    id: 'neutral',
    name: '學習助手',
    toneLabel: '平實中性',
    illustrationAsset: 'assets/characters/neutral.png',
  };
}

function updateTopbar() {
  if (!state.me) return;
  els.topbarDisclaimer.textContent = state.me.disclaimerText || FIXED_TEXTS.DISCLAIMER;
  els.topbarNoRealName.textContent = state.me.noRealNameReminderText || FIXED_TEXTS.NO_REAL_NAME;
  const classLabel = state.me.className || state.me.classId || '';
  const codeLabel = state.me.studyCode || '';
  els.topbarMeta.textContent = [classLabel, codeLabel].filter(Boolean).join(' · ');
}

function handleSessionAuthError(res, targetAlert) {
  if (res.code === 'SESSION_SUPERSEDED') {
    state.me = null;
    state.session = null;
    showView('login');
    setBanner(
      els.loginAlert,
      'warn',
      '這個帳號剛剛在別台電腦登入，所以這個畫面已登出。如果需要使用，請重新輸入班級與 9 碼登入碼。'
    );
    return true;
  }
  if (res.status === 401 || res.code === 'UNAUTHENTICATED') {
    state.me = null;
    state.session = null;
    showView('login');
    setBanner(els.loginAlert, 'info', '登入已逾時，請重新輸入班級代碼與 9 碼登入碼。');
    return true;
  }
  if (res.code === 'CLASSROOM_CLOSED') {
    state.session = null;
    if (state.me) state.me.classroomOpen = false;
    renderLobby();
    setBanner(
      els.lobbyAlert,
      'warn',
      '現在不是課堂開放時間（老師可能已關閉課堂），請等老師開放後再重新檢查。'
    );
    return true;
  }
  if (res.code === 'SESSION_TIME_EXPIRED') {
    state.session = null;
    renderEndedScreen(
      '這次練習時間到囉',
      '單次練習時間已經結束，你剛才的練習已經安全結算。如果有需要，下一堂課可以再開一次新練習。'
    );
    return true;
  }
  if (res.code === 'SESSION_CRISIS_STOPPED') {
    if (state.session) clearAllSessionIdemKeys(state.session.sessionId);
    state.session = null;
    showView('crisis');
    return true;
  }
  if (targetAlert && res.code === 'RATE_LIMITED') {
    const sec = res.retryAfter || 30;
    setBanner(targetAlert, 'warn', `操作太頻繁了，請等待約 ${sec} 秒後再試。`);
    return true;
  }
  return false;
}

async function bootApp() {
  clearAllAlerts();
  showView('loading');

  const res = await apiRequest('/api/sel/me');
  if (!res.ok) {
    state.me = null;
    state.session = null;
    showView('login');
    if (res.code === 'SESSION_SUPERSEDED') {
      setBanner(
        els.loginAlert,
        'warn',
        '這個帳號剛剛在別台裝置登入，目前畫面已登出，請重新登入。'
      );
    } else if (res.networkError) {
      setBanner(els.loginAlert, 'danger', res.message);
    }
    return;
  }

  state.me = res.data;
  updateTopbar();

  // 頁面重整（F5）自動偵測 activeSession 並呼叫 GET /api/sel/sessions/:id 續接
  const active = state.me.activeSession;
  if (active && active.sessionId && (active.status === 'ACTIVE' || active.status === 'AWAITING_CRISIS_CONFIRM')) {
    await resumeExistingSession(active.sessionId);
    return;
  }

  renderLobby();
}

async function resumeExistingSession(sessionId) {
  showView('loading');
  const res = await apiRequest(`/api/sel/sessions/${encodeURIComponent(sessionId)}`);
  if (!res.ok) {
    if (handleSessionAuthError(res, els.lobbyAlert)) return;
    renderLobby();
    setBanner(els.lobbyAlert, 'warn', res.message || '無法載入先前進行中的練習，已回到首頁。');
    return;
  }

  const session = res.data?.session;
  if (!session) {
    renderLobby();
    return;
  }

  applySessionState(session);
}

function applySessionState(session, options = {}) {
  state.session = session;
  state.draft = {};

  if (session.status === 'CRISIS_STOPPED') {
    clearAllSessionIdemKeys(session.sessionId);
    showView('crisis');
    return;
  }

  if (session.status === 'COMPLETED') {
    clearAllSessionIdemKeys(session.sessionId);
    const cleanClosing = session.closingText
      ? session.closingText.replace(/[^。！]*「完成」[^。！]*[。！]?$/u, '').trim()
      : '';
    renderEndedScreen(
      '太棒了，你完成這次練習了！',
      cleanClosing || '謝謝你花時間整理自己的想法與感受。你可以回到首頁休息，或依老師安排繼續下一次練習。'
    );
    return;
  }

  if (session.status === 'TIME_EXPIRED') {
    clearAllSessionIdemKeys(session.sessionId);
    renderEndedScreen(
      '這次練習時間到囉',
      '單次練習時間已經結束，系統已安全收尾。'
    );
    return;
  }

  if (session.status === 'ABANDONED') {
    clearAllSessionIdemKeys(session.sessionId);
    renderEndedScreen(
      '已結束這次練習',
      '這次練習已提早結束，剛才輸入的內容都已清除。'
    );
    return;
  }

  if (session.status === 'SYSTEM_ERROR') {
    clearAllSessionIdemKeys(session.sessionId);
    renderEndedScreen(
      '系統暫時發生狀況',
      '剛才安全檢查或連線發生狀況，這次練習已自動結束。請告知老師，或回到首頁再試一次。'
    );
    return;
  }

  if (options.isNewSession) {
    state.sessionReminderDismissed = false;
  }

  renderSessionView();
}

function inferUnit4Category(item) {
  const raw = typeof item?.category === 'string' ? item.category.trim().toLowerCase() : '';
  if (UNIT4_CATEGORY_LABELS[raw]) return raw;
  const code = String(item?.id || item?.itemCode || '').toUpperCase();
  if (code.startsWith('U4_INV')) return 'invite';
  if (code.startsWith('U4_REF')) return 'refuse';
  if (code.startsWith('U4_APO')) return 'apologize';
  if (code.startsWith('U4_REC')) return 'reconcile';
  return '';
}

function getRawUnitItems() {
  const cfg = state.me?.unitConfig || {};
  if (Array.isArray(cfg.scenarios) && cfg.scenarios.length > 0) return cfg.scenarios;
  if (Array.isArray(cfg.items) && cfg.items.length > 0) return cfg.items;
  return [];
}

function normalizeLobbyOption(raw, unit) {
  const id = raw.id || raw.itemCode || '';
  const label = raw.label || raw.title || id;
  const storyText = raw.storyText || '';
  const scenarioText = raw.scenarioText || '';
  const promptHint = raw.promptHint || '';
  const characterNames = Array.isArray(raw.characterNames) ? raw.characterNames.filter(Boolean) : [];
  const rubricPoints = Array.isArray(raw.rubricPoints) ? raw.rubricPoints.filter(Boolean) : [];
  const category = unit === 4 ? inferUnit4Category(raw) : '';
  return {
    id,
    label,
    desc: promptHint || storyText || scenarioText || '',
    storyText,
    scenarioText,
    characterNames,
    rubricPoints,
    category,
  };
}

function findActiveItemMeta(session) {
  if (!session) return null;
  const unit = Number(session.unit);
  const itemId = session.scenarioOrItemId;
  const rawItems = getRawUnitItems();
  const matchedRaw = rawItems.find((it) => (it.id || it.itemCode) === itemId) || null;
  const normalized = matchedRaw ? normalizeLobbyOption(matchedRaw, unit) : null;
  const cp = session.currentPrompt || {};

  if (itemId === CUSTOM_SELF_ID) {
    return {
      id: CUSTOM_SELF_ID,
      label: cp.itemTitle || '我自己的事',
      storyText: '',
      scenarioText: cp.scenarioText || '請寫下最近發生在你自己身上的人際溝通情境，並練習怎麼回應對方。',
      characterNames: [],
      category: '',
      rubricPoints: Array.isArray(cp.rubricPoints) ? cp.rubricPoints : [],
      isCustomSelf: true,
    };
  }

  return {
    id: itemId,
    label: cp.itemTitle || normalized?.label || itemId,
    storyText: cp.storyText || normalized?.storyText || '',
    scenarioText: cp.scenarioText || normalized?.scenarioText || '',
    characterNames:
      Array.isArray(cp.characterNames) && cp.characterNames.length > 0
        ? cp.characterNames
        : normalized?.characterNames || [],
    category: inferUnit4Category({ category: cp.category || normalized?.category, id: itemId }),
    rubricPoints:
      Array.isArray(cp.rubricPoints) && cp.rubricPoints.length > 0
        ? cp.rubricPoints
        : normalized?.rubricPoints || [],
    isCustomSelf: false,
  };
}

function renderLobby() {
  if (!state.me) {
    showView('login');
    return;
  }

  clearAllAlerts();
  updateTopbar();
  showView('lobby');

  const showReminder = Boolean(state.me.hasUnhandledACrisis) && !state.lobbyReminderDismissed;
  els.crisisReminderTitle.textContent = state.me.crisisReminderText || FIXED_TEXTS.CRISIS_REMINDER;
  els.crisisReminderCard.classList.toggle('hidden', !showReminder);

  const isOpen = Boolean(state.me.classroomOpen);
  els.lobbyClassroomClosed.classList.toggle('hidden', isOpen);
  els.lobbyStartPanel.classList.toggle('hidden', !isOpen);
  if (!isOpen) return;

  const unit = Number(state.me.activeUnit) || 1;
  const unitInfo = UNIT_META[unit] || UNIT_META[1];
  els.lobbyUnitSummary.textContent = `${unitInfo.name} — ${unitInfo.desc}`;
  els.lobbyTimeLimitBadge.textContent = `單次限時 ${state.me.sessionLimitMinutes || 20} 分鐘`;

  // 雙模式呈現：實驗組可選 6 非人類角色；對照組固定中性助手且隱藏一切切換與分組詞彙
  const isCharacterChoice = state.me.mode === 'character_choice';
  els.characterPickerSection.classList.toggle('hidden', !isCharacterChoice);
  els.neutralGuideSection.classList.toggle('hidden', isCharacterChoice);

  const chars = Array.isArray(state.me.characters) ? state.me.characters : [];
  if (isCharacterChoice) {
    const selectable = chars.filter((c) => c.id !== 'neutral');
    const available = selectable.length > 0 ? selectable : chars;
    if (!available.some((c) => c.id === state.selectedCharacterId)) {
      state.selectedCharacterId = available[0]?.id || 'gentle_listener';
    }
    renderCharacterGrid(available);
    els.scenarioHeading.textContent =
      unit === 3 ? '2. 選一則今天想練習的校園故事' : '2. 選擇今天想練習的主題';
  } else {
    state.selectedCharacterId = 'neutral';
    const neutralSpec = findCharacterSpec('neutral');
    els.neutralGuideCard.textContent = '';
    els.neutralGuideCard.appendChild(createCharacterAvatar(neutralSpec, 'avatar-wrap--sm'));
    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'character-name';
    title.textContent = neutralSpec.name || '學習助手';
    const desc = document.createElement('div');
    desc.className = 'character-tone';
    desc.textContent = '由 AI 角色學習助手引導你一步一步完成今天的練習。';
    info.appendChild(title);
    info.appendChild(desc);
    els.neutralGuideCard.appendChild(info);
    els.scenarioHeading.textContent =
      unit === 3 ? '選一則今天想練習的校園故事' : '選擇今天想練習的主題';
  }

  const supportedUnit = unit === 1 || unit === 2 || unit === 3 || unit === 4;
  els.unitUnsupportedBox.classList.toggle('hidden', supportedUnit);
  els.scenarioSection.classList.toggle('hidden', !supportedUnit);
  els.btnStartSession.disabled = !supportedUnit;

  if (!supportedUnit) return;

  const rawItems = getRawUnitItems();
  const options = rawItems
    .map((sc) => normalizeLobbyOption(sc, unit))
    .filter((o) => Boolean(o.id) && (unit !== 3 || o.id !== CUSTOM_SELF_ID));

  // 單元 3 嚴禁提供「我自己的事（custom_self）」；單元 1、2、4 依 allowCustomSelf 提供
  if (unit !== 3 && state.me.unitConfig?.allowCustomSelf !== false) {
    options.push({
      id: CUSTOM_SELF_ID,
      label: '我自己的事',
      desc:
        unit === 4
          ? '寫一件自己最近遇到的人際相處情況來練習怎麼回應。'
          : '寫一件最近發生在自己身上的事來練習。',
      storyText: '',
      scenarioText: '',
      characterNames: [],
      rubricPoints: [],
      category: CUSTOM_SELF_ID,
    });
  }

  state.lobbyOptions = options;

  if (unit === 3) {
    els.scenarioUnitHint.textContent =
      '本單元會從校園故事題庫中選題練習，不提供「我自己的事」。點選一則故事就可以開始。';
    els.scenarioUnitHint.classList.remove('hidden');
    els.u4CategoryTabs.classList.add('hidden');
    els.u4CategoryTabs.textContent = '';
  } else if (unit === 4) {
    els.scenarioUnitHint.textContent =
      '可以先用下方分類（邀請／拒絕／道歉／和好）篩選題目，或選擇「我自己的事」。';
    els.scenarioUnitHint.classList.remove('hidden');
    els.u4CategoryTabs.classList.remove('hidden');
  } else {
    els.scenarioUnitHint.classList.add('hidden');
    els.scenarioUnitHint.textContent = '';
    els.u4CategoryTabs.classList.add('hidden');
    els.u4CategoryTabs.textContent = '';
  }

  if (unit === 4) {
    renderU4CategoryTabs(options);
    renderFilteredU4ScenarioCards(options);
  } else {
    if (!options.some((o) => o.id === state.selectedScenarioId)) {
      state.selectedScenarioId = options[0]?.id || null;
    }
    renderScenarioCards(options, unit);
  }
}

function getVisibleU4Options(allOptions, category) {
  if (category === 'all') return allOptions;
  if (category === CUSTOM_SELF_ID) {
    return allOptions.filter((o) => o.id === CUSTOM_SELF_ID);
  }
  return allOptions.filter((o) => o.category === category);
}

function renderU4CategoryTabs(allOptions) {
  els.u4CategoryTabs.textContent = '';
  const hasCustom = allOptions.some((o) => o.id === CUSTOM_SELF_ID);
  const tabDefs = [
    { id: 'all', label: '全部', count: allOptions.length },
    ...UNIT4_CATEGORY_ORDER.map((cat) => ({
      id: cat,
      label: UNIT4_CATEGORY_LABELS[cat],
      count: allOptions.filter((o) => o.category === cat).length,
    })),
  ];
  if (hasCustom) {
    tabDefs.push({ id: CUSTOM_SELF_ID, label: '我自己的事', count: 1 });
  }

  if (!tabDefs.some((t) => t.id === state.selectedU4Category)) {
    state.selectedU4Category = 'all';
  }

  for (const tab of tabDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'category-tab';
    btn.setAttribute('role', 'tab');
    const active = tab.id === state.selectedU4Category;
    btn.setAttribute('aria-selected', String(active));
    btn.dataset.category = tab.id;
    btn.textContent = `${tab.label}（${tab.count}）`;
    btn.addEventListener('click', () => {
      state.selectedU4Category = tab.id;
      renderU4CategoryTabs(allOptions);
      renderFilteredU4ScenarioCards(allOptions);
    });
    els.u4CategoryTabs.appendChild(btn);
  }
}

function renderFilteredU4ScenarioCards(allOptions) {
  const visible = getVisibleU4Options(allOptions, state.selectedU4Category);
  if (!visible.some((o) => o.id === state.selectedScenarioId)) {
    state.selectedScenarioId = visible[0]?.id || null;
  }
  renderScenarioCards(visible, 4, () => renderFilteredU4ScenarioCards(allOptions));
}

function renderCharacterGrid(characters) {
  els.characterGrid.textContent = '';
  const groups = (state.me.characterEnergyGroups || []).map(({ label, ids }) => [label, ids]);
  for (const [label, ids] of groups) {
    const heading = document.createElement('h3');
    heading.className = 'energy-heading';
    heading.textContent = label;
    els.characterGrid.appendChild(heading);
  for (const ch of ids.map((id) => characters.find((ch) => ch.id === id)).filter(Boolean)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'character-card';
    const selected = ch.id === state.selectedCharacterId;
    btn.setAttribute('aria-pressed', String(selected));
    if (selected) btn.classList.add('character-card--selected');

    btn.appendChild(createCharacterAvatar(ch));

    const nameEl = document.createElement('span');
    nameEl.className = 'character-name';
    nameEl.textContent = ch.name;
    btn.appendChild(nameEl);
    const aiLabel = document.createElement('span');
    aiLabel.className = 'badge badge--blue';
    aiLabel.textContent = 'AI 角色';
    btn.appendChild(aiLabel);

    if (ch.toneLabel) {
      const toneEl = document.createElement('span');
      toneEl.className = 'character-tone';
      toneEl.textContent = ch.toneLabel;
      btn.appendChild(toneEl);
    }

    btn.addEventListener('click', () => {
      state.selectedCharacterId = ch.id;
      renderCharacterGrid(characters);
    });
    els.characterGrid.appendChild(btn);
  }
  }
}

function renderScenarioCards(options, unit = 1, onSelectRerender = null) {
  els.scenarioList.textContent = '';
  if (options.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'field-hint';
    empty.textContent =
      unit === 4 && state.selectedU4Category !== 'all'
        ? '這個分類目前沒有啟用的題目，請切換其他分類或選擇「全部」。'
        : '老師目前尚未啟用任何練習主題，請舉手請老師於教師控制台勾選啟用情境。';
    els.scenarioList.appendChild(empty);
    els.btnStartSession.disabled = true;
    return;
  }

  els.btnStartSession.disabled = false;
  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-card';
    btn.dataset.scenarioId = opt.id;
    const selected = opt.id === state.selectedScenarioId;
    btn.setAttribute('aria-pressed', String(selected));
    if (selected) btn.classList.add('choice-card--selected');

    const headerRow = document.createElement('div');
    headerRow.className = 'choice-card-header';

    const title = document.createElement('span');
    title.className = 'choice-card-title';
    title.textContent = opt.label;
    headerRow.appendChild(title);

    if (unit === 4 && opt.category) {
      const catBadge = document.createElement('span');
      catBadge.className = opt.id === CUSTOM_SELF_ID ? 'badge badge--yellow' : 'badge badge--blue';
      catBadge.textContent =
        opt.id === CUSTOM_SELF_ID ? '自訂' : UNIT4_CATEGORY_LABELS[opt.category] || opt.category;
      headerRow.appendChild(catBadge);
    } else if (unit === 3 && Array.isArray(opt.characterNames) && opt.characterNames.length > 0) {
      const charBadge = document.createElement('span');
      charBadge.className = 'badge badge--gray';
      charBadge.textContent = `主角：${opt.characterNames.join('、')}`;
      headerRow.appendChild(charBadge);
    }

    btn.appendChild(headerRow);

    if (opt.desc) {
      const desc = document.createElement('span');
      desc.className = 'choice-card-desc';
      desc.textContent = opt.desc;
      btn.appendChild(desc);
    }

    btn.addEventListener('click', () => {
      state.selectedScenarioId = opt.id;
      if (typeof onSelectRerender === 'function') {
        onSelectRerender();
      } else {
        renderScenarioCards(options, unit);
      }
    });
    els.scenarioList.appendChild(btn);
  }
}

async function handleStartSession() {
  if (state.submitting || !state.me) return;
  if (!state.selectedScenarioId) {
    setBanner(els.lobbyAlert, 'warn', '請先選擇一個今天想練習的主題。');
    return;
  }
  if (Number(state.me.activeUnit) === 3 && state.selectedScenarioId === CUSTOM_SELF_ID) {
    setBanner(els.lobbyAlert, 'warn', '單元 3（同理他人）不提供「我自己的事」，請從題庫選擇一則故事。');
    return;
  }

  state.submitting = true;
  els.btnStartSession.disabled = true;
  els.btnStartSession.textContent = '準備中…';
  setBanner(els.lobbyAlert, 'info', '');

  const characterId =
    state.me.mode === 'character_choice' ? state.selectedCharacterId : 'neutral';

  const res = await apiRequest('/api/sel/sessions', {
    method: 'POST',
    body: {
      characterId,
      scenarioId: state.selectedScenarioId,
      clientConfigVersion: state.me.configVersion,
    },
  });

  state.submitting = false;
  els.btnStartSession.disabled = false;
  els.btnStartSession.textContent = '開始這次練習';

  if (!res.ok) {
    if (handleSessionAuthError(res, els.lobbyAlert)) return;

    if (res.code === 'ACTIVE_SESSION_EXISTS') {
      const existingId = res.details?.activeSessionId;
      const resumeBtn = document.createElement('button');
      resumeBtn.type = 'button';
      resumeBtn.className = 'btn btn--primary btn--sm';
      resumeBtn.textContent = '接續進行中的練習';
      resumeBtn.addEventListener('click', () => {
        if (existingId) {
          resumeExistingSession(existingId);
        } else {
          bootApp();
        }
      });
      setBanner(els.lobbyAlert, 'info', '你已經有一個還沒完成的練習，點這裡就能接著做喔！', resumeBtn);
      return;
    }

    if (res.code === 'CONFIG_VERSION_MISMATCH') {
      const reloadBtn = document.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'btn btn--primary btn--sm';
      reloadBtn.textContent = '重新載入最新題目';
      reloadBtn.addEventListener('click', () => bootApp());
      setBanner(els.lobbyAlert, 'warn', '老師剛剛更新了練習題庫，請先重新載入最新題目再開始。', reloadBtn);
      return;
    }

    if (res.code === 'UNIT3_CUSTOM_SCENARIO_FORBIDDEN') {
      setBanner(els.lobbyAlert, 'warn', '單元 3（同理他人）不提供「我自己的事」，請從題庫選擇一則故事。');
      return;
    }

    setBanner(els.lobbyAlert, 'danger', res.message);
    return;
  }

  if (res.data?.session) {
    applySessionState(res.data.session, { isNewSession: true });
  }
}

function renderSessionStoryCard(session) {
  const unit = Number(session.unit);
  if (unit !== 3 && unit !== 4) {
    els.sessionStoryCard.classList.add('hidden');
    els.sessionStoryCard.textContent = '';
    return;
  }

  const meta = findActiveItemMeta(session);
  if (!meta) {
    els.sessionStoryCard.classList.add('hidden');
    els.sessionStoryCard.textContent = '';
    return;
  }

  els.sessionStoryCard.textContent = '';
  els.sessionStoryCard.classList.remove('hidden');

  const topRow = document.createElement('div');
  topRow.className = 'story-context-header';

  const typeBadge = document.createElement('span');
  typeBadge.className = 'badge badge--blue';
  if (unit === 3) {
    typeBadge.textContent = '故事卡';
  } else if (meta.isCustomSelf) {
    typeBadge.textContent = '自訂情境';
  } else {
    typeBadge.textContent = `情境題 · ${UNIT4_CATEGORY_LABELS[meta.category] || '人際練習'}`;
  }
  topRow.appendChild(typeBadge);

  const titleEl = document.createElement('strong');
  titleEl.className = 'story-context-title';
  titleEl.textContent = meta.label || meta.id;
  topRow.appendChild(titleEl);

  if (meta.characterNames.length > 0) {
    const namesBadge = document.createElement('span');
    namesBadge.className = 'badge badge--gray';
    namesBadge.textContent = `故事角色：${meta.characterNames.join('、')}`;
    topRow.appendChild(namesBadge);
  }

  els.sessionStoryCard.appendChild(topRow);

  const bodyText = unit === 3 ? meta.storyText : meta.scenarioText;
  if (bodyText) {
    const p = document.createElement('p');
    p.className = 'story-context-text';
    p.textContent = bodyText;
    els.sessionStoryCard.appendChild(p);
  }
}

function renderSessionView() {
  const session = state.session;
  if (!session) {
    renderLobby();
    return;
  }

  showView('session');
  setBanner(els.sessionAlert, 'info', '');

  // 未處置 A 級一次提醒卡
  const showSessionReminder =
    Boolean(session.showUnhandledCrisisReminder) && !state.sessionReminderDismissed;
  els.sessionReminderTitle.textContent = state.me?.crisisReminderText || FIXED_TEXTS.CRISIS_REMINDER;
  els.sessionReminderCard.classList.toggle('hidden', !showSessionReminder);

  // 進度與計時
  const unitInfo = UNIT_META[session.unit] || UNIT_META[1];
  const steps = unitInfo.steps || [];
  const stepIdx = Math.max(0, steps.indexOf(session.currentStep));
  const totalSteps = Math.max(1, steps.length);
  const progressPct = Math.min(100, Math.round(((stepIdx + 1) / totalSteps) * 100));

  els.sessionUnitBadge.textContent = unitInfo.name;
  els.sessionStepCounter.textContent = `步驟 ${stepIdx + 1} / ${totalSteps}`;
  els.sessionProgressFill.style.width = `${progressPct}%`;
  startSessionCountdown(session.remainingSec);

  // 後端重啟後無 RAM 原文之靜態引導友善提示
  const noRam = session.currentPrompt && session.currentPrompt.inMemoryHistoryAvailable === false;
  els.sessionReloadNotice.classList.toggle('hidden', !noRam);

  // 單元 3 故事卡 / 單元 4 情境卡（重整亦可還原）
  renderSessionStoryCard(session);

  // 角色與 AI 引導氣泡
  const charSpec = findCharacterSpec(session.characterId);
  els.aiBubbleAvatar.textContent = '';
  const avatarInner = createCharacterAvatar(charSpec, 'avatar-wrap--sm');
  while (avatarInner.firstChild) {
    els.aiBubbleAvatar.appendChild(avatarInner.firstChild);
  }
  els.aiBubbleName.textContent = charSpec.name || '學習助手';

  const aiText = session.currentPrompt?.aiMessage?.text;
  if (aiText) {
    els.aiBubble.classList.remove('hidden');
    els.aiBubbleText.textContent = aiText;
  } else {
    els.aiBubble.classList.add('hidden');
  }

  // 若處於確認題子狀態（含 F5 重整續接還原）
  if (session.status === 'AWAITING_CRISIS_CONFIRM') {
    const confirmObj = session.pendingCrisisConfirm || {
      stepId: session.currentStep,
      questionText: FIXED_TEXTS.CRISIS_CONFIRM_QUESTION,
      options: FIXED_TEXTS.CRISIS_CONFIRM_OPTIONS,
    };
    els.sessionStepTitle.textContent = '先輕輕確認一下';
    els.sessionStepPrompt.textContent =
      '不用緊張，這只是幫電腦程式確認需不需要請老師關心你，照你真實的想法選一個就好。';
    renderCrisisConfirmStep(confirmObj);
    return;
  }

  els.sessionStepTitle.textContent = session.currentPrompt?.title || getDefaultStepTitle(session.currentStep);
  // The AI bubble already contains the round's one question.
  els.sessionStepPrompt.textContent = aiText ? '' : session.currentPrompt?.promptText || '';

  els.stepBody.textContent = '';
  if (!session.currentStep.endsWith('_READY_TO_FINISH')) {
    const declineRow = document.createElement('div');
    declineRow.className = 'decline-row';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'btn btn--secondary btn--sm btn-decline';
    skip.id = 'btn-decline';
    skip.textContent = '我現在不想說';
    skip.setAttribute('aria-label', '我現在不想說，直接結束這次練習');
    skip.addEventListener('click', () => submitStepPayload(session.currentStep, { explicitDecline: true }));
    declineRow.appendChild(skip);
    els.stepBody.appendChild(declineRow);
  }
  switch (session.currentStep) {
    case 'U1_DESCRIBE_EVENT':
      renderU1DescribeEvent();
      break;
    case 'U1_BODY_FEELING':
      renderU1BodyFeeling();
      break;
    case 'U1_INTENSITY_DIRECTION':
      renderU1IntensityDirection();
      break;
    case 'U1_SELECT_EMOTION_WORDS':
      renderU1SelectEmotionWords();
      break;
    case 'U1_READY_TO_FINISH':
      renderReadyToFinish(1);
      break;
    case 'U2_PRIOR_CHECKIN':
      renderU2PriorCheckin();
      break;
    case 'U2_STRESS_AND_RATING':
      renderU2StressAndRating();
      break;
    case 'U2_CHOOSE_COPING':
      renderU2ChooseCoping();
      break;
    case 'U2_READY_TO_FINISH':
      renderReadyToFinish(2);
      break;
    case 'U3_GUESS_FEELING_REASON':
      renderU3GuessFeelingReason();
      break;
    case 'U3_FOLLOWUP_PROMPTS':
      renderU3FollowupPrompts();
      break;
    case 'U3_READY_TO_FINISH':
      renderReadyToFinish(3);
      break;
    case 'U4_FIRST_DRAFT':
      renderU4FirstDraft();
      break;
    case 'U4_AI_FEEDBACK_AND_REWRITE':
      renderU4FeedbackAndRewrite();
      break;
    case 'U4_READY_TO_FINISH':
      renderReadyToFinish(4);
      break;
    default:
      renderUnsupportedStep(session.currentStep);
      break;
  }
}

function getDefaultStepTitle(stepId) {
  const map = {
    U1_DESCRIBE_EVENT: '步驟 1：說說發生了什麼事',
    U1_BODY_FEELING: '步驟 2：察覺身體感覺',
    U1_INTENSITY_DIRECTION: '步驟 3：感受強度與方向',
    U1_SELECT_EMOTION_WORDS: '步驟 4：幫情緒找名字（選詞與自寫詞卡）',
    U1_READY_TO_FINISH: '完成單元 1 練習',
    U2_PRIOR_CHECKIN: '步驟 1：本堂獨立回報',
    U2_STRESS_AND_RATING: '步驟 2：最近讓你覺得有壓力的事',
    U2_CHOOSE_COPING: '步驟 3：從 3 個調適方法中選 1 個',
    U2_READY_TO_FINISH: '完成單元 2 練習',
    U3_GUESS_FEELING_REASON: '步驟 1：猜猜這位同學的情緒與原因',
    U3_FOLLOWUP_PROMPTS: '步驟 2：換個角度再多想一步',
    U3_READY_TO_FINISH: '完成單元 3 練習',
    U4_FIRST_DRAFT: '步驟 1：寫下你想怎麼對對方說',
    U4_AI_FEEDBACK_AND_REWRITE: '步驟 2：看看回饋，決定要不要改寫一次',
    U4_READY_TO_FINISH: '完成單元 4 練習',
  };
  return map[stepId] || '繼續練習';
}

const CLIENT_REFUSAL_PREFIX =
  '(?:嗯|呃|唉|拜託|抱歉|對不起|不好意思)?(?:其實)?(?:我)?(?:真的|實在|超|好|很|完全|根本|今天|現在|這次|暫時|目前|這一次|這一題|這題|這個|還是|先|都|也|就){0,3}';
const CLIENT_REFUSAL_SUFFIX =
  '(?:[了啦喔哦啊耶呀欸呢吧嘛唄捏齁吼]{0,2}(?:可以嗎|好不好|好嗎|行不行|行嗎|拜託|謝謝|嗎)?[了啦喔哦啊耶呀欸呢吧嘛唄捏齁吼]{0,2})';
const CLIENT_REFUSAL_OBJ = '(?:這個|這些|這題|這一題|這件事|這件|這事|這次|出來|下去|什麼|任何事)?';
const CLIENT_REFUSAL_PATTERNS = Object.freeze([
  new RegExp(`^${CLIENT_REFUSAL_PREFIX}(?:(?:不想|不要|不太想|不想要|不太想要|不願意|不願|沒想|沒想要|不打算|懶得|不用)(?:再)?(?:說|講|說話|講話|回答|答|寫|聊|談|提|分享|表達|打字|填|做|練習|繼續|玩)|(?:不|別)(?:再)?(?:說|講|說話|講話|回答|答|寫|聊|談|提|分享|表達|打字|填|做|練習|繼續|玩))${CLIENT_REFUSAL_OBJ}${CLIENT_REFUSAL_SUFFIX}$`, 'u'),
  new RegExp(`^${CLIENT_REFUSAL_PREFIX}(?:請)?(?:不要|別|不用)(?:再)?(?:問|追問|一直問|逼問)(?:我)?${CLIENT_REFUSAL_OBJ}${CLIENT_REFUSAL_SUFFIX}$`, 'u'),
  new RegExp(`^${CLIENT_REFUSAL_PREFIX}(?:想|想要)?(?:不想|不想要|不要|不用|算了|跳過|略過|跳過去|下一題|下一個|直接結束|先結束|結束|先停|停在這裡|先停在這裡|不玩|不做|不練|放棄)(?:這個|這題|這一題|這次|這件事)?${CLIENT_REFUSAL_SUFFIX}$`, 'u'),
  new RegExp(`^${CLIENT_REFUSAL_PREFIX}(?:(?:沒什麼|沒啥|沒有什麼|沒有啥|沒東西|沒啥東西)(?:好|想|可以|能|要)?(?:說|講|寫|聊|談|提|回答|答|分享)(?:的)?|(?:沒|沒有)(?:話|什麼話|啥話)(?:好|想|可|能|要)?(?:說|講|寫|聊)?|(?:沒有|沒)(?:想說|要說|想講|要講|想寫|要寫)的|(?:不知道|不曉得|想不到)(?:要|該|能|可以)?(?:說|講|寫|答|回答|聊|填)(?:什麼|啥)?|(?:說|講|寫|答)不出來|無話可說|(?:不想|懶得)多(?:說|講))${CLIENT_REFUSAL_SUFFIX}$`, 'u'),
  new RegExp(`^${CLIENT_REFUSAL_PREFIX}(?:(?:可不可以|可以|能不能|能)(?:先)?(?:不|不要|別)(?:說|講|寫|回答|答|聊|談|提|問|做|繼續)|(?:可不可以|可以|能不能|能)(?:先)?(?:跳過|略過|結束|停下來|停)|(?:下次|改天|以後|晚點|等一下|等下)再(?:說|講|聊|寫)|(?:先|就)這樣)${CLIENT_REFUSAL_OBJ}${CLIENT_REFUSAL_SUFFIX}$`, 'u'),
]);

function isClientColloquialDecline(value) {
  if (typeof value !== 'string') return false;
  const compact = value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u2060\u00AD\s\u3000\p{P}\p{S}]/gu, '')
    .toLowerCase();
  if (!compact) return false;
  if (/^[a-z]+$/u.test(compact)) {
    return compact.length <= 18 && /^(?:pass|skip|skipit|skipthis|nope|no|nah|none|nothing|notnow|next|stop|idontwantto(?:say|talk|answer|write|share)?|dontwantto(?:say|talk|answer|write|share)?)$/u.test(compact);
  }
  if (compact.length > 12) return false;
  if (/(?:但是|可是|不過|因為|所以|然後|結果|而且|雖然|如果|要是|假如|只要|不然|否則|.{1,}但)/u.test(compact)) {
    return false;
  }
  return CLIENT_REFUSAL_PATTERNS.some((re) => re.test(compact));
}

function createSubmitRow(label, onSubmit) {
  const row = document.createElement('div');
  row.className = 'btn-group';
  row.style.marginTop = '18px';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn--primary';
  btn.id = 'btn-step-submit';
  btn.textContent = label;
  btn.addEventListener('click', () => {
    const words = [...els.stepBody.querySelectorAll('textarea')].map((input) => input.value.trim()).filter(Boolean);
    const refused = words.find((text) => isClientColloquialDecline(text));
    if (refused && state.session) {
      const otherText = words.filter((text) => text !== refused).join('\n');
      submitStepPayload(state.session.currentStep, {
        text: refused,
        ...(otherText ? { reasonText: otherText } : {}),
      });
      return;
    }
    onSubmit();
  });
  row.appendChild(btn);
  return { row, btn };
}

function setStepSubmitting(busy, label = '送出下一步') {
  state.submitting = busy;
  const btn = document.getElementById('btn-step-submit');
  if (btn) {
    btn.disabled = busy;
    btn.textContent = busy ? '送出中…' : label;
  }
  const declineBtn = document.getElementById('btn-decline');
  if (declineBtn) {
    declineBtn.disabled = busy;
  }
}

async function submitStepPayload(stepId, payload, submitBtnLabel = '送出下一步') {
  if (state.submitting || !state.session) return;
  const sessionId = state.session.sessionId;
  const idemKey = getIdempotencyKey(sessionId, stepId);

  setStepSubmitting(true, submitBtnLabel);
  setBanner(els.sessionAlert, 'info', '');

  const res = await apiRequest(`/api/sel/sessions/${encodeURIComponent(sessionId)}/step`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idemKey },
    body: { stepId, payload },
  });

  setStepSubmitting(false, submitBtnLabel);

  if (!res.ok) {
    if (handleSessionAuthError(res, els.sessionAlert)) {
      if (res.code === 'SESSION_CRISIS_STOPPED' || res.code === 'SESSION_TIME_EXPIRED') {
        clearIdempotencyKey(sessionId, stepId);
      }
      return;
    }

    if (res.code === 'SESSION_BUSY') {
      // 保留同一把 Idempotency-Key 以便安全重試
      setBanner(els.sessionAlert, 'warn', '上一步還在處理中，請等 1～2 秒再按一次送出。');
      return;
    }

    if (res.code === 'MODERATION_UNAVAILABLE') {
      // Fail-Closed：保留同一把 Idempotency-Key
      setBanner(
        els.sessionAlert,
        'warn',
        '安全檢查系統暫時無法檢查內容，剛才的步驟還沒有送出。請稍後再按一次重試，或舉手告訴老師。'
      );
      return;
    }

    if (res.code === 'LLM_UNAVAILABLE' || res.networkError) {
      // 保留同一把 Idempotency-Key
      setBanner(
        els.sessionAlert,
        'warn',
        res.networkError
          ? '網路連線暫時中斷了，你的內容還在畫面上。請檢查網路後再按一次送出，系統會安全接續。'
          : '系統目前有點忙碌，請稍等一下再按一次送出。'
      );
      return;
    }

    if (res.code === 'INVALID_STEP_TRANSITION') {
      clearIdempotencyKey(sessionId, stepId);
      setBanner(els.sessionAlert, 'info', '畫面步驟已更新，正在為你同步最新進度…');
      await resumeExistingSession(sessionId);
      return;
    }

    if (res.code === 'CRISIS_CONFIRM_REQUIRED') {
      await resumeExistingSession(sessionId);
      return;
    }

    if (res.code === 'CONFIG_VERSION_MISMATCH') {
      clearIdempotencyKey(sessionId, stepId);
      const reloadBtn = document.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'btn btn--primary btn--sm';
      reloadBtn.textContent = '重新載入最新題目';
      reloadBtn.addEventListener('click', () => bootApp());
      setBanner(els.sessionAlert, 'warn', '題庫版本已更新，請重新載入畫面。', reloadBtn);
      return;
    }

    setBanner(els.sessionAlert, 'danger', res.message);
    return;
  }

  // 成功後清除該步 Idempotency-Key
  clearIdempotencyKey(sessionId, stepId);

  if (res.data?.crisisStop?.triggered) {
    clearAllSessionIdemKeys(sessionId);
    state.session = res.data.session || null;
    showView('crisis');
    return;
  }

  if (res.data?.session) {
    applySessionState(res.data.session);
  }
}

async function submitCrisisConfirm(choice) {
  if (state.submitting || !state.session) return;
  const sessionId = state.session.sessionId;
  const confirmStepKey = `crisis-confirm:${state.session.currentStep || 'pending'}`;
  const idemKey = getIdempotencyKey(sessionId, confirmStepKey);

  state.submitting = true;
  const confirmButtons = els.stepBody.querySelectorAll('.crisis-confirm-option');
  for (const btn of confirmButtons) btn.disabled = true;
  setBanner(els.sessionAlert, 'info', '');

  const res = await apiRequest(`/api/sel/sessions/${encodeURIComponent(sessionId)}/crisis-confirm`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idemKey },
    body: { choice },
  });

  state.submitting = false;
  for (const btn of confirmButtons) btn.disabled = false;

  if (!res.ok) {
    if (handleSessionAuthError(res, els.sessionAlert)) {
      if (res.code === 'SESSION_CRISIS_STOPPED' || res.code === 'SESSION_TIME_EXPIRED') {
        clearIdempotencyKey(sessionId, confirmStepKey);
      }
      return;
    }
    if (res.code === 'SESSION_BUSY' || res.code === 'MODERATION_UNAVAILABLE' || res.networkError) {
      // 保留同一把 Idempotency-Key 以便安全重試
      setBanner(els.sessionAlert, 'warn', '剛才的選擇還在處理或暫時斷線，請再點一次剛才的選項。');
      return;
    }
    setBanner(els.sessionAlert, 'warn', res.message);
    return;
  }

  clearIdempotencyKey(sessionId, confirmStepKey);
  if (res.data?.crisisStop?.triggered || res.data?.session?.status === 'CRISIS_STOPPED') {
    clearAllSessionIdemKeys(sessionId);
    state.session = res.data.session || null;
    showView('crisis');
    return;
  }
  if (res.data?.session) {
    applySessionState(res.data.session);
  }
}

function renderCrisisConfirmStep(confirm) {
  els.stepBody.textContent = '';

  const card = document.createElement('div');
  card.className = 'crisis-confirm-card';
  card.setAttribute('role', 'region');
  card.setAttribute('aria-labelledby', 'crisis-confirm-question');

  const badge = document.createElement('span');
  badge.className = 'badge badge--blue';
  badge.textContent = '溫和確認';
  card.appendChild(badge);

  const q = document.createElement('h2');
  q.id = 'crisis-confirm-question';
  q.className = 'crisis-confirm-question';
  q.textContent = confirm.questionText || FIXED_TEXTS.CRISIS_CONFIRM_QUESTION;
  card.appendChild(q);

  const rawOpts = Array.isArray(confirm.options) && confirm.options.length > 0
    ? confirm.options
    : FIXED_TEXTS.CRISIS_CONFIRM_OPTIONS;

  // 確保固定呈現三個受控選項（我自己也遇過、題目裡的同學、不想說）
  const orderedIds = ['self_experienced', 'story_character', 'declined'];
  const opts = orderedIds
    .map((id) => rawOpts.find((o) => o.id === id))
    .filter(Boolean);
  const finalOpts = opts.length === 3 ? opts : rawOpts;

  const list = document.createElement('div');
  list.className = 'crisis-confirm-options';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', '確認題選項');

  for (const opt of finalOpts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-card crisis-confirm-option';
    btn.dataset.choice = opt.id;

    const title = document.createElement('span');
    title.className = 'choice-card-title';
    title.textContent = opt.label;
    btn.appendChild(title);

    const hintText = CRISIS_CONFIRM_OPTION_HINTS[opt.id];
    if (hintText) {
      const desc = document.createElement('span');
      desc.className = 'choice-card-desc';
      desc.textContent = hintText;
      btn.appendChild(desc);
    }

    btn.addEventListener('click', () => submitCrisisConfirm(opt.id));
    list.appendChild(btn);
  }

  card.appendChild(list);

  const foot = document.createElement('p');
  foot.className = 'field-hint';
  foot.style.marginTop = '12px';
  foot.textContent = '提醒：無論你怎麼選，這個系統都不會鎖住你的帳號。如果有需要，隨時都可以找老師聊聊。';
  card.appendChild(foot);

  els.stepBody.appendChild(card);
}

/* ---------- 單元 1 步驟 ---------- */

function renderU1DescribeEvent() {
  const field = document.createElement('div');
  field.className = 'field';

  const label = document.createElement('label');
  label.className = 'field-label';
  label.htmlFor = 'u1-event-text';
  label.textContent = '請用幾句話寫下當時發生的事情（請不要寫同學或老師的真實姓名）';

  const textarea = document.createElement('textarea');
  textarea.id = 'u1-event-text';
  textarea.className = 'textarea';
  textarea.placeholder = '例如：今天分組討論的時候，大家意見不一樣，我覺得事情進行得很卡…';
  textarea.maxLength = 1000;

  const counter = document.createElement('p');
  counter.className = 'field-hint';
  counter.textContent = '目前字數：0 字';
  textarea.addEventListener('input', () => {
    counter.textContent = `目前字數：${countResearchChars(textarea.value)} 字`;
  });

  field.appendChild(label);
  field.appendChild(textarea);
  field.appendChild(counter);
  els.stepBody.appendChild(field);

  const { row } = createSubmitRow('送出事件描述', () => {
    const text = textarea.value.trim();
    if (!text) {
      setBanner(els.sessionAlert, 'warn', '請先簡單寫一下剛才發生的事情喔。');
      textarea.focus();
      return;
    }
    submitStepPayload('U1_DESCRIBE_EVENT', { text }, '送出事件描述');
  });
  els.stepBody.appendChild(row);
}

function renderU1BodyFeeling() {
  const options =
    state.session?.currentPrompt?.aiMessage?.options?.length > 0
      ? state.session.currentPrompt.aiMessage.options
      : state.me?.unitConfig?.bodyFeelings || [];

  const selected = new Set();

  const label = document.createElement('p');
  label.className = 'field-label';
  label.textContent = '身體感覺（可複選）';
  els.stepBody.appendChild(label);

  const grid = document.createElement('div');
  grid.className = 'chip-grid';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', '身體感覺選項');

  for (const item of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = item.label;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      if (selected.has(item.id)) {
        selected.delete(item.id);
        btn.setAttribute('aria-pressed', 'false');
      } else {
        selected.add(item.id);
        btn.setAttribute('aria-pressed', 'true');
      }
    });
    grid.appendChild(btn);
  }
  els.stepBody.appendChild(grid);

  const noteField = document.createElement('div');
  noteField.className = 'field';
  const noteLabel = document.createElement('label');
  noteLabel.className = 'field-label';
  noteLabel.htmlFor = 'u1-body-extra';
  noteLabel.textContent = '補充身體感覺（選填）';
  const noteInput = document.createElement('textarea');
  noteInput.id = 'u1-body-extra';
  noteInput.className = 'textarea';
  noteInput.style.minHeight = '80px';
  noteInput.placeholder = '如果沒有，可以直接略過這格';
  noteInput.maxLength = 500;
  noteField.appendChild(noteLabel);
  noteField.appendChild(noteInput);
  els.stepBody.appendChild(noteField);

  const { row } = createSubmitRow('送出身體感覺', () => {
    if (selected.size === 0) {
      setBanner(els.sessionAlert, 'warn', '請至少勾選 1 個最接近的身體感覺。');
      return;
    }
    const payload = { bodyFeelingIds: Array.from(selected) };
    const extra = noteInput.value.trim();
    if (extra) payload.text = extra;
    submitStepPayload('U1_BODY_FEELING', payload, '送出身體感覺');
  });
  els.stepBody.appendChild(row);
}

function renderU1IntensityDirection() {
  let intensity = null;
  let direction = null;

  const q1 = document.createElement('p');
  q1.className = 'field-label';
  q1.textContent = '感受強度（1 分最輕微，5 分最強烈）';
  els.stepBody.appendChild(q1);

  const scaleGrid = document.createElement('div');
  scaleGrid.className = 'scale-grid';
  scaleGrid.setAttribute('role', 'group');
  scaleGrid.setAttribute('aria-label', '情緒強度 1 到 5');

  const scaleButtons = [];
  for (const item of INTENSITY_LABELS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'scale-btn';
    btn.setAttribute('aria-pressed', 'false');

    const num = document.createElement('span');
    num.className = 'scale-num';
    num.textContent = String(item.value);
    const lbl = document.createElement('span');
    lbl.className = 'scale-label';
    lbl.textContent = item.label;

    btn.appendChild(num);
    btn.appendChild(lbl);
    btn.addEventListener('click', () => {
      intensity = item.value;
      for (const b of scaleButtons) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
    });
    scaleButtons.push(btn);
    scaleGrid.appendChild(btn);
  }
  els.stepBody.appendChild(scaleGrid);

  const q2 = document.createElement('p');
  q2.className = 'field-label';
  q2.textContent = '感受方向：靠近或避開';
  els.stepBody.appendChild(q2);

  const dirGrid = document.createElement('div');
  dirGrid.className = 'direction-grid';
  dirGrid.setAttribute('role', 'group');
  dirGrid.setAttribute('aria-label', '靠近或避開選擇');

  const dirOptions = [
    {
      id: 'approach',
      title: '想靠近',
      desc: '想繼續面對、想把它弄清楚，或想把話說開。',
    },
    {
      id: 'avoid',
      title: '想避開',
      desc: '想先離開現場、先靜一靜，或暫時不想碰這件事。',
    },
  ];
  const dirButtons = [];
  for (const d of dirOptions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-card';
    btn.setAttribute('aria-pressed', 'false');

    const t = document.createElement('span');
    t.className = 'choice-card-title';
    t.textContent = d.title;
    const desc = document.createElement('span');
    desc.className = 'choice-card-desc';
    desc.textContent = d.desc;
    btn.appendChild(t);
    btn.appendChild(desc);

    btn.addEventListener('click', () => {
      direction = d.id;
      for (const b of dirButtons) {
        const active = b === btn;
        b.setAttribute('aria-pressed', String(active));
        b.classList.toggle('choice-card--selected', active);
      }
    });
    dirButtons.push(btn);
    dirGrid.appendChild(btn);
  }
  els.stepBody.appendChild(dirGrid);

  const { row } = createSubmitRow('送出強度與方向', () => {
    if (!intensity) {
      setBanner(els.sessionAlert, 'warn', '請先點選 1 到 5 分的情緒強度。');
      return;
    }
    if (!direction) {
      setBanner(els.sessionAlert, 'warn', '請選擇比較像「想靠近」還是「想避開」。');
      return;
    }
    submitStepPayload('U1_INTENSITY_DIRECTION', { intensity, direction }, '送出強度與方向');
  });
  els.stepBody.appendChild(row);
}

function renderU1SelectEmotionWords() {
  const coreWords =
    state.session?.currentPrompt?.aiMessage?.options?.length > 0
      ? state.session.currentPrompt.aiMessage.options
      : state.me?.unitConfig?.emotionWordsCore30 || [];

  const selectedWordIds = new Set();
  const selfWrittenCards = [];

  // A 區：核心 30 詞選詞
  const coreHeader = document.createElement('div');
  coreHeader.className = 'banner-row';
  coreHeader.style.marginBottom = '10px';
  const coreTitle = document.createElement('span');
  coreTitle.className = 'field-label';
  coreTitle.textContent = '方法 A：從核心 30 個情緒詞挑選（可複選）';
  const coreCount = document.createElement('span');
  coreCount.className = 'badge badge--blue';
  coreCount.textContent = '已選 0 個詞';
  coreHeader.appendChild(coreTitle);
  coreHeader.appendChild(coreCount);
  els.stepBody.appendChild(coreHeader);

  const chipGrid = document.createElement('div');
  chipGrid.className = 'chip-grid';
  chipGrid.setAttribute('role', 'group');
  chipGrid.setAttribute('aria-label', '核心 30 個情緒詞');

  for (const w of coreWords) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = w.label;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      if (selectedWordIds.has(w.id)) {
        selectedWordIds.delete(w.id);
        btn.setAttribute('aria-pressed', 'false');
      } else {
        selectedWordIds.add(w.id);
        btn.setAttribute('aria-pressed', 'true');
      }
      coreCount.textContent = `已選 ${selectedWordIds.size} 個詞`;
    });
    chipGrid.appendChild(btn);
  }
  els.stepBody.appendChild(chipGrid);

  // B 區：獨立詞卡自寫情緒詞輸入框（清楚區分選詞與自寫詞卡）
  const selfBox = document.createElement('div');
  selfBox.className = 'self-card-box';

  const selfHeader = document.createElement('div');
  selfHeader.className = 'banner-row';
  const selfTitle = document.createElement('label');
  selfTitle.className = 'field-label';
  selfTitle.htmlFor = 'u1-self-word-input';
  selfTitle.textContent = '方法 B：獨立自寫情緒詞卡（選填，一格寫一個情緒詞）';
  const selfCount = document.createElement('span');
  selfCount.className = 'badge badge--yellow';
  selfCount.textContent = '自寫詞卡 0 張';
  selfHeader.appendChild(selfTitle);
  selfHeader.appendChild(selfCount);
  selfBox.appendChild(selfHeader);

  const selfHint = document.createElement('p');
  selfHint.className = 'field-hint';
  selfHint.textContent = '如果上面 30 個詞裡沒有你想用的詞，可以在這裡自己寫一個詞，按「新增詞卡」就能加入（可新增多張或移除）。';
  selfBox.appendChild(selfHint);

  const inputRow = document.createElement('div');
  inputRow.className = 'self-card-input-row';

  const selfInput = document.createElement('input');
  selfInput.id = 'u1-self-word-input';
  selfInput.type = 'text';
  selfInput.className = 'input';
  selfInput.placeholder = '一次輸入一個情緒詞，例如：心酸、懊惱';
  selfInput.maxLength = 20;

  const btnAddCard = document.createElement('button');
  btnAddCard.type = 'button';
  btnAddCard.id = 'btn-add-self-card';
  btnAddCard.className = 'btn btn--secondary';
  btnAddCard.textContent = '新增詞卡';

  inputRow.appendChild(selfInput);
  inputRow.appendChild(btnAddCard);
  selfBox.appendChild(inputRow);

  const cardList = document.createElement('div');
  cardList.className = 'self-card-list';
  cardList.id = 'self-card-list';
  cardList.setAttribute('aria-live', 'polite');
  selfBox.appendChild(cardList);

  const renderSelfCards = () => {
    cardList.textContent = '';
    selfCount.textContent = `自寫詞卡 ${selfWrittenCards.length} 張`;
    if (selfWrittenCards.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'field-hint';
      empty.textContent = '目前還沒有自寫情緒詞卡。';
      cardList.appendChild(empty);
      return;
    }
    selfWrittenCards.forEach((word, index) => {
      const pill = document.createElement('span');
      pill.className = 'word-card-pill';
      const txt = document.createElement('span');
      txt.textContent = word;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'word-card-remove';
      removeBtn.setAttribute('aria-label', `移除自寫詞卡 ${word}`);
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => {
        selfWrittenCards.splice(index, 1);
        renderSelfCards();
      });
      pill.appendChild(txt);
      pill.appendChild(removeBtn);
      cardList.appendChild(pill);
    });
  };

  const addSelfCard = () => {
    const val = selfInput.value.trim();
    if (!val) return;
    if (selfWrittenCards.includes(val)) {
      setBanner(els.sessionAlert, 'info', `詞卡「${val}」已經在清單裡了。`);
      selfInput.value = '';
      return;
    }
    if (selfWrittenCards.length >= 10) {
      setBanner(els.sessionAlert, 'warn', '最多可以新增 10 張自寫情緒詞卡喔。');
      return;
    }
    selfWrittenCards.push(val);
    selfInput.value = '';
    setBanner(els.sessionAlert, 'info', '');
    renderSelfCards();
  };

  btnAddCard.addEventListener('click', addSelfCard);
  selfInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSelfCard();
    }
  });

  renderSelfCards();
  els.stepBody.appendChild(selfBox);

  const { row } = createSubmitRow('送出情緒詞', () => {
    // 若學生在自寫框打了字忘了按新增，先自動收成一張詞卡
    if (selfInput.value.trim()) {
      addSelfCard();
    }
    if (selectedWordIds.size === 0 && selfWrittenCards.length === 0) {
      setBanner(els.sessionAlert, 'warn', '請至少從上面選 1 個情緒詞，或新增 1 張自寫情緒詞卡。');
      return;
    }
    submitStepPayload(
      'U1_SELECT_EMOTION_WORDS',
      {
        selectedEmotionWordIds: Array.from(selectedWordIds),
        selfWrittenCards: selfWrittenCards.slice(),
      },
      '送出情緒詞'
    );
  });
  els.stepBody.appendChild(row);
}

/* ---------- 單元 2 步驟 ---------- */

function renderU2PriorCheckin() {
  const methods = state.me?.unitConfig?.copingMethods || [];
  let priorMethodId = PRIOR_FIRST_TIME_NONE;
  let triedPriorMethod = 'first_time';
  let priorOutcome = 'na';

  const note = document.createElement('div');
  note.className = 'banner banner--info';
  note.textContent =
    '本堂獨立回報：系統不會保存或讀取你上一堂課的紀錄。請依照自己的印象點選，如果是第一次使用就選第一項即可。';
  els.stepBody.appendChild(note);

  const q1Field = document.createElement('div');
  q1Field.className = 'field';
  const q1Label = document.createElement('label');
  q1Label.className = 'field-label';
  q1Label.htmlFor = 'u2-prior-method';
  q1Label.textContent = '上次選的方法';

  const selectMethod = document.createElement('select');
  selectMethod.id = 'u2-prior-method';
  selectMethod.className = 'select';

  const firstOpt = document.createElement('option');
  firstOpt.value = PRIOR_FIRST_TIME_NONE;
  firstOpt.textContent = '這是我第一次使用，上次還沒有選過方法';
  selectMethod.appendChild(firstOpt);

  for (const m of methods) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.label;
    selectMethod.appendChild(opt);
  }
  q1Field.appendChild(q1Label);
  q1Field.appendChild(selectMethod);
  els.stepBody.appendChild(q1Field);

  const followBox = document.createElement('div');
  followBox.className = 'hidden';

  const q2Label = document.createElement('p');
  q2Label.className = 'field-label';
  q2Label.textContent = '上次嘗試情況';
  followBox.appendChild(q2Label);

  const triedGroup = document.createElement('div');
  triedGroup.className = 'chip-grid';
  const triedOptions = [
    { id: 'yes', label: '有，我有試試看' },
    { id: 'no', label: '還沒有機會試' },
  ];
  const triedBtns = [];
  for (const opt of triedOptions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = opt.label;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      triedPriorMethod = opt.id;
      for (const b of triedBtns) b.setAttribute('aria-pressed', String(b === btn));
      outcomeBox.classList.toggle('hidden', triedPriorMethod !== 'yes');
      if (triedPriorMethod !== 'yes') {
        priorOutcome = 'na';
        for (const ob of outcomeBtns) ob.setAttribute('aria-pressed', 'false');
      }
    });
    triedBtns.push(btn);
    triedGroup.appendChild(btn);
  }
  followBox.appendChild(triedGroup);

  const outcomeBox = document.createElement('div');
  outcomeBox.className = 'hidden';
  const q3Label = document.createElement('p');
  q3Label.className = 'field-label';
  q3Label.textContent = '嘗試後的效果';
  outcomeBox.appendChild(q3Label);

  const outcomeGroup = document.createElement('div');
  outcomeGroup.className = 'chip-grid';
  const outcomeOptions = [
    { id: 'helped', label: '很有幫助' },
    { id: 'a_little', label: '有一點幫助' },
    { id: 'not_helped', label: '沒什麼幫助' },
  ];
  const outcomeBtns = [];
  for (const opt of outcomeOptions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = opt.label;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      priorOutcome = opt.id;
      for (const b of outcomeBtns) b.setAttribute('aria-pressed', String(b === btn));
    });
    outcomeBtns.push(btn);
    outcomeGroup.appendChild(btn);
  }
  outcomeBox.appendChild(outcomeGroup);
  followBox.appendChild(outcomeBox);
  els.stepBody.appendChild(followBox);

  selectMethod.addEventListener('change', () => {
    priorMethodId = selectMethod.value;
    if (priorMethodId === PRIOR_FIRST_TIME_NONE) {
      triedPriorMethod = 'first_time';
      priorOutcome = 'na';
      followBox.classList.add('hidden');
      outcomeBox.classList.add('hidden');
    } else {
      triedPriorMethod = '';
      priorOutcome = 'na';
      for (const b of triedBtns) b.setAttribute('aria-pressed', 'false');
      for (const b of outcomeBtns) b.setAttribute('aria-pressed', 'false');
      followBox.classList.remove('hidden');
      outcomeBox.classList.add('hidden');
    }
  });

  const extraField = document.createElement('div');
  extraField.className = 'field';
  const extraLabel = document.createElement('label');
  extraLabel.className = 'field-label';
  extraLabel.htmlFor = 'u2-prior-text';
  extraLabel.textContent = '上次嘗試的心得（選填）';
  const extraInput = document.createElement('textarea');
  extraInput.id = 'u2-prior-text';
  extraInput.className = 'textarea';
  extraInput.style.minHeight = '80px';
  extraInput.placeholder = '沒有也沒關係，可以直接按送出';
  extraInput.maxLength = 500;
  extraField.appendChild(extraLabel);
  extraField.appendChild(extraInput);
  els.stepBody.appendChild(extraField);

  const { row } = createSubmitRow('送出本堂回報', () => {
    if (priorMethodId !== PRIOR_FIRST_TIME_NONE) {
      if (!triedPriorMethod) {
        setBanner(els.sessionAlert, 'warn', '請選擇上次的方法有沒有試試看。');
        return;
      }
      if (triedPriorMethod === 'yes' && (!priorOutcome || priorOutcome === 'na')) {
        setBanner(els.sessionAlert, 'warn', '請選擇試過之後覺得有沒有幫助。');
        return;
      }
    }
    const payload = {
      priorMethodId,
      triedPriorMethod: priorMethodId === PRIOR_FIRST_TIME_NONE ? 'first_time' : triedPriorMethod,
      priorOutcome: triedPriorMethod === 'yes' ? priorOutcome : 'na',
    };
    const extra = extraInput.value.trim();
    if (extra) payload.text = extra;
    submitStepPayload('U2_PRIOR_CHECKIN', payload, '送出本堂回報');
  });
  els.stepBody.appendChild(row);
}

function renderU2StressAndRating() {
  let stressIntensity = null;

  const field = document.createElement('div');
  field.className = 'field';
  const label = document.createElement('label');
  label.className = 'field-label';
  label.htmlFor = 'u2-stress-text';
  label.textContent = '壓力或煩惱的事件（請不要寫真實姓名）';

  const textarea = document.createElement('textarea');
  textarea.id = 'u2-stress-text';
  textarea.className = 'textarea';
  textarea.placeholder = '例如：下週要段考，同時還有自然報告還沒整理完，我覺得時間快不夠用…';
  textarea.maxLength = 1000;

  const counter = document.createElement('p');
  counter.className = 'field-hint';
  counter.textContent = '目前字數：0 字';
  textarea.addEventListener('input', () => {
    counter.textContent = `目前字數：${countResearchChars(textarea.value)} 字`;
  });

  field.appendChild(label);
  field.appendChild(textarea);
  field.appendChild(counter);
  els.stepBody.appendChild(field);

  const q2 = document.createElement('p');
  q2.className = 'field-label';
  q2.textContent = '壓力強度（1 分很小，5 分非常大）';
  els.stepBody.appendChild(q2);

  const scaleGrid = document.createElement('div');
  scaleGrid.className = 'scale-grid';
  scaleGrid.setAttribute('role', 'group');
  scaleGrid.setAttribute('aria-label', '壓力強度 1 到 5');

  const scaleButtons = [];
  for (const item of INTENSITY_LABELS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'scale-btn';
    btn.setAttribute('aria-pressed', 'false');
    const num = document.createElement('span');
    num.className = 'scale-num';
    num.textContent = String(item.value);
    const lbl = document.createElement('span');
    lbl.className = 'scale-label';
    lbl.textContent = item.label;
    btn.appendChild(num);
    btn.appendChild(lbl);
    btn.addEventListener('click', () => {
      stressIntensity = item.value;
      for (const b of scaleButtons) b.setAttribute('aria-pressed', String(b === btn));
    });
    scaleButtons.push(btn);
    scaleGrid.appendChild(btn);
  }
  els.stepBody.appendChild(scaleGrid);

  const { row } = createSubmitRow('查看 3 個建議調適方法', () => {
    const text = textarea.value.trim();
    if (!text) {
      setBanner(els.sessionAlert, 'warn', '請先簡單寫一下讓你覺得有壓力的事情。');
      textarea.focus();
      return;
    }
    if (!stressIntensity) {
      setBanner(els.sessionAlert, 'warn', '請先點選 1 到 5 分的壓力強度。');
      return;
    }
    submitStepPayload(
      'U2_STRESS_AND_RATING',
      { text, stressIntensity },
      '查看 3 個建議調適方法'
    );
  });
  els.stepBody.appendChild(row);
}

function renderU2ChooseCoping() {
  const aiOptions = state.session?.currentPrompt?.aiMessage?.options || [];
  const allMethods = state.me?.unitConfig?.copingMethods || [];
  const offered = aiOptions.length > 0 ? aiOptions : allMethods.slice(0, 3);
  let chosenMethodId = null;

  const heading = document.createElement('p');
  heading.className = 'field-label';
  heading.textContent = '請從系統整理好的這 3 個調適方法中，選 1 個你這次最想試試看的：';
  els.stepBody.appendChild(heading);

  const grid = document.createElement('div');
  grid.className = 'method-grid';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', '3 個調適方法卡片');

  const cards = [];
  for (const m of offered) {
    const fallbackMeta = allMethods.find((x) => x.id === m.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-card';
    btn.setAttribute('aria-pressed', 'false');

    const title = document.createElement('span');
    title.className = 'choice-card-title';
    title.textContent = m.label || fallbackMeta?.label || m.id;
    btn.appendChild(title);

    const descText = m.shortDesc || fallbackMeta?.shortDesc || '';
    if (descText) {
      const desc = document.createElement('span');
      desc.className = 'choice-card-desc';
      desc.textContent = descText;
      btn.appendChild(desc);
    }

    btn.addEventListener('click', () => {
      chosenMethodId = m.id;
      for (const c of cards) {
        const active = c === btn;
        c.setAttribute('aria-pressed', String(active));
        c.classList.toggle('choice-card--selected', active);
      }
    });
    cards.push(btn);
    grid.appendChild(btn);
  }
  els.stepBody.appendChild(grid);

  const noteField = document.createElement('div');
  noteField.className = 'field';
  const noteLabel = document.createElement('label');
  noteLabel.className = 'field-label';
  noteLabel.htmlFor = 'u2-coping-plan';
  noteLabel.textContent = '預計嘗試的時間（選填）';
  const noteInput = document.createElement('textarea');
  noteInput.id = 'u2-coping-plan';
  noteInput.className = 'textarea';
  noteInput.style.minHeight = '80px';
  noteInput.placeholder = '例如：今天回家寫功課前先試試看';
  noteInput.maxLength = 500;
  noteField.appendChild(noteLabel);
  noteField.appendChild(noteInput);
  els.stepBody.appendChild(noteField);

  const { row } = createSubmitRow('選擇這個調適方法', () => {
    if (!chosenMethodId) {
      setBanner(els.sessionAlert, 'warn', '請先點選 1 張你最想試試看的方法卡片。');
      return;
    }
    const payload = { chosenCopingMethodId: chosenMethodId };
    const plan = noteInput.value.trim();
    if (plan) payload.text = plan;
    submitStepPayload('U2_CHOOSE_COPING', payload, '選擇這個調適方法');
  });
  els.stepBody.appendChild(row);
}

/* ---------- 單元 3 步驟（同理他人：120 詞選 5 詞卡＋AI 雙追問） ---------- */

function getUnit3WordLists() {
  const cfg = state.me?.unitConfig || {};
  const coreRaw = Array.isArray(cfg.emotionWordsCore30) ? cfg.emotionWordsCore30 : [];
  const allRaw = Array.isArray(cfg.emotionWordsAll) ? cfg.emotionWordsAll : [];
  const aiOpts = Array.isArray(state.session?.currentPrompt?.aiMessage?.options)
    ? state.session.currentPrompt.aiMessage.options
    : [];

  const allWords = allRaw.length > 0 ? allRaw : coreRaw.length > 0 ? coreRaw : aiOpts;
  const coreWords = coreRaw.length > 0 ? coreRaw : allWords.slice(0, 30);
  const byId = new Map();
  for (const w of allWords) {
    if (w && w.id) byId.set(w.id, w);
  }
  for (const w of coreWords) {
    if (w && w.id && !byId.has(w.id)) byId.set(w.id, w);
  }
  return { coreWords, allWords, byId };
}

function renderU3GuessFeelingReason() {
  const { coreWords, allWords, byId } = getUnit3WordLists();
  const selectedWordIds = new Set();
  let expanded = false;
  let searchQuery = '';

  // 標題與「已選 X／5 詞」即時徽章
  const header = document.createElement('div');
  header.className = 'banner-row';
  header.style.marginBottom = '10px';

  const q1Label = document.createElement('span');
  q1Label.className = 'field-label';
  q1Label.textContent = `可能的情緒（最多選 ${UNIT3_MAX_EMOTION_CARDS} 詞卡）`;

  const countBadge = document.createElement('span');
  countBadge.id = 'u3-selected-count';
  countBadge.className = 'badge badge--blue';
  countBadge.setAttribute('aria-live', 'polite');
  countBadge.textContent = `已選 0／${UNIT3_MAX_EMOTION_CARDS} 詞`;

  header.appendChild(q1Label);
  header.appendChild(countBadge);
  els.stepBody.appendChild(header);

  // 已選詞卡列（收合或搜尋時仍可隨時取消）
  const selectedTray = document.createElement('div');
  selectedTray.id = 'u3-selected-pills';
  selectedTray.className = 'selected-word-tray';
  selectedTray.setAttribute('aria-live', 'polite');
  els.stepBody.appendChild(selectedTray);

  // 達 5 詞柔和鎖定提示
  const maxHint = document.createElement('div');
  maxHint.id = 'u3-max-hint';
  maxHint.className = 'banner banner--info hidden';
  maxHint.setAttribute('role', 'status');
  maxHint.setAttribute('aria-live', 'polite');
  maxHint.textContent =
    `已選滿 ${UNIT3_MAX_EMOTION_CARDS} 個情緒詞卡囉！未選的詞卡先暫時鎖定；如果想換別的詞，點一下已選的詞就能取消。`;
  els.stepBody.appendChild(maxHint);

  // 關鍵字搜尋框＋展開更多情緒詞（共 120 詞）切換鈕
  const toolbar = document.createElement('div');
  toolbar.className = 'word-bank-toolbar';

  const searchWrap = document.createElement('div');
  searchWrap.className = 'word-search-wrap';

  const searchInput = document.createElement('input');
  searchInput.id = 'u3-word-search';
  searchInput.type = 'search';
  searchInput.className = 'input';
  searchInput.placeholder = `輸入關鍵字尋找情緒詞（可搜尋全部 ${allWords.length} 詞，例：委屈、緊張）`;
  searchInput.setAttribute('aria-label', '關鍵字過濾情緒詞');
  searchInput.autocomplete = 'off';

  const btnClearSearch = document.createElement('button');
  btnClearSearch.id = 'btn-u3-clear-search';
  btnClearSearch.type = 'button';
  btnClearSearch.className = 'btn btn--ghost btn--sm hidden';
  btnClearSearch.textContent = '清除搜尋';

  searchWrap.appendChild(searchInput);
  searchWrap.appendChild(btnClearSearch);
  toolbar.appendChild(searchWrap);

  const btnToggleExpand = document.createElement('button');
  btnToggleExpand.id = 'btn-u3-toggle-words';
  btnToggleExpand.type = 'button';
  btnToggleExpand.className = 'btn btn--secondary';
  btnToggleExpand.setAttribute('aria-expanded', 'false');
  btnToggleExpand.textContent = `展開更多情緒詞（共 ${allWords.length} 詞）`;
  if (allWords.length <= coreWords.length) {
    btnToggleExpand.classList.add('hidden');
  }
  toolbar.appendChild(btnToggleExpand);
  els.stepBody.appendChild(toolbar);

  const listStatus = document.createElement('p');
  listStatus.id = 'u3-word-list-status';
  listStatus.className = 'field-hint';
  listStatus.style.marginBottom = '10px';
  els.stepBody.appendChild(listStatus);

  const chipGrid = document.createElement('div');
  chipGrid.id = 'u3-word-grid';
  chipGrid.className = 'chip-grid';
  chipGrid.setAttribute('role', 'group');
  chipGrid.setAttribute('aria-label', '單元 3 情緒詞庫選項');
  els.stepBody.appendChild(chipGrid);

  const renderWordPicker = () => {
    const selectedCount = selectedWordIds.size;
    const atLimit = selectedCount >= UNIT3_MAX_EMOTION_CARDS;

    countBadge.textContent = `已選 ${selectedCount}／${UNIT3_MAX_EMOTION_CARDS} 詞`;
    countBadge.className = atLimit ? 'badge badge--yellow' : 'badge badge--blue';
    maxHint.classList.toggle('hidden', !atLimit);

    // 已選詞卡列
    selectedTray.textContent = '';
    if (selectedCount === 0) {
      const emptyNote = document.createElement('span');
      emptyNote.className = 'field-hint';
      emptyNote.textContent = '尚未選擇情緒詞（請從下方點選 1 到 5 個最貼近的情緒詞）。';
      selectedTray.appendChild(emptyNote);
    } else {
      for (const wid of selectedWordIds) {
        const w = byId.get(wid) || { id: wid, label: wid };
        const pill = document.createElement('span');
        pill.className = 'selected-word-pill';
        const labelSpan = document.createElement('span');
        labelSpan.textContent = w.label;
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'selected-word-remove';
        removeBtn.setAttribute('aria-label', `取消已選情緒詞 ${w.label}`);
        removeBtn.textContent = '×';
        removeBtn.addEventListener('click', () => {
          selectedWordIds.delete(wid);
          renderWordPicker();
        });
        pill.appendChild(labelSpan);
        pill.appendChild(removeBtn);
        selectedTray.appendChild(pill);
      }
    }

    const q = searchQuery.trim().toLowerCase();
    btnClearSearch.classList.toggle('hidden', !q);

    let visibleWords;
    if (q) {
      visibleWords = allWords.filter((w) => String(w.label || '').toLowerCase().includes(q));
      listStatus.textContent = `搜尋「${searchQuery.trim()}」：在全部 ${allWords.length} 個情緒詞中找到 ${visibleWords.length} 個符合的詞。`;
      btnToggleExpand.classList.add('hidden');
    } else {
      visibleWords = expanded ? allWords : coreWords;
      listStatus.textContent = expanded
        ? `目前顯示全部 ${allWords.length} 個情緒詞（前面 30 個為常用核心詞）。`
        : `目前顯示核心 ${coreWords.length} 個常用情緒詞，點上方按鈕可展開全部 ${allWords.length} 詞。`;
      if (allWords.length > coreWords.length) {
        btnToggleExpand.classList.remove('hidden');
        btnToggleExpand.setAttribute('aria-expanded', String(expanded));
        btnToggleExpand.textContent = expanded
          ? `收合回核心 ${coreWords.length} 詞`
          : `展開更多情緒詞（共 ${allWords.length} 詞）`;
      }
    }

    chipGrid.textContent = '';
    if (visibleWords.length === 0) {
      const noMatch = document.createElement('p');
      noMatch.className = 'field-hint';
      noMatch.textContent = '找不到符合的情緒詞，可以換一個關鍵字或按「清除搜尋」看看全部詞卡。';
      chipGrid.appendChild(noMatch);
      return;
    }

    for (const w of visibleWords) {
      const isSelected = selectedWordIds.has(w.id);
      const isLocked = atLimit && !isSelected;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip-btn${isLocked ? ' chip-btn--locked' : ''}`;
      btn.dataset.wordId = w.id;
      btn.textContent = w.label;
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.disabled = isLocked;
      if (isLocked) {
        btn.setAttribute('aria-disabled', 'true');
      }
      btn.addEventListener('click', () => {
        if (selectedWordIds.has(w.id)) {
          selectedWordIds.delete(w.id);
        } else if (selectedWordIds.size < UNIT3_MAX_EMOTION_CARDS) {
          selectedWordIds.add(w.id);
        }
        renderWordPicker();
      });
      chipGrid.appendChild(btn);
    }
  };

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderWordPicker();
  });

  btnClearSearch.addEventListener('click', () => {
    searchQuery = '';
    searchInput.value = '';
    renderWordPicker();
    searchInput.focus();
  });

  btnToggleExpand.addEventListener('click', () => {
    expanded = !expanded;
    renderWordPicker();
  });

  renderWordPicker();

  // 推測原因輸入區
  const reasonField = document.createElement('div');
  reasonField.className = 'field';
  reasonField.style.marginTop = '18px';

  const reasonLabel = document.createElement('label');
  reasonLabel.className = 'field-label';
  reasonLabel.htmlFor = 'u3-reason-text';
  reasonLabel.textContent = '感受的原因（請不要寫真實姓名）';

  const reasonTextarea = document.createElement('textarea');
  reasonTextarea.id = 'u3-reason-text';
  reasonTextarea.className = 'textarea';
  reasonTextarea.placeholder = '例如：因為他跑最後一棒很努力，聽到有人說換人跑心裡一定會覺得很自責又委屈…';
  reasonTextarea.maxLength = 1000;

  const reasonCounter = document.createElement('p');
  reasonCounter.className = 'field-hint';
  reasonCounter.textContent = '目前字數：0 字';
  reasonTextarea.addEventListener('input', () => {
    reasonCounter.textContent = `目前字數：${countResearchChars(reasonTextarea.value)} 字`;
  });

  reasonField.appendChild(reasonLabel);
  reasonField.appendChild(reasonTextarea);
  reasonField.appendChild(reasonCounter);
  els.stepBody.appendChild(reasonField);

  const { row } = createSubmitRow('送出情緒猜測與原因', () => {
    if (selectedWordIds.size === 0) {
      setBanner(els.sessionAlert, 'warn', '請先至少挑選 1 個你猜這位同學可能有的情緒詞卡。');
      return;
    }
    if (selectedWordIds.size > UNIT3_MAX_EMOTION_CARDS) {
      setBanner(els.sessionAlert, 'warn', `最多只能選擇 ${UNIT3_MAX_EMOTION_CARDS} 個情緒詞卡喔。`);
      return;
    }
    const text = reasonTextarea.value.trim();
    if (!text) {
      setBanner(els.sessionAlert, 'warn', '請先寫一下你為什麼覺得這位同學會有這些情緒。');
      reasonTextarea.focus();
      return;
    }
    submitStepPayload(
      'U3_GUESS_FEELING_REASON',
      {
        selectedEmotionWordIds: Array.from(selectedWordIds),
        reasonText: text,
      },
      '送出情緒猜測與原因'
    );
  });
  els.stepBody.appendChild(row);
}

function renderU3FollowupPrompts() {
  const field1 = document.createElement('div');
  field1.className = 'field';
  const label1 = document.createElement('label');
  label1.className = 'field-label';
  label1.htmlFor = 'u3-other-feelings';
  label1.textContent = '補充：其他可能的情緒或想法';

  const input1 = document.createElement('textarea');
  input1.id = 'u3-other-feelings';
  input1.className = 'textarea';
  input1.placeholder = '例如：除了難過，他可能也有一點怕大家怪他，或覺得自己不夠好…';
  input1.maxLength = 1000;

  const counter1 = document.createElement('p');
  counter1.className = 'field-hint';
  counter1.textContent = '目前字數：0 字';
  input1.addEventListener('input', () => {
    counter1.textContent = `目前字數：${countResearchChars(input1.value)} 字`;
  });

  field1.appendChild(label1);
  field1.appendChild(input1);
  field1.appendChild(counter1);
  els.stepBody.appendChild(field1);

  const field2 = document.createElement('div');
  field2.className = 'field';
  const label2 = document.createElement('label');
  label2.className = 'field-label';
  label2.htmlFor = 'u3-wish-others-do';
  label2.textContent = '補充：希望別人提供的幫助';

  const input2 = document.createElement('textarea');
  input2.id = 'u3-wish-others-do';
  input2.className = 'textarea';
  input2.placeholder = '例如：希望有人走過去拍拍他說「你已經很努力了」，不要一直責怪他…';
  input2.maxLength = 1000;

  const counter2 = document.createElement('p');
  counter2.className = 'field-hint';
  counter2.textContent = '目前字數：0 字';
  input2.addEventListener('input', () => {
    counter2.textContent = `目前字數：${countResearchChars(input2.value)} 字`;
  });

  field2.appendChild(label2);
  field2.appendChild(input2);
  field2.appendChild(counter2);
  els.stepBody.appendChild(field2);

  const { row } = createSubmitRow('送出補充想法', () => {
    const otherFeelingsText = input1.value.trim();
    const wishOthersDoText = input2.value.trim();
    if (!otherFeelingsText) {
      setBanner(els.sessionAlert, 'warn', '請先回答追問 1（這位同學可能還有什麼其他感受）。');
      input1.focus();
      return;
    }
    if (!wishOthersDoText) {
      setBanner(els.sessionAlert, 'warn', '請先回答追問 2（他可能希望別人怎麼對待他或幫他）。');
      input2.focus();
      return;
    }
    submitStepPayload(
      'U3_FOLLOWUP_PROMPTS',
      {
        followup1Text: otherFeelingsText,
        followup2Text: wishOthersDoText,
      },
      '送出補充想法'
    );
  });
  els.stepBody.appendChild(row);
}

/* ---------- 單元 4 步驟（建立人際關係：初稿→結構化回饋→改寫／不改寫雙分支） ---------- */

function renderU4FirstDraft() {
  const meta = findActiveItemMeta(state.session);
  const field = document.createElement('div');
  field.className = 'field';

  const label = document.createElement('label');
  label.className = 'field-label';
  label.htmlFor = 'u4-first-draft-text';
  label.textContent = meta?.isCustomSelf
    ? '請先簡單寫出你遇到的事情，並寫下你打算怎麼對對方說（請不要寫真實姓名）'
    : '請寫下你在這個情境裡，打算怎麼對對方說（請不要寫同學或老師的真實姓名）';

  const textarea = document.createElement('textarea');
  textarea.id = 'u4-first-draft-text';
  textarea.className = 'textarea';
  textarea.placeholder = meta?.isCustomSelf
    ? '例如：最近我和朋友約好一起寫作業但他遲到了。我想跟他說：「我等你的時候有點擔心，希望下次如果有事可以先告訴我。」'
    : '試著寫出你想對對方說的話，可以包含你的感受、具體想說的事，以及尊重對方的語氣…';
  textarea.maxLength = 1000;

  const counter = document.createElement('p');
  counter.className = 'field-hint';
  counter.textContent = '目前字數：0 字';
  textarea.addEventListener('input', () => {
    counter.textContent = `目前字數：${countResearchChars(textarea.value)} 字`;
  });

  field.appendChild(label);
  field.appendChild(textarea);
  field.appendChild(counter);
  els.stepBody.appendChild(field);

  const { row } = createSubmitRow('送出初稿看看回饋', () => {
    const text = textarea.value.trim();
    if (!text) {
      setBanner(els.sessionAlert, 'warn', '請先寫下你打算對對方說的話喔。');
      textarea.focus();
      return;
    }
    submitStepPayload('U4_FIRST_DRAFT', { text }, '送出初稿看看回饋');
  });
  els.stepBody.appendChild(row);
}

function extractU4FeedbackPoints(session, meta) {
  const cp = session?.currentPrompt || {};
  const candidates = [
    cp.feedbackPoints,
    cp.rubricFeedback,
    cp.rubricPoints,
    cp.aiMessage?.rubricPoints,
    meta?.rubricPoints,
  ];
  for (const list of candidates) {
    if (Array.isArray(list) && list.length > 0) {
      return list.map((item) => {
        if (typeof item === 'string') return { text: item, status: null };
        return {
          text: item.text || item.label || item.point || String(item),
          status: typeof item.met === 'boolean' ? (item.met ? 'met' : 'tip') : null,
        };
      });
    }
  }
  if (meta?.category === 'apologize') {
    return [
      { text: '有沒有說出自己做了什麼', status: null },
      { text: '有沒有說出對方可能的感受或自己的歉意', status: null },
      { text: '有沒有提出補救的行動（例如幫忙修好、陪對方去做）', status: null },
    ];
  }
  return [
    { text: '有沒有清楚說出自己的感受或想法', status: null },
    { text: '有沒有具體說出希望對方怎麼做或下一步行動', status: null },
    { text: '語氣是不是尊重對方、不指責或強迫', status: null },
  ];
}

async function handleU4SkipAndComplete(skipBtn, rewriteBtn) {
  if (state.submitting || !state.session) return;
  const sessionId = state.session.sessionId;
  const stepId = 'U4_AI_FEEDBACK_AND_REWRITE';
  const idemKey = getIdempotencyKey(sessionId, `${stepId}:skip`);

  state.submitting = true;
  skipBtn.disabled = true;
  rewriteBtn.disabled = true;
  skipBtn.textContent = '完成處理中…';
  setBanner(els.sessionAlert, 'info', '');

  const stepRes = await apiRequest(`/api/sel/sessions/${encodeURIComponent(sessionId)}/step`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idemKey },
    body: { stepId, payload: { didRewrite: false } },
  });

  if (!stepRes.ok) {
    state.submitting = false;
    skipBtn.disabled = false;
    rewriteBtn.disabled = false;
    skipBtn.textContent = '不改寫，直接完成';
    if (handleSessionAuthError(stepRes, els.sessionAlert)) {
      if (stepRes.code === 'SESSION_CRISIS_STOPPED' || stepRes.code === 'SESSION_TIME_EXPIRED') {
        clearIdempotencyKey(sessionId, `${stepId}:skip`);
      }
      return;
    }
    if (
      stepRes.code === 'SESSION_BUSY' ||
      stepRes.code === 'MODERATION_UNAVAILABLE' ||
      stepRes.code === 'LLM_UNAVAILABLE' ||
      stepRes.networkError
    ) {
      setBanner(els.sessionAlert, 'warn', '系統目前有點忙碌或暫時斷線，請再按一次「不改寫，直接完成」。');
      return;
    }
    setBanner(els.sessionAlert, 'danger', stepRes.message);
    return;
  }

  clearIdempotencyKey(sessionId, `${stepId}:skip`);

  if (stepRes.data?.crisisStop?.triggered || stepRes.data?.session?.status === 'CRISIS_STOPPED') {
    state.submitting = false;
    clearAllSessionIdemKeys(sessionId);
    state.session = stepRes.data.session || null;
    showView('crisis');
    return;
  }

  const nextSession = stepRes.data?.session;
  if (nextSession && nextSession.status === 'ACTIVE' && nextSession.currentStep === 'U4_READY_TO_FINISH') {
    state.session = nextSession;
    const compRes = await apiRequest(`/api/sel/sessions/${encodeURIComponent(sessionId)}/complete`, {
      method: 'POST',
      body: { action: 'finish' },
    });
    state.submitting = false;
    if (!compRes.ok) {
      if (handleSessionAuthError(compRes, els.sessionAlert)) return;
      applySessionState(nextSession);
      setBanner(els.sessionAlert, 'warn', compRes.message || '請再點一次完成這次練習。');
      return;
    }
    clearAllSessionIdemKeys(sessionId);
    if (compRes.data?.session) {
      applySessionState(compRes.data.session);
    } else {
      renderEndedScreen('太棒了，你完成這次練習了！', '剛才的練習已經安全結束，暫存文字也已清除。');
    }
    return;
  }

  state.submitting = false;
  if (nextSession) {
    applySessionState(nextSession);
  }
}

function renderU4FeedbackAndRewrite() {
  const meta = findActiveItemMeta(state.session);
  const feedbackPoints = extractU4FeedbackPoints(state.session, meta);

  // 結構化回饋重點卡（包含道歉題「有沒有提出補救的行動」等規準）
  const fbCard = document.createElement('div');
  fbCard.id = 'u4-feedback-card';
  fbCard.className = 'feedback-checklist-card';
  fbCard.setAttribute('role', 'region');
  fbCard.setAttribute('aria-label', '溝通回饋檢核重點');

  const fbTitle = document.createElement('h2');
  fbTitle.className = 'section-heading';
  fbTitle.style.fontSize = '1.1rem';
  fbTitle.style.marginBottom = '8px';
  fbTitle.textContent = '回饋小檢查：可以一起對照這幾個重點';
  fbCard.appendChild(fbTitle);

  const ul = document.createElement('ul');
  ul.className = 'feedback-checklist';
  for (const pt of feedbackPoints) {
    const li = document.createElement('li');
    if (pt.status === 'met') {
      li.textContent = `✓ ${pt.text}`;
    } else if (pt.status === 'tip') {
      li.textContent = `💡 可再補充：${pt.text}`;
    } else {
      li.textContent = pt.text;
    }
    ul.appendChild(li);
  }
  fbCard.appendChild(ul);
  els.stepBody.appendChild(fbCard);

  // 明確雙分支按鈕：「改寫一次」 vs 「不改寫，直接完成」
  const branchHeading = document.createElement('p');
  branchHeading.className = 'field-label';
  branchHeading.style.marginTop = '18px';
  branchHeading.textContent = '接下來的選擇';
  els.stepBody.appendChild(branchHeading);

  const branchGrid = document.createElement('div');
  branchGrid.className = 'u4-branch-grid';

  const btnChooseRewrite = document.createElement('button');
  btnChooseRewrite.id = 'btn-u4-choose-rewrite';
  btnChooseRewrite.type = 'button';
  btnChooseRewrite.className = 'choice-card';
  btnChooseRewrite.setAttribute('aria-pressed', 'false');
  const rwTitle = document.createElement('span');
  rwTitle.className = 'choice-card-title';
  rwTitle.textContent = '改寫一次';
  const rwDesc = document.createElement('span');
  rwDesc.className = 'choice-card-desc';
  rwDesc.textContent = '參考上面的回饋重點，再重新寫一版更清楚、尊重對方的說法。';
  btnChooseRewrite.appendChild(rwTitle);
  btnChooseRewrite.appendChild(rwDesc);

  const btnSkipComplete = document.createElement('button');
  btnSkipComplete.id = 'btn-u4-skip-and-complete';
  btnSkipComplete.type = 'button';
  btnSkipComplete.className = 'choice-card';
  const skTitle = document.createElement('span');
  skTitle.className = 'choice-card-title';
  skTitle.textContent = '不改寫，直接完成';
  const skDesc = document.createElement('span');
  skDesc.className = 'choice-card-desc';
  skDesc.textContent = '覺得剛才寫的已經很棒了，直接完成這堂練習。';
  btnSkipComplete.appendChild(skTitle);
  btnSkipComplete.appendChild(skDesc);

  branchGrid.appendChild(btnChooseRewrite);
  branchGrid.appendChild(btnSkipComplete);
  els.stepBody.appendChild(branchGrid);

  // 改寫輸入區（點選「改寫一次」後展開）
  const rewritePanel = document.createElement('div');
  rewritePanel.id = 'u4-rewrite-panel';
  rewritePanel.className = 'u4-rewrite-panel hidden';

  const rwField = document.createElement('div');
  rwField.className = 'field';
  const rwLabel = document.createElement('label');
  rwLabel.className = 'field-label';
  rwLabel.htmlFor = 'u4-rewrite-text';
  rwLabel.textContent = '請寫下你改寫後的版本（請不要寫同學或老師的真實姓名）';

  const rwTextarea = document.createElement('textarea');
  rwTextarea.id = 'u4-rewrite-text';
  rwTextarea.className = 'textarea';
  rwTextarea.placeholder = '照著剛剛的回饋，試著再說一次看看…';
  rwTextarea.maxLength = 1000;

  const rwCounter = document.createElement('p');
  rwCounter.className = 'field-hint';
  rwCounter.textContent = '目前字數：0 字';
  rwTextarea.addEventListener('input', () => {
    rwCounter.textContent = `目前字數：${countResearchChars(rwTextarea.value)} 字`;
  });

  rwField.appendChild(rwLabel);
  rwField.appendChild(rwTextarea);
  rwField.appendChild(rwCounter);
  rewritePanel.appendChild(rwField);

  const { row } = createSubmitRow('送出改寫稿', () => {
    const rewriteText = rwTextarea.value.trim();
    if (!rewriteText) {
      setBanner(els.sessionAlert, 'warn', '請先寫下你的改寫版本，或改選「不改寫，直接完成」。');
      rwTextarea.focus();
      return;
    }
    submitStepPayload(
      'U4_AI_FEEDBACK_AND_REWRITE',
      { didRewrite: true, text: rewriteText },
      '送出改寫稿'
    );
  });
  rewritePanel.appendChild(row);
  els.stepBody.appendChild(rewritePanel);

  btnChooseRewrite.addEventListener('click', () => {
    btnChooseRewrite.setAttribute('aria-pressed', 'true');
    btnChooseRewrite.classList.add('choice-card--selected');
    rewritePanel.classList.remove('hidden');
    setBanner(els.sessionAlert, 'info', '');
    rwTextarea.focus();
  });

  btnSkipComplete.addEventListener('click', () => {
    handleU4SkipAndComplete(btnSkipComplete, btnChooseRewrite);
  });
}

function renderReadyToFinish(unit) {
  const finishCopy = {
    1: '你已經完成認識情緒的所有步驟！按下面的按鈕就會正式完成這堂練習，並且清除暫存文字。',
    2: '你已經挑好這次要試試看的壓力調適方法！按下面的按鈕就會正式完成這堂練習，並且清除暫存文字。',
    3: '你已經完成同理他人的練習步驟！按下面的按鈕就會正式完成這堂練習，並且清除暫存文字。',
    4: '你已經完成這次的人際關係溝通練習！按下面的按鈕就會正式完成這堂練習，並且清除暫存文字。',
  };
  const box = document.createElement('div');
  box.className = 'banner banner--success';
  box.textContent = finishCopy[unit] || finishCopy[1];
  els.stepBody.appendChild(box);

  const { row } = createSubmitRow('完成這次練習', () => completeSession('finish'));
  els.stepBody.appendChild(row);
}

function renderUnsupportedStep(stepId) {
  const box = document.createElement('div');
  box.className = 'banner banner--info';
  box.textContent = `目前步驟（${stepId}）尚未於此版本開放，請聯絡老師協助。`;
  els.stepBody.appendChild(box);
}

async function completeSession(action) {
  if (state.submitting || !state.session) return;
  const sessionId = state.session.sessionId;
  setStepSubmitting(true, action === 'finish' ? '完成這次練習' : '送出中…');

  const res = await apiRequest(`/api/sel/sessions/${encodeURIComponent(sessionId)}/complete`, {
    method: 'POST',
    body: { action },
  });

  setStepSubmitting(false, '完成這次練習');

  if (!res.ok) {
    if (handleSessionAuthError(res, els.sessionAlert)) return;
    setBanner(els.sessionAlert, 'warn', res.message);
    return;
  }

  clearAllSessionIdemKeys(sessionId);
  if (res.data?.session) {
    applySessionState(res.data.session);
  } else {
    renderEndedScreen('已完成這次練習', '剛才的練習已經安全結束。');
  }
}

function renderEndedScreen(title, message) {
  els.endedHeading.textContent = title;
  els.endedMessage.textContent = message;
  showView('ended');
}

/* ---------- 登入、登出與事件綁定 ---------- */

els.inputLoginCode.addEventListener('input', () => {
  const raw = els.inputLoginCode.value;
  const formatted = formatLoginCodeDisplay(raw);
  if (raw !== formatted && normalizeLoginCode(raw).length <= LOGIN_CODE_LENGTH) {
    els.inputLoginCode.value = formatted;
  }
  const check = validateLoginCode(els.inputLoginCode.value);
  if (!check.clean) {
    els.loginCodeLive.textContent = '';
    return;
  }
  if (check.invalidChars.length > 0) {
    els.loginCodeLive.textContent = `提醒：登入碼不會包含 ${check.invalidChars.join('、')}，請核對老師發的 9 碼登入卡（不是座號或研究代號）。`;
    return;
  }
  if (check.clean.length < LOGIN_CODE_LENGTH) {
    els.loginCodeLive.textContent = `已輸入 ${check.clean.length} / ${LOGIN_CODE_LENGTH} 碼（${formatLoginCodeDisplay(check.clean)}）`;
    return;
  }
  els.loginCodeLive.textContent = `格式正確：${formatLoginCodeDisplay(check.clean)}（9 碼）`;
});

els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.submitting) return;

  const classCode = els.inputClassCode.value.trim();
  const loginCodeRaw = els.inputLoginCode.value;
  const check = validateLoginCode(loginCodeRaw);

  if (!classCode) {
    setBanner(els.loginAlert, 'warn', '請先輸入班級代碼（例如 601）。');
    els.inputClassCode.focus();
    return;
  }
  if (!check.valid) {
    setBanner(
      els.loginAlert,
      'warn',
      '請輸入完整的 9 碼個人登入碼（不含 0、1、O、I、L，不是座號也不是研究代號）。'
    );
    els.inputLoginCode.focus();
    return;
  }

  state.submitting = true;
  els.btnLoginSubmit.disabled = true;
  els.btnLoginSubmit.textContent = '登入中…';
  setBanner(els.loginAlert, 'info', '');

  const res = await apiRequest('/api/sel/auth/login', {
    method: 'POST',
    body: {
      classCode,
      loginCode: check.clean,
    },
  });

  state.submitting = false;
  els.btnLoginSubmit.disabled = false;
  els.btnLoginSubmit.textContent = '登入開始練習';

  if (!res.ok) {
    if (res.code === 'RATE_LIMITED') {
      startLoginRateLimitCountdown(
        res.retryAfter || 60,
        '登入錯誤次數太多，系統暫時保護中。'
      );
      return;
    }
    if (res.code === 'INVALID_CREDENTIALS') {
      setBanner(
        els.loginAlert,
        'danger',
        '班級代碼或 9 碼登入碼不正確，請再核對一次登入卡（記得不是座號也不是研究代號）。'
      );
      return;
    }
    if (res.code === 'CLASSROOM_CLOSED') {
      setBanner(els.loginAlert, 'warn', '現在不是課堂開放時間，請等老師開放後再登入。');
      return;
    }
    if (res.code === 'SESSION_SUPERSEDED') {
      setBanner(els.loginAlert, 'warn', '這個帳號已在其他裝置登入，請再試一次或告訴老師。');
      return;
    }
    setBanner(els.loginAlert, 'danger', res.message);
    return;
  }

  stopRetryCountdown();
  els.inputLoginCode.value = '';
  els.loginCodeLive.textContent = '';
  state.lobbyReminderDismissed = false;
  state.sessionReminderDismissed = false;
  await bootApp();
});

els.btnLogout.addEventListener('click', async () => {
  if (state.submitting) return;
  state.submitting = true;
  await apiRequest('/api/sel/auth/logout', { method: 'POST', body: {} });
  state.submitting = false;
  if (state.session) clearAllSessionIdemKeys(state.session.sessionId);
  state.me = null;
  state.session = null;
  showView('login');
  setBanner(els.loginAlert, 'info', '你已經安全登出囉。');
});

els.btnDismissReminder.addEventListener('click', () => {
  state.lobbyReminderDismissed = true;
  els.crisisReminderCard.classList.add('hidden');
});

els.btnDismissSessionReminder.addEventListener('click', () => {
  state.sessionReminderDismissed = true;
  els.sessionReminderCard.classList.add('hidden');
});

els.btnRecheckClassroom.addEventListener('click', () => bootApp());
els.btnRefreshLobby.addEventListener('click', () => bootApp());
els.btnStartSession.addEventListener('click', handleStartSession);

els.btnLeaveEarly.addEventListener('click', () => {
  els.leaveEarlyModal.classList.remove('hidden');
});

els.btnCancelLeaveEarly.addEventListener('click', () => {
  els.leaveEarlyModal.classList.add('hidden');
});

els.btnConfirmLeaveEarly.addEventListener('click', async () => {
  els.leaveEarlyModal.classList.add('hidden');
  await completeSession('leave_early');
});

els.btnCrisisBackHome.addEventListener('click', () => {
  state.lobbyReminderDismissed = false;
  bootApp();
});

els.btnEndedBackHome.addEventListener('click', () => {
  state.lobbyReminderDismissed = false;
  bootApp();
});

bootApp();
