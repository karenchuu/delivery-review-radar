// Google Maps 地點頁讀取評論（實驗性：依賴 Maps 畫面結構，Google 改版可能失效）。
(() => {
  if (window.__rrGmaps) return; // 避免重複注入
  window.__rrGmaps = true;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const txt = (el) => (el?.innerText || el?.textContent || '').trim();
  const label = (el) => `${el.getAttribute('aria-label') || ''} ${txt(el)}`;

  async function waitFor(fn, timeout = 10000, step = 250) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { const v = fn(); if (v) return v; await sleep(step); }
    return null;
  }

  const SORT_LABELS = {
    relevant: /最相關|Most relevant/i, newest: /最新|Newest/i,
    highest: /評分最高|最高評分|Highest/i, lowest: /評分最低|最低評分|Lowest/i,
  };

  function placeTitle() { return $$('h1').map(txt).find((t) => t && !/^(結果|Results)$/.test(t)); }

  const bi = (s) => { const t = (s || '').replace(/\s+/g, '').replace(/臺/g, '台'); const a = []; for (let i = 0; i < t.length - 1; i++) a.push(t.slice(i, i + 2)); return a; };
  const sim = (a, b) => { const A = bi(a), B = bi(b); if (!A.length || !B.length) return 0; const hit = A.filter((x) => B.includes(x)).length; return (2 * hit) / (A.length + B.length); };

  // 門牌關鍵：「新北市中和區連城路452-1號」→ { street: '連城路', no: '452' }
  const CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  // 與 lib/match.js 的 normAddr 相同
  const V = { 洲: '州', 峯: '峰', 裏: '裡', 双: '雙', 舘: '館', 鬥: '斗', 陞: '升', 份: '分' };
  const norm = (t) => (t || '').normalize('NFKC').replace(/\s+/g, '').replace(/臺/g, '台').replace(/[洲峯裏双舘鬥陞份]/g, (c) => V[c])
    .replace(/^(台灣)?\d{3,6}/, '').replace(/^台灣/, '')
    .replace(/([區鄉鎮市])[一-龥]{1,3}[里村](?=[一-龥]{1,8}(路|街|大道))/, '$1')
    .replace(/(\d{1,2})段/g, (_, n) => (+n <= 10 ? CN[+n] : n) + '段').replace(/(\d+)之(\d+)號/g, '$1-$2號');
  const addrKey = (s) => {
    const m = norm(s).match(/([一-龥]{1,10}?(?:路|街|大道)(?:[一二三四五六七八九十\d]+段)?)(?:\d+巷)?(?:\d+弄)?(\d+)(?:[-之]\d+)?號/);
    return m ? { street: m[1].replace(/^.*?[市縣].*?[區鄉鎮市]/, ''), no: m[2] } : null;
  };
  const addrHit = (key, t) => !!key && new RegExp(`${key.street}[\\d巷弄之\\-]*?${key.no}(?:[-之]\\d+)?號?`).test(norm(t));

  // mode：name＝用店名搜，url＝已經指定好的地點，address＝用地址搜（找門牌相同的店）
  async function openPlace(name, address, slow = 1, mode = 'name') {
    const hit = await waitFor(() => placeTitle() || document.querySelector('a.hfpxzc, div[role="feed"] a[href*="/maps/place/"]'), 15000 * slow);
    if (!hit) return { ok: false };
    const key = addrKey(address);
    if (placeTitle()) {
      if (mode === 'url') return { ok: true };
      await waitFor(() => document.querySelector('button[data-item-id="address"]'), 3000);
      const info = placeInfo();
      const ok = sim(name, info.name) >= 0.5 || addrHit(key, info.address);
      return ok ? { ok: true, by: sim(name, info.name) >= 0.5 ? 'name' : 'address' } : { ok: false, reason: 'nomatch', options: [{ name: info.name, text: info.address || '', url: location.href }] };
    }
    const cards = $$('a.hfpxzc, div[role="feed"] a[href*="/maps/place/"]').map((a) => {
      const card = a.closest('[role="article"]') || a.parentElement;
      const nm = a.getAttribute('aria-label') || txt(a), text = txt(card);
      return { a, name: nm, text, url: a.href, s: sim(name, nm), hit: addrHit(key, text) };
    });
    const good = cards.filter((c) => c.s >= 0.5 || c.hit)
      .sort((x, y) => (mode === 'address' ? y.hit - x.hit || y.s - x.s : y.s + (y.hit ? 0.6 : 0) - (x.s + (x.hit ? 0.6 : 0))));
    if (!good.length) return { ok: false, reason: 'nomatch', options: cards.slice(0, 8).map(({ name, text, url }) => ({ name, text: text.replace(name, '').slice(0, 80), url })) };
    good[0].a.click();
    return (await waitFor(placeTitle, 12000 * slow)) ? { ok: true, by: good[0].s >= 0.5 ? 'name' : 'address' } : { ok: false };
  }

  function placeInfo() {
    const name = placeTitle();
    const addrBtn = document.querySelector('button[data-item-id="address"], [data-item-id^="address"]');
    const address = addrBtn ? (addrBtn.getAttribute('aria-label') || txt(addrBtn)).replace(/^(地址|Address)\s*[:：]\s*/i, '').trim() : null;
    const ratingEl = document.querySelector('div.F7nice span[aria-hidden="true"], div.F7nice > span > span');
    const rating = ratingEl ? parseFloat(txt(ratingEl).replace(',', '.')) || null : null;
    const countEl = $$('div.F7nice span[aria-label], span[aria-label]').find((e) => /(則評論|reviews?)/i.test(e.getAttribute('aria-label')));
    const count = countEl ? parseInt((countEl.getAttribute('aria-label').match(/[\d,.]+/) || ['0'])[0].replace(/[,.]/g, ''), 10) || null : null;
    return { name, address, rating, count, url: location.href };
  }

  async function openReviewsTab(slow = 1) {
    const tab = await waitFor(() => $$('button[role="tab"], [role="tab"]').find((b) => /評論|Reviews/i.test(label(b))), 8000 * slow);
    if (!tab) return false;
    tab.click();
    return !!(await waitFor(() => document.querySelector('[data-review-id]'), 10000 * slow));
  }

  async function setSort(kind) {
    const btn = $$('button').find((b) => /^(排序|Sort)/i.test((b.getAttribute('aria-label') || '').trim()) || b.getAttribute('data-value') === '排序' || b.getAttribute('data-value') === 'Sort');
    if (!btn) return false;
    btn.click();
    const item = await waitFor(() => $$('[role="menuitemradio"], [role="menuitem"]').find((m) => SORT_LABELS[kind].test(txt(m))), 4000);
    if (!item) { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return false; }
    item.click();
    await sleep(1800);
    return true;
  }

  function scroller() {
    let el = document.querySelector('[data-review-id]');
    while (el && el !== document.body) {
      const st = getComputedStyle(el);
      if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 10) return el;
      el = el.parentElement;
    }
    return null;
  }

  function reviewEls() {
    return $$('[data-review-id]').filter((el) => {
      const id = el.getAttribute('data-review-id');
      return !el.parentElement?.closest(`[data-review-id="${CSS.escape(id)}"]`) && el.querySelector('[role="img"], .wiI7pd, .MyEned');
    });
  }

  // 與 lib/age.js 相同邏輯（content script 不能 import）
  const U = { 分鐘: 0, 小時: 0, 天: 1, 日: 1, 週: 7, 周: 7, 星期: 7, 個月: 30, 月: 30, 年: 365, minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365 };
  function ageDays(d) {
    const zh = (d || '').match(/(\d+|一|兩|半)?\s*(分鐘|小時|天|日|週|周|星期|個月|月|年)前/);
    if (zh) return Math.round((zh[1] === '一' || !zh[1] ? 1 : zh[1] === '兩' ? 2 : zh[1] === '半' ? 0.5 : +zh[1]) * U[zh[2]]);
    const en = (d || '').match(/(\d+|a|an)\s+(minute|hour|day|week|month|year)s?\s+ago/i);
    return en ? (/^an?$/i.test(en[1]) ? 1 : +en[1]) * U[en[2].toLowerCase()] : null;
  }
  // 依最新排序往下讀：讀到超過時間範圍就停；但範圍內不足 minRecent 則時，繼續往前讀到總共 fillTo 則
  function enough(maxAgeDays, minRecent, fillTo) {
    if (!maxAgeDays) return false;
    const ages = reviewEls().map((el) => ageDays(parseReview(el).date));
    if (!ages.length || (ages[ages.length - 1] ?? 0) <= maxAgeDays) return false;
    return ages.filter((a) => a != null && a <= maxAgeDays).length >= minRecent || ages.length >= fillTo;
  }

  async function loadMore(max, maxAgeDays = 0, minRecent = 10, fillTo = 15) {
    const sc = scroller();
    let last = 0, stale = 0;
    while (reviewEls().length < max && stale < 4 && !enough(maxAgeDays, minRecent, fillTo)) {
      if (sc) sc.scrollTop = sc.scrollHeight; else window.scrollTo(0, document.body.scrollHeight);
      await sleep(900);
      const n = reviewEls().length;
      stale = n === last ? stale + 1 : 0;
      last = n;
    }
    $$('[data-review-id] button').filter((b) => /^(更多|全文|More|See more)$/i.test(txt(b)) || b.classList.contains('w8nwRe')).forEach((b) => b.click());
    await sleep(400);
  }

  function parseReview(el) {
    const id = el.getAttribute('data-review-id');
    const starEl = $$('[role="img"][aria-label]', el).find((e) => /(顆星|星|stars?)/i.test(e.getAttribute('aria-label')));
    let rating = starEl ? parseFloat(starEl.getAttribute('aria-label').match(/\d(?:[.,]\d)?/)?.[0].replace(',', '.')) : null;
    if (!rating) { const m = txt(el).match(/\b([1-5])\s*\/\s*5\b/); rating = m ? +m[1] : null; }
    const author = txt(el.querySelector('.d4r55')) || el.getAttribute('aria-label') || '';
    const dateEl = el.querySelector('.rsqaWe, .xRkPPb');
    const date = dateEl ? txt(dateEl).replace(/\s*(在 Google 上|on Google).*/i, '') : (txt(el).match(/\d+\s*(天|週|個月|年)前|(?:a|an|\d+)\s+(?:day|week|month|year)s?\s+ago/i) || [''])[0];
    let text = txt(el.querySelector('.wiI7pd')) || txt(el.querySelector('.MyEned'));
    if (!text) text = $$('span', el).map(txt).sort((a, b) => b.length - a.length)[0] || '';
    return { id, author: author.slice(0, 40), rating, date, text: text.slice(0, 1500) };
  }

  async function scrape({ max = 40, maxAgeDays = 0, minRecent = 10, fillTo = 15, name = '', address = '', slow = 1, mode = 'name' } = {}) {
    const op = await openPlace(name, address, slow, mode);
    if (op.reason === 'nomatch') return { ok: false, reason: 'nomatch', options: op.options, error: 'Google 地圖上沒有店名相近或門牌相同的店' };
    if (!op.ok) return { ok: false, error: '找不到店家頁面，Google 地圖可能還在載入，或搜尋結果不明確' };
    const place = placeInfo();
    if (!(await openReviewsTab(slow))) return { ok: true, place, reviews: [], warning: '找不到評論分頁' };
    const sorted = await setSort('newest');
    // 切不到最新排序時，時間判斷不可靠：照預設排序讀滿，交給背景依日期篩選
    await loadMore(Math.max(max, fillTo), sorted ? maxAgeDays : 0, minRecent, fillTo);
    const seen = new Map();
    for (const el of reviewEls()) { const r = parseReview(el); if (r.text.trim() && !seen.has(r.id)) seen.set(r.id, { ...r, via: sorted ? 'newest' : 'default' }); }
    return { ok: true, matchedBy: op.by || mode, place: { ...placeInfo(), ...place }, reviews: [...seen.values()], ...(sorted ? {} : { warning: '無法切換成「最新」排序，改用預設排序讀取' }) };
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type !== 'RR_SCRAPE') return;
    scrape(msg.opts).then(reply, (e) => reply({ ok: false, error: String(e?.message || e) }));
    return true;
  });
})();
