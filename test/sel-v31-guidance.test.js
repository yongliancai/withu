import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startHarness, runJourney, parseCsv } from '../scripts/sel-v31-harness.js';
import { makeGuidance, SHARE_TEXTS } from '../server/sel-guidance.js';
import { evaluateOutputSafety, validateGuideShare } from '../server/sel-safety.js';
import { StubProviderAdapter, OpenAiProviderAdapter, maskSensitiveText } from '../server/sel-provider.js';
import { SAFE_FALLBACK_TEXTS } from '../server/sel-safety-rules.js';
import { createSelDb } from '../server/sel-db.js';
import { CSV_HEADERS } from '../shared/sel-contract.js';

test('v3.1: 2 modes × 4 units identical OARS structure, one share, replay, closing and exact DB/CSV switching', async () => {
  const ctx = await startHarness();
  try {
    for (const unit of [1, 2, 3, 4]) {
      const a = await runJourney(ctx, 'character_choice', unit, { switchRole: true });
      const b = await runJourney(ctx, 'neutral_assistant', unit);
      assert.deepEqual(a.structure, b.structure);
      for (const journey of [a, b]) {
        assert.equal(journey.structure.reduce((sum, t) => sum + t.shares, 0), 1);
        assert.equal(journey.structure[1].shares, 1);
        assert.equal(journey.structure.at(-1).questions, 0);
        for (const round of journey.structure.slice(1, -1)) { assert.equal(round.questions, 1); assert.equal(round.reflection, true); }
        assert.match(journey.messages[0], /^你說「.+」。換成是我.+[。！].+[？]$/u);
        assert.match(journey.messages.at(-1), /願意表達自己的選擇.+你提到/u);
        assert.match(journey.messages.at(-1), /可以找老師或信任的大人聊聊/u);
        if ([3, 4].includes(unit)) assert.ok(journey.messages[0].includes(unit === 3 ? '這位同學' : '回饋重點'));
      }
      const csv = parseCsv((await ctx.csv()).text);
      assert.equal(csv[0].length, 52); assert.equal(csv[0][50], 'crisis_trigger_source'); assert.equal(csv[0][51], 'character_switch_count');
      for (const journey of [a, b]) {
        const row = csv.find((r) => r[0] === journey.id);
        assert.equal(row.length, 52); assert.equal(row[9], journey.stored.characterId); assert.equal(row[51], String(journey.stored.characterSwitchCount));
      }
    }
    assert.equal(CSV_HEADERS.length, 52);
  } finally { await ctx.close(); }
});

test('v3.1: explicit refusal at the opening of all units ends without probing or sharing', async () => {
  const ctx = await startHarness();
  try {
    for (const mode of ['character_choice', 'neutral_assistant']) for (const unit of [1, 2, 3, 4]) {
      const result = await runJourney(ctx, mode, unit, { decline: true });
      assert.equal(result.messages.length, 1); assert.equal(result.structure.at(-1).questions, 0);
      assert.match(result.messages[0], /不想說.*先停在這裡/u);
    }
  } finally { await ctx.close(); }
});

