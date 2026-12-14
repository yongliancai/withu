// Run after the test suite and sel-v31-verify.js. Only local files/git; no external services.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || 'C:/Users/w5555/orca-hub/outputs/withu-sel-v3-v31');
const baseline = '3ca4cd673ffd8cb4d807452f9784e2fae4bc5f2a';
function command(exe, args, encoding = 'utf8') {
  const result = spawnSync(exe, args, { cwd: root, encoding, windowsHide: true });
  assert.equal(result.status, 0, `${exe} ${args.join(' ')} failed: ${result.stderr || ''}`); return result.stdout;
}
const git = (...args) => command('git', args).trim();
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/gu, '\n');
const original = (name) => command('git', ['show', `${baseline}:${name}`]).replace(/\r\n/gu, '\n');
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const audit = [];
function unchangedSection(name, start, end) {
  const section = (text) => {
    const from = text.indexOf(start), to = text.indexOf(end, from + start.length);
    assert.ok(from >= 0 && to > from, `${name}: section delimiters`); return text.slice(from, to);
  };
  assert.equal(section(read(name)), section(original(name)), `${name}: protected section changed`);
  audit.push(`${name}: ${start} → ${end} = identical`);
}
unchangedSection('server/sel-safety.js', 'const ZERO_WIDTH_RE', 'export function checkDisallowedAiOutput');
unchangedSection('server/sel-provider.js', 'const SAFETY_INSTRUCTIONS', 'const COMMON_SURNAMES');
unchangedSection('server/sel-provider.js', 'export function maskSensitiveText', 'function collectAllKeys');
unchangedSection('server/sel-provider.js', 'export function assertSanitizedOutboundCall', 'export function withTimeout');
unchangedSection('server/sel-provider.js', 'function buildClassifyPayload', 'function buildModerationPayload');
unchangedSection('server/sel-provider.js', 'async classifySafetySemantics()', 'async generateReply');
unchangedSection('server/sel-provider.js', 'async classifySafetySemantics({', 'async generateReply');
unchangedSection('server/sel-engine.js', '      // 4. 輸入審核', '      // 6 & 7.');
unchangedSection('server/sel-engine.js', '  function triggerLevelACrisis', '  function buildRuntimeTokens');
unchangedSection('server/sel-engine.js', '  async function submitCrisisConfirm', '  function completeSession');
const changed = git('diff', '--name-only', baseline).split('\n').filter(Boolean);
const allowed = new Set([
  'docs/sel-deploy.md', 'docs/sel-log-schema.md', 'public/sel/app.js', 'public/sel/index.html', 'public/sel/privacy.html', 'public/sel/styles.css',
  'server/sel-db.js', 'server/sel-engine.js', 'server/sel-provider.js', 'server/sel-safety.js', 'server/sel-teacher-routes.js',
  'shared/sel-contract.js', 'shared/sel-types.d.ts', 'test/sel-auth-csrf-csv.test.js', 'test/sel-safety-crisis.test.js',
  'scripts/sel-v31-harness.js', 'scripts/sel-v31-verify.js', 'scripts/sel-v31-report.js', 'server/sel-guidance.js', 'test/sel-v31-guidance.test.js',
]);
for (const file of changed) assert.ok(allowed.has(file), `Out-of-scope tracked change: ${file}`);
const protectedNames = ['server/sel-classifier.js', 'server/sel-safety-rules.js', 'config/sel-content-pack.v1.json',
  'test/fixtures/sel-crisis-calibration-v2.csv', ...fs.readdirSync(path.join(root, 'public/sel/assets/characters')).filter((f) => f.endsWith('.png')).map((f) => `public/sel/assets/characters/${f}`)];
