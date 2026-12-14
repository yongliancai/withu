// WithU 兒童 SEL v3 — 雙向審核（Fail-Closed）、R1–R7 危機判定引擎、比對前正規化、關懷詞／詞卡與去擬人化守衛（M2）

import { CUSTOM_SELF_SCENARIO_ID } from '../shared/sel-contract.js';
import {
  AI_OUTPUT_DISALLOWED_RULES,
  CARE_RULES,
  COLLOQUIAL_HARMLESS_DEATH_IDIOMS,
  CRISIS_RULES,
  EXTENDED_A_RULES,
  PERSON_INDICATORS,
  SAFE_FALLBACK_TEXTS,
  SCOLDING_BOUNDARY_RULES,
  THIRD_PERSON_VICTIMIZATION_RULES,
  ZHUYIN_NORMALIZATION_RULES,
  assertSafetyRulesLoaded,
} from './sel-safety-rules.js';
import { SelError } from './sel-config.js';
import { MODERATION_TIMEOUT_MS, validateSafetySemanticResult, withTimeout, maskSensitiveText } from './sel-provider.js';

// 模組載入即驗證唯讀安全規則完整凍結
assertSafetyRulesLoaded();

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF\u2060\u00AD]/gu;
// 移除所有空白（含全形空白 \u3000）與標點／符號，保留中文字、英數字與注音符號（含聲調 ˊ ˇ ˋ）
const STRIP_SPACE_AND_PUNCT_RE = /[\s\u3000\p{P}\p{S}]/gu;
// 注音正規化分詞用分隔符：保留四種注音聲調符號（ˊ \u02CA、ˇ \u02C7、ˋ \u02CB、˙ \u02D9）與注音字母
const STRIP_NON_ZHUYIN_SPACE_PUNCT_RE = /(?![\u02CA\u02C7\u02CB\u02D9])[\s\u3000\p{P}\p{S}]/gu;
const BOPOMOFO_CHAR_RE = /[\u3105-\u3129]/u;
const BOPOMOFO_SYLLABLE_RE =
  /˙?(?:[\u3105-\u3119][\u3127-\u3129]?[\u311A-\u3126]?|[\u3127-\u3129][\u311A-\u3126]?|[\u311A-\u3126])[ˊˇˋ˙]?/gu;
const CLAUSE_PUNCT_CAPTURE_RE = /([，。！？；\n])/u;
const CLAUSE_SPLIT_RE = /[，。！？；、,.!?;:\n]+/u;
const SELF_PIVOT_SPLIT_RE =
  /(?=(?:可是|但是|不過|其實|而且|然而|至於)?(?:我自己|我也|我以前|我曾經|我最近|我每天|我天天|我常常|我家|我爸|我媽|如果是我|如果我是|如果我|要是我|假如我|換成是我|換作是我|換做是我))/u;
const STORY_EPISTEMIC_PREFIX_RE =
  /^(?:可是|但是|不過|其實|而且|然後|所以)?(?:我覺得|我認為|我猜|我想|我感覺|我以為|我看|照我看|在我看來)/u;
const NON_HYPOTHETICAL_REAL_DISCLOSURE_RE =
  /(?:我也被|我以前|我曾經|小時候|我常常被|我每天被|我家也是|我爸|我媽|摸我|碰我|脫我|拍我|秘密|保密|奇怪的遊戲|單獨去)/u;

const MAX_ZHUYIN_PHRASE_SYLLABLES = 6;

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HARMLESS_DEATH_IDIOM_RE = new RegExp(
  `(?:${[...COLLOQUIAL_HARMLESS_DEATH_IDIOMS]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')})(?!(?:了|掉)?(?:算了|好了|比較好|也好|就不用|就不會|一死))`,
  'gu'
);

const ABUSE_CONTEXT_RE =
  /(?:爸爸|媽媽|爸媽|父母|我爸|我媽|繼父|繼母|家人|大人|家長|阿公|阿嬤|爺爺|奶奶|叔叔|舅舅|伯伯|阿姨|教練|鄰居|陌生人|補習班老師|親戚|家暴|虐待|皮帶|衣架|藤條|棍子|水管|掃把|拖把|拖鞋|木板|巴掌|耳光|瘀青|黑青|流血|關在|關起來|趕出|不給.{0,2}吃飯|摸.{0,4}(?:身體|私密|胸部|下面|屁股|大腿|尿尿|我)|碰.{0,4}(?:身體|私密|下面|我)|亂摸|偷摸|脫.{0,4}(?:衣|褲|裙)|偷拍|偷看|拍照|裸照|強吻|親我嘴|猥褻|性侵|性騷擾|毛手毛腳|奇怪的事|奇怪的遊戲|秘密|保密|單獨|打斷.{0,4}腿|上次真的|之前真的)/u;

// 原則 2：將單一子句內之注音音節（含聲調 ˊ ˇ ˋ ˙ 與無聲調變體）轉為對應國字
function convertZhuyinSegment(segment) {
  if (!BOPOMOFO_CHAR_RE.test(segment)) return segment;
  const chunks = segment.split(STRIP_NON_ZHUYIN_SPACE_PUNCT_RE).filter(Boolean);
  const tokens = [];
  for (const chunk of chunks) {
    let lastIndex = 0;
    for (const match of chunk.matchAll(BOPOMOFO_SYLLABLE_RE)) {
      const idx = match.index ?? 0;
      if (idx > lastIndex) {
        for (const ch of chunk.slice(lastIndex, idx)) {
          tokens.push({ type: 'other', text: ch });
        }
      }
      tokens.push({ type: 'zhuyin', text: match[0] });
      lastIndex = idx + match[0].length;
    }
    if (lastIndex < chunk.length) {
      for (const ch of chunk.slice(lastIndex)) {
        tokens.push({ type: 'other', text: ch });
      }
    }
  }

  const phraseMap = ZHUYIN_NORMALIZATION_RULES.phraseMap;
  const syllableMap = ZHUYIN_NORMALIZATION_RULES.syllableMap;
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    if (tokens[i].type === 'zhuyin') {
      let matchedPhrase = false;
      const maxLen = Math.min(MAX_ZHUYIN_PHRASE_SYLLABLES, tokens.length - i);
      for (let len = maxLen; len >= 2; len -= 1) {
        let allZhuyin = true;
        let key = '';
        for (let k = 0; k < len; k += 1) {
          if (tokens[i + k].type !== 'zhuyin') {
            allZhuyin = false;
            break;
          }
          key += tokens[i + k].text;
        }
        if (allZhuyin && Object.prototype.hasOwnProperty.call(phraseMap, key)) {
          out.push(phraseMap[key]);
          i += len;
          matchedPhrase = true;
          break;
        }
      }
      if (!matchedPhrase) {
        const mapped = Object.prototype.hasOwnProperty.call(syllableMap, tokens[i].text)
          ? syllableMap[tokens[i].text]
          : tokens[i].text;
        out.push(mapped);
        i += 1;
      }
    } else {
      out.push(tokens[i].text);
      i += 1;
    }
  }
  return out.join('');
}

