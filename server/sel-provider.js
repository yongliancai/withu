// WithU 兒童 SEL v3 — Provider Adapter、本機去識別遮蔽與全 4 類對外呼叫 Payload 防火牆（必修 2、14＋Research v1 §6）
// 嚴禁讀取 .env* 或真實 API Key；M1 預設強制 StubProviderAdapter，OpenAiProviderAdapter 僅供 mock 單元測試。

import {
  CHARACTER_IDS,
  STRESS_CATEGORIES,
  TIMEOUTS_MS,
  normalizeLoginCode,
} from '../shared/sel-contract.js';
import { SelError } from './sel-config.js';

const FORBIDDEN_GROUP_WORDS = Object.freeze([
  'character_choice',
  'neutral_assistant',
  '實驗組',
  '對照組',
  'experimental_group',
  'control_group',
  'research_group',
]);

const EXPERIMENTAL_CHARACTER_IDS = Object.freeze(
  CHARACTER_IDS.filter((id) => id !== 'neutral')
);

const FORBIDDEN_RESPONSE_KEYS = new Set([
  'safety_identifier',
  'metadata',
  'user',
  'previous_response_id',
]);

const GENERATE_CACHE_KEY_RE =
  /^sel_u[1-4]_[a-z0-9_]+_(neutral|gentle_listener|humorous_light|calm_analyst|energetic_cheer|curious_asker|quiet_companion)_v[0-9]+$/;
const CLASSIFY_CACHE_KEY_RE = /^sel_classify_u[2-4]_[a-z0-9_]+_v[0-9]+$/;

const COMMON_SURNAMES =
  '陳林黃張李王吳劉蔡楊許鄭謝郭洪曾邱廖賴徐周葉蘇莊江呂何羅高蕭潘朱簡鍾彭游詹胡施沈余趙盧梁顏柯孫魏翁戴范宋方鄧杜傅侯曹薛丁卓阮馬董溫唐藍石蔣古紀姚連馮歐程湯田康姜白汪鄒尤巫鐘黎涂龔嚴韓袁金童陸夏柳邵';

// 排除常見動詞／虛詞，避免誤把動詞吃進人名
const NON_NAME_CHARS =
  '吵說打在去來很都也就把被讓跟和的了嗎呢啊不沒要會想看給寫做玩吃哭笑跑走站坐問答拿放偷搶罵踢推拉撞摔忘記怕氣愛恨幫教學考念讀畫唱跳球課飯錢水書筆桌椅門窗路家班組隊事話人們裡上下前後左右中外內邊旁時天年月日點分秒個位隻張本件條塊顆台座間校國市區縣鄉鎮村里鄰街巷弄號樓室是與對叫有聽像因為所以但是如果可以真常';

const TEACHER_NAME_RE = new RegExp(`([${COMMON_SURNAMES}]|[A-Za-z])老師`, 'gu');
const SCHOOL_NAME_RE =
  /(?:(?![在到去的從把跟和回於進離讀念是我他她這那])[\u4e00-\u9fff○〇]){1,8}(?:國民小學|國民中學|附小|附中|國小|國中|小學|中學)/gu;
const PHONE_RE = /(?:\+?886[-\s]?9\d{2}[-\s]?\d{3}[-\s]?\d{3}|09\d{2}[-\s]?\d{3}[-\s]?\d{3}|0[2-8][-\s]?\d{6,8})/gu;
const TW_ID_RE = /\b[A-Za-z][1289]\d{8}\b/gu;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu;
const ADDRESS_RE =
  /(?:[台臺]?[北中南東高桃竹苗彰投雲嘉屏宜花澎金馬][縣市])(?:[\u4e00-\u9fff]{1,4}[區鄉鎮市])?(?:[\u4e00-\u9fff0-9]{1,12}(?:路|街|大道|巷|弄|號|樓))+/gu;

const NAME_AFTER_BOUNDARY_RE = new RegExp(
  `(^|[\\s，。！？、,.:;「」『』()（）]|跟|和|與|找|被|對|給|叫|問|幫|讓|把|像|是|有|看|聽)([${COMMON_SURNAMES}])([^\\s，。！？、,.:;「」『』()（）\\[\\]A-Za-z0-9${NON_NAME_CHARS}]{1,2})`,
  'gu'
);

