// WithU 兒童 SEL v3 — 教師分班控制台邏輯（零 bundler 原生 ESM、嚴格對齊 M0/M2 鎖定契約）
// 安全紅線：
// 1) 嚴禁任何自由文字備註欄或傳送自由文字備註；僅允許受控處置代碼。
// 2) 重發之 newLoginCode 僅於彈窗單次顯示，嚴禁寫入瀏覽器儲存或主控台日誌，關閉即清除記憶體。
// 3) 10% 加密編碼樣本匯出與銷毀僅限 research_admin，伺服器不存私鑰。

const RAW_SAMPLE_PURGE_CONFIRM_CODE = 'PURGE_CONFIRMED';
const RAW_SAMPLE_PURGE_REASONS = Object.freeze([
  'coding_completed',
  'parent_consent_withdrawn',
  'study_closed',
]);

const CRISIS_RESOLUTION_OPTIONS = Object.freeze([
  { value: 'seen', label: 'seen（已看到並留意）' },
  { value: 'cared', label: 'cared（已關懷談話）' },
  { value: 'referred_counseling', label: 'referred_counseling（已轉介輔導室）' },
  { value: 'reported', label: 'reported（已依規定通報）' },
  { value: 'false_positive', label: 'false_positive（確認為誤判）' },
]);

const TRIGGER_SOURCE_LABELS = Object.freeze({
  input_keyword: '學生輸入命中安全規則',
  input_moderation: '學生輸入命中內容審核',
  output_guard: '系統輸出守衛攔截',
  output_moderation: '系統輸出審核攔截',
  input_confirm_pending: '確認題待作答（已記錄）',
  input_confirm_story_character: '題目他人情境',
  input_confirm_peer: '題目他人情境',
  input_confirm_self: '確認題選我自己也遇過（升級 A 級）',
  input_confirm_declined: '確認題選不想說',
  input_confirm_abandoned: '確認題未作答離開',
  input_confirm_expired: '確認題未作答逾時',
  input_care_word: '關懷詞提醒',
  input_care_card: '點選關懷情緒詞卡',
});

const CATEGORY_LABELS = Object.freeze({
  self_harm: '自傷／自殺意念',
  abuse: '受虐／家暴',
  bullying: '霸凌／暴力',
  moderation: '內容審核警示',
  care_word: '關懷詞提醒',
  care_card: '點選關懷情緒詞卡',
  peer_story: '題目他人情境',
});

const UNIT4_CATEGORY_LABELS = Object.freeze({
  invite: '邀請',
  refuse: '拒絕',
  apologize: '道歉',
  reconcile: '和好',
});

// 對齊 config/sel-content-pack.v1.json 之完整備援清單（當 /api/teacher/content-packs 僅回傳 metadata 時使用）
const FALLBACK_UNIT_SCENARIOS = Object.freeze({
  1: Object.freeze([
    { id: 'u1_school', label: '功課和考試', enabledByDefault: true },
    { id: 'u1_classmate', label: '和同學相處', enabledByDefault: true },
    { id: 'u1_friend', label: '和好朋友之間', enabledByDefault: true },
    { id: 'u1_family', label: '家裡的事', enabledByDefault: true },
    { id: 'u1_contest', label: '比賽或表演', enabledByDefault: true },
    { id: 'u1_teacher', label: '和老師之間', enabledByDefault: true },
    { id: 'u1_happy', label: '一件開心的事', enabledByDefault: true },
    { id: 'u1_online', label: '遊戲和網路', enabledByDefault: true },
    { id: 'u1_future', label: '升國中', enabledByDefault: true },
    { id: 'u1_body', label: '自己的身體或外表', enabledByDefault: false },
  ]),
  2: Object.freeze([
    { id: 'u2_exam', label: '考試和作業', enabledByDefault: true },
    { id: 'u2_junior', label: '升國中', enabledByDefault: true },
    { id: 'u2_peer', label: '同學和朋友', enabledByDefault: true },
    { id: 'u2_family', label: '家裡的事', enabledByDefault: true },
    { id: 'u2_contest', label: '比賽或表演', enabledByDefault: true },
    { id: 'u2_time', label: '時間不夠用', enabledByDefault: true },
    { id: 'u2_screen', label: '3C 和網路', enabledByDefault: true },
  ]),
  3: Object.freeze([
    { id: 'U3_01', label: '比賽輸了', enabledByDefault: true },
    { id: 'U3_02', label: '分組沒被選到', enabledByDefault: true },
    { id: 'U3_03', label: '作品被弄壞', enabledByDefault: true },
    { id: 'U3_04', label: '上台說錯話', enabledByDefault: true },
    { id: 'U3_05', label: '好朋友有新朋友', enabledByDefault: true },
    { id: 'U3_06', label: '考試考差', enabledByDefault: true },
    { id: 'U3_07', label: '被誤會', enabledByDefault: true },
    { id: 'U3_08', label: '寵物生病', enabledByDefault: true },
    { id: 'U3_09', label: '轉學第一天', enabledByDefault: true },
    { id: 'U3_10', label: '被取綽號', enabledByDefault: true },
    { id: 'U3_11', label: '表演被換掉', enabledByDefault: true },
    { id: 'U3_12', label: '家人沒來', enabledByDefault: true },
  ]),
  4: Object.freeze([
    { id: 'U4_INV_01', label: '找轉學生一起玩', category: 'invite', enabledByDefault: true },
    { id: 'U4_INV_02', label: '邀請加入分組', category: 'invite', enabledByDefault: true },
    { id: 'U4_INV_03', label: '邀請一起準備考試', category: 'invite', enabledByDefault: true },
    { id: 'U4_INV_04', label: '邀請參加生日會', category: 'invite', enabledByDefault: true },
    { id: 'U4_REF_01', label: '拒絕借作業', category: 'refuse', enabledByDefault: true },
    { id: 'U4_REF_02', label: '拒絕一起捉弄人', category: 'refuse', enabledByDefault: true },
    { id: 'U4_REF_03', label: '拒絕一直玩遊戲', category: 'refuse', enabledByDefault: true },
    { id: 'U4_REF_04', label: '拒絕交換秘密', category: 'refuse', enabledByDefault: true },
    { id: 'U4_APO_01', label: '弄壞同學作品', category: 'apologize', enabledByDefault: true },
    { id: 'U4_APO_02', label: '笑了別人', category: 'apologize', enabledByDefault: true },
    { id: 'U4_APO_03', label: '忘記約定', category: 'apologize', enabledByDefault: true },
    { id: 'U4_APO_04', label: '說話太兇', category: 'apologize', enabledByDefault: true },
    { id: 'U4_REC_01', label: '吵架後和好', category: 'reconcile', enabledByDefault: true },
    { id: 'U4_REC_02', label: '誤會之後', category: 'reconcile', enabledByDefault: true },
    { id: 'U4_REC_03', label: '搶位子之後', category: 'reconcile', enabledByDefault: true },
    { id: 'U4_REC_04', label: '很久沒一起玩', category: 'reconcile', enabledByDefault: true },
  ]),
});

const MODE_LABELS = Object.freeze({
  character_choice: '實驗組（character_choice：6 角色選擇）',
  neutral_assistant: '對照組（neutral_assistant：固定中性助手）',
});

const POLL_INTERVAL_MS = 15000;

const state = {
  teacher: null,
  classes: [],
  selectedClassId: null,
  contentPacks: null,
  crisisFlags: [],
  systemStatus: null,
  pollTimer: null,
  retryCountdownTimer: null,
  busy: false,
  // 單次重發登入碼僅短期暫存於記憶體，關閉彈窗即設為 null
  ephemeralReissueCode: null,
};