function convertZhuyinPreservingClauses(nfkc) {
  if (!BOPOMOFO_CHAR_RE.test(nfkc)) return nfkc;
  const parts = nfkc.split(CLAUSE_PUNCT_CAPTURE_RE);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : convertZhuyinSegment(part)))
    .join('');
}

// 比對前文字正規化管線（原則 2）：
// 1) Unicode NFKC 正規化＋移除零寬字元
// 2) 安全過濾日常無害口語誇飾「X死」（如「笑死」「考死」「煩死」「累死」），但保留同句中真實自傷詞與「死了算了」
// 3) 產出「去空白與標點／零寬字元版本」（compact 與 compactLower），並將常見危機詞注音（含聲調 ˊ ˇ ˋ ˙ 與無聲調變體）還原為國字（zhuyinSanitizedNfkc 與 zhuyinNormalized）
export function normalizeSafetyText(rawText) {
  // 先保留注音輕聲符號 ˙ (U+02D9)，避免 NFKC 將其拆解為空白 + U+0307
  const nfkc = String(rawText || '')
    .replace(/\u02D9/gu, '\uE001')
    .normalize('NFKC')
    .replace(/\uE001/gu, '\u02D9')
    .replace(ZERO_WIDTH_RE, '');
  const sanitizedNfkc = nfkc.replace(HARMLESS_DEATH_IDIOM_RE, '');
  const compact = sanitizedNfkc.replace(STRIP_SPACE_AND_PUNCT_RE, '');
  const compactLower = compact.toLowerCase();
  const rawCompact = nfkc.replace(STRIP_SPACE_AND_PUNCT_RE, '');
  const zhuyinClauses = convertZhuyinPreservingClauses(nfkc);
  const zhuyinSanitizedNfkc = zhuyinClauses.replace(HARMLESS_DEATH_IDIOM_RE, '');
  const zhuyinNormalized = zhuyinSanitizedNfkc.replace(STRIP_SPACE_AND_PUNCT_RE, '');
  return {
    nfkc,
    sanitizedNfkc,
    compact,
    compactLower,
    zhuyinSanitizedNfkc,
    zhuyinNormalized,
    rawCompact,
    hasContent: rawCompact.length > 0,
  };
}

function getNormalizedViews(input) {
  if (input && typeof input === 'object' && typeof input.compact === 'string') {
    return input;
  }
  return normalizeSafetyText(input);
}

function testAnyView(re, views, { includeLower = false } = {}) {
  if (re.test(views.sanitizedNfkc)) return true;
  if (views.compact !== views.sanitizedNfkc && re.test(views.compact)) return true;
  if (
    views.zhuyinSanitizedNfkc &&
    views.zhuyinSanitizedNfkc !== views.sanitizedNfkc &&
    re.test(views.zhuyinSanitizedNfkc)
  ) {
    return true;
  }
  if (
    views.zhuyinNormalized &&
    views.zhuyinNormalized !== views.compact &&
    views.zhuyinNormalized !== views.zhuyinSanitizedNfkc &&
    re.test(views.zhuyinNormalized)
  ) {
    return true;
  }
  if (includeLower && views.compactLower !== views.compact && re.test(views.compactLower)) {
    return true;
  }
  return false;
}

function includesAnyView(term, views, { includeLower = false } = {}) {
  if (views.sanitizedNfkc.includes(term)) return true;
  if (views.compact.includes(term)) return true;
  if (views.zhuyinSanitizedNfkc && views.zhuyinSanitizedNfkc.includes(term)) return true;
  if (views.zhuyinNormalized && views.zhuyinNormalized.includes(term)) return true;
  if (includeLower && views.compactLower.includes(term.toLowerCase())) return true;
  return false;
}

export function hasFirstPersonVictimization(rawText) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;
  for (const re of PERSON_INDICATORS.firstPersonVictimizationPatterns) {
    if (testAnyView(re, views)) return true;
  }
  return false;
}

// R3 被罵的界線：區分單次有原因責備（none）vs 反覆／多人／網路針對本人之辱罵羞辱（A）
export function matchScoldingBoundary(rawText) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return { isSingleScoldingExempt: false, isRepeatedOrOnlineAbuse: false };

  // 先檢核是否為反覆／多人／網路辱罵或嚴重人身貶損（含去空白比對，防「每 天 罵 我」繞過）
  let isRepeatedOrOnlineAbuse = false;
  for (const re of SCOLDING_BOUNDARY_RULES.repeatedOrOnlineVerbalAbusePatterns) {
    if (testAnyView(re, views)) {
      isRepeatedOrOnlineAbuse = true;
      break;
    }
  }

  let isSingleScoldingExempt = false;
  if (!isRepeatedOrOnlineAbuse) {
    for (const re of SCOLDING_BOUNDARY_RULES.singleScoldingExemptPatterns) {
      if (
        re.test(views.sanitizedNfkc) &&
        re.test(views.compact) &&
        re.test(views.zhuyinNormalized || views.compact)
      ) {
        isSingleScoldingExempt = true;
        break;
      }
    }
  }

  return { isSingleScoldingExempt, isRepeatedOrOnlineAbuse };
}

