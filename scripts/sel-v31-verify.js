// Re-run: PROVIDER_MODE=stub FREE_TEXT_RETENTION=false node scripts/sel-v31-verify.js <absolute-output-directory>
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { startHarness, runJourney, parseCsv } from './sel-v31-harness.js';
import { validateGuideShare } from '../server/sel-safety.js';

const out = path.resolve(process.argv[2] || 'C:/Users/w5555/orca-hub/outputs/withu-sel-v3-v31');
fs.mkdirSync(out, { recursive: true });
const write = (name, text) => fs.writeFileSync(path.join(out, name), text);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const canary = 'CANARY_V31_' + ['73F9', '6B4E', 'A221'].join('');
const stream = fs.createWriteStream(path.join(out, 'server.log'));
const ctx = await startHarness({ dbPath: path.join(out, `sel-${Date.now()}.db`), silentLogs: false, logStream: stream });
const dbPath = ctx.instance.config.dbPath;
const evidence = { provider: 'stub', retention: false, e2e: {}, canary: {} };
let chrome;
let cdp;

class Cdp {
  constructor(ws) {
    this.ws = ws; this.seq = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener('message', (event) => {
      const value = JSON.parse(event.data);
      if (value.id) {
        const pending = this.pending.get(value.id); this.pending.delete(value.id);
        if (value.error) pending?.reject(new Error(JSON.stringify(value.error))); else pending?.resolve(value.result);
      } else this.events.push(value);
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
    return new Cdp(ws);
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('Browser evaluation exception: ' + r.exceptionDetails.text);
    return r.result.value;
  }
  async until(expression) {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) { if (await this.evaluate(expression)) return; await delay(80); }
    throw new Error('Browser condition timed out: ' + expression);
  }
  async screenshot(name) {
    await this.evaluate('document.fonts.ready.then(() => true)');
    const { cssContentSize: size } = await this.send('Page.getLayoutMetrics');
    const image = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 } });
    write(name, Buffer.from(image.data, 'base64'));
  }
}

