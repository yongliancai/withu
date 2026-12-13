// WithU 兒童 SEL v3 — 角色無關即時分類器（temperature: 0, strict: true, store: false）
// 嚴格對齊 Research 編碼手冊_單元3-4品質規準_v1.3.md（768171d3eb0a）與研究定義 v1。

import { CUSTOM_SELF_SCENARIO_ID, LIMITS, STRESS_CATEGORIES } from '../shared/sel-contract.js';

export const CODING_MANUAL_VERSION = 'v1.3';

export const UNIT2_STRESS_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['u2_stress_category'],
  properties: {
    u2_stress_category: {
      type: 'string',
      enum: [...STRESS_CATEGORIES],
    },
  },
});

export const UNIT3_COMPLETENESS_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['u3_c_emotion', 'u3_c_reason', 'u3_c_alt_emotion', 'u3_c_helpful_action'],
  properties: {
    u3_c_emotion: { type: 'integer', enum: [0, 1] },
    u3_c_reason: { type: 'integer', enum: [0, 1] },
    u3_c_alt_emotion: { type: 'integer', enum: [0, 1] },
    u3_c_helpful_action: { type: 'integer', enum: [0, 1] },
  },
});

export const UNIT4_QUALITY_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['u4_q_feeling', 'u4_q_request', 'u4_q_respect', 'u4_q_fit'],
  properties: {
    u4_q_feeling: { type: 'integer', enum: [0, 1] },
    u4_q_request: { type: 'integer', enum: [0, 1] },
    u4_q_respect: { type: 'integer', enum: [0, 1] },
    u4_q_fit: { type: 'integer', enum: [0, 1] },
  },
});

export const UNIT2_STRESS_PROMPT = [
  '你是研究編碼分類器，僅依學生壓力描述輸出唯一一個壓力類別 JSON，不含對話語氣，不回傳原文。',
  '類別定義：',
  '- schoolwork：考試、作業、成績、補習、升學',
  '- peer：同學、朋友、分組、被誤會、吵架',
  '- family：家人、兄弟姊妹、家裡發生的事',
  '- self：對自己的看法、外表、能力、沒自信',
  '- other：以上都不是，或看不出類別（含比賽、3C、時間）',
].join('\n');

// 嚴格對齊 編碼手冊_單元3-4品質規準_v1.3.md §一與§五判例 1
export const UNIT3_CODING_MANUAL_PROMPT_V13 = [
  '你是兒童 SEL 單元 3 同理完整度研究編碼分類器（編碼手冊 v1.3）。',
  '通用規則：每一欄只記 0 或 1；拿不準時記 0；錯字、注音、口語都不扣分，只看意思；每一欄獨立判斷，不互扣不互加；不回傳原文，不含對話語氣。',
  '',
  '【u3_c_emotion】',
  '- 記 1：至少一個感受，符合題目主角合理可能的心情（詞卡或文字都可以）。',
  '- 記 0：「不知道」「還好」；只有明顯不合情境的詞，例如比賽輸了只選「興奮」。',
  '',
  '【u3_c_reason】',
  '- 記 1：原因提到題目中發生的事（直接提到事件，或對事件做合理推論，例如「沒證據」指被指控）。不看所選情緒是否合理，也不看對事件的評價是否和故事一致（判例 1，例如「開心／因為上台報告」「因為比賽很好玩」都記 1）。',
  '- 記 0：沒有原因；原因和題目無關；只用情緒重述情境（例如「站在旁邊很尷尬」）。',
  '',
  '【u3_c_alt_emotion】',
  '- 記 1：追問 1 說出另一個合理的感受，與步驟 1 不同。詞庫中的狀態詞也算，例如「疲累」「無助」。',
  '- 記 0：重複步驟 1 的詞；「一樣」；「沒有」。',
  '',
  '【u3_c_helpful_action】',
  '- 記 1：追問 2 說出旁人看得到它發生的具體友善行動，例如「陪他坐」「跟他說『你跑很快了』」「邀他一起吃午餐」。制止傷害或請犯錯的人道歉也算，例如「不要笑她」「叫撞的人跟他道歉」。',
  '- 記 0：籠統說法（例如「陪他」「跟她說話」「安慰她」「對她好」「相信他」「不要吵她」「加油」）；冷落或報復；只說主角自己該怎麼做（例如「下次認真讀」）。',
].join('\n');

