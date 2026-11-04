// 模型下拉選單：清單從供應商的 /models API 取得（快取一天），第一項「自動」會跟著挑最新的快速模型。
import { t } from '../lib/i18n.js';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const CUSTOM = '__custom';

export async function fillModelSelect(sel, custom, provider, saved, { force = false, settings, compact = false } = {}) {
  sel.innerHTML = `<option value="">${t('載入模型清單中…')}</option>`;
  sel.disabled = true;
  const r = await chrome.runtime.sendMessage({ type: 'RR_LIST_MODELS', provider, force, settings }).catch((e) => ({ ok: false, error: e.message }));
  sel.disabled = false;
  const list = r?.ok ? r.list : [];
  const opts = [];
  const rec = list.find((m) => m.id === r?.recommended);
  if (r?.ok) opts.push(`<option value="" title="${esc(r.recommended || '')}">${t('自動（建議：{m}）', { m: esc(compact && rec?.label ? rec.label : r.recommended || t('無')) })}</option>`);
  else opts.push(`<option value="" title="${esc(r?.error)}">${t('無法取得清單（{e}）', { e: esc((r?.error || '').slice(0, 40)) })}</option>`);
  if (saved && !list.some((m) => m.id === saved)) opts.push(`<option value="${esc(saved)}">${esc(saved)}</option>`);
  for (const m of list) opts.push(`<option value="${esc(m.id)}" title="${esc(m.id)}">${esc(m.label && m.label !== m.id ? (compact ? m.label : `${m.label}（${m.id}）`) : m.id)}</option>`);
  opts.push(`<option value="${CUSTOM}">${t('自訂模型 ID…')}</option>`);
  sel.innerHTML = opts.join('');
  sel.value = saved || '';
  custom.classList.add('hidden');
  return r;
}

// 回傳要存的值：'' 代表自動
export function selectedModel(sel, custom) {
  custom.classList.toggle('hidden', sel.value !== CUSTOM);
  return sel.value === CUSTOM ? custom.value.trim() : sel.value;
}