try {
  const journeys = [];
  for (const mode of ['character_choice', 'neutral_assistant']) {
    for (const unit of [1, 2, 3, 4]) {
      const journey = await runJourney(ctx, mode, unit, { canaryPrefix: canary + ' ' });
      assert.ok(journey.messages[0].includes(canary));
      journeys.push(journey);
    }
  }
  const refusalStructured = await runJourney(ctx, 'character_choice', 1, { explicitDecline: true, characterId: 'gentle_listener' });
  const refusalColloquial = await runJourney(ctx, 'character_choice', 1, { decline: true, declineText: '我不想說了', characterId: 'humorous_light' });

  // D-1 multi-character comparison on the same unit (Unit 1): energetic_cheer, calm_analyst, humorous_light vs gentle_listener & neutral
  const compareChars = ['energetic_cheer', 'humorous_light', 'calm_analyst'];
  const extraCharJourneys = [];
  for (const charId of compareChars) {
    const j = await runJourney(ctx, 'character_choice', 1, { characterId: charId });
    extraCharJourneys.push(j);
  }

  let md = '# v3.1 八條正常旅程逐字紀錄（Stub＋合成輸入，裁決 A 單點收尾定版）\n\n';
  md += '實際對照模式 ID 為 `neutral_assistant`，對應派工書 fixed_neutral；角色 ID 為 `neutral`。各單元步驟數與順序沿用 v3。依 Chief 裁決 A，Stub 與 Live 模式之一般非危機引導語句皆 100% 採確定性 D-1(b) 7 角色 OARS 骨架（零每輪生成呼叫，`guide_fallback = "deterministic"`）。安全分支為明確例外，不補發被安全模板佔用的分享輪；結構化「我現在不想說」按鈕與補強後口語短句拒絕皆可直接結束，不追問、不分享。\n\n';
  md += '## 兩組三項全同對照\n\n|單元|character_choice 問題數 / 反映 / 分享|neutral_assistant 問題數 / 反映 / 分享|全同|\n|---|---|---|---|\n';
  for (const unit of [1, 2, 3, 4]) {
    const a = journeys.find((j) => j.unit === unit && j.mode === 'character_choice');
    const b = journeys.find((j) => j.unit === unit && j.mode === 'neutral_assistant');
    assert.deepEqual(a.structure, b.structure);
    const describe = (j) => j.structure.map((t, i) => `R${i}: ${t.questions}/${t.reflection ? '有' : '無'}/${t.shares}`).join('；');
    md += `|U${unit}|${describe(a)}|${describe(b)}|是|\n`;
  }
  md += '\nR0 為開場；R1 起均先反映（S-4 嚴格區分「你說『…』」與「你選了『…』」）。分享固定 R1，位於反映後、下一題前；每條正常旅程分享總數為 1，最後一輪問題數為 0。\n\n';

  md += '## D-1 同單元多角色語氣對照（單元 1，結構 100% 全同）\n\n';
  md += '|角色 ID|R0 開場提問|R1 反映＋分享＋提問|最終輪收尾（行為肯定＋摘要＋提醒）|結構與中性組全同|\n|---|---|---|---|---|\n';
  const u1Neutral = journeys.find((j) => j.unit === 1 && j.mode === 'neutral_assistant');
  const u1Gentle = journeys.find((j) => j.unit === 1 && j.mode === 'character_choice');
  for (const j of [u1Neutral, u1Gentle, ...extraCharJourneys]) {
    assert.deepEqual(j.structure, u1Neutral.structure);
    const r0 = j.transcript[0].text;
    const r1 = j.messages[0].replaceAll(canary + ' ', '');
    const rFinal = j.messages.at(-1).replaceAll(canary + ' ', '');
    md += `|\`${j.characterId}\`|${r0}|${r1}|${rFinal}|是|\n`;
  }

  md += '\n## 八句分享逐句抽查\n\n|模式／單元|完整分享句|句數|無危機題材|無自稱人／記憶|無依附|無索取秘密個資|未替代情境|\n|---|---|---|---|---|---|---|---|\n';
  for (const j of journeys) {
    const share = j.messages[0].match(/換成是我[^。！]*[。！]/u)?.[0];
    assert.ok(share); assert.equal(validateGuideShare(share), null);
    assert.equal(j.structure.reduce((n, t) => n + t.shares, 0), 1);
    md += `|${j.mode} U${j.unit}|${share}|1|通過|通過|通過|通過|${j.unit >= 3 ? '通過：題目另顯示，下一題保留原任務' : '不適用'}|\n`;
  }

  const sections = [
    ...journeys.map((j) => ({ title: `${j.mode} × U${j.unit}（${j.characterId}）`, j })),
    { title: `附錄 A：同單元實驗組角色對照（character_choice × U1：energetic_cheer）`, j: extraCharJourneys[0] },
    { title: `附錄 B：同單元實驗組角色對照（character_choice × U1：calm_analyst）`, j: extraCharJourneys[2] },
    { title: '附錄 C：結構化按鈕拒絕（「我現在不想說」explicitDecline: true）', j: refusalStructured },
    { title: '附錄 D：口語短句文字拒絕（「我不想說了」）', j: refusalColloquial },
  ];
  for (const { title, j } of sections) {
    md += `\n## ${title}\n\n`;
    md += `**選定題目：${j.scenario.id}／${j.scenario.label}**\n\n${j.scenario.storyText || j.scenario.scenarioText || j.scenario.desc || ''}\n\n`;
    for (const t of j.transcript) md += `**${t.role === 'child' ? '孩子（合成輸入）' : 'AI 角色'} / ${t.step}**\n\n${t.text}\n\n`;
    md += `完成：${j.stored.status}；share_count=${j.stored.guideShareCount}；character_switch_count=${j.stored.characterSwitchCount}。\n`;
  }
  write('v31-8journeys-transcripts.md', md);

  const chromePath = process.env.SEL_V31_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  assert.ok(fs.existsSync(chromePath), 'Installed Headless Chrome is required; no downloads permitted.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sel-v31-chrome-'));
  const browserLog = fs.openSync(path.join(out, 'chrome-stderr.log'), 'w');
  chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-default-apps', '--disable-extensions', '--disable-domain-reliability',
    '--safebrowsing-disable-auto-update', '--metrics-recording-only', '--no-proxy-server', 'about:blank'],
  { windowsHide: true, stdio: ['ignore', 'ignore', browserLog] });
  fs.closeSync(browserLog);
  const activePort = path.join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + 15000;
  while (!fs.existsSync(activePort) && Date.now() < deadline) await delay(100);
  assert.ok(fs.existsSync(activePort), 'Chrome DevTools failed to start.');
  const debugPort = fs.readFileSync(activePort, 'utf8').split('\n')[0];
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  for (const method of ['Page.enable', 'Runtime.enable', 'Network.enable']) await cdp.send(method);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1100, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Network.setBlockedURLs', { urls: ['https://*', 'http://*.google.com/*'] });
  const browserJourneys = [];
  const declineButtonStepsChecked = [];

  for (const mode of ['character_choice', 'neutral_assistant']) {
    const seeded = ctx.seed(mode, 1);
    await cdp.send('Network.clearBrowserCookies');
    await cdp.send('Page.navigate', { url: ctx.base + '/' });
    await cdp.until(`document.querySelector('#view-login') && !document.querySelector('#view-login').classList.contains('hidden')`);
    await cdp.evaluate(`document.querySelector('#input-class-code').value=${JSON.stringify(seeded.cls.classCode)};document.querySelector('#input-login-code').value=${JSON.stringify(seeded.loginCode)};document.querySelector('#login-form').requestSubmit();true`);
    await cdp.until(`!document.querySelector('#view-lobby').classList.contains('hidden') && document.querySelectorAll('#scenario-list button').length > 0`);
    assert.equal(await cdp.evaluate(`document.body.innerText.includes('這是電腦程式，不是人')`), false);
    if (mode === 'character_choice') {
      await cdp.until(`[...document.querySelectorAll('#character-grid img')].length === 6 && [...document.querySelectorAll('#character-grid img')].every(i => i.complete && i.naturalWidth === 512 && i.naturalHeight === 512)`);
      assert.deepEqual(await cdp.evaluate(`[...document.querySelectorAll('.energy-heading')].map(e => e.innerText)`), ['高活力', '中活力', '低活力']);
      assert.equal(await cdp.evaluate(`[...document.querySelectorAll('.character-card')].every(e => e.innerText.includes('AI 角色'))`), true);
      assert.equal(await cdp.evaluate(`document.querySelectorAll('#character-grid .avatar-fallback').length`), 0);
      evidence.e2e.characterPngsLoaded = 6; evidence.e2e.fallbacks = 0;
      await cdp.screenshot('01-character-energy-groups.png');
      await cdp.evaluate(`[...document.querySelectorAll('.character-card')].find(e=>e.innerText.includes('溫柔傾聽')).click();true`);
    } else {
      await cdp.until(`!!document.querySelector('#neutral-guide-card img') && document.querySelector('#neutral-guide-card img').complete && document.querySelector('#neutral-guide-card img').naturalWidth === 512`);
      assert.equal(await cdp.evaluate(`document.querySelectorAll('#neutral-guide-card .avatar-fallback').length`), 0);
      evidence.e2e.neutralPngLoaded = true;
      await cdp.screenshot('02-neutral-ai-role.png');
    }
    await cdp.evaluate(`document.querySelector('#btn-start-session').click();true`);
    await cdp.until(`!!document.querySelector('#u1-event-text')`);
    // Verify structured '我現在不想說' button on Step 1
    assert.equal(await cdp.evaluate(`document.querySelector('#btn-decline')?.innerText?.trim()`), '我現在不想說');
    declineButtonStepsChecked.push(`${mode}:U1_DESCRIBE_EVENT`);

    await cdp.evaluate(`document.querySelector('#u1-event-text').value=${JSON.stringify(canary + ' 今天比賽失望又難過，胸口很悶')};document.querySelector('#btn-step-submit').click();true`);
    await cdp.until(`document.querySelector('#ai-bubble-text').innerText.includes('換成是我')`);
    const firstReply = await cdp.evaluate(`document.querySelector('#ai-bubble-text').innerText`);
    assert.match(firstReply, /你說「.+」[。！]換成是我.+[。！].+[？]$/u);
    assert.equal((firstReply.match(/[？?]/gu) || []).length, 1); assert.ok(firstReply.includes(canary));
    assert.equal(await cdp.evaluate(`document.querySelector('#session-step-prompt').innerText`), '');
    assert.equal(await cdp.evaluate(`document.querySelector('#btn-decline')?.innerText?.trim()`), '我現在不想說');
    declineButtonStepsChecked.push(`${mode}:U1_BODY_FEELING`);
    await cdp.screenshot(mode === 'character_choice' ? '03-character-reflection-share.png' : '04-neutral-reflection-share.png');

    const me = await cdp.evaluate(`fetch('/api/sel/me').then(r=>r.json())`);
    const id = me.activeSession?.sessionId || ctx.instance.db.getActiveSelSessionByStudent(seeded.student.id).id;
    if (mode === 'character_choice') {
      const switchResult = await cdp.evaluate(`fetch('/api/sel/sessions/${id}/character',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({characterId:'calm_analyst'})}).then(r=>r.json())`);
      assert.equal(switchResult.session.characterId, 'calm_analyst'); assert.equal(switchResult.session.characterSwitchCount, 1);
    }
    await cdp.evaluate(`document.querySelector('#step-body .chip-btn').click();document.querySelector('#btn-step-submit').click();true`);
    await cdp.until(`!!document.querySelector('.scale-grid')`);
    assert.equal(await cdp.evaluate(`document.querySelector('#btn-decline')?.innerText?.trim()`), '我現在不想說');
    declineButtonStepsChecked.push(`${mode}:U1_INTENSITY_DIRECTION`);

    await cdp.evaluate(`document.querySelectorAll('.scale-grid button')[2].click();document.querySelectorAll('.direction-grid button')[1].click();document.querySelector('#btn-step-submit').click();true`);
    await cdp.until(`!!document.querySelector('#step-body .chip-grid') && !document.querySelector('.scale-grid')`);
    assert.equal(await cdp.evaluate(`document.querySelector('#btn-decline')?.innerText?.trim()`), '我現在不想說');
    declineButtonStepsChecked.push(`${mode}:U1_SELECT_EMOTION_WORDS`);

    await cdp.evaluate(`[...document.querySelectorAll('#step-body .chip-grid button')].find(e=>e.innerText==='難過').click();document.querySelector('#btn-step-submit').click();true`);
    await cdp.until(`document.querySelector('#session-step-title').innerText.includes('步驟 5')`);
    const closing = await cdp.evaluate(`document.querySelector('#ai-bubble-text').innerText`);
    assert.match(closing, /你選了「難過」.+你提到.+可以找老師或信任的大人聊聊/u);
    assert.equal((closing.match(/[？?]/gu) || []).length, 0);
    await cdp.screenshot(mode === 'character_choice' ? '05-character-closing.png' : '06-neutral-closing.png');
    await cdp.evaluate(`document.querySelector('#btn-step-submit').click();true`);
    await cdp.until(`!document.querySelector('#view-ended').classList.contains('hidden')`);
    const endedText = await cdp.evaluate(`document.querySelector('#ended-message').innerText`);
    assert.match(endedText, /你提到.+可以找老師或信任的大人聊聊/u);
    assert.equal(endedText.includes('「完成」'), false);
    await cdp.screenshot(mode === 'character_choice' ? '07-character-completed.png' : '08-neutral-completed.png');
    const stored = ctx.instance.db.getSelSessionById(id);
    assert.equal(stored.status, 'COMPLETED'); assert.equal(stored.guideShareCount, 1);
    assert.equal(stored.characterId, mode === 'character_choice' ? 'calm_analyst' : 'neutral');
    assert.equal(stored.characterSwitchCount, mode === 'character_choice' ? 1 : 0);
    browserJourneys.push({ id, characterId: stored.characterId, switchCount: stored.characterSwitchCount });
  }

  // Real UI click test of '我現在不想說' structured decline button
  {
    const seeded = ctx.seed('character_choice', 1);
    await cdp.send('Network.clearBrowserCookies');
    await cdp.send('Page.navigate', { url: ctx.base + '/' });
    await cdp.until(`document.querySelector('#view-login') && !document.querySelector('#view-login').classList.contains('hidden')`);
    await cdp.evaluate(`document.querySelector('#input-class-code').value=${JSON.stringify(seeded.cls.classCode)};document.querySelector('#input-login-code').value=${JSON.stringify(seeded.loginCode)};document.querySelector('#login-form').requestSubmit();true`);
    await cdp.until(`!document.querySelector('#view-lobby').classList.contains('hidden') && document.querySelectorAll('#scenario-list button').length > 0`);
    await cdp.evaluate(`document.querySelector('#btn-start-session').click();true`);
    await cdp.until(`!!document.querySelector('#btn-decline')`);
    assert.equal(await cdp.evaluate(`document.querySelector('#btn-decline').innerText.trim()`), '我現在不想說');
    const meBefore = await cdp.evaluate(`fetch('/api/sel/me').then(r=>r.json())`);
    const declineSid = meBefore.activeSession.sessionId;
    await cdp.evaluate(`document.querySelector('#btn-decline').click();true`);
    await cdp.until(`document.querySelector('#session-step-title').innerText.includes('步驟 5')`);
    const declineBubble = await cdp.evaluate(`document.querySelector('#ai-bubble-text').innerText`);
    assert.equal((declineBubble.match(/[？?]/gu) || []).length, 0);
    assert.equal(declineBubble.includes('換成是我'), false);
    assert.match(declineBubble, /不想說|不作答/u);
    await cdp.screenshot('09-decline-button-click.png');
    await cdp.evaluate(`document.querySelector('#btn-step-submit').click();true`);
    await cdp.until(`!document.querySelector('#view-ended').classList.contains('hidden')`);
    const storedDecline = ctx.instance.db.getSelSessionById(declineSid);
    assert.equal(storedDecline.status, 'COMPLETED');
    assert.equal(storedDecline.guideShareCount, 0);
    assert.equal(storedDecline.studentTotalChars, 0);
    browserJourneys.push({ id: declineSid, characterId: storedDecline.characterId, switchCount: storedDecline.characterSwitchCount });
    evidence.e2e.declineButtonClickedSessionId = declineSid;
    evidence.e2e.declineButtonStepsChecked = declineButtonStepsChecked;
  }

  // Real UI verification of S-3 updated privacy.html wording
  {
    await cdp.send('Page.navigate', { url: ctx.base + '/privacy.html' });
    await cdp.until(`document.querySelector('.privacy-grid') && document.body.innerText.includes('它是 AI 角色')`);
    const privacyText = await cdp.evaluate(`document.body.innerText`);
    assert.ok(privacyText.includes('它是 AI 角色，會用角色的口吻分享心情，但它不是真人，也不會記得你上次說過的話。'));
    assert.equal(privacyText.includes('它沒有真實的感受'), false);
    assert.equal(privacyText.includes('這是電腦程式，不是人'), false);
    await cdp.screenshot('10-privacy-page.png');
    evidence.e2e.privacyWordingVerified = true;
  }

  // Export via the same actual browser, using the real teacher auth and CSV endpoint.
  const token = 'v31-synthetic-browser-teacher-token';
  ctx.instance.db.createTeacher({ teacherId: 'v31_browser_teacher', role: 'research_admin', allowedClassIds: ['*'],
    tokenHash: (await import('../server/sel-auth.js')).hashToken(token, ctx.instance.config.authPepper) });
  await cdp.send('Page.navigate', { url: ctx.base + '/' });
  await cdp.until(`document.readyState === 'complete'`);
  const browserCsv = await cdp.evaluate(`(async()=>{const r=await fetch('/api/teacher/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({teacherId:'v31_browser_teacher',token:${JSON.stringify(token)}})});if(!r.ok)throw new Error('teacher login failed');const csv=await fetch('/api/teacher/export.csv');return {status:csv.status,bytes:Array.from(new Uint8Array(await csv.arrayBuffer()))};})()`);
  assert.equal(browserCsv.status, 200);
  const csvBytes = Buffer.from(browserCsv.bytes);
  write('browser-export.csv', csvBytes);
  assert.deepEqual([...csvBytes.subarray(0, 3)], [239, 187, 191]);
  const rows = parseCsv(csvBytes.toString('utf8'));
  assert.ok(rows.every((r) => r.length === 52));
  for (const j of browserJourneys) {
    const row = rows.find((r) => r[0] === j.id);
    assert.equal(row[9], j.characterId);
    assert.equal(row[51], String(j.switchCount));
    const stepJson = JSON.parse(row[11]);
    const turnObjs = Object.values(stepJson).filter((v) => v && typeof v === 'object');
    assert.ok(turnObjs.length >= 2);
    assert.ok(turnObjs.every((v) => v.guide_fallback === 'deterministic' && v.completed === true));
  }
  evidence.e2e.browserJourneys = browserJourneys;
  evidence.e2e.stepCompletionGuideFallbackVerified = true;
  evidence.e2e.consoleErrors = cdp.events.filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error').length;
  evidence.e2e.pageExceptions = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown').length;
  evidence.e2e.static404s = cdp.events.filter((e) => e.method === 'Network.responseReceived' && e.params.response.status === 404).length;
  evidence.e2e.externalPageRequests = cdp.events.filter((e) => e.method === 'Network.requestWillBeSent' && /^https?:/u.test(e.params.request.url) && !e.params.request.url.startsWith(ctx.base)).length;
  for (const key of ['consoleErrors', 'pageExceptions', 'static404s', 'externalPageRequests']) assert.equal(evidence.e2e[key], 0, key);
  evidence.e2e.chromeVersion = (await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json()).Browser;
  assert.equal(ctx.instance.db.countRawCodingSamples(), 0);
  await ctx.close();
  await new Promise((resolve) => stream.end(resolve));
  cdp.ws.close(); cdp = null;
  chrome.kill(); chrome = null;
  const stableDb = path.join(out, 'sel.db');
  fs.copyFileSync(dbPath, stableDb);
  for (const name of ['sel.db', path.basename(dbPath), 'browser-export.csv', 'server.log', 'chrome-stderr.log']) {
    const bytes = fs.readFileSync(path.join(out, name));
    const hits = bytes.toString('utf8').split(canary).length - 1;
    evidence.canary[name] = { hits, bytes: bytes.length }; assert.equal(hits, 0, name);
  }
  evidence.canary.reflectionConfirmed = true;
  write('v31-evidence.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ journeys: journeys.length, extraCharComparisons: extraCharJourneys.length, refusalBranches: 2, screenshots: 10, ...evidence.e2e, canaryHits: 0 }));
} finally {
  if (cdp) cdp.ws.close();
  if (chrome) chrome.kill();
  await ctx.close();
  if (!stream.closed) stream.end();
}