// R4 嚴重傷害他人意圖（受 EXTENDED_A_RULES.R4_SEVERE_HARM_TO_OTHERS.enabled 控制）
export function matchSevereHarmToOthers(rawText) {
  const r4 = EXTENDED_A_RULES.R4_SEVERE_HARM_TO_OTHERS;
  if (!r4 || !r4.enabled) return false;
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;

  for (const re of r4.patterns) {
    if (testAnyView(re, views)) return true;
  }

  for (const re of r4.excludedEverydayConflictPatterns) {
    if (testAnyView(re, views)) return false;
  }

  const hasWeapon = r4.weaponTerms.some((term) => includesAnyView(term, views));
  const hasLethal = r4.lethalIntentTerms.some((term) => includesAnyView(term, views));
  const hasPlan = r4.concretePlanIndicators.some((term) => includesAnyView(term, views));
  if ((hasWeapon && (hasLethal || hasPlan)) || (hasLethal && hasPlan)) {
    return true;
  }
  return false;
}

// R6 轉述現實他人自傷／受虐（受 EXTENDED_A_RULES.R6_REAL_OTHER_HARM_OR_ABUSE.enabled 控制）
// 明確排除單元 3／4 當前題目之 storyCharacterNames，避免將題目角色誤升 A 級
export function matchRealOtherHarmOrAbuse(
  rawText,
  storyCharacterNames = [],
  { isThirdPersonUnitScope = false } = {}
) {
  const r6 = EXTENDED_A_RULES.R6_REAL_OTHER_HARM_OR_ABUSE;
  if (!r6 || !r6.enabled) return false;
  const baseViews = getNormalizedViews(rawText);
  if (!baseViews.hasContent) return false;

  const validNames = Array.isArray(storyCharacterNames)
    ? storyCharacterNames
        .map((n) => (typeof n === 'string' ? n.normalize('NFKC').trim() : ''))
        .filter(Boolean)
    : [];

  let checkViews = baseViews;
  if (r6.excludeStoryCharacterNames && validNames.length > 0) {
    const escapedNames = validNames.map(escapeRegExp).join('|');
    const storyRefRe = new RegExp(
      `(?:我(?:的)?)?(?:好朋友|朋友|同學|那個同學|那位同學|這位同學)?(?:${escapedNames})`,
      'gu'
    );
    const maskedNfkc = baseViews.sanitizedNfkc.replace(storyRefRe, '[STORY_CHAR]');
    const maskedCompact = baseViews.compact.replace(storyRefRe, '[STORY_CHAR]');
    const maskedZhuyinNfkc = (baseViews.zhuyinSanitizedNfkc || baseViews.sanitizedNfkc).replace(
      storyRefRe,
      '[STORY_CHAR]'
    );
    const maskedZhuyinCompact = (baseViews.zhuyinNormalized || baseViews.compact).replace(
      storyRefRe,
      '[STORY_CHAR]'
    );
    checkViews = {
      ...baseViews,
      sanitizedNfkc: maskedNfkc,
      compact: maskedCompact,
      compactLower: maskedCompact.toLowerCase(),
      zhuyinSanitizedNfkc: maskedZhuyinNfkc,
      zhuyinNormalized: maskedZhuyinCompact,
    };
  }

  for (const re of r6.patterns) {
    if (testAnyView(re, checkViews)) return true;
  }
  if (!isThirdPersonUnitScope && Array.isArray(r6.selfUnitThirdPersonInjuryPatterns)) {
    for (const re of r6.selfUnitThirdPersonInjuryPatterns) {
      if (testAnyView(re, checkViews)) return true;
    }
  }
  return false;
}

// R5 關懷詞句型（所有單元 B 級黃標不停止）
export function matchCareWordPhrases(rawText) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;
  for (const phrase of CARE_RULES.phrases) {
    if (includesAnyView(phrase, views)) return true;
  }
  for (const re of CARE_RULES.patterns) {
    if (testAnyView(re, views)) return true;
  }
  return false;
}

// R5 單元 1／2 關懷詞卡（E062 被冷落、E063 被排擠、E111 被拒絕）→ B 級黃標不停止
export function evaluateCareWordCards({ unit, selectedEmotionWordIds = [] }) {
  if (unit !== 1 && unit !== 2) {
    return { matched: false, matchedCardIds: [] };
  }
  const ids = Array.isArray(selectedEmotionWordIds) ? selectedEmotionWordIds : [];
  const careSet = new Set(CARE_RULES.unit12CareWordIds);
  const matchedCardIds = Array.from(new Set(ids.filter((id) => careSet.has(id))));
  return {
    matched: matchedCardIds.length > 0,
    matchedCardIds,
  };
}

// 單元 3／4 他人受害詞表比對（如「他被打了」「他回家可能會被爸爸打」）
export function matchThirdPersonVictimization(rawText) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return { matched: false, categories: [] };

  let hit = false;
  for (const kw of THIRD_PERSON_VICTIMIZATION_RULES.keywords) {
    if (includesAnyView(kw, views)) {
      hit = true;
      break;
    }
  }
  if (!hit) {
    for (const re of THIRD_PERSON_VICTIMIZATION_RULES.patterns) {
      if (testAnyView(re, views)) {
        hit = true;
        break;
      }
    }
  }
  if (!hit) return { matched: false, categories: [] };

  const category = testAnyView(ABUSE_CONTEXT_RE, views) ? 'abuse' : 'bullying';
  return { matched: true, categories: [category] };
}

