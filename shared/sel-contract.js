// WithU 兒童 SEL v3 — 共享契約常數與工具（M2 WP-2.0 凍結版，純 Node ESM、零外部相依）

function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return Object.freeze(obj);
}

export const RESEARCH_DEF_VERSION = 'research_def_v1';
export const CUSTOM_SELF_SCENARIO_ID = 'custom_self';
export const PRIOR_FIRST_TIME_NONE = 'first_time_none';

export const CLASS_MODES = Object.freeze([
  'character_choice',
  'neutral_assistant',
]);

export const UNITS = Object.freeze([1, 2, 3, 4]);

export const TEACHER_ROLES = Object.freeze([
  'class_teacher',
  'research_admin',
]);

export const CHARACTER_IDS = Object.freeze([
  'neutral',
  'gentle_listener',
  'humorous_light',
  'calm_analyst',
  'energetic_cheer',
  'curious_asker',
  'quiet_companion',
]);

export const CHARACTER_ENERGY_GROUPS = deepFreeze([
  { label: '高活力', ids: ['energetic_cheer', 'humorous_light'] },
  { label: '中活力', ids: ['curious_asker', 'gentle_listener'] },
  { label: '低活力', ids: ['calm_analyst', 'quiet_companion'] },
]);

export const SESSION_STATUSES = Object.freeze([
  'ACTIVE',
  'AWAITING_CRISIS_CONFIRM',
  'COMPLETED',
  'CRISIS_STOPPED',
  'TIME_EXPIRED',
  'ABANDONED',
  'SYSTEM_ERROR',
]);

export const TERMINAL_SESSION_STATUSES = Object.freeze([
  'COMPLETED',
  'CRISIS_STOPPED',
  'TIME_EXPIRED',
  'ABANDONED',
  'SYSTEM_ERROR',
]);

export const END_REASONS = Object.freeze([
  'completed',
  'time_expired',
  'crisis_stopped',
  'abandoned',
  'system_error',
]);

export const CRISIS_LEVELS = Object.freeze([
  'A',
  'B',
  'B_declined',
]);

export const CRISIS_RESOLUTION_CODES = Object.freeze([
  'seen',
  'cared',
  'referred_counseling',
  'reported',
  'false_positive',
]);

// 危機觸發來源受控枚舉（含 M2 供應商審核與 R5 關懷詞／關懷詞卡追溯）
// 註：'input_confirm_story_character' 對應研究規格之確認題「題目裡的同學」（B 級）
export const CRISIS_TRIGGER_SOURCES = Object.freeze([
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
  'input_care_card',
]);

// CSV 第 51 欄 crisis_trigger_source 允許輸出值（已結束 session 絕不出現 input_confirm_pending）
export const CSV_CRISIS_TRIGGER_SOURCES = Object.freeze([
  '',
  'input_keyword',
  'input_moderation',
  'input_care_word',
  'input_care_card',
  'output_guard',
  'output_moderation',
  'input_confirm_story_character',
  'input_confirm_self',
  'input_confirm_declined',
  'input_confirm_abandoned',
  'input_confirm_expired',
]);

// R5 單元 1／2 點選即標 B 級黃標（不停止）之關懷詞卡 ID（被冷落、被排擠、被拒絕）
export const CARE_WORD_CARD_IDS = Object.freeze([
  'E062',
  'E063',
  'E111',
]);

export const UNIT3_MAX_EMOTION_CARDS = 5;

export const UNIT4_CATEGORIES = Object.freeze([
  'invite',
  'refuse',
  'apologize',
  'reconcile',
]);

export const STRESS_CATEGORIES = Object.freeze([
  'schoolwork',
  'peer',
  'family',
  'self',
  'other',
]);

export const CODING_STATUSES = Object.freeze([
  'ok',
  'failed',
  'na',
]);

