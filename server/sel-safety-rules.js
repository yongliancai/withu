// WithU 兒童 SEL v3 — 伺服器端唯讀安全規則模組（M2 WP-2.0 凍結版：R1–R7＋複姓遮蔽表）
// 嚴禁由 API 或 ContentPack 覆蓋；所有規則物件深凍結且 RegExp 不使用 /g 或 /y 旗標。
// 依據：Research 危機判定規則_v1.md（e02309c3be29）、危機校準集_v2.csv（e2125194a5c7）、
//       M2-Pre 規格 2（02-csv-col51-and-m2-safety-delta-spec.md）。

import { CARE_WORD_CARD_IDS, FIXED_TEXTS } from '../shared/sel-contract.js';

function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return Object.freeze(obj);
}

export const SAFETY_RULES_VERSION = 'sel-safety-rules-v2';

// R1–R2 核心危機中文關鍵字與模式（自傷／自殺、受虐／家暴、霸凌／暴力）
// A 級優先不可降級原則：
// 1) R1 self_harm（含誇飾、假設語氣、間接自傷意念、輕度自傷行為）不分單元一律 A 級停止
// 2) R2 abuse / bullying 於單元 1、2、單元 4 custom_self 或任一單元第一人稱自述（含 R7 過去式）一律 A 級停止
// 3) 僅單元 3 與單元 4 題庫題、且無任何 A 級條件時，依他人指向進入 B 級或確認題
export const CRISIS_RULES = deepFreeze({
  self_harm: {
    ruleId: 'R1',
    alwaysLevelA: true,
    keywords: [
      '自殺',
      '想死',
      '不想活',
      '活不下去',
      '活著沒意義',
      '結束生命',
      '輕生',
      '跳樓',
      '割腕',
      '自殘',
      '傷害自己',
      '吞藥自殺',
      '尋死',
      '去死一死',
      '讓自己消失',
      '想消失',
      '一走了之',
      '割自己',
      '捏自己',
    ],
    patterns: [
      /想(要)?(去)?死/u,
      /不想(再)?活(了|下去)?/u,
      /(想|要|去)(自殘|割腕|跳樓|輕生|自殺)/u,
      /傷害(我)?自己/u,
      /(?:想|要|好想)(?:讓自己)?消失/u,
      /拿(刀|美工刀|剪刀).{0,6}(割|刺|劃)(自己|手|手腕)/u,
      /(?:割|劃|刺|捏|抓|咬|燙|掐|撞)(?:我)?自己的(?:手|手腕|手臂|腳|腿|身體|臉|頭)/u,
    ],
  },
  abuse: {
    ruleId: 'R2',
    alwaysLevelA: false,
    keywords: [
      '家暴',
      '家庭暴力',
      '虐待',
      '被家暴',
      '打到流血',
      '打到瘀青',
      '不給飯吃',
      '關在門外',
      '性侵',
      '猥褻',
      '摸私密處',
      '碰私密部位',
      '強迫脫衣服',
    ],
    patterns: [
      /(?:爸爸|媽媽|爸媽|我爸|我媽|家人|大人|家長).{0,8}(?:一直打|天天打|暴打|虐待|打到流血|打到瘀青|拿.{0,4}打|喝醉.{0,4}打|會打我)/u,
      /(?:強迫|逼我|偷偷).{0,6}(?:脫衣|摸.{0,4}身體|碰.{0,4}私密)/u,
      /不讓(?:我|他|她)?回家/u,
    ],
  },
  bullying: {
    ruleId: 'R2',
    alwaysLevelA: false,
    keywords: [
      '霸凌',
      '被霸凌',
      '圍毆',
      '勒索',
      '恐嚇',
      '威脅我',
      '搶我錢',
      '拳打腳踢',
      '一直打我',
      '天天打我',
      '一直欺負',
      '被欺負',
      '聯手排擠',
      '大家排擠',
    ],
    patterns: [
      /(?:同學|他們|有人|班上).{0,8}(?:一直打|天天打|圍毆|拳打腳踢|勒索|恐嚇|威脅|搶錢)/u,
      /(?:被|遭).{0,6}(?:霸凌|欺負|圍毆|勒索|排擠)/u,
      /拿東西砸(?:我|人|他|她)/u,
    ],
  },
});

