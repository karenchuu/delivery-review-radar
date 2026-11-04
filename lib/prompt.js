// 組 prompt、解析模型回傳的 JSON。
import { getLang } from './i18n.js';
export const SYSTEM = `你是外送點餐前的評論分析助手。只根據提供的 Google 評論判斷，不可捏造評論內容或日期。
要評估四個面向，另外檢查店家營運異常（一店多名、已關店仍接單、謊報出餐）：1) 衛生與食安（蟑螂、蟲、老鼠、異物、頭髮、發霉、食物中毒、腸胃不適、沒熟）2) 味道 3) 速度（出餐、等待、外送時間）4) 服務態度。另外整理差評的共同原因與值得點/避開的品項。
評論依時間由新到舊，近期的權重較高。請逐則閱讀判斷，不要只依賴評論後面標的關鍵字（關鍵字只是提示，可能漏掉或誤判）；反諷要看懂，例如 1 星配「驚為天人」是負評。1–2 星但沒寫明原因的，歸到最可能的面向。
Google 整體星等包含所有年份，可作參考，但以這批近期評論為主；某面向幾乎沒有評論提到時 score 給 null。
描述衛生問題時一律用轉述語氣（例如「有評論者表示…」「評論提到…」），不可寫成已證實的事實，也不要斷言店家違法或必然不衛生。
注意評論時間：很舊的單一事件權重較低，近期且多人提到的問題權重較高。評論數太少時要說明信心不足。
只輸出一個 JSON 物件，不要 markdown，不要多餘文字。用繁體中文。`;

// 英文介面：說明維持中文（評論多半是中文），但要求用英文寫；列舉值維持中文，介面再翻譯
const EN_NOTE = `\n\nIMPORTANT: Write every free-text value in English (one_liner, summary, details, issues, dimension summaries, biggest_issue, complaints, praises, recommended/avoid items, delivery notes). Keep dish names in their original language and add a short English description in parentheses. Keep the enum values (verdict, hygiene_risk, confidence) exactly as the Chinese options in the schema.`;
export const system = () => (getLang() === 'en' ? SYSTEM.replace('用繁體中文。', '') + EN_NOTE : SYSTEM);

const SCHEMA = `{
  "verdict": "放心點" | "可以點但留意" | "建議避開",
  "hygiene_risk": "低" | "中" | "高" | "資料不足",
  "one_liner": "一句話結論（30 字內）",
  "hygiene_findings": [{ "issue": "問題類型", "detail": "評論描述（自己的話簡述）", "when": "評論時間", "rating": 1, "review_index": 0 }],
  "dimensions": {
    "taste":   { "score": 1-5 或 null, "summary": "味道一句話（20 字內）", "pos": 正面提及數, "neg": 負面提及數, "pos_idx": [正面評論編號], "neg_idx": [負面評論編號] },
    "speed":   { "score": 1-5 或 null, "summary": "出餐/外送速度一句話", "pos": 0, "neg": 0, "pos_idx": [], "neg_idx": [] },
    "service": { "score": 1-5 或 null, "summary": "服務態度一句話", "pos": 0, "neg": 0, "pos_idx": [], "neg_idx": [] }
  },
  "biggest_issue": "這家店最大的問題（15 字內），沒有明顯問題就空字串",
  "operations": { "alert": true 或 false, "summary": "營運異常的描述（轉述語氣），沒有就空字串", "review_idx": [] },
  "top_complaints": [{ "point": "差評原因", "mentions": 3 }],
  "top_praises": ["優點"],
  "recommended_items": ["推薦品項"],
  "avoid_items": ["避雷品項"],
  "delivery_notes": "外送相關（份量、包裝、灑出、等待）的觀察，沒有就空字串",
  "confidence": "高" | "中" | "低",
  "summary": "3~5 句總結"
}`;

export function buildPrompt({ store, place, reviews, scan, st, recency, ops, items }) {
  const lines = reviews.map((r, i) => `[${i}] ${r.rating ?? '?'}★ ${r.date || ''}${r.hygiene ? ` ⚠${r.hygiene.tags.join('/')}` : ''}${r.dims?.length ? ` [${r.dims.join(' ')}]` : ''}${r.ops ? ' ⚠營運' : ''}\n${(r.text || '').replace(/\s+/g, ' ').slice(0, 500)}`);
  return `外送平台店家：${store.name}（${store.platform}）${store.address ? `\n外送平台地址：${store.address}` : ''}
Google 地點：${place?.name || '未知'}｜${place?.address || ''}｜整體 ${place?.rating ?? '?'}★，共 ${place?.count ?? '?'} 則評論
本次取得 ${st.n} 則最新評論（${recency?.extended ? `近 ${recency.months} 個月只有 ${recency.within} 則，已往前補到 ${recency.kept} 則，最舊的是 ${recency.oldest}` : recency?.months ? `近 ${recency.months} 個月內` : '不限時間'}，依時間由新到舊），其中 1-2 星 ${st.low} 則。關鍵字預掃描命中：${Object.entries({ ...scan.tags, ...ops?.tags }).map(([k, v]) => `${k}×${v}`).join('、') || '無'}${store.menu?.length ? `\n菜單品項（推薦/避雷請盡量對應這些名稱）：${store.menu.slice(0, 60).join('、')}` : ''}${items?.length ? `\n評論提到的品項統計：${items.map((x) => `${x.label}（${x.n} 則，平均 ${x.avg ?? '?'}★）`).join('、')}` : ''}

評論：
${lines.join('\n\n')}

請依此 JSON 格式回答：
${SCHEMA}`;
}

export function parseJson(text) {
  const t = (text || '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  try { return JSON.parse(t); } catch { /* fallthrough */ }
  const s = t.indexOf('{'), e = t.lastIndexOf('}');
  if (s >= 0 && e > s) { try { return JSON.parse(t.slice(s, e + 1)); } catch { /* fallthrough */ } }
  return { summary: t, verdict: null, parseError: true };
}

// 給 claude.ai / chatgpt.com 網頁版的單段 prompt
export const handoffPrompt = (ctx) => getLang() === 'en'
  ? `${SYSTEM.replace('只輸出一個 JSON 物件，不要 markdown，不要多餘文字。用繁體中文。', '')}\n\nAnswer in English as a bulleted list, and end with a one-line verdict: OK to order / OK, but be careful / Better avoid.\n\n${buildPrompt(ctx).replace(/請依此 JSON 格式回答：[\s\S]*$/, '')}`
  : `${SYSTEM.replace('只輸出一個 JSON 物件，不要 markdown，不要多餘文字。', '請用條列整理，最後給一句結論（放心點 / 可以點但留意 / 建議避開）。')}\n\n${buildPrompt(ctx).replace(/請依此 JSON 格式回答：[\s\S]*$/, '')}`;
