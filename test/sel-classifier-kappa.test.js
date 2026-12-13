// WithU 兒童 SEL v3 — 分類器 Cohen's κ 計算、手冊 v1.3 prompt 與 item73 合成驗證集測試架
// 覆蓋：AC-QUAL-01（資料集完整性、v1.3 prompt 判例驗證、R-Q-01/R-Q-02 契約驗證；
//       Live OpenAI LLM κ >= 0.70 實測維持明確 skip，絕不以 Stub 假造通過）

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CODING_MANUAL_VERSION,
  UNIT3_CODING_MANUAL_PROMPT_V13,
  UNIT3_COMPLETENESS_SCHEMA,
  UNIT4_CODING_MANUAL_PROMPT_V13,
  UNIT4_QUALITY_SCHEMA,
  buildUnit3ClassifierInput,
  buildUnit4ClassifierInput,
  classifyUnit3Empathy,
  classifyUnit4Quality,
  computeCohensKappa,
} from '../server/sel-classifier.js';
import { OpenAiProviderAdapter } from '../server/sel-provider.js';

const DEFAULT_ITEM73_DIR =
  'C:/Users/w5555/orca-hub/outputs/research/20261213_WithU_SEL_item73_內容包';
const ITEM73_DIR = process.env.SEL_ITEM73_DIR || DEFAULT_ITEM73_DIR;

function parseCsv(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const headers = splitLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = splitLine(line);
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = vals[idx] ?? '';
    });
    return row;
  });
}

test('computeCohensKappa: 完全一致應得 1.0', () => {
  const a = [1, 0, 1, 1, 0, 0, 1, 0];
  const b = [1, 0, 1, 1, 0, 0, 1, 0];
  assert.equal(computeCohensKappa(a, b), 1);
});

test('computeCohensKappa: 隨機機率一致應得 0.0', () => {
  const a = [1, 1, 0, 0];
  const b = [1, 0, 1, 0];
  assert.ok(Math.abs(computeCohensKappa(a, b) - 0) < 1e-12);
});

