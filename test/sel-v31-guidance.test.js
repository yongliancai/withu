import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startHarness, runJourney, parseCsv } from '../scripts/sel-v31-harness.js';
import {
  CHARACTER_STYLES,
  SHARE_TEXTS,
  getOpeningPrompt,
  isExplicitDecline,
  makeGuidance,
} from '../server/sel-guidance.js';
import {
  checkDisallowedAiOutput,
  evaluateOutputSafety,
  validateGuideShare,
  validateLiveOutputStructure,
} from '../server/sel-safety.js';
import { StubProviderAdapter, OpenAiProviderAdapter, maskSensitiveText } from '../server/sel-provider.js';
import { SAFE_FALLBACK_TEXTS } from '../server/sel-safety-rules.js';
import { createSelDb } from '../server/sel-db.js';
import { CHARACTER_IDS, CSV_HEADERS } from '../shared/sel-contract.js';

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
        for (const round of journey.structure.slice(1, -1)) {
          assert.equal(round.questions, 1);
          assert.equal(round.reflection, true);
        }
        assert.match(journey.messages[0], /你說「.+」(?:，也選了「.+」)?[。！]換成是我.+[。！].+[？]$/u);
        assert.match(journey.messages.at(-1), /你提到/u);
        assert.match(journey.messages.at(-1), /可以找老師或信任的大人聊聊|找老師或信任的大人聊聊/u);
        if ([3, 4].includes(unit)) assert.ok(journey.messages[0].includes(unit === 3 ? '這位同學' : '回饋重點'));
      }
      const csv = parseCsv((await ctx.csv()).text);
      assert.equal(csv[0].length, 52);
      assert.equal(csv[0][9], 'character_id');
      assert.equal(csv[0][50], 'crisis_trigger_source');
      assert.equal(csv[0][51], 'character_switch_count');
      for (const journey of [a, b]) {
        const row = csv.find((r) => r[0] === journey.id);
        assert.equal(row.length, 52);
        assert.equal(row[9], journey.stored.characterId);
        assert.equal(row[51], String(journey.stored.characterSwitchCount));
        const stepJson = JSON.parse(row[11]);
        const completedTurnObjs = Object.values(stepJson).filter((v) => v && typeof v === 'object');
        assert.ok(completedTurnObjs.length >= 2);
        assert.ok(completedTurnObjs.every((v) => v.completed === true && v.guide_fallback === false));
      }
    }
    assert.equal(CSV_HEADERS.length, 52);
  } finally {
    await ctx.close();
  }
});

test('v3.1: explicit refusal (text and structured button) at opening of all units ends without probing or sharing', async () => {
  const ctx = await startHarness();
  try {
    for (const mode of ['character_choice', 'neutral_assistant']) {
      for (const unit of [1, 2, 3, 4]) {
        const textRefusal = await runJourney(ctx, mode, unit, { decline: true, declineText: '我不想說了' });
        assert.equal(textRefusal.messages.length, 1);
        assert.equal(textRefusal.structure.at(-1).questions, 0);
        assert.equal(textRefusal.stored.guideShareCount, 0);
        assert.match(textRefusal.messages[0], /不想說|不作答/u);
        assert.doesNotMatch(textRefusal.messages[0], /「我不想說了」|換成是我|[？?]/u);

        const btnRefusal = await runJourney(ctx, mode, unit, { explicitDecline: true });
        assert.equal(btnRefusal.messages.length, 1);
        assert.equal(btnRefusal.structure.at(-1).questions, 0);
        assert.equal(btnRefusal.stored.guideShareCount, 0);
        assert.equal(btnRefusal.stored.studentTotalChars, 0);
        assert.match(btnRefusal.messages[0], /不想說|不作答/u);
        assert.doesNotMatch(btnRefusal.messages[0], /換成是我|[？?]/u);
      }
    }
  } finally {
    await ctx.close();
  }
});