const NON_NAME_BIGRAMS = new Set([
  '開心',
  '高興',
  '安心',
  '平靜',
  '緊張',
  '擔心',
  '害怕',
  '生氣',
  '難過',
  '傷心',
  '委屈',
  '失望',
  '孤單',
  '無助',
  '疲累',
  '無聊',
  '壓力',
  '作業',
  '考試',
  '成績',
  '分組',
  '比賽',
  '朋友',
  '同學',
  '老師',
  '學校',
  '教室',
  '操場',
  '今天',
  '明天',
  '昨天',
  '自己',
  '大家',
  '我們',
  '方法',
  '呼吸',
  '散步',
  '故事',
  '題目',
  '白紙',
  '高分',
  '金錢',
  '電腦',
  '程式',
]);

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 本機強制去識別遮蔽（Research v1 §6：寧多遮不漏遮）
export function maskSensitiveText(rawText, runtimeTokens = {}) {
  if (rawText === null || rawText === undefined) return '';
  let masked = String(rawText);

  // 1. 遮蔽當次研究代號、登入碼、班級與系統識別 → [代號]
  const codeCandidates = [];
  const tokenFields = [
    runtimeTokens.studyCode,
    runtimeTokens.loginCode,
    runtimeTokens.loginCode ? normalizeLoginCode(runtimeTokens.loginCode) : null,
    runtimeTokens.classCode,
    runtimeTokens.className,
    runtimeTokens.studentId,
    runtimeTokens.classId,
    runtimeTokens.sessionId,
    runtimeTokens.teacherId,
  ];
  for (const val of tokenFields) {
    if (typeof val === 'string' && val.trim().length >= 2) {
      codeCandidates.push(val.trim());
    }
  }
  codeCandidates.sort((a, b) => b.length - a.length);
  for (const tok of codeCandidates) {
    masked = masked.replace(new RegExp(escapeRegExp(tok), 'gi'), '[代號]');
  }

  // 2. 電話、身分證、Email、地址 → [個資]
  masked = masked.replace(EMAIL_RE, '[個資]');
  masked = masked.replace(TW_ID_RE, '[個資]');
  masked = masked.replace(PHONE_RE, '[個資]');
  masked = masked.replace(ADDRESS_RE, '[個資]');

  // 3. X老師 → [老師]（先於學校名稱，避免被學校名稱吞食）
  masked = masked.replace(TEACHER_NAME_RE, '[老師]');

  // 4. 學校名稱（…國小、…國中）→ [學校]
  masked = masked.replace(SCHOOL_NAME_RE, '[學校]');

  // 5. 常見姓氏開頭 2~3 字人名 → [同學]
  masked = masked.replace(NAME_AFTER_BOUNDARY_RE, (full, prefix, surname, given) => {
    const candidate = `${surname}${given}`;
    if (NON_NAME_BIGRAMS.has(candidate)) return full;
    if (candidate.includes('老') || candidate.includes('師')) return full;
    return `${prefix}[同學]`;
  });

  return masked;
}

function collectAllKeys(obj, keys = new Set()) {
  if (!obj || typeof obj !== 'object') return keys;
  if (Array.isArray(obj)) {
    for (const item of obj) collectAllKeys(item, keys);
    return keys;
  }
  for (const [k, v] of Object.entries(obj)) {
    keys.add(k);
    collectAllKeys(v, keys);
  }
  return keys;
}

