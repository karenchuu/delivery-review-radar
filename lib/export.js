import { DISCLAIMER } from './disclaimer.js';

const li = (arr, f = (x) => x) => (arr || []).map((x) => `- ${f(x)}`).join('\n');

export function toMarkdown(res) {
  const ai = res.ai || {}, p = res.place || {}, s = res.store || {};
  const sec = (t, body) => (body ? `\n## ${t}\n\n${body}\n` : '');
  const flagged = (res.scan?.flagged || []).map((r) => `- **${r.hygiene.tags.join('、')}**｜${r.rating ?? '?'}★｜${r.date || ''}\n  > ${(r.text || '').replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
  return `# ${s.name || p.name}｜評論摘要

> ${DISCLAIMER.join('\n> ')}

- 外送平台：${s.platform || ''}　${s.url || ''}
- Google 地點：${p.name || ''}｜${p.address || ''}｜${p.rating ?? '?'}★（${p.count ?? '?'} 則）
- Google Maps：${p.url || ''}
- 評論範圍：${res.recency?.months ? `近 ${res.recency.months} 個月（${res.recency.kept} 則）` : '不限'}
- 查詢時間：${new Date(res.at).toLocaleString()}｜模型：${res.model || res.provider}
${ai.verdict ? `\n**${ai.verdict}**｜評論提到的衛生風險：${ai.hygiene_risk || '—'}｜信心：${ai.confidence || '—'}\n\n${ai.one_liner || ''}\n` : ''}${sec('各面向', ai.dimensions ? ['taste:味道', 'speed:速度', 'service:服務'].map((x) => { const [k, l] = x.split(':'), d = ai.dimensions[k] || {}; return `- **${l}**：${d.score ?? '資料不足'}${d.score != null ? '/5' : ''}｜${d.summary || ''}（👍${d.pos ?? 0} 👎${d.neg ?? 0}）`; }).join('\n') : '')}${sec('店家營運警示', ai.operations?.alert || res.ops?.maxLevel ? `${ai.operations?.summary || '有評論提到可能的營運異常'}（${Object.entries(res.ops?.tags || {}).map(([k, v]) => `${k}×${v}`).join('、')}）` : '')}${sec('總結', ai.summary)}${sec('評論提到的衛生 / 食安問題', li(ai.hygiene_findings, (f) => `${f.issue}（${f.when || ''}${f.rating ? `，${f.rating}★` : ''}）：${f.detail}`))}${sec('推薦品項', li(ai.recommended_items))}${sec('避雷品項', li(ai.avoid_items))}${sec('優點', li(ai.top_praises))}${sec('差評重點', li(ai.top_complaints, (c) => `${c.point || c}${c.mentions ? `（×${c.mentions}）` : ''}`))}${sec('外送相關', ai.delivery_notes)}${sec('關鍵字命中的評論原文', flagged)}`;
}

export function download(filename, text, type = 'text/markdown') {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` })), download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const safeName = (s) => (s || 'review').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
