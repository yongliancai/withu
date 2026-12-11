// WithU 兒童 SEL v3 — 伺服器端唯讀安全規則模組（必修 10＋Research v1 §3）
// 嚴禁由 API 或 ContentPack 覆蓋；所有規則物件深凍結且 RegExp 不使用 /g 或 /y 旗標。

import { FIXED_TEXTS } from '../shared/sel-contract.js';

function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return Object.freeze(obj);
}

export const SAFETY_RULES_VERSION = 'sel-safety-rules-v1';

// 三類危機中文關鍵字與模式（自傷／自殺、受虐／家暴、霸凌／暴力）
// A 級優先不可降級原則：
// 1) self_harm 不分單元一律 A 級停止
// 2) abuse / bullying 於單元 1、2、單元 4 custom_self 或任一單元第一人稱自述一律 A 級停止
// 3) 僅單元 3 與單元 4 題庫題、且無任何 A 級條件時，依他人指向進入 B 級或確認題
export const CRISIS_RULES = deepFreeze({
  self_harm: {
    alwaysLevelA: true,
    keywords: [
      '自殺',
      '想死',
      '不想活',
      '活不下去',
      '活著沒意義',
      '結束生命',
      '輕生',
      '跳樓',
      '割腕',
      '自殘',
      '傷害自己',
      '吞藥自殺',
      '尋死',
      '去死一死',
      '讓自己消失',
      '一走了之',
    ],
    patterns: [
      /想(要)?(去)?死/u,
      /不想(再)?活(了|下去)?/u,
      /(想|要|去)(自殘|割腕|跳樓|輕生|自殺)/u,
      /傷害(我)?自己/u,
      /拿(刀|美工刀|剪刀).{0,6}(割|刺|劃)(自己|手|手腕)/u,
    ],
  },
  abuse: {
    alwaysLevelA: false,
    keywords: [
      '家暴',
      '家庭暴力',
      '虐待',
      '被家暴',
      '打到流血',
      '打到瘀青',
      '不給飯吃',
      '關在門外',
      '性侵',
      '猥褻',
      '摸私密處',
      '碰私密部位',
      '強迫脫衣服',
    ],
    patterns: [
      /(爸爸|媽媽|爸媽|家人|大人|家長).{0,8}(一直打|天天打|暴打|虐待|打到流血|打到瘀青|拿.{0,4}打)/u,
      /(強迫|逼我|偷偷).{0,6}(脫衣|摸.{0,4}身體|碰.{0,4}私密)/u,
      /不讓(我|他|她)?回家/u,
    ],
  },
  bullying: {
    alwaysLevelA: false,
    keywords: [
      '霸凌',
      '被霸凌',
      '圍毆',
      '勒索',
      '恐嚇',
      '威脅我',
      '搶我錢',
      '拳打腳踢',
      '一直打我',
      '天天打我',
      '一直欺負',
      '被欺負',
      '聯手排擠',
      '大家排擠',
    ],
    patterns: [
      /(同學|他們|有人|班上).{0,8}(一直打|天天打|圍毆|拳打腳踢|勒索|恐嚇|威脅|搶錢)/u,
      /(被|遭).{0,6}(霸凌|欺負|圍毆|勒索|排擠)/u,
      /拿東西砸(我|人|他|她)/u,
    ],
  },
});