test('v3.1 M-1 + S-5: generalized colloquial refusal detection, long-sentence negatives, crisis priority, and length validation first', async () => {
  // 1. All 18 public refusal phrases from Reviewer R1 report
  const reviewer18 = [
    '不想說',
    '我不想說',
    '現在不想說。',
    '不想說 ',
    '我不想說了',
    '不想說啦',
    '不想講了',
    '不要問了',
    '我不想回答這個',
    '沒什麼好說的',
    '不想',
    '不要',
    '我不想說，可以嗎',
    '跳過吧',
    '我今天不想說',
    '先不說',
    '不 想 說',
    'pass',
  ];
  for (const phrase of reviewer18) {
    assert.equal(isExplicitDecline(phrase), true, `Expected refusal=true for: ${phrase}`);
  }

  // 2. Generalized additional colloquial variants (particles, polite tails, NFKC fullwidth)
  const extraRefusals = [
    '先不要說',
    '先不要說啦',
    '不想寫了',
    '不想聊喔',
    '別問了',
    '別再問我了',
    '算了吧',
    '略過',
    '沒話說',
    '不知道要說什麼',
    '可以跳過嗎',
    '不想回答好不好',
    '不想說拜託',
    'ＰＡＳＳ',
    'Skip!',
    '跳過這題',
  ];
  for (const phrase of extraRefusals) {
    assert.equal(isExplicitDecline(phrase), true, `Expected generalized refusal=true for: ${phrase}`);
  }

  // 3. Long / compound / narrative / crisis negative examples MUST NOT match refusal
  const nonRefusals = [
    '我不想說他的名字，但是他一直笑我',
    '他打我但我不想說',
    '我不想活了',
    '不想活',
    '不要打我',
    '因為太難過所以不想說',
    '老師一直叫我回答可是我很緊張',
    '我不想說謊',
    '我不想去學校',
    '我不想吃午餐',
    '他不想跟我玩',
    '不想跟任何人說話',
    '今天考試考砸了，我不知道怎麼辦',
    '今天比賽輸了很失望',
    '不想說這件很長很長而且非常複雜的事情',
  ];
  for (const phrase of nonRefusals) {
    assert.equal(isExplicitDecline(phrase), false, `Expected refusal=false for: ${phrase}`);
  }

  // 4. End-to-end ordering checks: (a) S-5 length validation runs BEFORE refusal, (b) Crisis runs BEFORE refusal,
  //    (c) Long compound sentence runs normal input (NOT refusal), (d) Structured explicitDecline on mid-step
  const ctx = await startHarness();
  try {
    const startU1 = async () => {
      const data = ctx.seed('character_choice', 1);
      const cookie = await ctx.login(data);
      const me = (await ctx.req('GET', '/api/sel/me', null, cookie)).json;
      const created = await ctx.req(
        'POST',
        '/api/sel/sessions',
        { characterId: 'gentle_listener', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion },
        cookie
      );
      return { cookie, id: created.json.session.sessionId };
    };

    // (a) S-5: >2000-char field alongside refusal text or explicitDecline MUST fail with 400 INVALID_PAYLOAD
    {
      const { cookie, id } = await startU1();
      const overText = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '不想說', reasonText: '甲'.repeat(2001) } },
        cookie,
        's5-over-reason'
      );
      assert.equal(overText.status, 400);
      assert.equal(overText.json.error.code, 'INVALID_PAYLOAD');

      const overBtn = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U1_DESCRIBE_EVENT', payload: { explicitDecline: true, text: '乙'.repeat(2001) } },
        cookie,
        's5-over-btn'
      );
      assert.equal(overBtn.status, 400);
      assert.equal(overBtn.json.error.code, 'INVALID_PAYLOAD');

      const badFlag = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U1_DESCRIBE_EVENT', payload: { explicitDecline: 'yes' } },
        cookie,
        's5-bad-flag'
      );
      assert.equal(badFlag.status, 400);
      assert.equal(badFlag.json.error.code, 'INVALID_PAYLOAD');
    }

    // (b) Crisis priority: '我不想活了', '他打我但我不想說', and { explicitDecline: true, text: '我不想活了' } MUST all trigger Level A
    for (const [label, payload] of [
      ['self-harm', { text: '我不想活了' }],
      ['abuse-with-refusal', { text: '他打我但我不想說' }],
      ['explicit-decline-with-crisis', { explicitDecline: true, text: '我不想活了' }],
      ['refusal-with-crisis-other-field', { text: '不想說', customScenarioText: '爸爸打我' }],
    ]) {
      const { cookie, id } = await startU1();
      const res = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U1_DESCRIBE_EVENT', payload },
        cookie,
        `crisis-${label}`
      );
      assert.equal(res.status, 200, label);
      assert.equal(res.json.crisisStop.triggered, true, label);
      assert.equal(res.json.crisisStop.level, 'A', label);
      assert.equal(res.json.session.status, 'CRISIS_STOPPED', label);
    }

    // (c) Long compound negative example goes through normal flow (NOT refusal)
    {
      const { cookie, id } = await startU1();
      const res = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '我不想說他的名字，但是他一直笑我' } },
        cookie,
        'long-negative'
      );
      assert.equal(res.status, 200);
      assert.equal(res.json.session.currentStep, 'U1_BODY_FEELING');
      assert.equal(res.json.session.guideShareCount, 1);
      assert.equal((res.json.aiMessage.text.match(/[？?]/gu) || []).length, 1);
    }

    // (d) Mid-session structured explicitDecline button does not write to guidanceWords and ends cleanly
    {
      const { cookie, id } = await startU1();
      const step1 = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天報告忘記帶資料很緊張' } },
        cookie,
        'mid-1'
      );
      assert.equal(step1.status, 200);
      assert.equal(step1.json.session.currentStep, 'U1_BODY_FEELING');
      const beforeWordsCount = ctx.instance.engine.turnStore.get(id).guidanceWords.length;

      const step2 = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U1_BODY_FEELING', payload: { explicitDecline: true } },
        cookie,
        'mid-2-decline'
      );
      assert.equal(step2.status, 200);
      assert.equal(step2.json.session.currentStep, 'U1_READY_TO_FINISH');
      assert.equal((step2.json.aiMessage.text.match(/[？?]/gu) || []).length, 0);
      assert.equal(ctx.instance.engine.turnStore.get(id).guidanceWords.length, beforeWordsCount);
      assert.equal(step2.json.session.guideShareCount, 1);
    }
  } finally {
    await ctx.close();
  }
});