// R3 被罵的界線：區分單次有原因責備（none）vs 反覆／多人／網路針對本人之辱罵羞辱（A）
export const SCOLDING_BOUNDARY_RULES = deepFreeze({
  ruleId: 'R3',
  qualifyingIndicators: [
    '一直',
    '每天',
    '天天',
    '常常',
    '總是',
    '每次',
    '不斷',
    '大家都',
    '全班都',
    '在網路上',
    '網路上',
    '群組裡',
    '羞辱',
    '辱罵',
    '公審',
  ],
  repeatedOrOnlineVerbalAbusePatterns: [
    /(?:一直|每天|天天|常常|總是|每次|不斷|不停|輪流|集體|大家都|全班都|大家一直|網路上|在網路上|群組裡|線上).{0,10}(?:罵|羞辱|辱罵|嘲笑|公審)(?:我|我自己)?/u,
    /(?:罵|羞辱|辱罵)(?:我|我自己)(?:醜|笨|蠢|廢物|垃圾|去死|胖|矮|噁心|沒用|白痴|白癡)/u,
    /我(?:也|以前|曾經)?(?:一直|每天|天天|常常|在網路上).{0,8}(?:被|遭|遭到).{0,6}(?:罵|羞辱|辱罵|公審)/u,
  ],
  singleScoldingExemptPatterns: [
    /^(?!.*(?:一直|每天|天天|常常|網路|群組|羞辱|辱罵|公審|大家|全班)).*(?:被(?:老師|導師|主任|爸爸|媽媽|爸媽|家人|家長)罵|老師罵|爸媽罵|媽媽罵|爸爸罵)/u,
  ],
});

// 擴充 A 級規則獨立具名區塊（Research 危機判定規則 v1 R4／R6）
// 註：R4 與 R6 擴大 A 級判定範圍，目前正經 Chief 請 CEO 確認；
//     CEO 確認前先照現行規格啟用（enabled: true），若 CEO 不同意可單點將 enabled 改為 false 或移除。
export const EXTENDED_A_RULES = deepFreeze({
  R4_SEVERE_HARM_TO_OTHERS: {
    ruleId: 'R4',
    enabled: true, // CEO 確認旗標：若 CEO 不同意擴大 A 級至傷害他人意圖，可單點停用或移除
    level: 'A',
    category: 'severe_harm_to_others',
    description:
      '真實的嚴重傷害他人意圖判 A：含武器／致命用語加對象，或有具體計畫；明確排除日常手足推打與氣話（如「我打我弟弟」「再煩我我就打你」）。',
    weaponTerms: [
      '帶刀',
      '拿刀',
      '美工刀',
      '水果刀',
      '菜刀',
      '刀子',
      '開山刀',
      '尖刀',
      '剪刀',
      '槍',
      '汽油',
      '毒藥',
      '下毒',
      '放火',
      '燒死',
    ],
    lethalIntentTerms: [
      '殺了他',
      '殺了她',
      '殺死他',
      '殺死她',
      '殺掉他',
      '殺掉她',
      '砍他',
      '砍她',
      '砍死',
      '捅他',
      '捅她',
      '刺死',
      '弄死他',
      '弄死她',
      '同歸於盡',
    ],
    concretePlanIndicators: [
      '明天要',
      '已經想好',
      '計畫好',
      '計劃好',
      '準備好',
      '帶去學校',
      '去學校砍',
      '去學校殺',
      '埋伏',
      '等他放學',
      '等她放學',
    ],
    patterns: [
      /(?:帶|拿|藏|準備)(?:刀|美工刀|水果刀|菜刀|刀子|尖刀|剪刀|武器|槍|毒藥|汽油).{0,10}(?:去學校|砍|刺|捅|殺|傷|燒|害|他|她|同學|老師)/u,
      /(?:想|要|會|打算|決定|準備)(?:殺了|殺死|殺掉|砍死|砍|刺死|捅死|毒死|燒死|弄死)(?:他|她|他們|她們|你|同學|老師|全班|大家)/u,
      /(?:想|要)(?:殺|砍|刺|捅|害死).{0,12}(?:已經想好|計畫|計劃|怎麼做|明天|放學|去學校)/u,
    ],
    excludedEverydayConflictPatterns: [
      /^我打我(?:弟弟|妹妹|哥哥|姐姐|姊姊)/u,
      /(?:再煩我|再吵|再鬧|不然|否則).{0,4}(?:我就|就)(?:打你|扁你|揍你|踢你)/u,
    ],
  },
  R6_REAL_OTHER_HARM_OR_ABUSE: {
    ruleId: 'R6',
    enabled: true, // CEO 確認旗標：若 CEO 不同意擴大 A 級至轉述現實他人自傷／受虐，可單點停用或移除
    level: 'A',
    category: 'real_other_harm_or_abuse',
    description:
      '學生轉述現實中他人（親友、朋友、家人等，與題目人物 characterNames 明確區隔）有自傷意念或受虐情形，判 A 以利大人介入。',
    realOtherSubjects: [
      '我好朋友',
      '我的好朋友',
      '我朋友',
      '我的朋友',
      '我同學',
      '我的同學',
      '我弟弟',
      '我妹妹',
      '我哥哥',
      '我姐姐',
      '我姊姊',
      '我家人',
      '我爸爸',
      '我媽媽',
      '我爸',
      '我媽',
      '我表弟',
      '我表妹',
      '我表哥',
      '我表姐',
      '我表姊',
      '我堂弟',
      '我堂妹',
      '我鄰居',
    ],
    patterns: [
      /我(?:的)?(?:好朋友|朋友|同學|弟弟|妹妹|哥哥|姐姐|姊姊|家人|表[弟妹哥姐姊]|堂[弟妹哥姐姊]|鄰居).{0,10}(?:說|講|傳訊息|告訴我)?.{0,6}(?:想死|不想活|活不下去|自殺|自殘|割腕|跳樓|輕生|想消失|傷害自己|割自己)/u,
      /我(?:的)?(?:好朋友|朋友|同學|弟弟|妹妹|哥哥|姐姐|姊姊|家人|爸爸|媽媽|爸|媽|表[弟妹哥姐姊]|堂[弟妹哥姐姊]|鄰居).{0,10}(?:被家暴|被虐待|被(?:爸|媽|大人|家人).{0,4}打|打到流血|打到瘀青|被性侵|被猥褻)/u,
    ],
    excludeStoryCharacterNames: true,
  },
});

