import { PROVIDERS } from '../lib/llm.js';
import { getSettings, saveSettings } from '../lib/settings.js';
import { DISCLAIMER } from '../lib/disclaimer.js';
import { fillModelSelect, selectedModel, CUSTOM } from '../ui/models.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEYED = ['anthropic', 'openai', 'gemini', 'openrouter', 'ollama', 'custom'];
const KEY_HINT = { anthropic: 'sk-ant-api03-…', openai: 'sk-…', gemini: 'AIza…', openrouter: 'sk-or-…', ollama: '不需要', custom: 'Bearer token（選填）' };
let s = await getSettings();

$('provider').innerHTML = Object.entries(PROVIDERS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
$('provs').innerHTML = KEYED.map((p) => `
  <div class="prov"><b>${esc(PROVIDERS[p].label)}</b>
    ${p !== 'ollama' ? `<div class="row"><input id="k_${p}" type="password" placeholder="${KEY_HINT[p]}" /></div>` : ''}
    ${p === 'ollama' || p === 'custom' ? `<div class="row"><input id="b_${p}" placeholder="${p === 'ollama' ? 'http://localhost:11434/v1' : 'https://…/v1'}" /></div>` : ''}
    <div class="row"><select id="m_${p}"><option value="">自動（填好金鑰後按「重新整理清單」）</option></select><button data-list="${p}">重新整理清單</button></div>
    <div class="row"><input id="c_${p}" class="hidden" placeholder="輸入模型 ID" /></div>
  </div>`).join('');

function fill() {
  $('provider').value = s.provider;
  for (const p of [...KEYED, 'chatgpt']) {
    if ($(`k_${p}`)) $(`k_${p}`).value = s.keys[p] || '';
    if ($(`b_${p}`)) $(`b_${p}`).value = s.baseUrls[p] || '';
    const saved = s.models[p] || '';
    const sel = $(`m_${p}`);
    if (saved && ![...sel.options].some((x) => x.value === saved)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(saved)}">${esc(saved)}</option>`);
    sel.value = saved;
    sel.onchange = () => selectedModel(sel, $(`c_${p}`));
  }
  $('k_google').value = s.keys.google || '';
  for (const k of ['source', 'scrapeWindow', 'maxReviews', 'cacheHours', 'recencyMonths']) $(k).value = s[k];
  $('autoAnalyze').checked = s.autoAnalyze;
}

function collect() {
  const n = structuredClone(s);
  n.provider = $('provider').value;
  for (const p of [...KEYED, 'chatgpt']) {
    if ($(`k_${p}`)) n.keys[p] = $(`k_${p}`).value.trim();
    if ($(`b_${p}`)) n.baseUrls[p] = $(`b_${p}`).value.trim();
    n.models[p] = $(`m_${p}`).value === CUSTOM ? $(`c_${p}`).value.trim() : $(`m_${p}`).value;
  }
  n.keys.google = $('k_google').value.trim();
  Object.assign(n, { source: $('source').value, scrapeWindow: $('scrapeWindow').value, maxReviews: +$('maxReviews').value || 40, recencyMonths: +$('recencyMonths').value, cacheHours: +$('cacheHours').value, autoAnalyze: $('autoAnalyze').checked });
  return n;
}

const flash = (t, bad) => { $('saved').textContent = t; $('saved').style.color = bad ? 'var(--bad)' : ''; setTimeout(() => ($('saved').textContent = ''), 4000); };

async function ensureOrigin(url) {
  if (!url) return true;
  const origin = `${new URL(url).origin}/*`;
  return (await chrome.permissions.contains({ origins: [origin] })) || chrome.permissions.request({ origins: [origin] });
}

$('save').onclick = async () => {
  const n = collect();
  try { for (const p of ['ollama', 'custom']) if (!(await ensureOrigin(n.baseUrls[p]))) return flash(`沒有取得 ${n.baseUrls[p]} 的存取權限`, true); } catch { return flash('自訂端點網址格式錯誤', true); }
  s = n; await saveSettings(s); flash('已儲存');
};

document.addEventListener('click', async (e) => {
  const p = e.target.dataset?.list;
  if (!p) return;
  e.target.disabled = true;
  const r = await fillModelSelect($(`m_${p}`), $(`c_${p}`), p, collect().models[p], { force: true, settings: collect() });
  e.target.disabled = false;
  r?.ok ? flash(`取得 ${r.list.length} 個模型`) : flash(r?.error || '取得失敗', true);
});

// 已經有金鑰（或登入）的供應商，打開設定頁就載入清單
async function autoLoad() {
  const auth = (await chrome.runtime.sendMessage({ type: 'RR_CHATGPT_STATUS' }))?.auth;
  for (const p of [...KEYED, 'chatgpt']) {
    if (p === 'chatgpt' ? auth : p === 'ollama' || s.keys[p]) fillModelSelect($(`m_${p}`), $(`c_${p}`), p, s.models[p]);
  }
}

$('clearCache').onclick = async () => {
  if (!confirm('刪除所有查詢紀錄？')) return;
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('cache:')));
  flash('紀錄已清除');
};

async function cgStatus() {
  const r = await chrome.runtime.sendMessage({ type: 'RR_CHATGPT_STATUS' });
  $('cgStatus').textContent = r.auth ? `已登入 ${r.auth.email}${r.auth.planUsage ? '' : '（未授權方案額度）'}` : '未登入';
}
$('cgLogin').onclick = () => chrome.runtime.sendMessage({ type: 'RR_CHATGPT_SIGNIN' });
$('cgLogout').onclick = async () => { await chrome.runtime.sendMessage({ type: 'RR_CHATGPT_SIGNOUT' }); cgStatus(); };
chrome.runtime.onMessage.addListener((m) => { if (m.type === 'RR_CHATGPT_AUTH') { m.ok ? (chrome.storage.local.remove('models:chatgpt'), flash(`ChatGPT 登入成功：${m.email}`)) : flash(m.error, true); cgStatus(); } });

fill();
cgStatus();
autoLoad();
$('discList').innerHTML = DISCLAIMER.map((d) => `<li>${esc(d)}</li>`).join('');