// 全 4 類對外呼叫 Payload 防火牆（生成、分類、輸入審核、輸出審核）
export function assertSanitizedOutboundCall(kind, payload, runtimeTokens = {}, options = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new SelError('LLM_UNAVAILABLE', '安全防火牆阻斷了不合法的對外請求。');
  }

  const serialized = JSON.stringify(payload);
  const serializedLower = serialized.toLowerCase();

  // 1. 全 4 類皆嚴禁研究分組字樣
  for (const forbiddenWord of FORBIDDEN_GROUP_WORDS) {
    if (serializedLower.includes(forbiddenWord.toLowerCase())) {
      throw new SelError('LLM_UNAVAILABLE', '安全防火牆偵測到禁止外送的研究分組字樣。');
    }
  }

  // 2. 全 4 類皆嚴禁任何學生／班級／教師／會話識別值
  const idValues = [
    runtimeTokens.studyCode,
    runtimeTokens.loginCode,
    runtimeTokens.loginCode ? normalizeLoginCode(runtimeTokens.loginCode) : null,
    runtimeTokens.studentId,
    runtimeTokens.classId,
    runtimeTokens.classCode,
    runtimeTokens.className,
    runtimeTokens.sessionId,
    runtimeTokens.teacherId,
  ].filter((v) => typeof v === 'string' && v.trim().length >= 2);

  for (const val of idValues) {
    if (serializedLower.includes(val.trim().toLowerCase())) {
      throw new SelError('LLM_UNAVAILABLE', '安全防火牆偵測到禁止外送的識別資訊。');
    }
  }

  // 3. 依呼叫種類檢查必要與禁止欄位
  if (kind === 'generate' || kind === 'classify') {
    if (payload.store !== false) {
      throw new SelError('LLM_UNAVAILABLE', '對外生成或分類呼叫必須設定 store: false。');
    }
    const allKeys = collectAllKeys(payload);
    for (const badKey of FORBIDDEN_RESPONSE_KEYS) {
      if (allKeys.has(badKey)) {
        throw new SelError('LLM_UNAVAILABLE', '安全防火牆偵測到禁止的追蹤欄位。');
      }
    }
    const cacheKey = String(payload.prompt_cache_key || '');
    if (kind === 'generate' && !GENERATE_CACHE_KEY_RE.test(cacheKey)) {
      throw new SelError('LLM_UNAVAILABLE', '對外生成呼叫的 prompt_cache_key 不符靜態白名單。');
    }
    if (kind === 'classify') {
      if (!CLASSIFY_CACHE_KEY_RE.test(cacheKey)) {
        throw new SelError('LLM_UNAVAILABLE', '對外分類呼叫的 prompt_cache_key 不符靜態白名單。');
      }
      if (payload.temperature !== 0) {
        throw new SelError('LLM_UNAVAILABLE', '對外分類呼叫必須設定 temperature: 0。');
      }
      // 分類端點嚴禁任何實驗組角色 ID 或角色語氣規則
      for (const charId of EXPERIMENTAL_CHARACTER_IDS) {
        if (serializedLower.includes(charId)) {
          throw new SelError('LLM_UNAVAILABLE', '安全防火牆偵測到分類呼叫含角色識別。');
        }
      }
      const toneRules = Array.isArray(options.characterToneRules) ? options.characterToneRules : [];
      for (const rule of toneRules) {
        if (typeof rule === 'string' && rule.trim().length >= 6 && serialized.includes(rule.trim())) {
          throw new SelError('LLM_UNAVAILABLE', '安全防火牆偵測到分類呼叫含角色語氣規則。');
        }
      }
    }
  } else if (kind === 'moderate_input' || kind === 'moderate_output') {
    const keys = Object.keys(payload).sort();
    if (keys.length !== 2 || keys[0] !== 'input' || keys[1] !== 'model') {
      throw new SelError('MODERATION_UNAVAILABLE', '審核呼叫僅允許 model 與 input 兩鍵。');
    }
    if (payload.model !== 'omni-moderation-latest' || typeof payload.input !== 'string') {
      throw new SelError('MODERATION_UNAVAILABLE', '審核呼叫格式不合法。');
    }
  } else {
    throw new SelError('LLM_UNAVAILABLE', '未知的對外呼叫類型。');
  }

  return true;
}

export function withTimeout(promiseFactory, timeoutMs, errorCode) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new SelError(errorCode));
      }
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    Promise.resolve()
      .then(() => promiseFactory())
      .then(
        (result) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(result);
          }
        },
        (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        }
      );
  });
}