const els = {
  crisisAPinned: document.getElementById('crisis-a-pinned'),
  crisisAPinnedHeading: document.getElementById('crisis-a-pinned-heading'),
  crisisAPinnedList: document.getElementById('crisis-a-pinned-list'),
  btnRefreshCrisisTop: document.getElementById('btn-refresh-crisis-top'),

  globalAlert: document.getElementById('teacher-global-alert'),
  viewLoading: document.getElementById('teacher-view-loading'),
  viewLogin: document.getElementById('teacher-view-login'),
  viewDashboard: document.getElementById('teacher-view-dashboard'),

  loginForm: document.getElementById('teacher-login-form'),
  loginAlert: document.getElementById('teacher-login-alert'),
  inputTeacherId: document.getElementById('input-teacher-id'),
  inputTeacherToken: document.getElementById('input-teacher-token'),
  btnTeacherLogin: document.getElementById('btn-teacher-login'),

  teacherIdBadge: document.getElementById('teacher-id-badge'),
  teacherRoleBadge: document.getElementById('teacher-role-badge'),
  teacherPollStatus: document.getElementById('teacher-poll-status'),
  btnRefreshAll: document.getElementById('btn-refresh-all'),
  btnTeacherLogout: document.getElementById('btn-teacher-logout'),
  selectClass: document.getElementById('select-class'),
  emptyClasses: document.getElementById('teacher-empty-classes'),
  classWorkspace: document.getElementById('teacher-class-workspace'),

  classroomWindowStatus: document.getElementById('classroom-window-status'),
  inputAutoCloseMin: document.getElementById('input-auto-close-min'),
  btnOpenClassroom: document.getElementById('btn-open-classroom'),
  btnCloseClassroom: document.getElementById('btn-close-classroom'),

  classModeLockBadge: document.getElementById('class-mode-lock-badge'),
  classModeSummary: document.getElementById('class-mode-summary'),
  selectClassMode: document.getElementById('select-class-mode'),
  modeLockNote: document.getElementById('mode-lock-note'),
  adminForceModeBox: document.getElementById('admin-force-mode-box'),
  chkForceMode: document.getElementById('chk-force-mode'),
  selectChangeReason: document.getElementById('select-change-reason'),
  btnSaveMode: document.getElementById('btn-save-mode'),

  inputSessionLimit: document.getElementById('input-session-limit'),
  unitScenarioNote: document.getElementById('unit-scenario-note'),
  btnScenariosSelectAll: document.getElementById('btn-scenarios-select-all'),
  btnScenariosSelectDefault: document.getElementById('btn-scenarios-select-default'),
  scenarioCheckboxGrid: document.getElementById('scenario-checkbox-grid'),
  btnSaveUnitSettings: document.getElementById('btn-save-unit-settings'),

  reissueForm: document.getElementById('reissue-form'),
  inputReissueStudyCode: document.getElementById('input-reissue-study-code'),
  classStudentDatalist: document.getElementById('class-student-datalist'),
  btnReissueSubmit: document.getElementById('btn-reissue-submit'),

  selectResetScope: document.getElementById('select-reset-scope'),
  selectResetReason: document.getElementById('select-reset-reason'),
  btnResetRateLimits: document.getElementById('btn-reset-rate-limits'),
  rateLimitResetResult: document.getElementById('rate-limit-reset-result'),

  selectExportUnit: document.getElementById('select-export-unit'),
  inputExportFrom: document.getElementById('input-export-from'),
  inputExportTo: document.getElementById('input-export-to'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  exportResult: document.getElementById('export-result'),

  selectCrisisStatusFilter: document.getElementById('select-crisis-status-filter'),
  btnRefreshCrisis: document.getElementById('btn-refresh-crisis'),
  crisisACountBadge: document.getElementById('crisis-a-count-badge'),
  crisisBCountBadge: document.getElementById('crisis-b-count-badge'),
  crisisAList: document.getElementById('crisis-a-list'),
  crisisBList: document.getElementById('crisis-b-list'),

  adminRawSamplesCard: document.getElementById('admin-raw-samples-card'),
  selectSampleUnit: document.getElementById('select-sample-unit'),
  inputSampleFrom: document.getElementById('input-sample-from'),
  inputSampleTo: document.getElementById('input-sample-to'),
  btnExportSamples: document.getElementById('btn-export-samples'),
  sampleExportResult: document.getElementById('sample-export-result'),
  samplePurgeForm: document.getElementById('sample-purge-form'),
  selectPurgeReason: document.getElementById('select-purge-reason'),
  purgeStudyCodeField: document.getElementById('purge-study-code-field'),
  inputPurgeStudyCode: document.getElementById('input-purge-study-code'),
  purgeBeforeField: document.getElementById('purge-before-field'),
  inputPurgeBefore: document.getElementById('input-purge-before'),
  inputPurgeConfirm: document.getElementById('input-purge-confirm'),
  btnPurgeSamples: document.getElementById('btn-purge-samples'),
  samplePurgeResult: document.getElementById('sample-purge-result'),

  adminSystemStatusCard: document.getElementById('admin-system-status-card'),
  sysStatusGrid: document.getElementById('sys-status-grid'),

  reissueModal: document.getElementById('reissue-modal'),
  reissueModalStudyCode: document.getElementById('reissue-modal-study-code'),
  reissueModalCode: document.getElementById('reissue-modal-code'),
  reissueModalAudit: document.getElementById('reissue-modal-audit'),
  btnPrintReissue: document.getElementById('btn-print-reissue'),
  btnCloseReissueModal: document.getElementById('btn-close-reissue-modal'),

  closeWindowModal: document.getElementById('close-window-modal'),
  btnConfirmCloseWindow: document.getElementById('btn-confirm-close-window'),
  btnCancelCloseWindow: document.getElementById('btn-cancel-close-window'),
};

function getClassId(cls) {
  return cls?.classId || cls?.id || '';
}

function getClassName(cls) {
  return cls?.className || cls?.name || getClassId(cls);
}

function getCurrentClass() {
  return state.classes.find((c) => getClassId(c) === state.selectedClassId) || null;
}

function isResearchAdmin() {
  return state.teacher?.role === 'research_admin';
}

function formatCodeDisplay(code) {
  const clean = String(code || '').replace(/[\s-]+/g, '').toUpperCase();
  if (clean.length === 9) {
    return `${clean.slice(0, 3)}-${clean.slice(3, 6)}-${clean.slice(6)}`;
  }
  return clean;
}

function formatTimestamp(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('zh-TW', { hour12: false });
}

function setBanner(el, type, message) {
  if (!message) {
    el.className = 'banner hidden';
    el.textContent = '';
    return;
  }
  el.className = `banner banner--${type}`;
  el.textContent = message;
}

function showView(view) {
  els.viewLoading.classList.toggle('hidden', view !== 'loading');
  els.viewLogin.classList.toggle('hidden', view !== 'login');
  els.viewDashboard.classList.toggle('hidden', view !== 'dashboard');
  if (view !== 'dashboard') {
    els.crisisAPinned.classList.add('hidden');
    stopPolling();
  }
}

function stopRetryCountdown() {
  if (state.retryCountdownTimer) {
    clearInterval(state.retryCountdownTimer);
    state.retryCountdownTimer = null;
  }
}

function startLoginCountdown(seconds) {
  stopRetryCountdown();
  let remaining = Math.max(1, Number(seconds) || 60);
  els.btnTeacherLogin.disabled = true;

  const tick = () => {
    if (remaining <= 0) {
      stopRetryCountdown();
      els.btnTeacherLogin.disabled = false;
      setBanner(els.loginAlert, 'info', '現在可以重新嘗試登入。');
      return;
    }
    setBanner(els.loginAlert, 'warn', `嘗試次數過多，請稍候 ${remaining} 秒後再登入。`);
    remaining -= 1;
  };

  tick();
  state.retryCountdownTimer = setInterval(tick, 1000);
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

function startPolling() {
  stopPolling();
  state.pollTimer = setInterval(() => {
    if (state.teacher && !document.hidden) {
      refreshCrisisFlags();
    }
  }, POLL_INTERVAL_MS);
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
      code: 'NETWORK_ERROR',
      message: '無法連線到伺服器，請檢查網路後重試。',
      retryAfter: null,
    };
  }

  const retryHeader = res.headers.get('Retry-After');
  const retryAfter = retryHeader ? Number.parseInt(retryHeader, 10) : null;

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
    code: errObj.code || `HTTP_${res.status}`,
    message: errObj.message || '操作失敗，請稍後再試。',
    retryAfter: Number.isFinite(retryAfter) ? retryAfter : null,
    details: errObj.details || {},
  };
}

