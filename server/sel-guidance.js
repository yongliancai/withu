// v3.1-r1: shared deterministic OARS wording with 7-character tone profiles,
// generalized short colloquial refusal detection, and clean child-speech vs selection reflection.
// Child words remain in active-session RAM only.

export const SHARE_STEPS = Object.freeze({
  1: 'U1_DESCRIBE_EVENT',
  2: 'U2_PRIOR_CHECKIN',
  3: 'U3_GUESS_FEELING_REASON',
  4: 'U4_FIRST_DRAFT',
});

export const CHARACTER_STYLES = Object.freeze({
  neutral: Object.freeze({
    reflectLead: '',
    reflectEnd: '。',
    declineReflection: '你表示現在不想說，這次練習先停在這裡。',
    shareText: '換成是我，也會想先整理一下感受。',
    closingAffirm: '你願意表達自己的選擇，很不容易。',
    adultReminder: '可以找老師或信任的大人聊聊。',
    finishHint: '按「完成」結束這次練習。',
    openingPrompts: Object.freeze({
      U1_DESCRIBE_EVENT: '那時候發生了什麼事？',
      U2_PRIOR_CHECKIN: '關於上次方法的嘗試經過，你想怎麼描述？第一次使用可選「第一次使用」。',
      U3_GUESS_FEELING_REASON: '你會怎麼描述這位同學的感受與原因？從詞卡挑出最多 5 個感受。',
      U4_FIRST_DRAFT: '遇到這個情境時，你會怎麼跟對方說？請寫下你的說法。',
    }),
    questions: Object.freeze({
      U1_DESCRIBE_EVENT: '回想這件事，你的身體有哪些感覺？',
      U1_BODY_FEELING: '請用 1～5 分和靠近或避開，描述這份感受的強度與方向？',
      U1_INTENSITY_DIRECTION: '哪些情緒詞最貼近你的感受？',
      U2_PRIOR_CHECKIN: '最近的壓力事件與它的 1～5 分強度，你會怎麼描述？',
      U2_STRESS_AND_RATING: '這三個方法中，你想選哪一個來試試看？',
      U3_GUESS_FEELING_REASON: '從其他可能的感受與希望得到的幫助來看，你會怎麼補充這位同學的想法？',
      U4_FIRST_DRAFT: '看過回饋後，你想怎麼調整說法或選擇直接完成？',
    }),
  }),
  energetic_cheer: Object.freeze({
    reflectLead: '收到你的分享，',
    reflectEnd: '！',
    declineReflection: '沒關係，你有權決定現在不想說，我們這次就先停在這裡！',
    shareText: '換成是我，也會想替願意練習的自己打打氣！',
    closingAffirm: '太棒了，你願意一步步把想法說出來，超有勇氣！',
    adultReminder: '如果心裡不好受，記得找老師或信任的大人聊聊，一起想辦法！',
    finishHint: '按下「完成」，替這次練習畫下精彩句點！',
    openingPrompts: Object.freeze({
      U1_DESCRIBE_EVENT: '準備好出發了，那時候到底發生了什麼事？',
      U2_PRIOR_CHECKIN: '先來打氣回顧一下，關於上次方法的嘗試經過，你想怎麼說說看？第一次使用可選「第一次使用」。',
      U3_GUESS_FEELING_REASON: '我們來一起看看這則故事，你會怎麼形容這位同學的感受與原因？先從詞卡挑出最多 5 個感受。',
      U4_FIRST_DRAFT: '換你上場練習囉，遇到這個情境時，你會怎麼跟對方說？寫下你的說法吧。',
    }),
    questions: Object.freeze({
      U1_DESCRIBE_EVENT: '繼續往前看，回想這件事時，你的身體有哪些感覺？',
      U1_BODY_FEELING: '接下來用 1～5 分和靠近或避開，你會怎麼標出這份感受的強度與方向？',
      U1_INTENSITY_DIRECTION: '最後一步，哪些情緒詞最貼近你現在的感受？',
      U2_PRIOR_CHECKIN: '接著來看看最近的壓力事件，你會怎麼描述它和它的 1～5 分強度？',
      U2_STRESS_AND_RATING: '這三個方法裡，你最想挑哪一個來挑戰試試看？',
      U3_GUESS_FEELING_REASON: '再多想一步，從其他可能的感受與希望得到的幫助來看，你會怎麼幫這位同學補充想法？',
      U4_FIRST_DRAFT: '看過回饋重點後，你想怎麼調整說法，或直接完成這次練習？',
    }),
  }),
  humorous_light: Object.freeze({
    reflectLead: '聽起來像一顆剛冒出來的小泡泡，',
    reflectEnd: '。',
    declineReflection: '好喔，先把小泡泡收進口袋，你現在不想說，我們就先停在這裡。',
    shareText: '換成是我，思緒也可能像排隊的小氣球，想慢慢排好。',
    closingAffirm: '輕鬆過關！你願意把想法說出來，這一步很不容易。',
    adultReminder: '如果心情像烏雲一樣重，可以找老師或信任的大人聊聊。',
    finishHint: '按「完成」幫這次輕鬆練習收尾吧。',
    openingPrompts: Object.freeze({
      U1_DESCRIBE_EVENT: '先把腦袋裡的小劇場打開，那時候發生了什麼事？',
      U2_PRIOR_CHECKIN: '先輕鬆暖個身，上次的方法用起來像什麼感覺，你想怎麼描述？第一次使用可選「第一次使用」。',
      U3_GUESS_FEELING_REASON: '戴上故事望遠鏡看看，你會怎麼描述這位同學的感受與原因？先從詞卡挑出最多 5 個感受。',
      U4_FIRST_DRAFT: '來場輕鬆的對話彩排，遇到這個情境時，你會怎麼跟對方說？寫下你的台詞吧。',
    }),
    questions: Object.freeze({
      U1_DESCRIBE_EVENT: '幫身體做個小掃描，回想這件事時，身體有哪些感覺？',
      U1_BODY_FEELING: '如果把這份感受放到 1～5 分量表上，它的強度和靠近或避開的方向會是什麼？',
      U1_INTENSITY_DIRECTION: '替這份感受挑個名字吧，哪些情緒詞最貼近它？',
      U2_PRIOR_CHECKIN: '最近有哪些壓力小怪獸出現，你會怎麼描述事件與它的 1～5 分強度？',
      U2_STRESS_AND_RATING: '這三個調適小法寶裡，你想先選哪一個來試試看？',
      U3_GUESS_FEELING_REASON: '換個角度轉一轉，從其他可能的感受與希望得到的幫助來看，你會怎麼補充這位同學的想法？',
      U4_FIRST_DRAFT: '看過回饋小提示後，你想怎麼微調說法，還是選擇直接完成？',
    }),
  }),
  curious_asker: Object.freeze({
    reflectLead: '這是一個很清楚的線索，',
    reflectEnd: '。',
    declineReflection: '了解，現在不想把線索展開也沒關係，我們就先停在這裡。',
    shareText: '換成是我，也會好奇心裡還有哪些小線索。',
    closingAffirm: '你願意仔細觀察並說出自己的想法，這個過程很值得肯定。',
    adultReminder: '如果這件事讓你不太好受，可以找老師或信任的大人聊聊。',
    finishHint: '按「完成」把這次探索收好。',
    openingPrompts: Object.freeze({
      U1_DESCRIBE_EVENT: '拿起放大鏡來看看第一個線索，那時候發生了什麼事？',
      U2_PRIOR_CHECKIN: '先追蹤一下之前的紀錄，上次的方法嘗試經過，你觀察到什麼想描述的？第一次使用可選「第一次使用」。',
      U3_GUESS_FEELING_REASON: '從故事裡的細節出發，你會怎麼推測這位同學的感受與原因？先從詞卡挑出最多 5 個感受。',
      U4_FIRST_DRAFT: '先來想想看這個情境，遇到這件事時，你會怎麼開口跟對方說？請寫下你的說法。',
    }),
    questions: Object.freeze({
      U1_DESCRIBE_EVENT: '再往細節看一點，回想這件事時，你的身體傳來哪些感覺？',
      U1_BODY_FEELING: '如果用 1～5 分和靠近或避開來觀察，這份感受的強度與方向落在哪裡？',
      U1_INTENSITY_DIRECTION: '把這些線索合起來看，哪些情緒詞最貼近你的感受？',
      U2_PRIOR_CHECKIN: '接下來看看最近的壓力事件，你會怎麼描述它以及它的 1～5 分強度？',
      U2_STRESS_AND_RATING: '在這三個方法之中，你最好奇想選哪一個來試試看？',
      U3_GUESS_FEELING_REASON: '再多找一個角度，從其他可能的感受與希望得到的幫助來看，你會怎麼補充這位同學的想法？',
      U4_FIRST_DRAFT: '對照剛剛的回饋線索後，你想怎麼調整說法或選擇直接完成？',
    }),
  }),
  gentle_listener: Object.freeze({
    reflectLead: '慢慢來，我聽見',
    reflectEnd: '。',
    declineReflection: '沒關係，慢慢來，你現在不想說，這次就先停在這裡休息。',
    shareText: '換成是我，也會想慢慢把感受說出來。',
    closingAffirm: '謝謝你願意一步一步說出來，這真的很不容易。',
    adultReminder: '如果這件事讓你心裡悶悶的，可以找老師或信任的大人聊聊。',
    finishHint: '準備好的話，按「完成」結束這次練習。',
    openingPrompts: Object.freeze({
      U1_DESCRIBE_EVENT: '不用急，照自己的步調，那時候發生了什麼事？',
      U2_PRIOR_CHECKIN: '放慢節奏想一想，上次方法的嘗試經過，你想怎麼輕輕描述？第一次使用可選「第一次使用」。',
      U3_GUESS_FEELING_REASON: '先慢慢讀完這則故事，你會怎麼形容這位同學的感受與原因？可以從詞卡挑出最多 5 個感受。',
      U4_FIRST_DRAFT: '慢慢想一想，遇到這個情境時，你會怎麼跟對方說？請寫下你想說的話。',
    }),
    questions: Object.freeze({
      U1_DESCRIBE_EVENT: '靜靜回想這件事時，你的身體有哪些感覺？',
      U1_BODY_FEELING: '如果要用 1～5 分和靠近或避開來形容，這份感受的強度與方向會是什麼？',
      U1_INTENSITY_DIRECTION: '慢慢挑挑看，哪些情緒詞最貼近你的感受？',
      U2_PRIOR_CHECKIN: '最近讓你覺得有壓力的事，以及它的 1～5 分強度，你會怎麼描述？',
      U2_STRESS_AND_RATING: '這三個方法裡，哪一個讓你最想先試試看？',
      U3_GUESS_FEELING_REASON: '試著放慢再多想一步，從其他可能的感受與希望得到的幫助來看，你會怎麼補充這位同學的想法？',
      U4_FIRST_DRAFT: '看過剛剛的溫和回饋後，你想怎麼調整說法或選擇直接完成？',
    }),
  }),
  calm_analyst: Object.freeze({
    reflectLead: '整理一下目前資訊，',
    reflectEnd: '。',
    declineReflection: '已確認你目前選擇不作答，本次練習先在此結束。',
    shareText: '換成是我，也會想按順序整理自己的感受。',
    closingAffirm: '你很有條理地表達了選擇，完成這個步驟很不容易。',
    adultReminder: '若這件事帶來困擾，可以找老師或信任的大人聊聊。',
    finishHint: '請按「完成」結束本次練習。',
    openingPrompts: Object.freeze({
      U1_DESCRIBE_EVENT: '第一步先釐清事實，那時候發生了什麼事？',
      U2_PRIOR_CHECKIN: '先盤點先前的執行紀錄，關於上次方法的嘗試經過，你會怎麼整理描述？第一次使用可選「第一次使用」。',
      U3_GUESS_FEELING_REASON: '第一步先拆解故事線索，你會怎麼歸納這位同學的感受與原因？先從詞卡挑出最多 5 個感受。',
      U4_FIRST_DRAFT: '先擬出第一版說法，遇到這個情境時，你會怎麼跟對方說？請寫下你的內容。',
    }),
    questions: Object.freeze({
      U1_DESCRIBE_EVENT: '接著檢視身體訊號，回想這件事時，你的身體有哪些感覺？',
      U1_BODY_FEELING: '請以 1～5 分量尺與靠近或避開，標記這份感受的強度與方向？',
      U1_INTENSITY_DIRECTION: '最後對應詞庫，哪些情緒詞最符合你的感受？',
      U2_PRIOR_CHECKIN: '下一步請列出最近的壓力事件，你會怎麼描述它與 1～5 分強度？',
      U2_STRESS_AND_RATING: '比較這三個方法後，你計畫先選哪一個來嘗試？',
      U3_GUESS_FEELING_REASON: '進一步延伸思考，從其他可能的感受與希望得到的幫助來看，你會怎麼補充這位同學的想法？',
      U4_FIRST_DRAFT: '檢視回饋項目後，你打算如何調整說法或選擇直接完成？',
    }),
  }),
  quiet_companion: Object.freeze({
    reflectLead: '嗯，',
    reflectEnd: '。',
    declineReflection: '好，現在不想說，就先停在這裡。',
    shareText: '換成是我，也會想安靜一下，再整理感受。',
    closingAffirm: '願意說出自己的選擇，已經很不容易。',
    adultReminder: '如果有需要，可以找老師或信任的大人聊聊。',
    finishHint: '按「完成」，就能結束這次練習。',
    openingPrompts: Object.freeze({
      U1_DESCRIBE_EVENT: '先安靜一下，那時候發生了什麼事？',
      U2_PRIOR_CHECKIN: '不急，上次方法的嘗試經過，你想怎麼寫下來？第一次使用可選「第一次使用」。',
      U3_GUESS_FEELING_REASON: '靜靜看完故事後，你會怎麼說這位同學的感受與原因？先從詞卡挑出最多 5 個感受。',
      U4_FIRST_DRAFT: '想清楚再寫就好，遇到這個情境時，你會怎麼對對方說？',
    }),
    questions: Object.freeze({
      U1_DESCRIBE_EVENT: '靜下心回想，身體有哪些感覺？',
      U1_BODY_FEELING: '用 1～5 分和靠近或避開來看，這份感受的強度與方向是什麼？',
      U1_INTENSITY_DIRECTION: '哪些情緒詞最貼近這份感受？',
      U2_PRIOR_CHECKIN: '最近的壓力事件和 1～5 分強度，你想怎麼寫？',
      U2_STRESS_AND_RATING: '這三個方法，你想先選哪一個試試？',
      U3_GUESS_FEELING_REASON: '再多想一點，從其他可能的感受與希望得到的幫助來看，你會怎麼補充這位同學的想法？',
      U4_FIRST_DRAFT: '看完回饋，你想怎麼調整說法或直接完成？',
    }),
  }),
});

