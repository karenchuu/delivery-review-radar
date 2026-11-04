import { getSettings } from './lib/settings.js';
import { t } from './lib/i18n.js';
import { ageDays, withinMonths } from './lib/age.js';
import { searchPlaces, placeDetails, mapsUrl, geocode, nearbyFood } from './lib/places.js';
import { rankCandidates, scoreCandidate, confidence, cleanAddress } from './lib/match.js';
import { scanAll, scanReview, scanDims, dimTags, stats, scanOps, otherNegatives, menuMentions, OPS_RULES } from './lib/keywords.js';
import { system, buildPrompt, parseJson, handoffPrompt } from './lib/prompt.js';
import { complete, modelOptions, resolveModel, PROVIDERS } from './lib/llm.js';
import { startSignIn, handleCallback, signOut, getAuth } from './lib/chatgpt-auth.js';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

const progress = (step) => chrome.runtime.sendMessage({ type: 'RR_PROGRESS', step }).catch(() => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BADGE = { 放心點: ['OK', '#16a34a'], 可以點但留意: ['!', '#d97706'], 建議避開: ['✕', '#dc2626'] };

// ---------- 店家偵測 ----------
async function storeOfTab(tabId) {
  try { return await chrome.tabs.sendMessage(tabId, { type: 'RR_GET_STORE' }); } catch {
    // 擴充安裝前就開著的分頁：補注入
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content/extract.js', 'content/delivery.js'] });
      return await chrome.tabs.sendMessage(tabId, { type: 'RR_GET_STORE' });
    } catch { return null; }
  }
}

async function activeTab() { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return t; }

const cacheKey = (store) => `cache:${store.platform}:${store.storeId || store.name}`;

async function setBadge(tabId, verdict, isStore) {
  const [text, color] = verdict ? BADGE[verdict] || ['?', '#6b7280'] : isStore ? ['●', '#6b7280'] : ['', '#6b7280'];
  await chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  await chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
}

// ---------- Google Maps 頁面讀取 ----------
function waitTabComplete(tabId, timeout = 20000) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); chrome.tabs.onUpdated.removeListener(l); resolve(); };
    const l = (id, info) => id === tabId && info.status === 'complete' && done();
    const t = setTimeout(done, timeout);
    chrome.tabs.onUpdated.addListener(l);
    chrome.tabs.get(tabId).then((tab) => tab.status === 'complete' && done()).catch(done);
  });
}

// 讀取失敗時保留 Google 地圖分頁，下一次（自動重查）直接在同一個已經暖好的分頁重新載入
let warmMaps = null; // { tabId, winId, timer }
async function mapsTab(url, settings) {
  if (warmMaps) {
    clearTimeout(warmMaps.timer);
    const t = await chrome.tabs.get(warmMaps.tabId).catch(() => null);
    if (t) { await chrome.tabs.update(warmMaps.tabId, { url }); return warmMaps; }
    warmMaps = null;
  }
  if (settings.scrapeWindow === 'tab') return { tabId: (await chrome.tabs.create({ url, active: false })).id };
  const w = await chrome.windows.create({ url, type: 'popup', focused: false, width: 520, height: 900, top: 0, left: 0 });
  return { winId: w.id, tabId: w.tabs[0].id };
}
const closeMaps = (m) => (m.winId ? chrome.windows.remove(m.winId) : chrome.tabs.remove(m.tabId)).catch(() => {});

async function scrapeMaps(url, settings, store = {}, slow = 1, mode = 'name') {
  const m = await mapsTab(url, settings);
  const { tabId } = m;
  let ok = false;
  try {
    await waitTabComplete(tabId);
    // 只注入到擴充自己開的這個分頁，不常駐在使用者瀏覽的 Google 地圖；頁面中途跳轉會讓注入失效，所以定期補注入（有防重複）
    const inject = () => chrome.scripting.executeScript({ target: { tabId }, files: ['content/gmaps.js'] }).catch(() => {});
    await inject();
    const job = (async () => {
      for (let i = 0; i < 30; i++) {
        if (i % 3 === 2) await inject();
        try { return await chrome.tabs.sendMessage(tabId, { type: 'RR_SCRAPE', opts: { max: settings.maxReviews, maxAgeDays: settings.recencyMonths ? Math.round(settings.recencyMonths * 30.4) : 0, minRecent: settings.recencyMin, fillTo: settings.recencyFill, name: store.name, address: store.address, slow, mode } }); } catch { await sleep(500); }
      }
      return { ok: false, error: t('Google 地圖頁面沒有回應') };
    })();
    const res = await Promise.race([job, sleep(75000 * slow).then(() => ({ ok: false, error: t('讀取 Google 地圖評論逾時') }))]);
    if (res?.place) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      const mm = (tab?.url || res.place.url || '').match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);  // 只用地點座標；@lat,lng 是地圖視窗中心，會算出錯誤距離
      if (mm) Object.assign(res.place, { lat: +mm[1], lng: +mm[2] });
      if (tab?.url) res.place.url = tab.url;
    }
    ok = !!res?.ok || res?.reason === 'nomatch';
    return res;
  } finally {
    if (ok) { closeMaps(m); warmMaps = null; }
    else { warmMaps = { ...m, timer: setTimeout(() => { closeMaps(m); warmMaps = null; }, 120000) }; } // 失敗：留著給下一次重查用，2 分鐘沒用就關
  }
}

