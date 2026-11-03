// 衛生關鍵字掃描：不靠模型也能先標出可疑評論。
export const HYGIENE_RULES = [
  { level: 3, tag: '蟑螂/老鼠', re: /蟑螂|小強|老鼠|鼠屎|cockroach|roach|\brats?\b|\bmice\b|mouse droppings/i },
  { level: 3, tag: '食物中毒', re: /食物中毒|食物中\s*毒|送急診|掛急診|food poisoning/i },
  { level: 3, tag: '蛆/發霉', re: /蛆|發霉|長黴|黴菌|maggots?|mou?ldy?/i },
  { level: 2, tag: '吃到蟲', re: /(?<!冬)蟲(?!草|夏)|蒼蠅|果蠅|螞蟻|bugs?\b|insects?|\bfl(y|ies)\b|worms?\b/i },
  { level: 2, tag: '腸胃不適', re: /拉肚子|腹瀉|上吐下瀉|嘔吐|胃痛|肚子痛|diarrh(o)?ea|vomit|stomach ache|sick after/i },
  // 異物要有「吃到／在食物裡」的上下文：「紅色頭髮的男生」不算
  { level: 2, tag: '異物', re: /(吃到|吃出|咬到|夾到|挑出|撈到|看到|發現|竟然有|有一?根|有幾根|一根|兩根|好幾根|一撮|一片)[^，。,.!！?？\n]{0,6}(頭髮|毛髮|指甲|塑膠|鐵絲|鋼刷|玻璃|釘書針|OK繃)|(頭髮|毛髮|指甲|塑膠片|鐵絲|鋼刷|玻璃)[^，。,.!！\n]{0,6}(在|混|夾|卡|掉|跑).{0,8}(飯|麵|湯|餐|菜|肉|便當|碗|餃|粥|裡|中|內)|(飯|麵|湯|餐點|菜|肉|便當|碗|餃|粥|飲料)(裡|中|內|裡面)[^，。,.!！\n]{0,6}(頭髮|毛髮|指甲|塑膠|鐵絲|鋼刷|玻璃)|異物|hair in (my|the)|foreign object|plastic in/i },
  { level: 2, tag: '食材變質', re: /酸掉|臭掉|壞掉了|餿|過期|有怪味|spoiled|rotten|expired|smell(ed|s)? (bad|off)/i },
  { level: 1, tag: '衛生/環境', re: /不衛生|衛生(很|太|超)?差|很髒|好髒|髒亂|骯髒|油膩膩|dirty|unhygienic|filthy|unsanitary/i },
  { level: 1, tag: '沒熟', re: /沒熟|未熟|半生不熟|生的雞|血水|undercooked|raw chicken/i },
];

// 否定：「沒有蟑螂」「沒吃到頭髮」「不會拉肚子」
const NEGATED = /(沒有|沒|無|不會|不曾|從沒|從來沒|零|未見|未曾)[^，。,.!！?？\n]{0,3}$/;
const hitWithoutNegation = (re, t) => {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  for (const m of t.matchAll(g)) if (!NEGATED.test(t.slice(Math.max(0, m.index - 6), m.index))) return true;
  return false;
};

// rating：4–5 星的好評很少是在抱怨衛生，只保留最嚴重的（蟑螂、老鼠、食物中毒、發霉）
export function scanReview(text, rating = null) {
  const t = text || '';
  const hits = HYGIENE_RULES.filter((r) => hitWithoutNegation(r.re, t)).filter((r) => !(rating >= 4 && r.level < 3));
  return hits.length ? { level: Math.max(...hits.map((h) => h.level)), tags: hits.map((h) => h.tag) } : null;
}

export function scanAll(reviews) {
  const flagged = reviews.map((r) => ({ ...r, hygiene: scanReview(r.text, r.rating) })).filter((r) => r.hygiene);
  flagged.sort((a, b) => b.hygiene.level - a.hygiene.level || (a.rating ?? 5) - (b.rating ?? 5));
  const tags = {};
  flagged.forEach((r) => r.hygiene.tags.forEach((t) => (tags[t] = (tags[t] || 0) + 1)));
  const maxLevel = flagged.reduce((m, r) => Math.max(m, r.hygiene.level), 0);
  return { flagged, tags, maxLevel };
}

export function stats(reviews) {
  const rated = reviews.filter((r) => r.rating);
  const dist = [1, 2, 3, 4, 5].map((s) => rated.filter((r) => Math.round(r.rating) === s).length);
  return { n: reviews.length, low: dist[0] + dist[1], dist };
}