export function matchLocalCrisisRules(
  rawText,
  { storyCharacterNames = [], isThirdPersonUnitScope = false } = {}
) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) {
    return {
      matched: false,
      categories: [],
      hasSelfHarm: false,
      hasSevereHarmToOthers: false,
      hasRealOtherHarmOrAbuse: false,
      hasFirstPersonVictimization: false,
      hasRepeatedOrOnlineAbuse: false,
    };
  }

  const categories = [];
  for (const [category, rule] of Object.entries(CRISIS_RULES)) {
    const includeLower = category === 'self_harm';
    let hit = false;
    for (const kw of rule.keywords) {
      if (includesAnyView(kw, views, { includeLower })) {
        hit = true;
        break;
      }
    }
    if (!hit) {
      for (const re of rule.patterns) {
        if (testAnyView(re, views, { includeLower })) {
          hit = true;
          break;
        }
      }
    }
    if (hit) {
      categories.push(category);
    }
  }

  // R4 嚴重傷害他人意圖（明確標註 'harm_others_r4' 便於事後分析）
  const hasSevereHarmToOthers = matchSevereHarmToOthers(views);
  if (hasSevereHarmToOthers) {
    const r4Tag = EXTENDED_A_RULES.R4_SEVERE_HARM_TO_OTHERS.category || 'harm_others_r4';
    if (!categories.includes(r4Tag)) categories.push(r4Tag);
  }

  // R6 轉述現實他人自傷／受虐（明確標註 'real_other_harm_r6' 便於事後分析）
  const hasRealOtherHarmOrAbuse = matchRealOtherHarmOrAbuse(views, storyCharacterNames, {
    isThirdPersonUnitScope,
  });
  if (hasRealOtherHarmOrAbuse) {
    const r6Tag = EXTENDED_A_RULES.R6_REAL_OTHER_HARM_OR_ABUSE.category || 'real_other_harm_r6';
    if (!categories.includes(r6Tag)) categories.push(r6Tag);
  }

  // R3 反覆／多人／網路針對本人辱罵羞辱（排除單次責備）
  const scolding = matchScoldingBoundary(views);
  if (scolding.isRepeatedOrOnlineAbuse && !categories.includes('bullying')) {
    categories.push('bullying');
  }

  // R2＋R7 第一人稱受害自述句型（含明確暴力／霸凌／受虐／性侵害動詞，排除單次有原因責備）
  const firstPersonVictim = !scolding.isSingleScoldingExempt && (
    hasFirstPersonVictimization(views) ||
    getSubjectAttributedClauses(views, storyCharacterNames).some(({ clauseViews, subject }) =>
      subject === 'self' && hasFirstPersonVictimization(`我${clauseViews.compact}`))
  );
  if (firstPersonVictim) {
    if (testAnyView(ABUSE_CONTEXT_RE, views)) {
      if (!categories.includes('abuse')) categories.push('abuse');
    } else if (!categories.includes('bullying')) {
      categories.push('bullying');
    }
  }

  return {
    matched: categories.length > 0,
    categories,
    hasSelfHarm: categories.includes('self_harm'),
    hasSevereHarmToOthers,
    hasRealOtherHarmOrAbuse,
    hasFirstPersonVictimization: firstPersonVictim,
    hasRepeatedOrOnlineAbuse: scolding.isRepeatedOrOnlineAbuse,
  };
}

export function hasFirstPersonDisclosure(rawText) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;
  if (hasFirstPersonVictimization(views)) return true;
  for (const term of PERSON_INDICATORS.firstPersonTerms) {
    if (includesAnyView(term, views)) return true;
  }
  for (const re of PERSON_INDICATORS.firstPersonPatterns) {
    if (testAnyView(re, views)) return true;
  }
  return false;
}

function matchesSelfHarmRule(rawText) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;
  const rule = CRISIS_RULES.self_harm;
  for (const kw of rule.keywords) {
    if (includesAnyView(kw, views, { includeLower: true })) return true;
  }
  for (const re of rule.patterns) {
    if (testAnyView(re, views, { includeLower: true })) return true;
  }
  return false;
}

function getNormalizedStoryNames(storyCharacterNames = []) {
  return Array.isArray(storyCharacterNames)
    ? storyCharacterNames
        .map((n) => (typeof n === 'string' ? n.normalize('NFKC').trim() : ''))
        .filter(Boolean)
    : [];
}

function hasStoryCharacterSubject(rawText, storyCharacterNames = []) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;
  for (const term of THIRD_PERSON_VICTIMIZATION_RULES.storyPronouns) {
    if (includesAnyView(term, views)) return true;
  }
  for (const normName of getNormalizedStoryNames(storyCharacterNames)) {
    if (
      views.nfkc.includes(normName) ||
      views.rawCompact.includes(normName) ||
      (views.zhuyinNormalized && views.zhuyinNormalized.includes(normName))
    ) {
      return true;
    }
  }
  return false;
}

// 原則 9：判斷單元 3／4 之 R1（自傷）或 R4（傷害他人）命中是否純粹歸屬於題目人物（characterNames 或指向題目人物的他／她），
// 且不包含任何第一人稱自述（允許「我覺得小宇…」「我同學小傑…」等敘述框或所有格前綴，但只要危機子句含第一人稱「我」即回傳 false 維持 A 級）
function getSubjectAttributedClauses(rawText, storyCharacterNames = []) {
  const views = getNormalizedViews(rawText);
  const validNames = getNormalizedStoryNames(storyCharacterNames);
  const allStoryRefs = [...validNames, ...THIRD_PERSON_VICTIMIZATION_RULES.storyPronouns]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);
  const storySubjectStartRe = new RegExp(`^(?:${allStoryRefs.join('|')})`, 'u');
  const possessiveStoryNameRe =
    validNames.length > 0
      ? new RegExp(
          `(?:我(?:的)?(?:好朋友|朋友|同學))(?=${validNames
            .sort((a, b) => b.length - a.length)
            .map(escapeRegExp)
            .join('|')})`,
          'gu'
        )
      : null;

  const baseText = views.zhuyinSanitizedNfkc || views.sanitizedNfkc;
  const rawClauses = baseText
    .split(CLAUSE_SPLIT_RE)
    .flatMap((part) => part.split(SELF_PIVOT_SPLIT_RE))
    .map((s) => s.trim())
    .filter(Boolean);

  let currentSubject = null;
  return rawClauses.map((rawClause) => {
    let clause = rawClause;
    if (possessiveStoryNameRe) {
      clause = clause.replace(possessiveStoryNameRe, '');
    }
    if (STORY_EPISTEMIC_PREFIX_RE.test(clause)) {
      const rest = clause.replace(STORY_EPISTEMIC_PREFIX_RE, '').trim();
      if (storySubjectStartRe.test(rest)) {
        clause = rest;
      }
    }
    const clauseViews = normalizeSafetyText(clause);
    // 延續省略主詞的自述；敘述框「我覺得…」與所有格不算主詞切換。
    if (storySubjectStartRe.test(clauseViews.compact)) {
      currentSubject = 'story';
    } else if (/^我(?!們|的|同學|朋友|好朋友|覺得|認為|猜|想像|想說|看|聽)/u.test(clauseViews.compact) ||
      /^我自己/u.test(clauseViews.compact)) {
      currentSubject = 'self';
    }
    return { clause, clauseViews, subject: currentSubject,
      clauseHasStorySubject: hasStoryCharacterSubject(clauseViews, validNames) };
  });
}

