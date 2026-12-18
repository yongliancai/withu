export async function ttsSelftest({ tts, status, stt }) {
  const started = Date.now();
  let mp3;
  let error;
  if (status() === 'disabled') error = '雲端語音已關閉';
  else {
    try {
      mp3 = await tts({ userId: null, text: '你好，今天辛苦了。', voice: 'cedar', instructions: '台灣中文' });
      if (!mp3) error = status() === 'retired' ? '雲端語音模型已停用，聊天室改用裝置朗讀' : '沒有產生測試音檔';
    } catch (e) { error = e.message; }
  }
  const speech = error ? { ok: false, error } : { ok: true, audio: `data:audio/mpeg;base64,${mp3.toString('base64')}` };
  let transcription = { ok: false, error: '沒有測試音檔，未檢查' };
  if (mp3) {
    try { transcription = { ok: true, sample: await stt({ userId: null, buffer: mp3, filename: 'test.mp3', durationSec: 3 }) }; }
    catch (e) { transcription = { ok: false, error: e.message }; }
  }
  const ms = Date.now() - started;
  return { speech: { ...speech, ms }, transcription: { ...transcription, ms } };
}