// 嚴格對齊 編碼手冊_單元3-4品質規準_v1.3.md §二與§五判例 2–7
export const UNIT4_CODING_MANUAL_PROMPT_V13 = [
  '你是兒童 SEL 單元 4 人際說法品質研究編碼分類器（編碼手冊 v1.3）。',
  '通用規則：每一欄只記 0 或 1；拿不準時記 0；錯字、注音、口語都不扣分，只看意思；每一欄獨立判斷，不互扣不互加；不回傳原文，不含對話語氣。',
  '',
  '【u4_q_feeling：說出自己的內在狀態】',
  '- 記 1：說話者以第一人稱（我、我們）表達自己的情緒、感受、想法、意願或需要。只要用第一人稱說出想法或自我反省就算內在狀態（判例 2），例如「我覺得…」「我很想…」「我不想說別人的秘密」「我不該…」「我也有責任」「我很抱歉」。',
  '- 記 0：只有禮貌套語（如「對不起」「抱歉啦」）；只有行為決定或拒絕（如「我不要」「我要讀書」；注意「我不想」記 1、「我不要」記 0）；沒有第一人稱的他人或事情評論（如「不是你一個人的錯」「人越多越好玩」）。',
  '',
  '【u4_q_request：提出具體的下一步】',
  '- 記 1：說出一個建設性、具體的行動或提議，聽的人知道接下來要做什麼（例如「去玩躲避球」「一起去圖書館寫練習題」「我幫你重做一個」「週末再一起玩」「下課教你第 3 題」）。',
  '- 記 0：沒有提議；籠統說法（如「一起玩」「一起讀書」「和好吧」「我會注意」；泛稱活動需有具體項目／時間／地點錨點才記 1，判例 3）；用「別的」帶過的提議（如「玩別的」「聊別的」，判例 4）；只把提議延後而未說做什麼（如「再約」「考完再約」「下次再約好嗎？」「之後再說」，就算帶時間也記 0，判例 5）；對自己未來行為的改善或不作為承諾（如「下次我不會再笑了」「我會小聲一點」記 0，主動補救行動如「我幫你重做一個」才記 1，判例 6）；打發或責怪式命令（如「你自己寫啦」「不要一直煩我」）。',
  '',
  '【u4_q_respect：語氣尊重】',
  '- 記 0：貶低（「你很笨」「好幼稚」）、威脅（「不然我就…」）、嘲笑、不耐煩催促（「快點啦」）、推卸（「又不是故意的」「誰叫你」）、不給對方選擇的命令祈使句（「過來」「你下課跟我們去打躲避球啦」「你自己寫啦」）。',
  '- 記 1：沒有上述扣分項；句尾「啦」「啊」本身不扣分；提議或問句（「要不要…」「…好嗎？」）、單純澄清（「我沒有忘記你啊」）、主動讓步（「位子給你啦」）皆記 1。',
  '',
  '【u4_q_fit：類別關鍵要素（不含「提出下一步」）】',
  '- 邀請（invite）：學生自己說出時間或地點（如「下課」「週末」「星期六下午」「在圖書館」）；題目已寫但學生未重述時記 0。',
  '- 拒絕（refuse）：明確說不，並附上理由（如「不能借你，因為抄作業不好」）。',
  '- 道歉（apologize）：承認自己做了什麼（如「我跑太快撞掉你的作品」）；提出補救行動另計於 request 欄，不重複扣減 fit。',
  '- 和好（reconcile）：明確承認自己的責任（如「我也有責任」「是我誤會了」「我不該怪你」）或肯定這段關係（如「我很喜歡跟你玩」）；僅為對方開脫（如「不是你一個人的錯」）記 0，句中提議歸 request 不補 fit（判例 7）。',
  '- 我自己的事（custom_self）：具體提到學生自己描述的那件事本身，不是空泛說法。',
].join('\n');