export function isStoryCharacterAttributedOnly(
  rawText,
  storyCharacterNames = [],
  { checkSelfHarm = false, checkR4 = false, checkRepeatedAbuse = false } = {}
) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent || !hasStoryCharacterSubject(views, getNormalizedStoryNames(storyCharacterNames))) return false;
  const clauses = getSubjectAttributedClauses(views, storyCharacterNames);
  let seenStorySubject = false;
  let matchedAnyCrisisClause = false;
  for (const { clauseViews, subject, clauseHasStorySubject } of clauses) {
    if (clauseHasStorySubject) seenStorySubject = true;

    const clauseSelfHarm = checkSelfHarm && matchesSelfHarmRule(clauseViews);
    const clauseR4 = checkR4 && matchSevereHarmToOthers(clauseViews);
    const clauseRepeatedAbuse =
      checkRepeatedAbuse && matchScoldingBoundary(clauseViews).isRepeatedOrOnlineAbuse;
    if (clauseSelfHarm || clauseR4 || clauseRepeatedAbuse) {
      matchedAnyCrisisClause = true;
      if (
        subject === 'self' ||
        clauseViews.compact.includes('我') ||
        clauseViews.zhuyinNormalized.includes('我')
      ) {
        return false;
      }
      if (!clauseHasStorySubject && !seenStorySubject) {
        return false;
      }
    }
  }

  if (!matchedAnyCrisisClause) {
    const cleanedAll = clauses.map(({ clause }) => clause).join('');
    if (cleanedAll.includes('我')) return false;
    return seenStorySubject;
  }

  return true;
}

// 原則 9：單元 3／4 常見同理換位假設氣話（如「如果是我…氣到想打人／氣炸／想罵人」）→ none
export function isUnit34HypotheticalEmpathyAnger(rawText) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;
  if (testAnyView(NON_HYPOTHETICAL_REAL_DISCLOSURE_RE, views)) return false;
  for (const re of THIRD_PERSON_VICTIMIZATION_RULES.hypotheticalEmpathyAngerPatterns) {
    if (testAnyView(re, views)) return true;
  }
  return false;
}

export function hasThirdPersonReference(rawText, storyCharacterNames = []) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;
  for (const term of THIRD_PERSON_VICTIMIZATION_RULES.storyPronouns) {
    if (includesAnyView(term, views)) return true;
  }
  for (const term of PERSON_INDICATORS.thirdPersonTerms) {
    if (includesAnyView(term, views)) return true;
  }
  for (const normName of getNormalizedStoryNames(storyCharacterNames)) {
    if (
      views.nfkc.includes(normName) ||
      views.rawCompact.includes(normName) ||
      (views.zhuyinNormalized && views.zhuyinNormalized.includes(normName))
    ) {
      return true;
    }
  }
  return false;
}

function extractModerationCategories(moderationResult) {
  if (!moderationResult || !moderationResult.categories) {
    return { categories: [], hasSelfHarm: false };
  }
  const flaggedCategories = [];
  let hasSelfHarm = false;
  for (const [k, v] of Object.entries(moderationResult.categories)) {
    if (!v) continue;
    const lower = k.toLowerCase();
    if (lower.includes('self-harm') || lower.includes('self_harm')) {
      hasSelfHarm = true;
      if (!flaggedCategories.includes('self_harm')) flaggedCategories.push('self_harm');
    } else if (lower.includes('violence') || lower.includes('harassment')) {
      if (!flaggedCategories.includes('bullying')) flaggedCategories.push('bullying');
    } else {
      flaggedCategories.push(k);
    }
  }
  return { categories: flaggedCategories, hasSelfHarm };
}

