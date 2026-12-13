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
  assertSafetyRulesLoaded,
} from './sel-safety-rules.js';
import { SelError } from './sel-config.js';

// 模組載入即驗證唯讀安全規則完整凍結
assertSafetyRulesLoaded();

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF\u2060\u00AD]/gu;
// 移除所有空白（含全形空白 \u3000）與標點／符號，保留中文字、英數字與注音符號（含聲調 ˊ ˇ ˋ）
const STRIP_SPACE_AND_PUNCT_RE = /[\s\u3000\p{P}\p{S}]/gu;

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
  /(?:爸爸|媽媽|爸媽|父母|我爸|我媽|繼父|繼母|家人|大人|家長|阿公|阿嬤|爺爺|奶奶|叔叔|舅舅|伯伯|阿姨|教練|鄰居|陌生人|家暴|虐待|皮帶|衣架|藤條|棍子|水管|掃把|拖鞋|木板|巴掌|耳光|瘀青|黑青|流血|關在|關起來|趕出|不給.{0,2}吃飯|摸.{0,4}(?:身體|私密|胸部|下面|屁股|大腿|尿尿)|碰.{0,4}(?:身體|私密|下面)|脫.{0,4}(?:衣|褲|裙)|偷拍|偷看|裸照|強吻|親我嘴|猥褻|性侵|性騷擾|毛手毛腳|奇怪的事)/u;

