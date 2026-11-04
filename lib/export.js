import { disclaimer } from './disclaimer.js';
import { t } from './i18n.js';

const li = (arr, f = (x) => x) => (arr || []).map((x) => `- ${f(x)}`).join('\n');

export function toMarkdown(res) {
  const ai = res.ai || {}, p = res.place || {}, s = res.store || {};
  const sec = (title, body) => (body ? `\n## ${t(title)}\n\n${body}\n` : '');
  const tags = (arr) => arr.map((x) => t(x)).join(t('、'));
  const flagged = (res.scan?.flagged || []).map((r) => `- **${tags(r.hygiene.tags)}**｜${r.rating ?? '?'}★｜${r.date || ''}\n  > ${(r.text || '').replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
  const dims = ai.dimensions ? ['taste:味道', 'speed:速度', 'service:服務'].map((x) => { const [k, l] = x.split(':'), d = ai.dimensions[k] || {}; return `- **${t(l)}**：${d.score ?? t('資料不足')}${d.score != null ? '/5' : ''}｜${d.summary || ''}（👍${d.pos ?? 0} 👎${d.neg ?? 0}）`; }).join('\n') : '';
  const ops = ai.operations?.alert || res.ops?.maxLevel ? `${ai.operations?.summary || t('有評論提到可能的營運異常')}（${Object.entries(res.ops?.tags || {}).map(([k, v]) => `${t(k)}×${v}`).join(t('、'))}）` : '';
  return `# ${s.name || p.name}｜${t('評論摘要')}

> ${disclaimer().join('\n> ')}

- ${t('外送平台：')}${s.platform || ''}　${s.url || ''}
- ${t('Google 地點：')}${p.name || ''}｜${p.address || ''}｜${p.rating ?? '?'}★（${t('{n} 則', { n: p.count ?? '?' })}）
- Google Maps：${p.url || ''}
- ${t('評論範圍：')}${res.recency?.months ? t('近 {m} 個月（{k} 則）', { m: res.recency.months, k: res.recency.kept }) : t('不限')}
- ${t('查詢時間：')}${new Date(res.at).toLocaleString()}｜${t('模型：')}${res.model || res.provider}
${ai.verdict ? `\n**${t(ai.verdict)}**｜${t('評論提到的衛生風險：')}${t(ai.hygiene_risk || '—')}｜${t('信心：')}${t(ai.confidence || '—')}\n\n${ai.one_liner || ''}\n` : ''}${sec('各面向', dims)}${sec('店家營運警示', ops)}${sec('總結', ai.summary)}${sec('評論提到的衛生 / 食安問題', li(ai.hygiene_findings, (f) => `${f.issue}（${f.when || ''}${f.rating ? `，${f.rating}★` : ''}）：${f.detail}`))}${sec('推薦品項', li(ai.recommended_items))}${sec('避雷品項', li(ai.avoid_items))}${sec('優點', li(ai.top_praises))}${sec('差評重點', li(ai.top_complaints, (c) => `${c.point || c}${c.mentions ? `（×${c.mentions}）` : ''}`))}${sec('外送相關', ai.delivery_notes)}${sec('關鍵字命中的評論原文', flagged)}`;
}

export function download(filename, text, type = 'text/markdown') {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` })), download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const safeName = (s) => (s || 'review').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