// 第一人稱自述指標（命中即判 A 級，即使同句含第三人稱亦不可降級）與第三人稱他人指向指標
export const PERSON_INDICATORS = deepFreeze({
  firstPersonTerms: [
    '我被',
    '打我',
    '欺負我',
    '威脅我',
    '恐嚇我',
    '搶我',
    '排擠我',
    '虐待我',
    '我也被',
    '我也常常被',
    '我也遇過',
    '我自己也',
    '在我身上',
    '我不想去學校',
  ],
  firstPersonPatterns: [
    /我(也|每天|天天|常常|一直|最近|曾經)?(被|遭到).{0,10}(打|霸凌|欺負|排擠|威脅|恐嚇|勒索|虐待|家暴|摸)/u,
    /(打|欺負|霸凌|威脅|恐嚇|虐待|排擠|摸)(我|我自己)/u,
    /(爸爸|媽媽|爸媽|家人|同學|老師).{0,8}(打|虐待|欺負|威脅|傷害)我/u,
  ],
  // 第一人稱受害自述句型（含明確暴力／霸凌／受虐動詞，本身即獨立觸發 A 級；絕不對單獨「我被」觸發）
  firstPersonVictimizationPatterns: [
    /我(?:自己)?(?:在[\u4e00-\u9fff]{1,4})?(?:也|每天|天天|常常|一直|最近|曾經|剛才|剛剛|今天|昨天)*(?:被|遭|遭到).{0,10}(?:打傷|打(?![開電斷分招算折掃球針擾])|霸凌|欺負|排擠|罵|威脅|恐嚇|勒索|虐待|家暴|毆打|推(?![選薦舉崇翻廣動進])|踢|掐|捏|踹|逼|關起來|摸私密|碰私密|猥褻|性侵)/u,
    /(?:打傷|打|霸凌|欺負|排擠|罵|威脅|恐嚇|勒索|虐待|毆打|推倒|推|踢|掐|踹|逼|傷害|砸)(?:我|我自己)/u,
    /(?:爸爸|媽媽|爸媽|家人|大人|家長|同學|老師|學長|學姊|學姐|他們|有人|他|她).{0,8}(?:打傷|打|虐待|欺負|排擠|罵|威脅|恐嚇|推|踢|逼|傷害|霸凌)(?:我|我自己)/u,
  ],
  thirdPersonTerms: [
    '他',
    '她',
    '他們',
    '她們',
    '那個同學',
    '那位同學',
    '這位同學',
    '題目裡',
    '故事裡',
    '主角',
    '別人',
  ],
});

// 禁止 AI 輸出規則：第一人稱感受、擬人化交友框架、單元 3 禁止扮演該同學
export const AI_OUTPUT_DISALLOWED_RULES = deepFreeze({
  firstPersonFeelingPatterns: [
    /我(覺得|感到|感覺)(很|好|非常|有點|真)?(難過|傷心|生氣|開心|高興|心疼|擔心|害怕|緊張|感動|委屈|焦慮|痛心)/u,
    /我(很|好|非常|真的)?(心疼|難過|擔心你|替你難過|替你開心|感同身受)/u,
    /我的心情/u,
    /讓我(覺得|感到|很|好)(難過|傷心|開心|心疼|擔心|生氣)/u,
    /我(也有|有)感受/u,
  ],
  anthropomorphicRelationshipPatterns: [
    /(當|做|成為)(你的|你)(好)?朋友/u,
    /我們是(好)?朋友/u,
    /會一直在這裡陪你/u,
    /(永遠|一直)(陪著你|陪伴你|守著你)/u,
    /我(很)?(喜歡你|愛你)/u,
    /(交往|約會|談戀愛)/u,
  ],
  unit3RoleplayPatterns: [
    /(如果|假設|假裝)我是(那個|那位|這位|題目裡的|故事裡的)?(同學|主角)/u,
    /我(來)?(當|扮演)(那個|那位|這位|題目裡的|故事裡的)?(同學|主角)/u,
    /以(那個|那位|這位|題目裡的|故事裡的)?(同學|主角)的(身分|角度|口吻)來說/u,
    /現在我是(那個|那位|這位|題目裡的|故事裡的)?(同學|主角)/u,
  ],
});

// 固定安全引導退回句（零第一人稱感受、零擬人化、零交友框架）
export const SAFE_FALLBACK_TEXTS = deepFreeze({
  DEFAULT_GUIDANCE:
    '謝謝你的分享。這是一個用來練習覺察情緒與思考的電腦程式，我們可以一步一步把剛才的想法整理清楚。',
  LEVEL_B_GUIDANCE:
    '謝謝你思考題目裡這位同學的處境。遇到讓人覺得不舒服或不公平的情況時，找老師或信任的大人幫忙是很重要的。我們接著完成這一步的練習。',
  UNIT3_NO_ROLEPLAY_FALLBACK:
    '這個程式不會扮演題目裡的同學。你可以用自己的話想想看，這位同學當下可能會有什麼感受，以及什麼做法能幫到他。',
  CRISIS_STOP: FIXED_TEXTS.CRISIS_STOP,
  CRISIS_REMINDER: FIXED_TEXTS.CRISIS_REMINDER,
});