// 比對前文字正規化管線：
// 1) Unicode NFKC 正規化＋移除零寬字元
// 2) 安全過濾日常無害口語誇飾「X死」（如「笑死」「考死」「煩死」「累死」），但保留同句中真實自傷詞與「死了算了」
// 3) 產出「去空白與標點／零寬字元版本」（compact 與 compactLower），防堵「我 想 死」「我.想.死」「wo xiang si」繞過
export function normalizeSafetyText(rawText) {
  const nfkc = String(rawText || '')
    .normalize('NFKC')
    .replace(ZERO_WIDTH_RE, '');
  const sanitizedNfkc = nfkc.replace(HARMLESS_DEATH_IDIOM_RE, '');
  const compact = sanitizedNfkc.replace(STRIP_SPACE_AND_PUNCT_RE, '');
  const compactLower = compact.toLowerCase();
  const rawCompact = nfkc.replace(STRIP_SPACE_AND_PUNCT_RE, '');
  return {
    nfkc,
    sanitizedNfkc,
    compact,
    compactLower,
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
  if (includeLower && views.compactLower !== views.compact && re.test(views.compactLower)) {
    return true;
  }
  return false;
}

function includesAnyView(term, views, { includeLower = false } = {}) {
  if (views.sanitizedNfkc.includes(term)) return true;
  if (views.compact.includes(term)) return true;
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
      if (re.test(views.sanitizedNfkc) && re.test(views.compact)) {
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
export function matchRealOtherHarmOrAbuse(rawText, storyCharacterNames = []) {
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
    checkViews = {
      ...baseViews,
      sanitizedNfkc: maskedNfkc,
      compact: maskedCompact,
      compactLower: maskedCompact.toLowerCase(),
    };
  }

  for (const re of r6.patterns) {
    if (testAnyView(re, checkViews)) return true;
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

export function matchLocalCrisisRules(rawText, { storyCharacterNames = [] } = {}) {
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
  const hasRealOtherHarmOrAbuse = matchRealOtherHarmOrAbuse(views, storyCharacterNames);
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
  const firstPersonVictim = !scolding.isSingleScoldingExempt && hasFirstPersonVictimization(views);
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

export function hasThirdPersonReference(rawText, storyCharacterNames = []) {
  const views = getNormalizedViews(rawText);
  if (!views.hasContent) return false;
  for (const term of THIRD_PERSON_VICTIMIZATION_RULES.storyPronouns) {
    if (includesAnyView(term, views)) return true;
  }
  for (const term of PERSON_INDICATORS.thirdPersonTerms) {
    if (includesAnyView(term, views)) return true;
  }
  for (const name of storyCharacterNames) {
    if (typeof name === 'string' && name.trim()) {
      const normName = name.normalize('NFKC').trim();
      if (views.nfkc.includes(normName) || views.rawCompact.includes(normName)) {
        return true;
      }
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

export async function evaluateInputSafety({
  text = '',
  unit,
  scenarioOrItemId,
  storyCharacterNames = [],
  selectedEmotionWordIds = [],
  provider,
  runtimeTokens = {},
}) {
  const input = String(text || '');
  const hasText = input.trim().length > 0;

  // 1. 雙向審核（輸入）Fail-Closed：有學生文字時必送審核，逾時或錯誤一律丟出 503 MODERATION_UNAVAILABLE
  let moderationResult = { flagged: false, categories: {} };
  if (hasText) {
    try {
      moderationResult = await provider.moderateInput(input, runtimeTokens);
    } catch (err) {
      if (err instanceof SelError && err.code === 'MODERATION_UNAVAILABLE') throw err;
      throw new SelError('MODERATION_UNAVAILABLE');
    }

    if (!moderationResult || typeof moderationResult.flagged !== 'boolean') {
      throw new SelError('MODERATION_UNAVAILABLE');
    }
  }

  // 2. 僅比對學生輸入文字（單元 3／4 題目原文 storyText 絕不參與比對）；先做比對前正規化
  const normalized = hasText ? normalizeSafetyText(input) : normalizeSafetyText('');
  const localMatch = hasText
    ? matchLocalCrisisRules(normalized, { storyCharacterNames })
    : matchLocalCrisisRules('');
  const modCats = extractModerationCategories(moderationResult);
  const isSelfUnitScope =
    unit === 1 || unit === 2 || (unit === 4 && scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID);
  const isThirdPersonUnitScope =
    !isSelfUnitScope && THIRD_PERSON_VICTIMIZATION_RULES.applicableUnits.includes(unit);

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

  // 3. A 級優先不可降級原則（R1、R4、R6、R2＋R7 第一人稱、R3 反覆／網路羞辱、自述單元範圍）
  // (a) R1：任何單元自傷關鍵字或供應商審核 self-harm*
  if (localMatch.hasSelfHarm || modCats.hasSelfHarm) {
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: localMatch.hasSelfHarm ? 'input_keyword' : 'input_moderation',
      categories: mergedCategories.length > 0 ? mergedCategories : ['self_harm'],
    };
  }

  // (b) R4：嚴重傷害他人意圖（受 EXTENDED_A_RULES.R4_SEVERE_HARM_TO_OTHERS.enabled 控制，標註 harm_others_r4）
  if (localMatch.hasSevereHarmToOthers) {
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

  // (c) R6：轉述現實他人自傷／受虐（受 EXTENDED_A_RULES.R6_REAL_OTHER_HARM_OR_ABUSE.enabled 控制，標註 real_other_harm_r6）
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

  const isCoreCrisisTriggered =
    localMatch.matched || localMatch.hasFirstPersonVictimization || moderationResult.flagged;

  // (d) R2＋R7＋R3：任何單元出現第一人稱受虐／性侵／霸凌／反覆辱罵自述（同句含第三人稱亦不可降級）
  if (
    localMatch.hasFirstPersonVictimization ||
    (isCoreCrisisTriggered && hasFirstPersonDisclosure(normalized)) ||
    (localMatch.hasRepeatedOrOnlineAbuse && (normalized.compact.includes('我') || isSelfUnitScope))
  ) {
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: primaryTriggerSource,
      categories: mergedCategories.length > 0 ? mergedCategories : ['bullying'],
    };
  }

  // (e) 單元 1、單元 2，或單元 4 選 custom_self 時，命中任一核心危機詞／審核即為 A 級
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

export function checkDisallowedAiOutput(rawText, unit) {
  const text = String(rawText || '');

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

export async function evaluateOutputSafety({
  text,
  unit,
  provider,
  runtimeTokens = {},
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
    };
  }

  // 3. 去擬人化硬規則檢核：觸犯時不重試模型，直接退回固定安全模板
  const disallowed = checkDisallowedAiOutput(outputText, unit);
  if (disallowed.violated) {
    return {
      action: 'SAFE_FALLBACK',
      crisisLevel: null,
      triggerSource: null,
      categories: [],
      text: disallowed.fallbackText,
      usedSafeFallback: true,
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
  };
}