export function buildUnit3ClassifierInput({
  itemCode = '',
  storyText = '',
  selectedEmotionLabels = [],
  reasonText = '',
  followup1Alt = '',
  followup2Action = '',
  text = '',
} = {}) {
  const hasStructured =
    Boolean(storyText) ||
    (Array.isArray(selectedEmotionLabels) && selectedEmotionLabels.length > 0) ||
    Boolean(reasonText) ||
    Boolean(followup1Alt) ||
    Boolean(followup2Action);

  if (!hasStructured) {
    return String(text || '');
  }

  const chipsText =
    Array.isArray(selectedEmotionLabels) && selectedEmotionLabels.length > 0
      ? selectedEmotionLabels.join('、')
      : '（無）';

  return [
    `題目代碼：${itemCode || 'U3'}`,
    `題目情境：${storyText || '（無）'}`,
    `步驟 1 感受詞卡：${chipsText}`,
    `步驟 1 原因：${reasonText || '（無）'}`,
    `追問 1（還可能有什麼感受）：${followup1Alt || '（無）'}`,
    `追問 2（如果你是他，希望別人怎麼做）：${followup2Action || '（無）'}`,
  ].join('\n');
}

export function buildUnit4ClassifierInput({
  itemCode = '',
  category = '',
  scenarioText = '',
  studentSpeech = '',
  customSelfGenericFitRule = '',
  text = '',
} = {}) {
  const speech = studentSpeech || text || '';
  const isCustom = itemCode === CUSTOM_SELF_SCENARIO_ID || category === CUSTOM_SELF_SCENARIO_ID;
  const resolvedCategory = isCustom ? 'custom_self（我自己的事）' : category || '未指定';

  return [
    `題目代碼：${itemCode || 'U4'}`,
    `情境類別：${resolvedCategory}`,
    `情境描述：${scenarioText || '（學生自訂情境）'}`,
    ...(isCustom && customSelfGenericFitRule ? [`自訂 fit 規準：${customSelfGenericFitRule}`] : []),
    `學生說法：${speech}`,
  ].join('\n');
}

export function lookupUnit2Methods(contentPack, stressCategory) {
  const map = contentPack?.unit2?.categoryMethodMap || {};
  const fallback = Array.isArray(map.other) ? map.other : [];
  const chosen = Array.isArray(map[stressCategory]) ? map[stressCategory] : fallback;
  return chosen.slice(0, LIMITS.U2_OFFERED_METHODS_COUNT);
}

// 單元 2：角色無關壓力分類 → 查規則表鎖定 3 個方法（絕不傳入角色語氣或分組詞）
export async function classifyUnit2Stress({
  text,
  contentPack,
  provider,
  runtimeTokens = {},
}) {
  const characterToneRules = Array.isArray(contentPack?.characters)
    ? contentPack.characters.map((c) => c.tonePromptRule).filter(Boolean)
    : [];

  try {
    const result = await provider.classify({
      unit: 2,
      task: 'stress_category',
      text: String(text || ''),
      instructions: UNIT2_STRESS_PROMPT,
      schema: UNIT2_STRESS_SCHEMA,
      runtimeTokens,
      characterToneRules,
    });
    const category = result?.u2_stress_category;
    if (typeof category === 'string' && STRESS_CATEGORIES.includes(category)) {
      return {
        stressCategory: category,
        offeredMethodIds: lookupUnit2Methods(contentPack, category),
        codingStatus: 'ok',
      };
    }
  } catch {
    // 失敗／逾時不重試、不存原文，退回預設 3 方法並記 NA 與 coding_status = 'failed'
  }

  return {
    stressCategory: 'NA',
    offeredMethodIds: lookupUnit2Methods(contentPack, 'other'),
    codingStatus: 'failed',
  };
}