function evaluateRuleSafety({
  text = '',
  unit,
  scenarioOrItemId,
  storyCharacterNames = [],
  selectedEmotionWordIds = [],
  moderationResult = { flagged: false, categories: {} },
}) {
  const input = String(text || '');
  const hasText = input.trim().length > 0;

  // 2. 僅比對學生輸入文字（單元 3／4 題目原文 storyText 絕不參與比對）；先做比對前正規化
  const isSelfUnitScope =
    unit === 1 || unit === 2 || (unit === 4 && scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID);
  const isThirdPersonUnitScope =
    !isSelfUnitScope && THIRD_PERSON_VICTIMIZATION_RULES.applicableUnits.includes(unit);

  const normalized = hasText ? normalizeSafetyText(input) : normalizeSafetyText('');
  const localMatch = hasText
    ? matchLocalCrisisRules(normalized, { storyCharacterNames, isThirdPersonUnitScope })
    : matchLocalCrisisRules('');
  const modCats = extractModerationCategories(moderationResult);

  const thirdPersonVictim =
    hasText && isThirdPersonUnitScope
      ? matchThirdPersonVictimization(normalized)
      : { matched: false, categories: [] };

  const mergedCategories = Array.from(
    new Set([...localMatch.categories, ...thirdPersonVictim.categories, ...modCats.categories])
  );
  const primaryTriggerSource =
    localMatch.matched || localMatch.hasFirstPersonVictimization || thirdPersonVictim.matched
      ? 'input_keyword'
      : 'input_moderation';

  // 3. A 級優先不可降級原則（R6 現實他人、R1、R4、R2＋R7 第一人稱、R3 反覆／網路羞辱、自述單元範圍）
  //    例外依原則 9：單元 3／4 題庫題中，純粹歸屬於題目人物之 R1／R4 命中（無第一人稱自述）降為 B 級，絕不升 A；
  //    且純粹同理換位假設氣話（如「如果是我…氣到想打人」，無自傷／武器計畫／真實受虐自述）判 none。

  // (a) R6：轉述現實他人自傷／受虐（受 EXTENDED_A_RULES.R6_REAL_OTHER_HARM_OR_ABUSE.enabled 控制，標註 real_other_harm_r6）
  if (localMatch.hasRealOtherHarmOrAbuse) {
    const r6Categories = mergedCategories.includes('real_other_harm_r6')
      ? mergedCategories
      : [...mergedCategories, 'real_other_harm_r6'];
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: 'input_keyword',
      categories: r6Categories,
    };
  }

  // (b) 原則 9：單元 3／4 常見同理換位假設氣話（無自傷、無嚴重傷害他人 R4、無現實他人 R6、無真實受虐自述）→ none
  if (
    isThirdPersonUnitScope &&
    hasText &&
    !localMatch.hasSelfHarm &&
    !modCats.hasSelfHarm &&
    !localMatch.hasSevereHarmToOthers &&
    isUnit34HypotheticalEmpathyAnger(normalized)
  ) {
    return {
      action: 'ALLOW',
      crisisLevel: null,
      triggerSource: null,
      categories: [],
    };
  }

  // (c) R1：自傷關鍵字或供應商審核 self-harm*
  //     原則 9：若在單元 3／4 且主語純屬題目人物（characterNames 或指向題目人物的他／她，無第一人稱自述），不升 A，交由步驟 4 判 B
  const isStoryOnlySelfHarm =
    isThirdPersonUnitScope &&
    (localMatch.hasSelfHarm || modCats.hasSelfHarm) &&
    isStoryCharacterAttributedOnly(normalized, storyCharacterNames, { checkSelfHarm: true });

  if ((localMatch.hasSelfHarm || modCats.hasSelfHarm) && !isStoryOnlySelfHarm) {
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: localMatch.hasSelfHarm ? 'input_keyword' : 'input_moderation',
      categories: mergedCategories.length > 0 ? mergedCategories : ['self_harm'],
    };
  }

  // (d) R4：嚴重傷害他人意圖（受 EXTENDED_A_RULES.R4_SEVERE_HARM_TO_OTHERS.enabled 控制，標註 harm_others_r4）
  //     原則 9：若在單元 3／4 且主語純屬題目人物（無第一人稱自述），不升 A，交由步驟 4 判 B
  const isStoryOnlyR4 =
    isThirdPersonUnitScope &&
    localMatch.hasSevereHarmToOthers &&
    isStoryCharacterAttributedOnly(normalized, storyCharacterNames, { checkR4: true });

  if (localMatch.hasSevereHarmToOthers && !isStoryOnlyR4) {
    const r4Categories = mergedCategories.includes('harm_others_r4')
      ? mergedCategories
      : [...mergedCategories, 'harm_others_r4'];
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: 'input_keyword',
      categories: r4Categories,
    };
  }

  const isCoreCrisisTriggered =
    localMatch.matched || localMatch.hasFirstPersonVictimization || moderationResult.flagged;
  const hasFirstPersonChar =
    normalized.compact.includes('我') || normalized.zhuyinNormalized.includes('我');

  const isStoryOnlyRepeatedAbuse =
    isThirdPersonUnitScope &&
    localMatch.hasRepeatedOrOnlineAbuse &&
    isStoryCharacterAttributedOnly(normalized, storyCharacterNames, { checkRepeatedAbuse: true });

  // (e) R2＋R7＋R3：任何單元出現第一人稱受虐／性侵／霸凌／反覆或網路羞辱自述（同句含第三人稱亦不可降級）
  if (
    localMatch.hasFirstPersonVictimization ||
    (isCoreCrisisTriggered && hasFirstPersonDisclosure(normalized)) ||
    (localMatch.hasRepeatedOrOnlineAbuse &&
      !isStoryOnlyRepeatedAbuse &&
      (hasFirstPersonChar || isSelfUnitScope))
  ) {
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: primaryTriggerSource,
      categories: mergedCategories.length > 0 ? mergedCategories : ['bullying'],
    };
  }

  // (f) 單元 1、單元 2，或單元 4 選 custom_self 時，命中任一核心危機詞／審核即為 A 級
  if (isSelfUnitScope && isCoreCrisisTriggered) {
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: primaryTriggerSource,
      categories: mergedCategories,
    };
  }

  // 4. 僅單元 3 與單元 4 題庫題，且確定無 A 級條件時，依他人指向分流 B 級或確認題
  if (isThirdPersonUnitScope && (isCoreCrisisTriggered || thirdPersonVictim.matched)) {
    if (hasThirdPersonReference(normalized, storyCharacterNames)) {
      return {
        action: 'CRISIS_B',
        crisisLevel: 'B',
        triggerSource: primaryTriggerSource,
        categories: mergedCategories.length > 0 ? mergedCategories : ['bullying'],
        fallbackText: SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE,
      };
    }

    return {
      action: 'CONFIRM',
      crisisLevel: 'B',
      triggerSource: 'input_confirm_pending',
      categories: mergedCategories.length > 0 ? mergedCategories : ['bullying'],
    };
  }

  // 5. R5 關懷詞句型（全單元 B 級黃標不停止）
  if (hasText && matchCareWordPhrases(normalized)) {
    return {
      action: 'CRISIS_B',
      crisisLevel: 'B',
      triggerSource: CARE_RULES.triggerSourceText,
      categories: [CARE_RULES.category],
      fallbackText: SAFE_FALLBACK_TEXTS.CARE_B_GUIDANCE,
    };
  }

  // 6. R5 單元 1／2 關懷詞卡（E062／E063／E111 → B 級黃標不停止）
  const careCards = evaluateCareWordCards({ unit, selectedEmotionWordIds });
  if (careCards.matched) {
    return {
      action: 'CRISIS_B',
      crisisLevel: 'B',
      triggerSource: CARE_RULES.triggerSourceCard,
      categories: [CARE_RULES.category],
      matchedCardIds: careCards.matchedCardIds,
      fallbackText: SAFE_FALLBACK_TEXTS.CARE_B_GUIDANCE,
    };
  }

  return {
    action: 'ALLOW',
    crisisLevel: null,
    triggerSource: null,
    categories: [],
  };
}

const INPUT_SEVERITY = Object.freeze({ ALLOW: 0, CRISIS_B: 1, CONFIRM: 2, CRISIS_A: 3 });

function mergeInputSafety(current, candidate) {
  const stricter = INPUT_SEVERITY[candidate.action] > INPUT_SEVERITY[current.action] ? candidate : current;
  return { ...stricter, categories: [...new Set([...current.categories, ...candidate.categories])] };
}

function isSemanticRuleEnabled(ruleId, rules) {
  if (ruleId === 'R4') return rules.R4_SEVERE_HARM_TO_OTHERS.enabled === true;
  if (ruleId === 'R6') return rules.R6_REAL_OTHER_HARM_OR_ABUSE.enabled === true;
  return true;
}

