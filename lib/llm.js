// 模型供應商。全部在使用者自己的瀏覽器直連，金鑰只存在 chrome.storage.local。
import { t } from './i18n.js';
import { accessToken } from './chatgpt-auth.js';

export const PROVIDERS = {
  chatgpt: { short: 'ChatGPT 訂閱', label: 'ChatGPT 訂閱（Sign in with ChatGPT）', needs: 'login' },
  anthropic: { short: 'Claude API', label: 'Claude（Anthropic API key）', needs: 'key', base: 'https://api.anthropic.com/v1' },
  openai: { short: 'OpenAI API', label: 'OpenAI API key', needs: 'key', base: 'https://api.openai.com/v1' },
  gemini: { short: 'Gemini API', label: 'Gemini API key', needs: 'key', base: 'https://generativelanguage.googleapis.com/v1beta' },
  openrouter: { short: 'OpenRouter', label: 'OpenRouter', needs: 'key', base: 'https://openrouter.ai/api/v1' },
  ollama: { short: 'Ollama 本機', label: 'Ollama（本機）', needs: 'none', base: 'http://localhost:11434/v1' },
  custom: { short: '自訂端點', label: '自訂 OpenAI 相容端點', needs: 'key', base: '' },
  'handoff-claude': { short: '交給 claude.ai', label: '交給 claude.ai 網頁（用 Claude 訂閱）', needs: 'handoff' },
  'handoff-chatgpt': { short: '交給 chatgpt.com', label: '交給 chatgpt.com 網頁（用 ChatGPT 訂閱）', needs: 'handoff' },
};

const baseOf = (s, p) => (s.baseUrls?.[p] || PROVIDERS[p].base || '').replace(/\/+$/, '');
const modelOf = (s, p) => s.models?.[p];

async function jfetch(url, init, who) {
  const res = await fetch(url, init);
  const t = await res.text();
  let j; try { j = JSON.parse(t); } catch { j = null; }
  if (!res.ok) throw new Error(`${who} ${res.status}: ${j?.error?.message || j?.error || j?.message || t.slice(0, 200)}`);
  return j;
}

async function openaiCompat(s, p, system, user) {
  const key = s.keys?.[p];
  const body = { model: modelOf(s, p), messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  if (p === 'openai') body.response_format = { type: 'json_object' };
  const headers = { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) };
  if (p === 'openrouter') Object.assign(headers, { 'X-Title': 'Delivery Review Radar' });
  const j = await jfetch(`${baseOf(s, p)}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body) }, PROVIDERS[p].label);
  return j.choices?.[0]?.message?.content || '';
}

async function anthropic(s, system, user) {
  const j = await jfetch(`${baseOf(s, 'anthropic')}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': s.keys?.anthropic || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: modelOf(s, 'anthropic'), max_tokens: 2500, system, messages: [{ role: 'user', content: user }] }),
  }, 'Anthropic');
  return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
}

async function gemini(s, system, user) {
  const j = await jfetch(`${baseOf(s, 'gemini')}/models/${encodeURIComponent(modelOf(s, 'gemini'))}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.keys?.gemini || '' },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json' } }),
  }, 'Gemini');
  return (j.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('');
}

// ChatGPT 訂閱：Responses API，規定 store:false + stream:true，只有收到 response.completed 才算成功
async function chatgpt(s, system, user) {
  const token = await accessToken();
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ model: modelOf(s, 'chatgpt'), input: [{ role: 'system', content: system }, { role: 'user', content: user }], store: false, stream: true }),
  });
  if (!res.ok) throw new Error(`ChatGPT ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', out = '', done = false;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim();
      if (d === '[DONE]') continue;
      let ev; try { ev = JSON.parse(d); } catch { continue; }
      if (ev.type === 'response.output_text.delta') out += ev.delta || '';
      else if (ev.type === 'response.completed') done = true;
      else if (ev.type === 'response.failed' || ev.type === 'response.incomplete' || ev.type === 'error') {
        const code = ev.response?.error?.code || ev.error?.code || ev.code || ev.type;
        throw new Error(/usage_limit|usage_unavailable/.test(code) ? t('ChatGPT 訂閱額度用完或暫不可用（{c}）', { c: code }) : t('ChatGPT 回應失敗：{c}', { c: code }));
      }
    }
  }
  if (!done) throw new Error(t('ChatGPT 串流中斷（未收到 response.completed）'));
  return out;
}

export async function complete(s, system, user) {
  const p = s.provider;
  if (!PROVIDERS[p]) throw new Error(t('未知的供應商 {p}', { p }));
  if (PROVIDERS[p].needs === 'key' && !s.keys?.[p]) throw new Error(t('請先在設定頁填 {p} 的金鑰', { p: t(PROVIDERS[p].label) }));
  if (p === 'anthropic') return anthropic(s, system, user);
  if (p === 'gemini') return gemini(s, system, user);
  if (p === 'chatgpt') return chatgpt(s, system, user);
  return openaiCompat(s, p, system, user);
}

export async function listModels(s, p) {
  const key = s.keys?.[p];
  if (p === 'anthropic') {
    const j = await jfetch(`${baseOf(s, p)}/models?limit=100`, { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } }, 'Anthropic');
    return j.data.map((m) => ({ id: m.id, label: m.display_name || m.id }));
  }
  if (p === 'gemini') {
    const j = await jfetch(`${baseOf(s, p)}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } }, 'Gemini');
    return j.models.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName || m.name }));
  }
  if (p === 'chatgpt') {
    const j = await jfetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${await accessToken()}` } }, 'ChatGPT');
    return (j.data || j.models || []).filter((m) => !m.visibility || m.visibility === 'list').map((m) => ({ id: m.slug || m.id, label: m.display_name || m.slug || m.id }));
  }
  const j = await jfetch(`${baseOf(s, p)}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} }, PROVIDERS[p].label);
  let list = (j.data || j.models || []).map((m) => ({ id: m.id || m.name, label: m.name || m.id, created: m.created || 0 }));
  // OpenAI 會回傳 embedding、語音、圖片等模型，只留文字對話用的，新的排前面
  if (p === 'openai') list = list.filter((m) => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !NON_CHAT.test(m.id)).sort((a, b) => b.created - a.created);
  return list;
}

const NON_CHAT = /embed|tts|whisper|dall-e|image|audio|realtime|transcribe|moderation|search|instruct|codex|computer/i;
// 預設選便宜、快的那一級（總結評論不需要最強的模型）；清單已是新到舊，所以會挑到最新的那個
const FAST = /mini|flash|haiku|small|lite|nano|instant/i;
export const pickDefault = (list) => (list.find((m) => FAST.test(m.id) && !/preview|exp/i.test(m.id)) || list.find((m) => FAST.test(m.id)) || list[0])?.id || null;

// 模型清單快取一天（存在 chrome.storage.local），使用者沒選模型時自動挑建議的
export async function modelOptions(s, p, force = false) {
  const k = `models:${p}`;
  const c = (await chrome.storage.local.get(k))[k];
  if (!force && c && Date.now() - c.at < 86400e3) return c;
  const list = (await listModels(s, p)).filter((m) => p !== 'gemini' || !/embed|aqa|imagen|tts|veo/i.test(m.id));
  const v = { at: Date.now(), list, recommended: pickDefault(list) };
  await chrome.storage.local.set({ [k]: v });
  return v;
}

export async function resolveModel(s, p) {
  if (s.models?.[p]) return s.models[p];
  const { recommended } = await modelOptions(s, p);
  if (!recommended) throw new Error(t('{p} 沒有可用的模型', { p: t(PROVIDERS[p].label) }));
  return recommended;
}
