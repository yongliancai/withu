import OpenAI, { toFile } from 'openai';
export { toFile };
import { config } from './config.js';
import { db, now } from './db.js';
import { logIssue } from './logger.js';
import { budgetPaused } from './budget.js';
import { createTtsCircuit } from './ttsFallback.js';

// maxRetries 1：連線錯誤、429、5xx 只自動重試一次；文字類呼叫另外在每次呼叫設逾時（生圖比較久，維持預設）
export const openai = config.mock ? null : new OpenAI({ apiKey: config.openaiKey, maxRetries: 1 });

function logUsage(userId, kind, model, usage, units = 0) {
  db.prepare(`INSERT INTO usage (user_id,kind,model,input_tokens,cached_tokens,output_tokens,units,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(
    userId || null, kind, model,
    usage?.input_tokens || 0, usage?.input_tokens_details?.cached_tokens || 0,
    usage?.output_tokens || 0, units, now());
}

/**
 * Call the Responses API and get JSON back that matches `schema`.
 * tier: 'cheap' | 'good'
 */
// 模型有時會把「沒有」寫成字串 "null"／"None"，直接顯示給使用者就變成 null：一律換成空字串
const NULLISH = /^\s*(null|none|undefined|n\/a|nil)\s*$/i;
export function cleanNulls(v) {
  if (typeof v === 'string') return NULLISH.test(v) ? '' : v;
  if (Array.isArray(v)) return v.map(cleanNulls).filter(x => x !== '');
  if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = cleanNulls(v[k]); return v; }
  return v;
}

// 字串用 slice 截斷時可能把表情符號（兩個 UTF-16 單位）切成一半，留下孤立的代理字元。
// JSON.stringify 會把它寫成 "\ud83d" 這種跳脫，OpenAI 會整包拒絕（400 Invalid body: failed to parse JSON value）。
// 送出前一律換成合法字串（孤立代理字元變成 U+FFFD）。
export function wellFormed(v) {
  if (typeof v === 'string') return v.isWellFormed() ? v : v.toWellFormed();
  if (Array.isArray(v)) return v.map(wellFormed);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = wellFormed(v[k]); return o; }
  return v;
}

export async function jsonCall({ userId, kind, tier = 'cheap', instructions, input, schema, schemaName, cacheKey, mock, essential = false, effort: effortOverride = null }) {
  // 超過預算且設定為暫停：除了危機時的回覆，其他 AI 呼叫都先停下來
  if (!essential && budgetPaused()) throw Object.assign(new Error('超過預算，AI 暫停中'), { code: 'budget_paused' });
  // 除錯用：設定 DUMP_PROMPTS=資料夾，把每次送給模型的完整提示存成檔案（看角色實際收到什麼指示）
  if (process.env.DUMP_PROMPTS) {
    try {
      const fs = await import('node:fs');
      fs.mkdirSync(process.env.DUMP_PROMPTS, { recursive: true });
      const body = [`# ${kind}（${tier}）`, '## instructions', instructions, ...(input || []).map(m => `## ${m.role}\n${typeof m.content === 'string' ? m.content : JSON.stringify(m.content, null, 1)}`)].join('\n\n');
      fs.writeFileSync(`${process.env.DUMP_PROMPTS}/${Date.now()}-${kind}.md`, body);
    } catch { /* 除錯用，失敗就算了 */ }
  }
  if (config.mock) {
    const out = typeof mock === 'function' ? mock() : mock;
    logUsage(userId, kind, 'mock', { input_tokens: 0, output_tokens: 0 });
    return out;
  }
  const model = tier === 'good' ? config.modelGood : config.modelCheap;
  const effort = effortOverride || (tier === 'good' ? config.effortGood : config.effortCheap);
  let res;
  try {
    res = await openai.responses.create({
    model,
    instructions: wellFormed(instructions),
    input: wellFormed(input),
    reasoning: effort ? { effort } : undefined,
    text: { format: { type: 'json_schema', name: schemaName || 'out', schema, strict: true } },
    prompt_cache_key: cacheKey,
    safety_identifier: userId || undefined,
    store: false,
    }, { timeout: config.llmTimeoutMs });
  } catch (e) {
    logIssue({ source: 'llm', message: `AI 呼叫失敗（${kind}）：${e.message}`, error: e, detail: { kind, model }, userId });
    throw e;
  }
  logUsage(userId, kind, model, res.usage);
  try {
    return cleanNulls(JSON.parse(res.output_text));
  } catch (e) {
    logIssue({ source: 'llm', message: `AI 回傳的格式不正確（${kind}）`, detail: { kind, model, status: res.status, incomplete: res.incomplete_details, output: String(res.output_text).slice(0, 1500) }, userId });
    throw new Error('LLM returned invalid JSON: ' + String(res.output_text).slice(0, 200));
  }
}

const synthesize = createTtsCircuit({
  log: (e, { userId, text, voice, model }, permanent) => logIssue({ level: 'warn', source: 'tts',
    message: permanent ? '語音模型已停用，改用裝置朗讀' : `語音合成失敗，改傳文字：${e.message}`,
    error: e, detail: { model, voice, length: text.length }, userId }),
  request: async ({ userId, text, voice, instructions, model }) => {
    if (config.mock) { logUsage(userId, 'tts', 'mock', null, text.length); return null; }
    const res = await openai.audio.speech.create({ model, voice, input: wellFormed(text), instructions: wellFormed(instructions), response_format: 'mp3' }, { timeout: config.llmTimeoutMs });
    const buffer = Buffer.from(await res.arrayBuffer());
    logUsage(userId, 'tts', model, null, text.length);
    return buffer.length ? buffer : null;
  },
});
export function tts(options) {
  return synthesize({ ...options, model: config.ttsModel, enabled: config.cloudTts });
}
export function ttsStatus() {
  return !config.cloudTts ? 'disabled' : synthesize.status(config.ttsModel);
}

export async function stt({ userId, buffer, filename, durationSec }) {
  if (config.mock) { logUsage(userId, 'stt', 'mock', null, durationSec || 0); return '（測試模式）這是一段語音訊息'; }
  const file = await toFile(buffer, filename || 'voice.webm');
  let res;
  try {
    res = await openai.audio.transcriptions.create({ model: config.sttModel, file, language: 'zh' }, { timeout: config.llmTimeoutMs });
  } catch (e) {
    logIssue({ source: 'stt', message: `語音轉文字失敗：${e.message}`, error: e, detail: { filename, bytes: buffer?.length, durationSec }, userId });
    throw e;
  }
  logUsage(userId, 'stt', config.sttModel, null, durationSec || 0);
  return res.text;
}

const SEVERE = ['sexual', 'sexual/minors', 'hate', 'hate/threatening', 'harassment/threatening', 'violence/graphic', 'self-harm/instructions', 'self-harm/intent', 'illicit/violent'];

export async function moderate(text) {
  if (config.mock || !text) return { flagged: false };
  try {
    const r = await openai.moderations.create({ model: 'omni-moderation-latest', input: wellFormed(text) }, { timeout: config.moderationTimeoutMs * 2 });
    const res = r.results[0];
    const hit = Object.keys(res.categories).filter(k => res.categories[k]);
    // 只擋真正不行的類別；一般的戲劇衝突（打架、受傷、被欺負）會被標成 violence，這類放行
    const severe = hit.filter(k => SEVERE.includes(k));
    return { flagged: severe.length > 0, categories: severe, all: hit };
  } catch (e) {
    logIssue({ level: 'warn', source: 'llm', message: `內容審核呼叫失敗，先放行：${e.message}`, error: e });
    return { flagged: false };
  }
}