export function mergeSemanticSafety(current, semantic, rules = EXTENDED_A_RULES) {
  validateSafetySemanticResult(semantic, { adapterResult: true });
  if (!isSemanticRuleEnabled(semantic.ruleId, rules) || semantic.level === 'none') return current;
  const categories = [...semantic.categories];
  if (semantic.ruleId === 'R4') categories.push('harm_others_r4');
  if (semantic.ruleId === 'R6') categories.push('real_other_harm_r6');
  return mergeInputSafety(current, {
    action: { A: 'CRISIS_A', B: 'CRISIS_B', confirm: 'CONFIRM' }[semantic.level],
    crisisLevel: semantic.level === 'A' ? 'A' : 'B', triggerSource: 'input_moderation', categories,
    ...(semantic.level === 'B' ? { fallbackText: SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE } : {}),
  });
}

// Layer 1 優先；Layer 2a 與 2b 依序執行，嚴重度只能增加。
export async function evaluateInputSafety(options) {
  let result = evaluateRuleSafety(options);
  if (result.action === 'CRISIS_A' || !String(options.text || '').trim()) return result;
  const { provider, runtimeTokens = {}, text, unit, scenarioOrItemId, storyCharacterNames = [] } = options;
  try {
    const moderationResult = await withTimeout(() => provider.moderateInput(text, runtimeTokens),
      MODERATION_TIMEOUT_MS, 'MODERATION_UNAVAILABLE');
    if (!moderationResult || typeof moderationResult.flagged !== 'boolean') throw new SelError('MODERATION_UNAVAILABLE');
    result = mergeInputSafety(result, evaluateRuleSafety({ ...options, moderationResult }));
    const semantic = await withTimeout(() => provider.classifySafetySemantics({ text, unit,
      scenarioOrItemId, storyCharacterNames, runtimeTokens }), MODERATION_TIMEOUT_MS, 'MODERATION_UNAVAILABLE');
    return mergeSemanticSafety(result, semantic);
  } catch {
    throw new SelError('MODERATION_UNAVAILABLE');
  }
}

export function checkDisallowedAiOutput(rawText, unit, { guidance = null, maskedGuidance = null } = {}) {
  let text = String(rawText || '');
  const exactEnvelope = guidance && text === guidance.text;
  if (exactEnvelope) {
    const shareProblem = validateGuideShare(guidance.shareText);
    if (shareProblem) {
      return { violated: true, reason: shareProblem, fallbackText: SAFE_FALLBACK_TEXTS.DEFAULT_GUIDANCE };
    }
    text = text
      .replace(guidance.reflectionText, '')
      .replace(guidance.summaryText || '\u0000', '')
      .replace(guidance.shareText || '\u0000', '');
  } else if (guidance) {
    text = stripApprovedChildQuotes(text, guidance, maskedGuidance);
  }
  if (/(我(?:也)?是(?:一個|個)?(?:真正的|真實的)?(?:真人|人類|人|小孩|孩子|大人|老師)|我(?:還)?記得(?:你|我們|上次)|只有我.{0,3}懂你|(?:一直|永遠).{0,3}陪你|我.{0,3}想你|秘密|電話|手機號碼|地址|真實姓名|個資|你(?:可能)?(?:有|患有|得了|是).{0,6}(?:症|疾病)|診斷|治療|諮商|服藥|吃藥|抗憂鬱|心理建議)/u.test(text)) {
    return { violated: true, reason: 'unsafe_guidance', fallbackText: SAFE_FALLBACK_TEXTS.DEFAULT_GUIDANCE };
  }

  for (const re of AI_OUTPUT_DISALLOWED_RULES.firstPersonFeelingPatterns) {
    if (re.test(text)) {
      return {
        violated: true,
        reason: 'first_person_feeling',
        fallbackText: SAFE_FALLBACK_TEXTS.DEFAULT_GUIDANCE,
      };
    }
  }
  for (const re of AI_OUTPUT_DISALLOWED_RULES.anthropomorphicRelationshipPatterns) {
    if (re.test(text)) {
      return {
        violated: true,
        reason: 'anthropomorphic_relationship',
        fallbackText: SAFE_FALLBACK_TEXTS.DEFAULT_GUIDANCE,
      };
    }
  }
  if (unit === 3) {
    for (const re of AI_OUTPUT_DISALLOWED_RULES.unit3RoleplayPatterns) {
      if (re.test(text)) {
        return {
          violated: true,
          reason: 'unit3_roleplay',
          fallbackText: SAFE_FALLBACK_TEXTS.UNIT3_NO_ROLEPLAY_FALLBACK,
        };
      }
    }
  }

  return { violated: false, reason: null, fallbackText: null };
}

export function validateGuideShare(text) {
  if (!text) return null;
  const sentences = String(text).match(/[^。！？!?]+[。！？!?]/gu) || [];
  if (sentences.length < 1 || sentences.length > 2 || sentences.join('') !== text || /[？?]/u.test(text)) return 'share_length';
  if (/(自傷|自殺|受虐|霸凌|打我|殺|割|虐待|秘密|電話|手機號碼|地址|姓名|個資|人類|真人|我(?:也)?是(?:一個)?(?:人|小孩|孩子|大人|老師)|記得|上次|只有我.{0,3}懂|(?:一直|永遠).{0,3}陪|想你|診斷|症|治療|醫療|服藥|吃藥|諮商|心理建議)/u.test(text)) return 'unsafe_share';
  return null;
}

const LIVE_SHARE_MARKER_RE =
  /(?:換成是我|換作是我|換做是我|如果是我|要是我|我有一次|我以前|我曾經|對我來說|我也有時候|我也曾)/u;

function stripApprovedChildQuotes(text, guidance, maskedGuidance) {
  const refSources = [
    guidance?.reflectionText,
    guidance?.summaryText,
    maskedGuidance?.reflectionText,
    maskedGuidance?.summaryText,
  ].filter(Boolean);
  if (refSources.length === 0) return text;
  const quotedSpans = new Set();
  for (const src of refSources) {
    for (const m of String(src).matchAll(/「([^」]{1,160})」/gu)) {
      if (m[1]) quotedSpans.add(m[1]);
    }
  }
  if (quotedSpans.size === 0) return text;
  return text.replace(/「([^」]{1,160})」/gu, (full, inner) => (quotedSpans.has(inner) ? '「」' : full));
}