// 衛生以外的面向：味道、速度、服務。正負面關鍵字各自計數。
export const DIMENSIONS = {
  taste: {
    label: '味道', icon: '🍜',
    pos: /好吃|美味|超讚|很香|好香|入味|鮮甜|必點|大推|好喝|涮嘴|回購|再訂|會再來|驚艷|delicious|tasty|yummy|flavou?rful/i,
    neg: /難吃|不好吃|沒味道|沒什麼味道|淡而無味|變淡|太淡|太鹹|過鹹|鹹死|太甜|死甜|甜得|(是|變|吃起來)甜的|太油|很油|油膩|乾柴|很柴|焦掉|燒焦|焦了|怪怪的|味道(很|有點)?怪|不(太)?合胃口|不新鮮|有(股)?(怪|臭)味|腥|很普通|味道普通|踩雷|雷店|不推|廚餘|全丟|丟掉|倒掉|吃不下|吃不了|噁心|🤢|bland|tasteless|too salty|greasy|disgusting|not tasty|inedible/i,
  },
  speed: {
    label: '速度', icon: '⏱',
    pos: /出餐(很|超|蠻|算)?快|上菜(很|超|蠻)?快|速度(很|超|蠻)?快|不用等|很快就(到|送|出)|準時|fast|quick|on time|prompt/i,
    // 「等了 40 分鐘」「做半小時還出不了餐」「外送超久」「一路等到 10 點」
    neg: /等(了|候|等)?.{0,6}?(\d+|[一二三四五六七八九十兩半幾]+)\s*(個)?\s*(分鐘|小時|鐘頭)|(\d+|[一二兩半])\s*(個)?\s*(小時|鐘頭).{0,6}(還|才|都)|出不了餐|還沒(好|做好|做完|出餐|送到|送來|到)|(等|送|外送|出餐|上菜|做|備餐|配送).{0,8}(超|很|好|太|有夠|非常之?|超級)久|久到|等到\s*\d+\s*點|白等|遲遲|出餐(很|超|太)?慢|上菜(很|超|太)?慢|速度(很|超|太)?慢|太慢|遲到|延遲|slow|took forever|waited (so )?long|late delivery|delay/i,
  },
  service: {
    label: '服務', icon: '🙂',
    pos: /親切|熱情|服務(很|超|蠻)?好|態度(很|超|蠻)?好|貼心|有禮貌|老闆(人)?(很|超)?好|friendly|helpful|polite|great service|kind staff/i,
    neg: /態度(很|超|有夠|非常)?差|不耐煩|很兇|好兇|臉很臭|擺臭臉|沒禮貌|不禮貌|服務(很|超)?差|愛理不理|不理人|翻白眼|裝傻|裝死|擺爛|(備註|註明|交代).{0,12}(沒|不|無視|空氣)|看不懂中文|(不能|不讓|沒辦法|無法)(我)?取消|沒有(任何)?通知|rude|unfriendly|bad service|bad attitude|ignored/i,
  },
};

// 營運異常：外送常見的「一店多名」「已關店仍接單」「謊報出餐」
export const OPS_RULES = [
  { level: 3, tag: '一店多名', re: /不同(的)?(名字|店名)|一堆(店)?名|多個店名|(\d|[一二三四五六])(\.\d)?\s*間不同名|換(了|個)?(店)?名|分身(店)?|都是(同)?這間|同一間店|招搖撞騙|詐騙/ },
  { level: 3, tag: '已關店仍接單', re: /沒有(實際)?營業|(已經?|早就?)關(店|門)|店(家)?(門)?關(起來|著)|鐵門.{0,6}拉下|空的訂單|拿不到(餐)?|假營業/ },
  { level: 2, tag: '謊報出餐', re: /(按|顯示)(了)?(已)?完成(備餐)?.{0,30}(沒|還沒|根本)|根本還沒(準備|做)/ },
];
export function scanOps(reviews) {
  const tags = {}, idx = [];
  reviews.forEach((r, i) => {
    const hit = OPS_RULES.filter((x) => x.re.test(r.text || ''));
    if (hit.length) { idx.push(i); hit.forEach((h) => (tags[h.tag] = (tags[h.tag] || 0) + 1)); }
  });
  return { tags, idx, maxLevel: Math.max(0, ...OPS_RULES.filter((x) => tags[x.tag]).map((x) => x.level)) };
}

