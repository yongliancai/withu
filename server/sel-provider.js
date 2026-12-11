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

const SURNAME_SET = new Set([...COMMON_SURNAMES]);

// 排除常見動詞／虛詞，避免誤把動詞吃進人名
const NON_NAME_CHARS =
  '吵說打在去來很都也就把被讓跟和的了嗎呢啊不沒要會想看給寫做玩吃哭笑跑走站坐問答拿放偷搶罵踢推拉撞摔忘記怕氣愛恨幫教學考念讀畫唱跳球課飯錢水書筆桌椅門窗路班組隊事話人們裡上下前後左右中外內邊旁時天年月日點分秒個位隻張本件條塊顆台座間校國市區縣鄉鎮村里鄰街巷弄號樓室是與對叫有聽像因為所以但是如果可以真常欺排霸恐勒虐逼討煩害躲逃';

const NON_NAME_CHAR_SET = new Set([...NON_NAME_CHARS]);

// 優先完整遮蔽「姓氏＋(可選空白)＋稱謂」，避免截壞稱謂（如「林同學」→「[同學]」）
const STAFF_TITLE_RE = new RegExp(
  `(?:[${COMMON_SURNAMES}]|[A-Za-z])[ \\t]*(?:老師|導師|主任|校長|教練|心理師|輔導師|醫師|醫生)`,
  'gu'
);
const PEER_TITLE_RE = new RegExp(
  `[${COMMON_SURNAMES}][ \\t]*(?:同學|學長|學姊|學姐|學弟|學妹)`,
  'gu'
);
const SCHOOL_NAME_RE =
  /(?:(?![在到去的從把跟和回於進離讀念是我他她這那])[\u4e00-\u9fff○〇]){1,8}(?:國民小學|國民中學|附小|附中|國小|國中|小學|中學)/gu;
const PHONE_RE = /(?:\+?886[-\s]?9\d{2}[-\s]?\d{3}[-\s]?\d{3}|09\d{2}[-\s]?\d{3}[-\s]?\d{3}|0[2-8][-\s]?\d{6,8})/gu;
const TW_ID_RE = /\b[A-Za-z][1289]\d{8}\b/gu;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu;
const ADDRESS_RE =
  /(?:[台臺]?[北中南東高桃竹苗彰投雲嘉屏宜花澎金馬][縣市])(?:[\u4e00-\u9fff]{1,4}[區鄉鎮市])?(?:[\u4e00-\u9fff0-9]{1,12}(?:路|街|大道|巷|弄|號|樓))+/gu;

// 明確非人名詞排除表（僅放行明確常見非人名詞，落實 Research v1 §6①「寧可多遮也不要漏遮」）
const NON_NAME_WORDS = new Set([
  '開心',
  '高興',
  '高分',
  '高中',
  '高低',
  '高矮',
  '高度',
  '高級',
  '高山',
  '高聲',
  '高喊',
  '高年級',
  '安心',
  '平靜',
  '平常',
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
  '數學',
  '自然',
  '報告',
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
  '回家',
  '自己',
  '大家',
  '我們',
  '沒有',
  '不要',
  '一直',
  '一起',
  '方法',
  '方向',
  '方式',
  '方案',
  '方面',
  '方便',
  '方形',
  '時間',
  '呼吸',
  '散步',
  '故事',
  '題目',
  '白紙',
  '白色',
  '白天',
  '白雲',
  '白板',
  '白費',
  '白開水',
  '白日夢',
  '金錢',
  '金色',
  '金屬',
  '金牌',
  '金黃',
  '黃色',
  '黃金',
  '黃昏',
  '藍色',
  '藍天',
  '藍圖',
  '電腦',
  '程式',
  '程度',
  '程序',
  '簡單',
  '簡直',
  '曾經',
  '許多',
  '許願',
  '謝謝',
  '謝意',
  '嚴重',
  '嚴格',
  '嚴肅',
  '嚴厲',
  '溫暖',
  '溫柔',
  '溫度',
  '溫習',
  '馬上',
  '馬路',
  '馬虎',
  '馬達',
  '連續',
  '連忙',
  '連同',
  '連結',
  '連線',
  '連接',
  '周圍',
  '周邊',
  '周遭',
  '周末',
  '週末',
  '紀律',
  '紀錄',
  '紀念',
  '範圍',
  '範本',
  '沈默',
  '沈重',
  '沈思',
  '尤其',
  '古老',
  '古代',
  '古怪',
  '古蹟',
  '石頭',
  '石塊',
  '夏天',
  '夏季',
  '夏日',
  '夏令營',
  '游泳',
  '葉子',
  '顏色',
  '顏料',
  '張開',
  '張貼',
  '張望',
  '張嘴',
  '胡鬧',
  '胡說',
  '胡亂',
  '何必',
  '何況',
  '莊重',
  '莊嚴',
  '鄭重',
  '卓越',
  '杜絕',
  '黎明',
  '韓國',
  '韓劇',
  '陸地',
  '陸續',
  '田徑',
  '田野',
  '湯圓',
  '湯匙',
  '歐洲',
  '歐美',
  '童話',
  '童年',
  '童軍',
  '柳樹',
  '楊柳',
  '楊桃',
  '李子',
  '王子',
  '王國',
  '洪亮',
  '洪水',
  '江河',
  '施壓',
  '施工',
  '康樂',
  '康復',
  '鍾愛',
  '鐘聲',
  '戴著',
]);