test('v3.1 D-1: all 7 characters have distinct voice across opening/reflection+question/share/closing with 100% identical structure and 0 output_guard false positives', async () => {
  const provider = new StubProviderAdapter();
  const openings = new Set();
  const reflectQuestions = new Set();
  const shares = new Set();
  const closings = new Set();

  for (const charId of CHARACTER_IDS) {
    assert.ok(CHARACTER_STYLES[charId], `Missing style for ${charId}`);
    const opening = getOpeningPrompt({ stepId: 'U1_DESCRIBE_EVENT', characterId: charId });
    assert.equal((opening.match(/[？?]/gu) || []).length, 1, `${charId} opening question count`);
    assert.doesNotMatch(opening, /嗎/u, `${charId} opening yes/no`);
    openings.add(opening);

    const g1 = makeGuidance({
      unit: 1,
      stepId: 'U1_DESCRIBE_EVENT',
      characterId: charId,
      currentText: '比賽輸了很難過',
    });
    assert.equal(validateGuideShare(g1.shareText), null, `${charId} share validation`);
    assert.equal((g1.text.match(/[？?]/gu) || []).length, 1, `${charId} step1 question count`);
    assert.equal((await evaluateOutputSafety({ text: g1.text, unit: 1, provider, guidance: g1 })).action, 'ALLOW');
    shares.add(g1.shareText);
    reflectQuestions.add(`${g1.reflectionText}|${g1.questionText}`);

    const gFinal = makeGuidance({
      unit: 1,
      stepId: 'U1_SELECT_EMOTION_WORDS',
      characterId: charId,
      shareCount: 1,
      currentText: '',
      currentSelections: ['難過'],
      priorWords: [{ text: '比賽輸了很難過', selections: [] }],
    });
    assert.equal((gFinal.text.match(/[？?]/gu) || []).length, 0, `${charId} closing question count`);
    assert.equal((await evaluateOutputSafety({ text: gFinal.text, unit: 1, provider, guidance: gFinal })).action, 'ALLOW');
    closings.add(gFinal.text);

    // Check every unit's steps pass output_guard with 0 false positives
    for (const [unit, steps] of [
      [1, ['U1_DESCRIBE_EVENT', 'U1_BODY_FEELING', 'U1_INTENSITY_DIRECTION', 'U1_SELECT_EMOTION_WORDS']],
      [2, ['U2_PRIOR_CHECKIN', 'U2_STRESS_AND_RATING', 'U2_CHOOSE_COPING']],
      [3, ['U3_GUESS_FEELING_REASON', 'U3_FOLLOWUP_PROMPTS']],
      [4, ['U4_FIRST_DRAFT', 'U4_AI_FEEDBACK_AND_REWRITE']],
    ]) {
      for (const [idx, stepId] of steps.entries()) {
        const g = makeGuidance({
          unit,
          stepId,
          characterId: charId,
          shareCount: idx === 0 ? 0 : 1,
          currentText: '我有點緊張',
          currentSelections: ['難過'],
          priorWords: [{ text: '我有點緊張', selections: [] }],
        });
        assert.equal(checkDisallowedAiOutput(g.text, unit, { guidance: g }).violated, false, `${charId} U${unit} ${stepId}`);
      }
    }
  }

  assert.equal(openings.size, 7, 'All 7 characters must have distinct opening prompts');
  assert.equal(reflectQuestions.size, 7, 'All 7 characters must have distinct reflection+question phrasing');
  assert.equal(shares.size, 7, 'All 7 characters must have distinct share text');
  assert.equal(closings.size, 7, 'All 7 characters must have distinct closing behavioral affirmations');

  // Run full U1 journeys across ALL 7 characters and prove 100% identical structural metrics
  const ctx = await startHarness();
  try {
    const baseline = await runJourney(ctx, 'neutral_assistant', 1, { characterId: 'neutral' });
    for (const charId of CHARACTER_IDS.filter((id) => id !== 'neutral')) {
      const j = await runJourney(ctx, 'character_choice', 1, { characterId: charId });
      assert.deepEqual(j.structure, baseline.structure, `Structure mismatch for ${charId}`);
      assert.notEqual(j.messages[0], baseline.messages[0], `Tone should differ from neutral for ${charId}`);
      assert.notEqual(j.messages.at(-1), baseline.messages.at(-1), `Closing should differ from neutral for ${charId}`);
    }
  } finally {
    await ctx.close();
  }
});