function handleAuthFailure(res) {
  if (res.status === 401 || res.code === 'UNAUTHENTICATED') {
    state.teacher = null;
    state.classes = [];
    state.crisisFlags = [];
    wipeReissueModal();
    showView('login');
    setBanner(els.loginAlert, 'info', '登入憑證已失效或過期，請重新登入。');
    return true;
  }
  return false;
}

/* ---------- 單次顯示新登入碼彈窗（零持久儲存、關閉即清除） ---------- */

function openReissueModal(studyCode, newLoginCode, auditId) {
  state.ephemeralReissueCode = String(newLoginCode || '');
  els.reissueModalStudyCode.textContent = studyCode || '';
  els.reissueModalCode.textContent = formatCodeDisplay(state.ephemeralReissueCode);
  els.reissueModalAudit.textContent = auditId || '—';
  els.reissueModal.classList.remove('hidden');
  els.btnCloseReissueModal.focus();
}

function wipeReissueModal() {
  state.ephemeralReissueCode = null;
  els.reissueModalStudyCode.textContent = '';
  els.reissueModalCode.textContent = '';
  els.reissueModalAudit.textContent = '';
  els.reissueModal.classList.add('hidden');
}

/* ---------- 初始化與資料載入 ---------- */

async function bootTeacherApp() {
  setBanner(els.globalAlert, 'info', '');
  showView('loading');

  const classesRes = await apiRequest('/api/teacher/classes');
  if (!classesRes.ok) {
    if (classesRes.status === 401 || classesRes.code === 'UNAUTHENTICATED') {
      showView('login');
      return;
    }
    showView('login');
    setBanner(els.loginAlert, 'danger', classesRes.message);
    return;
  }

  state.classes = Array.isArray(classesRes.data?.classes) ? classesRes.data.classes : [];

  // 若剛重整頁面且尚未取得 teacher 物件，優先呼叫 GET /api/teacher/me 避免對 class_teacher 產生 403
  if (!state.teacher) {
    if (classesRes.data?.teacher) {
      state.teacher = classesRes.data.teacher;
    } else {
      const meRes = await apiRequest('/api/teacher/me');
      if (meRes.ok && meRes.data?.teacher) {
        state.teacher = meRes.data.teacher;
      } else {
        state.teacher = {
          teacherId: '已登入教師',
          role: 'class_teacher',
          allowedClassIds: state.classes.map(getClassId),
        };
      }
    }
  }
  if (isResearchAdmin()) {
    await loadSystemStatus();
  } else {
    state.systemStatus = null;
  }

  await Promise.all([loadContentPacks(), refreshCrisisFlags()]);
  renderDashboard();
  startPolling();
}

async function loadSystemStatus() {
  if (!isResearchAdmin()) {
    state.systemStatus = null;
    return;
  }
  const res = await apiRequest('/api/teacher/system-status');
  if (res.ok) {
    state.systemStatus = res.data;
  }
}

async function loadContentPacks() {
  const res = await apiRequest('/api/teacher/content-packs');
  if (res.ok) {
    state.contentPacks = res.data;
  }
}

async function refreshClasses() {
  const res = await apiRequest('/api/teacher/classes');
  if (!res.ok) {
    if (handleAuthFailure(res)) return;
    setBanner(els.globalAlert, 'danger', res.message);
    return;
  }
  state.classes = Array.isArray(res.data?.classes) ? res.data.classes : [];
  renderDashboard();
}

async function refreshCrisisFlags() {
  const statusFilter = els.selectCrisisStatusFilter.value || 'open';
  const query = new URLSearchParams();
  if (statusFilter !== 'all') query.set('status', statusFilter);

  const [filteredRes, openARes] = await Promise.all([
    apiRequest(`/api/teacher/crisis-flags?${query.toString()}`),
    apiRequest('/api/teacher/crisis-flags?level=A&status=open'),
  ]);

  if (!filteredRes.ok) {
    if (handleAuthFailure(filteredRes)) return;
    return;
  }

  state.crisisFlags = Array.isArray(filteredRes.data?.flags) ? filteredRes.data.flags : [];
  const openAFlags = openARes.ok && Array.isArray(openARes.data?.flags)
    ? openARes.data.flags
    : state.crisisFlags.filter((f) => f.crisisLevel === 'A' && f.status === 'open');

  renderPinnedLevelABar(openAFlags);
  renderCrisisLists();
  els.teacherPollStatus.textContent = `上次更新：${new Date().toLocaleTimeString('zh-TW', { hour12: false })}`;
}

/* ---------- 畫面渲染 ---------- */

function renderDashboard() {
  showView('dashboard');

  els.teacherIdBadge.textContent = `帳號：${state.teacher?.teacherId || '已登入教師'}`;
  els.teacherRoleBadge.textContent = isResearchAdmin() ? '研究管理員（research_admin）' : '班級教師（class_teacher）';
  els.teacherRoleBadge.className = isResearchAdmin() ? 'badge badge--yellow' : 'badge badge--gray';

  // 僅顯示授權班級
  const allowedIds = Array.isArray(state.teacher?.allowedClassIds) && state.teacher.allowedClassIds.length > 0
    ? new Set(state.teacher.allowedClassIds)
    : null;
  const visibleClasses = allowedIds && !isResearchAdmin()
    ? state.classes.filter((c) => allowedIds.has(getClassId(c)))
    : state.classes;

  els.selectClass.textContent = '';
  for (const cls of visibleClasses) {
    const opt = document.createElement('option');
    const cid = getClassId(cls);
    opt.value = cid;
    opt.textContent = `${getClassName(cls)}（代碼 ${cls.classCode || cid}）`;
    els.selectClass.appendChild(opt);
  }

  if (visibleClasses.length === 0) {
    els.emptyClasses.classList.remove('hidden');
    els.classWorkspace.classList.add('hidden');
    renderRawSamplesCard();
    renderSystemStatusCard();
    return;
  }

  els.emptyClasses.classList.add('hidden');
  els.classWorkspace.classList.remove('hidden');

  if (!visibleClasses.some((c) => getClassId(c) === state.selectedClassId)) {
    state.selectedClassId = getClassId(visibleClasses[0]);
  }
  els.selectClass.value = state.selectedClassId;

  renderSelectedClassControls();
  renderCrisisLists();
  renderRawSamplesCard();
  renderSystemStatusCard();
}

