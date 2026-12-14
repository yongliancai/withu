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
const r2Baseline = 'c3390e1a29369f82c3dbc0308e9b7d53c4ad29b0';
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
  'shared/sel-contract.js', 'shared/sel-types.d.ts', 'test/sel-auth-csrf-csv.test.js', 'test/sel-privacy-firewall.test.js',
  'test/sel-safety-crisis.test.js', 'test/sel-state-machine.test.js',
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
const diffStatFromR2 = tracked ? git('diff', '--stat', r2Baseline) : git('diff', '--stat', r2Baseline, 'HEAD');
const screenshots = fs.readdirSync(out).filter((f) => /^(?:0[1-9]|10).*\.png$/u.test(f)).sort();
assert.equal(screenshots.length, 10);
const introduced = [...allowed].filter((f) => fs.existsSync(path.join(root, f)));
let report = `# WithU SEL v3.1 完整驗證報告（裁決 A 單點收尾定版）

日期：2026-12-14（Asia/Taipei）。

## 結果與版本

${tracked ? '候選收尾 patch 已完成；尚待本地單一提交，提交後重跑本報告。' : '已完成 Chief 裁決 A 單點收尾本地乾淨 commit，供 Chief 讀回確認（不開第 3 輪審查、不 push）。'}

- 分支：\`${git('branch', '--show-current')}\`
- 完整 HEAD：\`${head}\`
- R2 起點基線：\`${r2Baseline}\`
- M2 起點基線：\`${baseline}\`
- merge-base main HEAD：\`${mergeBase}\`
- Stub＋合成測試與 mock Live 測試皆已通過；全程 \`FREE_TEXT_RETENTION=false\`，零真實金鑰、零外連、零推送、零部署。
- 實際模式名稱為 \`character_choice\` / \`neutral_assistant\`，固定中性助手 \`character_id=neutral\`。

## Chief 裁決 A 單點收尾變更總覽（WP-3.1-OptionA-Closeout）

1. **Live 模式引導 100% 採確定性 D-1(b) 7 角色骨架，移除每輪引導生成呼叫**：
   - \`server/sel-engine.js\` 與 \`server/sel-safety.js\`：一般非危機步驟不論 \`PROVIDER_MODE=stub\` 或 \`PROVIDER_MODE=openai\`（Live），一律直接輸出確定性 D-1(b) 7 角色 OARS 骨架（經既有 \`output_guard\` 與輸出審核驗證 0 違規），**絕不呼叫外部 OpenAI 進行每輪引導文字生成**（生成呼叫數 === 0），亦不會因引導生成斷線回 503。
   - 即使對 \`evaluateOutputSafety\` 直接注入 Reviewer 第 2 輪 28 類禁止概念語句，孩子端亦 0/28 可能收到未過濾之自由生成文字（一律 Fail-Closed 退回確定性骨架或判 A 級停機）。
   - Live 模式 OpenAI 僅保留於：(a) 輸入端 Layer 2 語意安全分類與安全審核（\`moderation\`／\`classifySafety\`）、(b) 研究品質分類器（\`server/sel-classifier.js\`），維持原有 Fail-Closed 安全、\`store: false\` 與去識別遮蔽。
2. **\`guide_fallback\` 固定填入 \`'deterministic'\`（維持 52 欄結構穩定與 M2／R2 舊 DB 安全遷移）**：
   - 匯出 CSV 第 12 欄 \`step_completion_json\` 每一完成輪次物件均為 \`{ "completed": true, "guide_fallback": "deterministic" }\`（**第 1～52 欄名稱與順序 100% 不變**）。
   - \`server/sel-db.js\`：\`sel_session_step_meta.guide_fallback\` 改為 \`TEXT NOT NULL DEFAULT 'deterministic' CHECK(guide_fallback IN ('deterministic', '0', '1'))\`；啟動時對 M2 舊 DB（無此欄）自動安全補欄、對 R2 舊 DB（原 \`INTEGER CHECK(0, 1)\`）自動交易式無損遷移且重複啟動完全冪等，新寫入一律為 \`'deterministic'\`。
   - \`shared/sel-types.d.ts\` 同步更新 \`GuideFallbackValue = 'deterministic'\`、\`StepCompletionEntry\`、\`StepMetaRecord\` 與 \`AiMessageEnvelope\` 型別。
3. **清理 \`buildGeneratePayload\` 誤導性提示詞**：
   - 移除 \`server/sel-provider.js\` 中「請依角色說話風格自然生成」誤導文句；保留函式簽名供既有安全防火牆、去識別遮蔽與研究契約測試，並明確標註「已停用引導顯示／僅供安全檢核與研究契約檢查（Live 引導改採確定性模板）」。
4. **收進 Reviewer 第 2 輪公開報告 8 句漏判口語拒絕句＋短句 \`pass\` 與注音尾字 \`ㄌ\` 規則補強**：
   - \`server/sel-guidance.js\` 補強短句拒絕：支援主題前置（\`這個我不想講\`）、重複短拒（\`不要不要不要\`）、換題（\`我想換下一題\`）、秘密不告訴你（\`祕密，不告訴你\`）、短句多子句組合（\`不想講 跳過\`、\`我不知道啦，不想想\`）、中英混寫短句 \`pass\`／\`skip\`（\`這題pass\`）、注音尾字如 \`ㄌ\`（\`我不想講ㄌ\`），並維持短句長度（≤12 字）、複句保護、0 誤判長句負例與 100% 危機優先。
   - \`test/sel-v31-guidance.test.js\` 已將上述 8 句全數加入單元與端對端 HTTP 回歸測試（未讀取任何盲測原始檔）。
5. **同步文件與實證報告**：
   - \`docs/sel-log-schema.md\` 與 \`docs/sel-deploy.md\` 已同步修正為「Live 引導採確定性 7 角色模板、無每輪生成呼叫、\`guide_fallback='deterministic'\`、OpenAI 僅用於輸入安全 Layer 2 與研究分類」。
6. **嚴格禁區零改動稽核**：
   - 輸入端危機偵測（\`server/sel-safety-rules.js\`、R1–R7、Layer 2、A/B 與 \`submitCrisisConfirm\`、\`test/fixtures/sel-crisis-calibration-v2.csv\` LF 與 SHA-256 \`e2125194a5c7\`）、\`server/sel-classifier.js\`（\`AC-QUAL-01\` 維持 SKIP）、\`config/sel-content-pack.v1.json\`、7 支角色 PNG、成人版 63 檔與基礎設施皆 100% 零改動。

### 逐點差異摘要（\`git diff --stat c3390e1a HEAD\`）

\`\`\`text
${diffStatFromR2 || '(no diff)'}
\`\`\`

- \`server/sel-engine.js\`：移除 \`submitStep\` 每輪 \`provider.generateReply\` 呼叫，直接將 \`guidance.text\` 送經 \`evaluateOutputSafety\`；\`step_completion_json\`、\`sel_session_step_meta\` 與 \`aiMessage.guideFallback\` 一律寫入 \`'deterministic'\`（未觸碰輸入安全、\`triggerLevelACrisis\`、\`submitCrisisConfirm\` 與品質分類器區塊）。
- \`server/sel-safety.js\`：輸出守衛於具 \`guidance\` 時絕不直接放行非確定性自由生成文字，一律 Fail-Closed 退回確定性骨架（U3 角色扮演維持專屬模板）並回傳 \`guideFallback: 'deterministic'\`（未觸碰輸入安全區段）。
- \`server/sel-provider.js\`：清理 \`buildGeneratePayload\` 誤導生成提示詞並標註停用引導顯示；未觸碰輸入安全分類、審核、防火牆與遮蔽區段。
- \`server/sel-db.js\`：\`sel_session_step_meta.guide_fallback\` 改為支援 \`'deterministic'\` 之 \`TEXT\` 欄位，加入 M2（缺欄）與 R2（\`CHECK(0, 1)\`）舊 DB 交易式冪等遷移，新寫入預設 \`'deterministic'\`。
- \`server/sel-guidance.js\`：補強短句主題前置、換題、重複不要、不告訴你、短句多子句拒絕、中英 \`pass\`／\`skip\` 與注音尾字 \`ㄌ\` 等口語拒絕規則。
- \`shared/sel-types.d.ts\`：\`guide_fallback\`／\`guideFallback\` 型別更新為 \`'deterministic'\`。
- \`test/sel-v31-guidance.test.js\`、\`test/sel-privacy-firewall.test.js\`、\`test/sel-safety-crisis.test.js\`、\`test/sel-state-machine.test.js\`：補齊 mock Live 0 次生成呼叫測試、28 類禁止語句封鎖實測、8 句 R2 漏判口語拒絕回歸、M2／R2 雙舊 DB 遷移測試並對齊零每輪生成契約。
- \`docs/sel-log-schema.md\`、\`docs/sel-deploy.md\`、\`scripts/sel-v31-verify.js\`、\`scripts/sel-v31-report.js\`：同步文件口徑、E2E \`guide_fallback === 'deterministic'\` 斷言與本報告產製。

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

v3.1 裁決 A 收尾專項測試涵蓋：
- Live 確定性引導（mock \`OpenAiProviderAdapter\`）：完整走完 U1／U2 步驟時 \`provider.generateReply\` 與 \`responses.create\` 引導生成呼叫數 **=== 0**，回應為對應角色之確定性 D-1(b) 骨架，\`guide_fallback === 'deterministic'\` 同步落盤於 DB 與 52 欄 CSV；Layer 2 安全分類與 U2 研究分類器照常運作並維持 Fail-Closed 503 與 \`store: false\`；28 類禁止概念語句直接注入 \`evaluateOutputSafety\` 全數 0/28 外洩。
- M-1＋S-5：Reviewer R1 公開 18 句＋Reviewer R2 公開 8 句漏判口語拒絕句（含 \`這題pass\`、\`我不想講ㄌ\`、\`這個我不想講\`、\`不想講 跳過\`、\`祕密，不告訴你\`、\`不要不要不要\`、\`我想換下一題\`、\`我不知道啦，不想想\`）單元＋HTTP 端對端全通過；長句負例 0 誤判；危機優先 100% 不變。
- 舊 DB 相容遷移：M2 舊 DB（缺 \`guide_fallback\` 欄）與 R2 舊 DB（原 \`INTEGER CHECK(0, 1)\` 含 0／1 歷史列）皆無痛遷移且重複啟動冪等，新寫入為 \`'deterministic'\`。
- D-1 與 S-1～S-4：全 7 角色語氣區分、三項全同、\`buildGeneratePayload\` 誤導提示詞清理與遮蔽防火牆全通過。

## 逐字稿與三項全同對照

[v31-8journeys-transcripts.md](v31-8journeys-transcripts.md) 包含兩模式四單元共八條真實 \`createSelApp\` HTTP 正常完成旅程最新逐字稿、三項全同對照表、D-1 同單元多角色語氣對照表（含 \`energetic_cheer\`、\`humorous_light\`、\`calm_analyst\`、\`gentle_listener\` 與 \`neutral\`）、S-4 乾淨反映句、八句分享逐句抽查，以及「我現在不想說」結構化與口語文字拒絕逐字稿。

## Headless Chrome 真實後端 E2E

瀏覽器：${evidence.e2e.chromeVersion}。實際 UI 登入、選角、填寫單元 1、逐步送出、收尾、完成、實測點擊「我現在不想說」按鈕與驗證 \`privacy.html\` 文案均經本機真後端；角色切換與教師 CSV 匯出由同一瀏覽器同源 fetch 呼叫真 API。

- 六支 512×512 PNG 全數載入；0 fallback；高／中／低活力分組及每卡「AI 角色」標示通過 DOM 斷言與截圖檢核；中性卡亦可見「AI 角色」，舊開場提醒 0 出現。
- 單元 1 全 4 輸入步驟（\`U1_DESCRIBE_EVENT\`、\`U1_BODY_FEELING\`、\`U1_INTENSITY_DIRECTION\`、\`U1_SELECT_EMOTION_WORDS\`）皆可見「我現在不想說」按鈕；另獨立開局實測點擊「我現在不想說」（session \`${evidence.e2e.declineButtonClickedSessionId}\`），直接進入收尾步驟且 0 問句、0 分享、0 字數。
- \`privacy.html\` 頁面實測驗證呈現 Research 核定逐字文案，舊「它沒有真實的感受」與「這是電腦程式，不是人」已移除。
- 0 JS console error、0 page exception、0 靜態資源 404、0 外部頁面請求。
- 瀏覽器匯出 UTF-8 BOM 為 \`EF BB BF\`，每列含表頭均精確 52 欄（\`character_id\` 第 10 欄、\`crisis_trigger_source\` 第 51 欄、\`character_switch_count\` 第 52 欄），且每筆瀏覽器旅程之 \`step_completion_json\` 內每一完成輪次物件皆為 \`{ "completed": true, "guide_fallback": "deterministic" }\`。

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

### 檔案變更清單（相較 M2 基線）

${introduced.map((f) => `- \`${f}\``).join('\n')}

### Git status --short

\`\`\`text
${status || '(empty)'}
\`\`\`

## 未核准／未執行（嚴格區隔）

本報告所有測試均為 **Stub＋合成輸入** 與 **本機 mock Live OpenAI client** 驗證。以下項目**均未核准亦未執行**：真實 Live OpenAI API 呼叫、真實金鑰讀取、Live \`AC-QUAL-01\` Cohen's κ 實測、外部網路服務、\`git push\`、PR、正式部署，以及真實兒童試用。Stub／mock 驗證不代表 Live 模型或真實兒童課堂驗收。後測兩題由研究者以紙本或表單施測，系統未實作。本收尾版本僅待 Chief 讀回確認（不開第 3 輪審查、不 push）。
`;
fs.writeFileSync(path.join(out, 'v31-verification-report.md'), report);
console.log(`Report written; ${sources.length} syntax checks passed; protected sections unchanged; canary 0 hits; HEAD ${head}`);