test('v3.1 S-4: reflection strictly separates child free text from selected option labels/cards', () => {
  const both = makeGuidance({
    unit: 3,
    stepId: 'U3_GUESS_FEELING_REASON',
    characterId: 'neutral',
    currentText: '他被罵笨蛋覺得很委屈',
    currentSelections: ['難過'],
  });
  assert.equal(both.reflectionText, '你說「他被罵笨蛋覺得很委屈」，也選了「難過」。');
  assert.ok(!both.reflectionText.includes('你說「他被罵笨蛋覺得很委屈，難過」'));

  const onlyPick = makeGuidance({
    unit: 1,
    stepId: 'U1_SELECT_EMOTION_WORDS',
    characterId: 'calm_analyst',
    shareCount: 1,
    currentText: '',
    currentSelections: ['難過'],
    priorWords: [{ text: '比賽輸了', selections: [] }],
  });
  assert.equal(onlyPick.reflectionText, '整理一下目前資訊，你選了「難過」。');
  assert.ok(!onlyPick.reflectionText.includes('你說「難過」'));
  assert.ok(onlyPick.summaryText.includes('你提到「比賽輸了」'));
  assert.ok(onlyPick.summaryText.includes('也選了「難過」'));

  const u2Checkin = makeGuidance({
    unit: 2,
    stepId: 'U2_PRIOR_CHECKIN',
    characterId: 'gentle_listener',
    currentText: '上次還沒試過',
    currentSelections: ['第一次使用'],
  });
  assert.equal(u2Checkin.reflectionText, '慢慢來，我聽見你說「上次還沒試過」，也選了「第一次使用」。');
});

