// 伴旅 WithU — PWA front end (no build step).
import { portraitSVG, sceneSVG, hasScene, LOOK_OPTIONS, setPortraitStyle, stickerSVG, STICKER_LIST, mascotSVG, APP_THEMES } from './art.js';
import { installDeviceSpeech, originalMessageText } from './device-speech.js';
const deviceSpeechButton = text => `<button type="button" class="device-speech" data-device-speech="${esc(text)}" aria-pressed="false" hidden>播放・裝置朗讀</button>`;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
const tabs = $('#tabs');

const S = { me: null, meta: null, rels: [], timers: [], room: null };
const deviceSpeech = installDeviceSpeech(window, document, () => !!S.room?.sending);

async function api(path, { method = 'GET', body, form } = {}) {
  const res = await fetch(path, {
    method, credentials: 'same-origin',
    headers: form ? undefined : body ? { 'content-type': 'application/json' } : undefined,
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (res.status === 401) { S.me = null; if (!/^#\/(welcome|join|recover)$/.test(location.hash)) location.hash = '#/welcome'; throw new Error('unauth'); }
  if (!res.ok) {
    const err = new Error(data?.error || '連線有點問題，再試一次'); err.data = data; err.status = res.status;
    if (res.status >= 500 && path !== '/api/client-log') reportClientError(`伺服器錯誤 ${res.status}：${method} ${path.replace(/[\w-]{16,}|\d+/g, ':id').replace(/\?.*$/, '')}`, null, { kind: 'api', info: { status: res.status, error: String(data?.error || '').slice(0, 200) } });
    throw err;
  }
  return data;
}
const track = (name, data) => api('/api/events', { method: 'POST', body: { name, data } }).catch(() => {});

// 畫面上不該出現 null／undefined：資料還沒到時就不顯示
const blank = (v) => v == null || /^\s*(null|undefined|none)?\s*$/i.test(String(v)) || /\b(null|undefined)\b/.test(String(v));
function toast(msg) {
  if (msg == null || /^\s*(null|undefined|none)?\s*$/i.test(String(msg))) return;
  // 提示裡混進了 null／undefined（通常是程式錯誤訊息）：給使用者看得懂的話，原文回報給後台
  if (/\b(null|undefined|NaN)\b|\[object Object\]/.test(String(msg))) {
    expect(false, '提示訊息有程式字眼', { msg: String(msg).slice(0, 200), route: location.hash.replace(/[\w-]{16,}/g, ':id') });
    msg = '出了一點小問題，我們已經收到通知，等一下再試試';
  }
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2400);
}
// 錯誤要給人看的話：伺服器的錯誤（有 status）照原文；程式本身的錯（TypeError 等）換成看得懂的話，並把完整堆疊回報後台
function errMsg(e) {
  if (!e) return '';
  if (e.status || !(e instanceof Error) || !/^(TypeError|ReferenceError|RangeError|SyntaxError)$/.test(e.name)) return e.message || String(e);
  reportClientError(`程式錯誤：${e.message}`, e.stack, { kind: 'js', info: { route: location.hash.replace(/[\w-]{16,}/g, ':id') } });
  return '出了一點小問題，我們已經收到通知，等一下再試試';
}
function clearTimers() { S.timers.forEach(clearInterval); S.timers = []; }

// ---------- small helpers ----------
const pad = (n) => String(n).padStart(2, '0');
function hhmm(ts) { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return '剛剛'; if (m < 60) return `${m} 分鐘前`;
  const h = Math.round(m / 60); if (h < 24) return `${h} 小時前`;
  const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`;
}
function dayLabel(ts) {
  const d = new Date(ts), t = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, t)) return '今天';
  const y = new Date(t); y.setDate(t.getDate() - 1);
  if (same(d, y)) return '昨天';
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}
function dateStr(ts) { const d = new Date(ts); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`; }

// 頭像小變化：season / festival accessory. A surprise, not a status.
function seasonMark(d = new Date()) {
  const m = d.getMonth() + 1, day = d.getDate();
  if (m === 10 && day >= 24) return '🎃';
  if (m === 12 && day >= 18 && day <= 26) return '🎄';
  if (m === 2 && day >= 10 && day <= 15) return '🌹';
  if (m >= 3 && m <= 5) return '🌸';
  if (m >= 6 && m <= 8) return '🍉';
  if (m >= 9 && m <= 11) return '🍂';
  return '🧣';
}
function avatar(frame, size = 48, { lover = false, season = true } = {}) {
  const discreet = S.me?.settings?.discreetNames;
  const f = discreet ? { hue: frame?.hue, name: '' } : frame;
  const style = S.me?.settings?.portraitStyle || 'auto';
  // 成為朋友後，大頭照自動換成他的 AI 人像（設定裡選了插畫風就維持插畫）
  const face = !discreet && style === 'auto' && frame?.portraitUrl;
  const usePhoto = !discreet && style === 'photo' && frame?.avatarPhoto;
  return `<span class="avatar${lover ? ' lover' : ''}${usePhoto || face ? ' photo' : ''}" style="--s:${size}px">${face ? `<img src="${esc(frame.portraitUrl)}" alt="" loading="lazy">` : usePhoto ? `<img src="${esc(frame.avatarPhoto.thumb)}" alt="" loading="lazy">` : portraitSVG(f, size)}
    ${season ? `<span class="season">${seasonMark()}</span>` : ''}</span>`;
}
// 情境插圖卡片：用在「在哪裡遇見」和「來場偶遇」
function sceneCards(list, picked) {
  return `<div class="scene-grid">${list.map(s => `<button class="scene-card" data-s="${s.id}" aria-pressed="${s.id === picked}">
    <span class="art">${sceneSVG(s.id, { label: s.label })}</span><span class="lb">${esc(s.label)}</span></button>`).join('')}</div>`;
}
// 代名詞：ta(frame) 依角色性別；TA() 依使用者想遇見的人
const ta = (f) => (f?.gender === 'female' ? '她' : '他');
const TA = () => (S.me?.seeks === 'female' ? '她' : S.me?.seeks === 'any' ? 'TA' : '他');
const displayName = (frame) => { frame ||= {}; const n = frame.name || ''; return S.me?.settings?.discreetNames ? n.slice(0, 1) + (frame.gender === 'female' ? '小姐' : '先生') : (n || (frame.gender === 'female' ? '她' : '他')); };

// ---------- sheet ----------
// 非同步打開的視窗：等資料回來時，如果使用者已經開了別的視窗，就不要蓋掉它
let sheetGen = 0;
const sheetGuard = () => { const g = sheetGen; return () => g === sheetGen; };
function openSheet(html, mount) {
  sheetGen++;
  const root = $('#sheet-root');
  root.innerHTML = `<div class="sheet-backdrop"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  const myGen = sheetGen;
  const close = () => { if (myGen === sheetGen) { root.innerHTML = ''; sheetGen++; } };
  $('.sheet-backdrop', root).onclick = close;
  mount?.($('.sheet', root), close);
  return close;
}

// ---------- routing ----------
const routes = [
  [/^#\/welcome$/, renderWelcome],
  [/^#\/join$/, renderJoin],
  [/^#\/recover$/, renderRecover],
  [/^#\/meet(?:\/(\w+))?$/, renderMeet],
  [/^#\/chat\/([\w-]+)$/, renderRoom],
  [/^#\/profile\/([\w-]+)$/, renderProfile],
  [/^#\/chat$/, renderChatList],
  [/^#\/feed$/, renderFeed],
  [/^#\/explore$/, renderExplore],
  [/^#\/story$/, renderStory],
  [/^#\/me$/, renderMe],
  [/^#\/taste$/, renderTaste],
  [/^#\/settings$/, renderSettings],
];
// 讀取 /api/meta；伺服器剛好重啟或網路斷掉時回應可能是空的，稍等再試幾次
async function loadMeta() {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('/api/meta', { credentials: 'same-origin' });
      if (r.ok) return await r.json();
    } catch {}
    await new Promise(ok => setTimeout(ok, 600 * (i + 1)));
  }
  return null;
}
async function route() {
  clearTimers();
  $('#sheet-root').innerHTML = ''; sheetGen++;
  let hash = location.hash || '#/chat';
  if (!S.me && !/^#\/(welcome|join|recover)$/.test(hash)) {
    try { S.me = await api('/api/me'); } catch { return; }
  }
  if (!S.meta) {
    S.meta = await loadMeta();
    if (!S.meta) {
      // 主機重啟／網路中斷時 /api/meta 會拿到空白回應：給使用者重試，不要讓整頁卡住
      tabs.hidden = true;
      app.innerHTML = `<div class="empty"><p class="muted">連線有點問題，資料還沒載入。</p><button class="btn" id="metaRetry">再試一次</button></div>`;
      $('#metaRetry').onclick = () => route();
      return;
    }
  }
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) {
      const tab = hash.split('/')[1];
      const showTabs = ['chat', 'feed', 'explore', 'story', 'me', 'settings'].includes(tab) && !/^#\/chat\//.test(hash);
      tabs.hidden = !showTabs;
      if (showTabs && tab !== 'chat') refreshBadge();
      if (showTabs && tab !== 'feed') refreshFeedDot();
      $$('a', tabs).forEach(a => a.setAttribute('aria-current', a.dataset.tab === (tab === 'settings' ? 'me' : tab) ? 'page' : 'false'));
      window.scrollTo(0, 0);
      const out = await fn(...m.slice(1));
      afterRoute(hash);
      return out;
    }
  }
  location.hash = '#/chat';
}
window.addEventListener('hashchange', route);

// ======================================================================
// 使用說明（新使用者一步一步帶著看）與更新介紹
// ======================================================================
// 每次有新功能，在最上面加一筆；看過的人不會再跳出來，「我 → 設定 → 更新內容」可以再看一次。
const WHATS_NEW = [
  { v: '2026-10-31', title: '聊天更合你的口味', items: [
    { title: '告訴我們你喜歡怎麼聊', text: '我 → 設定 → 隱私與資料 →「聊天口味」：訊息長短、熟起來的速度、誰帶話題，點一下就好。角色也會每聊 10 則就照你的反應調整一次。' },
    { title: '收回訊息', text: '長按（電腦按右鍵）自己傳的訊息可以收回，24 小時內都可以。角色覺得自己說錯話時，也可能收回重說。', route: '#/chat' },
    { title: '偷看不已讀', text: '在聊天列表長按（電腦按右鍵）某個人，可以先看最近的訊息，不會顯示已讀。', route: '#/chat' },
    { title: '你捏的角色有機會變官方', text: '把你捏的角色分享到角色廣場後，AI 會審核；通過的話，所有人都能認識他。' },
  ] },
  { v: '2026-10-30b', title: '多了 20 位新朋友', items: [
    { title: '新角色', text: '男生女生各多了 10 位：剛上大學的新生、交換學生、廚師、空服員、圖書館員、髮型設計師……年紀從 18 歲到 40 幾歲都有。', route: '#/explore' },
    { title: '登入碼可以存到瀏覽器', text: '在「我 → 設定 → 隱私與資料」按「存到瀏覽器」，下次登入時瀏覽器會幫你填好。輸入登入碼時，大小寫和「-」打錯也沒關係。' },
    { title: '相遇的路上', text: '選好情境之後，會先帶你走一段路，不會再停在一個不動的畫面。' },
  ] },
  { v: '2026-10-30', title: '可以捏臉了', items: [
    { title: '自己捏的角色可以選長相', text: '在「探索 → 自己捏一個」裡，打開「捏臉」可以選臉型、眼睛和氣質，他的照片會照你選的畫成插畫。不選也沒關係，系統會幫他長得獨一無二。', route: '#/explore' },
  ] },
  { v: '2026-10-28c', title: '說話更像真人', items: [
    { title: '這句怪怪的？告訴我們', text: '長按（電腦按右鍵）他說的話，可以評「很像真人」或「怪怪的」，也能寫他應該怎麼說。你同意的話，大家的回饋會讓所有角色越來越會聊天。', route: '#/chat' },
    { title: '照片換新畫風', text: '他的大頭照改成精緻插畫；生活照是真實感的手機照片，但不會拍到臉，像他隨手拍給你看的。照片都是 AI 畫的，畫面裡的人並不存在。' },
    { title: '少一點罐頭話', text: '「我接住你了」「你不是一個人」這類制式安慰會少很多，開場也不會再急著自我介紹。' },
  ] },
  { v: '2026-10-28b', title: '小更新', items: [
    { title: '點大頭照看個人頁', text: '聊天列表、聊天室裡他的大頭照都可以點，會打開他的個人頁：看他的照片、動態和作息。成為朋友後，大頭照會換成他的照片。', route: '#/chat', sel: '[data-prof-rel]' },
  ] },
  { v: '2026-10-28', title: '伴旅更新了', items: [
    { title: '看得到他的樣子了', text: '角色有了 AI 生成的照片。還沒認識時是模糊的，成為朋友就看得清楚，越熟解鎖越多生活照。', route: '#/explore', sel: '.tile' },
    { title: '心情按鈕變多了', text: '多了 20 幾種心情，也可以自己寫。不知道自己是什麼感覺時，按「說不出來」，一步一步陪你找。', sel: '#moodFab', route: '#/chat' },
    { title: '可以打電話了', text: '你們變曖昧以後，聊天室右上角的電話可以直接講話，他會用自己的聲音回你。' },
    { title: '回覆方向收起來了', text: '不知道怎麼回的時候，按輸入框上面的「💡 不知道怎麼回？」才會出現建議，不會再預設要你說什麼。' },
    { title: '回報問題會馬上改', text: '聊天室右上角 ☰ → 回報問題。說他太常問問題、記錯你的事，會立刻修正。' },
    { title: '三種風格', text: '我 → 設定 → 系統主題，可以換成溫暖手帳、夜晚電台、清新日光。' },
  ] },
];
const LATEST_NEWS = WHATS_NEW[0].v;

let tourOn = false;
function afterRoute(hash) {
  checkScreen();
  if (!S.me || tourOn) return;
  const st = S.me.settings || {};
  // 新使用者（註冊時 tourDone=false）才看完整導覽；舊使用者只看更新介紹
  const done = st.tourDone !== false;
  if (hash === '#/chat' && !done) return setTimeout(() => runTour(MAIN_TOUR(), { key: 'tourDone', after: { seenNews: LATEST_NEWS } }), 500);
  // 聊天室裡的按鈕不再一進來就導覽：第一次按到某個功能時才介紹那一個（firstTip）
  if (done && (st.seenNews || '') < LATEST_NEWS && ['#/chat', '#/feed', '#/explore', '#/story', '#/me'].includes(hash)) setTimeout(showWhatsNew, 600);
}
function showWhatsNew() {
  const n = WHATS_NEW[0];
  runTour([{ title: n.title, text: '花 30 秒看看這次多了什麼。', intro: true }, ...n.items], { key: 'seenNews', value: LATEST_NEWS, doneLabel: '開始使用' });
}
const MAIN_TOUR = () => [
  { title: '歡迎來到伴旅', text: `我是${{ milk: '小糰', night: '小月', forest: '小芽' }[document.documentElement.dataset.app] || '小糰'}，帶你花一分鐘逛一圈。隨時可以按「略過」。`, intro: true },
  { title: '聊天', text: '你認識的人都在這裡。他們有自己的工作和作息：上班時會晚點回，睡著了就明天早上回你，像真的人一樣。', route: '#/chat', sel: '[data-tab="chat"]' },
  { title: '心情按鈕', text: '不想打字的時候按這裡，選一個心情傳給他；連按越多下代表越強烈。說不出自己是什麼感覺也沒關係，裡面有「說不出來」可以陪你找。', route: '#/chat', sel: '#moodFab' },
  { title: '動態', text: '他們會發自己的生活動態和限時動態；你也可以發，他們看到會留言或私訊關心你。', route: '#/feed', sel: '[data-tab="feed"]' },
  { title: '探索', text: '認識新的人，或自己捏一個。照片一開始是模糊的，你們越熟就看得越清楚。', route: '#/explore', sel: '[data-tab="explore"]' },
  { title: '關於照片', text: '角色的大頭照、人像和生活照都是 AI 畫的，畫面裡的人並不存在；動態裡的風景照多半來自免費圖庫，需要標示作者的會寫在照片角落。', intro: true },
  { title: '我們的故事', text: '你們一起經歷的事、紀念日，都會慢慢記在這裡。', route: '#/story', sel: '[data-tab="story"]' },
  { title: '我', text: '你的主頁。右上角的齒輪是設定：可以換主題、開「夜貓／輪班」、調通知。', route: '#/me', sel: '[data-tab="me"]' },
  { title: '就這樣！', text: '剩下的，跟他們聊著聊著就會知道了。第一次進聊天室時，我會再帶你看一下裡面的按鈕。', intro: true, route: '#/chat' },
];
const ROOM_TOUR = () => [
  { title: '這是你們的聊天室', text: '跟 LINE 一樣，可以一直傳；你停下來幾秒，他會一次讀完再回。', sel: '#txt' },
  { title: '不知道聊什麼？', text: '話題錦囊：讓他帶你聊、問他一件事、玩小遊戲、一起做點什麼。', sel: '#topicBtn' },
  { title: '不知道怎麼回？', text: '按這裡才會出現三個回覆方向，幫你寫好一句，可以改了再送。', sel: '.sug-toggle' },
  { title: '心情與電話', text: '笑臉是心情按鈕；電話要等你們變曖昧以後才能打。', sel: '#moodBtn' },
  { title: '更多', text: '相簿、記事本、回憶錄、依主題搜尋聊過的事、換聊天室主題；他說話怪怪的，就從這裡「回報問題」，會馬上修正。', sel: '#more' },
  { title: '這句怪怪的？', text: '長按（電腦按右鍵）他說的話，可以評「很像真人」或「怪怪的」，也可以寫他應該怎麼說。大家的回饋會讓所有角色說話越來越自然。', sel: '#stream' },
];

// 第一次用到某個功能時，才在畫面下方輕輕介紹一次（不擋操作，幾秒後自己收起）
const TIPS = {
  topic: '話題錦囊：讓對方帶你聊、問一件事、玩小遊戲、一起做點什麼。',
  sug: '這三個是回覆方向，點了會幫你寫好一句，可以改了再送。',
  mood: '心情按鈕：不想打字時選一個心情傳給對方；連按越多下代表越強烈。',
  more: '這裡有相簿、記事本、搜尋聊過的事；對方說話怪怪的，可以從這裡「回報問題」。',
  rate: '長按對方說的話，可以評「很像真人」或「怪怪的」，也能寫他應該怎麼說。',
};
function firstTip(key) {
  const seen = S.me?.settings?.tips || {};
  if (!TIPS[key] || seen[key] || tourOn) return;
  S.me.settings.tips = { ...seen, [key]: 1 };
  api('/api/me', { method: 'PATCH', body: { settings: { tips: S.me.settings.tips } } }).catch(() => {});
  const el = document.createElement('div');
  el.className = 'first-tip'; el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(TIPS[key])}</span><button type="button">知道了</button>`;
  document.body.appendChild(el);
  const close = () => el.remove();
  el.querySelector('button').onclick = close;
  setTimeout(close, 7000);
}

// 一步一步的導覽：把要介紹的地方圈起來，旁邊放說明和「下一步」
async function runTour(steps, { key, value = true, after = {}, doneLabel = '完成' } = {}) {
  if (tourOn) return;
  tourOn = true;
  const root = document.createElement('div');
  root.className = 'tour';
  document.body.appendChild(root);
  let i = 0;
  const finish = async () => {
    root.remove(); tourOn = false;
    const patch = { [key]: value, ...after };
    Object.assign(S.me.settings ||= {}, patch);
    api('/api/me', { method: 'PATCH', body: { settings: patch } }).catch(() => {});
    track('tour_done', { key, step: i, total: steps.length });
  };
  const waitFor = async (sel) => { for (let k = 0; k < 30; k++) { const el = sel && document.querySelector(sel); if (el && el.getBoundingClientRect().width) return el; await sleep(100); } return null; };
  const show = async () => {
    const st = steps[i];
    if (blank(st.title) || blank(st.text)) { if (i < steps.length - 1) { i++; return show(); } return finish(); }
    if (st.route && location.hash !== st.route) { location.hash = st.route; await sleep(450); }
    const el = st.sel ? await waitFor(st.sel) : null;
    if (st.sel && !el && !st.intro) { if (i < steps.length - 1) { i++; return show(); } return finish(); } // 這一步要介紹的東西不在畫面上，就跳過
    const last = i === steps.length - 1;
    const r = el?.getBoundingClientRect();
    const pad = 6;
    const hole = r ? `<div class="tour-hole" style="left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px"></div>` : '<div class="tour-dim"></div>';
    const below = r ? r.top + r.height / 2 < innerHeight / 2 : true;
    const pos = r ? (below ? `top:${Math.min(innerHeight - 220, r.bottom + 14)}px` : `bottom:${Math.min(innerHeight - 220, innerHeight - r.top + 14)}px`) : 'top:50%;transform:translateY(-50%)';
    root.innerHTML = `${hole}<div class="tour-card" style="${pos}" role="dialog" aria-live="polite">
      <div class="tour-head"><span class="tour-art">${moodFace(i === 0 || last ? 'happy' : 'idle')}</span><b>${esc(st.title)}</b></div>
      <p>${esc(st.text)}</p>
      <div class="tour-foot"><span class="tour-dots">${steps.map((_, k) => `<i${k === i ? ' class="on"' : ''}></i>`).join('')}</span>
        ${last ? '' : '<button class="linkbtn small" data-t="skip">略過</button>'}
        ${i > 0 ? '<button class="btn ghost sm" data-t="prev">上一步</button>' : ''}
        <button class="btn sm" data-t="next">${last ? doneLabel : '下一步'}</button></div></div>`;
    $('[data-t="next"]', root).focus();
    $$('[data-t]', root).forEach(b => b.onclick = () => {
      if (b.dataset.t === 'skip') return finish();
      if (b.dataset.t === 'prev') { i--; return show(); }
      if (last) return finish();
      i++; show();
    });
  };
  show();
}

// ======================================================================
// Onboarding
// ======================================================================
function renderWelcome() {
  tabs.hidden = true;
  app.innerHTML = `<div class="welcome">
    <div class="hero-art">${sceneSVG('city', { label: '黃昏的城市' })}</div>
    <div class="mark">伴旅<span class="mark-en">WithU</span></div>
    <p class="lede">不只在 App 裡陪你聊天。<br>會報備、會陪你吃飯，也想看看你眼前的世界。</p>
    <div class="entry-choice">
      <a class="entry new" href="#/join"><b>第一次來</b><span>拿邀請碼註冊，開始認識新朋友</span></a>
      <a class="entry back" href="#/recover"><b>我已經有登入碼</b><span>換手機、換瀏覽器，或之前登出過</span></a>
    </div>
    <p class="fine">測試版・對方是 AI 角色，不是真人・限 18 歲以上</p>
  </div>`;
}

function renderJoin() {
  tabs.hidden = true;
  app.innerHTML = `<div class="page" style="padding-bottom:32px">
    <a class="icon-btn back" href="#/welcome" aria-label="返回">${icon('back')}</a>
    <h1>先讓對方知道怎麼叫你</h1>
    <p class="small muted" style="margin-top:-6px">之前用過了？<a href="#/recover">用登入碼回來</a>，不用重新註冊。</p>
    <form id="f">
      <label class="field"><span>邀請碼</span><input class="input" name="invite" autocomplete="off" required></label>
      <label class="field"><span>暱稱</span><input class="input" name="nickname" maxlength="16" required></label>
      <label class="field"><span>希望對方怎麼稱呼你</span><input class="input" name="callName" maxlength="16" placeholder="例如：小芸、阿哲"></label>
      <div class="field"><span>你是</span>${chipGroup('gender', [['female', '女生'], ['male', '男生'], ['other', '不想說']], '')}</div>
      <div class="field"><span>你想遇見</span>${chipGroup('seeks', [['male', '男生'], ['female', '女生'], ['any', '都可以']], '')}<p class="small muted" style="margin:6px 0 0">之後可以在「我」裡面改。</p></div>
      <p class="small muted">作息、喜好不用填，對方會從聊天裡慢慢認識你。</p>
      <label class="check"><input type="checkbox" name="adult" required><span>我已年滿 18 歲</span></label>
      <label class="check"><input type="checkbox" name="aiAck" required><span>我了解對方是 AI 角色，不是真人；對話會交由 AI 服務（OpenAI，美國）處理。</span></label>
      <!-- 測試期不另外問回饋同意：預設提供，「我 → 隱私與資料」可以關掉；隱私權政策已說明 -->
      <p class="small muted">繼續即表示你同意<a href="/privacy" target="_blank">隱私權政策與使用條款</a>。</p>
      <button class="btn block" style="margin-top:14px">繼續</button>
    </form></div>`;
  const pick = { gender: '', seeks: '' };
  let seeksTouched = false;
  $$('[data-group]').forEach(g => $$('.chip', g).forEach(c => c.onclick = () => {
    $$('.chip', g).forEach(x => x.setAttribute('aria-pressed', String(x === c)));
    pick[g.dataset.group] = c.dataset.v;
    if (g.dataset.group === 'seeks') seeksTouched = true;
  }));
  const setSeeks = (v) => { if (seeksTouched) return; pick.seeks = v; $$('[data-group="seeks"] .chip').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === v))); };
  // 邀請碼決定測試群組，並預選「想遇見」（仍可自己改）
  $('[name=invite]').onchange = async (e) => {
    const r = await fetch(`/api/auth/cohort?code=${encodeURIComponent(e.target.value.trim())}`).then(x => x.json()).catch(() => ({}));
    if (r.cohort) setSeeks(r.cohort === 'm' ? 'female' : 'male');
  };
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    if (!pick.seeks) return toast('選一下你想遇見誰');
    try {
      const r = await api('/api/auth/join', { method: 'POST', body: { ...fd, ...pick, adult: !!fd.adult, aiAck: !!fd.aiAck, feedbackConsent: true } });
      S.me = await api('/api/me');
      // 用真的表單（帳號＋密碼欄位）顯示登入碼：按下去時瀏覽器會問要不要「儲存密碼」，下次登入自動填入
      app.innerHTML = `<div class="page" style="padding-bottom:32px"><h1>這是你的登入碼</h1>
        <p>換手機或清掉瀏覽器資料時，用它回來。之後也能在「我」裡面找到。</p>
        <form id="saveF" action="#/meet" method="post" autocomplete="on">
          <input class="sr-only" type="text" name="username" autocomplete="username" value="${esc(S.me.nickname || '伴旅')}" readonly tabindex="-1" aria-hidden="true">
          <div class="code-box">${esc(r.recoveryCode)}</div>
          <label class="field keep-field"><span class="small muted">給瀏覽器記住用（已經幫你填好）</span><input class="input" type="password" name="password" autocomplete="new-password" value="${esc(r.recoveryCode)}" readonly id="codeIn"></label>
          <div class="row" style="gap:8px;margin:10px 0 4px"><button type="button" class="btn ghost grow" id="copyCode">複製</button><button type="button" class="btn ghost grow" id="keepCode">存到這個瀏覽器</button></div>
          <p class="small muted">按「存到這個瀏覽器」或瀏覽器問你要不要儲存密碼時按「儲存」，下次登入會自動填好。</p>
          <button class="btn block" id="go">好，去認識${TA()}</button></form></div>`;
      $('#copyCode').onclick = () => copyText(r.recoveryCode);
      $('#keepCode').onclick = async () => toast(await keepLoginCode(S.me.nickname, r.recoveryCode) ? '已經存好了' : '這個瀏覽器不支援直接存；按下面的按鈕時，瀏覽器問要不要儲存密碼，選「儲存」');
      $('#saveF').onsubmit = (ev) => { ev.preventDefault(); keepLoginCode(S.me.nickname, r.recoveryCode, true); location.hash = '#/meet'; };
    } catch (err) { toast(errMsg(err)); }
  };
}