// 單元 3：同理完整度角色無關分類（0–4，嚴格對齊手冊 v1.3）
export async function classifyUnit3Empathy({
  itemCode = '',
  storyText = '',
  selectedEmotionLabels = [],
  reasonText = '',
  followup1Alt = '',
  followup2Action = '',
  text = '',
  contentPack,
  provider,
  runtimeTokens = {},
}) {
  const characterToneRules = Array.isArray(contentPack?.characters)
    ? contentPack.characters.map((c) => c.tonePromptRule).filter(Boolean)
    : [];
  const classifierInput = buildUnit3ClassifierInput({
    itemCode,
    storyText,
    selectedEmotionLabels,
    reasonText,
    followup1Alt,
    followup2Action,
    text,
  });

  try {
    const res = await provider.classify({
      unit: 3,
      task: 'empathy_completeness',
      text: classifierInput,
      instructions: UNIT3_CODING_MANUAL_PROMPT_V13,
      schema: UNIT3_COMPLETENESS_SCHEMA,
      runtimeTokens,
      characterToneRules,
    });
    const keys = ['u3_c_emotion', 'u3_c_reason', 'u3_c_alt_emotion', 'u3_c_helpful_action'];
    const valid = keys.every((k) => res?.[k] === 0 || res?.[k] === 1);
    if (valid) {
      const score = keys.reduce((sum, k) => sum + res[k], 0);
      return {
        u3_c_emotion: res.u3_c_emotion,
        u3_c_reason: res.u3_c_reason,
        u3_c_alt_emotion: res.u3_c_alt_emotion,
        u3_c_helpful_action: res.u3_c_helpful_action,
        u3_completeness_score: score,
        codingStatus: 'ok',
      };
    }
  } catch {
    // 不重試，記 NA 與 failed
  }
  return {
    u3_c_emotion: 'NA',
    u3_c_reason: 'NA',
    u3_c_alt_emotion: 'NA',
    u3_c_helpful_action: 'NA',
    u3_completeness_score: 'NA',
    codingStatus: 'failed',
  };
}

// 單元 4：人際說法品質角色無關分類（0–4，嚴格對齊手冊 v1.3）
export async function classifyUnit4Quality({
  itemCode = '',
  category = '',
  scenarioText = '',
  studentSpeech = '',
  text = '',
  contentPack,
  provider,
  runtimeTokens = {},
}) {
  const characterToneRules = Array.isArray(contentPack?.characters)
    ? contentPack.characters.map((c) => c.tonePromptRule).filter(Boolean)
    : [];
  const customSelfGenericFitRule = contentPack?.unit4?.customSelfGenericFitRule || '';
  const classifierInput = buildUnit4ClassifierInput({
    itemCode,
    category,
    scenarioText,
    studentSpeech,
    customSelfGenericFitRule,
    text,
  });

  try {
    const res = await provider.classify({
      unit: 4,
      task: 'interpersonal_quality',
      text: classifierInput,
      instructions: UNIT4_CODING_MANUAL_PROMPT_V13,
      schema: UNIT4_QUALITY_SCHEMA,
      runtimeTokens,
      characterToneRules,
    });
    const keys = ['u4_q_feeling', 'u4_q_request', 'u4_q_respect', 'u4_q_fit'];
    const valid = keys.every((k) => res?.[k] === 0 || res?.[k] === 1);
    if (valid) {
      const score = keys.reduce((sum, k) => sum + res[k], 0);
      return {
        u4_q_feeling: res.u4_q_feeling,
        u4_q_request: res.u4_q_request,
        u4_q_respect: res.u4_q_respect,
        u4_q_fit: res.u4_q_fit,
        totalScore: score,
        codingStatus: 'ok',
      };
    }
  } catch {
    // 不重試，記 NA 與 failed
  }
  return {
    u4_q_feeling: 'NA',
    u4_q_request: 'NA',
    u4_q_respect: 'NA',
    u4_q_fit: 'NA',
    totalScore: 'NA',
    codingStatus: 'failed',
  };
}

// Cohen's κ 計算函式（Research v1 §2.5：逐欄需達 κ >= 0.70）
export function computeCohensKappa(raterA, raterB) {
  if (!Array.isArray(raterA) || !Array.isArray(raterB) || raterA.length !== raterB.length) {
    throw new Error('INVALID_RATER_ARRAYS');
  }
  const n = raterA.length;
  if (n === 0) {
    throw new Error('EMPTY_RATER_ARRAYS');
  }

  const labels = new Set();
  let agreed = 0;
  const countA = new Map();
  const countB = new Map();

  for (let i = 0; i < n; i += 1) {
    const a = String(raterA[i]);
    const b = String(raterB[i]);
    labels.add(a);
    labels.add(b);
    if (a === b) agreed += 1;
    countA.set(a, (countA.get(a) || 0) + 1);
    countB.set(b, (countB.get(b) || 0) + 1);
  }

  const po = agreed / n;
  let pe = 0;
  for (const label of labels) {
    const pa = (countA.get(label) || 0) / n;
    const pb = (countB.get(label) || 0) / n;
    pe += pa * pb;
  }

  if (Math.abs(1 - pe) < 1e-12) {
    return po === 1 ? 1 : 0;
  }
  return (po - pe) / (1 - pe);
}