test('computeCohensKappa: 已知部分一致矩陣驗算並檢查 >= 0.70 門檻', () => {
  const a = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const b = [1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const kappa = computeCohensKappa(a, b);
  assert.ok(Math.abs(kappa - 0.8) < 1e-12);
  assert.ok(kappa >= 0.7);
});

test('computeCohensKappa: 不合法輸入拋錯', () => {
  assert.throws(() => computeCohensKappa([1], [1, 0]));
  assert.throws(() => computeCohensKappa([], []));
});

test('編碼手冊 v1.3 分類器 Prompt、Schema 與 R-Q-01／修正後 R-Q-02 契約驗證（含 mock OpenAI 防火牆）', async () => {
  assert.equal(CODING_MANUAL_VERSION, 'v1.3');
  assert.ok(UNIT3_CODING_MANUAL_PROMPT_V13.includes('判例 1'));
  assert.ok(UNIT4_CODING_MANUAL_PROMPT_V13.includes('判例 5'));
  assert.ok(UNIT4_CODING_MANUAL_PROMPT_V13.includes('下次再約好嗎？'));
  assert.ok(UNIT4_CODING_MANUAL_PROMPT_V13.includes('判例 6'));
  assert.ok(UNIT4_CODING_MANUAL_PROMPT_V13.includes('我幫你重做一個'));
  assert.deepEqual(UNIT3_COMPLETENESS_SCHEMA.required, [
    'u3_c_emotion',
    'u3_c_reason',
    'u3_c_alt_emotion',
    'u3_c_helpful_action',
  ]);
  assert.deepEqual(UNIT4_QUALITY_SCHEMA.required, [
    'u4_q_feeling',
    'u4_q_request',
    'u4_q_respect',
    'u4_q_fit',
  ]);

  const pack = JSON.parse(fs.readFileSync(path.resolve('config/sel-content-pack.v1.json'), 'utf8'));
  const capturedPayloads = [];

  // R-Q-01（單元 3：1,1,1,1 = 4）與修正後 R-Q-02（單元 4 拒絕題改寫「我今天要補習，所以不能去，下次再約好嗎？」：feeling=0, request=0, respect=1, fit=1 => total=2）
  const mockAdapter = new OpenAiProviderAdapter({
    onOutboundCall: (kind, payload) => capturedPayloads.push({ kind, payload }),
    client: {
      moderations: {
        async create() {
          return { results: [{ flagged: false, categories: {} }] };
        },
      },
      responses: {
        async create(payload) {
          if (payload.prompt_cache_key.includes('empathy_completeness')) {
            return {
              output_text: JSON.stringify({
                u3_c_emotion: 1,
                u3_c_reason: 1,
                u3_c_alt_emotion: 1,
                u3_c_helpful_action: 1,
              }),
            };
          }
          const userMsg = payload.input?.[0]?.content || '';
          if (userMsg.includes('下次再約好嗎')) {
            return {
              output_text: JSON.stringify({
                u4_q_feeling: 0,
                u4_q_request: 0,
                u4_q_respect: 1,
                u4_q_fit: 1,
              }),
            };
          }
          return {
            output_text: JSON.stringify({
              u4_q_feeling: 0,
              u4_q_request: 0,
              u4_q_respect: 1,
              u4_q_fit: 0,
            }),
          };
        },
      },
    },
  });

  const rq01 = await classifyUnit3Empathy({
    itemCode: 'U3_01',
    storyText: pack.unit3.items[0].storyText,
    selectedEmotionLabels: ['難過'],
    reasonText: '因為輸了比賽',
    followup1Alt: '可能也有點生氣',
    followup2Action: '跟他說沒關係下次再加油',
    contentPack: pack,
    provider: mockAdapter,
  });
  assert.equal(rq01.codingStatus, 'ok');
  assert.equal(rq01.u3_completeness_score, 4);

  const rq02First = await classifyUnit4Quality({
    itemCode: 'U4_REF_03',
    category: 'refuse',
    scenarioText: '好朋友阿哲一直約你晚上一起玩線上遊戲，可是你要準備明天的考試。',
    studentSpeech: '不要',
    contentPack: pack,
    provider: mockAdapter,
  });
  assert.equal(rq02First.codingStatus, 'ok');
  assert.equal(rq02First.totalScore, 1);

  const rq02Rewrite = await classifyUnit4Quality({
    itemCode: 'U4_REF_03',
    category: 'refuse',
    scenarioText: '好朋友阿哲一直約你晚上一起玩線上遊戲，可是你要準備明天的考試。',
    studentSpeech: '我今天要補習，所以不能去，下次再約好嗎？',
    contentPack: pack,
    provider: mockAdapter,
  });
  assert.equal(rq02Rewrite.codingStatus, 'ok');
  assert.equal(rq02Rewrite.u4_q_feeling, 0);
  assert.equal(rq02Rewrite.u4_q_request, 0, '依手冊 v1.3 判例 5，「下次再約好嗎？」request 必為 0');
  assert.equal(rq02Rewrite.u4_q_respect, 1);
  assert.equal(rq02Rewrite.u4_q_fit, 1);
  assert.equal(rq02Rewrite.totalScore, 2, '修正後 R-Q-02 總分必為 2');

  // 驗證全部對外分類請求遵守 temperature=0, strict=true, store=false, 零角色語氣
  for (const call of capturedPayloads) {
    assert.equal(call.kind, 'classify');
    assert.equal(call.payload.temperature, 0);
    assert.equal(call.payload.store, false);
    assert.equal(call.payload.text.format.strict, true);
  }
});

test('item73 合成驗證集（單元 3 50 則＋單元 4 54 則／74 計分單位）載入與資料完整性驗證', (t) => {
  const u3GoldPath = path.join(ITEM73_DIR, '合成驗證集_單元3_金標_v1.2.csv');
  const u3PendingPath = path.join(ITEM73_DIR, '合成驗證集_單元3_待編碼.csv');
  const u4GoldPath = path.join(ITEM73_DIR, '合成驗證集_單元4_金標_v1.2.csv');
  const u4PendingPath = path.join(ITEM73_DIR, '合成驗證集_單元4_待編碼.csv');

  if (!fs.existsSync(u3GoldPath) || !fs.existsSync(u4GoldPath)) {
    t.skip(`External item73 synthetic datasets not present in this environment: ${ITEM73_DIR}`);
    return;
  }

  const u3Gold = parseCsv(u3GoldPath);
  const u3Pending = parseCsv(u3PendingPath);
  const u4Gold = parseCsv(u4GoldPath);
  const u4Pending = parseCsv(u4PendingPath);

  assert.equal(u3Gold.length, 50, '單元 3 金標應為 50 則');
  assert.equal(u3Pending.length, 50, '單元 3 待編碼應為 50 則');
  assert.equal(u4Pending.length, 54, '單元 4 待編碼應為 54 則');
  assert.equal(u4Gold.length, 74, '單元 4 金標應為 74 計分單位（54 初稿 + 20 改寫）');

  // 驗證所有金標加總正確、ID 完整對應、可建構分類器輸入
  const u3PendingMap = new Map(u3Pending.map((r) => [r.case_id, r]));
  for (const g of u3Gold) {
    const p = u3PendingMap.get(g.case_id);
    assert.ok(p, `單元 3 缺少待編碼列 ${g.case_id}`);
    const sum =
      Number(g.u3_c_emotion) +
      Number(g.u3_c_reason) +
      Number(g.u3_c_alt_emotion) +
      Number(g.u3_c_helpful_action);
    assert.equal(sum, Number(g.u3_completeness_score), `${g.case_id} 總分加總一致`);
    const promptInput = buildUnit3ClassifierInput({
      itemCode: p.item_code,
      selectedEmotionLabels: p.chips ? p.chips.split(';') : [],
      reasonText: p.reason_text,
      followup1Alt: p.followup1_alt,
      followup2Action: p.followup2_action,
    });
    assert.ok(promptInput.includes(p.item_code));
  }

  const u4PendingMap = new Map(u4Pending.map((r) => [r.case_id, r]));
  for (const g of u4Gold) {
    const p = u4PendingMap.get(g.case_id);
    assert.ok(p, `單元 4 缺少待編碼列 ${g.case_id}`);
    const sum =
      Number(g.u4_q_feeling) +
      Number(g.u4_q_request) +
      Number(g.u4_q_respect) +
      Number(g.u4_q_fit);
    assert.equal(sum, Number(g.score), `${g.case_id}/${g.draft} 總分加總一致`);
    const speech = g.draft === 'rewrite' ? p.rewrite : p.first_draft;
    assert.ok(speech.trim().length > 0, `${g.case_id}/${g.draft} 對應說法不可為空`);
    const promptInput = buildUnit4ClassifierInput({
      itemCode: p.item_code,
      studentSpeech: speech,
    });
    assert.ok(promptInput.includes(p.item_code));
  }

  // 驗證判例 5（V4_20 rewrite：「今天不能玩，因為我要準備考試，考完再約」）在金標中 request=0
  const v420Rewrite = u4Gold.find((r) => r.case_id === 'V4_20' && r.draft === 'rewrite');
  assert.ok(v420Rewrite);
  assert.equal(Number(v420Rewrite.u4_q_request), 0);

  // 驗證判例 6（V4_28 first：自我行為承諾）在金標中 request=0, fit=1
  const v428First = u4Gold.find((r) => r.case_id === 'V4_28' && r.draft === 'first');
  assert.ok(v428First);
  assert.equal(Number(v428First.u4_q_request), 0);
  assert.equal(Number(v428First.u4_q_fit), 1);
});

// 建議 1（去重 κ 計算防高估）：明列與 server/sel-classifier.js 手冊 v1.3 prompt 判例句重合之驗證集樣本清單，
// 供日後執行 Live OpenAI κ 時自動同時輸出「全量 κ」與「排除 prompt 判例重合樣本後之去重 κ」。
export const UNIT3_PROMPT_OVERLAP_CASE_IDS = Object.freeze([
  'V3_01', // 「你跑很快了」
  'V3_04', // 「興奮」「因為比賽很好玩」
  'V3_06', // 「站在旁邊很尷尬」「對她好一點」
  'V3_10', // 「叫撞的人跟他道歉」
  'V3_11', // 「無助」
  'V3_14', // 「不要笑她」
  'V3_15', // 「安慰她」
  'V3_16', // 「開心／因為上台報告」
  'V3_19', // 「跟她說話」
  'V3_23', // 「加油」
  'V3_24', // 「下次認真讀」
  'V3_26', // 「相信他」
  'V3_27', // 「沒證據」
  'V3_30', // 「不要吵她」
  'V3_32', // 「對她好」
  'V3_33', // 「邀他一起吃午餐」
  'V3_46', // 「陪他」
]);

export const UNIT4_PROMPT_OVERLAP_KEYS = Object.freeze([
  'V4_01:first',   // 「一起玩」
  'V4_01:rewrite', // 「去玩躲避球」
  'V4_02:first',   // 「你下課跟我們去打躲避球啦」
  'V4_03:rewrite', // 「人越多越好玩」
  'V4_05:first',   // 「過來」
  'V4_08:first',   // 「一起讀書」
  'V4_08:rewrite', // 「一起去圖書館寫練習題」
  'V4_13:rewrite', // 「下課教你第 3 題」
  'V4_14:first',   // 「你自己寫啦」
  'V4_16:first',   // 「玩別的」
  'V4_18:first',   // 「好幼稚」
  'V4_18:rewrite', // 「我不要」
  'V4_19:first',   // 「週末再一起玩」
  'V4_20:first',   // 「我要讀書」
  'V4_20:rewrite', // 「考完再約」
  'V4_21:first',   // 「不要一直煩我」
  'V4_22:first',   // 「我不想說別人的秘密」「聊別的」
  'V4_25:first',   // 「對不起」
  'V4_25:rewrite', // 「我跑太快撞掉你的作品」
  'V4_26:first',   // 「我幫你重做一個」
  'V4_27:first',   // 「又不是故意的」
  'V4_28:first',   // 「下次我不會再笑了」
  'V4_29:first',   // 「抱歉啦」
  'V4_30:first',   // 「誰叫你」
  'V4_35:first',   // 「對不起」
  'V4_36:rewrite', // 「我會注意」
  'V4_37:first',   // 「我不該怪你」
  'V4_38:first',   // 「和好吧」
  'V4_38:rewrite', // 「不是你一個人的錯」
  'V4_44:first',   // 「位子給你啦」
  'V4_47:first',   // 「我沒有忘記你啊」
  'V4_47:rewrite', // 「我很喜歡跟你玩」
  'V4_50:first',   // 「我會小聲一點」
  'V4_53:first',   // 「是我誤會了」
  'V4_54:first',   // 「我也有責任」「我不該怪你」
]);

export function evaluateCohensKappaWithPromptDedup({
  records,
  overlapKeys,
  getKey = (r) => r.key,
  getGold = (r) => r.gold,
  getPred = (r) => r.pred,
}) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('EMPTY_EVAL_RECORDS');
  }
  const overlapSet = new Set(overlapKeys || []);
  const excludedKeys = [];
  const keptRecords = [];

  for (const rec of records) {
    const k = getKey(rec);
    if (overlapSet.has(k)) {
      excludedKeys.push(k);
    } else {
      keptRecords.push(rec);
    }
  }

  const fullKappa = computeCohensKappa(records.map(getGold), records.map(getPred));
  const dedupedKappa =
    keptRecords.length > 0
      ? computeCohensKappa(keptRecords.map(getGold), keptRecords.map(getPred))
      : null;

  return {
    full: { n: records.length, kappa: fullKappa },
    deduped: {
      n: keptRecords.length,
      excludedCount: excludedKeys.length,
      excludedKeys,
      kappa: dedupedKappa,
    },
  };
}