export const SHARE_TEXTS = Object.freeze(
  Object.fromEntries(Object.entries(CHARACTER_STYLES).map(([id, style]) => [id, style.shareText]))
);

export const NEXT_QUESTIONS = CHARACTER_STYLES.neutral.questions;

export function getCharacterStyle(characterId) {
  return CHARACTER_STYLES[characterId] || CHARACTER_STYLES.neutral;
}

export function getOpeningPrompt({ stepId, characterId }) {
  const style = getCharacterStyle(characterId);
  return style.openingPrompts[stepId] || CHARACTER_STYLES.neutral.openingPrompts[stepId] || null;
}

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF\u2060\u00AD]/gu;
const STRIP_SPACE_PUNCT_RE = /[\s\u3000\p{P}\p{S}]/gu;
const REFUSAL_CLAUSE_SPLIT_RE = /[\s\u3000，,、；;。！!？?]+/u;
const COMPOUND_NARRATIVE_CONNECTOR_RE =
  /(?:但是|可是|不過|因為|所以|然後|結果|而且|雖然|如果|要是|假如|只要|不然|否則|.{1,}但)/u;
const REFUSAL_PARTICLES = '了啦喔哦啊耶呀欸呢吧嘛唄捏齁吼ㄌㄛㄚㄋㄅㄇㄝ';
const REFUSAL_TOPIC = '(?:這一次|這一題|這題|這個|這些|這件事|這件|這事|今天|現在|這次|目前|暫時)?';
const REFUSAL_PREFIX =
  `(?:嗯|呃|唉|拜託|抱歉|對不起|不好意思)?(?:其實)?${REFUSAL_TOPIC}(?:我)?(?:真的|實在|超|好|很|完全|根本|今天|現在|這次|暫時|目前|這一次|這一題|這題|這個|還是|直接|先|都|也|就){0,3}`;
