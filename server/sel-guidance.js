// v3.1: shared deterministic OARS wording. Child words remain in active-session RAM only.
export const SHARE_STEPS = Object.freeze({
  1: 'U1_DESCRIBE_EVENT', 2: 'U2_PRIOR_CHECKIN',
  3: 'U3_GUESS_FEELING_REASON', 4: 'U4_FIRST_DRAFT',
});

export const SHARE_TEXTS = Object.freeze({
  neutral: '換成是我，也會想先整理一下感受。',
  energetic_cheer: '換成是我，也會想替願意練習的自己打打氣！',
  humorous_light: '換成是我，思緒也可能像排隊的小氣球，想慢慢排好。',
  curious_asker: '換成是我，也會好奇心裡還有哪些小線索。',
  gentle_listener: '換成是我，也會想慢慢把感受說出來。',
  calm_analyst: '換成是我，也會想按順序整理自己的感受。',
  quiet_companion: '換成是我，也會想安靜一下，再整理感受。',
});

export const NEXT_QUESTIONS = Object.freeze({
  U1_DESCRIBE_EVENT: '回想這件事，你的身體有哪些感覺？',
  U1_BODY_FEELING: '請用 1～5 分和靠近或避開，描述這份感受的強度與方向？',
  U1_INTENSITY_DIRECTION: '哪些情緒詞最貼近你的感受？',
  U2_PRIOR_CHECKIN: '最近的壓力事件與它的 1～5 分強度，你會怎麼描述？',
  U2_STRESS_AND_RATING: '這三個方法中，你想選哪一個來試試看？',
  U3_GUESS_FEELING_REASON: '從其他可能的感受與希望得到的幫助來看，你會怎麼補充這位同學的想法？',
  U4_FIRST_DRAFT: '看過回饋後，你想怎麼調整說法或選擇直接完成？',
});

export function isExplicitDecline(value) {
  return typeof value === 'string' && /^(?:我)?(?:現在|這次|暫時)?(?:不想說|不想講|不想回答|不願意說|不要說|跳過)[。！!\s]*$/u.test(value.trim());
}

function excerpt(value) {
  return String(value || '').replace(/[\r\n。！？!?；;]/gu, '，').replace(/[「」]/gu, '').trim().slice(0, 160);
}

export function makeGuidance({ unit, stepId, characterId, shareCount = 0, currentWords = '', priorWords = [], declined = false, methods = [], feedback = [] }) {
  const words = excerpt(currentWords) || excerpt(priorWords.at(-1)) || '我完成了這個步驟';
  const final = declined || !(stepId in NEXT_QUESTIONS);
  const reflectionText = declined ? '你說現在不想說，這次就先停在這裡。' : `你說「${words}」。`;
  const summaryWords = [...priorWords, currentWords].filter((v) => v && !isExplicitDecline(v));
  const summaryText = summaryWords.length
    ? `你提到「${excerpt(summaryWords[0])}」${summaryWords.length > 1 ? `，也說了「${excerpt(summaryWords.at(-1))}」` : ''}。`
    : '你選擇了這次想完成的練習步驟。';
  const negative = /難過|傷心|失望|不開心|不好受|緊張|擔心|生氣|煩惱|壓力|害怕|委屈|胸.*悶/u.test(summaryWords.join(' '));
  const shareText = !final && SHARE_STEPS[unit] === stepId && shareCount === 0 ? SHARE_TEXTS[characterId] || SHARE_TEXTS.neutral : '';
  const contextText = stepId === 'U2_STRESS_AND_RATING'
    ? `系統提供的方法：${methods.map((m) => `${m.label}（${m.shortDesc}）`).join('、')}。`
    : stepId === 'U4_FIRST_DRAFT' ? `回饋重點：${feedback.length ? feedback.join('；') : '說出感受、提出具體請求、尊重對方'}。` : '';
  const closing = final ? `你願意表達自己的選擇，很不容易。${summaryText}${negative ? '可以找老師或信任的大人聊聊。' : ''}按「完成」結束這次練習。` : '';
  return { reflectionText, shareText, summaryText: final ? summaryText : '', final,
    text: final ? `${reflectionText}${closing}` : `${reflectionText}${shareText}${contextText}${NEXT_QUESTIONS[stepId]}` };
}