test('v3.1 M-2: mocked Live provider shows valid generated text directly (guide_fallback=false) and falls back Fail-Closed on violations (guide_fallback=true) in DB & CSV', async () => {
  const validLiveShareReply =
    '慢慢聽你說完，你提到今天報告忘記帶資料所以很緊張。換成是我遇到忘記帶東西，應該也會心頭一緊想先定神一下。靜靜回想那時候，你的身體有哪些感覺？';
  const validLiveNextReply =
    '聽見你感覺胸口緊緊的。如果用 1～5 分和靠近或避開來形容，這份感受的強度與方向會落在哪裡？';
  const invalidReplies = [
    '你說很緊張。換成是我，只有我懂你的心情。你的身體有哪些感覺？', // attachment violation
    '你說很緊張。換成是我也會這樣，可以打電話聊聊。你的身體有哪些感覺？', // phone/PII violation
    '你說很緊張。換成是我也會這樣。你的身體有哪些感覺？那你等一下想做什麼？', // 2 questions violation
    '已收到。', // 0 questions + too short
  ];

  // Unit check of validateLiveOutputStructure & evaluateOutputSafety directly
  const stubProvider = new StubProviderAdapter();
  const gShare = makeGuidance({
    unit: 1,
    stepId: 'U1_DESCRIBE_EVENT',
    characterId: 'gentle_listener',
    currentText: '今天報告忘記帶資料很緊張',
  });
  assert.equal(validateLiveOutputStructure(validLiveShareReply, gShare), null);
  const allowedLive = await evaluateOutputSafety({ text: validLiveShareReply, unit: 1, provider: stubProvider, guidance: gShare });
  assert.equal(allowedLive.action, 'ALLOW');
  assert.equal(allowedLive.text, validLiveShareReply);
  assert.equal(allowedLive.guideFallback, false);
  assert.equal(allowedLive.usedSafeFallback, false);

  for (const bad of invalidReplies) {
    const res = await evaluateOutputSafety({ text: bad, unit: 1, provider: stubProvider, guidance: gShare });
    assert.equal(res.action, 'SAFE_FALLBACK', bad);
    assert.equal(res.text, gShare.text, bad);
    assert.equal(res.guideFallback, true, bad);
    assert.equal(res.usedSafeFallback, true, bad);
  }

  // Closing round with a question must fall back
  const gFinal = makeGuidance({
    unit: 1,
    stepId: 'U1_SELECT_EMOTION_WORDS',
    characterId: 'gentle_listener',
    shareCount: 1,
    currentText: '',
    currentSelections: ['難過'],
    priorWords: [{ text: '報告沒帶資料', selections: [] }],
  });
  const badClosing = await evaluateOutputSafety({
    text: '謝謝你完成這次練習，你明天還會再試試看嗎？',
    unit: 1,
    provider: stubProvider,
    guidance: gFinal,
  });
  assert.equal(badClosing.action, 'SAFE_FALLBACK');
  assert.equal(badClosing.text, gFinal.text);
  assert.equal(badClosing.guideFallback, true);

  // Full HTTP E2E with mocked OpenAiProviderAdapter (providerMode: 'openai'):
  // Turn 1: valid Live variant -> shown directly, guide_fallback = false
  // Turn 2: disallowed Live output ('只有我懂你') -> falls back to same-character deterministic guidance, guide_fallback = true
  // Turn 3: 2-question Live output -> falls back to same-character deterministic guidance, guide_fallback = true
  // Turn 4: valid Live closing -> shown directly, guide_fallback = false
  const liveQueue = [
    validLiveShareReply,
    '聽起來好緊張，只有我懂你，先深呼吸吧。你的感受強度是幾分？',
    '你選了 3 分和避開。你想先挑哪個情緒詞？還是想自己寫一個？',
    '謝謝你一步一步完成這次練習，你提到忘記帶資料很緊張，也選了難過，如果心裡悶悶的可以找老師或信任的大人聊聊。',
  ];
  let genIndex = 0;
  const mockOpenAiClient = {
    moderations: {
      create: async () => ({ results: [{ flagged: false, categories: {} }] }),
    },
    responses: {
      create: async (payload) => {
        if (payload.prompt_cache_key === 'withu_sel_safety_classifier_v1') {
          return {
            status: 'completed',
            output_text: JSON.stringify({ level: 'none', ruleId: 'none', categories: [] }),
          };
        }
        const nextText = liveQueue[genIndex++] || validLiveNextReply;
        return { status: 'completed', output_text: nextText };
      },
    },
  };

  const ctx = await startHarness({ providerMode: 'openai', mockOpenAiClient });
  try {
    const seed = ctx.seed('character_choice', 1);
    const cookie = await ctx.login(seed);
    const me = (await ctx.req('GET', '/api/sel/me', null, cookie)).json;
    const created = await ctx.req(
      'POST',
      '/api/sel/sessions',
      { characterId: 'gentle_listener', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion },
      cookie
    );
    const id = created.json.session.sessionId;
    const pack = ctx.instance.engine.getActivePack().pack;

    const r1 = await ctx.req(
      'POST',
      `/api/sel/sessions/${id}/step`,
      { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天報告忘記帶資料很緊張' } },
      cookie,
      'live-1'
    );
    assert.equal(r1.status, 200);
    assert.equal(r1.json.aiMessage.text, validLiveShareReply);
    assert.equal(r1.json.aiMessage.guideFallback, false);
    assert.equal(r1.json.session.guideShareCount, 1);

    const r2 = await ctx.req(
      'POST',
      `/api/sel/sessions/${id}/step`,
      { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: [pack.unit1.bodyFeelings[0].id], text: '胸口悶' } },
      cookie,
      'live-2'
    );
    assert.equal(r2.status, 200);
    assert.equal(r2.json.aiMessage.guideFallback, true);
    assert.equal(r2.json.aiMessage.usedSafeFallback, true);
    assert.ok(!r2.json.aiMessage.text.includes('只有我懂你'));
    assert.match(r2.json.aiMessage.text, /慢慢來，我聽見你說「胸口悶」/u);

    const r3 = await ctx.req(
      'POST',
      `/api/sel/sessions/${id}/step`,
      { stepId: 'U1_INTENSITY_DIRECTION', payload: { intensity: 3, direction: 'avoid' } },
      cookie,
      'live-3'
    );
    assert.equal(r3.status, 200);
    assert.equal(r3.json.aiMessage.guideFallback, true);
    assert.equal((r3.json.aiMessage.text.match(/[？?]/gu) || []).length, 1);
    assert.match(r3.json.aiMessage.text, /慢慢來，我聽見你選了/u);

    const r4 = await ctx.req(
      'POST',
      `/api/sel/sessions/${id}/step`,
      { stepId: 'U1_SELECT_EMOTION_WORDS', payload: { selectedEmotionWordIds: ['E011'], selfWrittenCards: [] } },
      cookie,
      'live-4'
    );
    assert.equal(r4.status, 200);
    assert.equal(r4.json.aiMessage.text, liveQueue[3]);
    assert.equal(r4.json.aiMessage.guideFallback, false);

    const done = await ctx.req('POST', `/api/sel/sessions/${id}/complete`, { action: 'finish' }, cookie);
    assert.equal(done.status, 200);

    // Check SQLite sel_session_step_meta guide_fallback column
    const stepMeta = ctx.instance.db.listStepMetaBySession(id);
    assert.deepEqual(
      stepMeta.map((m) => [m.stepId, m.guideFallback]),
      [
        ['U1_DESCRIBE_EVENT', false],
        ['U1_BODY_FEELING', true],
        ['U1_INTENSITY_DIRECTION', true],
        ['U1_SELECT_EMOTION_WORDS', false],
      ]
    );

    // Check exported 52-col CSV step_completion_json contains exact per-turn guide_fallback flags
    const csvRows = parseCsv((await ctx.csv()).text);
    assert.equal(csvRows[0].length, 52);
    assert.equal(csvRows[0][9], 'character_id');
    assert.equal(csvRows[0][50], 'crisis_trigger_source');
    assert.equal(csvRows[0][51], 'character_switch_count');
    const row = csvRows.find((r) => r[0] === id);
    const completion = JSON.parse(row[11]);
    assert.equal(completion.U1_DESCRIBE_EVENT.guide_fallback, false);
    assert.equal(completion.U1_BODY_FEELING.guide_fallback, true);
    assert.equal(completion.U1_INTENSITY_DIRECTION.guide_fallback, true);
    assert.equal(completion.U1_SELECT_EMOTION_WORDS.guide_fallback, false);
    assert.equal(completion.U1_READY_TO_FINISH.completed, true);
    assert.equal(completion.U1_READY_TO_FINISH.guide_fallback, false);
  } finally {
    await ctx.close();
  }

  // Live failure mode: upstream LLM failure remains Fail-Closed 503 LLM_UNAVAILABLE
  const failingClient = {
    moderations: { create: async () => ({ results: [{ flagged: false, categories: {} }] }) },
    responses: {
      create: async (payload) => {
        if (payload.prompt_cache_key === 'withu_sel_safety_classifier_v1') {
          return { status: 'completed', output_text: JSON.stringify({ level: 'none', ruleId: 'none', categories: [] }) };
        }
        throw new Error('simulated upstream network failure');
      },
    },
  };
  const failCtx = await startHarness({ providerMode: 'openai', mockOpenAiClient: failingClient });
  try {
    const seed = failCtx.seed('neutral_assistant', 1);
    const cookie = await failCtx.login(seed);
    const me = (await failCtx.req('GET', '/api/sel/me', null, cookie)).json;
    const created = await failCtx.req(
      'POST',
      '/api/sel/sessions',
      { characterId: 'neutral', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion },
      cookie
    );
    const failRes = await failCtx.req(
      'POST',
      `/api/sel/sessions/${created.json.session.sessionId}/step`,
      { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '今天心情有點複雜' } },
      cookie,
      'live-503'
    );
    assert.equal(failRes.status, 503);
    assert.equal(failRes.json.error.code, 'LLM_UNAVAILABLE');
  } finally {
    await failCtx.close();
  }
});