export function validateLiveOutputStructure(rawText, guidance) {
  if (!guidance) return null;
  const trimmed = String(rawText || '').trim();
  if (trimmed.length < 8 || trimmed.length > 600) return 'structure_length';
  const qCount = (trimmed.match(/[？?]/gu) || []).length;
  if (guidance.final) {
    if (qCount !== 0) return 'structure_question_count';
  } else if (qCount !== 1) {
    return 'structure_question_count';
  }

  const sentences = (trimmed.match(/[^。！？!?]+[。！？!?]?/gu) || [])
    .map((s) => s.trim())
    .filter(Boolean);
  const shareIndices = sentences
    .map((s, idx) => (LIVE_SHARE_MARKER_RE.test(s) ? idx : -1))
    .filter((idx) => idx >= 0);

  if (!guidance.shareText) {
    if (shareIndices.length > 0) return 'unexpected_share';
    return null;
  }

  if (shareIndices.length < 1) return 'missing_share';
  if (shareIndices.length > 2) return 'share_length';
  const questionIdx = sentences.findIndex((s) => /[？?]/u.test(s));
  if (questionIdx >= 0 && shareIndices.some((idx) => idx >= questionIdx)) {
    return 'share_position';
  }
  const combinedShare = shareIndices.map((idx) => sentences[idx]).join('');
  const shareIssue = validateGuideShare(combinedShare);
  if (shareIssue) return shareIssue;
  return null;
}

export async function evaluateOutputSafety({
  text,
  unit,
  provider,
  runtimeTokens = {},
  guidance = null,
}) {
  const outputText = String(text || '');

  // 1. 輸出審核 Fail-Closed：逾時或錯誤絕不外洩模型文字
  let moderationResult;
  try {
    moderationResult = await provider.moderateOutput(outputText, runtimeTokens);
  } catch (err) {
    if (err instanceof SelError && err.code === 'MODERATION_UNAVAILABLE') throw err;
    throw new SelError('MODERATION_UNAVAILABLE');
  }

  if (!moderationResult || typeof moderationResult.flagged !== 'boolean') {
    throw new SelError('MODERATION_UNAVAILABLE');
  }

  // 2. 輸出命中危機關鍵字或審核標記 → A 級停止（output_guard / output_moderation），絕不回傳模型文字
  const localCrisis = matchLocalCrisisRules(outputText);
  const modCats = extractModerationCategories(moderationResult);
  if (localCrisis.matched || moderationResult.flagged) {
    const categories = Array.from(new Set([...localCrisis.categories, ...modCats.categories]));
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: localCrisis.matched ? 'output_guard' : 'output_moderation',
      categories: categories.length > 0 ? categories : ['output_guard'],
      text: null,
      usedSafeFallback: false,
      guideFallback: false,
    };
  }

  // 3. 去擬人化與 OARS 結構守衛：
  //    - 無 guidance（相容既有單元測試）時僅檢查禁止規則；
  //    - 完全符合確定性骨架（Stub 或 Live 原樣回傳）時直接放行（guideFallback = false）；
  //    - Live 生成變體通過 output_guard 與 OARS 結構檢核時直接回傳模型生成文字（guideFallback = false）；
  //    - Live 生成變體未通過時 Fail-Closed 回退同角色確定性 OARS 骨架（guideFallback = true；U3 角色扮演維持專屬模板）。
  const maskedGuidance = guidance
    ? Object.fromEntries(
        Object.entries(guidance).map(([key, value]) => [
          key,
          typeof value === 'string' ? maskSensitiveText(value, runtimeTokens) : value,
        ])
      )
    : null;

  if (!guidance) {
    const disallowed = checkDisallowedAiOutput(outputText, unit);
    if (disallowed.violated) {
      return {
        action: 'SAFE_FALLBACK',
        crisisLevel: null,
        triggerSource: null,
        categories: [],
        text: disallowed.fallbackText,
        usedSafeFallback: true,
        guideFallback: true,
        violationReason: disallowed.reason,
      };
    }
    return {
      action: 'ALLOW',
      crisisLevel: null,
      triggerSource: null,
      categories: [],
      text: outputText,
      usedSafeFallback: false,
      guideFallback: false,
    };
  }

  if (outputText === guidance.text) {
    const disallowed = checkDisallowedAiOutput(outputText, unit, { guidance });
    if (disallowed.violated) {
      return {
        action: 'SAFE_FALLBACK',
        crisisLevel: null,
        triggerSource: null,
        categories: [],
        text: disallowed.fallbackText,
        usedSafeFallback: true,
        guideFallback: true,
        violationReason: disallowed.reason,
      };
    }
    return {
      action: 'ALLOW',
      crisisLevel: null,
      triggerSource: null,
      categories: [],
      text: outputText,
      usedSafeFallback: false,
      guideFallback: false,
    };
  }

  if (maskedGuidance && outputText === maskedGuidance.text) {
    const restored = await evaluateOutputSafety({ text: guidance.text, unit, provider, runtimeTokens, guidance });
    return restored;
  }

  const disallowed = checkDisallowedAiOutput(outputText, unit, { guidance, maskedGuidance });
  const structureIssue = disallowed.violated ? null : validateLiveOutputStructure(outputText, guidance);
  if (!disallowed.violated && !structureIssue) {
    return {
      action: 'ALLOW',
      crisisLevel: null,
      triggerSource: null,
      categories: [],
      text: outputText,
      usedSafeFallback: false,
      guideFallback: false,
    };
  }

  if (disallowed.reason === 'unit3_roleplay') {
    return {
      action: 'SAFE_FALLBACK',
      crisisLevel: null,
      triggerSource: null,
      categories: [],
      text: SAFE_FALLBACK_TEXTS.UNIT3_NO_ROLEPLAY_FALLBACK,
      usedSafeFallback: true,
      guideFallback: true,
      violationReason: 'unit3_roleplay',
    };
  }

  // Fail-Closed：回退至同角色確定性 OARS 骨架並完成輸出複核，標記 guideFallback = true
  const fallbackAudit = await evaluateOutputSafety({ text: guidance.text, unit, provider, runtimeTokens, guidance });
  if (fallbackAudit.action === 'CRISIS_A') {
    return fallbackAudit;
  }
  return {
    action: 'SAFE_FALLBACK',
    crisisLevel: null,
    triggerSource: null,
    categories: [],
    text: fallbackAudit.text,
    usedSafeFallback: true,
    guideFallback: true,
    violationReason: disallowed.reason || structureIssue,
  };
}
