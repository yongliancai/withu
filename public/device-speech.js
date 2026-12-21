export function chineseVoice(voices) {
  const lang = v => String(v.lang || '').replace('_', '-').toLowerCase();
  const local = voices.filter(v => v.localService === true);
  return local.find(v => lang(v) === 'zh-tw')
    || local.find(v => /^zh(?:-|$)/.test(lang(v)) && !/hk|yue/.test(lang(v)))
    || local.find(v => /^(zh-hk|yue)(?:-|$)/.test(lang(v)));
}
export const originalMessageText = (messages, id) => messages?.find(m => m.id === id)?.text || '';

export function installDeviceSpeech(win, doc, isBlocked = () => false) {
  const synth = win.speechSynthesis;
  const supported = !!synth && typeof win.SpeechSynthesisUtterance === 'function';
  let active = null, utterance = null;
  const holds = new Set();
  let busyTimer;
  const voice = () => { try { return supported && chineseVoice(synth.getVoices()); } catch { return null; } };
  const reset = () => {
    if (active) { active.textContent = '播放・裝置朗讀'; active.setAttribute('aria-pressed', 'false'); }
    active = null; utterance = null;
  };
  const stop = () => { const playing = !!active; reset(); if (playing) { try { synth.cancel(); } catch {} } };
  const refresh = () => {
    if (active && !active.isConnected) stop();
    const available = !!voice();
    doc.querySelectorAll('[data-device-speech]').forEach(b => {
      if (b.hidden === available) b.hidden = !available;
      b.disabled = !!holds.size || isBlocked();
    });
    if (isBlocked() && !busyTimer) busyTimer = win.setTimeout?.(() => { busyTimer = null; refresh(); }, 100);
  };
  const click = e => {
    const button = e.target.closest?.('[data-device-speech]');
    if (!button) { if (e.target.closest?.('[data-audio], #ctEnd')) stop(); return; }
    if (holds.size || isBlocked()) return;
    if (button === active) return stop();
    stop();
    const selected = voice();
    if (!selected) return refresh();
    try {
      const u = new win.SpeechSynthesisUtterance(button.dataset.deviceSpeech);
      u.voice = selected; u.lang = selected.lang;
      active = button; utterance = u;
      button.textContent = '停止・裝置朗讀'; button.setAttribute('aria-pressed', 'true');
      u.onend = u.onerror = () => { if (utterance === u) reset(); };
      synth.speak(u);
    } catch { stop(); }
  };
  doc.addEventListener('click', click, true);
  const leave = () => { holds.clear(); stop(); refresh(); };
  win.addEventListener('hashchange', leave);
  win.addEventListener('pagehide', stop);
  synth?.addEventListener?.('voiceschanged', refresh);
  const observer = new win.MutationObserver(refresh);
  observer.observe(doc.body, { childList: true, subtree: true });
  refresh();
  return { stop, refresh, hold() {
    const token = {}; holds.add(token); stop(); refresh();
    return () => { holds.delete(token); refresh(); };
  }, dispose() {
    stop(); observer.disconnect(); doc.removeEventListener('click', click, true);
    win.clearTimeout?.(busyTimer);
    win.removeEventListener('hashchange', leave); win.removeEventListener('pagehide', stop);
    synth?.removeEventListener?.('voiceschanged', refresh);
  } };
}