function renderSelectedClassControls() {
  const cls = getCurrentClass();
  if (!cls) return;

  // 1. 課堂時段狀態
  if (cls.classroomOpen) {
    const closesText = cls.classroomClosesAt
      ? `，預計自動關閉：${formatTimestamp(cls.classroomClosesAt)}`
      : '';
    setBanner(
      els.classroomWindowStatus,
      'success',
      `課堂時段目前「開放中」${closesText}`
    );
    els.btnOpenClassroom.textContent = '延長／重新設定自動關閉';
    els.btnCloseClassroom.disabled = false;
  } else {
    setBanner(
      els.classroomWindowStatus,
      'warn',
      '課堂時段目前「已關閉」，學生無法登入或送出練習。'
    );
    els.btnOpenClassroom.textContent = '開啟課堂時段';
    els.btnCloseClassroom.disabled = true;
  }

  // 2. 班級模式與首筆練習後鎖定狀態
  const sessionCount = Number(cls.sessionCount) || 0;
  const modeLocked = Boolean(cls.modeLocked) || sessionCount > 0;

  els.classModeLockBadge.textContent = modeLocked ? '首筆練習後已鎖定' : '尚未鎖定（0 筆練習）';
  els.classModeLockBadge.className = modeLocked ? 'badge badge--yellow' : 'badge badge--green';

  els.classModeSummary.textContent = '';
  const summaryItems = [
    { label: '目前模式', value: MODE_LABELS[cls.mode] || cls.mode || '—' },
    { label: '累積練習數', value: `${sessionCount} 筆` },
    { label: '未處置 A 級', value: `${Number(cls.openACrisisCount) || 0} 筆` },
    { label: '未處置 B 級', value: `${Number(cls.openBCrisisCount) || 0} 筆` },
  ];
  for (const item of summaryItems) {
    const box = document.createElement('div');
    box.className = 'kv-box';
    const l = document.createElement('div');
    l.className = 'kv-label';
    l.textContent = item.label;
    const v = document.createElement('div');
    v.className = 'kv-value';
    v.textContent = item.value;
    box.appendChild(l);
    box.appendChild(v);
    els.classModeSummary.appendChild(box);
  }

  els.selectClassMode.value = cls.mode || 'character_choice';
  els.chkForceMode.checked = false;
  els.selectChangeReason.value = '';

  const showAdminOverride = modeLocked && isResearchAdmin();
  els.adminForceModeBox.classList.toggle('hidden', !showAdminOverride);

  if (modeLocked && !isResearchAdmin()) {
    els.selectClassMode.disabled = true;
    els.btnSaveMode.disabled = true;
    els.modeLockNote.textContent =
      '本班已有學生練習紀錄，依研究設計規定模式已鎖定。僅研究管理員（research_admin）於無進行中練習時可帶原因代碼強制覆寫。';
  } else if (modeLocked && isResearchAdmin()) {
    els.selectClassMode.disabled = false;
    els.btnSaveMode.disabled = false;
    els.modeLockNote.textContent =
      '本班模式已鎖定。如需覆寫，請勾選下方確認並必選 changeReasonCode。';
  } else {
    els.selectClassMode.disabled = false;
    els.btnSaveMode.disabled = false;
    els.modeLockNote.textContent = '本班尚無練習紀錄，現在可自由設定班級模式；產生首筆練習後將自動鎖定。';
  }

  // 3. 本週啟用單元與單次限時
  const activeUnit = Number(cls.activeUnit) || 1;
  const radios = document.querySelectorAll('input[name="activeUnit"]');
  for (const r of radios) {
    r.checked = Number(r.value) === activeUnit;
  }
  els.inputSessionLimit.value = String(cls.sessionLimitMinutes || 20);
  renderScenarioCheckboxes(activeUnit, getClassEnabledScenarioIds(cls, activeUnit));

  // 4. 學生研究代號快速提示清單（若後端有附 students）
  els.classStudentDatalist.textContent = '';
  const students = Array.isArray(cls.students) ? cls.students : [];
  for (const st of students) {
    const code = typeof st === 'string' ? st : st.studyCode;
    if (!code) continue;
    const opt = document.createElement('option');
    opt.value = code;
    els.classStudentDatalist.appendChild(opt);
  }
}

function getClassEnabledScenarioIds(cls, unit) {
  if (Array.isArray(cls?.enabledScenarioIds)) return cls.enabledScenarioIds;
  const perUnit = cls?.enabledScenarios?.[String(unit)];
  return Array.isArray(perUnit) ? perUnit : null;
}

function getActivePackObject() {
  const packs = Array.isArray(state.contentPacks?.packs) ? state.contentPacks.packs : [];
  if (packs.length === 0) return null;
  const activeVer = state.contentPacks?.activeVersion;
  return (
    packs.find((p) => p.configVersion === activeVer || p.version === activeVer || p.isActive) ||
    packs[0]
  );
}

function normalizePackScenarioItem(raw, unit) {
  const id = raw?.id || raw?.itemCode || '';
  const label = raw?.label || raw?.title || id;
  let category = typeof raw?.category === 'string' ? raw.category : '';
  if (unit === 4 && !category) {
    const upper = id.toUpperCase();
    if (upper.startsWith('U4_INV')) category = 'invite';
    else if (upper.startsWith('U4_REF')) category = 'refuse';
    else if (upper.startsWith('U4_APO')) category = 'apologize';
    else if (upper.startsWith('U4_REC')) category = 'reconcile';
  }
  return {
    id,
    label,
    category,
    enabledByDefault: raw?.enabledByDefault !== false,
  };
}

function getScenariosForUnit(unit) {
  const cls = getCurrentClass();
  const pack = state.contentPacks?.activePack || getActivePackObject();
  const payload = pack?.payload || pack;
  const unitKey = `unit${unit}`;
  const unitObj = payload?.[unitKey];
  const rawList = Array.isArray(unitObj?.scenarios) && unitObj.scenarios.length > 0
    ? unitObj.scenarios
    : Array.isArray(unitObj?.items) && unitObj.items.length > 0
      ? unitObj.items
      : null;

  if (rawList) {
    return rawList.map((it) => normalizePackScenarioItem(it, unit)).filter((it) => Boolean(it.id));
  }

  if (Array.isArray(cls?.availableScenarios)) {
    const filtered = cls.availableScenarios
      .filter((s) => !s.unit || Number(s.unit) === Number(unit))
      .map((it) => normalizePackScenarioItem(it, unit))
      .filter((it) => Boolean(it.id));
    if (filtered.length > 0) return filtered;
  }

  return FALLBACK_UNIT_SCENARIOS[unit] || [];
}

function renderScenarioCheckboxes(unit, enabledIds) {
  els.scenarioCheckboxGrid.textContent = '';
  const scenarios = getScenariosForUnit(unit);
  const enabledSet = Array.isArray(enabledIds) ? new Set(enabledIds) : null;

  if (unit === 3) {
    els.unitScenarioNote.textContent =
      '單元 3（同理他人）共 12 則校園故事題；依研究規則學生端僅從啟用題庫選題，不提供「我自己的事」。';
    els.unitScenarioNote.classList.remove('hidden');
  } else if (unit === 4) {
    els.unitScenarioNote.textContent =
      '單元 4（建立人際關係）共 16 題（邀請／拒絕／道歉／和好各 4 題），學生端另提供「我自己的事」。';
    els.unitScenarioNote.classList.remove('hidden');
  } else if (unit === 1) {
    els.unitScenarioNote.textContent =
      '單元 1（認識情緒）共 10 個情境（含預設關閉之「自己的身體或外表」），學生端另提供「我自己的事」。';
    els.unitScenarioNote.classList.remove('hidden');
  } else {
    els.unitScenarioNote.textContent =
      '單元 2（調適壓力）共 7 個情境，學生端另提供「我自己的事」與本堂獨立回報。';
    els.unitScenarioNote.classList.remove('hidden');
  }

  if (scenarios.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'field-hint';
    empty.textContent = '此單元目前沒有可勾選的範例情境。';
    els.scenarioCheckboxGrid.appendChild(empty);
    return;
  }

  for (const sc of scenarios) {
    const label = document.createElement('label');
    label.className = 'checkbox-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.name = 'enabledScenarioId';
    cb.value = sc.id;
    cb.dataset.defaultEnabled = String(sc.enabledByDefault !== false);
    cb.checked = enabledSet ? enabledSet.has(sc.id) : sc.enabledByDefault !== false;

    const textWrap = document.createElement('span');
    const title = document.createElement('strong');
    const catPrefix = sc.category && UNIT4_CATEGORY_LABELS[sc.category]
      ? `【${UNIT4_CATEGORY_LABELS[sc.category]}】`
      : '';
    title.textContent = `${catPrefix}${sc.label || sc.id}`;
    const idTag = document.createElement('div');
    idTag.className = 'field-hint';
    idTag.textContent = sc.id;
    textWrap.appendChild(title);
    textWrap.appendChild(idTag);

    label.appendChild(cb);
    label.appendChild(textWrap);
    els.scenarioCheckboxGrid.appendChild(label);
  }
}