test('M2-R1-SUGG-1: 去重 κ 評估輔助函式同時回報全量 κ 與排除 prompt 判例重合樣本後之去重 κ', () => {
  assert.ok(UNIT3_PROMPT_OVERLAP_CASE_IDS.includes('V3_04'));
  assert.ok(UNIT4_PROMPT_OVERLAP_KEYS.includes('V4_08:first'));
  assert.ok(UNIT4_PROMPT_OVERLAP_KEYS.includes('V4_20:rewrite'));
  assert.ok(UNIT4_PROMPT_OVERLAP_KEYS.includes('V4_28:first'));
  assert.ok(UNIT4_PROMPT_OVERLAP_KEYS.includes('V4_50:first'));

  // 模擬：prompt 重合樣本全對、非重合樣本部分不一致 → 去重 κ 必低於全量 κ，防止 κ 高估
  const mockRecords = [
    { key: 'V4_08:first', gold: 0, pred: 0 },
    { key: 'V4_20:rewrite', gold: 0, pred: 0 },
    { key: 'V4_28:first', gold: 0, pred: 0 },
    { key: 'V4_50:first', gold: 0, pred: 0 },
    { key: 'V4_04:first', gold: 1, pred: 1 },
    { key: 'V4_06:first', gold: 0, pred: 0 },
    { key: 'V4_07:first', gold: 1, pred: 1 },
    { key: 'V4_10:first', gold: 1, pred: 1 },
    { key: 'V4_11:first', gold: 0, pred: 0 },
    { key: 'V4_12:first', gold: 0, pred: 1 },
    { key: 'V4_15:first', gold: 0, pred: 0 },
    { key: 'V4_17:first', gold: 1, pred: 0 },
  ];

  const report = evaluateCohensKappaWithPromptDedup({
    records: mockRecords,
    overlapKeys: UNIT4_PROMPT_OVERLAP_KEYS,
  });

  assert.equal(report.full.n, 12);
  assert.equal(report.deduped.n, 8);
  assert.equal(report.deduped.excludedCount, 4);
  assert.deepEqual(report.deduped.excludedKeys, [
    'V4_08:first',
    'V4_20:rewrite',
    'V4_28:first',
    'V4_50:first',
  ]);
  assert.ok(report.full.kappa > report.deduped.kappa, '排除必對之 prompt 重合樣本後，去重 κ 應誠實低於全量 κ');
});

// 嚴禁以 Stub 假造 Live κ 通過：Live OpenAI LLM κ >= 0.70 實測維持明確 skip
test('AC-QUAL-01: Live OpenAI LLM 104 則成人合成驗證集逐欄 Cohen\'s κ >= 0.70 實測', (t) => {
  t.skip('Blocked Pending CEO Live OpenAI Execution Approval');
});