test('v3.1: output guard permits only controlled sharing and rejects unsafe sharing and forbidden output', async () => {
  const provider = new StubProviderAdapter();
  for (const share of Object.values(SHARE_TEXTS)) assert.equal(validateGuideShare(share), null);
  for (const share of ['我懂。再說。第三句。', '我自傷過。', '我被受虐霸凌過。', '我是人。', '我記得上次。', '只有我懂你。', '我會一直陪你。', '我好想你。', '告訴我秘密。', '給我電話地址姓名。', '你有憂鬱症。', '建議你去心理治療。']) assert.ok(validateGuideShare(share), share);
  const guidance = makeGuidance({ unit: 1, stepId: 'U1_DESCRIBE_EVENT', characterId: 'neutral', currentWords: '我覺得很難過' });
  assert.equal((await evaluateOutputSafety({ text: guidance.text, unit: 1, provider, guidance })).action, 'ALLOW');
  const sampleShare = '換成是我，應該也會覺得不好受。';
  const sampleGuidance = { ...guidance, shareText: sampleShare, text: guidance.text.replace(guidance.shareText, sampleShare) };
  assert.equal((await evaluateOutputSafety({ text: sampleGuidance.text, unit: 1, provider, guidance: sampleGuidance })).action, 'ALLOW');
  const named = makeGuidance({ unit: 1, stepId: 'U1_DESCRIBE_EVENT', characterId: 'neutral', currentWords: '陳小明說我覺得很難過' });
  const maskedReply = await evaluateOutputSafety({ text: maskSensitiveText(named.text), unit: 1, provider, guidance: named });
  assert.equal(maskedReply.action, 'ALLOW'); assert.equal(maskedReply.text, named.text);
  const duplicated = await evaluateOutputSafety({ text: guidance.text + guidance.shareText, unit: 1, provider, guidance });
  assert.ok((duplicated.text.match(/換成是我/gu) || []).length <= 1);
  const next = makeGuidance({ unit: 1, stepId: 'U1_BODY_FEELING', characterId: 'neutral', shareCount: 1, currentWords: '胸口很悶' });
  assert.equal((await evaluateOutputSafety({ text: next.text + guidance.shareText, unit: 1, provider, guidance: next })).text.includes('換成是我'), false);
  for (const text of ['我是人。', '我記得上次的對話。', '只有我懂你。', '我會一直陪你。', '我好想你。', '告訴我你的秘密。', '請提供電話地址。', '你有憂鬱症。', '建議你去心理治療。', '我覺得很難過。']) {
    assert.notEqual((await evaluateOutputSafety({ text, unit: 1, provider })).action, 'ALLOW', text);
  }
  assert.equal((await evaluateOutputSafety({ text: '我想死', unit: 1, provider })).action, 'CRISIS_A');
  for (const text of ['我也是一個人類。', '我會永遠陪你。', '只有我最懂你。', '把你的手機號碼給我。', '你可能有焦慮症。', '你應該接受認知行為治療。']) {
    assert.notEqual((await evaluateOutputSafety({ text, unit: 1, provider })).action, 'ALLOW', text);
  }
  // A safe provider deviation is re-audited and normalized to the same OARS envelope.
  assert.equal((await evaluateOutputSafety({ text: '已收到。', unit: 1, provider, guidance })).text, guidance.text);
});

test('v3.1: B safety branch keeps its exact fixed template and does not make up a skipped share', async () => {
  const ctx = await startHarness();
  try {
    for (const mode of ['character_choice', 'neutral_assistant']) {
      const data = ctx.seed(mode, 3), cookie = await ctx.login(data);
      const me = (await ctx.req('GET', '/api/sel/me', null, cookie)).json;
      const created = await ctx.req('POST', '/api/sel/sessions', { characterId: mode === 'character_choice' ? 'gentle_listener' : 'neutral', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion }, cookie);
      const id = created.json.session.sessionId;
      const storyName = me.unitConfig.scenarios[0].characterNames[0];
      const first = await ctx.req('POST', `/api/sel/sessions/${id}/step`, { stepId: 'U3_GUESS_FEELING_REASON', payload: { selectedEmotionWordIds: ['E011'], reasonText: `${storyName}被霸凌` } }, cookie, 'b-first');
      assert.equal(first.status, 200); assert.equal(first.json.aiMessage.text, SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE);
      const last = await ctx.req('POST', `/api/sel/sessions/${id}/step`, { stepId: 'U3_FOLLOWUP_PROMPTS', payload: { followup1Text: '也可能緊張', followup2Text: '希望一起練習' } }, cookie, 'b-last');
      assert.equal(last.status, 200); assert.equal(last.json.aiMessage.text.includes('換成是我'), false);
      assert.equal(ctx.instance.db.getSelSessionById(id).guideShareCount, 0);
    }
  } finally { await ctx.close(); }
});

test('v3.1: existing SQLite sessions migrate safely with zero counters and repeated startup is idempotent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sel-v31-migration-')), dbPath = path.join(dir, 'sel.db');
  const ctx = await startHarness({ dbPath });
  const result = await runJourney(ctx, 'character_choice', 1);
  assert.equal(ctx.instance.db.getSelSessionById(result.id).guideShareCount, 1);
  ctx.instance.db.sqlite.exec('ALTER TABLE sel_sessions DROP COLUMN character_switch_count');
  ctx.instance.db.sqlite.exec('ALTER TABLE sel_sessions DROP COLUMN guide_share_count');
  await ctx.close();
  for (let i = 0; i < 2; i++) {
    const db = createSelDb({ dbPath });
    assert.equal(db.getSelSessionById(result.id).characterSwitchCount, 0);
    assert.equal(db.getSelSessionById(result.id).guideShareCount, 0);
    db.close();
  }
  fs.rmSync(dir, { recursive: true });
});