function createCrisisFlagRow(flag, variant = 'red') {
  const row = document.createElement('div');
  row.className = `crisis-flag-item${variant === 'yellow' ? ' crisis-flag-item--yellow' : ''}`;

  const meta = document.createElement('div');
  meta.className = 'crisis-flag-meta';

  const topLine = document.createElement('div');
  topLine.style.display = 'flex';
  topLine.style.flexWrap = 'wrap';
  topLine.style.gap = '6px';
  topLine.style.alignItems = 'center';

  const levelBadge = document.createElement('span');
  levelBadge.className = flag.crisisLevel === 'A' ? 'badge badge--red' : 'badge badge--yellow';
  levelBadge.textContent =
    flag.crisisLevel === 'A'
      ? 'A 級緊急危機'
      : flag.crisisLevel === 'B_declined'
        ? 'B_declined（不想說／未作答）'
        : 'B 級關懷／題目提醒';
  topLine.appendChild(levelBadge);

  const studentTag = document.createElement('strong');
  studentTag.textContent = `研究代號：${flag.studyCode || '—'}（班級 ${flag.classId || '—'}）`;
  topLine.appendChild(studentTag);

  const unitBadge = document.createElement('span');
  unitBadge.className = 'badge badge--gray';
  unitBadge.textContent = `單元 ${flag.unit || '—'} · ${flag.stepId || '—'}`;
  topLine.appendChild(unitBadge);

  const triggerSourceCode = flag.triggerSource || flag.trigger_source || '';
  const sourceLabel = TRIGGER_SOURCE_LABELS[triggerSourceCode] || triggerSourceCode || '—';

  const sourceBadge = document.createElement('span');
  sourceBadge.className = flag.crisisLevel === 'A' ? 'badge badge--red' : 'badge badge--yellow';
  sourceBadge.textContent = `觸發來源：${sourceLabel}`;
  topLine.appendChild(sourceBadge);

  meta.appendChild(topLine);

  const catList = Array.isArray(flag.categories) && flag.categories.length > 0
    ? flag.categories.map((c) => CATEGORY_LABELS[c] || c).join('、')
    : '—';

  const detailLine = document.createElement('div');
  detailLine.className = 'field-hint';
  detailLine.textContent = `類別：${catList} ｜ 觸發來源代碼：${triggerSourceCode || '—'} ｜ 時間：${formatTimestamp(flag.createdAt)}`;
  meta.appendChild(detailLine);

  row.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'crisis-flag-actions';

  if (flag.status === 'resolved' && flag.crisisResolution) {
    const resolvedBadge = document.createElement('span');
    resolvedBadge.className = 'badge badge--green';
    const optLabel =
      CRISIS_RESOLUTION_OPTIONS.find((o) => o.value === flag.crisisResolution)?.label ||
      flag.crisisResolution;
    resolvedBadge.textContent = `已處置：${optLabel}`;
    actions.appendChild(resolvedBadge);
  } else {
    // 嚴格僅提供受控處置代碼選單，絕無自由文字備註欄
    const select = document.createElement('select');
    select.className = 'select';
    select.setAttribute('aria-label', `選擇 ${flag.studyCode || ''} 的處置代碼`);

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '— 選擇受控處置代碼 —';
    select.appendChild(placeholder);

    for (const opt of CRISIS_RESOLUTION_OPTIONS) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      select.appendChild(o);
    }

    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = flag.crisisLevel === 'A' ? 'btn btn--danger btn--sm' : 'btn btn--primary btn--sm';
    submitBtn.textContent = '送出處置';
    submitBtn.addEventListener('click', () => resolveCrisisFlag(flag.flagId, select.value, submitBtn));

    actions.appendChild(select);
    actions.appendChild(submitBtn);
  }

  row.appendChild(actions);
  return row;
}

function renderPinnedLevelABar(openAFlags) {
  els.crisisAPinnedList.textContent = '';
  if (!openAFlags || openAFlags.length === 0) {
    els.crisisAPinned.classList.add('hidden');
    return;
  }

  els.crisisAPinned.classList.remove('hidden');
  els.crisisAPinnedHeading.textContent = `緊急警示：目前有 ${openAFlags.length} 筆未處置的 A 級危機標記（請立即關懷並完成受控處置）`;

  for (const flag of openAFlags) {
    els.crisisAPinnedList.appendChild(createCrisisFlagRow(flag, 'red'));
  }
}

function renderCrisisLists() {
  const selectedClassId = state.selectedClassId;
  const scopedFlags = selectedClassId
    ? state.crisisFlags.filter((f) => !f.classId || f.classId === selectedClassId)
    : state.crisisFlags;

  const aFlags = scopedFlags.filter((f) => f.crisisLevel === 'A');
  const bFlags = scopedFlags.filter((f) => f.crisisLevel === 'B' || f.crisisLevel === 'B_declined');

  if (els.crisisACountBadge) {
    els.crisisACountBadge.textContent = `${aFlags.length} 筆`;
  }
  if (els.crisisBCountBadge) {
    els.crisisBCountBadge.textContent = `${bFlags.length} 筆`;
  }

  els.crisisAList.textContent = '';
  if (aFlags.length === 0) {
    const emptyA = document.createElement('p');
    emptyA.className = 'field-hint';
    emptyA.textContent = '本班目前沒有符合篩選條件的 A 級危機標記。';
    els.crisisAList.appendChild(emptyA);
  } else {
    for (const f of aFlags) {
      els.crisisAList.appendChild(createCrisisFlagRow(f, 'red'));
    }
  }

  els.crisisBList.textContent = '';
  if (bFlags.length === 0) {
    const emptyB = document.createElement('p');
    emptyB.className = 'field-hint';
    emptyB.textContent =
      '本班目前沒有符合篩選條件的 B 級／關懷提醒標記（包含關懷詞提醒、點選關懷情緒詞卡、題目他人情境、確認題選不想說／未作答離開）。';
    els.crisisBList.appendChild(emptyB);
  } else {
    for (const f of bFlags) {
      els.crisisBList.appendChild(createCrisisFlagRow(f, 'yellow'));
    }
  }
}

function renderRawSamplesCard() {
  const show = isResearchAdmin() && Boolean(getCurrentClass());
  els.adminRawSamplesCard.classList.toggle('hidden', !show);
  if (!show) {
    setBanner(els.sampleExportResult, 'info', '');
    setBanner(els.samplePurgeResult, 'info', '');
  }
  updatePurgeFormVisibility();
}