// ---------- 交給 claude.ai / chatgpt.com：開新分頁並把 prompt 填進輸入框（不自動送出） ----------
function fillComposer(text) {
  const el = document.querySelector('div.ProseMirror[contenteditable="true"], #prompt-textarea, textarea[name="prompt-textarea"], [contenteditable="true"][role="textbox"], textarea');
  if (!el) return 'nobox';
  el.focus();
  if (el.tagName === 'TEXTAREA') {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    // ProseMirror 編輯器吃 paste 事件最穩；不行再用 insertText
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    if (!(el.textContent || '').includes(text.slice(0, 15))) document.execCommand('insertText', false, text);
  }
  return (el.value || el.textContent || '').includes(text.slice(0, 15)) ? 'ok' : 'failed';
}

async function handoffTo(provider, prompt) {
  const url = provider === 'handoff-claude' ? 'https://claude.ai/new' : 'https://chatgpt.com/';
  const { id: tabId } = await chrome.tabs.create({ url });
  await waitTabComplete(tabId);
  for (let i = 0; i < 30; i++) {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: fillComposer, args: [prompt] }).catch(() => [{}]);
    if (r?.result === 'ok') return { filled: true };
    await sleep(700); // SPA 載入或還沒登入
  }
  return { filled: false };
}

// ---------- 主流程 ----------
async function analyze(store, opts = {}) {
  const { force = false, placeId = null, placeUrl = null } = opts;
  const userPicked = !!(placeId || placeUrl);
  const s = await getSettings();
  store = { ...store, address: cleanAddress(store.address) };
  const key = cacheKey(store);
  if (!force && !placeId && !placeUrl) {
    const c = (await chrome.storage.local.get(key))[key];
    if (c && !c.incomplete && Date.now() - c.at < s.cacheHours * 3600e3) return { ...c, cached: true };
  }
  const useApi = s.source !== 'maps' && !!s.keys.google;
  const useMaps = s.source !== 'api' || !s.keys.google;
  let place = null, candidates = [], reviews = [], warnings = [];

  let mapsFailed = false;

  if (useApi) {
    progress(t('用 Google Places 比對店家…'));
    // 外送頁沒給座標（Uber Eats 常見）時，先用地址定位，搜尋才會限定在附近、距離也能參與比對
    if (store.lat == null && store.address) {
      const g = await geocode(s.keys.google, store.address).catch(() => null);
      if (g) store = { ...store, ...g, geocoded: true };
    }
    candidates = rankCandidates(store, await searchPlaces(s.keys.google, store));
    // 找不到同名店家：列出這個地址附近的店，讓使用者挑（外送店名常和 Google 上不同）
    if (!placeId && !(candidates[0]?.match.score >= 0.5 && candidates[0]?.match.nameSim >= 0.5) && store.lat != null) {
      progress(t('Google 上找不到同名店家，改找這個地址附近的店…'));
      const near = await nearbyFood(s.keys.google, store).catch(() => []);
      const ids = new Set(candidates.map((c) => c.id));
      candidates = rankCandidates(store, [...candidates, ...near.filter((p) => !ids.has(p.id))]);
    }
    // 自動選定要同時「分數夠高」且「店名相近」；同一地址但不同名字的店（同棟可能有好幾家）一律讓使用者確認
    const top = candidates[0];
    const chosen = placeId ? candidates.find((c) => c.id === placeId) || { id: placeId } : top && top.match.score >= 0.5 && top.match.nameSim >= 0.5 ? top : null;
    if (!chosen) {
      // 不猜：沒有可信的同一家時，交給使用者選（不寫入紀錄）
      return { needsPick: true, key, store, candidates: candidates.slice(0, 8), at: Date.now() };
    }
    const d = await placeDetails(s.keys.google, chosen.id);
    place = { ...d.place, match: chosen.match || scoreCandidate(store, d.place) };
    reviews = d.reviews;
  }

  if (useMaps) {
    progress(t('開啟 Google 地圖，依最新排序讀取評論…'));
    // 第一次常因 Google 地圖冷啟動載入慢而失敗：最多自動重試 3 次，每次多等一點（「找不到相符的店」不重試）
    const tryScrape = (url, mode) => scrapeMaps(url, s, store, 1 + (opts.attempt || 0) * 0.5, mode);
    const trusted = placeUrl || place?.id; // 使用者指定的或 Places API 已確認的地點
    let r = await tryScrape(placeUrl || mapsUrl(store, place?.id), trusted ? 'url' : 'name');
    // 店名對不上：改用地址找門牌相同的店（外送平台的店名常和 Google 上不同）
    if (r?.reason === 'nomatch' && store.address) {
      progress(t('Google 上找不到同名店家，改用地址找同門牌的店…'));
      const r2 = await tryScrape(`https://www.google.com/maps/search/${encodeURIComponent(`${store.address} 餐廳`)}?hl=zh-TW`, 'address');
      if (r2?.ok) {
        r = r2;
        if (scoreCandidate(store, r2.place || {}).nameSim < 0.9) warnings.push(t('Google 上的店名和外送平台不同：外送是「{a}」，同一個門牌在 Google 上是「{b}」，請確認是同一家', { a: store.name, b: r2.place?.name }));
      } else if (!place) {
        const seenUrl = new Set();
        const options = [...(r.options || []), ...(r2?.options || [])].filter((o) => o.url && !seenUrl.has(o.url) && seenUrl.add(o.url));
        return { needsPick: true, key, store, at: Date.now(), candidates: options.map((o) => ({ url: o.url, name: o.name, address: o.text, maps: true })) };
      }
    }
    if (r?.ok) {
      if (!place) place = { ...r.place, match: scoreCandidate(store, r.place) };
      else place = { ...r.place, ...place };
      place.matchedBy = r.matchedBy;
      const seen = new Set(reviews.map((x) => x.text.slice(0, 60)));
      reviews.push(...r.reviews.filter((x) => !seen.has(x.text.slice(0, 60))));
      if (r.warning) warnings.push(t(r.warning));
    } else {
      mapsFailed = true;
      if (!place) throw Object.assign(new Error(t('Google 地圖讀取失敗：{e}', { e: t(r?.error || '未知錯誤') })), { retry: true });
      warnings.push(t('Google 地圖讀取失敗（{e}），目前只有 Places API 的 {n} 則評論。請再按一次「查評論」', { e: t(r?.error || '未知錯誤'), n: reviews.length }));
    }
  }
  if (!place) throw new Error(warnings.join(t('；')) || t('找不到 Google 地點'));
  place.match.level = confidence(place.match.score);

  const all = reviews.map((r) => ({ ...r, ageDays: ageDays(r.publishTime || r.date) }));
  // 新到舊；範圍內有 recencyMin 則以上就只用範圍內的，否則往前補到 recencyFill 則
  all.sort((a, b) => (a.ageDays ?? 9e9) - (b.ageDays ?? 9e9));
  const within = all.filter((r) => withinMonths(r.ageDays, s.recencyMonths));
  const extended = !!s.recencyMonths && within.length < s.recencyMin;
  reviews = extended ? all.slice(0, Math.max(s.recencyFill, within.length)) : within.slice(0, s.maxReviews);
  const recency = { months: s.recencyMonths, within: within.length, kept: reviews.length, dropped: all.length - reviews.length, extended, oldest: reviews[reviews.length - 1]?.date || '' };
  reviews = reviews.map((r) => ({ ...r, hygiene: scanReview(r.text, r.rating), dims: dimTags(r.text), ops: OPS_RULES.some((x) => x.re.test(r.text || '')) }));
  const scan = scanAll(reviews), st = stats(reviews), dims = scanDims(reviews), ops = scanOps(reviews), others = otherNegatives(reviews), items = menuMentions(reviews, store.menu);
  const data = { key, at: Date.now(), incomplete: mapsFailed, store, place, candidates: candidates.slice(0, 5), reviews, scan, dims, ops, others, items, recency, stats: st, warnings };
  // 門牌對不上（或外送頁沒有地址可比）：先請使用者確認是同一家，確認後才總結
  const mm = place.match || {};
  const sameDoor = mm.addrMatch === 1 || place.matchedBy === 'address';
  const nearSame = mm.distance != null && mm.distance < 30 && mm.nameSim >= 0.5; // 30 m 內、店名相近
  const sameName = mm.nameSim >= 0.9 && mm.cityOk !== false && (mm.addrMatch >= 0.5 || (mm.distance != null && mm.distance < 200)); // 同名、同一條路或很近
  if (!userPicked && !sameDoor && !nearSame && !sameName) {
    await chrome.storage.local.set({ [`pending:${key}`]: data });
    return { needsConfirm: true, key, store, place, candidates: data.candidates, reviewCount: reviews.length, at: data.at };
  }
  return summarize(s, data);
}