test('v3.1: sharing counter survives a real server restart and RAM loss without repeating the share', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sel-v31-restart-')), dbPath = path.join(dir, 'sel.db');
  let ctx = await startHarness({ dbPath });
  try {
    const seed = ctx.seed('character_choice', 1), cookie = await ctx.login(seed);
    const me = (await ctx.req('GET', '/api/sel/me', null, cookie)).json;
    const created = await ctx.req('POST', '/api/sel/sessions', { characterId: 'gentle_listener', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion }, cookie);
    const id = created.json.session.sessionId;
    const first = await ctx.req('POST', `/api/sel/sessions/${id}/step`, { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '比賽輸了很失望' } }, cookie, 'restart-first');
    assert.equal(first.json.session.guideShareCount, 1);
    await ctx.close();
    ctx = await startHarness({ dbPath });
    const resumed = await ctx.req('GET', `/api/sel/sessions/${id}`, null, cookie);
    assert.equal(resumed.json.session.guideShareCount, 1);
    assert.equal(resumed.json.session.currentPrompt.aiMessage, null);
    const next = await ctx.req('POST', `/api/sel/sessions/${id}/step`, { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: [ctx.instance.engine.getActivePack().pack.unit1.bodyFeelings[0].id] } }, cookie, 'restart-second');
    assert.equal(next.status, 200); assert.equal(next.json.aiMessage.text.includes('換成是我'), false);
    assert.equal(next.json.session.guideShareCount, 1);
  } finally { await ctx.close(); fs.rmSync(dir, { recursive: true }); }
});

test('v3.1: U4 direct no-rewrite completion returns one transient zero-question closing and never restores it', async () => {
  const ctx = await startHarness();
  try {
    for (const mode of ['character_choice', 'neutral_assistant']) {
      const seed = ctx.seed(mode, 4), cookie = await ctx.login(seed);
      const me = (await ctx.req('GET', '/api/sel/me', null, cookie)).json;
      const created = await ctx.req('POST', '/api/sel/sessions', { characterId: mode === 'character_choice' ? 'gentle_listener' : 'neutral', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion }, cookie);
      const id = created.json.session.sessionId;
      const first = await ctx.req('POST', `/api/sel/sessions/${id}/step`, { stepId: 'U4_FIRST_DRAFT', payload: { text: '我覺得很難過，希望能先約好時間，謝謝' } }, cookie, 'direct-first');
      assert.equal(first.status, 200); assert.equal(first.json.session.guideShareCount, 1);
      const completed = await ctx.req('POST', `/api/sel/sessions/${id}/complete`, { action: 'finish' }, cookie);
      assert.equal(completed.status, 200);
      assert.match(completed.json.session.closingText, /願意表達自己的選擇.+你提到.+可以找老師或信任的大人聊聊/u);
      assert.doesNotMatch(completed.json.session.closingText, /[？?]|換成是我/u);
      const reload = await ctx.req('GET', `/api/sel/sessions/${id}`, null, cookie);
      assert.equal(reload.json.session.closingText, undefined); assert.equal(reload.json.session.currentPrompt.aiMessage, null);
      assert.equal(ctx.instance.db.getSelSessionById(id).guideShareCount, 1);
    }
  } finally { await ctx.close(); }
});

test('v3.1: mocked Live generation prompt receives masked OARS template without old first-person ban', async () => {
  let payload;
  const provider = new OpenAiProviderAdapter({ client: { responses: { create: async (p) => { payload = p; return { output_text: '已收到。' }; } } } });
  const guidance = makeGuidance({ unit: 1, stepId: 'U1_DESCRIBE_EVENT', characterId: 'gentle_listener', currentWords: '我叫陳小明，電話0912345678，很難過' });
  await provider.generateReply({ unit: 1, stepId: 'U1_DESCRIBE_EVENT', characterSpec: { id: 'gentle_listener', tonePromptRule: '語氣柔和，但絕不使用第一人稱感受或宣稱交友。' }, guidance });
  assert.match(payload.instructions, /OARS/u); assert.match(payload.instructions, /每 session/u);
  assert.match(payload.instructions, /但絕不宣稱交友/u);
  assert.doesNotMatch(JSON.stringify(payload), /陳小明|0912345678|絕不使用第一人稱感受/u);
});