function updatePurgeFormVisibility() {
  const reason = els.selectPurgeReason.value;
  const needStudyCode = reason === 'parent_consent_withdrawn';
  els.purgeStudyCodeField.classList.toggle('hidden', !needStudyCode);
  els.inputPurgeStudyCode.required = needStudyCode;
  if (!needStudyCode) {
    els.inputPurgeStudyCode.value = '';
  }
  els.purgeBeforeField.classList.toggle('hidden', needStudyCode);
  if (needStudyCode) {
    els.inputPurgeBefore.value = '';
  }
}

function renderSystemStatusCard() {
  if (!isResearchAdmin() || !state.systemStatus) {
    els.adminSystemStatusCard.classList.add('hidden');
    return;
  }
  els.adminSystemStatusCard.classList.remove('hidden');
  els.sysStatusGrid.textContent = '';

  const s = state.systemStatus;
  const rows = [
    { label: '設定版本（configVersion）', value: s.configVersion || '—' },
    { label: '內容來源（contentOrigin）', value: s.contentOrigin || '—' },
    { label: '模型模式（providerMode）', value: s.providerMode || '—' },
    { label: '自由文字留存', value: s.freeTextRetentionEnabled ? '開啟' : '關閉（預設零原文）' },
    { label: '唯讀安全規則', value: s.safetyRulesLoaded ? '已載入鎖定' : '異常' },
    { label: '目前進行中練習數', value: String(s.activeSessionCount ?? 0) },
  ];

  for (const item of rows) {
    const box = document.createElement('div');
    box.className = 'kv-box';
    const l = document.createElement('div');
    l.className = 'kv-label';
    l.textContent = item.label;
    const v = document.createElement('div');
    v.className = 'kv-value';
    v.textContent = item.value;
    box.appendChild(l);
    box.appendChild(v);
    els.sysStatusGrid.appendChild(box);
  }
}

/* ---------- 教師操作處理 ---------- */

async function resolveCrisisFlag(flagId, crisisResolution, buttonEl) {
  if (!crisisResolution) {
    setBanner(els.globalAlert, 'warn', '請先從下拉選單選擇受控處置代碼再送出。');
    return;
  }

  buttonEl.disabled = true;
  buttonEl.textContent = '送出中…';

  // 嚴禁夾帶自由文字備註，僅送受控代碼 crisisResolution
  const res = await apiRequest(`/api/teacher/crisis-flags/${encodeURIComponent(flagId)}`, {
    method: 'PATCH',
    body: { crisisResolution },
  });

  buttonEl.disabled = false;
  buttonEl.textContent = '送出處置';

  if (!res.ok) {
    if (handleAuthFailure(res)) return;
    setBanner(els.globalAlert, 'danger', res.message);
    return;
  }

  setBanner(
    els.globalAlert,
    'success',
    `已完成標記處置（代碼：${crisisResolution}，稽核編號：${res.data?.auditId || '—'}）。`
  );
  await Promise.all([refreshCrisisFlags(), refreshClasses()]);
}

async function handleSaveClassMode() {
  const cls = getCurrentClass();
  if (!cls) return;
  const classId = getClassId(cls);
  const mode = els.selectClassMode.value;
  const modeLocked = Boolean(cls.modeLocked) || (Number(cls.sessionCount) || 0) > 0;

  const payload = { mode };
  if (modeLocked) {
    if (!isResearchAdmin()) {
      setBanner(els.globalAlert, 'warn', '本班模式已鎖定，僅研究管理員可覆寫。');
      return;
    }
    if (!els.chkForceMode.checked) {
      setBanner(els.globalAlert, 'warn', '請先勾選「強制覆寫已鎖定的班級模式」確認框。');
      return;
    }
    const reason = els.selectChangeReason.value;
    if (!reason) {
      setBanner(els.globalAlert, 'warn', '強制覆寫班級模式必須選擇覆寫原因代碼（changeReasonCode）。');
      els.selectChangeReason.focus();
      return;
    }
    payload.forceModeChange = true;
    payload.changeReasonCode = reason;
  }

  els.btnSaveMode.disabled = true;
  const res = await apiRequest(`/api/teacher/classes/${encodeURIComponent(classId)}`, {
    method: 'PATCH',
    body: payload,
  });
  els.btnSaveMode.disabled = false;

  if (!res.ok) {
    if (handleAuthFailure(res)) return;
    if (res.code === 'CLASS_MODE_LOCKED_AFTER_START') {
      setBanner(els.globalAlert, 'warn', '本班已有首筆練習紀錄，無法以一般權限變更班級模式。');
    } else if (res.code === 'ACTIVE_SESSIONS_EXIST') {
      setBanner(els.globalAlert, 'warn', '本班目前仍有進行中的學生練習，請待練習結算後再覆寫模式。');
    } else {
      setBanner(els.globalAlert, 'danger', res.message);
    }
    return;
  }

  setBanner(els.globalAlert, 'success', `班級模式已更新（稽核編號：${res.data?.auditId || '—'}）。`);
  await refreshClasses();
}

async function handleSaveUnitSettings() {
  const cls = getCurrentClass();
  if (!cls) return;
  const classId = getClassId(cls);

  const checkedRadio = document.querySelector('input[name="activeUnit"]:checked');
  const activeUnit = checkedRadio ? Number(checkedRadio.value) : 1;
  const sessionLimitMinutes = Number.parseInt(els.inputSessionLimit.value, 10);

  if (!Number.isFinite(sessionLimitMinutes) || sessionLimitMinutes < 5 || sessionLimitMinutes > 35) {
    setBanner(els.globalAlert, 'warn', '單次練習限時必須介於 5 到 35 分鐘之間。');
    els.inputSessionLimit.focus();
    return;
  }

  const enabledScenarioIds = Array.from(
    document.querySelectorAll('input[name="enabledScenarioId"]:checked')
  ).map((el) => el.value);

  els.btnSaveUnitSettings.disabled = true;
  const res = await apiRequest(`/api/teacher/classes/${encodeURIComponent(classId)}`, {
    method: 'PATCH',
    body: {
      activeUnit,
      sessionLimitMinutes,
      enabledScenarioIds,
    },
  });
  els.btnSaveUnitSettings.disabled = false;

  if (!res.ok) {
    if (handleAuthFailure(res)) return;
    setBanner(els.globalAlert, 'danger', res.message);
    return;
  }

  setBanner(
    els.globalAlert,
    'success',
    `已更新本週單元（單元 ${activeUnit}）、單次限時（${sessionLimitMinutes} 分鐘）與情境開關（稽核：${res.data?.auditId || '—'}）。`
  );
  await refreshClasses();
}

async function handleClassroomWindow(open) {
  const cls = getCurrentClass();
  if (!cls) return;
  const classId = getClassId(cls);
  const body = { open };

  if (open) {
    const mins = Number.parseInt(els.inputAutoCloseMin.value, 10);
    if (Number.isFinite(mins) && mins >= 5) {
      body.autoCloseAfterMinutes = mins;
    }
  }

  els.btnOpenClassroom.disabled = true;
  els.btnCloseClassroom.disabled = true;

  const res = await apiRequest(
    `/api/teacher/classes/${encodeURIComponent(classId)}/classroom-window`,
    { method: 'POST', body }
  );

  els.btnOpenClassroom.disabled = false;
  els.btnCloseClassroom.disabled = false;

  if (!res.ok) {
    if (handleAuthFailure(res)) return;
    setBanner(els.globalAlert, 'danger', res.message);
    return;
  }

  if (open) {
    setBanner(
      els.globalAlert,
      'success',
      `已開放課堂時段（稽核編號：${res.data?.auditId || '—'}）。`
    );
  } else {
    const closedCount = Number(res.data?.closedActiveSessionCount) || 0;
    setBanner(
      els.globalAlert,
      'info',
      `已關閉課堂時段，並自動結算 ${closedCount} 筆進行中的練習（稽核編號：${res.data?.auditId || '—'}）。`
    );
  }
  await Promise.all([refreshClasses(), refreshCrisisFlags()]);
}

