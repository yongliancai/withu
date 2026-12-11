// WithU 兒童 SEL v3 — 角色無關即時分類器（temperature: 0, strict: true, store: false）
// M1 實作單元 2 壓力類別分類＋規則對照表鎖定 3 個方法；預留單元 3／4 分類器介面供 M2 銜接。

import { LIMITS, STRESS_CATEGORIES } from '../shared/sel-contract.js';

const UNIT2_STRESS_SCHEMA = Object.freeze({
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

const UNIT3_COMPLETENESS_SCHEMA = Object.freeze({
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

const UNIT4_QUALITY_SCHEMA = Object.freeze({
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

// M2 預留介面：單元 3 同理完整度角色無關分類（0–4）
export async function classifyUnit3Empathy({
  text,
  contentPack,
  provider,
  runtimeTokens = {},
}) {
  const characterToneRules = Array.isArray(contentPack?.characters)
    ? contentPack.characters.map((c) => c.tonePromptRule).filter(Boolean)
    : [];
  try {
    const res = await provider.classify({
      unit: 3,
      task: 'empathy_completeness',
      text: String(text || ''),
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

// M2 預留介面：單元 4 人際說法品質角色無關分類（0–4）
export async function classifyUnit4Quality({
  text,
  contentPack,
  provider,
  runtimeTokens = {},
}) {
  const characterToneRules = Array.isArray(contentPack?.characters)
    ? contentPack.characters.map((c) => c.tonePromptRule).filter(Boolean)
    : [];
  try {
    const res = await provider.classify({
      unit: 4,
      task: 'interpersonal_quality',
      text: String(text || ''),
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