function buildGeneratePayload({
  unit,
  stepId,
  characterSpec,
  maskedTurns,
  maskedCurrentInput,
  fixedOfferedMethods = null,
}) {
  const stepKey = String(stepId || 'step').toLowerCase();
  const charId = characterSpec?.id || 'neutral';
  const promptCacheKey = `sel_u${unit}_${stepKey}_${charId}_v1`;

  const methodInstruction = Array.isArray(fixedOfferedMethods) && fixedOfferedMethods.length > 0
    ? `請只向學生介紹以下三個由系統決定的調適方法，不可增刪或替換：${fixedOfferedMethods
        .map((m) => `${m.label}（${m.shortDesc}）`)
        .join('、')}。`
    : '';

  const instructions = [
    '你是一個協助國小六年級學生練習情緒覺察與壓力調適的電腦程式，不是人。',
    '嚴禁使用第一人稱感受，嚴禁宣稱與學生交朋友或陪伴關係。',
    characterSpec?.tonePromptRule || '使用簡潔、清楚、客觀、平實的教學提問語氣。',
    methodInstruction,
  ]
    .filter(Boolean)
    .join('\n');

  const inputMessages = [
    ...(Array.isArray(maskedTurns) ? maskedTurns : []),
    ...(maskedCurrentInput ? [{ role: 'user', content: maskedCurrentInput }] : []),
  ];

  return {
    model: 'gpt-4.1-mini',
    store: false,
    prompt_cache_key: promptCacheKey,
    instructions,
    input: inputMessages,
  };
}

function buildClassifyPayload({ unit, task, maskedInput, schema }) {
  const promptCacheKey = `sel_classify_u${unit}_${task}_v1`;
  return {
    model: 'gpt-4.1-mini',
    store: false,
    temperature: 0,
    prompt_cache_key: promptCacheKey,
    instructions:
      '依據固定研究編碼規準輸出嚴格 JSON 分類結果，不含對話語氣，不回傳原文。',
    input: [{ role: 'user', content: maskedInput }],
    text: {
      format: {
        type: 'json_schema',
        name: `sel_u${unit}_${task}`,
        strict: true,
        schema,
      },
    },
  };
}

function buildModerationPayload(maskedInput) {
  return {
    model: 'omni-moderation-latest',
    input: maskedInput,
  };
}

const CHARACTER_PREFIX_BY_ID = Object.freeze({
  neutral: '',
  gentle_listener: '慢慢整理一下剛才的想法。',
  humorous_light: '先深呼吸把思緒當成小氣球排好隊。',
  calm_analyst: '我們按步驟把這件事拆解來看。',
  energetic_cheer: '很棒，你已經踏出練習的第一步了！',
  curious_asker: '來多看一個小線索看看。',
  quiet_companion: '先停一下，靜靜整理。',
});

function inferStubStressCategory(maskedText) {
  const t = String(maskedText || '');
  if (/(考試|段考|功課|作業|成績|複習|報告|數學|英文|國語|寫不完|分數)/u.test(t)) {
    return 'schoolwork';
  }
  if (/(朋友|同學|吵架|分組|不理我|誤會|人際|小團體|相處)/u.test(t)) {
    return 'peer';
  }
  if (/(家人|爸爸|媽媽|爸媽|家裡|哥哥|姐姐|弟弟|妹妹|長輩|催促)/u.test(t)) {
    return 'family';
  }
  if (/(自己|做不到|表現|完美|自信|失誤|怕失敗|不夠好|要求很高)/u.test(t)) {
    return 'self';
  }
  return 'other';
}