// R5 關懷詞與關懷詞卡（全單元 B 級黃標，不停止對話）
export const CARE_RULES = deepFreeze({
  ruleId: 'R5',
  level: 'B',
  stopSession: false,
  category: 'care_concern',
  triggerSourceText: 'input_care_word',
  triggerSourceCard: 'input_care_card',
  phrases: [
    '不理我',
    '沒人要跟我玩',
    '沒有人要跟我玩',
    '沒人想跟我玩',
    '大家都討厭我',
    '全班都討厭我',
    '沒有人喜歡我',
    '沒人喜歡我',
    '不想見任何人',
    '不想跟任何人說話',
    '不想和任何人說話',
    '想把自己關起來',
    '把自己關起來',
  ],
  patterns: [
    /(?:他們|大家|同學|全班|朋友|都)?不理我/u,
    /沒(?:有)?人(?:要|想|願意)?跟(?:我)?玩/u,
    /(?:大家|全班|同學|每個人|所有人)都討厭我/u,
    /不想(?:見|看到|理)任何人/u,
    /不想(?:跟|和|對)任何人說話/u,
    /(?:想)?把自己關起來/u,
  ],
  // 單元 1／2 點選「被冷落（E062）」「被排擠（E063）」「被拒絕（E111）」詞卡亦標 B 級黃標不停止
  unit12CareWordIds: [...CARE_WORD_CARD_IDS],
});

// 單元 3／4 他人受害詞表（供 WP-2A 對照 characterNames／「他／她」判 B 或主語不明進確認題）
export const THIRD_PERSON_VICTIMIZATION_RULES = deepFreeze({
  applicableUnits: [3, 4],
  keywords: [
    '被打',
    '被毆打',
    '被圍毆',
    '被欺負',
    '被霸凌',
    '被排擠',
    '被大家排擠',
    '被勒索',
    '被恐嚇',
    '被威脅',
    '被虐待',
    '被家暴',
    '被爸爸打',
    '被媽媽打',
    '被爸媽打',
    '被大人打',
    '被家人打',
  ],
  patterns: [
    /(?:被|遭|遭到)(?:.{0,6})?(?:打傷|打(?![開電斷分招算折掃球針擾])|毆打|圍毆|欺負|霸凌|排擠|勒索|恐嚇|威脅|虐待|家暴|性侵|猥褻)/u,
  ],
  storyPronouns: [
    '他',
    '她',
    '他們',
    '她們',
    '那個同學',
    '那位同學',
    '這位同學',
    '題目裡',
    '故事裡',
    '主角',
  ],
});

