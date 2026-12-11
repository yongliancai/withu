// WithU 兒童 SEL v3 — 分類器 Cohen's κ 計算單元測試與 M2 100 則合成驗證集骨架
// 覆蓋：AC-QUAL-01（κ 函式單元測試可執行；100 則合成集實測明確標記 Pending / skip，絕不假造通過）

import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCohensKappa } from '../server/sel-classifier.js';

test('computeCohensKappa: 完全一致應得 1.0', () => {
  const a = [1, 0, 1, 1, 0, 0, 1, 0];
  const b = [1, 0, 1, 1, 0, 0, 1, 0];
  assert.equal(computeCohensKappa(a, b), 1);
});

test('computeCohensKappa: 隨機機率一致應得 0.0', () => {
  // 2x2 均勻分布：po = 0.5, pe = 0.5 => kappa = 0
  const a = [1, 1, 0, 0];
  const b = [1, 0, 1, 0];
  assert.ok(Math.abs(computeCohensKappa(a, b) - 0) < 1e-12);
});

test('computeCohensKappa: 已知部分一致矩陣驗算並檢查 >= 0.70 門檻', () => {
  // 20 筆：TP=9, TN=9, FP=1, FN=1 => po = 18/20 = 0.9, pA1=0.5, pB1=0.5 => pe = 0.5 => kappa = 0.8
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

// Research v1 §2.5：100 則成人合成驗證集（U3/U4 各 50 則＋雙人工標準答案）將於 1 月上旬交付
test('AC-QUAL-01: 100 則成人合成驗證集逐欄 Cohen\'s κ >= 0.70 實測', (t) => {
  t.skip('Pending Research 100-item synthetic set for M2');
});