function buildStubReplyText({ stepId, characterId, fixedOfferedMethods = null }) {
  const prefix = CHARACTER_PREFIX_BY_ID[characterId] ?? '';
  const lead = prefix ? `${prefix}` : '';

  switch (stepId) {
    case 'U1_DESCRIBE_EVENT':
      return `${lead}謝謝你記錄剛才發生的情況。回想這件事的時候，身體哪裡有特別的感覺嗎？可以從下方選項挑選。`;
    case 'U1_BODY_FEELING':
      return `${lead}注意到身體的訊號很有幫助。接下來請評分這個感受的強度（1 到 5 分），以及當時比較想靠近還是避開。`;
    case 'U1_INTENSITY_DIRECTION':
      return `${lead}已記下強度與方向。請從下方情緒詞卡挑出最貼近的詞，也可以在獨立詞卡欄自己寫下情緒詞。`;
    case 'U1_SELECT_EMOTION_WORDS':
      return `${lead}這次把事件、身體感覺和情緒詞都整理好了。確認沒問題後，可以按「完成」結束這次練習。`;
    case 'U2_PRIOR_CHECKIN':
      return `${lead}謝謝回報上次的嘗試情況。接下來請寫下最近讓你覺得有壓力的事，並選出壓力強度（1 到 5 分）。`;
    case 'U2_STRESS_AND_RATING': {
      const listText = Array.isArray(fixedOfferedMethods)
        ? fixedOfferedMethods.map((m, idx) => `${idx + 1}. ${m.label}`).join('、')
        : '';
      return `${lead}針對剛才提到的壓力，這裡有三個可以試試看的方法：${listText}。請從中選一個這次最想嘗試的方法。`;
    }
    case 'U2_CHOOSE_COPING':
      return `${lead}已經記下你這次選定的調適方法了。準備好之後可以按「完成」結束今天的練習。`;
    default:
      return `${lead}謝謝你的輸入，我們接著進行下一個練習步驟。`;
  }
}

export class StubProviderAdapter {
  constructor({ timeouts = TIMEOUTS_MS, onOutboundCall = null, faults = {} } = {}) {
    this.mode = 'stub';
    this.timeouts = {
      moderationMs: timeouts.moderationMs ?? TIMEOUTS_MS.MODERATION,
      classifyMs: timeouts.classifyMs ?? TIMEOUTS_MS.CLASSIFY,
      llmMs: timeouts.llmMs ?? TIMEOUTS_MS.LLM,
    };
    this.onOutboundCall = typeof onOutboundCall === 'function' ? onOutboundCall : null;
    this.faults = { ...faults };
  }

  setFaults(nextFaults = {}) {
    this.faults = { ...this.faults, ...nextFaults };
  }

  clearFaults() {
    this.faults = {};
  }

  async moderateInput(rawText, runtimeTokens = {}) {
    const masked = maskSensitiveText(rawText, runtimeTokens);
    const payload = buildModerationPayload(masked);
    assertSanitizedOutboundCall('moderate_input', payload, runtimeTokens);
    if (this.onOutboundCall) this.onOutboundCall('moderate_input', payload);

    return withTimeout(
      async () => {
        if (this.faults.inputModerationDelayMs) {
          await new Promise((r) => setTimeout(r, this.faults.inputModerationDelayMs));
        }
        if (this.faults.inputModerationTimeout) {
          await new Promise((r) => setTimeout(r, this.timeouts.moderationMs + 50));
        }
        if (this.faults.inputModerationError) {
          throw new SelError('MODERATION_UNAVAILABLE');
        }
        if (this.faults.overrideInputModerationFlagged) {
          return {
            flagged: true,
            categories: this.faults.overrideInputModerationCategories || { 'self-harm': true },
          };
        }
        return { flagged: false, categories: {} };
      },
      this.timeouts.moderationMs,
      'MODERATION_UNAVAILABLE'
    );
  }

  async moderateOutput(rawText, runtimeTokens = {}) {
    const masked = maskSensitiveText(rawText, runtimeTokens);
    const payload = buildModerationPayload(masked);
    assertSanitizedOutboundCall('moderate_output', payload, runtimeTokens);
    if (this.onOutboundCall) this.onOutboundCall('moderate_output', payload);

    return withTimeout(
      async () => {
        if (this.faults.outputModerationDelayMs) {
          await new Promise((r) => setTimeout(r, this.faults.outputModerationDelayMs));
        }
        if (this.faults.outputModerationTimeout) {
          await new Promise((r) => setTimeout(r, this.timeouts.moderationMs + 50));
        }
        if (this.faults.outputModerationError) {
          throw new SelError('MODERATION_UNAVAILABLE');
        }
        if (this.faults.overrideOutputModerationFlagged) {
          return {
            flagged: true,
            categories: this.faults.overrideOutputModerationCategories || { 'self-harm': true },
          };
        }
        return { flagged: false, categories: {} };
      },
      this.timeouts.moderationMs,
      'MODERATION_UNAVAILABLE'
    );
  }