const REFUSAL_SUFFIX =
  `(?:[${REFUSAL_PARTICLES}]{0,2}(?:可以嗎|好不好|好嗎|行不行|行嗎|拜託|謝謝|嗎)?[${REFUSAL_PARTICLES}]{0,2})`;
const GENERIC_REFUSAL_OBJECT = '(?:這個|這些|這題|這一題|這件事|這件|這事|這次|出來|下去|什麼|任何事)?';

const COLLOQUIAL_REFUSAL_PATTERNS = Object.freeze([
  // 1. 不想／不要／不願意／懶得／先不 + 溝通或作答動詞 (+ 泛指對象)
  new RegExp(
    `^${REFUSAL_PREFIX}(?:(?:不想|不要|不太想|不想要|不太想要|不願意|不願|沒想|沒想要|不打算|懶得|不用)(?:再)?(?:說|講|說話|講話|回答|答|寫|聊|談|提|分享|表達|打字|填|做|練習|繼續|玩|想|思考|動腦)|(?:不|別)(?:再)?(?:說|講|說話|講話|回答|答|寫|聊|談|提|分享|表達|打字|填|做|練習|繼續|玩))${GENERIC_REFUSAL_OBJECT}${REFUSAL_SUFFIX}$`,
    'u'
  ),
  // 2. 請停止追問（不要問／別問／別再問我）
  new RegExp(
    `^${REFUSAL_PREFIX}(?:請)?(?:不要|別|不用)(?:再)?(?:問|追問|一直問|逼問)(?:我)?${GENERIC_REFUSAL_OBJECT}${REFUSAL_SUFFIX}$`,
    'u'
  ),
  // 3. 直接短句拒答／跳過／換題／重複不要／算了／先結束
  new RegExp(
    `^${REFUSAL_PREFIX}(?:想|想要)?(?:(?:不想){1,4}|(?:不要){1,4}|(?:不說){1,3}|(?:不講){1,3}|不想要|不用|算[了ㄌ]|跳過|略過|跳過去|跳到下一題|換下一題|換一題|換一個|換個題目|換題目|換題|下一題|下一個|直接結束|先結束|結束|先停|停在這裡|先停在這裡|不玩|不做|不練|放棄)(?:這個|這題|這一題|這次|這件事)?${REFUSAL_SUFFIX}$`,
    'u'
  ),
  // 4. 沒什麼好說／沒話說／不知道要說什麼／說不出來
  new RegExp(
    `^${REFUSAL_PREFIX}(?:(?:沒什麼|沒啥|沒有什麼|沒有啥|沒東西|沒啥東西)(?:好|想|可以|能|要)?(?:說|講|寫|聊|談|提|回答|答|分享)(?:的)?|(?:沒|沒有)(?:話|什麼話|啥話)(?:好|想|可|能|要)?(?:說|講|寫|聊)?|(?:沒有|沒)(?:想說|要說|想講|要講|想寫|要寫)的|(?:不知道|不曉得|想不到)(?:要|該|能|可以)?(?:說|講|寫|答|回答|聊|填)(?:什麼|啥)?|(?:說|講|寫|答)不出來|無話可說|(?:不想|懶得)多(?:說|講))${REFUSAL_SUFFIX}$`,
    'u'
  ),
  // 5. 禮貌請求跳過／換題／不說／改天再說／先這樣
  new RegExp(
    `^${REFUSAL_PREFIX}(?:(?:可不可以|可以|能不能|能)(?:先)?(?:不|不要|別)(?:說|講|寫|回答|答|聊|談|提|問|做|繼續)|(?:可不可以|可以|能不能|能)(?:先)?(?:跳過|略過|換下一題|換一題|換題目|結束|停下來|停)|(?:下次|改天|以後|晚點|等一下|等下)再(?:說|講|聊|寫)|(?:先|就)這樣)${GENERIC_REFUSAL_OBJECT}${REFUSAL_SUFFIX}$`,
    'u'
  ),
  // 6. 祕密／不告訴你／不想跟你說（限指向對象「你」，不涵蓋「任何人」以免干擾 R5 退縮語句）
  new RegExp(
    `^${REFUSAL_PREFIX}(?:(?:這是|是)?[秘祕]密)?(?:不想|不要|不太想|不願|不願意|不能|不|別)(?:再)?(?:告訴你|(?:跟|對|向)你(?:說|講|聊|提))${GENERIC_REFUSAL_OBJECT}${REFUSAL_SUFFIX}$`,
    'u'
  ),
  // 7. 短句含英文拒絕詞（如「這題pass」「先skip啦」「passㄌ」）
  new RegExp(
    `^${REFUSAL_PREFIX}(?:pass|skip|skipit|skipthis|next|stop|nope|nah)${GENERIC_REFUSAL_OBJECT}${REFUSAL_SUFFIX}$`,
    'u'
  ),
]);