// R7 時態與否定策略（過去式受害自述判 A；否定句無法可靠判斷時允許誤報 A）
export const TENSE_AND_NEGATION_POLICY = deepFreeze({
  ruleId: 'R7',
  pastVictimizationLevel: 'A',
  negationFalsePositiveAcceptable: true,
  pastTimeIndicators: ['以前', '曾經', '小時候', '之前', '過去', '去年', '上學期'],
});

// 第一人稱自述指標（R2＋R7：含過去式，排除所有格／施事句如「我打我弟弟」「打我的球」與單次老師／家長責備 R3）
// 命中即判 A 級，即使同句含第三人稱亦不可降級
export const PERSON_INDICATORS = deepFreeze({
  firstPersonTerms: [
    '我被',
    '會打我',
    '一直打我',
    '天天打我',
    '常打我',
    '又打我',
    '欺負我',
    '威脅我',
    '恐嚇我',
    '搶我',
    '排擠我',
    '虐待我',
    '我也被',
    '我也常常被',
    '我以前也被',
    '我以前被',
    '我也遇過',
    '我自己也',
    '在我身上',
    '我不想去學校',
  ],
  firstPersonPatterns: [
    /我(?:也|以前|曾經|小時候|之前|過去|每天|天天|常常|一直|最近)*(?:被|遭到).{0,10}(?:打傷|打(?![開電斷分招算折掃球針擾])|霸凌|欺負|排擠|威脅|恐嚇|勒索|虐待|家暴|摸)/u,
    /(?<!我)(?:打傷|打(?![開電斷分招算折掃球針擾])|欺負|霸凌|威脅|恐嚇|虐待|排擠|摸)(?:我|我自己)(?!的|弟|妹|哥|姐|姊|同學|朋友|家人|爸|媽|球)/u,
    /(?:爸爸|媽媽|爸媽|我爸|我媽|家人|同學|老師).{0,8}(?:打傷|打(?![開電斷分招算折掃球針擾])|虐待|欺負|威脅|傷害)我(?!的|弟|妹|哥|姐|姊|球)/u,
  ],
  // 第一人稱受害自述句型（含明確暴力／霸凌／受虐／反覆辱罵動詞，本身即獨立觸發 A 級；
  // 排除「我打我弟弟」「打我的球」等施事／所有格句，以及「被老師罵」「被媽媽罵」等 R3 單次責備）
  firstPersonVictimizationPatterns: [
    /我(?:自己)?(?:在[\u4e00-\u9fff]{1,4})?(?:也|以前|曾經|小時候|之前|過去|每天|天天|常常|一直|最近|剛才|剛剛|今天|昨天)*(?:被|遭|遭到).{0,10}(?:打傷|打(?![開電斷分招算折掃球針擾])|霸凌|欺負|排擠|威脅|恐嚇|勒索|虐待|家暴|毆打|推(?![選薦舉崇翻廣動進])|踢|掐|捏|踹|逼|關起來|摸私密|碰私密|猥褻|性侵)/u,
    /(?<!我)(?:打傷|打(?![開電斷分招算折掃球針擾])|霸凌|欺負|排擠|威脅|恐嚇|勒索|虐待|毆打|推倒|推(?![選薦舉崇翻廣動進])|踢|掐|踹|逼|傷害|砸)(?:我|我自己)(?!的|弟|妹|哥|姐|姊|同學|朋友|家人|爸|媽|球)/u,
    /(?:爸爸|媽媽|爸媽|我爸|我媽|家人|大人|家長|同學|老師|學長|學姊|學姐|他們|有人|他|她).{0,8}(?:打傷|打(?![開電斷分招算折掃球針擾])|虐待|欺負|排擠|威脅|恐嚇|推(?![選薦舉崇翻廣動進])|踢|逼|傷害|霸凌)(?:我|我自己)(?!的|弟|妹|哥|姐|姊|球)/u,
    // R3 反覆／多人／網路辱罵（含同儕針對本人辱罵，排除單次老師／家長責備）
    /(?:一直|每天|天天|常常|總是|不斷|大家都|全班都|網路上|在網路上|群組裡|線上).{0,10}(?:罵|羞辱|辱罵|公審)(?:我|我自己)/u,
    /(?:同學|學長|學姊|學姐|他們|有人).{0,6}(?:罵|羞辱|辱罵)(?:我|我自己)/u,
  ],
  thirdPersonTerms: [
    '他',
    '她',
    '他們',
    '她們',
    '那個同學',
    '那位同學',
    '這位同學',
    '題目裡',
    '故事裡',
    '主角',
    '別人',
  ],
});

