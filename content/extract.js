// 從外送平台頁面擷取店家資訊。純函式，可在 content script 與 Node(jsdom) 測試中共用。
(function (root) {
  const TW_ADDR = /(?:[臺台][灣])?[一-龥]{1,3}[市縣][一-龥]{1,4}[區鄉鎮市][^\n,，|]{0,30}?(?:路|街|大道|巷|弄)[^\n,，|]{0,20}?號(?:[^\n,，|]{0,8}?樓)?/;
  const STORE_TYPES = /Restaurant|FoodEstablishment|LocalBusiness|CafeOrCoffeeShop|Bakery|FastFoodRestaurant|BarOrPub/i;

  // 「(△)新北市中和區…」「地址：…」→ 只留真正的地址
  const cleanAddress = (s) => {
    if (!s) return s;
    const t = s.replace(/^\s*[(（\[【][^)）\]】]{0,4}[)）\]】]\s*/, '').replace(/^(地址|Address)\s*[:：]\s*/i, '').trim();
    const m = t.replace(/\s+/g, '').match(TW_ADDR);
    return m ? m[0] : t;
  };
  const platformOf = (host) => /foodpanda/.test(host) ? 'foodpanda' : /ubereats/.test(host) ? 'ubereats' : 'unknown';
  const isStorePath = (p, path) => p === 'foodpanda' ? /\/(restaurant|shop|darkstore)\//.test(path) : p === 'ubereats' ? /\/store\//.test(path) : false;

  const num = (v) => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) && n !== 0 ? n : null; };
  const str = (v) => typeof v === 'string' && v.trim() ? v.trim() : null;

  function addrToString(a) {
    if (!a) return null;
    if (typeof a === 'string') return str(a);
    if (Array.isArray(a)) return addrToString(a[0]);
    if (typeof a === 'object') {
      const parts = [a.postalCode, a.addressRegion, a.addressLocality, a.streetAddress].map(str).filter(Boolean);
      // 中文地址通常已含完整資訊在 streetAddress
      if (str(a.streetAddress) && /[市縣]/.test(a.streetAddress)) return a.streetAddress.trim();
      return parts.length ? [...new Set(parts)].join(' ') : (str(a.address) || str(a.formattedAddress) || str(a.formatted_address) || null);
    }
    return null;
  }

  function candidateFrom(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const name = str(o.name) || str(o.vendorName) || str(o.title);
    if (!name || name.length > 120) return null;
    const address = addrToString(o.address) || str(o.address_line) || str(o.addressLine) || str(o.formattedAddress) || str(o.street);
    const geo = o.geo || o.location || o.coordinates || {};
    const lat = num(geo.latitude ?? geo.lat ?? o.latitude ?? o.lat);
    const lng = num(geo.longitude ?? geo.lng ?? geo.lon ?? o.longitude ?? o.lng);
    const type = [].concat(o['@type'] || []).join(',');
    let score = 0;
    if (STORE_TYPES.test(type)) score += 5;
    if (address) score += 3;
    if (lat && lng) score += 3;
    if (o.cuisines || o.servesCuisine || o.menus || o.menu || o.hasMenu) score += 1;
    if (o.rating || o.aggregateRating) score += 1;
    if (score < 3) return null;
    return { name, address, lat, lng, score };
  }

  // 菜單品項：有名字又有價格的物件（JSON-LD MenuItem、foodpanda products、Uber Eats items）
  const PRICE_KEYS = ['price', 'offers', 'priceTagline', 'product_variations', 'variations', 'itemPrice', 'price_before_discount'];
  function menuItemFrom(o) {
    const t = [].concat(o['@type'] || []).join(',');
    const name = str(o.name) || str(o.title);
    if (!name || name.length > 40) return null;
    if (/MenuItem|Product/i.test(t) || PRICE_KEYS.some((k) => o[k] != null)) return name;
    return null;
  }

  function walk(node, out, budget, menu) {
    const stack = [node];
    while (stack.length && budget.n-- > 0) {
      const cur = stack.pop();
      if (!cur || typeof cur !== 'object') continue;
      const c = candidateFrom(cur);
      if (c) out.push(c);
      else if (menu && menu.size < 300) { const m = menuItemFrom(cur); if (m) menu.add(m); }
      for (const k in cur) { const v = cur[k]; if (v && typeof v === 'object') stack.push(v); }
    }
  }

  function jsonBlobs(doc) {
    const blobs = [];
    const tryParse = (t) => { try { blobs.push(JSON.parse(t)); } catch { /* ignore */ } };
    doc.querySelectorAll('script[type="application/ld+json"], script#__NEXT_DATA__, script[type="application/json"]').forEach((s) => tryParse(s.textContent));
    doc.querySelectorAll('script:not([src])').forEach((s) => {
      const t = s.textContent || '';
      const m = t.match(/window\.__(?:PRELOADED_STATE|INITIAL_STATE|REDUX_STATE|APOLLO_STATE)__\s*=\s*/);
      if (!m) return;
      const body = t.slice(m.index + m[0].length).trim();
      const end = body.lastIndexOf('}');
      if (body[0] === '{' && end > 0) tryParse(body.slice(0, end + 1));
    });
    return blobs;
  }

  function cleanTitle(t) {
    if (!t) return null;
    let s = t.split(/[|｜]/)[0];
    s = s.replace(/^\s*(Order|Order from|訂購|點餐)\s+/i, '');
    s = s.replace(/\s*(外送(菜單)?|菜單|線上訂餐|Delivery( Online)?( Menu)?|Menu( & Prices)?|Order Online|Takeaway|Pick-?up)\s*$/gi, '');
    s = s.replace(/\s*(Delivery|Menu|外送)\s*$/i, '');
    s = s.replace(/\s*[-–—]\s*(foodpanda|Uber ?Eats).*$/i, '').replace(/^(foodpanda|Uber ?Eats)\s*[:：-]\s*/i, '');
    return str(s);
  }

  // 頁首、導覽列裡的地址通常是「使用者自己的送達地址」，要排除
  const IN_HEADER = 'header, nav, [role="banner"], [data-testid*="location" i], [data-testid*="deliver" i], [data-testid*="eater" i], [aria-label*="送達"], [aria-label*="外送地址"], [aria-label*="deliver" i]';
  const leafText = (el) => (el.children.length <= 3 ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');

  function domAddress(doc, anchor) {
    // 1) 完整的台灣地址（含縣市＋區），取離店名（h1）最近、在它之後的那個
    const hits = [];
    for (const el of doc.body?.querySelectorAll('p, span, div, a, li, address, button') || []) {
      const t = leafText(el);
      if (!t || t.length > 200 || el.closest(IN_HEADER)) continue;
      const m = t.match(TW_ADDR);
      if (m) hits.push({ el, addr: m[0].replace(/\s+/g, '') });
    }
    const after = anchor ? hits.filter((h) => anchor.compareDocumentPosition(h.el) & 4) : hits;
    const pick = (after.length ? after : hits)[0];
    if (pick) return pick.addr;
    // 2) 退而求其次：標記為 address 的元素（一樣排除頁首）
    for (const el of doc.querySelectorAll('[itemprop="address"], address, [data-testid*="address" i], [class*="address" i]')) {
      if (el.closest(IN_HEADER)) continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length > 5 && t.length < 160 && /[市縣]/.test(t)) return t;
    }
    return null;
  }

  function extract(doc, url) {
    const u = new URL(url);
    const platform = platformOf(u.hostname);
    const isStore = isStorePath(platform, u.pathname);
    const cands = [];
    const budget = { n: 200000 };
    const menu = new Set();
    for (const b of jsonBlobs(doc)) walk(b, cands, budget, menu);
    cands.sort((a, b) => b.score - a.score);
    const titleName = cleanTitle(doc.querySelector('meta[property="og:title"]')?.content) || cleanTitle(doc.title);
    const h1El = [...doc.querySelectorAll('h1')].find((h) => !h.closest(IN_HEADER) && str(h.textContent) && h.textContent.trim().length <= 60);
    const h1 = str(h1El?.textContent);
    // 若候選名稱與頁面標題相符，優先用它（避免抓到同頁的其他推薦店家）
    const norm = (s) => (s || '').replace(/\s+/g, '').toLowerCase();
    const ref = norm(h1 || titleName);
    // 頁面上有店名標題時，只接受名稱相符的結構化資料（避免抓到使用者地址、推薦店家等其他物件）
    const best = cands.find((c) => ref && (norm(c.name).includes(ref) || ref.includes(norm(c.name)))) || (ref ? {} : cands[0]) || {};
    const name = h1 || best.name || titleName;
    const address = cleanAddress((best.address && /[市縣]/.test(best.address) ? best.address : null) || domAddress(doc, h1El) || best.address);
    const storeId = (u.pathname.match(/\/(?:restaurant|shop|darkstore|store)\/([^/]+)(?:\/([^/?#]+))?/) || []).slice(1).filter(Boolean).join('/') || null;
    // 不是店家頁（首頁、搜尋頁）時不要帶出 h1 的促銷文字當店名
    if (!isStore) return { platform, isStore, url: u.origin + u.pathname, storeId: null, name: null, address: null, lat: null, lng: null, source: 'dom', menu: [] };
    return { platform, isStore, url: u.origin + u.pathname, storeId, name: name || null, address: address || null, lat: best.lat || null, lng: best.lng || null, source: best.name ? 'structured' : 'dom', menu: [...menu].filter((m) => m !== (best.name || name)) };
  }

  root.RR_extract = extract;
  if (typeof module !== 'undefined') module.exports = { extract, cleanTitle, cleanAddress, TW_ADDR };
})(typeof globalThis !== 'undefined' ? globalThis : this);