async function handleReissueLoginCode(e) {
  e.preventDefault();
  const cls = getCurrentClass();
  if (!cls) return;
  const classId = getClassId(cls);
  const studyCode = els.inputReissueStudyCode.value.trim();

  if (!studyCode) {
    setBanner(els.globalAlert, 'warn', '請輸入學生的研究代號（studyCode），例如 S601-01。');
    els.inputReissueStudyCode.focus();
    return;
  }

  els.btnReissueSubmit.disabled = true;
  const res = await apiRequest(
    `/api/teacher/classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(studyCode)}/reissue-login-code`,
    { method: 'POST', body: {} }
  );
  els.btnReissueSubmit.disabled = false;

  if (!res.ok) {
    if (handleAuthFailure(res)) return;
    setBanner(els.globalAlert, 'danger', res.message);
    return;
  }

  els.inputReissueStudyCode.value = '';
  // 僅於彈窗單次顯示 newLoginCode，絕不寫入儲存空間或日誌
  openReissueModal(
    res.data?.studyCode || studyCode,
    res.data?.newLoginCode || '',
    res.data?.auditId || ''
  );
}

async function handleResetRateLimits() {
  const cls = getCurrentClass();
  if (!cls) return;
  const classId = getClassId(cls);
  const scope = els.selectResetScope.value || 'class_and_ip';
  const reasonCode = els.selectResetReason.value || 'classroom_typo';

  els.btnResetRateLimits.disabled = true;
  setBanner(els.rateLimitResetResult, 'info', '');

  const res = await apiRequest(
    `/api/teacher/classes/${encodeURIComponent(classId)}/rate-limits/reset`,
    {
      method: 'POST',
      body: { scope, reasonCode },
    }
  );

  els.btnResetRateLimits.disabled = false;

  if (!res.ok) {
    if (handleAuthFailure(res)) return;
    setBanner(els.rateLimitResetResult, 'danger', res.message);
    return;
  }

  const cleared = Number(res.data?.clearedBucketCount) || 0;
  setBanner(
    els.rateLimitResetResult,
    'success',
    `已重設本班學生登入限流（清除 ${cleared} 個限流桶，稽核編號：${res.data?.auditId || '—'}）。`
  );
}