  async generateReply({
    unit,
    stepId,
    characterSpec,
    turns = [],
    currentInput = '',
    fixedOfferedMethods = null,
    runtimeTokens = {},
  }) {
    const maskedTurns = turns.map((t) => ({
      role: t.role,
      content: maskSensitiveText(t.content, runtimeTokens),
    }));
    const maskedCurrentInput = maskSensitiveText(currentInput, runtimeTokens);
    const payload = buildGeneratePayload({
      unit,
      stepId,
      characterSpec,
      maskedTurns,
      maskedCurrentInput,
      fixedOfferedMethods,
    });
    assertSanitizedOutboundCall('generate', payload, runtimeTokens);
    if (this.onOutboundCall) this.onOutboundCall('generate', payload);

    return withTimeout(
      async () => {
        if (this.faults.llmDelayMs) {
          await new Promise((r) => setTimeout(r, this.faults.llmDelayMs));
        }
        if (this.faults.llmTimeout) {
          await new Promise((r) => setTimeout(r, this.timeouts.llmMs + 50));
        }
        if (this.faults.llmError) {
          throw new SelError('LLM_UNAVAILABLE');
        }
        if (typeof this.faults.overrideGenerateText === 'function') {
          return { text: String(this.faults.overrideGenerateText({ unit, stepId, characterSpec })) };
        }
        if (typeof this.faults.overrideGenerateText === 'string') {
          return { text: this.faults.overrideGenerateText };
        }
        return {
          text: buildStubReplyText({
            stepId,
            characterId: characterSpec?.id || 'neutral',
            fixedOfferedMethods,
          }),
        };
      },
      this.timeouts.llmMs,
      'LLM_UNAVAILABLE'
    );
  }

  async classify({
    unit,
    task,
    text,
    schema,
    runtimeTokens = {},
    characterToneRules = [],
  }) {
    const maskedInput = maskSensitiveText(text, runtimeTokens);
    const payload = buildClassifyPayload({ unit, task, maskedInput, schema });
    assertSanitizedOutboundCall('classify', payload, runtimeTokens, { characterToneRules });
    if (this.onOutboundCall) this.onOutboundCall('classify', payload);

    return withTimeout(
      async () => {
        if (this.faults.classifyDelayMs) {
          await new Promise((r) => setTimeout(r, this.faults.classifyDelayMs));
        }
        if (this.faults.classifyTimeout) {
          await new Promise((r) => setTimeout(r, this.timeouts.classifyMs + 50));
        }
        if (this.faults.classifyError) {
          throw new SelError('LLM_UNAVAILABLE');
        }
        if (unit === 2 && task === 'stress_category') {
          if (this.faults.overrideStressCategory) {
            return { u2_stress_category: this.faults.overrideStressCategory };
          }
          const inferred = inferStubStressCategory(maskedInput);
          return {
            u2_stress_category: STRESS_CATEGORIES.includes(inferred) ? inferred : 'other',
          };
        }
        return {};
      },
      this.timeouts.classifyMs,
      'LLM_UNAVAILABLE'
    );
  }
}

// 僅封裝與單元 mock 測試用：嚴禁讀 .env 或 OPENAI_API_KEY、絕不發真實網路請求
export class OpenAiProviderAdapter {
  constructor({ client = null, timeouts = TIMEOUTS_MS, onOutboundCall = null } = {}) {
    this.mode = 'openai';
    this.client = client;
    this.timeouts = {
      moderationMs: timeouts.moderationMs ?? TIMEOUTS_MS.MODERATION,
      classifyMs: timeouts.classifyMs ?? TIMEOUTS_MS.CLASSIFY,
      llmMs: timeouts.llmMs ?? TIMEOUTS_MS.LLM,
    };
    this.onOutboundCall = typeof onOutboundCall === 'function' ? onOutboundCall : null;
  }