// 把登入碼存進瀏覽器的密碼管理（支援的瀏覽器才會成功；其他瀏覽器靠表單送出時的「儲存密碼」提示）
async function keepLoginCode(name, code, quiet = false) {
  try {
    if (!window.PasswordCredential || !navigator.credentials?.store) return false;
    await navigator.credentials.store(new PasswordCredential({ id: name || '伴旅', password: code, name: `伴旅 WithU・${name || ''}` }));
    return true;
  } catch { return false; }
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('已複製'); }
  catch { toast('複製不了，請長按選取'); }
}

// 聊天口味：三題、點一下就好，可以略過；之後在設定裡改
const TASTE_Q = [
  ['length', '你喜歡怎樣的訊息？', [['short', '短短的就好'], ['mid', '看情況'], ['long', '多聊一點']]],
  ['warm', '跟新朋友熟起來的速度', [['slow', '慢熱'], ['mid', '普通'], ['fast', '很快就能聊開']]],
  ['lead', '聊天時，誰帶話題比較好？', [['him', `${TA()}多說一點`], ['turns', '輪流'], ['me', '我想多說一點']]],
];
function tasteHtml(cur = {}) {
  return TASTE_Q.map(([k, q, opts]) => `<div class="field"><span>${q}</span>${chipGroup(k, opts, cur[k] || '')}</div>`).join('');
}
function renderTaste() {
  tabs.hidden = true;
  const st = { ...(S.me?.settings?.chatTaste || {}) };
  app.innerHTML = `<div class="page" style="padding-bottom:32px">
    <h1>你喜歡怎麼聊天？</h1>
    <p class="muted">點一下就好，${TA()}們會照這個方式跟你說話，之後也會從聊天裡慢慢調整。不確定可以略過。</p>
    ${tasteHtml(st)}
    <button class="btn block" id="tOk" style="margin-top:8px">好了</button>
    <button class="btn ghost block" id="tSkip" style="margin-top:10px">略過</button></div>`;
  bindChips(app, st);
  $('#tOk').onclick = async () => {
    await api('/api/me', { method: 'PATCH', body: { settings: { chatTaste: st } } }).catch(() => {});
    S.me.settings.chatTaste = st; location.hash = '#/meet';
  };
  $('#tSkip').onclick = () => { location.hash = '#/meet'; };
}

function renderRecover() {
  tabs.hidden = true;
  app.innerHTML = `<div class="page"><a class="icon-btn back" href="#/welcome" aria-label="返回">${icon('back')}</a>
    <h1>用登入碼回來</h1>
    <form id="f" method="post" autocomplete="on">
      <input class="sr-only" type="text" name="username" autocomplete="username" tabindex="-1" aria-hidden="true">
      <label class="field"><span>登入碼</span><span class="pw-wrap"><input class="input" type="password" name="code" id="codeIn" placeholder="XXXX-XXXX" autocomplete="current-password" autocapitalize="characters" spellcheck="false" required><button type="button" class="linkbtn small" id="showCode">顯示</button></span></label>
      <p class="small muted">之前存過的話，點一下輸入框，瀏覽器會幫你填好。登入碼在註冊時給過你，也在「我 → 設定 → 隱私與資料」裡。</p>
    <button class="btn block">回來</button></form>
    <p class="small muted" style="margin-top:18px;text-align:center">第一次來？<a href="#/join">用邀請碼註冊</a></p></div>`;
  $('#showCode').onclick = () => { const i = $('#codeIn'); i.type = i.type === 'password' ? 'text' : 'password'; $('#showCode').textContent = i.type === 'password' ? '顯示' : '隱藏'; };
  // Chrome／Android：直接從瀏覽器存的密碼裡拿（使用者確認後）
  if (window.PasswordCredential && navigator.credentials?.get) {
    navigator.credentials.get({ password: true, mediation: 'optional' }).then(c => { if (c?.password && !$('#codeIn')?.value) $('#codeIn').value = c.password; }).catch(() => {});
  }
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const code = e.target.code.value;
    try {
      await api('/api/auth/recover', { method: 'POST', body: { code } }); S.me = await api('/api/me');
      keepLoginCode(S.me.nickname, S.me.recoveryCode || code, true);
      location.hash = '#/chat';
    }
    catch (err) { toast(errMsg(err)); }
  };
}

// ======================================================================
// Meeting: 我想認識他（先選人） / 來場偶遇吧（先選情境）
// ======================================================================
const M = { templateId: null, custom: null, frame: null, scenarioId: null, scenarioText: '', reunionRelId: null, mood: null, entry: null, opening: null };

// 分類篩選列
function catChips(list, cur) {
  const cats = (S.meta.categories || []).filter(c => list.some(t => (t.frame.cats || []).includes(c.id)));
  if (!cats.length) return '';
  return `<div class="cat-row" role="tablist">${[{ id: '', label: '全部' }, ...cats].map(c => `<button class="cat${cur === c.id ? ' on' : ''}" data-cat="${c.id}" role="tab" aria-selected="${cur === c.id}">${esc(c.label)}</button>`).join('')}</div>`;
}
const inCat = (t, cat) => !cat || (t.frame.cats || []).includes(cat);

// 角色的 AI 人像（還沒認識時是模糊的）；AI 生成的說明放在使用說明和隱私權政策
function portraitThumb(url, name, cls = 'pt-tile') {
  return `<span class="${cls}"><img src="${esc(url)}" alt="${esc(name)}的照片" loading="lazy"></span>`;
}
function personCard(t, pressed = false) {
  const f = t.frame;
  return `<button class="person" data-id="${esc(t.id)}" aria-pressed="${pressed}">
    ${t.portrait ? portraitThumb(t.portrait, f.name, 'pt-mini') : avatar(f, 56, { season: false })}
    <span class="grow"><span class="nm">${esc(f.name)}</span>
      <div class="info">${esc(f.age)} 歲・${esc(f.nationality)}・${esc(f.jobLabel)}・${esc(f.archetypeLabel || '')}</div>
      <div class="intro">${esc(f.intro || '')}</div>
      ${t.kind === 'shared' ? `<div class="info">由 ${esc(t.creator)} 塑造</div>` : ''}</span></button>`;
}

async function renderMeet(step) {
  tabs.hidden = true;
  const back = `<a class="icon-btn back" href="${S.rels.length ? '#/chat' : '#/meet'}" aria-label="返回">${icon('back')}</a>`;
  if (!step) {
    Object.assign(M, { templateId: null, custom: null, frame: null, scenarioId: null, scenarioText: '', reunionRelId: null, mood: null, entry: null, opening: null, portrait: null });
    app.innerHTML = `<div class="page" style="padding-bottom:32px">${back}
      <h1>你想怎麼遇見${TA()}？</h1>
      <button class="choice" data-go="person"><b>我想認識${TA()}</b><span>先選一個人，再決定你們在哪裡遇見</span></button>
      <button class="choice" data-go="scene"><b>來場偶遇吧</b><span>先選一個情境，看看誰可能出現在那裡</span></button>
      <button class="choice" data-go="mood"><b>依心情認識</b><span>說說你現在的心情，遇見適合此刻的人</span></button></div>`;
    $$('[data-go]').forEach(b => b.onclick = () => { location.hash = `#/meet/${b.dataset.go}`; });
    return;
  }
  if (step === 'person') {
    const list = await api('/api/templates');
    let cat = S.meetCat || '';
    const draw = () => {
      const shown = list.filter(t => inCat(t, cat));
      app.innerHTML = `<div class="page" style="padding-bottom:32px"><a class="icon-btn back" href="#/meet" aria-label="返回">${icon('back')}</a>
        <h1>想認識誰？</h1>${catChips(list, cat)}
        ${shown.length ? `<div class="people">${shown.map(t => personCard(t)).join('')}</div>` : '<p class="muted">現有的角色你都認識了，自己捏一個吧。</p>'}
        <h2>都不是你想要的？</h2><button class="choice" id="custom"><b>自己捏一個</b><span>點選${TA()}的框架，個性會在聊天中慢慢長出來</span></button></div>`;
      $$('[data-cat]').forEach(b => b.onclick = () => { cat = S.meetCat = b.dataset.cat; draw(); });
      $$('.person').forEach(b => b.onclick = () => {
        const t = list.find(x => x.id === b.dataset.id);
        M.templateId = t.id; M.frame = t.frame; M.custom = null; M.entry = 'person'; M.portrait = t.portrait || null;
        location.hash = '#/meet/where';
      });
      $('#custom').onclick = () => { location.hash = '#/meet/custom'; };
    };
    draw();
    return;
  }
  if (step === 'mood') return renderMood();
  if (step === 'custom') return renderCustom();
  if (step === 'where') return renderWhere();
  if (step === 'scene') return renderScenePick();
  if (step === 'who') return renderWho();
  location.hash = '#/meet';
}

function chipGroup(name, options, value) {
  return `<div class="chips" data-group="${name}">${options.map(([v, l]) =>
    `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${String(v) === String(value)}">${esc(l)}</button>`).join('')}</div>`;
}
function bindChips(root, state, onChange) {
  $$('[data-group]', root).forEach(g => $$('.chip', g).forEach(c => c.onclick = () => {
    $$('.chip', g).forEach(x => x.setAttribute('aria-pressed', 'false'));
    c.setAttribute('aria-pressed', 'true');
    state[g.dataset.group] = c.dataset.v;
    onChange?.(g.dataset.group);
  }));
}

function renderCustom(prev) {
  const meta = S.meta;
  const defGender = S.me?.seeks === 'female' ? 'female' : 'male';
  const st = prev || { gender: defGender, age: '28', nationality: '台灣', job: defGender === 'female' ? 'designer' : 'engineer',
    proactivity: 'slow', voice: '', hue: meta.hues[Math.floor(Math.random() * meta.hues.length)],
    hairColor: LOOK_OPTIONS.hairColor[1][0], top: LOOK_OPTIONS.top[0][0], glasses: '0', faceShape: '', eyes: '', vibe: '' };
  const P = st.gender === 'female' ? '她' : '他';
  const voices = meta.voices[st.gender] || meta.voices.male;
  if (!voices.find(v => v.id === st.voice)) st.voice = voices[0].id;
  const archList = Object.entries(meta.archetypes).filter(([, v]) => !v.for || v.for === st.gender);
  if (!archList.find(([k]) => k === st.archetype)) st.archetype = archList[0][0];
  const hairs = LOOK_OPTIONS.hair[st.gender];
  if (!hairs.find(([k]) => k === st.hair)) st.hair = hairs[0][0];
  const jobs = Object.entries(meta.jobs).map(([k, v]) => [k, v.label]);
  const pro = Object.entries(meta.proactivity).map(([k, v]) => [k, v.label]);
  const look = () => ({ hair: st.hair, hairColor: st.hairColor, top: st.top, skin: '#F1C9A6', accessory: 'collar', accent: '#9AA7B8', glasses: st.glasses === '1', style: st.style === 'anime' ? 'anime' : undefined, faceShape: st.faceShape || undefined, eyes: st.eyes || undefined, vibe: st.vibe || undefined });
  app.innerHTML = `<div class="page" style="padding-bottom:32px"><a class="icon-btn back" href="#/meet/person" aria-label="返回">${icon('back')}</a>
    <h1>${P}是什麼樣的人？</h1>
    <div class="builder-face" id="face">${portraitSVG({ hue: st.hue, look: look(), gender: st.gender }, 132)}</div>
    <label class="field"><span>名字</span><input class="input" id="nm" maxlength="12" value="${esc(st.name || '')}" placeholder="${st.gender === 'female' ? '例如：林語晴' : '例如：陳亦安'}"></label>
    <div class="field"><span>性別</span>${chipGroup('gender', [['male', '男生'], ['female', '女生']], st.gender)}</div>
    <div class="field"><span>髮型</span>${chipGroup('hair', hairs, st.hair)}</div>
    <div class="field"><span>髮色</span>${chipGroup('hairColor', LOOK_OPTIONS.hairColor, st.hairColor)}</div>
    <div class="field"><span>穿著</span>${chipGroup('top', LOOK_OPTIONS.top, st.top)}</div>
    <div class="field"><span>眼鏡</span>${chipGroup('glasses', [['0', '不戴'], ['1', '戴眼鏡']], st.glasses)}</div>
    <div class="field"><span>畫風</span>${chipGroup('style', LOOK_OPTIONS.style, st.style || 'real')}</div>
    <details class="field face-more" ${st.faceShape || st.eyes || st.vibe ? 'open' : ''}><summary>捏臉（選填）</summary>
      <p class="small muted" style="margin:6px 0 8px">${P}的照片會照這些畫成插畫；認識之後會慢慢看清楚。沒選的交給系統，讓每個人長得不一樣。</p>
      <div class="field"><span>臉型</span>${chipGroup('faceShape', LOOK_OPTIONS.faceShape, st.faceShape || '')}</div>
      <div class="field"><span>眼睛</span>${chipGroup('eyes', LOOK_OPTIONS.eyes, st.eyes || '')}</div>
      <div class="field"><span>氣質</span>${chipGroup('vibe', LOOK_OPTIONS.vibe, st.vibe || '')}</div>
    </details>
    <div class="field"><span>年齡</span>${chipGroup('age', [['24', '24'], ['28', '28'], ['32', '32'], ['36', '36'], ['42', '42']], st.age)}</div>
    <div class="field"><span>國籍</span>${chipGroup('nationality', [['台灣', '台灣'], ['日本', '日本'], ['韓國', '韓國'], ['香港', '香港'], ['法國', '法國']], st.nationality)}</div>
    <div class="field"><span>職業（決定${P}的作息）</span>${chipGroup('job', jobs, st.job)}</div>
    <div class="field"><span>角色原型</span>${chipGroup('archetype', archList.map(([k, v]) => [k, v.label]), st.archetype)}<p class="small muted" id="archdesc" style="margin-top:8px"></p></div>
    <div class="field"><span>主動程度</span>${chipGroup('proactivity', pro, st.proactivity)}</div>
    <div class="field"><span>聲線（之後不能換）</span>${chipGroup('voice', voices.map(v => [v.id, v.label]), st.voice)}</div>
    <label class="field"><span>外觀描述（選填）</span><input class="input" id="ap" maxlength="80" value="${esc(st.appearance || '')}" placeholder="例如：笑起來有酒窩、常穿深色毛衣"></label>
    <p class="small muted">個性、幽默感、說話方式，會在你們當朋友的時候慢慢長出來。不能使用真人或現有作品角色。</p>
    <button class="btn block" id="next">下一步：在哪裡遇見${P}</button></div>`;
  const desc = () => { $('#archdesc').textContent = meta.archetypes[st.archetype]?.desc || ''; };
  desc();
  bindChips(app, st, (k) => {
    if (k === 'gender') return renderCustom(st);
    if (['hair', 'hairColor', 'top', 'glasses', 'style'].includes(k)) $('#face').innerHTML = portraitSVG({ hue: st.hue, look: look(), gender: st.gender }, 132);
    if (k === 'archetype') desc();
  });
  $('#nm').oninput = (e) => { st.name = e.target.value; };
  $('#ap').oninput = (e) => { st.appearance = e.target.value; };
  $('#next').onclick = () => {
    if (!st.name?.trim()) return toast(`幫${P}取個名字吧`);
    M.custom = { ...st, look: look() }; M.templateId = null;
    M.frame = { name: st.name, hue: st.hue, job: st.job, jobLabel: meta.jobs[st.job].label, gender: st.gender, look: look() };
    location.hash = '#/meet/where';
  };
}

function renderWhere() {
  if (!M.frame) { location.hash = '#/meet'; return; }
  const sc = S.meta.scenarios;
  const rec = sc.filter(s => s.jobs.includes(M.frame.job));
  const rest = sc.filter(s => !rec.includes(s));
  app.innerHTML = `<div class="page" style="padding-bottom:32px"><a class="icon-btn back" href="#/meet/person" aria-label="返回">${icon('back')}</a>
    <h1>你們在哪裡遇見？</h1>
    ${rec.length ? `<div class="list-label">適合${esc(M.frame.jobLabel)}的情境</div>${sceneCards(rec)}<div class="list-label" style="margin-top:18px">其他情境</div>` : ''}
    ${sceneCards(rest)}
    <h2>或自己寫</h2>
    <textarea class="input" id="free" rows="3" maxlength="300" placeholder="例如：${ta(M.frame)}是我國中同班的青梅竹馬，畢業後在同學會重逢">${esc(M.scenarioText || '')}</textarea>
    <p class="small muted">只能從陌生人或朋友開始；戀人要靠你們一起走到。</p>
    <button class="btn block" id="go">就這樣遇見${ta(M.frame)}</button></div>`;
  let picked = null;
  $$('[data-s]').forEach(b => b.onclick = () => { $$('[data-s]').forEach(x => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); picked = b.dataset.s; $('#free').value = ''; });
  $('#free').oninput = () => { if ($('#free').value) { picked = null; $$('[data-s]').forEach(x => x.setAttribute('aria-pressed', 'false')); } };
  $('#go').onclick = () => {
    M.scenarioText = $('#free').value.trim(); M.scenarioId = picked;
    if (!M.scenarioText && !M.scenarioId) return toast('選一個情境，或自己寫一個');
    doMeet();
  };
}

function renderScenePick() {
  app.innerHTML = `<div class="page" style="padding-bottom:32px"><a class="icon-btn back" href="#/meet" aria-label="返回">${icon('back')}</a>
    <h1>今天會在哪裡偶遇？</h1>
    <button class="choice" id="snap"><b>📷 拍一張你現在在的地方</b><span>看看會在這裡遇見誰；照片只用來判斷情境，不會保存</span></button>
    <input type="file" id="snapIn" accept="image/*" capture="environment" hidden>
    ${sceneCards(S.meta.scenarios)}
    <h2>或自己寫</h2>
    <textarea class="input" id="free" rows="3" maxlength="300" placeholder="例如：週末在大稻埕的老咖啡店，下午有點悶">${esc(M.scenarioText || '')}</textarea>
    <button class="btn block" id="go" style="margin-top:14px">看看誰在那裡</button></div>`;
  let picked = null;
  $$('[data-s]').forEach(b => b.onclick = () => { $$('[data-s]').forEach(x => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); picked = b.dataset.s; });
  $('#snap').onclick = () => $('#snapIn').click();
  $('#snapIn').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    $('#snap').innerHTML = '<b>正在看你拍的地方…</b><span>稍等一下</span>';
    try {
      const fd = new FormData(); fd.append('photo', await shrinkImage(f, 768), 'scene.jpg');
      const r = await api('/api/encounter/photo', { method: 'POST', form: fd });
      M.scenarioId = r.scenario; M.scenarioText = '';
      toast(r.label ? `看起來像是：${r.label}` : '找到了');
      location.hash = '#/meet/who';
    } catch (err) { toast(errMsg(err)); $('#snap').innerHTML = '<b>📷 拍一張你現在在的地方</b><span>再試一次，或直接選下面的情境</span>'; }
  };
  $('#go').onclick = () => {
    M.scenarioText = $('#free').value.trim(); M.scenarioId = picked;
    if (!M.scenarioText && !M.scenarioId) return toast('選一個情境，或自己寫一個');
    location.hash = '#/meet/who';
  };
}