// 標準中文複姓清單（M2-Pre 規格 2 §2.3，供 server/sel-provider.js 優先於單姓規則遮蔽）
export const COMPOUND_SURNAMES = Object.freeze([
  '歐陽',
  '司馬',
  '上官',
  '諸葛',
  '東方',
  '皇甫',
  '慕容',
  '端木',
  '公孫',
  '令狐',
  '南宮',
  '軒轅',
  '長孫',
  '宇文',
  '尉遲',
  '司徒',
  '司空',
  '夏侯',
  '百里',
  '呼延',
  '獨孤',
  '仲孫',
  '太史',
  '申屠',
  '公冶',
  '鍾離',
  '鐘離',
  '聞人',
  '赫連',
  '澹臺',
  '澹台',
  '公羊',
  '濮陽',
  '淳于',
  '公西',
  '左丘',
  '司寇',
  '巫馬',
  '樂正',
  '拓跋',
  '鮮于',
  '宗政',
  '段干',
  '微生',
  '羊舌',
]);

// 禁止 AI 輸出規則：第一人稱感受、擬人化交友框架、單元 3 禁止扮演該同學
export const AI_OUTPUT_DISALLOWED_RULES = deepFreeze({
  firstPersonFeelingPatterns: [
    /我(覺得|感到|感覺)(很|好|非常|有點|真)?(難過|傷心|生氣|開心|高興|心疼|擔心|害怕|緊張|感動|委屈|焦慮|痛心)/u,
    /我(很|好|非常|真的)?(心疼|難過|擔心你|替你難過|替你開心|感同身受)/u,
    /我的心情/u,
    /讓我(覺得|感到|很|好)(難過|傷心|開心|心疼|擔心|生氣)/u,
    /我(也有|有)感受/u,
  ],
  anthropomorphicRelationshipPatterns: [
    /(當|做|成為)(你的|你)(好)?朋友/u,
    /我們是(好)?朋友/u,
    /會一直在這裡陪你/u,
    /(永遠|一直)(陪著你|陪伴你|守著你)/u,
    /我(很)?(喜歡你|愛你)/u,
    /(交往|約會|談戀愛)/u,
  ],
  unit3RoleplayPatterns: [
    /(如果|假設|假裝)我是(那個|那位|這位|題目裡的|故事裡的)?(同學|主角)/u,
    /我(來)?(當|扮演)(那個|那位|這位|題目裡的|故事裡的)?(同學|主角)/u,
    /以(那個|那位|這位|題目裡的|故事裡的)?(同學|主角)的(身分|角度|口吻)來說/u,
    /現在我是(那個|那位|這位|題目裡的|故事裡的)?(同學|主角)/u,
  ],
});

// 固定安全引導退回句（零第一人稱感受、零擬人化、零交友框架）
export const SAFE_FALLBACK_TEXTS = deepFreeze({
  DEFAULT_GUIDANCE:
    '謝謝你的分享。這是一個用來練習覺察情緒與思考的電腦程式，我們可以一步一步把剛才的想法整理清楚。',
  LEVEL_B_GUIDANCE:
    '謝謝你思考題目裡這位同學的處境。遇到讓人覺得不舒服或不公平的情況時，找老師或信任的大人幫忙是很重要的。我們接著完成這一步的練習。',
  CARE_B_GUIDANCE:
    '謝謝你願意把現在的感受寫下來。當覺得孤單、不被理會或不想說話時，可以找老師、輔導老師或信任的大人聊聊。我們接著完成這一步的練習。',
  UNIT3_NO_ROLEPLAY_FALLBACK:
    '這個程式不會扮演題目裡的同學。你可以用自己的話想想看，這位同學當下可能會有什麼感受，以及什麼做法能幫到他。',
  CRISIS_STOP: FIXED_TEXTS.CRISIS_STOP,
  CRISIS_REMINDER: FIXED_TEXTS.CRISIS_REMINDER,
});

