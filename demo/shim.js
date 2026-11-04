// Live Demo 用的 chrome.* 模擬：讓真正的側邊欄程式碼在一般網頁裡跑。
// 店家與評論都是虛構的示範資料（store/src/demo.mjs），不會連到外送平台、Google 或任何模型。
(() => {
  const data = import('./store/src/demo.mjs');
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const clone = (o) => (o === undefined ? o : JSON.parse(JSON.stringify(o)));
  const speed = +(new URLSearchParams(location.search).get('speed') || 1);
  const msgL = [], storeL = [];
  const db = {};
  const ready = data.then(({ demoHistory }) => {
    // 主示範店不放進紀錄，打開時「查評論」才會亮起來
    for (const r of demoHistory().slice(1)) db[r.key] = r;
    db.settings = { provider: 'chatgpt', autoAnalyze: false, autoAnalyzeMigrated: true, recencyMigrated: true, models: {}, lang: 'auto' };
    // 語言切換會重新載入頁面：用 sessionStorage 記住（不能用時就回到預設）
    try { const l = sessionStorage.getItem('rrDemoLang'); if (l) db.settings.lang = l; } catch {}
    db.disclaimerAccepted = 1;
  });

  const pick = (keys) => {
    if (keys == null) return clone(db);
    const ks = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    return Object.fromEntries(ks.filter((k) => k in db).map((k) => [k, clone(db[k])]));
  };
  const local = {
    get: async (k) => { await ready; return pick(k); },
    set: async (o) => {
      await ready;
      const ch = {};
      for (const [k, v] of Object.entries(o)) { ch[k] = { oldValue: db[k], newValue: v }; db[k] = clone(v); }
      if (o.settings?.lang) { try { sessionStorage.setItem('rrDemoLang', o.settings.lang); } catch {} }
      setTimeout(() => storeL.forEach((f) => f(ch, 'local')));
    },
    remove: async (ks) => { await ready; [].concat(ks).forEach((k) => delete db[k]); },
  };
  const isEn = () => { const l = db.settings?.lang; return l === 'en' || (l !== 'zh' && !/^zh/i.test(navigator.language || '')); };
  ready.then(() => toParent({ type: 'lang', en: isEn() }));
  const emit = (msg) => msgL.forEach((f) => f(msg, {}));
  const toParent = (msg) => { try { parent.postMessage({ rrDemo: true, ...msg }, '*'); } catch {} };

  async function store() { const { demoResult } = await data; return demoResult().store; }

  async function analyze(msg) {
    const { demoResult } = await data;
    const s = (await local.get('settings')).settings;
    const full = { ...demoResult({ at: Date.now(), lang: isEn() ? 'en' : 'zh' }), provider: s.provider, model: s.models?.[s.provider] || '' };
    const steps = isEn() ? ['Matching the store with Google Places…', 'Opening Google Maps and reading the newest reviews…', `Read ${full.reviews.length} reviews from the past year, scanning for hygiene keywords…`] : ['用 Google Places 比對店家…', '開啟 Google 地圖，依最新排序讀取評論…', `讀到 ${full.reviews.length} 則近一年評論，比對衛生與食安關鍵字…`];
    for (const t of steps) { emit({ type: 'RR_PROGRESS', step: t }); await sleep(1100 * speed); }
    emit({ type: 'RR_PARTIAL', result: { ...full, ai: undefined, pending: true } });
    emit({ type: 'RR_PROGRESS', step: isEn() ? 'Generating AI summary…' : 'AI 總結產生中…' });
    await sleep(2600 * speed);
    await local.set({ [full.key]: full });
    toParent({ type: 'done' });
    return { ok: true, result: full };
  }

  const handlers = {
    RR_GET_ACTIVE: async () => ({ ok: true, tabId: 1, store: await store() }),
    RR_ANALYZE: analyze,
    RR_CONFIRM: analyze,
    RR_RESUMMARIZE: analyze,
    RR_CHATGPT_STATUS: async () => ({ auth: { email: 'demo@example.com' } }),
    RR_CHATGPT_SIGNIN: async () => ({}),
    RR_LIST_MODELS: async () => ({ ok: true, recommended: 'gpt-5-mini', list: [{ id: 'gpt-5-mini', label: 'GPT-5 mini' }, { id: 'gpt-5', label: 'GPT-5' }] }),
    RR_CLOSE_MAPS: async () => ({}),
    RR_HANDOFF: async () => { toParent({ type: 'toast', text: isEn() ? 'The demo does not open claude.ai / chatgpt.com. With the extension installed, the prompt is pasted for you.' : 'Demo 不會開啟 claude.ai / chatgpt.com；安裝擴充後才會自動貼上 prompt。' }); return { filled: false }; },
    RR_HISTORY: async () => {
      const all = await local.get(null);
      const items = Object.entries(all).filter(([k]) => k.startsWith('cache:')).map(([k, v]) => ({
        key: k, at: v.at, name: v.store?.name, platform: v.store?.platform, place: v.place?.name, rating: v.place?.rating,
        verdict: v.ai?.verdict || null, maxLevel: Math.max(v.scan?.maxLevel || 0, v.ops?.maxLevel || 0), one: v.ai?.one_liner || '',
        dims: Object.fromEntries(Object.entries(v.ai?.dimensions || {}).map(([k2, d]) => [k2, d?.score ?? null])),
      })).sort((a, b) => b.at - a.at);
      return { items };
    },
    RR_HISTORY_GET: async (m) => { const v = (await local.get(m.key))[m.key]; return { result: v ? { ...v, key: m.key, fromHistory: true } : null }; },
    RR_HISTORY_EXPORT: async () => ({ results: Object.entries(await local.get(null)).filter(([k]) => k.startsWith('cache:')).map(([, v]) => v) }),
    RR_HISTORY_DELETE: async (m) => { await local.remove(m.keys); return {}; },
    RR_DISMISS: async (m) => {
      const v = (await local.get(m.key))[m.key];
      if (!v) return { ok: false };
      v.scan.flagged = (v.scan.flagged || []).filter((r) => r.id !== m.reviewId);
      await local.set({ [m.key]: v });
      return { ok: true, result: v };
    },
  };

  window.chrome = {
    runtime: {
      id: 'demo',
      sendMessage: async (msg) => { await ready; const h = handlers[msg?.type]; return h ? h(msg) : {}; },
      onMessage: { addListener: (f) => msgL.push(f) },
      openOptionsPage: () => toParent({ type: 'toast', text: isEn() ? 'Settings are available once the extension is installed: choose a model, add API keys, adjust the number of reviews.' : '設定頁要安裝擴充後才能用：可以選模型、填 API key、調整評論數量。' }),
      getURL: (p) => new URL(p, location.href).href,
    },
    storage: { local, onChanged: { addListener: (f) => storeL.push(f) } },
  };
})();