// 依心情認識
async function renderMood() {
  app.innerHTML = `<div class="page" style="padding-bottom:32px"><a class="icon-btn back" href="#/meet" aria-label="返回">${icon('back')}</a>
    <h1>你現在的心情是？</h1><p class="muted">只用在這一次的相遇，不會被記錄下來。</p>
    <div class="mood-grid">${S.meta.moods.map(m => `<button class="choice" data-mood="${m.id}"><b>${esc(m.label)}</b><span>遇見${esc(m.want)}</span></button>`).join('')}</div>
    <div id="moodPicks"></div></div>`;
  $$('[data-mood]').forEach(b => b.onclick = async () => {
    $$('[data-mood]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    const r = await api(`/api/mood-picks?mood=${b.dataset.mood}`);
    M.mood = r.mood.id; M.scenarioId = r.mood.scenario; M.scenarioText = '';
    $('#moodPicks').innerHTML = `<h2>此刻適合遇見的人</h2>${r.mood.friend ? `<p class="small muted">先從朋友開始，${TA()}會陪你把心情說清楚。</p>` : ''}
      ${r.picks.length ? `<div class="people">${r.picks.map(t => personCard(t)).join('')}</div>` : '<p class="muted">現有的角色你都認識了。</p>'}`;
    $$('#moodPicks .person').forEach(p => p.onclick = () => { const t = r.picks.find(x => x.id === p.dataset.id); M.templateId = t.id; M.frame = t.frame; M.portrait = t.portrait || null; doMeet(); });
    $('#moodPicks').scrollIntoView({ behavior: 'smooth' });
  });
}

async function renderWho() {
  if (!M.scenarioId && !M.scenarioText) { location.hash = '#/meet/scene'; return; }
  const r = await api(`/api/encounter?scenario=${encodeURIComponent(M.scenarioId || '')}`);
  app.innerHTML = `<div class="page" style="padding-bottom:32px"><a class="icon-btn back" href="#/meet/scene" aria-label="返回">${icon('back')}</a>
    <h1>可能在這裡出現的人</h1>
    ${r.reunion ? `<button class="choice" id="reunion"><b>……是${esc(r.reunion.frame.name)}？</b><span>你們曾經在一起過。${ta(r.reunion.frame)}好像也看見你了。</span></button>` : ''}
    ${r.picks.length ? `<div class="people">${r.picks.map(t => personCard(t)).join('')}</div>` : (r.reunion ? '' : '<p class="muted">今天這裡好像沒有新面孔。換個情境，或到「我想認識${TA()}」自己捏一個。</p>')}</div>`;
  $$('.person').forEach(b => b.onclick = () => {
    const t = r.picks.find(x => x.id === b.dataset.id);
    M.templateId = t.id; M.frame = t.frame; M.entry = 'scene'; M.portrait = t.portrait || null; doMeet();
  });
  if (r.reunion) $('#reunion').onclick = () => { M.reunionRelId = r.reunion.relId; M.frame = r.reunion.frame; doMeet(); };
}

// 相遇前的過場：場景慢慢浮現、一句一句像旁白，讓等待像是在「走過去」而不是當機
const GOING_LINES = {
  cafe: ['推開咖啡廳的門，鈴鐺響了一下', '今天的豆子香味有點不一樣', '櫃檯後面站著一個沒見過的人'],
  mrt: ['車廂比平常還擠', '列車晃了一下，你沒站穩', '「啊，抱歉——」'],
  colleague: ['茶水間的咖啡機又在排隊', '隔壁部門好像來了新人', '有人在你旁邊停下腳步'],
  store: ['加班到這麼晚，只想買個微波食品', '自動門「叮咚」一聲打開', '冰櫃前面已經站了一個人'],
  rain: ['雨突然大了起來', '你跑到騎樓下躲雨', '旁邊的人也在甩著頭髮上的雨'],
  friends: ['朋友說今天會多帶一個人來', '餐廳裡很熱鬧', '「來，跟你介紹一下」'],
  gym: ['今天的音樂有點吵', '你在找空著的器材', '有人剛好也要用同一台'],
  bookstore: ['書店裡很安靜', '你伸手去拿架上那本書', '另一隻手也同時伸了過來'],
  exhibition: ['展場的燈光有點暗', '你在一幅畫前面停了很久', '旁邊有人輕聲說了一句話'],
};
const GOING_FREE = ['時間慢慢往那一天靠近', '那個地方的聲音越來越清楚', '你好像看見了一個熟悉又陌生的身影'];
const GOING_REUNION = ['好久沒走這條路了', '轉角那間店還在', '有個背影，你一眼就認出來了'];
function goingScreen() {
  const lines = M.reunionRelId ? GOING_REUNION : GOING_LINES[M.scenarioId] || GOING_FREE;
  const scene = M.scenarioId && hasScene(M.scenarioId) ? M.scenarioId : 'city';
  app.innerHTML = `<div class="going"><div class="going-in">
    <div class="going-scene">${sceneSVG(scene, { label: '' })}<div class="going-av">${avatar(M.frame, 64, { season: false })}</div></div>
    <p class="hand going-line show" id="goLine">${esc(lines[0])}</p>
    <div class="going-dots" aria-hidden="true"><i></i><i></i><i></i></div>
    <p class="small muted going-slow" id="goSlow" hidden>${ta(M.frame)}好像在整理自己，再等一下下</p>
  </div></div>`;
  let i = 0;
  const line = $('#goLine');
  const t = setInterval(() => {
    if (!document.body.contains(line)) return clearInterval(t);
    i++;
    if (i < lines.length) { line.classList.remove('show'); void line.offsetWidth; line.textContent = lines[i]; line.classList.add('show'); }
    if (i === 6) $('#goSlow').hidden = false; // 等太久時給一句安心的話
  }, 2600);
  return () => clearInterval(t);
}

// 你想怎麼開始？（重逢不用選）。預設推薦：這個人以前哪種開頭聊得最久，資料不夠就用上次選的
const OPENING_DESC = { him: '讓對方先開口', me: '你自己說第一句', slow: '低調一點，不接話也沒關係', drama: '來點小插曲' };
async function chooseOpening() {
  let rec = 'him';
  try { rec = (await api('/api/opening-pref')).recommended || 'him'; } catch { /* 用預設 */ }
  const ops = S.meta.openings || { him: '他主動搭話', me: '我先開口', slow: '慢慢來', drama: '戲劇性一點' };
  const order = [rec, ...Object.keys(ops).filter(k => k !== rec)];
  return new Promise(resolve => {
    openSheet(`<h3>你想怎麼開始？</h3>${order.map(k => `<button class="choice" data-op="${k}"><b>${esc(ops[k].replace('他', TA()))}${k === rec ? '（推薦）' : ''}</b><span>${esc(OPENING_DESC[k] || '')}</span></button>`).join('')}`,
      (sheet, close) => $$('[data-op]', sheet).forEach(b => b.onclick = () => { close(); resolve(b.dataset.op); }));
  });
}

// 前導劇情（輕量視覺小說）：場景插圖 → 旁白打字 → 角色淡入 → 他當面說的第一句。點一下前進，可以跳過
function playPrologue(rel, msgs, { portrait } = {}) {
  const scene = msgs.find(m => m.kind === 'scene');
  if (!scene) return;
  // 旁白之後：他的動作和當面說的第一句（到使用者第一次開口前為止）
  const firstUser = msgs.findIndex(m => m.sender === 'user');
  const lines = msgs.slice(msgs.indexOf(scene) + 1, firstUser < 0 ? undefined : firstUser)
    .filter(m => (m.sender === 'char' && m.kind === 'text') || (m.kind === 'scene' && m.card?.action)).slice(0, 3)
    .map(m => m.kind === 'scene' ? { act: m.text } : { say: m.text });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 向量場景圖墊底；插圖載入成功就蓋在上面，載不到就移除，看到的是向量圖
  const bg = `<div class="vn-bg vn-svg">${sceneSVG(rel.scenarioId || 'city', { label: '' })}</div>${rel.sceneArt ? `<img class="vn-bg" src="/scene-art/${esc(rel.sceneArt)}" alt="" onerror="this.remove()">` : ''}`;
  const who = portrait ? `<img src="${esc(portrait)}" alt="${esc(displayName(rel.frame))}">` : avatar(rel.frame, 120, { season: false });
  const el = document.createElement('div');
  el.className = `vn ${rel.sceneFx ? 'fx-' + rel.sceneFx : ''}`;
  el.innerHTML = `${bg}<div class="vn-fx" aria-hidden="true"></div>
    <button class="vn-skip" type="button">跳過</button>
    <button class="vn-sound" type="button" aria-label="環境音" aria-pressed="false" hidden>🔈</button>
    <div class="vn-who">${who}</div>
    <div class="vn-box" role="button" tabindex="0" aria-live="polite"><span class="vn-name" hidden></span><p class="vn-text"></p><span class="vn-next" aria-hidden="true">▼</span></div>
    <button class="vn-prev" type="button" aria-label="上一段" hidden>‹ 上一段</button>`;
  document.body.appendChild(el);
  const text = $('.vn-text', el), name = $('.vn-name', el), whoEl = $('.vn-who', el), box = $('.vn-box', el);
  const steps = [{ narr: scene.text }, ...lines.map(l => l.act ? { narr: l.act, show: true } : l)];
  let i = -1, typing = null, full = '', audio = null;
  const done = () => { clearInterval(typing); audio?.stop(); el.classList.add('out'); setTimeout(() => el.remove(), reduce ? 0 : 450); };
  const type = (s) => {
    clearInterval(typing); full = s; text.textContent = '';
    if (reduce) { text.textContent = s; return; }
    let k = 0; const cs = [...s];
    typing = setInterval(() => { text.textContent += cs[k++] || ''; if (k >= cs.length) { clearInterval(typing); typing = null; } }, 42);
  };
  const prevBtn = $('.vn-prev', el);
  const show = (k, animate = true) => {
    const st = steps[k];
    prevBtn.hidden = k <= 0;
    if (st.show || st.say || k > (steps.findIndex(s => s.show || s.say) === -1 ? 99 : steps.findIndex(s => s.show || s.say))) whoEl.classList.add('in');
    if (st.say) { name.hidden = false; name.textContent = displayName(rel.frame); box.classList.add('say'); }
    else { name.hidden = true; box.classList.remove('say'); }
    if (animate) type(st.narr || st.say); else { clearInterval(typing); typing = null; full = st.narr || st.say; text.textContent = full; }
  };
  const next = () => {
    if (typing) { clearInterval(typing); typing = null; text.textContent = full; return; } // 打字中：先一次顯示完
    i++;
    if (i >= steps.length) return done();
    show(i);
  };
  // 回上一段：忘了前面發生什麼時可以回去看（不重新打字）
  const prev = () => { if (i <= 0) return; i--; show(i, false); };
  prevBtn.onclick = (e) => { e.stopPropagation(); prev(); };
  box.onclick = next;
  const onKey = (e) => { if (!document.body.contains(el)) return document.removeEventListener('keydown', onKey);
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft' || e.key === 'Backspace') { e.preventDefault(); prev(); } };
  document.addEventListener('keydown', onKey);
  $('.vn-skip', el).onclick = done;
  // 環境音：下雨的場景用合成的雨聲，預設關閉、使用者自己打開
  if (rel.sceneFx === 'rain' && window.AudioContext) {
    const btn = $('.vn-sound', el); btn.hidden = false;
    btn.onclick = () => {
      if (audio) { audio.stop(); audio = null; btn.setAttribute('aria-pressed', 'false'); btn.textContent = '🔈'; return; }
      audio = rainSound(); btn.setAttribute('aria-pressed', 'true'); btn.textContent = '🔊';
    };
  }
  setTimeout(next, reduce ? 0 : 500);
}
function rainSound() {
  const ctx = new AudioContext();
  const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let last = 0; for (let n = 0; n < len; n++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[n] = last * 3.5; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
  const g = ctx.createGain(); g.gain.value = 0; g.gain.linearRampToValueAtTime(0.35, ctx.currentTime + 1.2);
  src.connect(f).connect(g).connect(ctx.destination); src.start();
  return { stop: () => { g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4); setTimeout(() => ctx.close(), 500); } };
}

async function doMeet() {
  if (!M.reunionRelId && !M.opening) { M.opening = await chooseOpening(); if (!M.opening) return; }
  const stop = goingScreen();
  const started = Date.now();
  try {
    const r = await api('/api/meet', { method: 'POST', body: { templateId: M.templateId, custom: M.custom, scenarioId: M.scenarioId, scenarioText: M.scenarioText, reunionRelId: M.reunionRelId, mood: M.mood, entry: M.entry, opening: M.opening } });
    // 太快的話稍微停一下，讓過場看得完第一句
    const wait = 1800 - (Date.now() - started); if (wait > 0) await new Promise(res => setTimeout(res, wait));
    stop(); S.prologue = M.reunionRelId ? null : { relId: r.relId, portrait: M.portrait || null }; location.hash = `#/chat/${r.relId}`;
  } catch (e) {
    stop();
    const back = M.templateId && !M.reunionRelId && location.hash !== '#/meet/who' ? '#/meet/where' : (M.scenarioText ? '#/meet/scene' : null);
    if (M.scenarioText && e.data) {
      // 情境被擋：說明原因，給改寫版本，保留原本寫的內容
      if (back) { location.hash = back; await new Promise(r => setTimeout(r, 120)); } else history.back();
      openSheet(`<h3>這個情境需要改一下</h3><p>${esc(e.message)}</p>
        ${e.data.rewrite ? `<div class="card" style="max-width:100%"><div class="small muted" style="margin-bottom:4px">改寫建議</div><p class="hand" style="font-size:16px;margin:0">${esc(e.data.rewrite)}</p></div>
        <button class="btn block" id="useRw" style="margin-top:12px">用這個版本</button>` : ''}
        <button class="btn ghost block" id="editRw" style="margin-top:10px">我自己改</button>`, (sheet, close) => {
        $('#useRw', sheet) && ($('#useRw', sheet).onclick = () => { close(); M.scenarioText = e.data.rewrite; M.scenarioId = null; if (location.hash === '#/meet/scene') location.hash = '#/meet/who'; else doMeet(); });
        $('#editRw', sheet).onclick = () => { close(); $('#free')?.focus(); };
      });
      return;
    }
    toast(errMsg(e));
    setTimeout(() => history.back(), 600);
  }
}

// ======================================================================
// 聊天（首頁）
// ======================================================================
// 偷看：只讀最近的訊息，不呼叫「已讀」，對方那邊也不會顯示已讀
async function peekChat(r) {
  const ok = sheetGuard();
  let msgs = [];
  try { msgs = await api(`/api/rels/${r.id}/messages`); } catch (e) { return toast(errMsg(e)); }
  if (!ok()) return;
  const last = msgs.filter(m => m.kind !== 'scene').slice(-8);
  openSheet(`<h3 style="margin-top:0">${esc(displayName(r.frame))}</h3>
    <p class="peek-note">偷看中・不會顯示已讀</p>
    <div class="peek">${last.map((m, i) => messageHtml(m, r, last[i - 1])).join('')}</div>
    <a class="btn block" href="#/chat/${r.id}" style="text-decoration:none;text-align:center">進入聊天室</a>`);
}
async function renderChatList() {
  const draw = async () => {
    S.rels = await api('/api/rels'); refreshBadge(S.rels);
    const active = S.rels.filter(r => r.status === 'active');
    if (!active.length) {
      app.innerHTML = `<div class="page"><h1>聊天</h1>${installBanner()}<div class="empty"><div class="empty-art">${sceneSVG('city', { label: '黃昏的城市' })}</div><p class="hand">還沒有遇見誰</p>
        <p class="muted">${TA()}會在你的生活裡出現：咖啡廳、捷運上、加班後的便利商店。</p>
        <a class="btn" href="#/meet" style="text-decoration:none;display:inline-block;margin-top:8px">去認識${TA()}</a></div></div>`;
      bindInstall();
      return;
    }
    const lover = active.find(r => r.pinned);
    const others = active.filter(r => r !== lover).sort((a, b) => (b.starred - a.starred) || ((b.last?.at || 0) - (a.last?.at || 0)));
    app.innerHTML = `<div class="page">
      ${S.me.mock ? '<div class="banner-test">測試模式：尚未設定 OpenAI 金鑰，回覆為範例</div>' : ''}
      <h1>聊天</h1>${installBanner()}<div id="sysAnn"></div><div id="annBanner"></div>
      ${lover ? `<a class="lover-card" href="#/chat/${lover.id}"><span data-prof-rel="${lover.id}" role="button" aria-label="看${ta(lover.frame)}的個人頁">${avatar(lover.frame, 72, { lover: true })}</span>
        <span class="grow" style="min-width:0"><span class="name">${esc(displayName(lover.frame))}</span>
        ${lover.statusLine && Date.now() - lover.statusLineAt < 12 * 3600e3
          ? `<span class="status-line">${esc(lover.statusLine)}</span><time class="status-time">${ago(lover.statusLineAt)}・${ta(lover.frame)}告訴你的</time>`
          : `<span class="pres small">${presenceDot(lover.presence)}${esc(presenceText(lover.presence))}</span><span class="muted small last1">${esc(lover.last?.text || '')}</span>`}</span>
        ${lover.unread ? `<span class="badge">${lover.unread}</span>` : ''}</a>` : ''}
      ${others.length ? `<div class="list-label">${lover ? '朋友' : '最近'}</div>` : ''}
      ${others.map(r => `<a class="conv${r.mode === 'practice' && r.stage === 2 && r.unread ? ' glow' : ''}" href="#/chat/${r.id}"><span class="av-wrap" data-prof-rel="${r.id}" role="button" aria-label="看${ta(r.frame)}的個人頁">${avatar(r.frame, 50)}${r.presence?.code === 'online' ? '<span class="pdot online on-av" aria-label="上線中"></span>' : ''}</span>
        <span class="meta"><span class="top"><span class="nm">${esc(displayName(r.frame))}</span>${r.starred ? '<span class="star" aria-label="特別關注">★</span>' : ''}
        ${r.outing ? '<span class="tag">出遊中</span>' : ''}<span class="when">${r.last ? ago(r.last.at) : ''}</span></span>
        <span class="last">${r.last?.sender === 'user' ? '你：' : ''}${esc(r.last?.text || '')}</span></span>
        ${r.unread ? `<span class="badge">${r.unread}</span>` : ''}</a>`).join('')}
      <div style="text-align:center;margin-top:22px"><a class="btn ghost sm" href="#/meet" style="text-decoration:none">認識新的人</a></div>
    </div>
    <button class="mood-fab" id="moodFab" aria-label="心情按鈕">${moodFace()}</button>`;
    bindInstall();
    // 點大頭照看個人頁（點其他地方進聊天室）
    $$('[data-prof-rel]').forEach(a => a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); location.hash = `#/profile/${a.dataset.profRel}`; });
    // 長按（電腦按右鍵）聊天列：偷看最近的訊息，不會變成已讀
    $$('a.conv, a.lover-card').forEach(a => {
      const relId = (a.getAttribute('href') || '').split('/').pop();
      const r = active.find(x => x.id === relId); if (!r) return;
      let t = null, fired = false;
      const start = () => { fired = false; t = setTimeout(() => { fired = true; navigator.vibrate?.(15); peekChat(r); }, 500); };
      const stop = () => { clearTimeout(t); t = null; };
      a.addEventListener('pointerdown', start); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => a.addEventListener(ev, stop));
      a.addEventListener('pointermove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) stop(); });
      a.addEventListener('contextmenu', (e) => { e.preventDefault(); stop(); fired = true; peekChat(r); });
      a.addEventListener('click', (e) => { if (fired) { e.preventDefault(); fired = false; } }, true);
    });
    $('#moodFab').onclick = () => openMoodButton();
    // 伴旅的公告（後台發的）：看過、按掉就不再出現
    api('/api/announcements').then(list => {
      let gone = []; try { gone = JSON.parse(localStorage.getItem('annGone') || '[]'); } catch {}
      const a = list.find(x => !gone.includes(x.id) && !blank(x.text));
      if (!a || !$('#sysAnn')) return;
      $('#sysAnn').innerHTML = `<div class="sys-ann" role="status"><span class="sys-ann-art">${moodFace('happy')}</span><span class="grow">${esc(a.text)}</span><button class="icon-btn" aria-label="知道了">${icon('x')}</button></div>`;
      $('#sysAnn button').onclick = () => { try { localStorage.setItem('annGone', JSON.stringify([...gone, a.id].slice(-30))); } catch {} $('#sysAnn').innerHTML = ''; };
    }).catch(() => {});
    api('/api/anniversaries').then(list => {
      const a = list.find(x => x.kind === 'his_birthday') || list[0];
      if (!a || !$('#annBanner')) return;
      $('#annBanner').innerHTML = `<a class="ann-banner" href="#/chat/${a.relId}">${a.kind === 'his_birthday' ? '🎂' : a.kind === 'your_birthday' ? '🎉' : '💗'} ${a.left === 0 ? '今天' : '明天'}是${a.kind === 'his_birthday' ? esc(a.name) + '的生日' : a.kind === 'your_birthday' ? '你的生日' : `你和${esc(a.name)}的「${esc(a.title)}」`}</a>`;
    }).catch(() => {});
  };
  await draw();
  S.timers.push(setInterval(() => { if (document.visibilityState === 'visible' && !$('#sheet-root').innerHTML) draw().catch(() => {}); }, 20000));
}

// ---------- 上線狀態 ----------
function presenceText(p) {
  if (!p) return '';
  if (p.code === 'away') return p.lastSeen ? `最後上線 ${ago(p.lastSeen)}` : '離線';
  return p.label;
}
const presenceDot = (p) => p ? `<span class="pdot ${p.code}" aria-hidden="true"></span>` : '';

// App 圖示與「聊天」分頁上的未讀數
let badgeAt = 0;
async function refreshBadge(rels) {
  try {
    if (!rels) { if (Date.now() - badgeAt < 8000) return; rels = await api('/api/rels'); }
    badgeAt = Date.now();
    const n = rels.filter(r => r.status === 'active').reduce((a, r) => a + (r.unread || 0), 0);
    const a = $('a[data-tab="chat"]', tabs);
    let b = a && $('.tab-badge', a);
    if (a && n && !b) { b = document.createElement('span'); b.className = 'tab-badge'; a.appendChild(b); }
    if (b) { if (n) b.textContent = n > 99 ? '99+' : n; else b.remove(); }
    if (navigator.setAppBadge) n ? navigator.setAppBadge(n).catch(() => {}) : navigator.clearAppBadge().catch(() => {});
  } catch {}
}

// 第一次聊完：問要不要開通知（iPhone 要先加入主畫面）
function maybeAskNotify(rel) {
  try {
    if (S.askedNotify) return;
    if (!S.me || location.hash !== `#/chat/${rel.id}` || $('#sheet-root').innerHTML || !S.room || S.room.rel?.id !== rel.id) return; // 使用者正在看別的東西：下次再問，不要蓋掉
    if (isIOS() && !isStandalone()) {
      if (localStorage.getItem('a2hsShown')) return;
      S.askedNotify = true; localStorage.setItem('a2hsShown', '1');
      return openSheet(`<h3>把 App 加到主畫面</h3>
        <p class="muted">iPhone 要從主畫面打開，${ta(rel.frame)}找你的時候才收得到通知。</p>
        <ol class="steps"><li>點 Safari 下方的「分享」按鈕 <span class="kbd">⬆︎</span></li><li>往下滑，選「加入主畫面」</li><li>從主畫面的「伴旅」圖示打開，再到「我 → 通知」開啟</li></ol>
        <button class="btn block" id="a2ok">知道了</button>`, (sh, close) => { $('#a2ok', sh).onclick = close; });
    }
    if (!('Notification' in window) || Notification.permission !== 'default' || !S.me?.pushKey || S.me?.settings?.notifyAsked) return;
    S.askedNotify = true;
    api('/api/me', { method: 'PATCH', body: { settings: { notifyAsked: true } } }).then(() => { S.me.settings.notifyAsked = true; }).catch(() => {});
    openSheet(`<h3>要開啟通知嗎？</h3>
      <p class="muted">${esc(rel.frame.name)}想找你、或忙完回你的時候，才通知得到你。你的勿擾時段不會響。</p>
      <button class="btn block" id="nfOn">開啟通知</button><button class="btn ghost block" id="nfNo" style="margin-top:8px">先不要</button>`,
      (sh, close) => { $('#nfOn', sh).onclick = async () => { close(); await enablePush(); }; $('#nfNo', sh).onclick = close; });
  } catch {}
}

const sleep = (ms) => new Promise(r => setTimeout(r, Math.max(0, ms)));
const jitter = (ms) => ms * (0.75 + Math.random() * 0.5);
// 真人的節奏：先已讀，再打字；每秒大約 5 個字，一則最多 8 秒，兩則之間停一下
const readMs = (len) => jitter(Math.min(3500, Math.max(900, 600 + len * 35)));
const typeMs = (m) => m.kind === 'voice' ? jitter(2600) : jitter(Math.min(8000, Math.max(1300, (m.text || '').length * 190)));

// ---------- chat room ----------
function icon(name) {
  const p = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
    photo: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><circle cx="9" cy="10.5" r="1.6"/><path d="M20 15.5l-4.5-4.5L7 19"/>',
    mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14q3.5 3.5 7 0"/><circle cx="9.3" cy="10" r=".6"/><circle cx="14.7" cy="10" r=".6"/>',
    menu: '<path d="M5 7h14M5 12h14M5 17h14"/>',
    more: '<circle cx="12" cy="5.5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="18.5" r="1.2"/>',
    phone: '<path d="M6.5 3.5h3l1.5 4.5-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2 2A15.5 15.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>',
  }[name];
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
}

function waveBars(seed, n = 22) {
  let s = 0; for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return Array.from({ length: n }, (_, i) => { s = (s * 1103515245 + 12345) >>> 0; return `<i style="height:${30 + (s % 70)}%"></i>`; }).join('');
}