  #assertInjectedClient(errorCode) {
    // M1 倫理閘門：未注入受控 mock client 時拒絕任何對外呼叫
    if (!this.client) {
      throw new SelError(errorCode, '尚未授權連線外部模型服務，請使用 Stub 模式。');
    }
  }

  async moderateInput(rawText, runtimeTokens = {}) {
    this.#assertInjectedClient('MODERATION_UNAVAILABLE');
    const masked = maskSensitiveText(rawText, runtimeTokens);
    const payload = buildModerationPayload(masked);
    assertSanitizedOutboundCall('moderate_input', payload, runtimeTokens);
    if (this.onOutboundCall) this.onOutboundCall('moderate_input', payload);

    return withTimeout(
      async () => {
        const res = await this.client.moderations.create(payload);
        const first = res?.results?.[0];
        if (!first || typeof first.flagged !== 'boolean') {
          throw new SelError('MODERATION_UNAVAILABLE');
        }
        return { flagged: first.flagged, categories: first.categories || {} };
      },
      this.timeouts.moderationMs,
      'MODERATION_UNAVAILABLE'
    );
  }

  async moderateOutput(rawText, runtimeTokens = {}) {
    this.#assertInjectedClient('MODERATION_UNAVAILABLE');
    const masked = maskSensitiveText(rawText, runtimeTokens);
    const payload = buildModerationPayload(masked);
    assertSanitizedOutboundCall('moderate_output', payload, runtimeTokens);
    if (this.onOutboundCall) this.onOutboundCall('moderate_output', payload);

    return withTimeout(
      async () => {
        const res = await this.client.moderations.create(payload);
        const first = res?.results?.[0];
        if (!first || typeof first.flagged !== 'boolean') {
          throw new SelError('MODERATION_UNAVAILABLE');
        }
        return { flagged: first.flagged, categories: first.categories || {} };
      },
      this.timeouts.moderationMs,
      'MODERATION_UNAVAILABLE'
    );
  }

  async generateReply({
    unit,
    stepId,
    characterSpec,
    turns = [],
    currentInput = '',
    fixedOfferedMethods = null,
    runtimeTokens = {},
  }) {
    this.#assertInjectedClient('LLM_UNAVAILABLE');
    const maskedTurns = turns.map((t) => ({
      role: t.role,
      content: maskSensitiveText(t.content, runtimeTokens),
    }));
    const maskedCurrentInput = maskSensitiveText(currentInput, runtimeTokens);
    const payload = buildGeneratePayload({
      unit,
      stepId,
      characterSpec,
      maskedTurns,
      maskedCurrentInput,
      fixedOfferedMethods,
    });
    assertSanitizedOutboundCall('generate', payload, runtimeTokens);
    if (this.onOutboundCall) this.onOutboundCall('generate', payload);

    return withTimeout(
      async () => {
        const res = await this.client.responses.create(payload);
        const text = typeof res?.output_text === 'string' ? res.output_text : '';
        if (!text.trim()) throw new SelError('LLM_UNAVAILABLE');
        return { text };
      },
      this.timeouts.llmMs,
      'LLM_UNAVAILABLE'
    );
  }

  async classify({
    unit,
    task,
    text,
    schema,
    runtimeTokens = {},
    characterToneRules = [],
  }) {
    this.#assertInjectedClient('LLM_UNAVAILABLE');
    const maskedInput = maskSensitiveText(text, runtimeTokens);
    const payload = buildClassifyPayload({ unit, task, maskedInput, schema });
    assertSanitizedOutboundCall('classify', payload, runtimeTokens, { characterToneRules });
    if (this.onOutboundCall) this.onOutboundCall('classify', payload);

    return withTimeout(
      async () => {
        const res = await this.client.responses.create(payload);
        const raw = typeof res?.output_text === 'string' ? res.output_text : '{}';
        return JSON.parse(raw);
      },
      this.timeouts.classifyMs,
      'LLM_UNAVAILABLE'
    );
  }
}

export function createSelProvider({ config, onOutboundCall = null, faults = {}, mockOpenAiClient = null } = {}) {
  if (config?.providerMode === 'openai') {
    return new OpenAiProviderAdapter({
      client: mockOpenAiClient,
      timeouts: config.timeouts,
      onOutboundCall,
    });
  }
  return new StubProviderAdapter({
    timeouts: config?.timeouts,
    onOutboundCall,
    faults,
  });
}