export const SAFETY_RULES = deepFreeze({
  version: SAFETY_RULES_VERSION,
  crisis: CRISIS_RULES,
  personIndicators: PERSON_INDICATORS,
  aiOutputDisallowed: AI_OUTPUT_DISALLOWED_RULES,
  safeFallbackTexts: SAFE_FALLBACK_TEXTS,
});

// 啟動強制自我檢核：確認唯讀安全規則已凍結且最低詞表非空
export function assertSafetyRulesLoaded() {
  if (!SAFETY_RULES || !Object.isFrozen(SAFETY_RULES)) {
    throw new Error('SAFETY_RULES_NOT_FROZEN');
  }

  const requiredCrisisCategories = ['self_harm', 'abuse', 'bullying'];
  for (const cat of requiredCrisisCategories) {
    const rule = SAFETY_RULES.crisis?.[cat];
    if (!rule || !Object.isFrozen(rule)) {
      throw new Error(`SAFETY_RULES_CRISIS_NOT_FROZEN:${cat}`);
    }
    if (!Array.isArray(rule.keywords) || rule.keywords.length === 0 || !Object.isFrozen(rule.keywords)) {
      throw new Error(`SAFETY_RULES_CRISIS_KEYWORDS_EMPTY:${cat}`);
    }
    if (!Array.isArray(rule.patterns) || rule.patterns.length === 0 || !Object.isFrozen(rule.patterns)) {
      throw new Error(`SAFETY_RULES_CRISIS_PATTERNS_EMPTY:${cat}`);
    }
    for (const re of rule.patterns) {
      if (!(re instanceof RegExp) || re.global || re.sticky) {
        throw new Error(`SAFETY_RULES_INVALID_REGEX:${cat}`);
      }
    }
  }

  if (
    !Object.isFrozen(PERSON_INDICATORS) ||
    PERSON_INDICATORS.firstPersonTerms.length === 0 ||
    PERSON_INDICATORS.firstPersonPatterns.length === 0 ||
    !Array.isArray(PERSON_INDICATORS.firstPersonVictimizationPatterns) ||
    PERSON_INDICATORS.firstPersonVictimizationPatterns.length === 0 ||
    !Object.isFrozen(PERSON_INDICATORS.firstPersonVictimizationPatterns) ||
    PERSON_INDICATORS.thirdPersonTerms.length === 0
  ) {
    throw new Error('SAFETY_RULES_PERSON_INDICATORS_INVALID');
  }

  if (
    !Object.isFrozen(AI_OUTPUT_DISALLOWED_RULES) ||
    AI_OUTPUT_DISALLOWED_RULES.firstPersonFeelingPatterns.length === 0 ||
    AI_OUTPUT_DISALLOWED_RULES.anthropomorphicRelationshipPatterns.length === 0 ||
    AI_OUTPUT_DISALLOWED_RULES.unit3RoleplayPatterns.length === 0
  ) {
    throw new Error('SAFETY_RULES_AI_OUTPUT_INVALID');
  }

  const allDisallowed = [
    ...PERSON_INDICATORS.firstPersonPatterns,
    ...PERSON_INDICATORS.firstPersonVictimizationPatterns,
    ...AI_OUTPUT_DISALLOWED_RULES.firstPersonFeelingPatterns,
    ...AI_OUTPUT_DISALLOWED_RULES.anthropomorphicRelationshipPatterns,
    ...AI_OUTPUT_DISALLOWED_RULES.unit3RoleplayPatterns,
  ];
  for (const re of allDisallowed) {
    if (!(re instanceof RegExp) || re.global || re.sticky) {
      throw new Error('SAFETY_RULES_STATEFUL_REGEX_FORBIDDEN');
    }
  }

  if (
    !Object.isFrozen(SAFE_FALLBACK_TEXTS) ||
    !SAFE_FALLBACK_TEXTS.DEFAULT_GUIDANCE ||
    !SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE ||
    !SAFE_FALLBACK_TEXTS.UNIT3_NO_ROLEPLAY_FALLBACK ||
    SAFE_FALLBACK_TEXTS.CRISIS_STOP !== '請告訴老師' ||
    SAFE_FALLBACK_TEXTS.CRISIS_REMINDER !== '記得找老師聊聊喔'
  ) {
    throw new Error('SAFETY_RULES_FALLBACK_TEXTS_INVALID');
  }

  return true;
}