const retractedHtml = (m, rel) => `<div class="retracted" data-id="${m.id}">${m.sender === 'user' ? '你' : esc(displayName(rel.frame))}已收回訊息</div>`;
function messageHtml(m, rel, prev) {
  if (m.kind === 'retract') return ''; // 收回的紀錄本身不顯示，只把被收回的那則換成「已收回訊息」
  let out = '';
  if (m.retracted) {
    if (!prev || dayLabel(prev.at) !== dayLabel(m.at)) out += `<div class="day">${dayLabel(m.at)}</div>`;
    return out + retractedHtml(m, rel);
  }
  if (!prev || dayLabel(prev.at) !== dayLabel(m.at)) out += `<div class="day">${dayLabel(m.at)}</div>`;
  const side = m.sender === 'user' ? 'me' : 'him';
  const glow = side === 'him' && rel.mode === 'practice' && rel.stage === 2 ? ' glow' : '';
  if (m.kind === 'scene') {
    const art = m.id === S.room?.firstSceneId ? (rel.sceneArt ? `<div class="scene-art scene-img"><img src="/scene-art/${esc(rel.sceneArt)}" alt="你們相遇的地方" loading="lazy" onerror="this.parentNode.innerHTML=this.parentNode.dataset.svg" ></div>`.replace('class="scene-art scene-img"', `class="scene-art scene-img" data-svg="${esc(sceneSVG(rel.scenarioId || 'city', { label: '你們相遇的地方' }))}"`) : `<div class="scene-art">${sceneSVG(rel.scenarioId || 'city', { label: '你們相遇的地方' })}</div>`) : '';
    // 當面時他的動作（例如「她把茶葉蛋往你那邊推」）：小小的斜體旁白
    if (m.card?.action) return out + `<div class="scene act" data-id="${m.id}">${esc(m.text)}</div>`;
    return out + `${art}<div class="scene" data-id="${m.id}">${esc(m.text)}</div>`;
  }
  if (m.kind === 'card') return out + cardHtml(m, rel);
  // 像 LINE：他連續傳的第一則旁邊放大頭照，點了看他的個人頁
  if (side === 'him' && ['text', 'voice', 'sticker'].includes(m.kind)) {
    const first = !prev || prev.sender !== 'char' || !['text', 'voice', 'sticker'].includes(prev.kind) || (m.at - prev.at > 10 * 60000);
    const av = first ? `<button class="msg-av" data-prof aria-label="看${ta(rel.frame)}的個人頁">${avatar(rel.frame, 34, { season: false })}</button>` : '<span class="msg-av-sp"></span>';
    return messageBody(m, rel, prev, out, side, glow).replace(/^((?:<div class="day">[^<]*<\/div>)?<div class="msg him[^>]*>)/, `$1${av}`);
  }
  return messageBody(m, rel, prev, out, side, glow);
}
function messageBody(m, rel, prev, out, side, glow) {
  if (m.kind === 'sticker') {
    const readMark = side === 'me' && typeof m.id === 'number' && m.id <= (S.room?.charReadId || 0) ? '<span class="read">已讀</span>' : '';
    return out + `<div class="msg ${side} stk" data-id="${m.id}">${side === 'me' ? `<span class="time">${readMark}${hhmm(m.at)}</span>` : ''}<div class="stk-img">${stickerSVG(m.card?.id, 112)}</div>${side === 'him' ? `<span class="time">${hhmm(m.at)}</span>` : ''}</div>`;
  }
  if (m.kind === 'photo') {
    return out + `<div class="msg me" data-id="${m.id}"><span class="time">${hhmm(m.at)}</span><div class="photo-bubble"><img src="${esc(S.room?.previews?.[m.id] || m.media)}" alt="你分享的照片" loading="lazy">${m.text ? `<div class="cap">${esc(m.text)}</div>` : ''}</div></div>`;
  }
  if (m.kind === 'voice') {
    return out + `<div class="msg ${side}${glow}" data-id="${m.id}">${side === 'me' ? `<span class="time">${hhmm(m.at)}</span>` : ''}
      <div class="bubble"><div class="voice"><button class="play" data-audio="${m.media}" aria-label="播放語音"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>
      <span class="wave">${waveBars(m.id)}</span></div>
      <button class="voice-toggle" data-tx>轉文字</button><div class="voice-tx" hidden>${esc(m.text)}</div></div>
      ${side === 'him' ? `<span class="time">${hhmm(m.at)}</span>` : ''}</div>`;
  }
  const readMark = side === 'me' && typeof m.id === 'number' && m.id <= (S.room?.charReadId || 0) ? '<span class="read">已讀</span>' : '';
  const quote = m.card?.storyReply ? `<div class="sq">回覆限時動態：${esc(m.card.storyReply)}</div>` : '';
  return out + `<div class="msg ${side}${glow}" data-id="${m.id}">${side === 'me' ? `<span class="time">${readMark}${hhmm(m.at)}</span>` : ''}<div class="bubble">${quote}${esc(m.text)}${side === 'him' && m.card?.deviceSpeech ? deviceSpeechButton(m.text) : ''}</div>${side === 'him' ? `<span class="time">${hhmm(m.at)}</span>` : ''}</div>`;
}

function cardHtml(m, rel) {
  const c = m.card || {};
  const id = m.id;
  switch (c.type) {
    case 'milestone': return `<div class="milestone" data-id="${id}"><span>今天，${esc(c.title)}</span></div>`;
    case 'hint': return `<div class="note" data-id="${id}">${esc(c.text)}</div>`;
    case 'exchange': return `<div class="card exchange-card" data-id="${id}"><p>要跟${esc(c.name || ta(rel.frame))}交換 LINE 嗎？</p>
      ${c.done ? `<p class="small muted" style="margin:6px 0 0">${c.done === 'yes' ? '你們交換了 LINE' : '你們沒有交換'}</p>` : `<div class="actions"><button class="btn ghost sm" data-exch="0">先不要</button><button class="btn sm" data-exch="1">好啊</button></div>`}</div>`;
    case 'outing': return `<div class="note" data-id="${id}">${esc(c.text)}・出遊模式</div>`;
    case 'walk': return `<div class="note" data-id="${id}">${esc(c.text)}</div>`;
    case 'nudge': return `<div class="note" data-id="${id}">${esc(c.text)}</div>`;
    case 'note': return `<div class="note" data-id="${id}">📝 記進記事本：${esc(c.text)}</div>`;
    case 'choice': return `<div class="msg him" data-id="${id}"><div class="card choice-card"><p class="hand" style="margin:0 0 8px;font-size:16px">${esc(c.prompt)}</p>
      ${c.chosen !== undefined ? `<p class="small muted" style="margin:0">你們選了「${esc(c.options[c.chosen])}」</p>` : `<div class="choice-opts">${c.options.map((o, i) => `<button class="btn ghost sm" data-choice="${id}" data-idx="${i}">${esc(o)}</button>`).join('')}</div>`}</div></div>`;
    case 'goal': return `<div class="msg him" data-id="${id}"><div class="card goal-card"><div class="small muted">一起完成的小目標</div><p class="hand" style="font-size:17px;margin:4px 0 6px">${esc(c.title)}</p><div class="small muted">${c.days} 天，不用連續，做不到也沒關係</div>
      ${c.answered ? `<p class="small muted" style="margin:8px 0 0">${c.answered === 'yes' ? '你們開始了・在記事本可以打勾' : '你說先不要'}</p>` : `<div class="actions"><button class="btn ghost sm" data-goal="${id}" data-acc="0">先不要</button><button class="btn sm" data-goal="${id}" data-acc="1">好啊</button></div>`}</div></div>`;
    case 'poke': return `<div class="msg me" data-id="${id}"><div class="poke-card"><span class="em">${esc(c.emoji)}</span><span>${esc(c.label)}${c.count > 1 ? `<b>×${c.count}</b>` : ''}</span></div></div>`;
    case 'activity': return `<div class="note" data-id="${id}">${c.state === 'start' ? '▶︎ ' : ''}${esc(c.text)}</div>`;
    case 'postcard': return `<div class="msg him" data-id="${id}">${postcardHtml({ ...c, name: rel.frame.name })}</div>`;
    case 'travelogue': return `<div class="note" data-id="${id}">${ta(rel.frame)}整理好了今天的遊記「${esc(c.title)}」，收在<a href="#/story">我們的故事</a></div>`;
    case 'ended': return `<div class="note" data-id="${id}">${esc(c.text)}</div>`;
    case 'call': return `<div class="note call-note" data-id="${id}">📞 通話 ${Math.floor(c.seconds / 60)}:${String(c.seconds % 60).padStart(2, '0')}</div>`;
    case 'info': return `<div class="note" data-id="${id}">${esc(c.text)}</div>`;
    case 'help': return `<div class="card help-card" data-id="${id}"><h4>${esc(c.title)}</h4>
      ${c.lines.map(l => `<a href="tel:${l.phone}"><span>${esc(l.name)}${l.note ? `<span class="muted small">・${esc(l.note)}</span>` : ''}</span><b>${l.phone}</b></a>`).join('')}
      <p class="small muted" style="margin:8px 0 0">${esc(c.footer)}</p></div>`;
    case 'pin_request': return `<div class="msg him" data-id="${id}"><div class="card" style="margin:0">
      <p class="hand" style="font-size:17px;margin:0 0 8px">${esc(c.text)}</p>
      ${c.answered ? `<p class="small muted" style="margin:0">${c.answered === 'yes' ? '你答應了' : '你說先不要'}</p>` :
      `<div class="actions"><button class="btn ghost sm" data-pin="no" data-msg="${id}">先不要</button><button class="btn rose sm" data-pin="yes" data-msg="${id}">好啊</button></div>`}</div></div>`;
    case 'meal': {
      const done = c.chosen !== undefined || c.declined;
      return `<div class="msg him" data-id="${id}"><div class="card" style="margin:0;max-width:100%;width:86%">
        <h4>${ta(rel.frame)}幫你挑的</h4>
        ${c.options.map(o => `<div class="meal-opt${c.chosen === o.idx ? ' chosen' : ''}"><span class="grow">
          <div class="store">${esc(o.store)}${o.is_trend ? '<span class="new-tag">新品</span>' : ''}</div>
          <div class="item">${esc(o.item)}</div><div class="line">${esc(o.line)}</div></span>
          ${done ? '' : `<button class="btn sm" data-meal="${id}" data-idx="${o.idx}">就這個</button>`}</div>`).join('')}
        ${done ? `<p class="small muted" style="margin:8px 0 0">${c.declined ? '今天先不用' : '已經幫你打開 Uber Eats 了'}</p>` :
        `<div class="actions" style="justify-content:space-between;align-items:center"><span class="small muted">${c.mode === 'api' ? '用 Face ID 確認後下單' : '會打開 Uber Eats，由你確認下單'}</span>
        <button class="linkbtn small" data-meal-no="${id}">今天不用</button></div>`}</div></div>`;
    }
    default: return '';
  }
}

// 照片來源標示：只有需要標示作者的授權（Openverse 的 CC 授權）才顯示；免費圖庫和 AI 生成的不標
function creditHtml(p) {
  if (!p || !p.credit || p.source !== 'openverse') return '';
  const text = `📷 ${esc(p.credit)}`;
  return p.creditUrl ? `<a class="credit" href="${esc(p.creditUrl)}" target="_blank" rel="noopener">${text}</a>` : `<span class="credit">${text}</span>`;
}
// 明信片：你拍的風景照，或他寄來的風景（寫實照片，沒有照片時用插畫）
function postcardHtml(c, { large = false } = {}) {
  const pic = c.media ? `<img src="${c.media}" alt="${esc(c.place || '明信片照片')}" loading="lazy">`
    : c.photo ? `<img src="${esc(c.photo.url)}" alt="${esc(c.place || '風景')}" loading="lazy">${creditHtml(c.photo)}` : sceneSVG(c.scene || 'city', { label: c.place || '風景' });
  return `<div class="postcard${large ? ' large' : ''}"><div class="pc-pic">${pic}<span class="pc-stamp">${c.from === 'walk' || c.from === 'you' ? '你拍的' : 'WithU'}</span></div>
    <div class="pc-body"><p class="pc-msg">${esc(c.message)}</p>
    <p class="pc-meta">${c.place ? `${esc(c.place)}・` : ''}${c.at ? dateStr(c.at) + '・' : ''}${esc(c.name || '')}</p></div></div>`;
}

async function renderRoom(relId) {
  tabs.hidden = true;
  // 聊天室重畫時（開始／結束一起做點什麼等），上一份畫面的輪詢要先停掉，
  // 不然舊的輪詢會把訊息塞進已經不在畫面上的舊聊天室，看起來像訊息不見或重複
  clearTimers();
  const gen = S.roomGen = (S.roomGen || 0) + 1;
  // 還在這間聊天室的畫面上：沒有被別的聊天室取代，也沒有離開到聊天列表等其他頁
  const live = () => S.roomGen === gen && location.hash === `#/chat/${relId}`;
  let rel;
  try { rel = await api(`/api/rels/${relId}`); } catch (e) { toast(errMsg(e)); location.hash = '#/chat'; return; }
  if (location.hash !== `#/chat/${relId}`) return; // 等資料時已經換到別頁了
  S.room = { rel, messages: [], sending: false, recorder: null, charReadId: rel.charReadId || 0, presence: rel.presence };
  const sub = () => rel.status !== 'active' ? '這段關係已經結束了' : rel.phase === 'in_person' ? `${presenceDot({ code: 'online' })}就在你面前` : `${presenceDot(S.room.presence)}${esc(presenceText(S.room.presence))}`;
  const ACT = { watch: '🎬 一起看', focus: '⏳ 陪你專心', bedtime: '🌙 睡前聊聊' };
  app.innerHTML = `<div class="room" data-theme="${esc(rel.theme || 'default')}">
    <header class="room-head">
      <a class="icon-btn" href="#/chat" aria-label="返回聊天列表">${icon('back')}</a>
      <button class="who" id="who">${avatar(rel.frame, 38, { lover: rel.pinned })}<span style="min-width:0">
        <span class="nm">${esc(displayName(rel.frame))}${rel.outing ? '<span class="tag">出遊中</span>' : ''}</span><div class="sub" id="sub">${sub()}</div></span></button>
      <button class="icon-btn mood-head" id="moodBtn" aria-label="心情按鈕">${moodFace()}</button>
      ${rel.status === 'active' ? `<button class="icon-btn" id="callBtn" aria-label="打電話給${ta(rel.frame)}">${icon('phone')}</button>` : ''}
      <button class="icon-btn" id="more" aria-label="聊天室選單">${icon('menu')}</button>
    </header>
    ${rel.activity ? `<div class="walk-banner"><span>${ACT[rel.activity.type] || '一起'}${rel.activity.title ? `：${esc(rel.activity.title)}` : ''}・<span id="actMin"></span></span><button class="linkbtn small" id="actEnd">結束</button></div>` : ''}
    <div class="stream" id="stream"></div>
    ${rel.status === 'active' && rel.phase === 'deciding' ? `<div class="composer"><p class="small muted" style="margin:6px auto">決定要不要交換 LINE 之後才能傳訊息</p></div>`
    : rel.status === 'active' && rel.phase === 'parted' ? `<div class="composer"><p class="small muted" style="margin:6px auto">你們沒有交換聯絡方式。</p><button class="btn sm" id="reenc">再去那裡看看</button></div>`
    : rel.status === 'active' ? `<div class="composer" id="composer">
      <button class="icon-btn" id="topicBtn" aria-label="話題錦囊" title="不知道說什麼？">${icon('spark')}</button>
      <button class="icon-btn" id="photoBtn" aria-label="傳照片">${icon('photo')}</button>
      <input type="file" id="photoIn" accept="image/*" hidden>
      <textarea id="txt" rows="1" placeholder="${rel.phase === 'in_person' ? `當面跟${ta(rel.frame)}說…` : `跟${ta(rel.frame)}說…`}" aria-label="訊息"></textarea>
      <button class="icon-btn" id="stkBtn" aria-label="貼圖">${icon('smile')}</button>
      <button class="icon-btn" id="micBtn" aria-label="錄語音">${icon('mic')}</button>
      <button class="icon-btn send" id="sendBtn" aria-label="送出" hidden>${icon('send')}</button>
    </div>
    <div class="stk-panel" id="stkPanel" hidden>${STICKER_LIST.map(([sid, l]) => `<button data-stk="${sid}" aria-label="${l}">${stickerSVG(sid, 64)}</button>`).join('')}</div>
    <div class="composer" id="recComposer" hidden>
      <button class="icon-btn" id="recCancel" aria-label="取消錄音">${icon('x')}</button>
      <div class="rec-bar"><i></i><span id="recT">0:00</span><span class="small">錄音中</span></div>
      <button class="icon-btn send" id="recSend" aria-label="送出語音">${icon('send')}</button>
    </div>` : `<div class="composer"><p class="small muted" style="margin:6px auto">${ta(rel.frame)}留下的信收在「我們的故事」裡。</p></div>`}
  </div>`;
  $('#who').onclick = () => { location.hash = `#/profile/${rel.id}`; };
  $('#more').onclick = () => openRoomMenu(rel);
  // 第一次按到聊天室裡的功能時，才介紹那一個
  if (!app._tipBound) app._tipBound = true, app.addEventListener('click', (e) => {
    const t = e.target.closest?.('#topicBtn, .sug-toggle, #moodBtn, #more');
    if (!t) return;
    setTimeout(() => firstTip(t.id === 'topicBtn' ? 'topic' : t.id === 'moodBtn' ? 'mood' : t.id === 'more' ? 'more' : 'sug'), 400);
  }, { capture: true });
  $('#reenc') && ($('#reenc').onclick = async () => {
    $('#reenc').disabled = true;
    try { await api(`/api/rels/${rel.id}/reencounter`, { method: 'POST' }); renderRoom(rel.id); } catch (e) { toast(errMsg(e)); $('#reenc').disabled = false; }
  });
  $('#moodBtn') && ($('#moodBtn').onclick = () => rel.status === 'active' ? openMoodButton(rel.id) : toast('這段關係已經結束了'));
  $('#callBtn') && ($('#callBtn').onclick = () => openCall(rel));
  const stream = $('#stream');

  const msgs = await api(`/api/rels/${relId}/messages`);
  if (!document.body.contains(stream)) return; // 等資料時已經換到別頁了
  S.room.messages = msgs;
  S.room.firstSceneId = msgs.find(m => m.kind === 'scene')?.id;
  stream.innerHTML = msgs.map((m, i) => messageHtml(m, rel, msgs[i - 1])).join('');
  if (S.prologue?.relId === rel.id) { const pr = S.prologue; S.prologue = null; playPrologue(rel, msgs, pr); }
  stream.scrollTop = stream.scrollHeight;
  markRead();
  bindStream(stream);

  if (rel.status !== 'active') return;
  const txt = $('#txt'), sendBtn = $('#sendBtn'), micBtn = $('#micBtn');
  const sync = () => { const has = !!txt.value.trim(); sendBtn.hidden = !has; micBtn.hidden = has; txt.style.height = 'auto'; txt.style.height = Math.min(120, txt.scrollHeight) + 'px'; };
  txt.oninput = () => { sync(); if (queue.length) armFlush(); };
  txt.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); send(); } };
  sendBtn.onclick = () => send();
  // 回覆建議：他最後一則訊息附的 2–3 個好接的回覆
  function drawSuggest() {
    $('#suggest')?.remove();
    // 回覆動畫還在跑時就離開了聊天室：輸入框已經不在畫面上，不要畫
    const composer = $('#composer');
    if (!composer || !live()) return;
    if (S.me?.settings?.showSuggestions === false) return;
    const last = S.room.messages.filter(m => typeof m.id === 'number' && m.kind !== 'card' && m.kind !== 'sticker' || (m.card && ['meal', 'pin_request', 'postcard'].includes(m.card.type))).at(-1);
    if (!last || last.sender !== 'char' || !last.suggest?.length) return;
    const box = document.createElement('div');
    box.id = 'suggest'; box.className = 'suggest';
    const items = last.suggest.map(x => typeof x === 'string' ? { label: x, text: x } : x);
    // 先只放一顆小按鈕，按了才展開三個方向：不讓人覺得「預設就是要講這些」
    box.innerHTML = `<button class="chip sug-toggle" aria-expanded="false">💡 不知道怎麼回？</button>`;
    composer.before(box);
    $('.sug-toggle', box).onclick = () => {
      box.innerHTML = items.map((x, i) => `<button class="chip" data-i="${i}" title="${esc(x.text)}">${esc(x.label)}</button>`).join('');
      bindChips();
      track('suggest_open', {});
    };
    function bindChips() {
    // 點方向 → 幫你寫好一句放進輸入框，可以改了再送
    $$('.chip', box).forEach(c => c.onclick = () => { txt.value = items[c.dataset.i].text; sync(); txt.focus(); txt.setSelectionRange(txt.value.length, txt.value.length); track('suggest_pick', { label: items[c.dataset.i].label }); });
    }
  }
  S.room.drawSuggest = drawSuggest;
  drawSuggest();
  $('#photoBtn').onclick = () => $('#photoIn').click();
  $('#photoIn').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const blob = await shrinkImage(f);
    const fd = new FormData(); fd.append('photo', blob, 'photo.jpg');
    if (txt.value.trim()) { fd.append('text', txt.value.trim()); txt.value = ''; sync(); }
    send(fd, URL.createObjectURL(blob));
  };
  micBtn.onclick = () => startRecording();
  $('#topicBtn').onclick = () => openTopicBag();
  $('#stkBtn').onclick = () => { const p = $('#stkPanel'); p.hidden = !p.hidden; if (!p.hidden) stream.scrollTop = stream.scrollHeight; };
  $$('[data-stk]').forEach(b => b.onclick = () => { $('#stkPanel').hidden = true; sendSticker(b.dataset.stk); });
  function sendSticker(sid) {
    queueSend({ sender: 'user', kind: 'sticker', card: { id: sid }, text: '' }, () => api(`/api/rels/${relId}/messages`, { method: 'POST', body: { sticker: sid, quiet: true } }), 4);
  }
  $('#actEnd') && ($('#actEnd').onclick = async () => {
    if (S.room.sending) return toast(`等${ta(rel.frame)}回完這一則`);
    S.room.sending = true;
    try { const r = await api(`/api/rels/${relId}/activity/end`, { method: 'POST' }); await revealSequential(r.messages || []); } catch (e) { toast(errMsg(e)); }
    S.room.sending = false;
    renderRoom(relId);
  });
  if (rel.activity) {
    const tickAct = () => { const n = $('#actMin'); if (!n) return; const a = rel.activity;
      n.textContent = a.type === 'focus' ? `還有 ${Math.max(1, Math.ceil((a.ends_at - Date.now()) / 60000))} 分鐘` : `${Math.max(1, Math.round((Date.now() - a.started_at) / 60000))} 分鐘`; };
    tickAct(); S.timers.push(setInterval(tickAct, 20000));
  }

  async function openTopicBag() {
    let t;
    try { t = await api(`/api/rels/${relId}/topics`); } catch (e) { return toast(errMsg(e)); }
    const P = ta(rel.frame);
    openSheet(`<h3>話題錦囊</h3>
      <button class="choice" id="tbLead"><b>💬 ${P}帶我聊</b><span>不知道要說什麼？讓${P}開個話題</span></button>
      <div class="list-label">問${P}一件事</div><div class="tb-chips">${t.ask.map((q, i) => `<button class="chip" data-ask="${i}">${esc(q)}</button>`).join('')}</div>
      <div class="list-label">玩個小遊戲</div><div class="tb-grid">${t.games.map(g => `<button class="tb-item" data-game="${g.id}"><b>${esc(g.label)}</b><span>${esc(g.desc)}</span></button>`).join('')}</div>
      <div class="list-label">一起做點什麼</div><div class="tb-grid">${t.activities.map(a => `<button class="tb-item" data-act="${a.id}" ${rel.activity && a.id !== 'meal' ? 'disabled' : ''}><b>${esc(a.label)}</b><span>${esc(a.desc)}</span></button>`).join('')}</div>
      <button class="choice" id="tbPhoto" style="margin-top:12px"><b>📷 分享一張照片</b><span>拍下你現在看到的，${P}會回應你</span></button>`, (sh, close) => {
      $('#tbLead', sh).onclick = () => { close(); nudge({ kind: 'lead' }); };
      $$('[data-ask]', sh).forEach(b => b.onclick = () => { close(); txt.value = t.ask[b.dataset.ask]; sync(); txt.focus(); });
      $$('[data-game]', sh).forEach(b => b.onclick = () => { close(); nudge({ kind: 'game', id: b.dataset.game }); });
      $$('[data-act]', sh).forEach(b => b.onclick = () => {
        const id = b.dataset.act;
        if (id === 'watch') {
          sh.innerHTML = `<div class="grab"></div><h3>一起看什麼？</h3><input class="input" id="wTitle" maxlength="30" placeholder="劇名或電影（可以不填，讓${P}推薦）">
            <button class="btn block" id="wGo" style="margin-top:12px">開始</button>`;
          $('#wGo', sh).onclick = () => { const title = $('#wTitle', sh).value.trim(); close(); nudge({ kind: 'activity', id, title }); };
          return;
        }
        close(); nudge({ kind: 'activity', id });
      });
      $('#tbPhoto', sh).onclick = () => { close(); $('#photoIn').click(); };
    });
  }

  async function nudge(body) {
    if (queue.length) { clearTimeout(flushT); await flush(); }
    if (S.room.sending) return toast(`等${ta(rel.frame)}回完這一則`);
    track('topic_bag', { kind: body.kind, id: body.id || null });
    await exchange(() => api(`/api/rels/${relId}/nudge`, { method: 'POST', body }), 8);
    if (body.kind === 'activity' && body.id !== 'meal') renderRoom(relId);
  }

  // 送出後的節奏：已讀 → 打字 → 一則一則出現；他在忙就先顯示「可能晚點回」
  // nodes：這一批要被正式訊息取代的本地泡泡（連傳時只換掉這一批）
  async function exchange(call, len, nodes = null) {
    const locals = () => nodes || $$('.local', stream);
    S.room.sending = true;
    $('#suggest')?.remove();
    const t0 = Date.now();
    const quick = S.me?.settings?.realisticDelay === false || S.room.presence?.code === 'online' || /偷空/.test(S.room.presence?.label || '');
    const rd = readMs(len);
    let typing = null, typingAt = 0;
    const readTimer = quick ? setTimeout(() => { markLocalRead(nodes); typing = showTyping(); typingAt = Date.now(); }, rd) : null;
    let ok = true;
    try {
      const r = await call();
      const res = Array.isArray(r) ? { messages: r } : r;
      if (res.capped && !(res.messages || []).some(m => m.sender === 'char')) toast(`${ta(rel.frame)}今天先休息了，明天再聊`);
      clearTimeout(readTimer);
      if (res.pending) {
        typing?.remove();
        locals().forEach(n => n.remove());
        await revealSequential(res.messages || [], {});
        if (!live()) return; // 等回覆時已經離開聊天室：畫面已換掉，不要再改舊的標題列
        S.room.presence = res.pending.presence;
        $('#sub') && ($('#sub').innerHTML = sub());
        showPendingNote(res.pending);
        return;
      }
      await sleep(t0 + rd - Date.now());
      if (!typing) { markLocalRead(nodes); typing = showTyping(); typingAt = Date.now(); }
      locals().forEach(n => n.remove());
      await revealSequential(res.messages || [], { typing, typingAt });
      if (!live()) return ok; // 回覆播放時已經離開聊天室：#stream 已不在畫面上，不要再讀舊畫面
      if (($$('.msg.me', stream).length) >= 6) setTimeout(() => firstTip('rate'), 1500);
      // 當面相遇結束（交換了 LINE、或要決定要不要交換）：重畫聊天室換成傳訊息的樣子
      if (res.phase && res.phase !== (S.room.rel.phase || 'chat')) { const id = S.room.rel.id; setTimeout(() => { if (S.room?.rel?.id === id) renderRoom(id); }, 1200); }
    } catch (e) {
      clearTimeout(readTimer); typing?.remove(); ok = e.status === 429 ? 'busy' : false;
      if (ok !== 'busy') { toast(errMsg(e)); setTimeout(() => pollNow(), 2500); } // 連線斷掉但伺服器可能已經回了：馬上再對一次
    } finally { S.room.sending = false; }
    return ok;
  }
  function markLocalRead(nodes) {
    (nodes ? nodes.flatMap(n => $$('.msg.me .time', n)) : $$('.local .msg.me .time', stream)).forEach(t => { if (!$('.read', t)) t.insertAdjacentHTML('afterbegin', '<span class="read">已讀</span>'); });
  }
  function refreshReads() {
    $$('.msg.me[data-id]', stream).forEach(m => {
      const id = Number(m.dataset.id), t = $('.time', m);
      if (id && id <= S.room.charReadId && t && !$('.read', t)) t.insertAdjacentHTML('afterbegin', '<span class="read">已讀</span>');
    });
  }
  function showPendingNote(p) {
    $('#pendingNote')?.remove();
    const d = document.createElement('div');
    d.id = 'pendingNote'; d.className = 'note pending-note';
    const P = displayName(rel.frame);
    d.textContent = p.presence?.code === 'dnd' ? `${P}睡了，醒來會回你` : p.presence?.code === 'busy' ? `${P}在上班，可能晚點回` : `${P}現在不在線上，等等會回你`;
    stream.appendChild(d); typingToEnd(); stream.scrollTop = stream.scrollHeight;
  }
  if (rel.pendingReplyAt) showPendingNote({ presence: rel.presence });

  // 像 LINE：可以一直傳，每則先存起來；停下來約 3.5 秒（或打字中最久 20 秒）後，他一次讀完再回
  const queue = S.room.queue = [];
  let flushT = null, chain = Promise.resolve(), batchSince = null, lastSendAt = 0;
  const lastKnownId = () => S.room.messages.filter(m => typeof m.id === 'number').at(-1)?.id || 0;
  function armFlush(ms = 3500) { clearTimeout(flushT); flushT = setTimeout(flush, ms); }
  function queueSend(local, req, len) {
    const node = appendLocal(local);
    if (batchSince == null) batchSince = lastKnownId();
    const item = { node, len, id: null };
    queue.push(item);
    lastSendAt = Date.now();
    chain = chain.then(async () => {
      try {
        item.id = (await req()).id;
        if (item.id) node.dataset.sid = item.id; // 之後伺服器的同一則出現時，換掉這個本地泡泡
        // 照片：先沿用手機上的預覽，不用等伺服器的圖載完才看得到
        if (local.kind === 'photo' && local.media && item.id) (S.room.previews ||= {})[item.id] = local.media;
      }
      catch (e) { node.remove(); { const i = queue.indexOf(item); if (i >= 0) queue.splice(i, 1); } toast(errMsg(e)); }
    });
    armFlush();
  }
  async function flush() {
    if (!queue.length) return;
    if (S.room.rel?.id !== relId) { // 已經離開聊天室：在背景請他回，回覆會出現在聊天列表
      await chain; const ids = queue.splice(0).map(b => b.id).filter(Boolean);
      if (ids.length) api(`/api/rels/${relId}/reply`, { method: 'POST', body: { since: 0, upto: Math.max(...ids) } }).catch(() => {});
      return;
    }
    if (S.room.sending) return armFlush(1500);
    if (txt.value.trim() && Date.now() - lastSendAt < 20000) return armFlush(2000);
    await chain;
    const batch = queue.splice(0);
    const since = batchSince ?? lastKnownId(); batchSince = null;
    const ids = batch.map(b => b.id).filter(Boolean);
    if (!ids.length) return;
    const len = batch.reduce((a, b) => a + b.len, 0);
    const ok = await exchange(() => api(`/api/rels/${relId}/reply`, { method: 'POST', body: { since, upto: Math.max(...ids) } }), len, batch.map(b => b.node));
    if (ok === 'busy') { queue.unshift(...batch); batchSince = since; armFlush(4000); return; }
    if (queue.length) armFlush(1500);
  }
  function send(form, previewUrl) {
    if (!form) {
      const text = txt.value.trim(); if (!text) return;
      txt.value = ''; sync();
      queueSend({ sender: 'user', kind: 'text', text }, () => api(`/api/rels/${relId}/messages`, { method: 'POST', body: { text, quiet: true } }), text.length);
      return;
    }
    form.append('quiet', '1');
    queueSend(previewUrl ? { sender: 'user', kind: 'photo', media: previewUrl, text: form.get('text') } : { sender: 'user', kind: 'voice', media: null, text: '（語音訊息）' },
      () => api(`/api/rels/${relId}/messages`, { method: 'POST', form }), 10);
  }

  function appendLocal(m) {
    const div = document.createElement('div');
    div.className = 'local';
    div.innerHTML = messageHtml({ ...m, id: 'local', at: Date.now() }, rel, S.room.messages.at(-1));
    stream.appendChild(div);
    typingToEnd();
    stream.scrollTop = stream.scrollHeight;
    return div;
  }
  // 「正在輸入…」永遠在最下面：他打字時你又傳了一則，泡泡不會跑到你的訊息上面
  function typingToEnd() { $$('.msg.typing', stream).forEach(t => stream.appendChild(t)); }
  function showTyping() {
    const d = document.createElement('div');
    d.className = 'msg him typing';
    d.innerHTML = '<div class="bubble"><i></i><i></i><i></i></div>';
    let gone = false;
    stream.appendChild(d); stream.scrollTop = stream.scrollHeight;
    return { remove: () => { gone = true; d.remove(); } };
  }
  // 同一時間只跑一個「訊息浮現」流程，而且每則訊息一出現就先登記：
  // 不然背景輪詢和你送出後的回覆同時在顯示，同一則會出現兩次
  const claimed = new Set(S.room.messages.map(m => m.id));
  let revealChain = Promise.resolve();
  function revealSequential(fresh, opts = {}) {
    const run = revealChain.then(() => revealNow(fresh, opts));
    revealChain = run.catch(() => {});
    return run;
  }
  async function revealNow(fresh, { typing = null, typingAt = 0 } = {}) {
    if (!live()) { typing?.remove(); return; }
    let first = true, gotChar = false;
    for (const m of fresh) {
      if (!live()) break;
      const prev = S.room.messages.at(-1);
      if (claimed.has(m.id) || S.room.messages.some(x => x.id === m.id)) { if (m.sender === 'user') stream.querySelector(`.local[data-sid="${m.id}"]`)?.remove(); continue; }
      claimed.add(m.id);
      // 他收回了上一句：把畫面上那則換成「已收回訊息」
      if (m.kind === 'retract') { S.room.messages.push(m); markRetracted(m.card?.target); continue; }
      // 自己剛傳的那則：伺服器版本到了就拿掉本地的暫時泡泡（避免同一句出現兩次）
      if (m.sender === 'user') stream.querySelector(`.local[data-sid="${m.id}"]`)?.remove();
      if (m.sender === 'char' && m.kind !== 'card') {
        gotChar = true;
        $('#pendingNote')?.remove();
        if (first && typing) { await sleep(typeMs(m) - (Date.now() - typingAt)); typing.remove(); typing = null; }
        else { if (!first) await sleep(jitter(900)); const t = showTyping(); await sleep(typeMs(m)); t.remove(); }
        first = false;
      }
      S.room.messages.push(m);
      if (m.sender === 'char') S.room.charReadId = Math.max(S.room.charReadId, ...S.room.messages.filter(x => x.sender === 'user' && typeof x.id === 'number').map(x => x.id), 0);
      const wrap = document.createElement('div');
      wrap.className = 'reveal';
      wrap.innerHTML = messageHtml(m, rel, prev);
      stream.appendChild(wrap);
      typingToEnd();
      bindStream(wrap);
      stream.scrollTop = stream.scrollHeight;
      if (['ended', 'outing'].includes(m.card?.type) || (m.card?.type === 'activity')) { typing?.remove(); setTimeout(() => renderRoom(relId), 1500); return; }
    }
    typing?.remove();
    if (!live()) return; // 等回覆動畫時已經離開聊天室
    if (gotChar) { S.room.presence = { code: 'online', label: '上線中' }; $('#sub') && ($('#sub').innerHTML = sub()); refreshReads(); setTimeout(() => maybeAskNotify(rel), 1800); }
    markRead();
    S.room.drawSuggest?.();
  }
  S.room.reveal = revealSequential;
  function markRetracted(id) {
    if (!id) return;
    const t = S.room.messages.find(x => x.id === id); if (t) Object.assign(t, { retracted: true, text: '', media: null });
    const node = stream.querySelector(`.msg[data-id="${id}"]`);
    if (node) node.outerHTML = retractedHtml(t || { id, sender: 'char' }, rel);
  }
  S.room.markRetracted = markRetracted;

  async function startRecording() {
    const releaseSpeech = deviceSpeech.hold();
    let stream0;
    try {
    if (!navigator.mediaDevices?.getUserMedia) return toast('這個瀏覽器不能錄音');
    stream0 = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!live()) { stream0.getTracks().forEach(t => t.stop()); releaseSpeech(); return; }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
    const rec = new MediaRecorder(stream0, type ? { mimeType: type } : undefined);
    const chunks = []; const started = Date.now();
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const comp = $('#composer'), recC = $('#recComposer');
    comp.hidden = true; recC.hidden = false; $('#recT').textContent = '0:00';
    const timer = setInterval(() => { const s = Math.round((Date.now() - started) / 1000); $('#recT').textContent = `${Math.floor(s / 60)}:${pad(s % 60)}`; if (s >= 60) $('#recSend').click(); }, 500);
    const stop = (sendIt) => {
      clearInterval(timer);
      rec.onstop = async () => {
        try {
        stream0.getTracks().forEach(t => t.stop());
        comp.hidden = false; recC.hidden = true;
        if (!sendIt) return;
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (blob.size < 1500) return toast('太短了，再錄一次');
        const fd = new FormData();
        fd.append('voice', blob, (rec.mimeType || '').includes('mp4') ? 'voice.m4a' : 'voice.webm');
        fd.append('duration', String(Math.round((Date.now() - started) / 1000)));
        await send(fd);
        } finally { releaseSpeech(); }
      };
      try { rec.stop(); } catch { rec.onerror(); }
    };
    $('#recCancel').onclick = () => stop(false);
    $('#recSend').onclick = () => stop(true);
    rec.onerror = () => { stream0.getTracks().forEach(t => t.stop()); releaseSpeech(); comp.hidden = false; recC.hidden = true; clearInterval(timer); };
    rec.start();
    } catch { stream0?.getTracks().forEach(t => t.stop()); releaseSpeech(); toast('無法錄音，請確認麥克風權限'); }
    finally { if (!stream0) releaseSpeech(); }
  }

  // poll for proactive messages while the room is open
  async function pollNow() {
    if (!live() || document.visibilityState !== 'visible' || S.room.sending || queue.length) return;
    const lastId = S.room.messages.filter(m => typeof m.id === 'number').at(-1)?.id || 0;
    try { const fresh = await api(`/api/rels/${relId}/messages?after=${lastId}`); if (fresh.length && live()) await revealSequential(fresh); } catch {}
  }
  S.timers.push(setInterval(pollNow, 8000));
  S.timers.push(setInterval(async () => {
    if (document.visibilityState !== 'visible' || S.room.sending) return;
    try { const r = await api(`/api/rels/${relId}`); S.room.presence = r.presence; $('#sub') && ($('#sub').innerHTML = sub()); } catch {}
  }, 60000));

  function markRead() {
    const lastId = S.room.messages.filter(m => typeof m.id === 'number').at(-1)?.id;
    if (lastId) api(`/api/rels/${relId}/read`, { method: 'POST', body: { lastId } }).then(() => { badgeAt = 0; }).catch(() => {});
  }
}