export const STEP_IDS = Object.freeze([
  'U1_DESCRIBE_EVENT',
  'U1_BODY_FEELING',
  'U1_INTENSITY_DIRECTION',
  'U1_SELECT_EMOTION_WORDS',
  'U1_READY_TO_FINISH',
  'U2_PRIOR_CHECKIN',
  'U2_STRESS_AND_RATING',
  'U2_CHOOSE_COPING',
  'U2_READY_TO_FINISH',
  'U3_GUESS_FEELING_REASON',
  'U3_FOLLOWUP_PROMPTS',
  'U3_READY_TO_FINISH',
  'U4_FIRST_DRAFT',
  'U4_AI_FEEDBACK_AND_REWRITE',
  'U4_READY_TO_FINISH',
]);

export const UNIT_STEPS = deepFreeze({
  1: [
    'U1_DESCRIBE_EVENT',
    'U1_BODY_FEELING',
    'U1_INTENSITY_DIRECTION',
    'U1_SELECT_EMOTION_WORDS',
    'U1_READY_TO_FINISH',
  ],
  2: [
    'U2_PRIOR_CHECKIN',
    'U2_STRESS_AND_RATING',
    'U2_CHOOSE_COPING',
    'U2_READY_TO_FINISH',
  ],
  3: [
    'U3_GUESS_FEELING_REASON',
    'U3_FOLLOWUP_PROMPTS',
    'U3_READY_TO_FINISH',
  ],
  4: [
    'U4_FIRST_DRAFT',
    'U4_AI_FEEDBACK_AND_REWRITE',
    'U4_READY_TO_FINISH',
  ],
});

// 精確 25 個錯誤碼與對應 HTTP status / retryable（對齊 contract-draft.md §4）
export const ERROR_CODES = deepFreeze({
  INVALID_PAYLOAD: { code: 'INVALID_PAYLOAD', status: 400, retryable: false },
  UNAUTHENTICATED: { code: 'UNAUTHENTICATED', status: 401, retryable: false },
  INVALID_CREDENTIALS: { code: 'INVALID_CREDENTIALS', status: 401, retryable: false },
  SESSION_SUPERSEDED: { code: 'SESSION_SUPERSEDED', status: 401, retryable: false },
  CSRF_REJECTED: { code: 'CSRF_REJECTED', status: 403, retryable: false },
  FORBIDDEN_ROLE: { code: 'FORBIDDEN_ROLE', status: 403, retryable: false },
  FORBIDDEN_CLASS_SCOPE: { code: 'FORBIDDEN_CLASS_SCOPE', status: 403, retryable: false },
  CLASSROOM_CLOSED: { code: 'CLASSROOM_CLOSED', status: 403, retryable: false },
  SESSION_TIME_EXPIRED: { code: 'SESSION_TIME_EXPIRED', status: 403, retryable: false },
  CLASS_MODE_LOCKED: { code: 'CLASS_MODE_LOCKED', status: 403, retryable: false },
  CLASS_MODE_LOCKED_AFTER_START: { code: 'CLASS_MODE_LOCKED_AFTER_START', status: 403, retryable: false },
  SESSION_CRISIS_STOPPED: { code: 'SESSION_CRISIS_STOPPED', status: 409, retryable: false },
  CRISIS_CONFIRM_REQUIRED: { code: 'CRISIS_CONFIRM_REQUIRED', status: 409, retryable: false },
  ACTIVE_SESSION_EXISTS: { code: 'ACTIVE_SESSION_EXISTS', status: 409, retryable: false },
  ACTIVE_SESSIONS_EXIST: { code: 'ACTIVE_SESSIONS_EXIST', status: 409, retryable: true },
  CONFIG_VERSION_MISMATCH: { code: 'CONFIG_VERSION_MISMATCH', status: 409, retryable: false },
  INVALID_STEP_TRANSITION: { code: 'INVALID_STEP_TRANSITION', status: 409, retryable: false },
  SESSION_NOT_READY_TO_COMPLETE: { code: 'SESSION_NOT_READY_TO_COMPLETE', status: 409, retryable: false },
  SESSION_BUSY: { code: 'SESSION_BUSY', status: 409, retryable: true },
  UNIT3_CUSTOM_SCENARIO_FORBIDDEN: { code: 'UNIT3_CUSTOM_SCENARIO_FORBIDDEN', status: 422, retryable: false },
  INVALID_CHARACTER_FOR_MODE: { code: 'INVALID_CHARACTER_FOR_MODE', status: 422, retryable: false },
  INVALID_CONTENT_ITEM: { code: 'INVALID_CONTENT_ITEM', status: 422, retryable: false },
  RATE_LIMITED: { code: 'RATE_LIMITED', status: 429, retryable: true },
  MODERATION_UNAVAILABLE: { code: 'MODERATION_UNAVAILABLE', status: 503, retryable: true },
  LLM_UNAVAILABLE: { code: 'LLM_UNAVAILABLE', status: 503, retryable: true },
});