// 只重跑總結：用已經抓好的評論資料，不重新讀 Google Maps
async function summarize(s, data) {
  const ctx = { store: data.store, place: data.place, reviews: data.reviews, scan: data.scan, st: data.stats, recency: data.recency, ops: data.ops, items: data.items };
  const { ai: oldAi, handoff: _h, pending: _p, cached: _c, fromHistory: _f, aiError: _e, previous = [], ...rest } = data;
  // 保留前幾次（其他模型）的總結，最多 5 筆
  const prev = oldAi ? [...previous.filter((x) => !(x.provider === data.provider && x.model === data.model)), { provider: data.provider, model: data.model, ai: oldAi, at: data.summarizedAt || data.at }].slice(-5) : previous;
  if (PROVIDERS[s.provider]?.needs !== 'handoff') s.models[s.provider] = await resolveModel(s, s.provider);
  const base = { ...rest, previous: prev, provider: s.provider, model: s.models[s.provider] || '', summarizedAt: Date.now() };
  let result;
  if (PROVIDERS[s.provider]?.needs === 'handoff') result = { ...base, handoff: { provider: s.provider, prompt: handoffPrompt(ctx) } };
  else if (!ctx.reviews?.length) result = { ...base, ai: { verdict: null, summary: t('沒有取得任何評論，無法判斷。'), confidence: '低' } };
  else {
    // 先把不需要模型的部分送給側邊欄顯示，AI 區塊顯示「產生中」
    chrome.runtime.sendMessage({ type: 'RR_PARTIAL', result: { ...base, pending: true } }).catch(() => {});
    progress(t('請 {p} 整理重點…', { p: `${t(PROVIDERS[s.provider].label)}${base.model ? ` ${base.model}` : ''}` }));
    const text = await complete(s, system(), buildPrompt(ctx));
    result = { ...base, ai: parseJson(text) };
  }
  await chrome.storage.local.set({ [data.key]: result });
  return result;
}

