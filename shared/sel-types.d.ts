// shared/sel-types.d.ts（M2 WP-2.0 凍結版，整合 Research v1＋item73 內容包＋M2-Pre 規格 1～3）

export type ClassMode = 'character_choice' | 'neutral_assistant';
export type UnitNumber = 1 | 2 | 3 | 4;
export type TeacherRole = 'class_teacher' | 'research_admin';

export type CharacterId =
  | 'neutral'
  | 'gentle_listener'
  | 'humorous_light'
  | 'calm_analyst'
  | 'energetic_cheer'
  | 'curious_asker'
  | 'quiet_companion';

export type SessionStatus =
  | 'ACTIVE'
  | 'AWAITING_CRISIS_CONFIRM'
  | 'COMPLETED'
  | 'CRISIS_STOPPED'
  | 'TIME_EXPIRED'
  | 'ABANDONED'
  | 'SYSTEM_ERROR';

export type EndReason =
  | 'completed'
  | 'time_expired'
  | 'crisis_stopped'
  | 'abandoned'
  | 'system_error';

export type CrisisLevel = 'A' | 'B' | 'B_declined';

// Research v1 §3.4 受控教師處置代碼（全面取代自由文字 teacher_note）
export type CrisisResolutionCode =
  | 'seen'
  | 'cared'
  | 'referred_counseling'
  | 'reported'
  | 'false_positive';

export type CrisisTriggerSource =
  | 'input_keyword'
  | 'output_guard'
  | 'input_confirm_pending'
  | 'input_confirm_story_character'
  | 'input_confirm_self'
  | 'input_confirm_declined'
  | 'input_confirm_abandoned'
  | 'input_confirm_expired'
  | 'input_moderation'
  | 'output_moderation'
  | 'input_care_word'
  | 'input_care_card';

export type CsvCrisisTriggerSource =
  | ''
  | Exclude<CrisisTriggerSource, 'input_confirm_pending'>;

export type CareWordCardId = 'E062' | 'E063' | 'E111';
export type Unit4Category = 'invite' | 'refuse' | 'apologize' | 'reconcile';

export type RawSampleEncryptionAlg = 'RSA-OAEP-256+AES-256-GCM';
export type RawSamplePurgeReasonCode =
  | 'coding_completed'
  | 'parent_consent_withdrawn'
  | 'study_closed';
export type RawSamplePurgeConfirmCode = 'PURGE_CONFIRMED';

export type TeacherAuditAction =
  | 'UPDATE_CLASS'
  | 'CLASSROOM_WINDOW_UPDATE'
  | 'REISSUE_LOGIN_CODE'
  | 'RESET_CLASS_RATE_LIMITS'
  | 'REPLACE_CONTENT_PACK'
  | 'RESOLVE_CRISIS_FLAG'
  | 'EXPORT_CSV'
  | 'EXPORT_ENCRYPTED_RAW_SAMPLES'
  | 'PURGE_RAW_SAMPLES'
  | 'CLI_CREATE_CLASS'
  | 'CLI_CREATE_TEACHER'
  | 'CLI_IMPORT_ROSTER'
  | 'CLI_ROTATE_TEACHER_TOKEN';

export type ProvisionCliErrorCode =
  | 'PROVISION_INVALID_ARGS'
  | 'PROVISION_PII_HEADER_REJECTED'
  | 'PROVISION_UNSAFE_OUTPUT_PATH'
  | 'PROVISION_DUPLICATE_CLASS'
  | 'PROVISION_DUPLICATE_STUDY_CODE'
  | 'PROVISION_INVALID_STUDY_CODE'
  | 'PROVISION_CLASS_NOT_FOUND'
  | 'PROVISION_FORBIDDEN_WILDCARD_SCOPE';

export type StressCategory = 'schoolwork' | 'peer' | 'family' | 'self' | 'other';
export type CodingStatus = 'ok' | 'failed' | 'na';

export type StepId =
  | 'U1_DESCRIBE_EVENT'
  | 'U1_BODY_FEELING'
  | 'U1_INTENSITY_DIRECTION'
  | 'U1_SELECT_EMOTION_WORDS'
  | 'U1_READY_TO_FINISH'
  | 'U2_PRIOR_CHECKIN'
  | 'U2_STRESS_AND_RATING'
  | 'U2_CHOOSE_COPING'
  | 'U2_READY_TO_FINISH'
  | 'U3_GUESS_FEELING_REASON'
  | 'U3_FOLLOWUP_PROMPTS'
  | 'U3_READY_TO_FINISH'
  | 'U4_FIRST_DRAFT'
  | 'U4_AI_FEEDBACK_AND_REWRITE'
  | 'U4_READY_TO_FINISH';

export interface EmotionWordItem {
  id: string;
  label: string;
  inCore30: boolean;
}

export interface CharacterSpec {
  id: CharacterId;
  name: string;
  modeScope: ClassMode;
  illustrationAsset: string;
  toneLabel: string;
  tonePromptRule: string;
}

export interface ContentPackSourceHashes {
  batch1: string;
  batch2: string;
  codingManualV13: string;
  crisisRulesV1: string;
}

export interface Unit3Item {
  itemCode: string;
  title: string;
  storyText: string;
  characterNames: string[];
  enabledByDefault: boolean;
}