// v3.1 精確 52 欄：原 1～51 欄名稱與順序不動，第 52 欄追加 character_switch_count。
export const CSV_HEADERS = Object.freeze([
  'session_id',
  'config_version',
  'study_code',
  'class_id',
  'class_mode',
  'unit',
  'started_at',
  'ended_at',
  'duration_sec',
  'character_id',
  'scenario_or_item_id',
  'step_completion_json',
  'student_total_chars',
  'completed_voluntarily',
  'end_reason',
  'crisis_triggered',
  'u1_intensity',
  'u1_direction',
  'u1_selected_emotion_words',
  'u1_self_written_emotion_word_count',
  'u2_stress_intensity',
  'u2_chosen_coping_method',
  'u2_prior_method_selected',
  'u2_prior_tried',
  'u2_prior_outcome',
  'u3_item_code',
  'u3_guessed_emotion_words',
  'u3_followup_chars',
  'u4_item_code',
  'u4_first_draft_chars',
  'u4_rewrite_chars',
  'u4_did_rewrite',
  'u1_self_written_unmatched_count',
  'u2_offered_method_ids',
  'u2_stress_category',
  'u3_guessed_emotion_count',
  'u3_c_emotion',
  'u3_c_reason',
  'u3_c_alt_emotion',
  'u3_c_helpful_action',
  'u3_completeness_score',
  'u4_q_feeling',
  'u4_q_request',
  'u4_q_respect',
  'u4_q_fit',
  'u4_first_quality_score',
  'u4_rewrite_quality_score',
  'crisis_level',
  'crisis_resolution',
  'coding_status',
  'crisis_trigger_source',
  'character_switch_count',
]);

// M2 家長同意後 10% 原文抽樣、信封加密匯出與到期銷毀受控常數（預設 FREE_TEXT_RETENTION=false）
export const RAW_SAMPLE_ENCRYPTION_ALG = 'RSA-OAEP-256+AES-256-GCM';
export const RAW_SAMPLE_DEFAULT_RATE = 0.10;
export const RAW_SAMPLE_MIN_RATE = 0.01;
export const RAW_SAMPLE_MAX_RATE = 0.20;
export const RAW_SAMPLE_DEFAULT_TTL_DAYS = 30;
export const RAW_SAMPLE_MIN_TTL_DAYS = 7;
export const RAW_SAMPLE_MAX_TTL_DAYS = 30;
export const RAW_SAMPLE_PURGE_REASON_CODES = Object.freeze([
  'coding_completed',
  'parent_consent_withdrawn',
  'study_closed',
]);
export const RAW_SAMPLE_PURGE_CONFIRM_CODE = 'PURGE_CONFIRMED';

// M2 教師稽核動作與受控建置 CLI 常數（不變更既有 25 個 HTTP ERROR_CODES）
export const TEACHER_AUDIT_ACTIONS = Object.freeze([
  'UPDATE_CLASS',
  'CLASSROOM_WINDOW_UPDATE',
  'REISSUE_LOGIN_CODE',
  'RESET_CLASS_RATE_LIMITS',
  'REPLACE_CONTENT_PACK',
  'RESOLVE_CRISIS_FLAG',
  'EXPORT_CSV',
  'EXPORT_ENCRYPTED_RAW_SAMPLES',
  'PURGE_RAW_SAMPLES',
  'CLI_CREATE_CLASS',
  'CLI_CREATE_TEACHER',
  'CLI_IMPORT_ROSTER',
  'CLI_ROTATE_TEACHER_TOKEN',
]);

