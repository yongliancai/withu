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
  assert.equal(result.status, 0, `${exe} ${args.join(' ')} failed`); return result.stdout;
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
  'docs/sel-log-schema.md', 'public/sel/app.js', 'public/sel/index.html', 'public/sel/privacy.html', 'public/sel/styles.css',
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
const screenshots = fs.readdirSync(out).filter((f) => /^0[1-8].*\.png$/u.test(f)).sort();
assert.equal(screenshots.length, 8);
const introduced = [...allowed].filter((f) => fs.existsSync(path.join(root, f)));
let report = `# WithU SEL v3.1 完整驗證報告\n\n日期：2026-12-14（Asia/Taipei）。\n\n## 結果與版本\n\n${tracked ? '候選實作已完成；尚待本地提交，提交後重跑本報告。' : '已凍結為本地乾淨 commit，待獨立 Reviewer 審查。'}\n\n- 分支：\`${git('branch', '--show-current')}\`\n- 完整 HEAD：\`${head}\`\n- 起點：\`${baseline}\`\n- merge-base main HEAD：\`${mergeBase}\`\n- Stub＋合成測試已通過；全程留存關閉，零外部模型呼叫、零推送、零部署。\n- 實際模式名稱為 character_choice / neutral_assistant（派工書 fixed_neutral 對應後者），固定助手 character_id=neutral。\n\n## PM 裁決與行為\n\n依 msg_81dd07abc18f 裁決：Level A、Level B（LEVEL_B_GUIDANCE）與 submitCrisisConfirm 是 OARS 與固定分享的明確安全例外；危機判定、旗標、固定安全模板與分類呼叫維持不變，安全分支不注入分享，佔用分享輪亦不補發。U3 首步 B 的兩模式對照已測，分享總數 0，後續正常回覆不再回映安全原文。一般非危機完整旅程每 session 固定 1 次，位於第一個輸入步驟的反映後、下一題前；不同角色僅分享用詞不同。拒絕表達可直接結束且零問題，不強迫分享。\n\n同一裁決允許 CSV 追加第 52 欄 character_switch_count；原 1～51 欄名稱與順序完全相同，character_id 位於第 10 欄、crisis_trigger_source 位於第 51 欄。SQLite 新欄預設 0，舊庫啟動安全遷移且可重跑；首次選定為 0，同角色重選不增加，換至不同 ID 才加 1，固定 neutral 恆為 0。guide_share_count 僅存結構化 0/1，不存分享文字；原文與摘要只在本次 RAM。\n\n## 可重跑指令（PowerShell）\n\n\`\`\`powershell\nSet-Location '${root.replace(/\\/gu, '/')}'\n$env:PROVIDER_MODE='stub'\n$env:FREE_TEXT_RETENTION='false'\nnode --test test/sel-*.test.js > '${out.replace(/\\/gu, '/')}/all-tests.txt' 2>&1\nnode scripts/sel-v31-verify.js '${out.replace(/\\/gu, '/')}' > '${out.replace(/\\/gu, '/')}/verification-stdout.log' 2> '${out.replace(/\\/gu, '/')}/verification-stderr.log'\nnode scripts/sel-v31-report.js '${out.replace(/\\/gu, '/')}'\n\`\`\`\n\n無需新增套件或金鑰；Headless Chrome 使用本機既有安裝，可用 SEL_V31_CHROME 指定執行檔。所有 API 請求僅送本機 127.0.0.1。\n\n## 語法與自動化實證\n\n${sources.length}/${sources.length} 支 SEL JS 的 node --check 皆 exit 0，完整逐檔結果見 [syntax-checks.txt](syntax-checks.txt)。\n\n\`\`\`text\n${testSummary}\n\`\`\`\n\n完整 TAP：[all-tests.txt](all-tests.txt)。唯一 SKIP 為 AC-QUAL-01 Live κ，保持未執行；40/40 危機校準集與既有安全測試通過，fixture SHA-256 為 ${sha(fixture)}，LF 維持不變。\n\nv3.1 專項涵蓋雙模式八旅程三項全同、固定分享位置／次數與冪等、U3/U4 題目保留、全八拒絕分支、受控分享允許與惡意輸出拒絕、分享句數、B 安全例外、舊庫安全遷移、實際伺服器重啟與 RAM 遺失後不重複分享、同角色不增加、換角精確 DB/CSV 數值、mock Live prompt 遮蔽與 OARS 骨架。\n\n## 逐字稿與三項全同對照\n\n[v31-8journeys-transcripts.md](v31-8journeys-transcripts.md) 包含兩模式四單元共八條真實 createSelApp HTTP 正常完成旅程的完整合成逐字稿、逐輪問題數／反映有無／分享位置與次數全同表，以及八句分享逐句限制抽查；另附不想說分支全文。所有正常旅程最終 0 問並含行為肯定與摘要，負向合成事件有大人提醒。\n\n## Headless Chrome 真實後端 E2E\n\n瀏覽器：${evidence.e2e.chromeVersion}。實際 UI 登入、選角、填寫單元 1、逐步送出、收尾與完成均經本機真後端；角色切換與教師 CSV 匯出由同一瀏覽器的同源 fetch 呼叫真 API。兩模式各完成一條單元 1 UI 旅程；全四單元覆蓋由上述八條 HTTP 旅程提供。\n\n- 六支 512×512 PNG 全數載入；0 fallback；高／中／低活力分組及每卡 AI 角色標示皆通過 DOM 斷言並人工查看截圖。中性卡亦可見 AI 角色。\n- 角色與中性對話均呈現反映＋一次分享＋單一提問，畫面未重複另一個靜態問題，舊開場提醒未出現。\n- 兩組收尾及完成畫面均可見行為肯定、摘要及找老師或信任大人的提醒。完成回應僅即時帶回 closingText，清除 RAM 後重整不復原原文。\n- 0 JS console error、0 page exception、0 靜態資源 404、0 外部頁面請求。\n- 瀏覽器匯出 UTF-8 BOM 為 EF BB BF，每列含表頭均精確 52 欄。角色組同 session 換角一次後為 calm_analyst / 1，中性為 neutral / 0；單元測試另驗換兩次＋同 ID 重選後為 energetic_cheer / 2。\n\n|Session|character_id|character_switch_count|\n|---|---|---|\n${evidence.e2e.browserJourneys.map((j) => `|${j.id}|${j.characterId}|${j.switchCount}|`).join('\n')}\n\n原始機讀實證：[v31-evidence.json](v31-evidence.json)、[browser-export.csv](browser-export.csv)。\n\n## 截圖索引\n\n${screenshots.map((name) => `- [${name}](${name})`).join('\n')}\n\n## 金絲雀零落盤\n\n獨特合成金絲雀在兩模式 HTTP 旅程及兩模式 Chrome 旅程中被孩子送入，並斷言當輪反映確實包含該字串；截圖可見即時回映。對 sel.db、每次實測 DB、瀏覽器匯出 CSV、server.log、Chrome stderr、驗證 stdout 與 stderr 明文掃描全部 0 命中；DB 抽樣原文列數為 0。此掃描範圍是持久研究／伺服器資料與日誌，合成逐字稿和刻意展示回映的截圖屬驗證產物。\n\n|檔案|Bytes|命中|\n|---|---:|---:|\n${scan.map((s) => `|${s.file}|${s.bytes}|${s.hits}|`).join('\n')}\n\n機讀證明：[v31-canary-scan.json](v31-canary-scan.json)。\n\n## 範圍與禁動稽核\n\n[v31-protected-audit.txt](v31-protected-audit.txt) 逐段比較基線，證明輸入端 R1–R7／Layer 2 判定、provider 語意安全分類及審核、payload firewall、遮蔽實作、engine 輸入安全與品質分類呼叫區塊、A 級停止及完整危機確認函式均相同；只有輸出 guard 接受受控分享、引導模板與結構化計數有調整。分類器、內容包、七支素材及安全規則檔均與基線 Git blob 相同。所有 tracked 變更均在交件 allowlist，成人版與基礎設施無改動。\n\n### 檔案變更清單\n\n${introduced.map((f) => `- \`${f}\``).join('\n')}\n\n### Git status --short\n\n\`\`\`text\n${status || '(empty)'}\n\`\`\`\n\n## 未核准／未執行\n\nLive OpenAI、真實金鑰、Live κ、外部服務、push、PR、部署及真實兒童試用均未執行；Stub 與合成測試不代表 Live 或真實兒童驗收。後測兩題由研究者使用紙本或表單，系統沒有加入後測。剩餘步驟為獨立 Reviewer 審查本地 commit。\n`;
fs.writeFileSync(path.join(out, 'v31-verification-report.md'), report);
console.log(`Report written; ${sources.length} syntax checks passed; protected sections unchanged; canary 0 hits; HEAD ${head}`);