// 姓氏字元實為前一個常見非人名詞的尾字時（如「緊張」「明白」「過程」），不應把該字當成姓氏開頭
const NON_NAME_PREV_SURNAME_WORDS = new Set([
  '緊張',
  '誇張',
  '主張',
  '紙張',
  '一張',
  '兩張',
  '幾張',
  '明白',
  '坦白',
  '表白',
  '地方',
  '對方',
  '雙方',
  '前方',
  '後方',
  '如何',
  '任何',
  '為何',
  '也許',
  '或許',
  '允許',
  '感謝',
  '謝謝',
  '森林',
  '樹林',
  '兒童',
  '男童',
  '女童',
  '學童',
  '健康',
  '過程',
  '課程',
  '流程',
  '工程',
  '行程',
  '行李',
  '國王',
  '黃金',
  '現金',
  '獎金',
  '時鐘',
  '分鐘',
  '鬧鐘',
  '年紀',
  '世紀',
  '示範',
  '模範',
  '規範',
  '措施',
  '設施',
  '實施',
  '身高',
  '提高',
  '最高',
  '很高',
  '太高',
  '不高',
  '大陸',
  '登陸',
  '樹葉',
  '落葉',
  '喝湯',
  '熱湯',
  '騎馬',
  '木馬',
  '蛋黃',
  '深藍',
  '淺藍',
  '配戴',
  '師傅',
  '子孫',
  '橋梁',
  '尊嚴',
  '威嚴',
  '其餘',
  '體溫',
  '氣溫',
  '保溫',
  '一連',
  '就連',
  '這周',
  '下周',
  '上周',
  '村莊',
  '笑顏',
  '女巫',
  '巴黎',
  '華夏',
  '古董',
  '園丁',
  '化石',
  '寶石',
  '鑽石',
]);

function isCjkChar(ch) {
  return ch >= '\u4e00' && ch <= '\u9fff';
}

function maskChineseNames(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    // 跳過既有遮蔽標記（如 [同學]、[老師]、[學校]、[代號]、[個資]）
    if (text[i] === '[') {
      const closeIdx = text.indexOf(']', i + 1);
      if (closeIdx !== -1 && closeIdx - i <= 8) {
        out += text.slice(i, closeIdx + 1);
        i = closeIdx + 1;
        continue;
      }
    }

    const ch = text[i];
    if (SURNAME_SET.has(ch)) {
      const prevChar = i > 0 ? text[i - 1] : '';
      let j = i + 1;
      const hasSpace = j < text.length && (text[j] === ' ' || text[j] === '\t');
      if (hasSpace) j += 1;

      let given = '';
      while (
        given.length < 2 &&
        j < text.length &&
        isCjkChar(text[j]) &&
        !NON_NAME_CHAR_SET.has(text[j])
      ) {
        given += text[j];
        j += 1;
      }

      if (given.length >= 1) {
        if (!hasSpace) {
          if (prevChar && NON_NAME_PREV_SURNAME_WORDS.has(prevChar + ch)) {
            out += ch;
            i += 1;
            continue;
          }
          const fullCandidate = ch + given;
          if (NON_NAME_WORDS.has(fullCandidate)) {
            out += fullCandidate;
            i = j;
            continue;
          }
          if (given.length === 2 && NON_NAME_WORDS.has(ch + given[0])) {
            out += ch + given[0];
            i += 2;
            continue;
          }
        }
        out += '[同學]';
        i = j;
        continue;
      }
    }

    out += ch;
    i += 1;
  }
  return out;
}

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

  // 3. 優先完整遮蔽「姓氏＋(可選空白)＋稱謂」（先於學校名稱與一般人名，避免殘留半個稱謂字）
  masked = masked.replace(STAFF_TITLE_RE, '[老師]');
  masked = masked.replace(PEER_TITLE_RE, '[同學]');

  // 4. 學校名稱（…國小、…國中）→ [學校]
  masked = masked.replace(SCHOOL_NAME_RE, '[學校]');

  // 5. 不論前導字元，全面遮蔽「常見姓氏＋(可選空白)＋1~2 個中文字」→ [同學]
  masked = maskChineseNames(masked);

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