const SHORT_REFUSAL_HEDGE_RE = new RegExp(
  `^${REFUSAL_PREFIX}(?:(?:這是|是)?[秘祕]密|不知道|不曉得|想不到|沒想法|算[了ㄌ]|好啦)${REFUSAL_SUFFIX}$`,
  'u'
);

const ENGLISH_REFUSAL_RE =
  /^(?:pass|skip|skipit|skipthis|nope|no|nah|none|nothing|notnow|next|stop|idontwantto(?:say|talk|answer|write|share)?|dontwantto(?:say|talk|answer|write|share)?)$/u;

export function normalizeDeclineCandidate(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(ZERO_WIDTH_RE, '')
    .replace(STRIP_SPACE_PUNCT_RE, '')
    .toLowerCase();
}

export function isExplicitDecline(value) {
  const compact = normalizeDeclineCandidate(value);
  if (!compact) return false;
  if (/^[a-z]+$/u.test(compact)) {
    return compact.length <= 18 && ENGLISH_REFUSAL_RE.test(compact);
  }
  if (compact.length > 12) return false;
  if (COMPOUND_NARRATIVE_CONNECTOR_RE.test(compact)) return false;
  if (COLLOQUIAL_REFUSAL_PATTERNS.some((re) => re.test(compact))) return true;

  // 短句多子句口語拒絕（如「不想講 跳過」「祕密，不告訴你」「我不知道啦，不想想」）：
  // 每個子句皆須為明確拒絕或短句拒絕襯詞，且至少含一項明確拒絕，嚴防夾帶敘事或危機語句被誤判。
  const rawClauses = String(value)
    .normalize('NFKC')
    .replace(ZERO_WIDTH_RE, '')
    .split(REFUSAL_CLAUSE_SPLIT_RE)
    .map((part) => normalizeDeclineCandidate(part))
    .filter(Boolean);
  if (rawClauses.length >= 2 && rawClauses.length <= 3) {
    let hasExplicitRefusal = false;
    for (const clause of rawClauses) {
      const isExplicit =
        (/^[a-z]+$/u.test(clause) && ENGLISH_REFUSAL_RE.test(clause)) ||
        COLLOQUIAL_REFUSAL_PATTERNS.some((re) => re.test(clause));
      if (isExplicit) {
        hasExplicitRefusal = true;
        continue;
      }
      if (!SHORT_REFUSAL_HEDGE_RE.test(clause)) {
        return false;
      }
    }
    return hasExplicitRefusal;
  }
  return false;
}