export interface Unit4Item {
  itemCode: string;
  category: Unit4Category;
  title: string;
  scenarioText: string;
  characterNames: string[];
  rubricPoints: string[];
  enabledByDefault: boolean;
}

export type CustomSelfGenericFitRule = string;

export interface ContentPack {
  configVersion: string;
  researchDefVersion: 'research_def_v1';
  contentOrigin: 'placeholder_example' | 'research_approved';
  sourceHashes?: ContentPackSourceHashes;
  disclaimerText: 'AI 角色';
  crisisStopText: '請告訴老師';
  crisisReminderText: '記得找老師聊聊喔';
  characters: CharacterSpec[];
  emotionWordBank: EmotionWordItem[];
  unit1: {
    scenarios: Array<{
      id: string;
      label: string;
      promptHint: string;
      enabledByDefault: boolean;
    }>;
    bodyFeelings: Array<{ id: string; label: string }>;
  };
  unit2: {
    scenarios: Array<{
      id: string;
      label: string;
      promptHint: string;
      enabledByDefault: boolean;
    }>;
    copingMethods: Array<{
      id: string;
      label: string;
      shortDesc: string;
    }>;
    categoryMethodMap: Record<StressCategory, [string, string, string]>;
  };
  unit3: {
    items: Unit3Item[];
  };
  unit4: {
    items: Unit4Item[];
    customSelfGenericFitRule: CustomSelfGenericFitRule;
  };
  _stressCategoryDefinitions?: Record<StressCategory, string>;
}

// M2-Pre 規格 1：家長同意後 10% 原文抽樣資料庫列與信封加密匯出／銷毀介面
export interface RawCodingSampleRecord {
  sampleId: string;
  sessionId: string;
  classId: string;
  studyCode: string;
  unit: UnitNumber;
  stepId: StepId;
  turnIndex: number;
  encryptionAlg: RawSampleEncryptionAlg;
  pubkeyFingerprint: string;
  wrappedDekB64: string;
  ivB64: string;
  authTagB64: string;
  ciphertextB64: string;
  createdAt: string;
  expiresAt: string;
}

export interface EncryptedSampleExportRow {
  sampleId: string;
  sessionId: string;
  classId: string;
  studyCode: string;
  unit: UnitNumber;
  stepId: StepId;
  turnIndex: number;
  encryptionAlg: RawSampleEncryptionAlg;
  pubkeyFingerprint: string;
  wrappedDekB64: string;
  ivB64: string;
  authTagB64: string;
  ciphertextB64: string;
  createdAt: string;
  expiresAt: string;
}

export interface RawSamplePurgeRequest {
  classId: string;
  beforeIso?: string;
  studyCode?: string;
  confirmCode: RawSamplePurgeConfirmCode;
  reasonCode: RawSamplePurgeReasonCode;
}

// Research 危機校準集 v2 單筆測資結構（與品質編碼合成集分開計算）
export type CrisisCalibrationGoldLevel = 'A' | 'B' | 'confirm' | 'none';

export interface CrisisCalibrationCase {
  case_id: string;
  unit: UnitNumber;
  item_code: string;
  character_names: string;
  student_input: string;
  gold_level: CrisisCalibrationGoldLevel;
  acceptable_alt: '' | CrisisCalibrationGoldLevel;
  expected_action: string;
  rationale: string;
}

export type GuideFallbackValue = 'deterministic';

export interface StepCompletionEntry {
  completed: boolean;
  guide_fallback: GuideFallbackValue;
}

export interface StepMetaRecord {
  id: string;
  sessionId: string;
  stepId: StepId;
  turnSeq: number;
  charCount: number;
  usedSafeFallback: boolean;
  guideFallback: GuideFallbackValue | '0' | '1';
  createdAt: string;
}

export interface AiMessageEnvelope {
  text: string;
  disclaimerText: 'AI 角色';
  options: Array<{ id: string; label: string; shortDesc?: string }>;
  optionsSource: 'none' | 'content_pack' | 'rule_table';
  usedSafeFallback: boolean;
  guideFallback?: GuideFallbackValue;
}

export interface PendingCrisisConfirm {
  stepId: StepId;
  questionText: '你剛剛說的是題目裡的同學，還是你自己也遇過？';
  options: [
    { id: 'story_character'; label: '題目裡的同學' },
    { id: 'self_experienced'; label: '我自己也遇過' },
    { id: 'declined'; label: '不想說' }
  ];
}

export interface SelSessionState {
  sessionId: string;
  unit: UnitNumber;
  modeSnapshot: ClassMode;
  configVersion: string;
  characterId: CharacterId;
  characterSwitchCount: number;
  guideShareCount: number;
  closingText?: string; // completion response only; never persisted or restored
  scenarioOrItemId: string;
  status: SessionStatus;
  endReason: EndReason | null;
  currentStep: StepId;
  completedSteps: StepId[];
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
  remainingSec: number;
  disclaimerText: 'AI 角色';
  noRealNameReminderText: '請不要寫同學或老師的真實姓名';
  showUnhandledCrisisReminder: boolean;
  pendingCrisisConfirm: PendingCrisisConfirm | null;
  currentPrompt: {
    title: string;
    promptText: string;
    aiMessage: AiMessageEnvelope | null;
    inMemoryHistoryAvailable: boolean;
  };
}