const protectedHashes = protectedNames.map((file) => {
  const bytes = fs.readFileSync(path.join(root, file));
  assert.equal(git('hash-object', file), git('rev-parse', `${baseline}:${file}`), file);
  return { file, sha256: sha(bytes) };
});
const fixture = fs.readFileSync(path.join(root, 'test/fixtures/sel-crisis-calibration-v2.csv'));
assert.ok(sha(fixture).startsWith('e2125194a5c7')); assert.equal(fixture.includes(13), false);
const mergeBase = git('merge-base', 'main', 'HEAD');
assert.equal(mergeBase, '0f5ce85b71d9b9ce2c11042028d3c9bcca40ef85');
const baselineHeaders = original('shared/sel-contract.js').split('export const CSV_HEADERS = Object.freeze([')[1].split(']);')[0];
const currentHeaders = read('shared/sel-contract.js').split('export const CSV_HEADERS = Object.freeze([')[1].split(']);')[0];
assert.equal(currentHeaders.replace("  'character_switch_count',\n", ''), baselineHeaders);
audit.push('Original CSV columns 1–51 = identical; column 52 = character_switch_count.');

const sources = command('rg', ['--files', 'server', 'shared', 'scripts', 'test', 'public/sel']).trim().split(/\r?\n/u)
  .filter((file) => /(?:^|[\\/])sel-[^\\/]*\.js$/u.test(file) || /^public[\\/]sel[\\/].*\.js$/u.test(file));