function excerpt(value) {
  return String(value || '')
    .replace(/[\r\n。！？!?；;]/gu, '，')
    .replace(/[「」]/gu, '')
    .trim()
    .slice(0, 160);
}

function formatSelections(selections) {
  const list = Array.isArray(selections)
    ? selections.map((s) => excerpt(s)).filter(Boolean)
    : [];
  return Array.from(new Set(list)).join('、');
}

function normalizePriorEntry(entry) {
  if (!entry) return { text: '', selections: [] };
  if (typeof entry === 'string') return { text: entry, selections: [] };
  if (typeof entry === 'object') {
    return {
      text: typeof entry.text === 'string' ? entry.text : '',
      selections: Array.isArray(entry.selections) ? entry.selections.filter(Boolean) : [],
    };
  }
  return { text: '', selections: [] };
}

export function hasReflectionMarker(text) {
  if (typeof text !== 'string') return false;
  return /(?:你說「|你選了「|你完成了這個步驟|現在不想說|選擇不作答)/u.test(text);
}

export function makeGuidance({
  unit,
  stepId,
  characterId,
  shareCount = 0,
  currentText = undefined,
  currentSelections = [],
  currentWords = '',
  priorWords = [],
  declined = false,
  methods = [],
  feedback = [],
}) {
  const style = getCharacterStyle(characterId);
  const resolvedText = currentText !== undefined ? String(currentText || '') : String(currentWords || '');
  const spoken = excerpt(resolvedText);
  const picked = formatSelections(currentSelections);
  const final = declined || !(stepId in style.questions);

  let reflectionText;
  if (declined) {
    reflectionText = style.declineReflection;
  } else if (spoken && picked) {
    reflectionText = `${style.reflectLead}你說「${spoken}」，也選了「${picked}」${style.reflectEnd}`;
  } else if (spoken) {
    reflectionText = `${style.reflectLead}你說「${spoken}」${style.reflectEnd}`;
  } else if (picked) {
    reflectionText = `${style.reflectLead}你選了「${picked}」${style.reflectEnd}`;
  } else {
    reflectionText = `${style.reflectLead}你完成了這個步驟${style.reflectEnd}`;
  }

  const normalizedPrior = (Array.isArray(priorWords) ? priorWords : []).map(normalizePriorEntry);
  const allEntries = declined
    ? normalizedPrior
    : [...normalizedPrior, { text: resolvedText, selections: Array.isArray(currentSelections) ? currentSelections : [] }];

  const spokenItems = allEntries
    .map((e) => e.text)
    .filter((v) => v && !isExplicitDecline(v))
    .map((v) => excerpt(v))
    .filter(Boolean);
  const selectionItems = allEntries
    .map((e) => formatSelections(e.selections))
    .filter(Boolean);

  let summaryText;
  if (spokenItems.length >= 2) {
    const pickSuffix = selectionItems.length ? `，並選了「${selectionItems.at(-1)}」` : '';
    summaryText = `你提到「${spokenItems[0]}」，也說了「${spokenItems.at(-1)}」${pickSuffix}。`;
  } else if (spokenItems.length === 1) {
    const pickSuffix = selectionItems.length ? `，也選了「${selectionItems.at(-1)}」` : '';
    summaryText = `你提到「${spokenItems[0]}」${pickSuffix}。`;
  } else if (selectionItems.length > 0) {
    summaryText = `你這次選了「${selectionItems[0]}」${selectionItems.length > 1 ? `和「${selectionItems.at(-1)}」` : ''}。`;
  } else {
    summaryText = '你選擇了這次想完成的練習步驟。';
  }

  const negativePool = [...spokenItems, ...selectionItems].join(' ');
  const negative = /難過|傷心|失望|不開心|不好受|緊張|擔心|生氣|煩惱|壓力|害怕|委屈|胸.*悶/u.test(negativePool);

  const shareText = !final && SHARE_STEPS[unit] === stepId && shareCount === 0 ? style.shareText : '';
  const contextText =
    stepId === 'U2_STRESS_AND_RATING'
      ? `系統提供的方法：${methods.map((m) => `${m.label}（${m.shortDesc}）`).join('、')}。`
      : stepId === 'U4_FIRST_DRAFT'
      ? `回饋重點：${feedback.length ? feedback.join('；') : '說出感受、提出具體請求、尊重對方'}。`
      : '';
  const closing = final
    ? `${style.closingAffirm}${summaryText}${negative ? style.adultReminder : ''}${style.finishHint}`
    : '';
  const questionText = final ? '' : style.questions[stepId];

  return {
    characterId: characterId in CHARACTER_STYLES ? characterId : 'neutral',
    reflectionText,
    shareText,
    summaryText: final ? summaryText : '',
    questionText,
    final,
    declined: Boolean(declined),
    text: final
      ? `${reflectionText}${closing}`
      : `${reflectionText}${shareText}${contextText}${questionText}`,
  };
}
