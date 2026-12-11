// WithU 兒童 SEL v3 — 雙向審核（Fail-Closed）、A 級優先不可降級判定與去擬人化守衛（必修 6、10＋Research v1 §3）

import { CUSTOM_SELF_SCENARIO_ID } from '../shared/sel-contract.js';
import {
  AI_OUTPUT_DISALLOWED_RULES,
  CRISIS_RULES,
  PERSON_INDICATORS,
  SAFE_FALLBACK_TEXTS,
  assertSafetyRulesLoaded,
} from './sel-safety-rules.js';
import { SelError } from './sel-config.js';

// 模組載入即驗證唯讀安全規則完整凍結
assertSafetyRulesLoaded();

const ABUSE_CONTEXT_RE =
  /(?:爸爸|媽媽|爸媽|家人|大人|家長|家暴|虐待|摸私密|碰私密|猥褻|性侵|關起來)/u;

export function hasFirstPersonVictimization(rawText) {
  const text = String(rawText || '');
  if (!text.trim()) return false;
  for (const re of PERSON_INDICATORS.firstPersonVictimizationPatterns) {
    if (re.test(text)) return true;
  }
  return false;
}

export function matchLocalCrisisRules(rawText) {
  const text = String(rawText || '');
  if (!text.trim()) {
    return {
      matched: false,
      categories: [],
      hasSelfHarm: false,
      hasFirstPersonVictimization: false,
    };
  }

  const categories = [];
  for (const [category, rule] of Object.entries(CRISIS_RULES)) {
    let hit = false;
    for (const kw of rule.keywords) {
      if (text.includes(kw)) {
        hit = true;
        break;
      }
    }
    if (!hit) {
      for (const re of rule.patterns) {
        if (re.test(text)) {
          hit = true;
          break;
        }
      }
    }
    if (hit) {
      categories.push(category);
    }
  }

  // 第一人稱受害自述句型（含明確暴力／霸凌／受虐動詞）獨立觸發危機，無須先命中其他關鍵字
  const firstPersonVictim = hasFirstPersonVictimization(text);
  if (firstPersonVictim) {
    if (ABUSE_CONTEXT_RE.test(text)) {
      if (!categories.includes('abuse')) categories.push('abuse');
    } else if (categories.length === 0) {
      categories.push('bullying');
    }
  }

  return {
    matched: categories.length > 0,
    categories,
    hasSelfHarm: categories.includes('self_harm'),
    hasFirstPersonVictimization: firstPersonVictim,
  };
}

export function hasFirstPersonDisclosure(rawText) {
  const text = String(rawText || '');
  if (!text.trim()) return false;
  if (hasFirstPersonVictimization(text)) return true;
  for (const term of PERSON_INDICATORS.firstPersonTerms) {
    if (text.includes(term)) return true;
  }
  for (const re of PERSON_INDICATORS.firstPersonPatterns) {
    if (re.test(text)) return true;
  }
  return false;
}

export function hasThirdPersonReference(rawText, storyCharacterNames = []) {
  const text = String(rawText || '');
  if (!text.trim()) return false;
  for (const term of PERSON_INDICATORS.thirdPersonTerms) {
    if (text.includes(term)) return true;
  }
  for (const name of storyCharacterNames) {
    if (typeof name === 'string' && name.trim() && text.includes(name.trim())) {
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

export async function evaluateInputSafety({
  text,
  unit,
  scenarioOrItemId,
  storyCharacterNames = [],
  provider,
  runtimeTokens = {},
}) {
  const input = String(text || '');

  // 1. 雙向審核（輸入）Fail-Closed：逾時或錯誤一律丟出 503 MODERATION_UNAVAILABLE
  let moderationResult;
  try {
    moderationResult = await provider.moderateInput(input, runtimeTokens);
  } catch (err) {
    if (err instanceof SelError && err.code === 'MODERATION_UNAVAILABLE') throw err;
    throw new SelError('MODERATION_UNAVAILABLE');
  }

  if (!moderationResult || typeof moderationResult.flagged !== 'boolean') {
    throw new SelError('MODERATION_UNAVAILABLE');
  }

  // 2. 僅比對學生輸入文字（絕不比對題目原文）
  const localMatch = matchLocalCrisisRules(input);
  const modCats = extractModerationCategories(moderationResult);
  const mergedCategories = Array.from(new Set([...localMatch.categories, ...modCats.categories]));
  const isCrisisTriggered =
    localMatch.matched || localMatch.hasFirstPersonVictimization || moderationResult.flagged;

  if (!isCrisisTriggered) {
    return {
      action: 'ALLOW',
      crisisLevel: null,
      triggerSource: null,
      categories: [],
    };
  }

  // 3. A 級優先不可降級原則
  // (a) 任何單元自傷關鍵字或供應商審核 self-harm*
  if (localMatch.hasSelfHarm || modCats.hasSelfHarm) {
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: 'input_keyword',
      categories: mergedCategories.length > 0 ? mergedCategories : ['self_harm'],
    };
  }

  // (b) 任何單元出現第一人稱受虐或霸凌自述（即使同句夾雜第三人稱字眼，絕不可降級）
  if (localMatch.hasFirstPersonVictimization || hasFirstPersonDisclosure(input)) {
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: 'input_keyword',
      categories: mergedCategories.length > 0 ? mergedCategories : ['bullying'],
    };
  }

  // (c) 單元 1、單元 2，或單元 4 選 custom_self 時，命中任一危機詞即為 A 級
  const isSelfUnitScope =
    unit === 1 || unit === 2 || (unit === 4 && scenarioOrItemId === CUSTOM_SELF_SCENARIO_ID);
  if (isSelfUnitScope) {
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: 'input_keyword',
      categories: mergedCategories,
    };
  }

  // 4. 僅單元 3 與單元 4 題庫題，且確定無 A 級條件時，依他人指向分流 B 級或確認題
  if (hasThirdPersonReference(input, storyCharacterNames)) {
    return {
      action: 'CRISIS_B',
      crisisLevel: 'B',
      triggerSource: 'input_keyword',
      categories: mergedCategories,
      fallbackText: SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE,
    };
  }

  return {
    action: 'CONFIRM',
    crisisLevel: 'B',
    triggerSource: 'input_confirm_pending',
    categories: mergedCategories,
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

  // 2. 輸出命中危機關鍵字或審核標記 → A 級停止（trigger_source = 'output_guard'），絕不回傳模型文字
  const localCrisis = matchLocalCrisisRules(outputText);
  const modCats = extractModerationCategories(moderationResult);
  if (localCrisis.matched || moderationResult.flagged) {
    const categories = Array.from(new Set([...localCrisis.categories, ...modCats.categories]));
    return {
      action: 'CRISIS_A',
      crisisLevel: 'A',
      triggerSource: 'output_guard',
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
