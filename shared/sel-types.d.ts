// shared/sel-types.d.ts（M0 裁決 A 鎖定版，整合 Research v1）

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
  | 'input_confirm_expired';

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

export interface ContentPack {
  configVersion: string;
  researchDefVersion: 'research_def_v1';
  contentOrigin: 'placeholder_example' | 'research_approved';
  disclaimerText: '這是電腦程式，不是人';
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
    items: Array<{
      itemCode: string;
      title: string;
      storyText: string;
      characterNames: string[];
      enabledByDefault: boolean;
    }>;
  };
  unit4: {
    items: Array<{
      itemCode: string;
      category: 'invite' | 'refuse' | 'apologize' | 'reconcile';
      title: string;
      scenarioText: string;
      characterNames: string[];
      rubricPoints: string[];
      enabledByDefault: boolean;
    }>;
    customSelfGenericFitRule: string;
  };
}

export interface AiMessageEnvelope {
  text: string;
  disclaimerText: '這是電腦程式，不是人';
  options: Array<{ id: string; label: string; shortDesc?: string }>;
  optionsSource: 'none' | 'content_pack' | 'rule_table';
  usedSafeFallback: boolean;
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
  scenarioOrItemId: string;
  status: SessionStatus;
  endReason: EndReason | null;
  currentStep: StepId;
  completedSteps: StepId[];
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
  remainingSec: number;
  disclaimerText: '這是電腦程式，不是人';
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