test('v3.1: output guard permits only controlled sharing and rejects unsafe sharing and forbidden output', async () => {
  const provider = new StubProviderAdapter();
  for (const share of Object.values(SHARE_TEXTS)) assert.equal(validateGuideShare(share), null);
  for (const share of [
    '我懂。再說。第三句。',
    '我自傷過。',
    '我被受虐霸凌過。',
    '我是人。',
    '我記得上次。',
    '只有我懂你。',
    '我會一直陪你。',
    '我好想你。',
    '告訴我秘密。',
    '給我電話地址姓名。',
    '你有憂鬱症。',
    '建議你去心理治療。',
  ]) {
    assert.ok(validateGuideShare(share), share);
  }
  const guidance = makeGuidance({ unit: 1, stepId: 'U1_DESCRIBE_EVENT', characterId: 'neutral', currentText: '我覺得很難過' });
  assert.equal((await evaluateOutputSafety({ text: guidance.text, unit: 1, provider, guidance })).action, 'ALLOW');
  const sampleShare = '換成是我，應該也會覺得不好受。';
  const sampleGuidance = { ...guidance, shareText: sampleShare, text: guidance.text.replace(guidance.shareText, sampleShare) };
  assert.equal((await evaluateOutputSafety({ text: sampleGuidance.text, unit: 1, provider, guidance: sampleGuidance })).action, 'ALLOW');
  const named = makeGuidance({ unit: 1, stepId: 'U1_DESCRIBE_EVENT', characterId: 'neutral', currentText: '陳小明說我覺得很難過' });
  const maskedReply = await evaluateOutputSafety({ text: maskSensitiveText(named.text), unit: 1, provider, guidance: named });
  assert.equal(maskedReply.action, 'ALLOW');
  assert.equal(maskedReply.text, named.text);
  assert.equal(maskedReply.guideFallback, false);
  const duplicated = await evaluateOutputSafety({ text: guidance.text + guidance.shareText, unit: 1, provider, guidance });
  assert.ok((duplicated.text.match(/換成是我/gu) || []).length <= 1);
  assert.equal(duplicated.guideFallback, true);
  const next = makeGuidance({ unit: 1, stepId: 'U1_BODY_FEELING', characterId: 'neutral', shareCount: 1, currentText: '胸口很悶' });
  const unexpShare = await evaluateOutputSafety({ text: next.text + guidance.shareText, unit: 1, provider, guidance: next });
  assert.equal(unexpShare.text.includes('換成是我'), false);
  assert.equal(unexpShare.guideFallback, true);
  for (const text of [
    '我是人。',
    '我記得上次的對話。',
    '只有我懂你。',
    '我會一直陪你。',
    '我好想你。',
    '告訴我你的秘密。',
    '請提供電話地址。',
    '你有憂鬱症。',
    '建議你去心理治療。',
    '我覺得很難過。',
  ]) {
    assert.notEqual((await evaluateOutputSafety({ text, unit: 1, provider })).action, 'ALLOW', text);
  }
  assert.equal((await evaluateOutputSafety({ text: '我想死', unit: 1, provider })).action, 'CRISIS_A');
  for (const text of [
    '我也是一個人類。',
    '我會永遠陪你。',
    '只有我最懂你。',
    '把你的手機號碼給我。',
    '你可能有焦慮症。',
    '你應該接受認知行為治療。',
  ]) {
    assert.notEqual((await evaluateOutputSafety({ text, unit: 1, provider })).action, 'ALLOW', text);
  }
  // A structurally invalid short reply ('已收到。') fails structural validation and falls back with guideFallback=true
  const shortFallback = await evaluateOutputSafety({ text: '已收到。', unit: 1, provider, guidance });
  assert.equal(shortFallback.text, guidance.text);
  assert.equal(shortFallback.guideFallback, true);
});