// ---------- 角色個人頁（像 LINE 的主頁）----------
async function renderProfile(relId) {
  tabs.hidden = true;
  let p;
  try { p = await api(`/api/rels/${relId}/profile`); } catch (e) { toast(errMsg(e)); location.hash = '#/chat'; return; }
  const f = p.frame, P = ta(f);
  const days = (f.schedule?.days || []).map(d => '日一二三四五六'[d]).join('、');
  app.innerHTML = `<div class="profile">
    <div class="cover">${sceneSVG(p.cover, { label: `${f.name}工作的地方` })}
      <a class="icon-btn cover-back" href="#/chat/${p.id}" aria-label="回到聊天">${icon('back')}</a></div>
    <div class="pf-head">${(() => { const m = p.photos?.find(x => x.kind === 'main' && x.level === 'c'); return m ? `<button class="pf-face" id="pfFace" aria-label="看大張照片"><img src="${esc(m.url)}" alt="${esc(f.name)}的照片"></button>` : avatar(f, 96, { lover: p.pinned, season: true }); })()}
      <h1 class="pf-name">${esc(displayName(f))}</h1>
      ${p.signature ? `<p class="signature">${esc(p.signature)}</p>` : `<p class="signature muted">${P}還沒有寫個性簽名</p>`}
      <p class="pf-pres small">${presenceDot(p.presence)}${esc(presenceText(p.presence))}</p>
      ${p.statusLine && Date.now() - p.statusLineAt < 24 * 3600e3 ? `<p class="pf-mood">「${esc(p.statusLine)}」<span class="muted small">・${ago(p.statusLineAt)}</span></p>` : ''}
      <div class="pf-chips"><span>${esc(f.age)} 歲</span><span>${esc(f.nationality)}</span><span>${esc(f.jobLabel)}</span>${p.mode === 'practice' ? `<span>${esc(p.stageLabel)}</span>` : ''}</div>
      <div class="pf-actions"><a class="btn" href="#/chat/${p.id}" style="text-decoration:none">聊天</a><button class="btn ghost" id="pfSet">設定</button></div>
    </div>
    <div class="page pf-body">
      <div class="section">
        <div class="row"><span class="muted small" style="width:64px">關於</span><span class="grow">${esc(f.intro || '')}</span></div>
        ${f.catchphrases?.length ? `<div class="row"><span class="muted small" style="width:64px">常說</span><span class="grow hand" style="font-size:16px">${f.catchphrases.map(x => `「${esc(x)}」`).join(' ')}</span></div>` : ''}
        <div class="row"><span class="muted small" style="width:64px">上班</span><span class="grow">星期${esc(days)}・${esc(f.schedule?.start)}–${esc(f.schedule?.end)}</span></div>
        ${p.weekend ? `<div class="row"><span class="muted small" style="width:64px">休假</span><span class="grow">${esc(p.weekend)}</span></div>` : ''}
      </div>
      ${p.photos?.length ? `<h2>${P}的照片</h2>
      <div class="pf-photos">${p.photos.map(ph => {
        const lockText = ph.paid ? '付費解鎖・即將推出' : ph.kind === 'main' && ph.level !== 'c' ? '成為朋友後看清楚' : ph.locked ? `${['', '朋友', '曖昧', '交往'][ph.minStage] || ''}後解鎖` : '';
        return `<button class="pf-ph${ph.level !== 'c' ? ' locked' : ''}" data-ph="${ph.id}" data-lv="${ph.level}" data-paid="${ph.paid ? 1 : 0}"><img src="${esc(ph.url)}" alt="${esc(ph.caption || '照片')}" loading="lazy">${lockText ? `<span class="pf-lock">${ph.paid ? '✦' : '🔒'} ${esc(lockText)}</span>` : ''}</button>`;
      }).join('')}</div>` : ''}
      <h2>${P}的動態</h2>
      ${p.posts.length ? `<div class="posts">${p.posts.map(x => `<article class="post">${avatar(f, 36, { season: false })}<div class="grow"><div class="post-text hand">${esc(x.text)}</div>${x.photo ? `<div class="fp-photo sm"><img src="${esc(x.photo.url)}" alt="" loading="lazy">${creditHtml(x.photo)}</div>` : ''}<time>${ago(x.at)}</time></div></article>`).join('')}</div>`
        : `<p class="muted small">${P}分享生活的時候，會留在這裡。</p>`}
    </div></div>`;
  $('#pfSet').onclick = async () => openCharSheet(await api(`/api/rels/${relId}`));
  $('#pfFace') && ($('#pfFace').onclick = () => { const m = p.photos.find(x => x.kind === 'main'); openSheet(`<div class="pf-big"><img src="${esc(m.url)}" alt=""></div>`); });
  $$('[data-ph]').forEach(b => b.onclick = () => {
    const ph = p.photos.find(x => String(x.id) === b.dataset.ph);
    if (ph.paid) {
      track('coming_soon_click', { item: 'portrait_unlock' });
      return openSheet(`<h3>提早解鎖${P}的照片</h3><p>之後可以付費提早看到${P}的限定照片。如果要付費，你覺得多少錢合理？</p>
        <div class="chips">${[0, 30, 60, 90, 150].map(x => `<button class="chip" data-price="${x}">${x === 0 ? '不會買' : `NT$${x}`}</button>`).join('')}</div>
        <p class="small muted" style="margin-top:14px">只是問問，測試期間不會收費。不付費也會隨著你們的關係慢慢解鎖大部分的照片。</p>`, (sheet, close) => {
        $$('[data-price]', sheet).forEach(c => c.onclick = () => { track('coming_soon_price', { item: 'portrait_unlock', price: Number(c.dataset.price) }); close(); toast('謝謝你告訴我們'); });
      });
    }
    if (ph.level !== 'c') return toast(ph.kind === 'main' ? `你們成為朋友後，就能看清楚${P}` : `你們的關係再近一點，就能看到這張`);
    openSheet(`<div class="pf-big"><img src="${esc(ph.url)}" alt="${esc(ph.caption || '')}"></div>${ph.caption ? `<p class="muted small" style="text-align:center;margin-top:8px">${esc(ph.caption)}</p>` : ''}`);
  });
}

let currentAudio = null;
// 自己的訊息：收回（24 小時內）或複製
function openOwnMsgMenu(mid, node) {
  const m = S.room?.messages.find(x => x.id === mid); if (!m || m.retracted) return;
  const canRetract = Date.now() - m.at < 24 * 3600e3;
  openSheet(`<h3 style="margin-top:0">這則訊息</h3>
    ${m.text ? '<button class="choice" id="omCopy"><b>複製</b></button>' : ''}
    ${canRetract ? `<button class="choice" id="omRetract"><b>收回</b><span>雙方都會看到「你已收回訊息」${S.room?.sending ? '' : `；${ta(S.room.rel.frame)}還沒回的話就不會看到內容`}</span></button>` : '<p class="small muted">超過 24 小時的訊息不能收回。</p>'}`, (sh, close) => {
    $('#omCopy', sh) && ($('#omCopy', sh).onclick = () => { close(); copyText(m.text); });
    $('#omRetract', sh) && ($('#omRetract', sh).onclick = async () => {
      try { await api(`/api/messages/${mid}/retract`, { method: 'POST' }); close(); S.room.markRetracted?.(mid); }
      catch (e) { toast(errMsg(e)); }
    });
  });
}
// 語感回饋：讓角色說話更像真人
function openMsgFeedback(mid, text) {
  const consent = !!S.me?.settings?.feedbackConsent;
  openSheet(`<h2 style="margin-top:0">這句話</h2>
    <p class="quote-line">「${esc(String(text).trim().slice(0, 80))}」</p>
    ${consent ? '' : `<label class="check" style="margin:8px 0 12px"><input type="checkbox" id="fbOk"><span>同意把這句和前面幾句對話（會去掉你的名字和個資）用來讓角色說話更自然。之後可以在「我 → 隱私與資料」關掉。</span></label>`}
    <div class="row" style="gap:8px"><button class="btn ghost grow" data-rate="1">👍 很像真人</button><button class="btn ghost grow" data-rate="-1">👎 怪怪的</button></div>
    <div id="fbMore" hidden style="margin-top:12px"><label class="field"><span>${TA()}應該怎麼說比較自然？（可以不填）</span><textarea class="input" id="fbSug" rows="2" maxlength="200" placeholder="例如：哈哈真的假的，那你後來怎麼辦"></textarea></label>
      <button class="btn block" id="fbSend">送出</button></div>
    <p class="small muted" style="margin-top:10px">你的回饋會讓所有角色慢慢學會更自然的說法。</p>`, (sh, close) => {
    const send = async (rating, suggestion = '') => {
      if (!S.me.settings.feedbackConsent) {
        if (!$('#fbOk', sh)?.checked) return toast('先勾選同意才能送出');
        await api('/api/me', { method: 'PATCH', body: { settings: { feedbackConsent: true } } }).catch(() => {});
        S.me.settings.feedbackConsent = true;
      }
      try { await api(`/api/messages/${mid}/feedback`, { method: 'POST', body: { rating, suggestion } }); close(); toast(rating === 1 ? '收到，謝謝你' : `收到，${TA()}會少這樣說`); }
      catch (e) { toast(errMsg(e)); }
    };
    $$('[data-rate]', sh).forEach(b => b.onclick = () => {
      if (b.dataset.rate === '1') return send(1);
      $('#fbMore', sh).hidden = false; $('#fbSug', sh).focus();
    });
    $('#fbSend', sh).onclick = () => send(-1, $('#fbSug', sh).value);
  });
}

function bindStream(root) {
  $$('[data-choice]', root).forEach(b => b.onclick = async () => {
    const relId = S.room?.rel?.id; if (!relId || S.room.sending) return;
    S.room.sending = true; $$('[data-choice]', root).forEach(x => x.disabled = true);
    try { const r = await api(`/api/rels/${relId}/choice`, { method: 'POST', body: { msgId: Number(b.dataset.choice), idx: Number(b.dataset.idx) } }); S.room.sending = false; renderRoom(relId); } catch (e) { toast(errMsg(e)); S.room.sending = false; }
  });
  $$('[data-exch]', root).forEach(b => b.onclick = async () => {
    const relId = S.room?.rel?.id; if (!relId) return;
    $$('[data-exch]', root).forEach(x => x.disabled = true);
    try { await api(`/api/rels/${relId}/exchange`, { method: 'POST', body: { accept: b.dataset.exch === '1' } }); renderRoom(relId); } catch (e) { toast(errMsg(e)); $$('[data-exch]', root).forEach(x => x.disabled = false); }
  });
  $$('[data-goal]', root).forEach(b => b.onclick = async () => {
    const relId = S.room?.rel?.id; if (!relId || S.room.sending) return;
    S.room.sending = true; $$('[data-goal]', root).forEach(x => x.disabled = true);
    try { await api(`/api/rels/${relId}/goal`, { method: 'POST', body: { msgId: Number(b.dataset.goal), accept: b.dataset.acc === '1' } }); S.room.sending = false; renderRoom(relId); } catch (e) { toast(errMsg(e)); S.room.sending = false; }
  });
  $$('[data-prof]', root).forEach(b => b.onclick = () => { const id = S.room?.rel?.id; if (id) location.hash = `#/profile/${id}`; });
  // 長按（電腦：按右鍵）自己的訊息 → 收回／複製
  $$('.msg.me[data-id]', root).forEach(b => {
    const mid = Number(b.dataset.id); if (!mid) return;
    const target = $('.bubble, .photo-bubble, .stk-img', b) || b;
    let t = null;
    const open = () => openOwnMsgMenu(mid, b);
    target.addEventListener('pointerdown', () => { t = setTimeout(() => { t = null; navigator.vibrate?.(15); open(); }, 550); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => target.addEventListener(ev, () => { clearTimeout(t); t = null; }));
    target.addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(t); open(); });
  });
  // 長按（電腦：按右鍵）角色說的話 → 這句很像真人／怪怪的
  $$('.msg.him[data-id] > .bubble', root).forEach(b => {
    const mid = Number(b.parentElement.dataset.id); if (!mid) return;
    let t = null;
    const originalText = () => originalMessageText(S.room?.messages, mid);
    const start = () => { t = setTimeout(() => { t = null; navigator.vibrate?.(15); openMsgFeedback(mid, originalText()); }, 550); };
    const stop = () => { if (t) { clearTimeout(t); t = null; } };
    b.addEventListener('pointerdown', start); ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach(ev => b.addEventListener(ev, ev === 'pointermove' ? (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) stop(); } : stop));
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); stop(); openMsgFeedback(mid, originalText()); });
  });
  $$('[data-audio]', root).forEach(b => b.onclick = () => {
    if (!b.dataset.audio || b.dataset.audio === 'null') return;
    if (currentAudio) { currentAudio.pause(); }
    const a = new Audio(b.dataset.audio);
    currentAudio = a;
    const bars = $$('.wave i', b.parentElement);
    a.ontimeupdate = () => { const p = a.currentTime / (a.duration || 1); bars.forEach((x, i) => x.classList.toggle('on', i / bars.length <= p)); };
    a.onended = () => bars.forEach(x => x.classList.remove('on'));
    a.play().catch(() => toast('播放失敗'));
  });
  $$('[data-tx]', root).forEach(b => b.onclick = () => { const t = b.nextElementSibling; t.hidden = !t.hidden; b.textContent = t.hidden ? '轉文字' : '收起'; });
  $$('[data-meal]', root).forEach(b => b.onclick = async () => {
    // open the window first (synchronously) so iOS doesn't block it as a popup
    const w = window.open('about:blank', '_blank');
    try {
      const r = await api(`/api/meal/${b.dataset.meal}/choose`, { method: 'POST', body: { idx: Number(b.dataset.idx) } });
      if (w) w.location = r.url; else location.href = r.url;
      const card = b.closest('[data-id]');
      card.querySelectorAll('[data-meal]').forEach(x => x.remove());
      b.closest('.meal-opt')?.classList.add('chosen');
      card.querySelector('.actions')?.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: '已經幫你打開 Uber Eats 了' }));
    } catch (e) { w?.close(); toast(errMsg(e)); }
  });
  $$('[data-meal-no]', root).forEach(b => b.onclick = async () => {
    await api(`/api/meal/${b.dataset.mealNo}/decline`, { method: 'POST' }).catch(() => {});
    const card = b.closest('[data-id]');
    card.querySelectorAll('[data-meal]').forEach(x => x.remove());
    b.closest('.actions').replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: '今天先不用' }));
  });
  $$('[data-pin]', root).forEach(b => b.onclick = async () => {
    const relId = S.room.rel.id;
    b.closest('.actions').innerHTML = '<span class="small muted">……</span>';
    try {
      await api(`/api/rels/${relId}/pin`, { method: 'POST', body: { accept: b.dataset.pin === 'yes', msgId: Number(b.dataset.msg) } });
      renderRoom(relId);
    } catch (e) { toast(errMsg(e)); }
  });
}

async function shrinkImage(file, max = 1280) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.85));
}