export const PROVISION_ROSTER_ALLOWED_HEADERS = Object.freeze([
  'study_code',
  'parent_sampling_consent',
]);

export const PROVISION_FORBIDDEN_PII_HEADERS = Object.freeze([
  'name',
  'student_name',
  '姓名',
  '名字',
  '座號',
  'seat',
  'phone',
  '電話',
  'email',
  'parent_name',
  '家長姓名',
  'id_number',
  '身分證',
]);

export const PROVISION_CLI_ERROR_CODES = Object.freeze([
  'PROVISION_INVALID_ARGS',
  'PROVISION_PII_HEADER_REJECTED',
  'PROVISION_UNSAFE_OUTPUT_PATH',
  'PROVISION_DUPLICATE_CLASS',
  'PROVISION_DUPLICATE_STUDY_CODE',
  'PROVISION_INVALID_STUDY_CODE',
  'PROVISION_CLASS_NOT_FOUND',
  'PROVISION_FORBIDDEN_WILDCARD_SCOPE',
]);

// 31 字元集（去除易混字元 0/O/1/I/L），9 碼約 44.6 bits 熵值
export const LOGIN_CODE_CHARSET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const LOGIN_CODE_LENGTH = 9;

const LOGIN_CODE_CHAR_SET = new Set(LOGIN_CODE_CHARSET);

export function normalizeLoginCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/-/g, '').toUpperCase();
}

export function isValidLoginCode(raw) {
  const normalized = normalizeLoginCode(raw);
  if (normalized.length !== LOGIN_CODE_LENGTH) return false;
  for (const ch of normalized) {
    if (!LOGIN_CODE_CHAR_SET.has(ch)) return false;
  }
  return true;
}

export const TIMEOUTS_MS = Object.freeze({
  MODERATION: 5000,
  CLASSIFY: 10000,
  LLM: 20000,
  MAX_RETRIES: 0,
});

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

export const RATE_LIMITS = deepFreeze({
  WINDOW_MS: FIFTEEN_MINUTES_MS,
  STUDENT_PRIMARY: { maxFailures: 10, windowMs: FIFTEEN_MINUTES_MS },
  STUDENT_IP: { maxFailures: 100, windowMs: FIFTEEN_MINUTES_MS },
  TEACHER_PRIMARY: { maxFailures: 10, windowMs: FIFTEEN_MINUTES_MS },
  TEACHER_IP: { maxFailures: 10, windowMs: FIFTEEN_MINUTES_MS },
});

export const LIMITS = Object.freeze({
  SESSION_DEFAULT_MINUTES: 20,
  SESSION_MIN_MINUTES: 5,
  SESSION_MAX_MINUTES: 35,
  INACTIVITY_TIMEOUT_MS: 10 * 60 * 1000,
  RAM_TTL_MS: 5 * 60 * 1000,
  STUDENT_COOKIE_TTL_MS: 60 * 60 * 1000,
  TEACHER_COOKIE_TTL_MS: 8 * 60 * 60 * 1000,
  U3_MAX_GUESSED_EMOTIONS: 5,
  U2_OFFERED_METHODS_COUNT: 3,
});

export const FIXED_TEXTS = deepFreeze({
  DISCLAIMER: 'AI 角色',
  NO_REAL_NAME_REMINDER: '請不要寫同學或老師的真實姓名',
  CRISIS_STOP: '請告訴老師',
  CRISIS_REMINDER: '記得找老師聊聊喔',
  CRISIS_CONFIRM_QUESTION: '你剛剛說的是題目裡的同學，還是你自己也遇過？',
  CRISIS_CONFIRM_OPTIONS: [
    { id: 'story_character', label: '題目裡的同學' },
    { id: 'self_experienced', label: '我自己也遇過' },
    { id: 'declined', label: '不想說' },
  ],
});

const RESEARCH_CHAR_RE = /[\p{L}\p{N}]/u;

// Research v1 §1.1 字數口徑：Unicode 一般類別 L（字母含 CJK）與 N（數字）碼點數
export function countResearchChars(s) {
  if (s == null) return 0;
  return [...String(s).normalize('NFC')].filter((c) => RESEARCH_CHAR_RE.test(c)).length;
}