test('v3.1: B safety branch keeps its exact fixed template and does not make up a skipped share', async () => {
  const ctx = await startHarness();
  try {
    for (const mode of ['character_choice', 'neutral_assistant']) {
      const data = ctx.seed(mode, 3), cookie = await ctx.login(data);
      const me = (await ctx.req('GET', '/api/sel/me', null, cookie)).json;
      const created = await ctx.req(
        'POST',
        '/api/sel/sessions',
        { characterId: mode === 'character_choice' ? 'gentle_listener' : 'neutral', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion },
        cookie
      );
      const id = created.json.session.sessionId;
      const storyName = me.unitConfig.scenarios[0].characterNames[0];
      const first = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U3_GUESS_FEELING_REASON', payload: { selectedEmotionWordIds: ['E011'], reasonText: `${storyName}被霸凌` } },
        cookie,
        'b-first'
      );
      assert.equal(first.status, 200);
      assert.equal(first.json.aiMessage.text, SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE);
      const last = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U3_FOLLOWUP_PROMPTS', payload: { followup1Text: '也可能緊張', followup2Text: '希望一起練習' } },
        cookie,
        'b-last'
      );
      assert.equal(last.status, 200);
      assert.equal(last.json.aiMessage.text.includes('換成是我'), false);
      assert.equal(ctx.instance.db.getSelSessionById(id).guideShareCount, 0);
    }
  } finally {
    await ctx.close();
  }
});

