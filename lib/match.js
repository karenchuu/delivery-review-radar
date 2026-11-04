// 外送店家 ↔ Google 地點的比對分數。
const norm = (s) => (s || '').toLowerCase().normalize('NFKC')
  .replace(/[\s·・\-_|｜,，.。'"“”‘’!！()（）[\]【】]/g, '')
  .replace(/臺/g, '台');

const bigrams = (s) => { const a = []; for (let i = 0; i < s.length - 1; i++) a.push(s.slice(i, i + 2)); return a.length ? a : [s]; };

export function nameSim(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.85 + 0.15 * Math.min(x.length, y.length) / Math.max(x.length, y.length);
  const A = bigrams(x), B = [...bigrams(y)];
  let hit = 0;
  for (const g of A) { const i = B.indexOf(g); if (i >= 0) { hit++; B.splice(i, 1); } }
  return (2 * hit) / (A.length + bigrams(y).length);
}

export function distM(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v == null)) return null;
  const R = 6371e3, r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// 地址相似度：抽出「路/街 + 號」比對
const addrKey = (s) => { const m = normAddr(s).replace(/^.*?[市縣].*?[區鄉鎮市]/, '').match(/([一-龥a-z0-9]{1,8}(?:路|街|大道)(?:[一二三四五六七八九十\d]+段)?)(?:\d+巷)?(?:\d+弄)?(\d+)(?:[-之]\d+)?號/); return m ? m[1] + m[2] : null; };

// 地址正規化：「234新北市永和區秀林里秀朗路2段80號」→「新北市永和區秀朗路二段80號」
const CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
// 地址常見異體／同音誤寫（如汀洲路↔汀州路），比對時視為同字
const VARIANT = { 洲: '州', 峯: '峰', 裏: '裡', 双: '雙', 舘: '館', 鬥: '斗', 陞: '升', 份: '分' };
const VARIANT_RE = new RegExp(`[${Object.keys(VARIANT).join('')}]`, 'g');

export const normAddr = (s) => (s || '').normalize('NFKC').replace(/\s+/g, '').replace(/臺/g, '台').replace(VARIANT_RE, (c) => VARIANT[c])
  .replace(/^(台灣|臺灣)?\d{3,6}/, '').replace(/^(台灣|臺灣)/, '')
  .replace(/([區鄉鎮市])[一-龥]{1,3}[里村](?=[一-龥]{1,8}(路|街|大道))/, '$1')
  .replace(/(\d{1,2})段/g, (_, n) => (+n <= 10 ? CN[+n] : n) + '段')
  .replace(/(\d+)之(\d+)號/g, '$1-$2號');

// 縣市、鄉鎮區：「700臺南市中西區…」→ { city: '台南', dist: '中西區' }
const area = (s) => { const t = normAddr(s); const c = t.match(/([\u4e00-\u9fa5]{2})[市縣]/); const d = c && t.slice(c.index + 3).match(/^([\u4e00-\u9fa5]{1,3}?[區鄉鎮市])/); return { city: c?.[1] || null, dist: d?.[1] || null }; };

export function scoreCandidate(store, place) {
  const n = nameSim(store.name, place.name);
  const d = distM(store.lat, store.lng, place.lat, place.lng);
  const ak = addrKey(store.address), bk = addrKey(place.address);
  const addr = ak && bk ? (ak === bk ? 1 : ak.replace(/\d+$/, '') === bk.replace(/\d+$/, '') ? 0.5 : 0) : null;
  let s = n * 0.6;
  if (d != null) s += d < 80 ? 0.3 : d < 300 ? 0.2 : d < 1000 ? 0.05 : -0.3;
  if (addr != null) s += addr * (d == null ? 0.4 : 0.15); // 沒座標時地址權重拉高
  if (d == null && addr == null) s += 0.1; // 沒有位置資訊時不過度懲罰
  const A = area(store.address), B = area(place.address);
  const cityOk = A.city && B.city ? A.city === B.city : null;
  if (cityOk === false) s -= 0.6; // 不同縣市幾乎不可能是同一家
  else if (cityOk && A.dist && A.dist === B.dist) s += 0.1;
  return { score: Math.round(s * 100) / 100, nameSim: Math.round(n * 100) / 100, distance: d == null ? null : Math.round(d), addrMatch: addr, cityOk };
}

export function rankCandidates(store, places) {
  return places.map((p) => ({ ...p, match: scoreCandidate(store, p) })).sort((a, b) => b.match.score - a.match.score);
}

export const confidence = (score) => score >= 0.75 ? 'high' : score >= 0.5 ? 'medium' : 'low';

const TW_ADDR = /(?:[臺台][灣])?[\u4e00-\u9fa5]{1,3}[市縣][\u4e00-\u9fa5]{1,4}[區鄉鎮市][^\n,，|]{0,30}?(?:路|街|大道|巷|弄)[^\n,，|]{0,20}?號(?:[^\n,，|]{0,8}?樓)?/;
export function cleanAddress(s) {
  if (!s) return s;
  const t = s.replace(/^\s*[(（\[【][^)）\]】]{0,4}[)）\]】]\s*/, '').replace(/^(地址|Address)\s*[:：]\s*/i, '').trim();
  const m = t.replace(/\s+/g, '').match(TW_ADDR);
  return m ? m[0] : t;
}