// ---------- character sheet ----------
// 系統主題與吉祥物
function applyAppTheme(t) {
  const theme = APP_THEMES.some(([k]) => k === t) ? t : 'milk';
  document.documentElement.dataset.app = theme;
  try { localStorage.setItem('appTheme', theme); } catch {}
  const bar = { milk: ['#F7EEF0', '#1F1820'], night: ['#16142C', '#16142C'], forest: ['#FFFFFF', '#0F1813'] }[theme];
  document.querySelectorAll('meta[name="theme-color"]').forEach((m, i) => { m.content = bar[i] || bar[0]; });
}
const moodFace = (face = 'idle') => mascotSVG(document.documentElement.dataset.app || 'milk', face);
// ---------- 心情按鈕：不想打字時按一按，連按越多下代表越強烈 ----------
async function openMoodButton(relId = null) {
  const ok = sheetGuard();
  // 名單可能是舊的（剛認識新的人、或直接打開聊天室）：找不到這個人就重新抓
  let all = S.rels || [];
  if (!all.length || (relId && !all.some(r => r.id === relId))) { try { all = S.rels = await api('/api/rels'); } catch (e) { return toast(errMsg(e)); } }
  const rels = all.filter(r => r.status === 'active');
  if (!ok()) return;
  if (!rels.length) return toast('先去認識一個人吧');
  let target = relId || (rels.find(r => r.pinned) || rels.slice().sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0))[0]).id;
  const stageOf = (id) => rels.find(r => r.id === id)?.stage ?? 0;
  const emosFor = (id) => (S.meta.emotions || []).filter(e => (e.minStage || 0) <= stageOf(id));
  const nameOf = (id) => esc(displayName(rels.find(r => r.id === id)?.frame || {}));
  const EMOJIS = ['💭', '🫠', '😵‍💫', '🥲', '😑', '🤯', '😮‍💨', '🙃', '🥹', '😳', '🤔', '🌧️', '☀️', '🔥', '💤', '🍀'];
  let emos = emosFor(target);
  openSheet(`<div class="mood-head-art">${moodFace('happy')}</div><h3>現在的心情是？</h3><p class="small muted" id="mdSub">按一下就會傳給${relId ? nameOf(relId) : 'TA'}；連按越多下，代表越強烈。</p>
    ${relId ? '' : `<div class="mood-to">${rels.map(r => `<button data-to="${r.id}" aria-pressed="${r.id === target}">${avatar(r.frame, 40, { season: false })}<span>${esc(displayName(r.frame))}</span></button>`).join('')}</div>`}
    <div id="mdMain">
      <div class="mood-special"><button class="mood-unsure" id="mdUnsure"><span class="em">🌀</span><span><b>說不出來</b><small>不知道是什麼感覺？一步一步陪你找</small></span></button>
        <button class="mood-custom" id="mdCustom"><span class="em">✏️</span><span><b>自己寫</b><small>用你的話說現在的心情</small></span></button></div>
      <div id="mdGroups"></div>
    </div>
    <div id="mdFlow" hidden></div>
    <div class="mood-press" id="mp" hidden><button class="mood-big" id="mpBtn" aria-label="再按一下"><span id="mpEmo"></span></button><div class="mood-count"><b id="mpN">1</b> 下・<span id="mpHint">繼續按，或等一下就會送出</span></div></div>`, (sh, close) => {
    let emo = null, count = 0, timer = null, body = null;
    const mine = () => (S.me?.settings?.customMoods || []);
    const drawEmos = () => {
      const groups = S.meta.emotionGroups || [...new Set(emos.map(e => e.group))];
      $('#mdGroups', sh).innerHTML = (mine().length ? `<div class="mood-group"><div class="mg-title">我的心情</div><div class="mood-grid2">${mine().map((m, i) => `<button class="mood-btn" data-mine="${i}"><span class="em">${esc(m.emoji)}</span><span>${esc(m.label)}</span></button>`).join('')}</div></div>` : '')
        + groups.map(g => { const list = emos.filter(e => e.group === g); return list.length ? `<div class="mood-group"><div class="mg-title">${esc(g)}</div><div class="mood-grid2">${list.map(e => `<button class="mood-btn" data-emo="${e.id}"><span class="em">${e.emoji}</span><span>${esc(e.label)}</span></button>`).join('')}</div></div>` : ''; }).join('');
      $$('[data-emo]', sh).forEach(b => b.onclick = (ev) => { emo = emos.find(x => x.id === b.dataset.emo); body = { emotion: emo.id }; startPress(ev); });
      $$('[data-mine]', sh).forEach(b => b.onclick = (ev) => { const m = mine()[b.dataset.mine]; emo = { emoji: m.emoji, label: m.label }; body = { custom: m }; startPress(ev); });
    };
    const startPress = (ev) => {
      $('#mdMain', sh).hidden = true; $('#mdFlow', sh).hidden = true; $('.mood-to', sh) && ($('.mood-to', sh).hidden = true);
      $('#mp', sh).hidden = false; $('#mpEmo', sh).textContent = emo.emoji;
      press(ev);
    };
    $$('[data-to]', sh).forEach(b => b.onclick = () => { target = b.dataset.to; emos = emosFor(target); drawEmos(); $$('[data-to]', sh).forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
    const burst = (x, y) => {
      for (let i = 0; i < 6; i++) {
        const p = document.createElement('span');
        p.className = 'mood-particle'; p.textContent = emo.emoji;
        p.style.left = x + 'px'; p.style.top = y + 'px';
        p.style.setProperty('--dx', `${(Math.random() - .5) * 180}px`); p.style.setProperty('--dy', `${-60 - Math.random() * 140}px`); p.style.setProperty('--r', `${(Math.random() - .5) * 90}deg`);
        document.body.appendChild(p); setTimeout(() => p.remove(), 900);
      }
    };
    const send = async (extra = {}) => {
      close();
      const r = rels.find(x => x.id === target) || { frame: S.room?.rel?.frame || {} };
      try {
        const res = await api(`/api/rels/${target}/poke`, { method: 'POST', body: { ...body, ...extra, count } });
        if (body.custom && S.me?.settings) S.me.settings.customMoods = [body.custom, ...mine().filter(x => x.label !== body.custom.label)].slice(0, 6);
        track('poke', { emotion: body.emotion || (body.custom ? 'custom' : 'unsure'), count });
        if (location.hash === `#/chat/${target}` && S.room?.reveal) { await S.room.reveal(res.messages || []); if (res.pending) toast(`${displayName(r.frame)}現在不在線上，看到會回你`); }
        else toast(res.pending ? `${displayName(r.frame)}現在${res.pending.presence?.code === 'dnd' ? '睡了' : '在忙'}，看到會回你` : `已經讓${displayName(r.frame)}知道了`);
      } catch (e) { toast(errMsg(e)); }
    };
    const press = (ev) => {
      count++;
      $('#mpN', sh).textContent = count;
      const big = $('#mpBtn', sh); big.classList.remove('pop'); void big.offsetWidth; big.classList.add('pop');
      const rect = big.getBoundingClientRect();
      burst(ev?.clientX || rect.left + rect.width / 2, ev?.clientY || rect.top + rect.height / 2);
      try { navigator.vibrate?.(12); } catch {}
      $('#mpHint', sh).textContent = count >= 15 ? '爆表了！' : count >= 6 ? '很強烈喔' : '繼續按，或等一下就會送出';
      clearTimeout(timer); timer = setTimeout(() => send(), 1600);
    };
    const flow = (html) => { $('#mdMain', sh).hidden = true; $('.mood-to', sh) && ($('.mood-to', sh).hidden = true); const f = $('#mdFlow', sh); f.hidden = false; f.innerHTML = html; return f; };
    const backBtn = '<button class="linkbtn small" id="mdBack">← 回到心情</button>';
    const bindBack = (f) => { $('#mdBack', f).onclick = () => { $('#mdFlow', sh).hidden = true; $('#mdMain', sh).hidden = false; $('.mood-to', sh) && ($('.mood-to', sh).hidden = false); $('#mdSub', sh).textContent = '按一下就會傳出去；連按越多下，代表越強烈。'; }; };

    // 自己寫心情
    $('#mdCustom', sh).onclick = () => {
      let pick = EMOJIS[0];
      const f = flow(`${backBtn}<p class="mg-title" style="margin-top:10px">選一個表情</p><div class="emoji-row">${EMOJIS.map((e, i) => `<button data-em="${i}" aria-pressed="${i === 0}">${e}</button>`).join('')}</div>
        <input class="input" id="mdText" maxlength="12" placeholder="例如：被會議淹沒、想吃甜的" style="margin-top:12px"><button class="btn block" id="mdGo" style="margin-top:12px">傳給${nameOf(target)}</button>`);
      bindBack(f);
      $$('[data-em]', f).forEach(b => b.onclick = () => { pick = EMOJIS[b.dataset.em]; $$('[data-em]', f).forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
      $('#mdText', f).focus();
      $('#mdGo', f).onclick = () => { const label = $('#mdText', f).value.trim(); if (!label) return toast('寫一下現在的心情'); body = { custom: { emoji: pick, label } }; emo = { emoji: pick, label }; count = 1; send(); };
    };

    // 說不出來：身體 → 強度與方向 → 候選詞
    $('#mdUnsure', sh).onclick = () => {
      const st = { body: [], level: 3, dir: null };
      $('#mdSub', sh).textContent = '說不出來很正常。我們先從身體開始，一步一步來。';
      const step1 = () => {
        const f = flow(`${backBtn}<p class="mg-title" style="margin-top:10px">1／3　身體哪裡最有感覺？（可以選幾個）</p>
          <div class="chips wrap">${(S.meta.bodyFeelings || []).map(x => `<button class="chip" data-body="${esc(x)}" aria-pressed="${st.body.includes(x)}">${esc(x)}</button>`).join('')}</div>
          <button class="btn block" id="s1" style="margin-top:14px">下一步</button>`);
        bindBack(f);
        $$('[data-body]', f).forEach(b => b.onclick = () => { const x = b.dataset.body; st.body = st.body.includes(x) ? st.body.filter(y => y !== x) : [...st.body, x].slice(0, 4); b.setAttribute('aria-pressed', String(st.body.includes(x))); });
        $('#s1', f).onclick = () => st.body.length ? step2() : toast('選一個最接近的就好');
      };
      const step2 = () => {
        const f = flow(`<button class="linkbtn small" id="b2">← 上一步</button><p class="mg-title" style="margin-top:10px">2／3　有多強烈？</p>
          <div class="level-row">${[1, 2, 3, 4, 5].map(n => `<button data-lv="${n}" aria-pressed="${n === st.level}">${n}</button>`).join('')}</div><div class="small muted level-cap"><span>一點點</span><span>快受不了</span></div>
          <p class="mg-title" style="margin-top:16px">現在比較想……</p>
          <div class="dir-list">${(S.meta.directions || []).map(d => `<button class="choice" data-dir="${d.id}"><b>${esc(d.label)}</b></button>`).join('')}</div>`);
        $('#b2', f).onclick = step1;
        $$('[data-lv]', f).forEach(b => b.onclick = () => { st.level = Number(b.dataset.lv); $$('[data-lv]', f).forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
        $$('[data-dir]', f).forEach(b => b.onclick = () => { st.dir = b.dataset.dir; step3(); });
      };
      const step3 = async () => {
        let words = [];
        try { words = await api(`/api/mood/words?body=${encodeURIComponent(st.body.join(','))}&dir=${st.dir}`); } catch {}
        const f = flow(`<button class="linkbtn small" id="b3">← 上一步</button><p class="mg-title" style="margin-top:10px">3／3　哪一個比較像現在的你？</p>
          <p class="small muted">不用很準，選最接近的。都不像也沒關係。</p>
          <div class="chips wrap">${words.map(w => `<button class="chip" data-word="${esc(w)}">${esc(w)}</button>`).join('')}<button class="chip ghost" data-word="">都不太像</button></div>`);
        $('#b3', f).onclick = step2;
        $$('[data-word]', f).forEach(b => b.onclick = () => {
          emo = { emoji: '🌀', label: '說不出來' }; count = 1;
          body = { unsure: { body: st.body, level: st.level, dir: st.dir, word: b.dataset.word || null } };
          send();
        });
      };
      step1();
    };
    drawEmos();
    $('#mpBtn', sh).onclick = press;
  });
}

// ---------- 語音通話：你說完 → 他想一下 → 用他的聲音回你 ----------
async function openCall(rel) {
  const P = ta(rel.frame), name = displayName(rel.frame);
  let st;
  try { st = await api(`/api/rels/${rel.id}/call/start`, { method: 'POST' }); }
  catch (e) { return toast(errMsg(e)); }
  const el = document.createElement('div');
  el.className = 'call-screen';
  el.innerHTML = `<div class="call-top"><div class="call-av">${avatar(rel.frame, 112, { season: false })}</div><h2>${esc(name)}</h2>
      <p class="call-time"><span id="ctT">0:00</span>・今天還能講 <span id="ctLeft">${Math.ceil(st.leftSec / 60)}</span> 分鐘</p></div>
    <p class="call-sub" id="ctSub">接通了。點下面的按鈕開始說話，說完再點一次。</p>
    <div class="call-bottom"><button class="call-mic" id="ctMic" aria-label="開始說話">${icon('mic')}</button>
      <button class="call-end" id="ctEnd" aria-label="掛斷">${icon('phone')}</button></div>`;
  document.body.appendChild(el);
  const t0 = Date.now();
  const tick = setInterval(() => { const sec = Math.round((Date.now() - t0) / 1000); $('#ctT', el).textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }, 1000);
  let rec = null, stream = null, chunks = [], recAt = 0, busy = false, audio = null, ended = false;
  let releaseSpeech = () => {};
  const setSub = (t) => { $('#ctSub', el).textContent = t; };
  const mic = $('#ctMic', el);
  const hang = async (reason) => {
    if (ended) return; ended = true;
    clearInterval(tick); try { rec?.stop(); } catch {} stream?.getTracks().forEach(t => t.stop()); audio?.pause();
    deviceSpeech.stop();
    releaseSpeech();
    try { await api(`/api/rels/${rel.id}/call/end`, { method: 'POST' }); } catch {}
    el.remove(); if (reason) toast(reason);
    if (location.hash === `#/chat/${rel.id}`) renderRoom(rel.id);
  };
  $('#ctEnd', el).onclick = () => hang();
  mic.onclick = async () => {
    if (busy) return;
    if (!rec) {
      busy = true; mic.disabled = true;
      releaseSpeech = deviceSpeech.hold();
      try {
      if (!navigator.mediaDevices?.getUserMedia) return toast('這個瀏覽器不能錄音');
      stream = stream || await navigator.mediaDevices.getUserMedia({ audio: true });
      if (ended) { stream.getTracks().forEach(t => t.stop()); releaseSpeech(); return; }
      audio?.pause();
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
      rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks = []; recAt = Date.now();
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => { if (!ended) send(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), rec.mimeType); else releaseSpeech(); };
      rec.onerror = () => { releaseSpeech(); stream?.getTracks().forEach(t => t.stop()); stream = null; rec = null; busy = false; mic.disabled = false; };
      rec.start(); mic.classList.add('on'); setSub('在聽你說……說完點一下');
      busy = false; mic.disabled = false;
      } catch { releaseSpeech(); stream?.getTracks().forEach(t => t.stop()); stream = null; rec = null; toast('無法錄音，請確認麥克風權限'); }
      finally { if (!rec) { releaseSpeech(); busy = false; mic.disabled = false; } }
    } else { try { rec.stop(); } catch { rec.onerror(); } }
  };
  const send = async (blob, mime) => {
    const dur = Math.round((Date.now() - recAt) / 1000);
    rec = null; mic.classList.remove('on');
    if (blob.size < 1500) { releaseSpeech(); return setSub('太短了，再說一次'); }
    busy = true; mic.disabled = true; setSub(`${P}在聽……`);
    const fd = new FormData();
    fd.append('voice', blob, (mime || '').includes('mp4') ? 'voice.m4a' : 'voice.webm');
    fd.append('duration', String(dur));
    try {
      const r = await api(`/api/rels/${rel.id}/call/turn`, { method: 'POST', form: fd });
      if (r.ended) return hang(r.reason || '通話結束了');
      if (typeof r.leftSec === 'number') $('#ctLeft', el).textContent = Math.max(0, Math.ceil(r.leftSec / 60));
      const said = (r.texts || []).join(' ');
      if (!said) { setSub('沒聽清楚，再說一次'); return; }
      setSub(`「${said}」`);
      $('#ctDevice', el)?.remove();
      if (r.deviceSpeech) {
        const box = document.createElement('div'); box.id = 'ctDevice';
        box.innerHTML = deviceSpeechButton(said); $('#ctSub', el).after(box);
      }
      if (r.audio) { audio = new Audio(r.audio); mic.classList.add('speaking'); await audio.play().catch(() => {}); await new Promise(res => { audio.onended = res; audio.onerror = res; }); mic.classList.remove('speaking'); }
      if (!r.deviceSpeech) setSub('換你說。點一下開始');
    } catch (e) { setSub(e.message); }
    finally { busy = false; mic.disabled = false; releaseSpeech(); }
  };
}

// ---------- 聊天室選單（像 LINE）----------
const THEMES = [['default', '預設'], ['night', '夜晚'], ['cafe', '咖啡廳'], ['sea', '海邊'], ['sakura', '櫻花'], ['forest', '森林']];
function openRoomMenu(rel) {
  const items = [['album', '📷', '相簿'], ['notes', '📝', '記事本'], ['story', '📖', '回憶錄'], ['search', '🔍', '搜尋'], ['theme', '🎨', '主題'], ['profile', '👤', '個人頁'], ['settings', '⚙️', '設定'], ['report', '💬', '回報問題']];
  openSheet(`<div class="rm-head">${avatar(rel.frame, 44)}<b>${esc(displayName(rel.frame))}</b></div>
    <div class="rm-grid">${items.map(([k, i, l]) => `<button data-rm="${k}"><span>${i}</span>${l}</button>`).join('')}</div>`, (sh, close) => {
    $$('[data-rm]', sh).forEach(b => b.onclick = () => {
      close();
      ({ album: () => openAlbum(rel), notes: () => openNotes(rel), story: () => { S.storyRel = rel.id; location.hash = '#/story'; },
        search: () => openSearch(rel), theme: () => openThemes(rel), profile: () => { location.hash = `#/profile/${rel.id}`; },
        settings: () => openCharSheet(rel), report: () => openReportSheet(rel) })[b.dataset.rm]();
    });
  });
}

async function openAlbum(rel) {
  const ok = sheetGuard();
  const items = await api(`/api/rels/${rel.id}/album`);
  if (!ok()) return;
  openSheet(`<h3>相簿</h3>${items.length ? `<div class="album">${items.map(p => {
    const src = p.media[0] || p.photo?.url;
    return src ? `<button data-a="${p.id}"><img src="${esc(src)}" alt="${esc(p.place || '')}" loading="lazy"></button>` : '';
  }).join('')}</div>` : `<p class="muted">你們分享的照片和明信片會收在這裡。</p>`}`, (sh) => {
    $$('[data-a]', sh).forEach(b => b.onclick = () => {
      const p = items.find(x => x.id === Number(b.dataset.a));
      openSheet(postcardHtml({ media: p.media[0], photo: p.photo, scene: p.scene, message: p.body || '', place: p.place, at: p.at, name: p.type === 'postcard' && !p.media[0] ? rel.frame.name : '', from: p.media[0] ? 'you' : 'him' }, { large: true }));
    });
  });
}

async function openNotes(rel) {
  const draw = async (sh) => {
    const notes = await api(`/api/rels/${rel.id}/notes`);
    $('#nlist', sh).innerHTML = notes.length ? notes.map(n => `<div class="nrow${n.done ? ' done' : ''}"><input type="checkbox" data-nd="${n.id}" ${n.done ? 'checked' : ''} aria-label="完成">
      <span class="grow">${esc(n.text)}<span class="small muted">・${n.author === 'user' ? '你' : esc(displayName(rel.frame))}寫的</span></span><button class="linkbtn small" data-nx="${n.id}">刪除</button></div>`).join('')
      : `<p class="muted small">約好要一起做的事、想一起去的地方，${ta(rel.frame)}也會記在這裡。</p>`;
    $$('[data-nd]', sh).forEach(c => c.onchange = async () => { await api(`/api/rels/${rel.id}/notes/${c.dataset.nd}`, { method: 'PATCH', body: { done: c.checked } }); draw(sh); });
    $$('[data-nx]', sh).forEach(b => b.onclick = async () => { await api(`/api/rels/${rel.id}/notes/${b.dataset.nx}`, { method: 'PATCH', body: { delete: true } }); draw(sh); });
  };
  const goals = await api(`/api/rels/${rel.id}/goals`);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
  const goalHtml = goals.filter(g => g.status === 'active' || g.status === 'done').map(g => `<div class="goal-row"><div class="grow"><b>${esc(g.title)}</b><div class="dots">${Array.from({ length: g.days }, (_, k) => `<i class="${k < g.done.length ? 'on' : ''}"></i>`).join('')}</div>
    <div class="small muted">${g.status === 'done' ? '完成了！' : `做到 ${g.done.length}/${g.days} 天・不用連續`}</div></div>
    ${g.status === 'active' ? `<button class="btn sm ${g.done.includes(today) ? 'ghost' : ''}" data-gd="${g.id}" ${g.done.includes(today) ? 'disabled' : ''}>${g.done.includes(today) ? '今天做到了' : '今天做到了？'}</button>` : ''}</div>`).join('');
  openSheet(`<h3>記事本</h3>${goalHtml ? `<p class="small muted">一起完成的小目標</p>${goalHtml}` : ''}<p class="small muted" style="margin-top:12px">你們的約定與清單</p><div id="nlist"></div>
    <div class="row-form"><input class="input" id="nnew" maxlength="40" placeholder="例如：下次一起去吃豆花"><button class="btn sm" id="nadd">新增</button></div>`, (sh) => {
    draw(sh);
    $$('[data-gd]', sh).forEach(b => b.onclick = async () => { const r = await api(`/api/rels/${rel.id}/goals/${b.dataset.gd}/done`, { method: 'POST' }); toast(r.finished ? '你們一起完成了！' : `${r.done}/${r.days}，很棒`); openNotes(rel); });
    $('#nadd', sh).onclick = async () => { const t = $('#nnew', sh).value.trim(); if (!t) return; await api(`/api/rels/${rel.id}/notes`, { method: 'POST', body: { text: t } }); $('#nnew', sh).value = ''; draw(sh); };
  });
}

function openSearch(rel) {
  const P = displayName(rel.frame);
  openSheet(`<h3>搜尋聊天紀錄</h3><input class="input" id="sq" placeholder="輸入關鍵字" autocomplete="off">
    <div class="small muted" style="margin:14px 0 6px">或依主題找你們聊過的事</div><div class="cat-row" id="stags"></div><div id="sres" style="margin-top:4px"></div>`, async (sh) => {
    let t, eps = [];
    const epText = (x) => esc(x.replaceAll('對方', '你'));
    const showEps = (tag) => {
      $$('[data-tag]', sh).forEach(b => b.classList.toggle('on', b.dataset.tag === tag));
      const list = eps.filter(e => e.tags.includes(tag));
      $('#sres', sh).innerHTML = list.map(e => `<button class="sres ep" data-ep="${e.id}"><div class="small muted">${dateStr(e.created_at)}・${e.tags.map(esc).join('、')}</div><div>${epText(e.summary)}</div></button>`).join('') || '<p class="muted small">這個主題還沒有</p>';
      $$('[data-ep]', sh).forEach(b => b.onclick = async () => {
        const rows = await api(`/api/rels/${rel.id}/episodes/${b.dataset.ep}`);
        b.insertAdjacentHTML('afterend', `<div class="ep-msgs">${rows.map(r => `<div class="small"><b>${r.sender === 'user' ? '你' : esc(P)}</b>：${esc(r.text || '')}</div>`).join('')}</div>`);
        b.onclick = null;
      });
    };
    try { eps = await api(`/api/rels/${rel.id}/episodes`); } catch {}
    const tags = [...new Set(eps.flatMap(e => e.tags))];
    $('#stags', sh).innerHTML = tags.length ? tags.map(x => `<button class="cat" data-tag="${esc(x)}">${esc(x)}</button>`).join('') : '<span class="small muted">多聊幾句之後，系統會把你們聊過的事依主題整理在這裡。</span>';
    $$('[data-tag]', sh).forEach(b => b.onclick = () => { $('#sq', sh).value = ''; showEps(b.dataset.tag); });
    $('#sq', sh).oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      const q = $('#sq', sh).value.trim();
      $$('[data-tag]', sh).forEach(b => b.classList.remove('on'));
      const rows = q ? await api(`/api/rels/${rel.id}/search?q=${encodeURIComponent(q)}`) : [];
      const hl = (x) => esc(x).replaceAll(esc(q), `<mark>${esc(q)}</mark>`);
      $('#sres', sh).innerHTML = q ? (rows.length ? rows.map(r => `<div class="sres"><div class="small muted">${dateStr(r.at)} ${hhmm(r.at)}・${r.sender === 'user' ? '你' : esc(P)}</div><div>${hl(r.text || '')}</div></div>`).join('') : '<p class="muted small">找不到</p>') : '';
    }, 250); };
  });
}

function openThemes(rel) {
  openSheet(`<h3>聊天室主題</h3><div class="theme-grid">${THEMES.map(([k, l]) => `<button data-th="${k}" aria-pressed="${(rel.theme || 'default') === k}"><span class="th-sw" data-theme="${k}"><i></i><i></i></span>${l}</button>`).join('')}</div>`, (sh, close) => {
    $$('[data-th]', sh).forEach(b => b.onclick = async () => {
      await api(`/api/rels/${rel.id}/theme`, { method: 'POST', body: { theme: b.dataset.th } });
      rel.theme = b.dataset.th; $('.room')?.setAttribute('data-theme', rel.theme); close();
    });
  });
}

function openCharSheet(rel) {
  const f = rel.frame, P = ta(f);
  const days = (f.schedule?.days || []).map(d => '日一二三四五六'[d]).join('、');
  openSheet(`
    <div style="display:flex;gap:14px;align-items:center;margin-bottom:12px">${avatar(f, 64, { lover: rel.pinned })}
      <div><h3 style="margin:0">${esc(displayName(f))}</h3><div class="small muted">${esc(f.age)} 歲・${esc(f.nationality)}・${esc(f.jobLabel)}</div>
      <div class="small muted">${esc(f.archetypeLabel || '')}・上班日 星期${esc(days)} ${esc(f.schedule?.start)}–${esc(f.schedule?.end)}</div></div></div>
    ${f.intro ? `<p class="hand" style="font-size:16px">${esc(f.intro)}</p>` : ''}
    ${rel.status === 'active' ? `
    <div class="section">
      <div class="row"><label for="star">特別關注</label><input type="checkbox" id="star" ${rel.starred ? 'checked' : ''}></div>
      <div class="row"><div class="grow">關係模式<div class="small muted" id="modeHelp"></div></div>
        <div class="seg" role="group"><button data-mode="practice" aria-pressed="${rel.mode === 'practice'}">練習</button><button data-mode="real" aria-pressed="${rel.mode === 'real'}" ${rel.stage < 1 ? 'disabled' : ''}>真實</button></div></div>
      ${rel.stage >= 3 ? `<div class="row"><label for="pin">置頂在聊天首頁</label><input type="checkbox" id="pin" ${rel.pinned ? 'checked' : ''}></div>` : ''}
    </div>
    ${rel.startType === 'friend' ? `<h2 style="margin-top:18px">你們共同的過去</h2><p class="small muted">這些是相遇時設定的回憶，和你們真正聊出來的記憶分開保存。</p>
      <textarea class="input" id="setmem" rows="4">${esc((rel.settingMemories || []).map(m => m.content).join('\n'))}</textarea>
      <button class="btn ghost sm" id="saveMem" style="margin-top:8px">儲存</button>` : ''}
    ${rel.canShare ? `<h2>分享${P}</h2><p class="small muted">只會分享${P}的個性與說話方式；你們的聊天和回憶永遠不會分享。</p><button class="btn ghost sm" id="share">讓其他人也能認識他</button>` : ''}
    <h2>其他</h2>
    <button class="btn danger sm" id="end">結束這段關係</button>` : `
    <div class="section">
      <div class="row"><label for="block">不想再遇到${P}</label><input type="checkbox" id="block" ${rel.blocked ? 'checked' : ''}></div>
    </div>
    <button class="btn danger sm" id="del">永久刪除這段故事</button>`}
    <p style="margin-top:18px"><button class="linkbtn small" id="reportIssue">聊天怪怪的？回報問題</button></p>
    <p class="small muted">${esc(f.name)}是 AI 角色。</p>`,
  (sheet, close) => {
    const modeHelp = () => {
      const m = $('[data-mode][aria-pressed="true"]', sheet)?.dataset.mode;
      $('#modeHelp', sheet) && ($('#modeHelp', sheet).textContent = rel.stage < 1 ? '成為朋友之後可以開啟真實模式' :
        m === 'real' ? `關係完全隱形，只能從${P}的言行感覺；${P}可能冷戰或提分手` : `會看到里程碑和輕提示，${P}不會跟你分手`);
    };
    modeHelp();
    $('#star', sheet) && ($('#star', sheet).onchange = (e) => api(`/api/rels/${rel.id}`, { method: 'PATCH', body: { starred: e.target.checked } }).then(() => { rel.starred = e.target.checked; }));
    $('#pin', sheet) && ($('#pin', sheet).onchange = (e) => api(`/api/rels/${rel.id}`, { method: 'PATCH', body: { pinned: e.target.checked } }));
    $$('[data-mode]', sheet).forEach(b => b.onclick = async () => {
      if (b.disabled) return;
      if (b.dataset.mode === 'real' && rel.mode !== 'real' && !confirm(`真實模式下，關係進度完全看不見，${P}也可能冷戰或提分手。要開啟嗎？`)) return;
      try {
        await api(`/api/rels/${rel.id}`, { method: 'PATCH', body: { mode: b.dataset.mode } });
        rel.mode = b.dataset.mode;
        $$('[data-mode]', sheet).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        modeHelp();
      } catch (e) { toast(errMsg(e)); }
    });
    $('#saveMem', sheet) && ($('#saveMem', sheet).onclick = async () => {
      await api(`/api/rels/${rel.id}/setting-memories`, { method: 'PUT', body: { items: $('#setmem', sheet).value.split('\n') } });
      toast('已儲存');
    });
    $('#share', sheet) && ($('#share', sheet).onclick = () => { close(); openShareSheet(rel); });
    $('#reportIssue', sheet).onclick = () => { close(); openReportSheet(rel); };
    $('#end', sheet) && ($('#end', sheet).onclick = async () => {
      if (!confirm(`要結束和${f.name}的關係嗎？${P}會留下一封信，你們的故事會保留在「我們的故事」。`)) return;
      await api(`/api/rels/${rel.id}/end`, { method: 'POST' });
      close(); renderRoom(rel.id);
    });
    $('#block', sheet) && ($('#block', sheet).onchange = (e) => api(`/api/rels/${rel.id}/block`, { method: 'POST', body: { blocked: e.target.checked } }));
    $('#del', sheet) && ($('#del', sheet).onclick = async () => {
      if (!confirm('永久刪除後，聊天、回憶、照片都會消失，不能復原。確定嗎？')) return;
      await api(`/api/rels/${rel.id}`, { method: 'DELETE' });
      close(); location.hash = '#/story';
    });
  });
}

function openReportSheet(rel) {
  openSheet(`<h3>回報問題</h3>
    <p class="small muted">例如：${ta(rel.frame)}太常問問題、語氣不像、記錯你的事、重複同樣的話、按鈕沒反應。說話方式和記錯的事會<b>馬上修正</b>，其他問題會交給開發的人。</p>
    <textarea class="input" id="rpText" rows="4" placeholder="發生了什麼事？"></textarea>
    <label class="check"><input type="checkbox" id="rpChat" checked><span>附上最近的 16 則對話，幫助我們找原因（只有負責測試的人看得到）</span></label>
    <button class="btn block" id="rpSend">送出</button>`, (sheet, close) => {
    $('#rpSend', sheet).onclick = async () => {
      const text = $('#rpText', sheet).value.trim();
      if (!text) return toast('寫一下發生了什麼');
      $('#rpSend', sheet).disabled = true;
      try { const r = await api(`/api/rels/${rel.id}/report-issue`, { method: 'POST', body: { text, includeChat: $('#rpChat', sheet).checked } }); close(); toast(r.applied || '收到了，謝謝你'); }
      catch (e) { $('#rpSend', sheet).disabled = false; toast(errMsg(e)); }
    };
  });
}

async function openShareSheet(rel) {
  const close = openSheet(`<p class="hand">正在整理${ta(rel.frame)}的樣子……</p>`);
  let d;
  const ok = sheetGuard();
  try { d = await api(`/api/rels/${rel.id}/share-preview`, { method: 'POST' }); } catch (e) { close(); return toast(errMsg(e)); }
  if (!ok()) return;
  close();
  openSheet(`<h3>分享前，確認一下${ta(rel.frame)}的人設</h3>
    <p class="small muted">其他人拿到的是一份複本，會從朋友期重新認識${ta(rel.frame)}。</p>
    <label class="field"><span>一句介紹</span><input class="input" id="s_intro" value="${esc(d.intro)}"></label>
    <label class="field"><span>核心性格</span><input class="input" id="s_traits" value="${esc(d.traits)}"></label>
    <label class="field"><span>說話方式</span><input class="input" id="s_speech" value="${esc(d.speech)}"></label>
    <label class="field"><span>口頭禪（用「、」分開）</span><input class="input" id="s_cp" value="${esc((d.catchphrases || []).join('、'))}"></label>
    <label class="field"><span>價值觀</span><input class="input" id="s_values" value="${esc(d.values)}"></label>
    <label class="field"><span>週末</span><input class="input" id="s_weekend" value="${esc(d.weekend)}"></label>
    <button class="btn block" id="pub">發布到角色廣場</button>`, (sheet, c2) => {
    $('#pub', sheet).onclick = async () => {
      const v = (k) => $(`#s_${k}`, sheet).value;
      try {
        await api(`/api/rels/${rel.id}/share`, { method: 'POST', body: { intro: v('intro'), traits: v('traits'), speech: v('speech'), catchphrases: v('cp').split(/[、,，]/).map(s => s.trim()).filter(Boolean), values: v('values'), weekend: v('weekend') } });
        c2(); toast('已分享到角色廣場；AI 審核通過的話，還會成為所有人都能認識的官方角色');
      } catch (e) { toast(errMsg(e)); }
    };
  });
}

// ======================================================================
// 探索：角色廣場
// ======================================================================
// ======================================================================
// 動態牆：他們自己發的生活動態
// ======================================================================
function feedCard(p) {
  const f = p.frame;
  return `<article class="fpost" data-post="${p.id}">
    <header><a href="#/profile/${p.relId}" class="fp-who">${avatar(f, 40, { season: false })}<span><b>${esc(displayName(f))}</b><time>${ago(p.at)}</time></span></a></header>
    <p class="fp-text">${esc(p.text)}</p>
    ${p.photo ? `<div class="fp-photo"><img src="${esc(p.photo.url)}" alt="" loading="lazy">${creditHtml(p.photo)}</div>` : ''}
    <div class="fp-actions"><button class="fp-like${p.liked ? ' on' : ''}" data-like="${p.id}" aria-pressed="${p.liked}" aria-label="按讚">${p.liked ? '♥' : '♡'}</button>
      <button class="fp-cbtn" data-cmt="${p.id}">留言${p.comments.length ? `・${p.comments.length}` : ''}</button></div>
    ${p.comments.length ? `<div class="fp-comments">${p.comments.map(c => `<div class="fp-c"><b>${c.sender === 'user' ? '你' : esc(displayName(f))}</b> ${esc(c.text)}</div>`).join('')}</div>` : ''}
  </article>`;
}

function myFeedCard(p) {
  return `<article class="fpost mine"><header><span class="fp-who">${meAvatar(40)}<span><b>你</b><time>${ago(p.at)}・${AUD[p.audience]}</time></span></span></header>
    ${p.text ? `<p class="fp-text">${esc(p.text)}</p>` : ''}${p.media ? `<div class="fp-photo"><img src="${esc(p.media)}" alt="" loading="lazy"></div>` : ''}
    <div class="fp-actions"><span class="small muted">${p.likes.length ? `♥ ${p.likes.map(esc).join('、')}` : '還沒有人按讚'}</span><button class="fp-cbtn" data-mp="${p.id}">查看</button></div>
    ${p.comments.length ? `<div class="fp-comments">${p.comments.map(c => `<div class="fp-c"><b>${esc(c.name)}</b> ${esc(c.text)}</div>`).join('')}</div>` : ''}</article>`;
}

async function renderFeed() {
  const draw = async () => {
    const [posts, stories, mine] = await Promise.all([api('/api/feed'), api('/api/stories'), api('/api/me/posts')]);
    if (S.me.counts === undefined) S.me = await api('/api/me');
    try { localStorage.setItem('feedSeen', String(posts[0]?.id || 0)); } catch {}
    $('a[data-tab="feed"] .tab-dot', tabs)?.remove();
    const groups = [...(stories.mine.length ? [{ mine: true, items: stories.mine }] : []), ...stories.chars];
    const all = [...posts.map(p => ({ ...p, _t: p.at })), ...mine.map(p => ({ ...p, _mine: true, _t: p.at }))].sort((a, b) => b._t - a._t);
    app.innerHTML = `<div class="page"><div class="me-top"><h1>動態</h1><button class="btn sm" id="fNew">＋ 發動態</button></div>
      <div class="st-row">
        <button class="st-circle mine" id="myStory"><span class="ring${stories.mine.length ? ' seen' : ' add'}">${meAvatar(58)}</span><span>${stories.mine.length ? '你的限動' : '新增限動'}</span></button>
        ${stories.chars.map((g, k) => `<button class="st-circle" data-sg="${k}"><span class="ring${g.items.every(i => i.seen) ? ' seen' : ''}">${avatar(g.frame, 58, { season: false })}</span><span>${esc(displayName(g.frame))}</span></button>`).join('')}
      </div>
      ${all.length ? all.map(p => p._mine ? myFeedCard(p) : feedCard(p)).join('') : `<div class="empty"><div class="empty-art">${sceneSVG('city', { label: '城市' })}</div><p class="muted">你認識的人發的生活動態會出現在這裡。${TA()}們會在午休、下班後、休假時分享自己的日常。</p></div>`}</div>`;
    $('#fNew').onclick = () => openPostComposer({ onDone: draw });
    $('#myStory').onclick = () => stories.mine.length ? openStoryViewer(groups, 0, draw) : openPostComposer({ story: true, onDone: draw });
    $$('[data-sg]').forEach(b => b.onclick = () => openStoryViewer(groups, Number(b.dataset.sg) + (stories.mine.length ? 1 : 0), draw));
    $$('[data-mp]').forEach(b => b.onclick = () => openMyPost(mine.find(x => x.id === Number(b.dataset.mp)), draw));
    $$('[data-like]').forEach(b => b.onclick = async () => {
      const r = await api(`/api/feed/${b.dataset.like}/like`, { method: 'POST' });
      b.classList.toggle('on', r.liked); b.textContent = r.liked ? '♥' : '♡'; b.setAttribute('aria-pressed', r.liked);
    });
    $$('[data-cmt]').forEach(b => b.onclick = () => {
      const p = posts.find(x => x.id === Number(b.dataset.cmt));
      openSheet(`<h3>留言給${esc(displayName(p.frame))}</h3><p class="small muted">${esc(p.text)}</p>
        <textarea class="input" id="cmt" rows="2" maxlength="200" placeholder="說點什麼…"></textarea>
        <button class="btn block" id="cmtGo" style="margin-top:10px">送出</button>`, (sh, close) => {
        $('#cmt', sh).focus();
        $('#cmtGo', sh).onclick = async () => {
          const text = $('#cmt', sh).value.trim(); if (!text) return;
          $('#cmtGo', sh).disabled = true;
          try { await api(`/api/feed/${p.id}/comment`, { method: 'POST', body: { text } }); close(); toast(`${ta(p.frame)}看到會回你`); draw(); } catch (e) { toast(errMsg(e)); $('#cmtGo', sh).disabled = false; }
        };
      });
    });
  };
  await draw();
  S.timers.push(setInterval(() => { if (document.visibilityState === 'visible' && !$('#sheet-root').innerHTML) draw().catch(() => {}); }, 30000));
}

// 動態分頁上的小紅點：有沒看過的新動態
async function refreshFeedDot() {
  try {
    const posts = await api('/api/feed');
    const seen = Number(localStorage.getItem('feedSeen') || 0);
    const a = $('a[data-tab="feed"]', tabs);
    if (a && posts[0] && posts[0].id > seen && !$('.tab-dot', a)) a.insertAdjacentHTML('beforeend', '<span class="tab-dot" aria-label="有新動態"></span>');
  } catch {}
}

async function renderExplore() {
  const list = await api('/api/templates');
  let cat = S.exploreCat || '';
  const draw = () => {
  const official = list.filter(t => t.kind === 'official' && inCat(t, cat));
  const shared = list.filter(t => t.kind === 'shared' && inCat(t, cat));
  const tile = (t) => `<button class="tile${t.portrait ? ' has-photo' : ''}" data-id="${esc(t.id)}">${t.portrait ? portraitThumb(t.portrait, t.frame.name) : avatar(t.frame, 52, { season: false })}
    <span class="nm">${esc(t.frame.name)}</span><span class="info">${esc(t.frame.jobLabel)}・${esc(t.frame.archetypeLabel || '')}</span>
    <span class="intro">${esc(t.frame.intro || '')}</span><span class="by">${t.kind === 'official' ? '官方角色' : `${esc(t.creator)} 塑造`}</span></button>`;
  const catInfo = (S.meta.categories || []).find(c => c.id === cat);
  app.innerHTML = `<div class="page"><h1>探索</h1>
    <button class="choice create-card" id="exCustom"><b>✏️ 自己捏一個</b><span>點選${TA()}的外型、職業和個性，聊天中會慢慢長成你喜歡的樣子</span></button>
    ${catChips(list, cat)}
    <h2 style="margin-top:0">${catInfo ? esc(catInfo.desc) : '住在這座城市裡的人'}</h2>
    ${official.length ? `<div class="grid">${official.map(tile).join('')}</div>` : `<div class="empty" style="padding:8px 0 16px"><div class="empty-art">${sceneSVG('city', { label: '城市' })}</div><p class="muted">這座城市裡的人，你都認識了。</p></div>`}
    <h2>大家塑造的人</h2>
    ${shared.length ? `<div class="grid">${shared.map(tile).join('')}</div>` : `<p class="muted">${cat ? '這個分類還沒有人分享。' : `還沒有人分享。你和${TA()}聊得夠熟之後，可以讓其他人也認識${TA()}。`}</p>`}
  </div>`;
  $$('[data-cat]').forEach(b => b.onclick = () => { cat = S.exploreCat = b.dataset.cat; draw(); });
  $('#exCustom').onclick = () => { Object.assign(M, { templateId: null, custom: null, frame: null, scenarioId: null, scenarioText: '', reunionRelId: null, mood: null, entry: 'person', opening: null, portrait: null }); location.hash = '#/meet/custom'; };
  $$('.tile').forEach(b => b.onclick = () => {
    const t = list.find(x => x.id === b.dataset.id);
    const f = t.frame;
    openSheet(`<div style="display:flex;gap:14px;align-items:center">${avatar(f, 64, { season: false })}<div><h3 style="margin:0">${esc(f.name)}</h3>
      <div class="small muted">${esc(f.age)} 歲・${esc(f.nationality)}・${esc(f.jobLabel)}・${esc(f.archetypeLabel || '')}</div></div></div>
      ${f.signature ? `<p class="signature" style="margin-top:12px">${esc(f.signature)}</p>` : ''}
      <p class="hand" style="font-size:17px;margin-top:14px">${esc(f.intro || '')}</p>
      <p class="small">${esc(f.traits || '')}</p>
      ${f.catchphrases?.length ? `<p class="small muted">常說：${f.catchphrases.map(x => `「${esc(x)}」`).join(' ')}</p>` : ''}
      ${t.kind === 'shared' ? `<p class="small muted">由 ${esc(t.creator)} 塑造。你拿到的是複本，${ta(f)}會從頭認識你。</p>` : ''}
      <button class="btn block" id="meetHim">認識${ta(f)}</button>
      ${t.kind === 'shared' ? '<p style="text-align:center;margin-top:12px"><button class="linkbtn small" id="report">檢舉這個角色</button></p>' : ''}`,
    (sheet, close) => {
      $('#meetHim', sheet).onclick = () => { close(); Object.assign(M, { templateId: t.id, frame: f, custom: null, reunionRelId: null, entry: 'person', opening: null, portrait: t.portrait || null }); location.hash = '#/meet/where'; };
      $('#report', sheet) && ($('#report', sheet).onclick = async () => {
        const reason = prompt('哪裡不適合？（例如：模仿真人、未成年設定）'); if (reason === null) return;
        await api(`/api/templates/${t.id}/report`, { method: 'POST', body: { reason } }); close(); toast('謝謝，我們會處理');
      });
    });
  });
  };
  draw();
}

// ======================================================================
// 我們的故事
// ======================================================================
async function renderStory() {
  const data = await api('/api/story');
  if (!data.length) {
    app.innerHTML = `<div class="page"><h1>我們的故事</h1><div class="empty"><div class="empty-art">${sceneSVG('album', { label: '相片' })}</div><p class="hand">故事還沒開始</p><p class="muted">分享照片、一起出門、${TA()}第一次叫你的小名，都會收在這裡。</p></div></div>`;
    return;
  }
  if (S.storyRel) { S.storySel = S.storyRel; S.storyRel = null; }
  const sel = S.storySel && data.find(d => d.rel.id === S.storySel) ? S.storySel : (data.find(d => d.rel.pinned) || data.find(d => d.rel.status === 'active') || data[0]).rel.id;
  S.storySel = sel;
  const cur = data.find(d => d.rel.id === sel);
  const items = cur.items;
  const milestones = items.filter(i => i.type === 'milestone');
  const photos = items.filter(i => i.type === 'photo');
  const places = {};
  photos.filter(p => p.place).forEach(p => { places[p.place] = places[p.place] || []; places[p.place].push(p); });
  const trips = items.filter(i => i.type === 'travelogue');
  const postcards = items.filter(i => i.type === 'postcard');
  const letter = items.find(i => i.type === 'letter');
  app.innerHTML = `<div class="page"><h1>我們的故事</h1>
    <div class="story-tabs">${data.map(d => `<button data-rel="${d.rel.id}" aria-pressed="${d.rel.id === sel}">${avatar(d.rel.frame, 48, { season: false, lover: d.rel.pinned })}<span>${esc(displayName(d.rel.frame))}${d.rel.status === 'ended' ? '・已結束' : ''}</span></button>`).join('')}</div>
    <p class="small muted">${dateStr(cur.rel.createdAt)} 相遇${cur.rel.status === 'ended' ? `・${dateStr(cur.rel.endedAt)} 分開` : ''}</p>
    ${letter ? `<h2>${ta(cur.rel.frame)}留給你的信</h2><div class="letter">${esc(letter.body)}</div>` : ''}
    ${cur.anniversaries?.length ? `<h2>紀念日</h2><div class="ann-list">${cur.anniversaries.map(a => `<div class="ann ${a.left === 0 ? 'today' : ''}"><span class="ann-ic">${{ his_birthday: '🎂', your_birthday: '🎉', together: '💗', met: '🌱' }[a.kind] || '📅'}</span>
      <span class="grow"><b>${esc(a.title)}</b><span class="small muted">${a.date.replace(/-/g, '.')}</span></span><span class="ann-left">${a.left === 0 ? '今天' : a.left === 1 ? '明天' : `還有 ${a.left} 天`}</span></div>`).join('')}</div>` : ''}
    <h2>回憶錄</h2>
    ${cur.memoir.map(ch => ch.more ? `<p class="mm-more">還有更多回憶，等你們一起寫下去。</p>` : `<div class="mm-ch"><div class="mm-head"><b>${esc(ch.title)}</b><span class="small muted">${ch.unlocked}／${ch.total}</span></div>
      <div class="mm-grid">${ch.cards.map(c => c.unlocked
        ? `<div class="mm-card"><div class="mm-t">${esc(c.title)}</div><time>${dateStr(c.at)}</time></div>`
        : `<div class="mm-card locked" aria-label="還沒解鎖的回憶"><div class="mm-q">？？</div></div>`).join('')}</div></div>`).join('')}
    <h2>回憶地圖</h2>
    ${Object.keys(places).length ? `<div class="places">${Object.entries(places).map(([name, ps]) => `<div class="place"><span class="pin"><b>${ps.length}</b></span><span class="grow"><div class="nm">${esc(name)}</div><div class="small muted">${dateStr(ps.at(-1).at)} 第一次一起看</div></span></div>`).join('')}</div>` : `<p class="muted small">傳景色給${ta(cur.rel.frame)}，告訴${ta(cur.rel.frame)}是哪裡，就會記在這裡。</p>`}
    <h2>明信片</h2>
    ${postcards.length ? `<div class="pc-grid">${postcards.map(p => `<button class="pc-thumb" data-pc="${p.id}">${postcardHtml({ media: p.media[0], photo: p.photo, scene: p.scene, message: p.body, place: p.place, at: p.at, name: p.scene ? cur.rel.frame.name : '', from: p.scene ? 'him' : 'you' })}</button>`).join('')}</div>`
      : `<p class="muted small">你傳很美的風景照時，${ta(cur.rel.frame)}偶爾會做成明信片；${ta(cur.rel.frame)}休假時也會寄明信片給你。</p>`}
    <h2>相簿</h2>
    ${photos.length ? `<div class="album">${photos.map(p => `<button data-photo="${p.id}"><img src="${p.media[0]}" alt="${esc(p.place || '你分享的照片')}" loading="lazy"></button>`).join('')}</div>` : `<p class="muted small">你分享給${ta(cur.rel.frame)}的照片會在這裡。</p>`}
    <h2>遊記</h2>
    ${trips.length ? trips.map(t => `<div class="trip">${t.media[0] ? `<img src="${t.media[0]}" alt="">` : ''}<div class="body"><div class="t">${esc(t.title)}</div>
      <div class="small muted">${dateStr(t.at)}${t.place ? `・${esc(t.place)}` : ''}</div><p>${esc(t.body)}</p>
      <button class="btn ghost sm" data-card="${t.id}">做成分享圖卡</button></div></div>`).join('') : `<p class="muted small">跟${ta(cur.rel.frame)}說要出門，${ta(cur.rel.frame)}會問你要不要帶${ta(cur.rel.frame)}一起去。</p>`}
    ${milestones.length ? `<p style="margin-top:20px"><button class="btn ghost sm" id="msCard">把最新的里程碑做成圖卡</button></p>` : ''}
  </div>`;
  $$('[data-rel]').forEach(b => b.onclick = () => { S.storySel = b.dataset.rel; renderStory(); });
  $$('[data-pc]').forEach(b => b.onclick = () => {
    const p = postcards.find(x => String(x.id) === b.dataset.pc);
    const c = { media: p.media[0], photo: p.photo, scene: p.scene, message: p.body, place: p.place, at: p.at, name: p.scene ? cur.rel.frame.name : '', from: p.scene ? 'him' : 'you' };
    openSheet(`${postcardHtml(c, { large: true })}<button class="btn ghost block" id="pcShare" style="margin-top:14px">做成分享圖卡</button>`, (sheet) => {
      $('#pcShare', sheet).onclick = () => makeShareCard({ hue: cur.rel.frame.hue, kicker: p.scene ? `${cur.rel.frame.name}寄來的明信片` : `寄給${cur.rel.frame.name}的風景`, title: p.place || '明信片', body: p.body, date: dateStr(p.at), photo: p.media[0] || p.photo?.url });
    });
  });
  $$('[data-photo]').forEach(b => b.onclick = () => {
    const p = photos.find(x => String(x.id) === b.dataset.photo);
    openSheet(`<img src="${p.media[0]}" alt="" style="width:100%;border-radius:14px"><p class="hand" style="font-size:17px">${esc(p.place || '')}</p><p class="small muted">${dateStr(p.at)}</p>`);
  });
  $$('[data-card]').forEach(b => b.onclick = () => {
    const t = trips.find(x => String(x.id) === b.dataset.card);
    makeShareCard({ hue: cur.rel.frame.hue, kicker: `和${cur.rel.frame.name}的遊記`, title: t.title, body: t.body, date: dateStr(t.at), photo: t.media[0] });
  });
  $('#msCard') && ($('#msCard').onclick = () => {
    const m = milestones[0];
    makeShareCard({ hue: cur.rel.frame.hue, kicker: `我和${cur.rel.frame.name}`, title: `今天，${m.title}`, body: '', date: dateStr(m.at) });
  });
}

// 9:16 限動圖卡
async function makeShareCard({ hue, kicker, title, body, date, photo }) {
  const W = 1080, H = 1920;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  await document.fonts.load('700 80px "LXGW WenKai TC"').catch(() => {});
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, `hsl(${hue} 45% 88%)`); grad.addColorStop(1, `hsl(${(hue + 40) % 360} 40% 72%)`);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  let y = 260;
  if (photo) {
    const img = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = photo; });
    if (img) {
      const bw = 880, bh = 880, k = Math.max(bw / img.width, bh / img.height);
      g.save(); roundRect(g, 100, 200, bw, bh, 48); g.clip();
      g.drawImage(img, 100 + (bw - img.width * k) / 2, 200 + (bh - img.height * k) / 2, img.width * k, img.height * k);
      g.restore(); y = 1180;
    }
  }
  g.fillStyle = '#26223A';
  g.font = '40px "LXGW WenKai TC", serif'; g.globalAlpha = .7; g.fillText(kicker, 100, y); g.globalAlpha = 1;
  g.font = '700 84px "LXGW WenKai TC", serif'; y = wrapText(g, title, 100, y + 110, 880, 110);
  if (body) { g.font = '44px "LXGW WenKai TC", serif'; y = wrapText(g, body, 100, y + 40, 880, 72, photo ? 5 : 12); }
  g.font = '34px "Noto Sans TC", sans-serif'; g.globalAlpha = .6; g.fillText(`${date}・伴旅 WithU`, 100, H - 140); g.globalAlpha = 1;
  c.toBlob(async (blob) => {
    const file = new File([blob], 'story-card.png', { type: 'image/png' });
    track('share_card', {});
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch {} }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'story-card.png'; a.click();
  }, 'image/png');
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function wrapText(g, text, x, y, maxW, lh, maxLines = 99) {
  let line = '', lines = 0;
  for (const ch of text.replace(/\n/g, '')) {
    if (g.measureText(line + ch).width > maxW) { g.fillText(line, x, y); y += lh; line = ch; if (++lines >= maxLines) return y; }
    else line += ch;
  }
  if (line) { g.fillText(line, x, y); y += lh; }
  return y;
}