// ---------- 訊息 ----------
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const run = (p) => { p.then((v) => reply({ ok: true, ...v }), (e) => reply({ ok: false, error: String(e?.message || e), retry: !!e?.retry })); return true; };
  switch (msg.type) {
    case 'RR_STORE_CHANGED':
      if (sender.tab) {
        setBadge(sender.tab.id, null, msg.store?.isStore);
        chrome.runtime.sendMessage({ type: 'RR_ACTIVE_STORE', tabId: sender.tab.id, store: msg.store }).catch(() => {});
      }
      return;
    case 'RR_GET_ACTIVE':
      return run((async () => {
        const tab = await activeTab();
        if (!tab) return { store: null };
        const store = /foodpanda|ubereats/.test(tab.url || '') ? await storeOfTab(tab.id) : null;
        const cached = store ? (await chrome.storage.local.get(cacheKey(store)))[cacheKey(store)] || null : null;
        return { tabId: tab.id, store, cached };
      })());
    case 'RR_ANALYZE':
      return run((async () => {
        const res = await analyze(msg.store, msg.opts);
        if (msg.tabId && !res.needsPick && !res.needsConfirm) setBadge(msg.tabId, res.ai?.verdict, true);
        return { result: res };
      })());
    case 'RR_LIST_MODELS':
      return run((async () => ({ ...(await modelOptions({ ...(await getSettings()), ...msg.settings }, msg.provider, msg.force)) }))());
    case 'RR_HISTORY':
      return run((async () => {
        const all = await chrome.storage.local.get(null);
        const items = Object.entries(all).filter(([k]) => k.startsWith('cache:')).map(([k, v]) => ({
          key: k, at: v.at, name: v.store?.name, platform: v.store?.platform, place: v.place?.name, rating: v.place?.rating,
          verdict: v.ai?.verdict || null, maxLevel: Math.max(v.scan?.maxLevel || 0, v.ops?.maxLevel || 0), one: v.ai?.one_liner || '', dims: Object.fromEntries(Object.entries(v.ai?.dimensions || {}).map(([k, d]) => [k, d?.score ?? null])),
        })).sort((a, b) => b.at - a.at);
        return { items };
      })());
    case 'RR_HISTORY_GET': return run(chrome.storage.local.get(msg.key).then((o) => ({ result: o[msg.key] ? { ...o[msg.key], key: msg.key, fromHistory: true } : null })));
    case 'RR_HISTORY_EXPORT': return run(chrome.storage.local.get(null).then((o) => ({ results: Object.entries(o).filter(([k]) => k.startsWith('cache:')).map(([, v]) => v) })));
    case 'RR_HISTORY_DELETE': return run(chrome.storage.local.remove(msg.keys).then(() => ({})));
    case 'RR_CONFIRM':
      return run((async () => {
        const k = `pending:${msg.key}`;
        const data = (await chrome.storage.local.get(k))[k];
        if (!data) throw new Error(t('確認逾時，請重新查詢'));
        await chrome.storage.local.remove(k);
        const res = await summarize(await getSettings(), { ...data, place: { ...data.place, confirmedByUser: true } });
        if (msg.tabId) setBadge(msg.tabId, res.ai?.verdict, true);
        return { result: res };
      })());
    case 'RR_RESUMMARIZE':
      return run((async () => {
        const data = (await chrome.storage.local.get(msg.key))[msg.key];
        if (!data?.reviews) throw new Error(t('找不到這筆紀錄的評論資料，請重新查詢'));
        const res = await summarize(await getSettings(), data);
        if (msg.tabId) setBadge(msg.tabId, res.ai?.verdict, true);
        return { result: res };
      })());
    case 'RR_DISMISS':
      // 使用者標記關鍵字誤判：移除該則的衛生標記，重算統計後存回紀錄
      return run((async () => {
        const data = (await chrome.storage.local.get(msg.key))[msg.key];
        if (!data) throw new Error(t('找不到這筆紀錄'));
        data.reviews = data.reviews.map((r) => (r.id === msg.reviewId ? { ...r, hygiene: null, hygieneDismissed: true } : r));
        data.scan = scanAll(data.reviews.map((r) => (r.hygieneDismissed ? { ...r, text: '' } : r)));
        await chrome.storage.local.set({ [msg.key]: data });
        return { result: { ...data, cached: true } };
      })());
    case 'RR_CLOSE_MAPS': if (warmMaps) { clearTimeout(warmMaps.timer); closeMaps(warmMaps); warmMaps = null; } return;
    case 'RR_HANDOFF': return run(handoffTo(msg.provider, msg.prompt));
    case 'RR_CHATGPT_SIGNIN': return run(startSignIn().then(() => ({})));
    case 'RR_CHATGPT_SIGNOUT': return run(signOut().then(() => ({})));
    case 'RR_CHATGPT_STATUS': return run(getAuth().then((a) => ({ auth: a && !a.signedOut && a.access_token ? { email: a.email, planUsage: a.planUsage } : null })));
  }
});

// Sign in with ChatGPT 的 loopback callback：在導向發生時攔截
chrome.webNavigation.onBeforeNavigate.addListener(async ({ url, tabId }) => {
  try {
    const auth = await handleCallback(url);
    if (auth) chrome.runtime.sendMessage({ type: 'RR_CHATGPT_AUTH', ok: true, email: auth.email, planUsage: auth.planUsage }).catch(() => {});
  } catch (e) {
    chrome.tabs.remove(tabId).catch(() => {});
    chrome.runtime.sendMessage({ type: 'RR_CHATGPT_AUTH', ok: false, error: e.message }).catch(() => {});
  }
}, { url: [{ hostEquals: '127.0.0.1', ports: [1455], pathEquals: '/auth/callback' }] });

// 切換分頁時更新側邊欄
chrome.tabs.onActivated.addListener(({ tabId }) => chrome.runtime.sendMessage({ type: 'RR_TAB_SWITCHED', tabId }).catch(() => {}));