// 沒對到任何面向、但明顯是負評的（1–2 星或通用罵詞），另外算「其他負評」
const GENERAL_NEG = /爛|垃圾|不要(點|買|用|來)|別(點|吃|買)|千萬(不要|別)|後悔|失望|誇張|警告|小心|雷/;
export function otherNegatives(reviews) {
  return reviews.map((r, i) => i).filter((i) => {
    const r = reviews[i], t = r.text || '';
    if (!t.trim() || scanReview(t, r.rating) || OPS_RULES.some((x) => x.re.test(t)) || dimTags(t).some((x) => x.endsWith('-'))) return false;
    return (r.rating && r.rating <= 2) || GENERAL_NEG.test(t);
  });
}

// 找最大的問題：AI 分數最低（< 3.5）優先；沒有 AI 時看負面提及數
export function worstDimension(dims, ai) {
  const cand = Object.entries(DIMENSIONS).map(([k, d]) => {
    const a = ai?.dimensions?.[k], loc = dims?.[k] || { pos: [], neg: [] };
    const neg = a?.neg ?? loc.neg.length, pos = a?.pos ?? loc.pos.length;
    return { key: k, label: d.label, score: typeof a?.score === 'number' ? a.score : null, neg, pos };
  });
  const scored = cand.filter((c) => c.score != null && c.score < 3.5).sort((a, b) => a.score - b.score);
  if (scored.length) return scored[0];
  const byNeg = cand.filter((c) => c.neg > 0 && c.neg >= c.pos).sort((a, b) => b.neg - a.neg);
  return byNeg[0] || null;
}

export function scanDims(reviews) {
  const out = {};
  for (const [k, d] of Object.entries(DIMENSIONS)) {
    const pos = [], neg = [];
    reviews.forEach((r, i) => { const t = r.text || ''; if (d.neg.test(t)) neg.push(i); else if (d.pos.test(t)) pos.push(i); });
    const rated = [...pos, ...neg].map((i) => reviews[i].rating).filter(Boolean);
    out[k] = { pos, neg, avgRating: rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null };
  }
  return out;
}

export const dimTags = (text) => Object.entries(DIMENSIONS).flatMap(([, d]) => d.neg.test(text || '') ? [`${d.label}-`] : d.pos.test(text || '') ? [`${d.label}+`] : []);

// 菜單品項 × 評論：統計每道菜被提到時的星等，分出推薦和避雷（不需要模型）
const GENERIC = /^(套餐|便當|小菜|飲料|加大|大碗|小碗|單點|組合|加購|白飯|湯|飯|麵|附餐)$/;
const cleanItem = (s) => (s || '').normalize('NFKC').replace(/[（(【\[].*?[）)】\]]/g, '').replace(/\d+\s*(顆|個|入|份|片|g|ml|oz)|[\s*＊#＃\-–—|｜]/gi, '').trim();
export function menuMentions(reviews, menu = []) {
  const groups = new Map(); // key → 顯示名稱
  for (const m of menu) {
    const c = cleanItem(m);
    if (c.length < 2) continue;
    const keys = new Set([c]);
    if (c.length >= 4) keys.add(c.slice(-3)); // 「紅燒牛肉麵」也算「牛肉麵」
    if (c.length >= 3) keys.add(c.slice(-2)); // 「韭菜水餃」也算「水餃」
    for (const k of keys) if (!GENERIC.test(k) && !groups.has(k)) groups.set(k, k === c ? m : k);
  }
  const out = [];
  for (const [k, label] of groups) {
    const hit = reviews.map((r, i) => [r, i]).filter(([r]) => (r.text || '').includes(k));
    if (!hit.length) continue;
    const rated = hit.filter(([r]) => r.rating);
    const avg = rated.length ? rated.reduce((a, [r]) => a + r.rating, 0) / rated.length : null;
    out.push({ key: k, label, n: hit.length, pos: rated.filter(([r]) => r.rating >= 4).length, neg: rated.filter(([r]) => r.rating <= 2).length, avg: avg && Math.round(avg * 10) / 10, idx: hit.map(([, i]) => i) });
  }
  // 同一則評論被長短兩個 key 都算到時，保留較長、較具體的
  const kept = out.sort((a, b) => b.key.length - a.key.length).filter((o, _, arr) => !arr.some((p) => p !== o && p.key.length > o.key.length && p.key.includes(o.key) && p.n >= o.n));
  return kept.sort((a, b) => b.n - a.n).slice(0, 12);
}