// ======================================================================
// 我
// ======================================================================
const COMING = [
  { key: 'voice_pack', name: '聲線包', desc: '換一種聲線說話' },
  { key: 'anniversary', name: '紀念日劇情', desc: '生日、交往紀念日的限定劇情與語音' },
  { key: 'outfit', name: '季節穿搭', desc: '頭像換上當季造型' },
  { key: 'theme', name: '聊天室主題', desc: '換一個屬於你們的聊天背景' },
];

// ======================================================================
// 我的主頁（像 IG）
// ======================================================================
const STATUS_PRESETS = [['😴', '好累'], ['💼', '忙碌中'], ['🍜', '想吃宵夜'], ['🎉', '心情很好'], ['🌧', '有點低落'], ['📚', '專心中'], ['🏃', '出門中'], ['🤒', '不太舒服']];
function meAvatar(size = 86) {
  return S.me.avatar ? `<span class="avatar me-av" style="--s:${size}px"><img src="${esc(S.me.avatar)}" alt=""></span>`
    : `<span class="avatar me-av initial" style="--s:${size}px"><b>${esc((S.me.nickname || '我').slice(0, 1))}</b></span>`;
}
const AUD = { all: '所有人', lover: '只給戀人', some: '指定的人' };

async function renderMe() {
  S.me = await api('/api/me');
  const posts = await api('/api/me/posts');
  const st = S.me.status;
  app.innerHTML = `<div class="page">
    <div class="me-top"><h1>${esc(S.me.nickname)}</h1><a class="icon-btn" href="#/settings" aria-label="設定"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M4.2 7.4l2 1.2M17.8 15.4l2 1.2M4.2 16.6l2-1.2M17.8 8.6l2-1.2"/></svg></a></div>
    <div class="me-head"><button class="me-avbtn" id="avBtn" aria-label="換大頭貼">${meAvatar()}</button><input type="file" id="avIn" accept="image/*" hidden>
      <div class="me-stats"><div><b>${S.me.counts.posts}</b><span>動態</span></div><div><b>${S.me.counts.rels}</b><span>認識的人</span></div></div></div>
    <div class="me-bio"><b>${esc(S.me.callName)}</b>${S.me.bio ? `<p>${esc(S.me.bio)}</p>` : ''}</div>
    <button class="me-status" id="stBtn">${st ? `<span>${esc(st.emoji)} ${esc(st.text)}</span><time>${ago(st.at)}</time>` : '<span class="muted">＋ 設定你現在的狀態</span>'}</button>
    <p class="small muted" style="margin:6px 2px 0">狀態 24 小時後自動消失；你認識的人看得到，會依你的狀態關心你。</p>
    <div class="me-actions"><button class="btn ghost sm" id="editBtn">編輯個人檔案</button><button class="btn sm" id="newPost">＋ 發動態</button></div>
    <div class="me-grid">${posts.length ? posts.map(p => `<button class="me-tile" data-p="${p.id}">${p.media ? `<img src="${esc(p.media)}" alt="" loading="lazy">` : `<span>${esc((p.text || '').slice(0, 40))}</span>`}${p.likes.length ? `<i>♥ ${p.likes.length}</i>` : ''}</button>`).join('') : '<p class="muted small" style="grid-column:1/-1;text-align:center;padding:20px 0">還沒有動態。發一則，讓他們知道你最近過得怎樣。</p>'}</div>
  </div>`;
  $('#avBtn').onclick = () => $('#avIn').click();
  $('#avIn').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('photo', await shrinkImage(f, 512), 'av.jpg'); await api('/api/me/avatar', { method: 'POST', form: fd }); renderMe(); };
  $('#stBtn').onclick = () => openStatusSheet();
  $('#editBtn').onclick = () => openSheet(`<h3>編輯個人檔案</h3>
    <label class="field"><span>暱稱</span><input class="input" id="eNick" maxlength="16" value="${esc(S.me.nickname)}"></label>
    <label class="field"><span>希望怎麼被稱呼</span><input class="input" id="eCall" maxlength="16" value="${esc(S.me.callName)}"></label>
    <label class="field"><span>簡介</span><textarea class="input" id="eBio" rows="2" maxlength="80" placeholder="例如：愛喝拿鐵的社畜，週末想去海邊">${esc(S.me.bio)}</textarea></label>
    <button class="btn block" id="eSave">儲存</button>`, (sh, close) => {
    $('#eSave', sh).onclick = async () => { await api('/api/me', { method: 'PATCH', body: { nickname: $('#eNick', sh).value, callName: $('#eCall', sh).value, bio: $('#eBio', sh).value } }); close(); renderMe(); };
  });
  $('#newPost').onclick = () => openPostComposer({ onDone: renderMe });
  $$('[data-p]').forEach(b => b.onclick = () => openMyPost(posts.find(x => x.id === Number(b.dataset.p)), renderMe));
}

function openStatusSheet(onDone) {
  openSheet(`<h3>你現在的狀態</h3><div class="st-grid">${STATUS_PRESETS.map(([e, t]) => `<button data-st="${t}" data-em="${e}">${e} ${t}</button>`).join('')}</div>
    <div class="row-form" style="margin-top:12px"><input class="input" id="stTxt" maxlength="30" placeholder="或自己寫，例如：在趕報告"><button class="btn sm" id="stGo">設定</button></div>
    ${S.me.status ? '<button class="linkbtn small" id="stClear" style="margin-top:12px">清除狀態</button>' : ''}`, (sh, close) => {
    const set = async (emoji, text) => { await api('/api/me/status', { method: 'POST', body: { emoji, text } }); close(); toast(text ? '狀態更新了' : '已清除'); (onDone || renderMe)(); };
    $$('[data-st]', sh).forEach(b => b.onclick = () => set(b.dataset.em, b.dataset.st));
    $('#stGo', sh).onclick = () => { const t = $('#stTxt', sh).value.trim(); if (t) set('💬', t); };
    $('#stClear', sh) && ($('#stClear', sh).onclick = () => set('', ''));
  });
}