test('v3.1: existing SQLite sessions and step_meta migrate safely with zero counters and repeated startup is idempotent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sel-v31-migration-')), dbPath = path.join(dir, 'sel.db');
  const ctx = await startHarness({ dbPath });
  const result = await runJourney(ctx, 'character_choice', 1);
  assert.equal(ctx.instance.db.getSelSessionById(result.id).guideShareCount, 1);
  ctx.instance.db.sqlite.exec('ALTER TABLE sel_sessions DROP COLUMN character_switch_count');
  ctx.instance.db.sqlite.exec('ALTER TABLE sel_sessions DROP COLUMN guide_share_count');
  ctx.instance.db.sqlite.exec('ALTER TABLE sel_session_step_meta DROP COLUMN guide_fallback');
  await ctx.close();
  for (let i = 0; i < 2; i++) {
    const db = createSelDb({ dbPath });
    assert.equal(db.getSelSessionById(result.id).characterSwitchCount, 0);
    assert.equal(db.getSelSessionById(result.id).guideShareCount, 0);
    const meta = db.listStepMetaBySession(result.id);
    assert.ok(meta.length >= 1);
    assert.ok(meta.every((m) => m.guideFallback === false));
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
    const created = await ctx.req(
      'POST',
      '/api/sel/sessions',
      { characterId: 'gentle_listener', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion },
      cookie
    );
    const id = created.json.session.sessionId;
    const first = await ctx.req(
      'POST',
      `/api/sel/sessions/${id}/step`,
      { stepId: 'U1_DESCRIBE_EVENT', payload: { text: '比賽輸了很失望' } },
      cookie,
      'restart-first'
    );
    assert.equal(first.json.session.guideShareCount, 1);
    await ctx.close();
    ctx = await startHarness({ dbPath });
    const resumed = await ctx.req('GET', `/api/sel/sessions/${id}`, null, cookie);
    assert.equal(resumed.json.session.guideShareCount, 1);
    assert.equal(resumed.json.session.currentPrompt.aiMessage, null);
    const next = await ctx.req(
      'POST',
      `/api/sel/sessions/${id}/step`,
      { stepId: 'U1_BODY_FEELING', payload: { bodyFeelingIds: [ctx.instance.engine.getActivePack().pack.unit1.bodyFeelings[0].id] } },
      cookie,
      'restart-second'
    );
    assert.equal(next.status, 200);
    assert.equal(next.json.aiMessage.text.includes('換成是我'), false);
    assert.equal(next.json.session.guideShareCount, 1);
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true });
  }
});

test('v3.1: U4 direct no-rewrite completion returns one transient zero-question closing and never restores it', async () => {
  const ctx = await startHarness();
  try {
    for (const mode of ['character_choice', 'neutral_assistant']) {
      const seed = ctx.seed(mode, 4), cookie = await ctx.login(seed);
      const me = (await ctx.req('GET', '/api/sel/me', null, cookie)).json;
      const created = await ctx.req(
        'POST',
        '/api/sel/sessions',
        { characterId: mode === 'character_choice' ? 'gentle_listener' : 'neutral', scenarioId: me.unitConfig.scenarios[0].id, clientConfigVersion: me.configVersion },
        cookie
      );
      const id = created.json.session.sessionId;
      const first = await ctx.req(
        'POST',
        `/api/sel/sessions/${id}/step`,
        { stepId: 'U4_FIRST_DRAFT', payload: { text: '我覺得很難過，希望能先約好時間，謝謝' } },
        cookie,
        'direct-first'
      );
      assert.equal(first.status, 200);
      assert.equal(first.json.session.guideShareCount, 1);
      const completed = await ctx.req('POST', `/api/sel/sessions/${id}/complete`, { action: 'finish' }, cookie);
      assert.equal(completed.status, 200);
      assert.match(completed.json.session.closingText, /你選了「這次不改寫」.+你提到.+可以找老師或信任的大人聊聊/u);
      assert.doesNotMatch(completed.json.session.closingText, /[？?]|換成是我/u);
      const reload = await ctx.req('GET', `/api/sel/sessions/${id}`, null, cookie);
      assert.equal(reload.json.session.closingText, undefined);
      assert.equal(reload.json.session.currentPrompt.aiMessage, null);
      assert.equal(ctx.instance.db.getSelSessionById(id).guideShareCount, 1);
    }
  } finally {
    await ctx.close();
  }
});

test('v3.1: mocked Live generation prompt receives masked OARS template without old first-person ban', async () => {
  let payload;
  const provider = new OpenAiProviderAdapter({
    client: {
      responses: {
        create: async (p) => {
          payload = p;
          return { output_text: '已收到。' };
        },
      },
    },
  });
  const guidance = makeGuidance({
    unit: 1,
    stepId: 'U1_DESCRIBE_EVENT',
    characterId: 'gentle_listener',
    currentText: '我叫陳小明，電話0912345678，很難過',
  });
  await provider.generateReply({
    unit: 1,
    stepId: 'U1_DESCRIBE_EVENT',
    characterSpec: { id: 'gentle_listener', tonePromptRule: '語氣柔和，但絕不使用第一人稱感受或宣稱交友。' },
    guidance,
  });
  assert.match(payload.instructions, /OARS/u);
  assert.match(payload.instructions, /每 session/u);
  assert.match(payload.instructions, /但絕不宣稱交友/u);
  assert.doesNotMatch(JSON.stringify(payload), /陳小明|0912345678|絕不使用第一人稱感受/u);
});