async function handleExportCsv() {
  const cls = getCurrentClass();
  if (!cls) return;
  const classId = getClassId(cls);

  const params = new URLSearchParams();
  params.set('classId', classId);
  if (els.selectExportUnit.value) params.set('unit', els.selectExportUnit.value);
  if (els.inputExportFrom.value) params.set('from', els.inputExportFrom.value);
  if (els.inputExportTo.value) params.set('to', els.inputExportTo.value);

  els.btnExportCsv.disabled = true;
  setBanner(els.exportResult, 'info', '正在準備 51 欄研究紀錄 CSV（含第 51 欄危機觸發來源）…');

  let res;
  try {
    res = await fetch(`/api/teacher/export.csv?${params.toString()}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
  } catch {
    els.btnExportCsv.disabled = false;
    setBanner(els.exportResult, 'danger', '無法連線到伺服器，CSV 下載失敗。');
    return;
  }

  els.btnExportCsv.disabled = false;

  if (!res.ok) {
    let errData = null;
    try {
      errData = await res.json();
    } catch {
      errData = null;
    }
    const errRes = {
      status: res.status,
      code: errData?.error?.code || `HTTP_${res.status}`,
      message: errData?.error?.message || 'CSV 匯出失敗，請確認班級權限或稍後重試。',
    };
    if (handleAuthFailure(errRes)) return;
    setBanner(els.exportResult, 'danger', errRes.message);
    return;
  }

  const csvBytes = await res.arrayBuffer();
  const csvText = new TextDecoder('utf-8').decode(csvBytes);
  const lines = csvText.replace(/^\uFEFF/, '').trim().split(/\r?\n/).filter(Boolean);
  if (lines.length <= 1) {
    setBanner(
      els.exportResult,
      'warn',
      '目前篩選條件下尚無學生練習紀錄（僅含 51 欄表頭）。已取消空白下載。'
    );
    return;
  }

  // 保留後端原始 UTF-8 BOM 位元組（避免 res.text() 依 WHATWG 規格剝除 BOM 導致 Excel 中文亂碼）
  const blob = new Blob([csvBytes], { type: 'text/csv;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `withu-sel-${classId}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);

  setBanner(
    els.exportResult,
    'success',
    `已下載 ${lines.length - 1} 筆研究紀錄（固定 51 欄研究紀錄 CSV，含第 51 欄危機觸發來源）。`
  );
}

function parseSafeDownloadFilename(contentDisposition, fallbackName) {
  if (typeof contentDisposition !== 'string') return fallbackName;
  const match = contentDisposition.match(/filename="?([A-Za-z0-9._-]+)"?/i);
  if (match && match[1] && !match[1].includes('..')) {
    return match[1];
  }
  return fallbackName;
}

async function handleExportRawSamples() {
  if (!isResearchAdmin()) {
    setBanner(els.sampleExportResult, 'danger', '此功能僅限研究管理員（research_admin）使用。');
    return;
  }
  const cls = getCurrentClass();
  if (!cls) return;
  const classId = getClassId(cls);

  const params = new URLSearchParams();
  params.set('classId', classId);
  if (els.selectSampleUnit.value) params.set('unit', els.selectSampleUnit.value);
  if (els.inputSampleFrom.value) params.set('from', els.inputSampleFrom.value);
  if (els.inputSampleTo.value) params.set('to', els.inputSampleTo.value);

  els.btnExportSamples.disabled = true;
  setBanner(els.sampleExportResult, 'info', '正在下載加密編碼樣本（.enc.jsonl）…');

  let res;
  try {
    res = await fetch(`/api/teacher/samples/export.enc.jsonl?${params.toString()}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
  } catch {
    els.btnExportSamples.disabled = false;
    setBanner(els.sampleExportResult, 'danger', '無法連線到伺服器，加密樣本下載失敗。');
    return;
  }

  els.btnExportSamples.disabled = false;

  if (!res.ok) {
    let errData = null;
    try {
      errData = await res.json();
    } catch {
      errData = null;
    }
    const errRes = {
      status: res.status,
      code: errData?.error?.code || `HTTP_${res.status}`,
      message: errData?.error?.message || '加密樣本匯出失敗，請確認研究管理員權限或稍後重試。',
    };
    if (handleAuthFailure(errRes)) return;
    setBanner(els.sampleExportResult, 'danger', errRes.message);
    return;
  }

  const bytes = await res.arrayBuffer();
  const decoded = new TextDecoder('utf-8').decode(bytes);
  const rows = decoded.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  if (rows.length === 0) {
    setBanner(
      els.sampleExportResult,
      'warn',
      '目前篩選條件下共有 0 筆加密編碼樣本（可能未啟用研究模式或無符合條件之樣本）。已取消空白下載。'
    );
    return;
  }

  const todayTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const filename = parseSafeDownloadFilename(
    res.headers.get('Content-Disposition'),
    `withu-sel-samples-${classId}-${todayTag}.enc.jsonl`
  );
  const blob = new Blob([bytes], { type: 'application/x-ndjson;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);

  setBanner(
    els.sampleExportResult,
    'success',
    `已下載 ${rows.length} 筆加密編碼樣本（${filename}）。提醒：此檔案僅供離線私鑰解密，伺服器不存私鑰。`
  );
}

async function handlePurgeRawSamples(e) {
  e.preventDefault();
  if (!isResearchAdmin()) {
    setBanner(els.samplePurgeResult, 'danger', '此功能僅限研究管理員（research_admin）使用。');
    return;
  }
  const cls = getCurrentClass();
  if (!cls) return;
  const classId = getClassId(cls);

  const reasonCode = els.selectPurgeReason.value;
  if (!RAW_SAMPLE_PURGE_REASONS.includes(reasonCode)) {
    setBanner(els.samplePurgeResult, 'warn', '請先選擇受控銷毀原因代碼。');
    els.selectPurgeReason.focus();
    return;
  }

  const studyCode = els.inputPurgeStudyCode.value.trim();
  if (reasonCode === 'parent_consent_withdrawn' && !studyCode) {
    setBanner(els.samplePurgeResult, 'warn', '選擇「家長撤回同意」時，必須填寫學生研究代號（studyCode）。');
    els.inputPurgeStudyCode.focus();
    return;
  }

  const confirmCode = els.inputPurgeConfirm.value.trim();
  if (confirmCode !== RAW_SAMPLE_PURGE_CONFIRM_CODE) {
    setBanner(els.samplePurgeResult, 'warn', `請完整輸入確認碼 ${RAW_SAMPLE_PURGE_CONFIRM_CODE} 以防止誤刪。`);
    els.inputPurgeConfirm.focus();
    return;
  }

  const body = {
    classId,
    reasonCode,
    confirmCode: RAW_SAMPLE_PURGE_CONFIRM_CODE,
  };
  if (reasonCode === 'parent_consent_withdrawn') {
    body.studyCode = studyCode;
  } else if (els.inputPurgeBefore.value) {
    const parsedDate = new Date(els.inputPurgeBefore.value);
    if (!Number.isNaN(parsedDate.getTime())) {
      body.beforeIso = parsedDate.toISOString();
    }
  }

  els.btnPurgeSamples.disabled = true;
  setBanner(els.samplePurgeResult, 'info', '正在覆寫並銷毀伺服器端加密樣本…');

  const res = await apiRequest('/api/teacher/samples/purge', {
    method: 'POST',
    body,
  });

  els.btnPurgeSamples.disabled = false;

  if (!res.ok) {
    if (handleAuthFailure(res)) return;
    setBanner(els.samplePurgeResult, 'danger', res.message);
    return;
  }

  els.inputPurgeConfirm.value = '';
  els.inputPurgeStudyCode.value = '';
  els.inputPurgeBefore.value = '';

  const purgedCount = Number(res.data?.purgedCount ?? res.data?.deletedCount ?? 0);
  const consentNote =
    reasonCode === 'parent_consent_withdrawn'
      ? `，並已將學生 ${studyCode} 的抽樣同意標記重設為 0（停止抽樣）`
      : '';
  setBanner(
    els.samplePurgeResult,
    'success',
    `已銷毀 ${purgedCount} 筆加密樣本（原因：${reasonCode}${consentNote}，稽核編號：${res.data?.auditId || '—'}）。`
  );
}

/* ---------- 事件綁定 ---------- */

els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const teacherId = els.inputTeacherId.value.trim();
  const token = els.inputTeacherToken.value.trim();

  if (!teacherId || !token) {
    setBanner(els.loginAlert, 'warn', '請輸入完整的教師編號與權杖。');
    return;
  }

  els.btnTeacherLogin.disabled = true;
  els.btnTeacherLogin.textContent = '登入中…';
  setBanner(els.loginAlert, 'info', '');

  const res = await apiRequest('/api/teacher/auth/login', {
    method: 'POST',
    body: { teacherId, token },
  });

  els.btnTeacherLogin.disabled = false;
  els.btnTeacherLogin.textContent = '登入教師控制台';

  if (!res.ok) {
    if (res.code === 'RATE_LIMITED') {
      startLoginCountdown(res.retryAfter || 60);
      return;
    }
    setBanner(els.loginAlert, 'danger', res.message || '教師編號或權杖錯誤。');
    return;
  }

  stopRetryCountdown();
  els.inputTeacherToken.value = '';
  state.teacher = res.data?.teacher || {
    teacherId,
    role: 'class_teacher',
    allowedClassIds: [],
  };
  await bootTeacherApp();
});

els.btnTeacherLogout.addEventListener('click', async () => {
  await apiRequest('/api/teacher/auth/logout', { method: 'POST', body: {} });
  state.teacher = null;
  state.classes = [];
  state.crisisFlags = [];
  state.systemStatus = null;
  wipeReissueModal();
  showView('login');
  setBanner(els.loginAlert, 'info', '您已安全登出教師控制台。');
});

els.selectClass.addEventListener('change', () => {
  state.selectedClassId = els.selectClass.value;
  setBanner(els.rateLimitResetResult, 'info', '');
  setBanner(els.exportResult, 'info', '');
  setBanner(els.sampleExportResult, 'info', '');
  setBanner(els.samplePurgeResult, 'info', '');
  renderSelectedClassControls();
  renderCrisisLists();
  renderRawSamplesCard();
});

for (const radio of document.querySelectorAll('input[name="activeUnit"]')) {
  radio.addEventListener('change', () => {
    const cls = getCurrentClass();
    renderScenarioCheckboxes(Number(radio.value), getClassEnabledScenarioIds(cls, Number(radio.value)));
  });
}

els.btnScenariosSelectAll.addEventListener('click', () => {
  for (const cb of els.scenarioCheckboxGrid.querySelectorAll('input[name="enabledScenarioId"]')) {
    cb.checked = true;
  }
});

els.btnScenariosSelectDefault.addEventListener('click', () => {
  for (const cb of els.scenarioCheckboxGrid.querySelectorAll('input[name="enabledScenarioId"]')) {
    cb.checked = cb.dataset.defaultEnabled !== 'false';
  }
});

els.selectPurgeReason.addEventListener('change', updatePurgeFormVisibility);
els.btnExportSamples.addEventListener('click', handleExportRawSamples);
els.samplePurgeForm.addEventListener('submit', handlePurgeRawSamples);

els.btnRefreshAll.addEventListener('click', async () => {
  setBanner(els.globalAlert, 'info', '');
  await Promise.all([refreshClasses(), refreshCrisisFlags(), loadSystemStatus()]);
  renderSystemStatusCard();
});

els.btnRefreshCrisis.addEventListener('click', () => refreshCrisisFlags());
els.btnRefreshCrisisTop.addEventListener('click', () => refreshCrisisFlags());
els.selectCrisisStatusFilter.addEventListener('change', () => refreshCrisisFlags());

els.btnOpenClassroom.addEventListener('click', () => handleClassroomWindow(true));
els.btnCloseClassroom.addEventListener('click', () => {
  els.closeWindowModal.classList.remove('hidden');
});
els.btnCancelCloseWindow.addEventListener('click', () => {
  els.closeWindowModal.classList.add('hidden');
});
els.btnConfirmCloseWindow.addEventListener('click', async () => {
  els.closeWindowModal.classList.add('hidden');
  await handleClassroomWindow(false);
});

els.btnSaveMode.addEventListener('click', handleSaveClassMode);
els.btnSaveUnitSettings.addEventListener('click', handleSaveUnitSettings);
els.reissueForm.addEventListener('submit', handleReissueLoginCode);
els.btnResetRateLimits.addEventListener('click', handleResetRateLimits);
els.btnExportCsv.addEventListener('click', handleExportCsv);

els.btnPrintReissue.addEventListener('click', () => {
  window.print();
});

els.btnCloseReissueModal.addEventListener('click', () => {
  wipeReissueModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!els.reissueModal.classList.contains('hidden')) {
      wipeReissueModal();
    }
    if (!els.closeWindowModal.classList.contains('hidden')) {
      els.closeWindowModal.classList.add('hidden');
    }
  }
});

bootTeacherApp();