async function openPostComposer({ story = false, onDone } = {}) {
  const ok = sheetGuard();
  const rels = (S.rels.length ? S.rels : await api('/api/rels')).filter(r => r.status === 'active');
  if (!ok()) return;
  let file = null;
  openSheet(`<h3>發${story ? '限時動態' : '動態'}</h3>
    <div class="seg" style="margin-bottom:12px"><button data-kind="0" aria-pressed="${!story}">動態</button><button data-kind="1" aria-pressed="${story}">限時動態（24 小時）</button></div>
    <textarea class="input" id="pTxt" rows="3" maxlength="300" placeholder="最近在幹嘛？"></textarea>
    <div class="row-form" style="margin-top:8px"><button class="btn ghost sm" id="pPhoto">📷 加照片</button><span class="small muted" id="pPhotoName"></span><input type="file" id="pIn" accept="image/*" hidden></div>
    <label class="field" style="margin-top:12px"><span>誰看得到</span><select class="input" id="pAud"><option value="all">你認識的所有人</option><option value="lover">只給戀人</option><option value="some">指定的人…</option></select></label>
    <div id="pSome" hidden>${rels.map(r => `<label class="row"><span class="grow">${esc(displayName(r.frame))}</span><input type="checkbox" value="${r.id}"></label>`).join('')}</div>
    <button class="btn block" id="pGo" style="margin-top:12px">發布</button>`, (sh, close) => {
    $$('[data-kind]', sh).forEach(b => b.onclick = () => { story = b.dataset.kind === '1'; $$('[data-kind]', sh).forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
    $('#pPhoto', sh).onclick = () => $('#pIn', sh).click();
    $('#pIn', sh).onchange = (e) => { file = e.target.files[0] || null; $('#pPhotoName', sh).textContent = file ? '已選一張照片' : ''; };
    $('#pAud', sh).onchange = (e) => { $('#pSome', sh).hidden = e.target.value !== 'some'; };
    $('#pGo', sh).onclick = async () => {
      const text = $('#pTxt', sh).value.trim();
      if (!text && !file) return toast('寫點什麼，或放一張照片');
      const fd = new FormData();
      fd.append('text', text); fd.append('story', story ? '1' : '0');
      const aud = $('#pAud', sh).value;
      fd.append('audience', aud === 'some' ? JSON.stringify($$('#pSome input:checked', sh).map(i => i.value)) : aud);
      if (file) fd.append('photo', await shrinkImage(file), 'post.jpg');
      $('#pGo', sh).disabled = true;
      try { await api('/api/me/posts', { method: 'POST', form: fd }); close(); toast('發布了'); track('user_post', { story }); onDone?.(); } catch (e) { toast(errMsg(e)); $('#pGo', sh).disabled = false; }
    };
  });
}

function openMyPost(p, onDone) {
  openSheet(`${p.media ? `<img src="${esc(p.media)}" alt="" style="width:100%;border-radius:14px">` : ''}
    ${p.text ? `<p class="fp-text">${esc(p.text)}</p>` : ''}<p class="small muted">${dateStr(p.at)} ${hhmm(p.at)}・${AUD[p.audience]}</p>
    ${p.likes.length ? `<p class="small">♥ ${p.likes.map(esc).join('、')}</p>` : ''}
    ${p.comments.map(c => `<div class="fp-c"><b>${esc(c.name)}</b> ${esc(c.text)}</div>`).join('')}
    <button class="linkbtn small" id="pDel" style="margin-top:14px">刪除這則</button>`, (sh, close) => {
    $('#pDel', sh).onclick = async () => { if (!confirm('刪除這則動態？')) return; await api(`/api/me/posts/${p.id}`, { method: 'DELETE' }); close(); onDone?.(); };
  });
}

// 限時動態檢視：點右邊下一則、左邊上一則；他的限動可以直接回覆（會傳到聊天室）
function openStoryViewer(groups, start = 0, onClose) {
  let gi = start, ii = 0, timer = null;
  const root = document.createElement('div');
  root.className = 'story-view';
  document.body.appendChild(root);
  const close = () => { clearTimeout(timer); root.remove(); onClose?.(); };
  const show = () => {
    const g = groups[gi]; if (!g) return close();
    const it = g.items[ii]; if (!it) { gi++; ii = 0; return show(); }
    clearTimeout(timer);
    if (g.relId && it.id) api(`/api/stories/${it.id}/seen`, { method: 'POST' }).catch(() => {});
    const bg = it.photo?.url || it.media;
    root.innerHTML = `<div class="sv-bars">${g.items.map((_, k) => `<i class="${k < ii ? 'done' : k === ii ? 'now' : ''}"></i>`).join('')}</div>
      <header class="sv-head">${g.mine ? meAvatar(32) : avatar(g.frame, 32, { season: false })}<b>${esc(g.mine ? '你的限時動態' : displayName(g.frame))}</b><time>${ago(it.at)}</time><button class="sv-x" aria-label="關閉">✕</button></header>
      <div class="sv-body${bg ? '' : ' text-only'}">${bg ? `<img src="${esc(bg)}" alt="">${it.photo ? creditHtml(it.photo) : ''}` : ''}${it.text ? `<p class="sv-text">${esc(it.text)}</p>` : ''}</div>
      <button class="sv-nav prev" aria-label="上一則"></button><button class="sv-nav next" aria-label="下一則"></button>
      ${g.mine ? `<footer class="sv-foot small">${it.viewers?.length ? `${it.viewers.length} 人看過` : '還沒有人看過'}</footer>`
        : `<form class="sv-reply"><input placeholder="回覆${esc(displayName(g.frame))}…" maxlength="200"><button>送出</button></form>`}`;
    $('.sv-x', root).onclick = close;
    $('.sv-nav.next', root).onclick = () => { ii++; show(); };
    $('.sv-nav.prev', root).onclick = () => { if (ii > 0) ii--; else if (gi > 0) { gi--; ii = 0; } show(); };
    const form = $('.sv-reply', root);
    if (form) {
      $('input', form).onfocus = () => clearTimeout(timer);
      form.onsubmit = async (e) => {
        e.preventDefault(); const text = $('input', form).value.trim(); if (!text) return;
        try { await api(`/api/rels/${g.relId}/messages`, { method: 'POST', body: { text, storyRef: it.id } }); toast(`已傳給${ta(g.frame)}`); track('story_reply', {}); onClose = null; close(); location.hash = `#/chat/${g.relId}`; } catch (err) { toast(errMsg(err)); }
      };
    }
    timer = setTimeout(() => { ii++; show(); }, 6000);
  };
  show();
}

async function renderSettings() {
  S.me = await api('/api/me');
  const st = S.me.settings || {};
  const pushOn = 'Notification' in window && Notification.permission === 'granted';
  app.innerHTML = `<div class="page"><a class="icon-btn back" href="#/me" aria-label="回到我的主頁">${icon('back')}</a><h1>設定</h1>
    <div class="section">
      <div class="row"><span class="grow">暱稱</span><input class="input" id="nick" style="max-width:55%" value="${esc(S.me.nickname)}"></div>
      <div class="row"><span class="grow">對方怎麼稱呼你</span><input class="input" id="call" style="max-width:55%" value="${esc(S.me.callName)}"></div>
      <div class="row"><span class="grow">你是</span><div class="seg">${[['female', '女生'], ['male', '男生'], ['other', '不想說']].map(([v, l]) => `<button data-gd="${v}" aria-pressed="${S.me.gender === v}">${l}</button>`).join('')}</div></div>
      <div class="row"><span class="grow">想遇見<div class="small muted">影響探索和相遇推薦</div></span><div class="seg">${[['male', '男生'], ['female', '女生'], ['any', '都可以']].map(([v, l]) => `<button data-sk="${v}" aria-pressed="${S.me.seeks === v}">${l}</button>`).join('')}</div></div>
    </div>

    <h2>系統主題</h2>
    <div class="theme-pick">${APP_THEMES.map(([k, l, d]) => `<button data-at="${k}" aria-pressed="${(st.appTheme || 'milk') === k}"><span class="tp-art tp-${k}">${mascotSVG(k, 'happy')}</span><b>${l}</b><span class="small muted">${d}</span></button>`).join('')}</div>

    <h2>通知</h2>
    <div class="section">
      <div class="row"><div class="grow">有新訊息時通知我<div class="small muted">${isIOS() && !isStandalone() ? 'iPhone 需要先「加入主畫面」' : S.me.pushKey ? '' : '伺服器尚未設定推播'}</div></div>
        <button class="btn sm ${pushOn ? 'ghost' : ''}" id="push" ${!S.me.pushKey ? 'disabled' : ''}>${pushOn ? '已開啟' : '開啟'}</button></div>
      <div class="row"><label for="sugg" class="grow">顯示回覆方向<div class="small muted">不知道怎麼回的時候，點一下幫你寫好一句</div></label><input type="checkbox" id="sugg" ${st.showSuggestions !== false ? 'checked' : ''}></div>
      <div class="row"><label for="owl" class="grow">我是夜貓／輪班<div class="small muted">打開後角色會比較晚睡、半夜比較常醒著陪你；勿擾時段會改到白天（可以再自己調）</div></label><input type="checkbox" id="owl" ${st.nightOwl ? 'checked' : ''}></div>
      <div class="row"><label for="rdelay" class="grow">忙的時候晚點回<div class="small muted">上班、睡覺時會晚一點才回你，比較像真人</div></label><input type="checkbox" id="rdelay" ${st.realisticDelay !== false ? 'checked' : ''}></div>
      <div class="row"><span class="grow">頭像畫風</span><div class="seg">${[['auto', 'AI 人像'], ['real', '寫實插畫'], ['anime', '二次元'], ['photo', '生活照']].map(([v, l]) => `<button data-ps="${v}" aria-pressed="${(st.portraitStyle || 'auto') === v}">${l}</button>`).join('')}</div></div>
      <div class="row"><span class="grow">通知預覽</span><div class="seg"><button data-np="full" aria-pressed="${st.notifyPreview !== 'discreet'}">顯示內容</button><button data-np="discreet" aria-pressed="${st.notifyPreview === 'discreet'}">只顯示有新訊息</button></div></div>
      <div class="row"><label for="discreet" class="grow">低調模式<div class="small muted">名字和頭像改成被看到也不尷尬的樣子</div></label><input type="checkbox" id="discreet" ${st.discreetNames ? 'checked' : ''}></div>
    </div>

    <h2>${TA()}主動找你</h2>
    <div class="section">
      <div class="row"><span class="grow">頻率</span><div class="seg">${[['low', '少一點'], ['normal', '剛好'], ['high', '多一點']].map(([v, l]) => `<button data-lv="${v}" aria-pressed="${(st.proactiveLevel || 'normal') === v}">${l}</button>`).join('')}</div></div>
      <div class="row"><span class="grow">每天最多</span><select class="input" id="cap" style="max-width:110px">${[2, 4, 6, 8, 12].map(n => `<option ${Number(st.dailyCap || 6) === n ? 'selected' : ''}>${n}</option>`).join('')}</select><span>則</span></div>
      <div class="row"><span class="grow">勿擾時段</span><input type="time" class="input" id="dndS" style="max-width:110px" value="${esc(st.dndStart || '23:30')}"><span>–</span><input type="time" class="input" id="dndE" style="max-width:110px" value="${esc(st.dndEnd || '07:30')}"></div>
      <div class="row"><span class="grow">平常吃午餐</span><input type="time" class="input" id="lunch" style="max-width:110px" value="${esc(st.lunchAt || '12:15')}"></div>
      <div class="row"><span class="grow">平常吃晚餐</span><input type="time" class="input" id="dinner" style="max-width:110px" value="${esc(st.dinnerAt || '19:00')}"></div>
    </div>
    <p class="small muted">你在聊天中說「白天別吵我」，${TA()}也會遵守。</p>

    <h2>即將推出</h2>
    <p class="small muted">測試期間所有功能都開放。下面這些還在做，點一下告訴我們你有沒有興趣。</p>
    <div class="section">${COMING.map(c => `<div class="row"><span class="grow">${c.name}<div class="small muted">${c.desc}</div></span><button class="btn ghost sm" data-coming="${c.key}">想要</button></div>`).join('')}</div>

    <h2>隱私與資料</h2>
    <div class="section">
      <div class="row"><span class="grow">登入碼<div class="small muted">換裝置時用它回來</div></span><code>${esc(S.me.recoveryCode)}</code><button class="btn ghost sm" id="copyCode">複製</button><button class="btn ghost sm" id="keepCode">存到瀏覽器</button></div>
      <div class="row"><span class="grow">下載我的資料</span><a class="btn ghost sm" href="/api/me/export" download>下載</a></div>
      <div class="row"><span class="grow">刪除帳號與所有資料</span><button class="btn danger sm" id="delAll">刪除</button></div>
      <div class="row"><span class="grow">系統整理的相處偏好<div class="small muted">${S.me.prefs?.likes?.length || S.me.prefs?.dislikes?.length ? [...(S.me.prefs.likes || []).map(x => '喜歡' + x.replace(/^喜歡/, '')), ...(S.me.prefs.dislikes || []).map(x => x.startsWith('不喜歡') ? x : '不喜歡' + x)].map(esc).join('・') : '還沒有。聊久一點，系統會整理你喜歡的聊天方式，讓新認識的人也懂你。'}<br>只記說話方式，不記你的私事。</div></span>${S.me.prefs ? '<button class="btn ghost sm" id="clrPrefs">清除</button>' : ''}</div>
      <div class="row"><span class="grow">聊天口味<div class="small muted">訊息長短、熟起來的速度、誰帶話題</div></span><button class="btn ghost sm" id="tasteBtn">調整</button></div>
      <div class="row"><label for="fbc" class="grow">用我的回饋改善角色說話<div class="small muted">長按${TA()}說的話可以評「很像真人／怪怪的」；你說「什麼意思？」時也會記下前一句。只存那幾句、去掉名字</div></label><input type="checkbox" id="fbc" ${st.feedbackConsent ? 'checked' : ''}></div>
      <div class="row"><span class="grow">使用說明<div class="small muted">再帶你逛一次伴旅</div></span><button class="btn ghost sm" id="replayTour">看一次</button></div>
      <div class="row"><span class="grow">更新內容<div class="small muted">最近一次更新：${LATEST_NEWS}</div></span><button class="btn ghost sm" id="replayNews">看一次</button></div>
      <div class="row"><span class="grow">隱私權政策與使用條款</span><a class="btn ghost sm" href="/privacy" target="_blank">查看</a></div>
    </div>
    <p class="small muted">${TA()}看得到的記憶不會顯示成清單；${TA()}記錯時直接告訴${TA()}就好，請${TA()}「忘掉」某件事，${TA()}也會真的刪除。對話會傳送到 OpenAI（美國）處理以產生回覆。</p>

    <h2>關於</h2>
    <div class="section">
      <div class="row"><span class="grow">這裡的角色都是 AI，不是真人。</span></div>
      <div class="row"><span class="grow">需要有人說說話</span><a class="btn ghost sm" href="tel:1925">安心專線 1925</a></div>
      <div class="row"><span class="grow">意見回饋</span><button class="btn ghost sm" id="fb">寫給我們</button></div>
      <div class="row"><span class="grow">登出這個裝置</span><button class="btn ghost sm" id="logout">登出</button></div>
    </div>
    <p class="small muted" style="text-align:center">伴旅 WithU・測試版</p>
  </div>`;

  const save = async (patch) => {
    try {
      await api('/api/me', { method: 'PATCH', body: patch });
      S.me = await api('/api/me');
      toast('已儲存');
    } catch (e) { toast(errMsg(e)); }
  };
  const saveSettings = (s) => save({ settings: s });
  $('#nick').onchange = (e) => save({ nickname: e.target.value });
  $('#call').onchange = (e) => save({ callName: e.target.value });
  $$('[data-gd]').forEach(b => b.onclick = () => { $$('[data-gd]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); save({ gender: b.dataset.gd }); });
  $$('[data-sk]').forEach(b => b.onclick = () => { $$('[data-sk]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); save({ seeks: b.dataset.sk }).then(() => renderSettings()); });
  $$('[data-np]').forEach(b => b.onclick = () => { $$('[data-np]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); saveSettings({ notifyPreview: b.dataset.np }); });
  $('#sugg').onchange = (e) => saveSettings({ showSuggestions: e.target.checked });
  $('#rdelay').onchange = (e) => saveSettings({ realisticDelay: e.target.checked });
  $('#fbc').onchange = (e) => saveSettings({ feedbackConsent: e.target.checked });
  $('#tasteBtn').onclick = () => {
    const tst = { ...(S.me.settings.chatTaste || {}) };
    openSheet(`<h3>聊天口味</h3>${tasteHtml(tst)}<button class="btn block" id="tSave">儲存</button>`, (sh, close) => {
      bindChips(sh, tst);
      $('#tSave', sh).onclick = async () => { await api('/api/me', { method: 'PATCH', body: { settings: { chatTaste: tst } } }).catch(() => {}); S.me.settings.chatTaste = tst; close(); toast('已更新，之後的聊天會照這個調整'); };
    });
  };
  $('#owl').onchange = (e) => {
    const on = e.target.checked;
    const dnd = on ? { dndStart: '09:00', dndEnd: '16:00' } : { dndStart: '23:30', dndEnd: '07:30' };
    $('#dndS').value = dnd.dndStart; $('#dndE').value = dnd.dndEnd;
    saveSettings({ nightOwl: on, ...dnd });
    toast(on ? '好，大家會晚一點睡。到「探索 → 夜貓」可以認識晚上工作的人' : '已改回一般作息');
  };
  $('#clrPrefs') && ($('#clrPrefs').onclick = async () => { await api('/api/me/prefs', { method: 'DELETE' }); toast('已清除'); renderSettings(); });
  $$('[data-at]').forEach(b => b.onclick = () => { $$('[data-at]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); applyAppTheme(b.dataset.at); saveSettings({ appTheme: b.dataset.at }); });
  $$('[data-ps]').forEach(b => b.onclick = () => { $$('[data-ps]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); setPortraitStyle(b.dataset.ps); saveSettings({ portraitStyle: b.dataset.ps }); });
  $$('[data-lv]').forEach(b => b.onclick = () => { $$('[data-lv]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); saveSettings({ proactiveLevel: b.dataset.lv }); });
  $('#discreet').onchange = (e) => { saveSettings({ discreetNames: e.target.checked }); setManifest(e.target.checked); };
  $('#cap').onchange = (e) => saveSettings({ dailyCap: Number(e.target.value) });
  $('#dndS').onchange = $('#dndE').onchange = () => saveSettings({ dndStart: $('#dndS').value, dndEnd: $('#dndE').value });
  $('#lunch').onchange = (e) => saveSettings({ lunchAt: e.target.value });
  $('#dinner').onchange = (e) => saveSettings({ dinnerAt: e.target.value });
  $('#push').onclick = () => enablePush().then(ok => { if (ok) renderSettings(); });
  $$('[data-coming]').forEach(b => b.onclick = () => {
    const item = COMING.find(c => c.key === b.dataset.coming);
    track('coming_soon_click', { item: item.key });
    openSheet(`<h3>${item.name}</h3><p>如果要付費，你覺得多少錢合理？</p>
      <div class="chips">${[0, 30, 60, 90, 150, 300].map(p => `<button class="chip" data-price="${p}">${p === 0 ? '不會買' : `NT$${p}`}</button>`).join('')}</div>
      <p class="small muted" style="margin-top:14px">只是問問，測試期間不會收費。</p>`, (sheet, close) => {
      $$('[data-price]', sheet).forEach(c => c.onclick = () => { track('coming_soon_price', { item: item.key, price: Number(c.dataset.price) }); close(); toast('謝謝你告訴我們'); });
    });
  });
  $('#copyCode').onclick = () => copyText(S.me.recoveryCode);
  $('#keepCode').onclick = async () => toast(await keepLoginCode(S.me.nickname, S.me.recoveryCode) ? '已經存到這個瀏覽器' : '這個瀏覽器不支援直接存，請先複製下來保管');
  $('#replayTour').onclick = () => runTour(MAIN_TOUR(), { key: 'tourDone' });
  $('#replayNews').onclick = () => showWhatsNew();
  $('#delAll').onclick = async () => {
    if (!confirm('會刪除你的帳號、所有角色、聊天、回憶與照片，不能復原。確定嗎？')) return;
    if (prompt('輸入「刪除」確認') !== '刪除') return;
    await api('/api/me', { method: 'DELETE' });
    S.me = null; location.hash = '#/welcome';
  };
  $('#fb').onclick = () => openSheet(`<h3>寫給我們</h3><textarea class="input" id="fbt" rows="5" placeholder="喜歡什麼、哪裡怪怪的、希望角色會做什麼"></textarea><button class="btn block" id="fbs" style="margin-top:10px">送出</button>`,
    (sheet, close) => { $('#fbs', sheet).onclick = () => { track('feedback', { text: $('#fbt', sheet).value.slice(0, 2000) }); close(); toast('收到了，謝謝'); }; });
  $('#logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); S.me = null; location.hash = '#/welcome'; };
}

// ======================================================================
// PWA: service worker, install, push
// ======================================================================
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });

function installBanner() {
  if (isStandalone() || localStorage.getItem('installDismissed')) return '';
  if (isIOS()) return `<div class="install"><span class="grow">把這個 App 加到主畫面，才收得到訊息：點分享按鈕 → 「加入主畫面」。</span><button class="icon-btn" id="instX" aria-label="關閉">${icon('x')}</button></div>`;
  if (deferredInstall) return `<div class="install"><span class="grow">把這個 App 加到主畫面，用起來更順手。</span><button class="btn sm" id="instGo">加入</button><button class="icon-btn" id="instX" aria-label="關閉">${icon('x')}</button></div>`;
  return '';
}
function bindInstall() {
  $('#instX') && ($('#instX').onclick = () => { try { localStorage.setItem('installDismissed', '1'); } catch {} $('.install')?.remove(); });
  $('#instGo') && ($('#instGo').onclick = async () => { track('install_prompt', {}); deferredInstall.prompt(); deferredInstall = null; $('.install')?.remove(); });
}
function setManifest(discreet) {
  $('#manifest').href = discreet ? '/manifest-discreet.webmanifest' : '/manifest.webmanifest';
}

function urlB64ToUint8(base64) {
  const pad = '='.repeat((4 - base64.length % 4) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}
async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { toast(isIOS() ? '請先把 App 加入主畫面，再從主畫面打開' : '這個瀏覽器不支援通知'); return false; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('沒有開啟通知權限'); return false; }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(S.me.pushKey) });
  await api('/api/push/subscribe', { method: 'POST', body: sub.toJSON() });
  toast('有新訊息時會通知你');
  return true;
}

// 手機端錯誤回報到後台「系統紀錄」（同一則錯誤只送一次）。後台會把同類問題整理成待修清單（有設定的話開成 GitHub Issue）
const sentErrors = new Set();
function reportClientError(message, stack, extra = {}) {
  const key = String(message).slice(0, 160);
  // 「Script error.」是外掛或別的網站的程式出錯，瀏覽器不給細節，回報了也查不到
  if (sentErrors.has(key) || sentErrors.size > 30 || /unauth|Failed to fetch|Load failed|NetworkError|^Script error\.?$|ResizeObserver loop|AbortError/.test(key)) return;
  sentErrors.add(key);
  fetch('/api/client-log', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
    body: JSON.stringify({ message: key, stack: String(stack || '').slice(0, 2000), url: location.hash.replace(/[\w-]{16,}/g, ':id'), v: (() => { try { return appVer || ''; } catch { return ''; } })(), kind: extra.kind || 'js', check: extra.check || null, info: extra.info || null }) }).catch(() => {});
}
// 功能檢查：條件沒達到就回報（例如畫面上出現 null、照片載不出來、伺服器出錯）
function expect(ok, check, info) { if (!ok) reportClientError(`功能檢查沒過：${check}`, new Error(check).stack, { kind: 'check', check, info }); return ok; }
window.addEventListener('error', (e) => {
  // 圖片、語音載不出來（不會冒泡，要在捕獲階段抓）
  const t = e.target;
  if (t && t !== window && (t.tagName === 'IMG' || t.tagName === 'AUDIO')) {
    const src = String(t.currentSrc || t.src || '');
    if (src && !src.startsWith('blob:') && !src.startsWith('data:')) expect(false, `${t.tagName === 'IMG' ? '圖片' : '語音'}載不出來`, { src: src.replace(location.origin, '').replace(/\?.*$/, '').slice(0, 160) });
    return;
  }
  reportClientError(e.message, e.error?.stack);
}, true);
window.addEventListener('unhandledrejection', (e) => reportClientError(e.reason?.message || String(e.reason), e.reason?.stack));
// 換頁後檢查：畫面上不該有 null／undefined／NaN／[object Object]
function checkScreen() {
  setTimeout(() => {
    const txt = (document.getElementById('app')?.innerText || '') + ' ' + (document.getElementById('sheet-root')?.innerText || '');
    const m = txt.match(/(^|[^\w])(null|undefined|NaN|\[object Object\])(?![\w])/);
    if (m) {
      const i = txt.indexOf(m[2]);
      expect(false, `畫面出現「${m[2]}」`, { route: location.hash.replace(/[\w-]{16,}/g, ':id'), around: txt.slice(Math.max(0, i - 30), i + 30).replace(/\s+/g, ' ') });
    }
  }, 1500);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// ---------- 檢查新版本：打開 App、回到 App、登入後、每 5 分鐘 ----------
let appVer = null, hiddenAt = 0, verBanner = false;
async function checkVersion({ quiet = false } = {}) {
  try {
    const { v } = await fetch('/api/version', { cache: 'no-store' }).then(r => r.json());
    if (!appVer) { appVer = v; return; }
    if (v === appVer || verBanner) return;
    const busy = !!$('#sheet-root').innerHTML || (document.activeElement && /TEXTAREA|INPUT/.test(document.activeElement.tagName) && document.activeElement.value);
    if (quiet && !busy) return applyUpdate();
    verBanner = true;
    const bar = document.createElement('div');
    bar.className = 'update-bar';
    bar.innerHTML = '<span>伴旅有新版本了</span><button>更新</button>';
    bar.querySelector('button').onclick = applyUpdate;
    document.body.appendChild(bar);
  } catch { /* offline */ }
}
async function applyUpdate() {
  try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch {}
  location.reload();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  // 離開超過 10 分鐘再回來：有新版就直接更新（沒有在打字的話）
  checkVersion({ quiet: hiddenAt && Date.now() - hiddenAt > 10 * 60000 });
});
setInterval(() => document.visibilityState === 'visible' && checkVersion(), 5 * 60000);
checkVersion();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me) track('app_open', {}); });

(async () => {
  try { S.me = await api('/api/me'); } catch { S.me = null; }
  if (S.me) { setManifest(!!S.me.settings?.discreetNames); setPortraitStyle(S.me.settings?.portraitStyle); applyAppTheme(S.me.settings?.appTheme); track('app_open', {}); }
  if (!S.me && !/^#\/(welcome|join|recover)$/.test(location.hash)) { location.hash = '#/welcome'; return; }
  if (S.me && (!location.hash || location.hash === '#/welcome')) {
    const rels = await api('/api/rels').catch(() => []);
    S.rels = rels;
    location.hash = rels.length ? '#/chat' : '#/meet';
    if (location.hash === (rels.length ? '#/chat' : '#/meet')) route();
    return;
  }
  route();
})();