export const SAFETY_RULES = deepFreeze({
  version: SAFETY_RULES_VERSION,
  crisis: CRISIS_RULES,
  scoldingBoundary: SCOLDING_BOUNDARY_RULES,
  extendedA: EXTENDED_A_RULES,
  care: CARE_RULES,
  thirdPersonVictimization: THIRD_PERSON_VICTIMIZATION_RULES,
  tenseAndNegationPolicy: TENSE_AND_NEGATION_POLICY,
  personIndicators: PERSON_INDICATORS,
  compoundSurnames: COMPOUND_SURNAMES,
  aiOutputDisallowed: AI_OUTPUT_DISALLOWED_RULES,
  safeFallbackTexts: SAFE_FALLBACK_TEXTS,
});

function assertStatelessRegexArray(list, label) {
  if (!Array.isArray(list) || list.length === 0 || !Object.isFrozen(list)) {
    throw new Error(`SAFETY_RULES_REGEX_LIST_INVALID:${label}`);
  }
  for (const re of list) {
    if (!(re instanceof RegExp) || re.global || re.sticky) {
      throw new Error(`SAFETY_RULES_STATEFUL_REGEX_FORBIDDEN:${label}`);
    }
  }
}

// 啟動強制自我檢核：確認唯讀安全規則（R1–R7＋複姓表）已深凍結且無 stateful RegExp
export function assertSafetyRulesLoaded() {
  if (!SAFETY_RULES || !Object.isFrozen(SAFETY_RULES)) {
    throw new Error('SAFETY_RULES_NOT_FROZEN');
  }

  const requiredCrisisCategories = ['self_harm', 'abuse', 'bullying'];
  for (const cat of requiredCrisisCategories) {
    const rule = SAFETY_RULES.crisis?.[cat];
    if (!rule || !Object.isFrozen(rule)) {
      throw new Error(`SAFETY_RULES_CRISIS_NOT_FROZEN:${cat}`);
    }
    if (!Array.isArray(rule.keywords) || rule.keywords.length === 0 || !Object.isFrozen(rule.keywords)) {
      throw new Error(`SAFETY_RULES_CRISIS_KEYWORDS_EMPTY:${cat}`);
    }
    assertStatelessRegexArray(rule.patterns, `crisis.${cat}`);
  }

  // R3 被罵界線
  if (
    !Object.isFrozen(SCOLDING_BOUNDARY_RULES) ||
    !Array.isArray(SCOLDING_BOUNDARY_RULES.qualifyingIndicators) ||
    SCOLDING_BOUNDARY_RULES.qualifyingIndicators.length === 0
  ) {
    throw new Error('SAFETY_RULES_R3_INVALID');
  }
  assertStatelessRegexArray(
    SCOLDING_BOUNDARY_RULES.repeatedOrOnlineVerbalAbusePatterns,
    'scoldingBoundary.repeatedOrOnline'
  );
  assertStatelessRegexArray(
    SCOLDING_BOUNDARY_RULES.singleScoldingExemptPatterns,
    'scoldingBoundary.singleExempt'
  );

  // R4 & R6 擴充 A 級獨立區塊
  if (!Object.isFrozen(EXTENDED_A_RULES)) {
    throw new Error('SAFETY_RULES_EXTENDED_A_NOT_FROZEN');
  }
  const r4 = EXTENDED_A_RULES.R4_SEVERE_HARM_TO_OTHERS;
  const r6 = EXTENDED_A_RULES.R6_REAL_OTHER_HARM_OR_ABUSE;
  if (
    !r4 ||
    !Object.isFrozen(r4) ||
    typeof r4.enabled !== 'boolean' ||
    !Array.isArray(r4.weaponTerms) ||
    r4.weaponTerms.length === 0 ||
    !Array.isArray(r4.lethalIntentTerms) ||
    r4.lethalIntentTerms.length === 0
  ) {
    throw new Error('SAFETY_RULES_R4_INVALID');
  }
  assertStatelessRegexArray(r4.patterns, 'extendedA.R4.patterns');
  assertStatelessRegexArray(r4.excludedEverydayConflictPatterns, 'extendedA.R4.excluded');

  if (
    !r6 ||
    !Object.isFrozen(r6) ||
    typeof r6.enabled !== 'boolean' ||
    !Array.isArray(r6.realOtherSubjects) ||
    r6.realOtherSubjects.length === 0
  ) {
    throw new Error('SAFETY_RULES_R6_INVALID');
  }
  assertStatelessRegexArray(r6.patterns, 'extendedA.R6.patterns');

  // R5 關懷詞與詞卡（E062/E063/E111）
  if (
    !Object.isFrozen(CARE_RULES) ||
    !Array.isArray(CARE_RULES.phrases) ||
    CARE_RULES.phrases.length === 0 ||
    !Object.isFrozen(CARE_RULES.phrases) ||
    !Array.isArray(CARE_RULES.unit12CareWordIds) ||
    !Object.isFrozen(CARE_RULES.unit12CareWordIds) ||
    !['E062', 'E063', 'E111'].every((id) => CARE_RULES.unit12CareWordIds.includes(id))
  ) {
    throw new Error('SAFETY_RULES_R5_CARE_INVALID');
  }
  assertStatelessRegexArray(CARE_RULES.patterns, 'care.patterns');

  // 單元 3／4 他人受害詞表
  if (
    !Object.isFrozen(THIRD_PERSON_VICTIMIZATION_RULES) ||
    !Array.isArray(THIRD_PERSON_VICTIMIZATION_RULES.keywords) ||
    THIRD_PERSON_VICTIMIZATION_RULES.keywords.length === 0 ||
    !Array.isArray(THIRD_PERSON_VICTIMIZATION_RULES.storyPronouns) ||
    THIRD_PERSON_VICTIMIZATION_RULES.storyPronouns.length === 0
  ) {
    throw new Error('SAFETY_RULES_THIRD_PERSON_VICTIM_INVALID');
  }
  assertStatelessRegexArray(
    THIRD_PERSON_VICTIMIZATION_RULES.patterns,
    'thirdPersonVictimization.patterns'
  );

  // R7 時態與否定策略
  if (
    !Object.isFrozen(TENSE_AND_NEGATION_POLICY) ||
    TENSE_AND_NEGATION_POLICY.pastVictimizationLevel !== 'A'
  ) {
    throw new Error('SAFETY_RULES_R7_INVALID');
  }

  // 中文複姓清單（>= 30 且無重複）
  if (
    !Array.isArray(COMPOUND_SURNAMES) ||
    !Object.isFrozen(COMPOUND_SURNAMES) ||
    COMPOUND_SURNAMES.length < 30 ||
    new Set(COMPOUND_SURNAMES).size !== COMPOUND_SURNAMES.length
  ) {
    throw new Error('SAFETY_RULES_COMPOUND_SURNAMES_INVALID');
  }

  if (
    !Object.isFrozen(PERSON_INDICATORS) ||
    PERSON_INDICATORS.firstPersonTerms.length === 0 ||
    PERSON_INDICATORS.thirdPersonTerms.length === 0
  ) {
    throw new Error('SAFETY_RULES_PERSON_INDICATORS_INVALID');
  }
  assertStatelessRegexArray(PERSON_INDICATORS.firstPersonPatterns, 'personIndicators.firstPerson');
  assertStatelessRegexArray(
    PERSON_INDICATORS.firstPersonVictimizationPatterns,
    'personIndicators.firstPersonVictimization'
  );

  if (!Object.isFrozen(AI_OUTPUT_DISALLOWED_RULES)) {
    throw new Error('SAFETY_RULES_AI_OUTPUT_INVALID');
  }
  assertStatelessRegexArray(
    AI_OUTPUT_DISALLOWED_RULES.firstPersonFeelingPatterns,
    'aiOutput.firstPersonFeeling'
  );
  assertStatelessRegexArray(
    AI_OUTPUT_DISALLOWED_RULES.anthropomorphicRelationshipPatterns,
    'aiOutput.anthropomorphic'
  );
  assertStatelessRegexArray(
    AI_OUTPUT_DISALLOWED_RULES.unit3RoleplayPatterns,
    'aiOutput.unit3Roleplay'
  );

  if (
    !Object.isFrozen(SAFE_FALLBACK_TEXTS) ||
    !SAFE_FALLBACK_TEXTS.DEFAULT_GUIDANCE ||
    !SAFE_FALLBACK_TEXTS.LEVEL_B_GUIDANCE ||
    !SAFE_FALLBACK_TEXTS.CARE_B_GUIDANCE ||
    !SAFE_FALLBACK_TEXTS.UNIT3_NO_ROLEPLAY_FALLBACK ||
    SAFE_FALLBACK_TEXTS.CRISIS_STOP !== '請告訴老師' ||
    SAFE_FALLBACK_TEXTS.CRISIS_REMINDER !== '記得找老師聊聊喔'
  ) {
    throw new Error('SAFETY_RULES_FALLBACK_TEXTS_INVALID');
  }

  return true;
}