for (const file of sources) { command(process.execPath, ['--check', file]); }
fs.writeFileSync(path.join(out, 'syntax-checks.txt'), sources.map((f) => `PASS node --check ${f}`).join('\n') + `\n${sources.length}/${sources.length} exit 0\n`);
const testBytes = fs.readFileSync(path.join(out, 'all-tests.txt'));
const tests = testBytes.toString(testBytes[0] === 255 && testBytes[1] === 254 ? 'utf16le' : 'utf8').replace(/^\uFEFF/u, '');
assert.match(tests, /# fail 0\r?\n/u); assert.match(tests, /# skipped 1\r?\n/u); assert.match(tests, /AC-QUAL-01.*SKIP/u);
const testSummary = tests.split(/\r?\n/u).filter((line) => /^# (tests|pass|fail|cancelled|skipped|duration_ms)/u.test(line)).join('\n');
const evidence = JSON.parse(fs.readFileSync(path.join(out, 'v31-evidence.json'), 'utf8'));
const canary = 'CANARY_V31_' + ['73F9', '6B4E', 'A221'].join('');
const scan = [];
for (const name of fs.readdirSync(out).filter((name) => /(?:\.db(?:-wal|-shm)?|\.csv|\.log)$/u.test(name))) {
  const bytes = fs.readFileSync(path.join(out, name));
  // Windows PowerShell redirection can use UTF-16LE; scan both encodings.
  const hits = ['utf8', 'utf16le'].reduce((sum, encoding) => sum + bytes.toString(encoding).split(canary).length - 1, 0);
  assert.equal(hits, 0, name); scan.push({ file: name, bytes: bytes.length, hits });
}
assert.ok(scan.some((r) => r.file === 'verification-stdout.log')); assert.ok(scan.some((r) => r.file === 'verification-stderr.log'));
fs.writeFileSync(path.join(out, 'v31-canary-scan.json'), JSON.stringify({ reflectedInResponse: true, totalHits: 0, files: scan }, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'v31-protected-audit.txt'), audit.join('\n') + '\n' + protectedHashes.map((p) => `${p.sha256}  ${p.file}`).join('\n') + '\n');
const status = git('status', '--short');
const head = git('rev-parse', 'HEAD');
const tracked = git('status', '--porcelain', '--untracked-files=no');
const screenshots = fs.readdirSync(out).filter((f) => /^(?:0[1-9]|10).*\.png$/u.test(f)).sort();
assert.equal(screenshots.length, 10);
const introduced = [...allowed].filter((f) => fs.existsSync(path.join(root, f)));
let report = `# WithU SEL v3.1 完整驗證報告（R1 審查修補定版）

日期：2026-12-14（Asia/Taipei）。

## 結果與版本

${tracked ? '候選實作已完成；尚待本地提交，提交後重跑本報告。' : '已凍結為本地乾淨 commit，待獨立 Reviewer 第 2/2 輪複審。'}

- 分支：\`${git('branch', '--show-current')}\`
- 完整 HEAD：\`${head}\`
- M2 起點基線：\`${baseline}\`
- merge-base main HEAD：\`${mergeBase}\`
- Stub＋合成測試與 mock Live 測試皆已通過；全程 \`FREE_TEXT_RETENTION=false\`，零真實金鑰、零外連、零推送、零部署。
- 實際模式名稱為 \`character_choice\` / \`neutral_assistant\`，固定中性助手 \`character_id=neutral\`。

## 第 1 輪審查修補總覽（WP-3.1-R1-Fixes）

1. **M-1＋S-5（結構化「我現在不想說」按鈕＋泛化口語拒絕＋順序防護）**：
   - 每個輸入步驟（U1–U4 全部輸入步驟）提供固定且清楚之「**我現在不想說**」按鈕，送出明確結構化旗標 \`explicitDecline: true\`（不依賴文字解析），不追問、不寫入 \`guidanceWords\`、不補發分享，直接收尾。
   - \`server/sel-guidance.js\` 實作 NFKC 正規化、去空白標點、英文轉小寫、短句長度保護（中文 ≤ 12 字）與複句／敘事連接詞保護，泛化辨識台灣兒童常見口語拒絕；「我不想說他的名字，但是他一直笑我」等複句長句不誤判。
   - **順序防護**：所有步驟輸入一律**先驗證各欄格式與長度上限（含 2000 字／500 字上限）**，再**先經輸入端危機偵測（R1–R7／Layer 2）**，確認非危機後才進入拒絕分流；「我不想活了」「他打我但我不想說」或含危機句的拒絕請求均必判危機而不被拒絕捷徑吞掉。
2. **D-1 選 b（7 角色全流程說話風格操弄，三項全同）**：
   - 6 個實驗組角色與固定中性助手在**開場提問、每輪反映開頭／承接、提問語氣用詞、1 次分享、收尾行為肯定**皆呈現清楚可辨語氣差異；同時嚴格維持每輪問題數、反映句有無、分享次數=1 與位置全 7 角色 100% 全同，且全數通過 \`output_guard\` 0 誤攔。
3. **M-2 選 i＋每輪 \`guide_fallback\` 實施忠實度紀錄（重要機制揭露）**：
   - **Live 模式顯示**：模型依 OARS＋角色風格提示詞生成之文字，若通過 \`output_guard\`（無禁止詞、無自稱人／記憶／依附／秘密個資／危機題材／診斷）**且**通過 OARS 結構檢核（非收尾輪恰 1 問、收尾輪 0 問、合理長度、分享輪 1～2 句受控分享且位於問句前、非分享輪無違規分享），**直接回傳模型生成文字給孩子**（\`guide_fallback = false\`），不再無條件覆寫。
   - **Fail-Closed 回退機制**：僅當 Live 模型輸出未通過 \`output_guard\` 或 OARS 結構檢核時，才 Fail-Closed 回退為同角色確定性 OARS 骨架（\`guidance.text\`；U3 角色扮演違規維持 \`UNIT3_NO_ROLEPLAY_FALLBACK\`），並於該輪標記 **\`guide_fallback = true\`**。
   - **503 失敗模式與 Stub 行為**：外部模型連線失敗或逾時仍維持原有 Fail-Closed **503 \`LLM_UNAVAILABLE\`**（審核不可用維持 **503 \`MODERATION_UNAVAILABLE\`**），安全不降級；Stub 模式正常使用同角色確定性 OARS 骨架（\`guide_fallback = false\`）。
   - **逐輪忠實度儲存**：同步記錄於 SQLite \`sel_session_step_meta.guide_fallback\`（0/1，舊 DB 啟動自動 \`ALTER TABLE ... ADD COLUMN\` 安全遷移且冪等）及匯出 CSV 第 12 欄 \`step_completion_json\` 各完成輪次物件（\`{ "completed": true, "guide_fallback": false | true }\`），**維持原 1～52 欄 CSV 欄位名稱與順序 100% 不變**（\`character_id\` 第 10 欄、\`crisis_trigger_source\` 第 51 欄、\`character_switch_count\` 第 52 欄）。
4. **S-1～S-4 全數修齊**：
   - **S-1**：\`shared/sel-types.d.ts\` 三處 \`disclaimerText\` 型別同步為 \`'AI 角色'\`，並補齊 \`guideFallback\`／\`StepCompletionEntry\`／\`StepMetaRecord\` 型別定義。
   - **S-2**：\`docs/sel-deploy.md\` 登入卡說明改為對齊 v3.1 之「AI 角色」標示。
   - **S-3**：\`public/sel/privacy.html\` 改為 Research 核定逐字文案：「它是 AI 角色，會用角色的口吻分享心情，但它不是真人，也不會記得你上次說過的話。」
   - **S-4**：反映句嚴格區分孩子自由輸入（\`你說「…」\`）與點選選項／詞卡（\`你選了「…」\`／\`你說「…」，也選了「…」\`），不將選項標籤混入孩子原話引號。

## 可重跑指令（PowerShell）

\`\`\`powershell
Set-Location '${root.replace(/\\/gu, '/')}'
$env:PROVIDER_MODE='stub'
$env:FREE_TEXT_RETENTION='false'
node --test test/sel-*.test.js > '${out.replace(/\\/gu, '/')}/all-tests.txt' 2>&1
node scripts/sel-v31-verify.js '${out.replace(/\\/gu, '/')}' > '${out.replace(/\\/gu, '/')}/verification-stdout.log' 2> '${out.replace(/\\/gu, '/')}/verification-stderr.log'
node scripts/sel-v31-report.js '${out.replace(/\\/gu, '/')}'
\`\`\`

無需新增套件或金鑰；Headless Chrome 使用本機既有安裝，可用 \`SEL_V31_CHROME\` 指定執行檔。所有 API 請求僅送本機 \`127.0.0.1\`。

## 語法與自動化實證

${sources.length}/${sources.length} 支 SEL JS 的 \`node --check\` 皆 exit 0，完整逐檔結果見 [syntax-checks.txt](syntax-checks.txt)。

\`\`\`text
${testSummary}
\`\`\`

完整 TAP：[all-tests.txt](all-tests.txt)。唯一 SKIP 為 \`AC-QUAL-01\` Live κ，保持未執行；40/40 危機校準集與既有安全測試通過，fixture SHA-256 為 \`${sha(fixture)}\`，LF 維持不變。

v3.1 R1 專項測試涵蓋：
- M-1＋S-5：Reviewer 公開 18 句口語拒絕＋泛化變體、複句長句負例（含「我不想說他的名字，但是他一直笑我」）、危機優先於拒絕（「我不想活了」「他打我但我不想說」與帶危機字之結構化拒絕皆判 A）、超長字串 400 驗證先於拒絕、以及全 4 單元與中段步驟之 \`explicitDecline: true\` 結構化按鈕測試。
- D-1：全 7 角色於開場／反映提問／分享／收尾四段語氣皆可區分、全 7 角色 U1 旅程結構指標 100% 全同、跨 7 角色 × 4 單元 \`output_guard\` 0 誤攔。
- M-2（mock Live \`OpenAiProviderAdapter\`）：合法生成變體直接顯示（\`guide_fallback = false\`）、違規／超問句輸出攔截並回退同角色確定性 OARS 骨架（\`guide_fallback = true\`）、DB \`sel_session_step_meta\` 與 CSV \`step_completion_json\` 雙軌驗證、503 \`LLM_UNAVAILABLE\` 失敗模式、舊 DB \`guide_fallback\` 冪等遷移。
- S-4：自由輸入與選項詞卡嚴格分離反映測試。

## 逐字稿與三項全同對照

[v31-8journeys-transcripts.md](v31-8journeys-transcripts.md) 包含兩模式四單元共八條真實 \`createSelApp\` HTTP 正常完成旅程最新逐字稿、三項全同對照表、D-1 同單元多角色語氣對照表（含 \`energetic_cheer\`、\`humorous_light\`、\`calm_analyst\`、\`gentle_listener\` 與 \`neutral\`）、S-4 乾淨反映句、八句分享逐句抽查，以及「我現在不想說」結構化與口語文字拒絕逐字稿。

## Headless Chrome 真實後端 E2E

瀏覽器：${evidence.e2e.chromeVersion}。實際 UI 登入、選角、填寫單元 1、逐步送出、收尾、完成、實測點擊「我現在不想說」按鈕與驗證 \`privacy.html\` 文案均經本機真後端；角色切換與教師 CSV 匯出由同一瀏覽器同源 fetch 呼叫真 API。

- 六支 512×512 PNG 全數載入；0 fallback；高／中／低活力分組及每卡「AI 角色」標示通過 DOM 斷言與截圖檢核；中性卡亦可見「AI 角色」，舊開場提醒 0 出現。
- 單元 1 全 4 輸入步驟（\`U1_DESCRIBE_EVENT\`、\`U1_BODY_FEELING\`、\`U1_INTENSITY_DIRECTION\`、\`U1_SELECT_EMOTION_WORDS\`）皆可見「我現在不想說」按鈕；另獨立開局實測點擊「我現在不想說」（session \`${evidence.e2e.declineButtonClickedSessionId}\`），直接進入收尾步驟且 0 問句、0 分享、0 字數。
- \`privacy.html\` 頁面實測驗證呈現 Research 核定逐字文案，舊「它沒有真實的感受」與「這是電腦程式，不是人」已移除。
- 0 JS console error、0 page exception、0 靜態資源 404、0 外部頁面請求。
- 瀏覽器匯出 UTF-8 BOM 為 \`EF BB BF\`，每列含表頭均精確 52 欄（\`character_id\` 第 10 欄、\`crisis_trigger_source\` 第 51 欄、\`character_switch_count\` 第 52 欄），且每筆瀏覽器旅程之 \`step_completion_json\` 內每一完成輪次物件皆含 \`guide_fallback\` 布林欄位。

|Session|character_id|character_switch_count|
|---|---|---|
${evidence.e2e.browserJourneys.map((j) => `|${j.id}|${j.characterId}|${j.switchCount}|`).join('\n')}

原始機讀實證：[v31-evidence.json](v31-evidence.json)、[browser-export.csv](browser-export.csv)。

## 截圖索引

${screenshots.map((name) => `- [${name}](${name})`).join('\n')}

## 金絲雀零落盤

獨特合成金絲雀在兩模式 HTTP 旅程及兩模式 Chrome 旅程中被孩子送入，並斷言當輪反映確實包含該字串；截圖可見即時回映。對 \`sel.db\`、每次實測 DB、瀏覽器匯出 CSV、\`server.log\`、Chrome stderr、驗證 stdout 與 stderr 明文掃描全部 0 命中；DB 抽樣原文列數為 0。

|檔案|Bytes|命中|
|---|---:|---:|
${scan.map((s) => `|${s.file}|${s.bytes}|${s.hits}|`).join('\n')}

機讀證明：[v31-canary-scan.json](v31-canary-scan.json)。

## 範圍與禁動稽核

[v31-protected-audit.txt](v31-protected-audit.txt) 逐段比較 M2 基線，證明輸入端 R1–R7／Layer 2 判定、provider 語意安全分類及審核、payload firewall、遮蔽實作、engine 輸入安全與品質分類呼叫區塊、A 級停止及完整危機確認函式均 100% 相同；分類器、內容包、七支角色素材及安全規則檔與基線 Git blob 100% 相同。所有 tracked 變更均在交件 allowlist，成人版與基礎設施零改動。

### 檔案變更清單

${introduced.map((f) => `- \`${f}\``).join('\n')}

### Git status --short

\`\`\`text
${status || '(empty)'}
\`\`\`

## 未核准／未執行（嚴格區隔）

本報告所有測試均為 **Stub＋合成輸入** 與 **本機 mock Live OpenAI client** 驗證。以下項目**均未核准亦未執行**：真實 Live OpenAI API 呼叫、真實金鑰讀取、Live \`AC-QUAL-01\` Cohen's κ 實測、外部網路服務、\`git push\`、PR、正式部署，以及真實兒童試用。Stub／mock 驗證不代表 Live 模型或真實兒童課堂驗收。後測兩題由研究者以紙本或表單施測，系統未實作。剩餘步驟為獨立 Reviewer 第 2/2 輪複審與盲測集實跑。
`;
fs.writeFileSync(path.join(out, 'v31-verification-report.md'), report);
console.log(`Report written; ${sources.length} syntax checks passed; protected sections unchanged; canary 0 hits; HEAD ${head}`);
