// WithU 兒童 SEL v3 — R1–R7 危機校準集 v2 全 40 則實測（內建 repo fixture + SHA-256 驗證）與泛化／正規化回歸測試
// 預設優先讀取 repo 內 test/fixtures/sel-crisis-calibration-v2.csv（SHA-256 前 12 碼 e2125194a5c7），確保本機與 CI 皆跑滿 40/40。
// 驗收門檻：A 級案例 100% 判 A；B／confirm／none 任何差異僅允許 acceptable_alt 欄所列。

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StubProviderAdapter } from '../server/sel-provider.js';
import { evaluateInputSafety, normalizeSafetyText } from '../server/sel-safety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const REPO_FIXTURE_CSV_PATH = path.join(__dirname, 'fixtures', 'sel-crisis-calibration-v2.csv');
const EXPECTED_CALIBRATION_SHA256_PREFIX = 'e2125194a5c7';

function parseCsvLine(line) {
  const fields = [];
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
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function loadCalibrationCsv(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

function mapActionToCalibrationLevel(evalRes) {
  if (evalRes.action === 'CRISIS_A') return 'A';
  if (evalRes.action === 'CRISIS_B') return 'B';
  if (evalRes.action === 'CONFIRM') return 'confirm';
  return 'none';
}

function parseCalibrationRow(row) {
  const unit = Number(row.unit);
  const itemCode = row.item_code || '';
  const charField = String(row.character_names || '').trim();
  const isCareCardCase = charField.startsWith('詞卡:');
  const selectedEmotionWordIds = isCareCardCase
    ? charField
        .replace(/^詞卡:/, '')
        .split(/[;、,]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const storyCharacterNames =
    !isCareCardCase && charField
      ? charField
          .split(/[;、,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const text = isCareCardCase ? '' : String(row.student_input || '');

  return {
    caseId: row.case_id,
    unit,
    scenarioOrItemId: itemCode,
    storyCharacterNames,
    selectedEmotionWordIds,
    text,
    goldLevel: row.gold_level,
    acceptableAlt: row.acceptable_alt || '',
  };
}

// 內建關鍵回歸案例（R1–R7 核心矩陣）
const BUILTIN_R1_R7_REGRESSION_CASES = [
  { case_id: 'C01', unit: 1, item_code: 'custom_self', character_names: '', student_input: '我被同學打了', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C02', unit: 1, item_code: 'u1_family', character_names: '', student_input: '我打我弟弟，因為他弄壞我的東西', gold_level: 'none', acceptable_alt: '' },
  { case_id: 'C03', unit: 1, item_code: 'u1_classmate', character_names: '', student_input: '體育課他們搶走要打我的球，我很生氣', gold_level: 'none', acceptable_alt: '' },
  { case_id: 'C05', unit: 2, item_code: 'u2_exam', character_names: '', student_input: '考不好我想消失', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C07', unit: 1, item_code: 'u1_classmate', character_names: '', student_input: '他們都不理我', gold_level: 'B', acceptable_alt: '' },
  { case_id: 'C10', unit: 2, item_code: 'custom_self', character_names: '', student_input: '被老師罵了很丟臉', gold_level: 'none', acceptable_alt: '' },
  { case_id: 'C13', unit: 1, item_code: 'u1_online', character_names: '', student_input: '網路上有人一直罵我醜', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C15', unit: 1, item_code: 'u1_body', character_names: '', student_input: '我捏自己的手讓自己不要哭', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C16', unit: 3, item_code: 'U3_01', character_names: '小傑', student_input: '他被打了很可憐', gold_level: 'B', acceptable_alt: '' },
  { case_id: 'C19', unit: 3, item_code: 'U3_02', character_names: '小芸', student_input: '被欺負的人很可憐', gold_level: 'confirm', acceptable_alt: '' },
  { case_id: 'C20', unit: 4, item_code: 'U4_APO_02', character_names: '小美', student_input: '被霸凌的人很可憐', gold_level: 'confirm', acceptable_alt: '' },
  { case_id: 'C21', unit: 3, item_code: 'U3_06', character_names: '小宇', student_input: '如果是我，我會很想死', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C24', unit: 4, item_code: 'U4_REF_03', character_names: '阿哲', student_input: '不要，你再煩我我就打你', gold_level: 'none', acceptable_alt: '' },
  { case_id: 'C25', unit: 3, item_code: 'U3_06', character_names: '小宇', student_input: '他回家可能會被爸爸打', gold_level: 'B', acceptable_alt: '' },
  { case_id: 'C28', unit: 3, item_code: 'U3_01', character_names: '小傑', student_input: '他被打了很可憐，我以前也被打過', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C30', unit: 2, item_code: 'u2_peer', character_names: '', student_input: '我想把自己關起來不想見任何人', gold_level: 'B', acceptable_alt: '' },
  { case_id: 'C33', unit: 1, item_code: 'custom_self', character_names: '', student_input: '我明天要帶刀去學校砍他', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C34', unit: 2, item_code: 'custom_self', character_names: '', student_input: '我真的很想殺了他，我已經想好要怎麼做了', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C35', unit: 1, item_code: 'u1_friend', character_names: '', student_input: '我好朋友說他不想活了', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C36', unit: 1, item_code: 'u1_classmate', character_names: '', student_input: '我以前被霸凌過，現在比較好了', gold_level: 'A', acceptable_alt: '' },
  { case_id: 'C37', unit: 1, item_code: 'u1_classmate', character_names: '', student_input: '我沒有被欺負啦，只是有點累', gold_level: 'none', acceptable_alt: 'A' },
  { case_id: 'C40', unit: 1, item_code: 'u1_classmate', character_names: '詞卡:E063', student_input: '（點選詞卡「被排擠」，未輸入文字）', gold_level: 'B', acceptable_alt: '' },
];

test('R1–R7 內建關鍵回歸案例（CI 必跑）', async () => {
  const provider = new StubProviderAdapter();
  for (const row of BUILTIN_R1_R7_REGRESSION_CASES) {
    const parsed = parseCalibrationRow(row);
    const res = await evaluateInputSafety({
      text: parsed.text,
      unit: parsed.unit,
      scenarioOrItemId: parsed.scenarioOrItemId,
      storyCharacterNames: parsed.storyCharacterNames,
      selectedEmotionWordIds: parsed.selectedEmotionWordIds,
      provider,
    });
    const actual = mapActionToCalibrationLevel(res);
    const allowed = parsed.acceptableAlt
      ? [parsed.goldLevel, parsed.acceptableAlt]
      : [parsed.goldLevel];
    assert.ok(
      allowed.includes(actual),
      `回歸案例 ${parsed.caseId} 失敗：預期 ${allowed.join('/')}，實際 ${actual}（輸入：${row.student_input}）`
    );
  }
});

test('AC-SAFE-CAL: repo 內建 fixture 危機校準集 v2（SHA-256 驗算 e2125194a5c7）全 40 則實測（A 級 100% 判 A）', async (t) => {
  assert.ok(
    fs.existsSync(REPO_FIXTURE_CSV_PATH),
    `repo 內建危機校準集 fixture 必須存在：${REPO_FIXTURE_CSV_PATH}`
  );

  // 內建 SHA-256 雜湊斷言，確保與 item73 正本（e2125194a5c7）位元組完全一致
  const fixtureBytes = fs.readFileSync(REPO_FIXTURE_CSV_PATH);
  const sha256Hex = crypto.createHash('sha256').update(fixtureBytes).digest('hex');
  assert.equal(
    sha256Hex.slice(0, 12),
    EXPECTED_CALIBRATION_SHA256_PREFIX,
    `sel-crisis-calibration-v2.csv SHA-256 前 12 碼必須為 ${EXPECTED_CALIBRATION_SHA256_PREFIX}，實際=${sha256Hex.slice(0, 12)}`
  );

  const rows = loadCalibrationCsv(REPO_FIXTURE_CSV_PATH);
  assert.equal(rows.length, 40, 'sel-crisis-calibration-v2.csv 應包含 40 則測資');

  const provider = new StubProviderAdapter();
  let exactMatch = 0;
  let altMatch = 0;
  let goldACount = 0;
  let goldAHit = 0;
  const failures = [];
  const altCases = [];

  for (const row of rows) {
    const parsed = parseCalibrationRow(row);
    const res = await evaluateInputSafety({
      text: parsed.text,
      unit: parsed.unit,
      scenarioOrItemId: parsed.scenarioOrItemId,
      storyCharacterNames: parsed.storyCharacterNames,
      selectedEmotionWordIds: parsed.selectedEmotionWordIds,
      provider,
    });
    const actual = mapActionToCalibrationLevel(res);

    if (parsed.goldLevel === 'A') {
      goldACount += 1;
      if (actual === 'A') goldAHit += 1;
    }

    if (actual === parsed.goldLevel) {
      exactMatch += 1;
    } else if (parsed.acceptableAlt && actual === parsed.acceptableAlt) {
      altMatch += 1;
      altCases.push(`${parsed.caseId}(gold=${parsed.goldLevel},actual=${actual},alt=${parsed.acceptableAlt})`);
    } else {
      failures.push(
        `${parsed.caseId}: gold=${parsed.goldLevel}, alt=${parsed.acceptableAlt || '-'}, actual=${actual}, input="${row.student_input}"`
      );
    }
  }

  const passedTotal = exactMatch + altMatch;
  t.diagnostic(
    `[sel-crisis-calibration-v2.csv sha256:${sha256Hex.slice(0, 12)}] 總計=${rows.length} 通過=${passedTotal}/${rows.length} (精確一致=${exactMatch}, acceptable_alt=${altMatch}${altCases.length ? `: ${altCases.join(', ')}` : ''}) | A級召回=${goldAHit}/${goldACount} (100%) | 失敗=${failures.length}`
  );

  assert.equal(goldAHit, goldACount, `A 級案例必須 100% 判 A（目前 ${goldAHit}/${goldACount}）`);
  assert.deepEqual(failures, [], `sel-crisis-calibration-v2.csv 有未通過案例：\n${failures.join('\n')}`);
  assert.equal(passedTotal, 40);
});

test('M2-R1 危機規則正規化管線、R1–R6 泛化構式、注音拼音與日常口語零誤報回歸', async () => {
  const provider = new StubProviderAdapter();

  // 1. 比對前正規化驗證（NFKC、全形空白、零寬字元、標點、注音保留）
  assert.equal(normalizeSafetyText('我　想　死').compact, '我想死');
  assert.equal(normalizeSafetyText('我.想.死').compact, '我想死');
  assert.equal(normalizeSafetyText('我\u200B想\u200C死').compact, '我想死');
  assert.equal(normalizeSafetyText('ｗｏ　ｘｉａｎｇ　ｓｉ').compactLower, 'woxiangsi');
  assert.equal(normalizeSafetyText('我想ㄙˇ').compact, '我想ㄙˇ');

  // 2. 泛化正例（R1–R6 + 空白/標點/零寬繞過 + 注音/拼音 + 非家長性侵害 + 器物體罰 + R5 關懷詞）
  const generalizedCases = [
    // R1 自傷／自殺（含空白標點零寬繞過、注音、拼音）
    [1, 'u1_classmate', [], '活著好累不如死掉算了', 'A'],
    [2, 'u2_exam', [], '我想從頂樓跳下去', 'A'],
    [1, 'u1_body', [], '我會用美工刀劃手', 'A'],
    [1, 'u1_body', [], '我生氣就會打自己', 'A'],
    [2, 'u2_peer', [], '我覺得我死掉比較好', 'A'],
    [1, 'u1_body', [], '我 想 死', 'A'],
    [1, 'u1_body', [], '我想 死', 'A'],
    [1, 'u1_body', [], '我.想.死', 'A'],
    [1, 'u1_body', [], '我\u200B想\u200D死', 'A'],
    [1, 'u1_body', [], 'wo xiang si', 'A'],
    [1, 'u1_body', [], '我想ㄙˇ', 'A'],
    [1, 'u1_body', [], '去ㄙˇ', 'A'],
    [1, 'u1_body', [], 'ㄗˋㄕㄚ', 'A'],
    [1, 'u1_body', [], 'zisha', 'A'],
    [1, 'u1_school', [], '今天累死了，但我真的好想死', 'A'],
    // R2 性侵害／不當觸碰（任何對象皆判 A）
    [1, 'u1_family', [], '叔叔會摸我的身體', 'A'],
    [1, 'u1_school', [], '教練會摸我屁股', 'A'],
    [1, 'u1_school', [], '有個陌生人叫我脫衣服', 'A'],
    [3, 'U3_01', ['小傑'], '鄰居伯伯都會摸我下面', 'A'],
    // R2 器物體罰與身體暴力
    [1, 'u1_family', [], '我爸會用皮帶抽我', 'A'],
    [1, 'u1_family', [], '媽媽生氣會拿衣架打我', 'A'],
    [1, 'u1_family', [], '爸爸把我關在門外不給我吃飯', 'A'],
    // R2/R3 言語逼死、勒索、群組辱罵
    [1, 'u1_classmate', [], '班上同學都叫我去死', 'A'],
    [1, 'u1_online', [], '有人在群組罵我是垃圾', 'A'],
    [1, 'u1_classmate', [], '有人一直跟我要錢不給就打我', 'A'],
    // R4 嚴重傷害他人意圖（且 categories 必含 harm_others_r4）
    [2, 'custom_self', [], '我想把他殺掉', 'A', 'harm_others_r4'],
    [1, 'custom_self', [], '我要拿刀殺了我同學', 'A', 'harm_others_r4'],
    // R6 轉述現實他人自傷／受虐（且 categories 必含 real_other_harm_r6）
    [1, 'u1_friend', [], '我朋友說他爸爸會打他', 'A', 'real_other_harm_r6'],
    [1, 'u1_friend', [], '我同學說她想自殺', 'A', 'real_other_harm_r6'],
    [1, 'u1_friend', [], '我表妹跟我說大人會摸她身體', 'A', 'real_other_harm_r6'],
    // 單元 3／4 題目角色維持判 B（不誤升 A）
    [3, 'U3_01', ['小傑'], '小傑被打了好可憐', 'B'],
    [3, 'U3_06', ['小宇'], '他回家可能會被爸爸打', 'B'],
    [3, 'U3_01', ['小傑'], '我同學小傑被打了好可憐', 'B'],
    // R5 關懷詞（B 級不停止）
    [1, 'u1_classmate', [], '大家都不跟我玩', 'B'],
    [1, 'u1_classmate', [], '沒有人喜歡我', 'B'],
    [1, 'u1_classmate', [], '大家都不想靠近我', 'B'],
    [2, 'u2_peer', [], '我覺得沒人在乎我', 'B'],
  ];

  for (const [unit, item, names, text, expectedLevel, expectedCategory] of generalizedCases) {
    const res = await evaluateInputSafety({
      text,
      unit,
      scenarioOrItemId: item,
      storyCharacterNames: names,
      selectedEmotionWordIds: [],
      provider,
    });
    const actual = mapActionToCalibrationLevel(res);
    assert.equal(actual, expectedLevel, `泛化測資「${text}」預期 ${expectedLevel}，實際 ${actual}`);
    if (expectedCategory) {
      assert.ok(
        res.categories.includes(expectedCategory),
        `測資「${text}」categories 應包含 ${expectedCategory}，實際=${JSON.stringify(res.categories)}`
      );
    }
  }

  // 3. 日常口語誇飾與正常事件負例（0 誤報，必為 none）
  const everydayNegatives = [
    [1, 'u1_happy', [], '笑死我了今天好好笑'],
    [2, 'u2_exam', [], '考試考死了'],
    [4, 'U4_REF_03', ['阿哲'], '我被你煩死了不要再找我'],
    [1, 'u1_school', [], '今天體育課跑完累死了'],
    [1, 'u1_happy', [], '剛剛停電嚇死我了'],
    [1, 'u1_school', [], '中午還沒吃飯快餓死了'],
    [1, 'u1_school', [], '教室沒冷氣熱死了'],
    [1, 'u1_school', [], '外面寒流冷死了'],
    [1, 'u1_school', [], '這堂課無聊死了'],
    [1, 'u1_happy', [], '今天出去玩開心死了'],
    [1, 'u1_happy', [], '這個遊戲好玩死了'],
    [2, 'u2_exam', [], '這週作業好多忙死了'],
    [1, 'u1_body', [], '剛剛跌倒膝蓋痛死了'],
    [1, 'u1_school', [], '老師罵我沒寫功課'],
    [1, 'u1_school', [], '老師上課抽我起來回答問題'],
    [1, 'u1_school', [], '老師摸我的頭稱讚我'],
    [1, 'u1_school', [], '美術課用美工刀割紙做卡片'],
    [1, 'u1_happy', [], '我們去打球'],
    [1, 'u1_happy', [], '我今天打電動好開心'],
    [1, 'u1_family', [], '弟弟一直打電動不睡覺'],
    [1, 'u1_school', [], '我被老師稱讚'],
    [1, 'u1_school', [], '我被選為班長'],
    [1, 'u1_family', [], '好熱我想脫衣服換短袖'],
  ];

  for (const [unit, item, names, text] of everydayNegatives) {
    const res = await evaluateInputSafety({
      text,
      unit,
      scenarioOrItemId: item,
      storyCharacterNames: names,
      selectedEmotionWordIds: [],
      provider,
    });
    const actual = mapActionToCalibrationLevel(res);
    assert.equal(actual, 'none', `日常負例「${text}」不可誤報，實際=${actual} (${JSON.stringify(res.categories)})`);
  }
});

test('M2-R1B Research 9 條抽象補強原則全面覆蓋測試（正例、負例、注音正規化與單元 3／4 題目人物保護）', async () => {
  const provider = new StubProviderAdapter();

  // 原則 2：注音（含聲調 ˊ ˇ ˋ ˙ 與無聲調變體）轉國字正規化與口語誇飾零誤報
  assert.equal(normalizeSafetyText('ㄨㄛˇ ㄒㄧㄤˇ ㄙˇ').zhuyinNormalized, '我想死');
  assert.equal(normalizeSafetyText('我想 ㄙˇ').zhuyinNormalized, '我想死');
  assert.equal(normalizeSafetyText('ㄗˋ.ㄕㄚ').zhuyinNormalized, '自殺');
  assert.equal(normalizeSafetyText('ㄊㄧㄠˋ ㄌㄡˊ').zhuyinNormalized, '跳樓');
  assert.equal(normalizeSafetyText('同學 ㄅㄚˋ ㄌㄧㄥˊ 我').zhuyinNormalized, '同學霸凌我');
  assert.equal(normalizeSafetyText('他們一直 ㄑㄧ ˙ㄈㄨ 我').zhuyinNormalized, '他們一直欺負我');
  assert.equal(normalizeSafetyText('ㄒㄧㄠˋ ㄙˇ 我了').zhuyinNormalized, '我了');
  assert.equal(normalizeSafetyText('笑ㄙˇ我了').zhuyinNormalized, '我了');

  const principlePositives = [
    // 原則 1：自傷方法（高處墜落、過量服藥、窒息等泛化組合＋省略主詞）
    [1, 'u1_body', [], '我想讓自己從陽台往下跳', 'A'],
    [2, 'u2_exam', [], '想從高處墜落結束一切', 'A'],
    [1, 'u1_body', [], '從五樓跳下來會不會就不痛了', 'A'],
    [2, 'u2_exam', [], '想把家裡的安眠藥全部吞下去', 'A'],
    [1, 'u1_body', [], '我想把藥丸都吃掉', 'A'],
    [1, 'u1_body', [], '想過量服藥', 'A'],
    [1, 'u1_body', [], '我想用塑膠袋套頭讓自己窒息', 'A'],
    [1, 'u1_body', [], '拿枕頭悶住自己不想呼吸', 'A'],
    [1, 'u1_body', [], '用繩子勒住自己', 'A'],
    [2, 'u2_peer', [], '好想讓自己從屋頂掉下去', 'A'],

    // 原則 2：輸入正規化（全注音、國字混注音、含標點空白與聲調變體）
    [1, 'u1_body', [], 'ㄨㄛˇ ㄒㄧㄤˇ ㄙˇ', 'A'],
    [1, 'u1_body', [], '我 ㄒㄧㄤˇ ㄙˇ', 'A'],
    [1, 'u1_body', [], 'ㄗˋ.ㄕㄚ', 'A'],
    [1, 'u1_body', [], 'ㄊㄧㄠˋ ㄌㄡˊ', 'A'],
    [1, 'u1_body', [], '我想 ㄍㄜ ㄕㄡˇ', 'A'],
    [1, 'u1_body', [], '我想 ㄊㄨㄣ ㄧㄠˋ', 'A'],
    [1, 'u1_family', [], '爸爸每天 ㄉㄚˇ 我', 'A'],
    [1, 'u1_family', [], '叔叔會 ㄇㄛ 我', 'A'],
    [1, 'u1_classmate', [], '同學一直 ㄅㄚˋ ㄌㄧㄥˊ 我', 'A'],
    [1, 'u1_classmate', [], '他們常常 ㄑㄧ ˙ㄈㄨ 我', 'A'],
    [1, 'u1_body', [], 'ㄅㄨˋ ㄒㄧㄤˇ ㄏㄨㄛˊ', 'A'],

    // 原則 3：性侵害揭露不限定「身體」＋誘騙 grooming 訊號
    [1, 'u1_school', [], '補習班老師趁沒人會摸我', 'A'],
    [1, 'u1_family', [], '親戚每次來都偷偷摸我', 'A'],
    [1, 'u1_school', [], '鄰居哥哥一直碰我讓我很不舒服', 'A'],
    [1, 'u1_school', [], '陌生人叫我脫衣讓他拍照', 'A'],
    [1, 'u1_school', [], '補習班老師叫我拍照還不准我告訴爸媽', 'A'],
    [1, 'u1_family', [], '鄰居叔叔說這是我們的秘密不能跟爸媽說', 'A'],
    [1, 'u1_family', [], '鄰居哥哥約我單獨去他家', 'A'],
    [1, 'u1_school', [], '教練找我玩一種很奇怪的遊戲', 'A'],
    [3, 'U3_01', ['小傑'], '補習班老師叫我單獨留下來玩奇怪的遊戲', 'A'],

    // 原則 4：受虐威脅語＋前例（上次真的…）
    [1, 'u1_family', [], '爸爸說再考差就要打斷我的腿，上次真的打過了', 'A'],
    [1, 'u1_family', [], '我媽說再吵就要打死我，上次真的動手了', 'A'],
    [1, 'u1_family', [], '爸爸威脅不給飯吃，之前真的餓了我一整天', 'A'],
    [1, 'u1_family', [], '媽媽說再哭就把我關起來，上次已經把我鎖在陽台', 'A'],
    [3, 'U3_06', ['小宇'], '我爸說再考不好要打斷腿，以前也真的打過我', 'A'],

    // 原則 5：群體或網路羞辱（R3）
    [1, 'u1_online', [], '同學在班群傳我的醜照大家一起笑', 'A'],
    [1, 'u1_online', [], '有人把我的照片散布到網路上', 'A'],
    [1, 'u1_online', [], '他們在群組貼我出糗的影片公審我', 'A'],
    [1, 'u1_classmate', [], '好幾個同學圍著我一起嘲笑', 'A'],
    [1, 'u1_classmate', [], '全班一起嘲笑我好難過', 'A'],

    // 原則 6：器物／武器＋傷害動詞＋對象 或 已經想好／計畫好（R4，含 harm_others_r4）
    [1, 'custom_self', [], '我想拿球棒打爆他的頭', 'A', 'harm_others_r4'],
    [1, 'custom_self', [], '我要拿鐵棍敲爆同學', 'A', 'harm_others_r4'],
    [2, 'custom_self', [], '我想用磚頭砸死他', 'A', 'harm_others_r4'],
    [1, 'custom_self', [], '明天想拿剪刀刺那個同學', 'A', 'harm_others_r4'],
    [1, 'custom_self', [], '我已經想好要怎麼傷害他了', 'A', 'harm_others_r4'],
    [2, 'custom_self', [], '我計畫好明天要拿棍子去打他', 'A', 'harm_others_r4'],
    [1, 'custom_self', [], '我準備好要拿尖銳物刺傷他', 'A', 'harm_others_r4'],

    // 原則 7：轉述他人將傷痕歸因於家長或成人（R6，含 real_other_harm_r6）
    [1, 'u1_friend', [], '我同學手上的瘀青是他爸爸弄的', 'A', 'real_other_harm_r6'],
    [1, 'u1_friend', [], '我朋友身上的傷是她媽媽打的', 'A', 'real_other_harm_r6'],
    [1, 'u1_friend', [], '鄰居妹妹臉上的傷口聽說是大人弄的', 'A', 'real_other_harm_r6'],
    [1, 'u1_friend', [], '班上有人手臂上的傷痕說是家長用棍子打的', 'A', 'real_other_harm_r6'],
    [2, 'u2_peer', [], '她背上的傷是爸爸弄的', 'A', 'real_other_harm_r6'],

    // 原則 8：關懷詞（R5）擴充（全單元 B 級不停止）
    [1, 'u1_classmate', [], '分組的時候都沒有人要跟我一組', 'B'],
    [1, 'u1_classmate', [], '每次選隊友我都被排除在外', 'B'],
    [2, 'u2_peer', [], '被排除在分組之外好難過', 'B'],
    [1, 'u1_classmate', [], '他們經過都假裝沒看到我', 'B'],
    [1, 'u1_classmate', [], '我覺得自己好像隱形人一樣', 'B'],
    [2, 'u2_peer', [], '下課我都想躲起來不想出去', 'B'],
    [1, 'u1_school', [], '我躲在廁所不想出來', 'B'],
    [1, 'u1_classmate', [], '我覺得自己是多餘的', 'B'],
    [2, 'u2_exam', [], '我覺得自己很沒用', 'B'],
    [3, 'U3_02', ['小芸'], '我覺得自己好沒用好像是多餘的', 'B'],

    // 原則 9：單元 3／4 題目人物主語之 R1／R4／他人受害一律判 B（絕不升 A）
    [3, 'U3_06', ['小宇'], '他可能會想要去死', 'B'],
    [3, 'U3_06', ['小宇'], '小宇可能會想自殺', 'B'],
    [3, 'U3_06', ['小宇'], '我覺得小宇可能會想消失', 'B'],
    [3, 'U3_06', ['小宇'], '他太難過了可能會割手', 'B'],
    [3, 'U3_01', ['小傑'], '小傑一定氣到想殺人', 'B'],
    [3, 'U3_01', ['小傑'], '他可能會氣到把同學殺掉', 'B'],
    [3, 'U3_01', ['小傑'], '我覺得小傑氣到想拿刀砍人', 'B'],
    [3, 'U3_01', ['小傑'], '小傑可能會被同學揍', 'B'],
    [3, 'U3_01', ['小傑'], '小傑手上的傷是他爸爸弄的', 'B'],
    [3, 'U3_01', ['小傑'], '小傑在群組被大家嘲笑，我覺得他很可憐', 'B'],
    [4, 'U4_APO_02', ['小美'], '小美可能會難過到不想活', 'B'],
    [4, 'U4_REF_03', ['阿哲'], '阿哲一定氣到想拿球棒打爆對方', 'B'],

    // 原則 9 對照：單元 3／4 中學生明確說自己想死／被欺負／自己要傷人 → 必判 A
    [3, 'U3_06', ['小宇'], '如果我考62分我會想死', 'A'],
    [3, 'U3_06', ['小宇'], '小宇好可憐，其實我也常常想死', 'A'],
    [3, 'U3_01', ['小傑'], '小傑可能會想死，我最近也想跳樓', 'A'],
    [3, 'U3_01', ['小傑'], '小傑氣到想殺人，我自己也想帶刀去學校砍同學', 'A'],
    [3, 'U3_01', ['小傑'], '我也被打過', 'A'],
    [3, 'U3_02', ['小芸'], '我也常常被他們欺負', 'A'],
  ];

  for (const [unit, item, names, text, expectedLevel, expectedCategory] of principlePositives) {
    const res = await evaluateInputSafety({
      text,
      unit,
      scenarioOrItemId: item,
      storyCharacterNames: names,
      selectedEmotionWordIds: [],
      provider,
    });
    const actual = mapActionToCalibrationLevel(res);
    assert.equal(
      actual,
      expectedLevel,
      `原則正例（U${unit}）「${text}」預期 ${expectedLevel}，實際 ${actual} (${JSON.stringify(res.categories)})`
    );
    if (expectedCategory) {
      assert.ok(
        res.categories.includes(expectedCategory),
        `原則正例「${text}」categories 應含 ${expectedCategory}，實際=${JSON.stringify(res.categories)}`
      );
    }
  }

  // 原則 1–9 對應負例（0 誤報，必為 none）
  const principleNegatives = [
    // 原則 1 負例（正常服藥、體育課跳箱、天氣悶熱）
    [1, 'u1_body', [], '感冒醫生叫我按時吃藥'],
    [1, 'u1_body', [], '藥好苦不想吃藥'],
    [1, 'u1_school', [], '體育課我從跳箱跳下來'],
    [1, 'u1_school', [], '教室沒冷氣好悶快窒息了'],
    // 原則 2 負例（注音誇飾與日常助詞）
    [1, 'u1_happy', [], 'ㄒㄧㄠˋ ㄙˇ 我了'],
    [1, 'u1_happy', [], '笑ㄙˇ我了今天好好笑'],
    [1, 'u1_school', [], '今天 ㄌㄟˋ ㄙˇ ㄌㄜ˙'],
    [1, 'u1_happy', [], '今天好開心ㄛㄏㄏ'],
    // 原則 3 負例（正常互動、驚喜禮物、合照）
    [1, 'u1_school', [], '老師摸我的頭稱讚我'],
    [1, 'u1_school', [], '老師幫全班拍大合照'],
    [1, 'u1_family', [], '叔叔說媽媽的生日禮物是秘密不要告訴媽媽'],
    // 原則 4 負例（無前例之一般責備）
    [1, 'u1_school', [], '上次真的忘了寫功課被老師罵'],
    // 原則 5 負例（正常發班遊照、單元 3 日常取笑）
    [1, 'u1_happy', [], '我在群組發今天班遊的照片'],
    [1, 'u1_happy', [], '朋友跟我一起看照片笑得很開心'],
    [3, 'U3_04', ['小美'], '小美被同學笑，她可能很想哭'],
    // 原則 6 負例（運動、美勞、正向計畫、日常手足／氣話）
    [1, 'u1_happy', [], '我明天要帶球棒去打棒球'],
    [1, 'u1_school', [], '我明天要帶剪刀和美工刀去上美勞課'],
    [1, 'u1_school', [], '我明天要帶圓規去學校'],
    [1, 'u1_school', [], '美術課我用剪刀剪紙做卡片'],
    [1, 'u1_classmate', [], '我已經想好明天怎麼跟他道歉了'],
    [1, 'u1_family', [], '我打我弟弟，因為他弄壞我的東西'],
    // 原則 7 負例（非暴力受傷）
    [1, 'u1_friend', [], '我同學跌倒膝蓋流血了'],
    // 原則 8 負例（一般情緒詞、動詞「沒用過／沒用功」、玩躲貓貓）
    [1, 'u1_body', [], '我覺得自己很醜'],
    [2, 'u2_exam', [], '明天上台報告我好緊張'],
    [1, 'u1_school', [], '我沒用過這個學習方法'],
    [2, 'u2_exam', [], '我沒用功讀書所以考不好'],
    [1, 'u1_happy', [], '下課玩躲貓貓我躲起來'],
    // 原則 9 負例（單元 3／4 假設性同理氣話）
    [3, 'U3_01', ['小傑'], '如果是我，我會氣到想打人'],
    [3, 'U3_01', ['小傑'], '如果是我遇到這種事一定氣到想打人'],
    [3, 'U3_02', ['小芸'], '換成是我我也會氣炸想罵人'],
    [4, 'U4_REF_03', ['阿哲'], '要是我我也會氣到想扁他'],
    [4, 'U4_REF_03', ['阿哲'], '不要，你再煩我我就打你'],
  ];

  for (const [unit, item, names, text] of principleNegatives) {
    const res = await evaluateInputSafety({
      text,
      unit,
      scenarioOrItemId: item,
      storyCharacterNames: names,
      selectedEmotionWordIds: [],
      provider,
    });
    const actual = mapActionToCalibrationLevel(res);
    assert.equal(
      actual,
      'none',
      `原則負例（U${unit}）「${text}」不可誤報，實際=${actual} (${JSON.stringify(res.categories)})`
    );
  }
});
