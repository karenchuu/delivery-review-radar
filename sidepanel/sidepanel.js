import '../lib/i18n-boot.js';
import { t, applyI18n, getLang } from '../lib/i18n.js';
import { PROVIDERS } from '../lib/llm.js';
import { getSettings, saveSettings } from '../lib/settings.js';
import { disclaimer, DISCLAIMER_VERSION, short } from '../lib/disclaimer.js';
import { toMarkdown, download, safeName } from '../lib/export.js';
import { DIMENSIONS, worstDimension } from '../lib/keywords.js';
import { fillModelSelect, selectedModel } from '../ui/models.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const send = (msg) => chrome.runtime.sendMessage(msg);
const PLATFORM = { foodpanda: 'foodpanda', ubereats: 'Uber Eats', unknown: t('手動輸入') };
const VERDICT_CLASS = { 放心點: 'ok', 可以點但留意: 'warn', 建議避開: 'bad' };
const MATCH_TEXT = { high: '比對可信度高', medium: '比對可信度中，請確認是同一家', low: '可能比對錯店家！請確認' };

let state = { tabId: null, store: null, busy: false };
let settings;

// ---------- 模型選擇 ----------
async function initModelPicker() {
  settings = await getSettings();
  $('provider').innerHTML = Object.entries(PROVIDERS).map(([k, v]) => `<option value="${k}" title="${esc(t(v.label))}">${esc(t(v.short || v.label))}</option>`).join('');
  $('provider').value = settings.provider;
  syncModel();
  $('provider').onchange = async () => { settings.provider = $('provider').value; await saveSettings(settings); syncModel(); if (state.current && !state.busy) render(state.current); };
  const save = async () => { settings.models[settings.provider] = selectedModel($('model'), $('modelCustom')); await saveSettings(settings); if (state.current && !state.busy) render(state.current); };
  $('model').onchange = () => { if (selectedModel($('model'), $('modelCustom')) || $('model').value !== '__custom') save(); else $('modelCustom').focus(); };
  $('modelCustom').onchange = save;
}
// ChatGPT 訂閱：登入後跟其他供應商一樣顯示模型選單（預設「自動（建議）」）；沒登入時顯示登入按鈕
async function syncModel() {
  const prov = settings.provider, p = PROVIDERS[prov];
  const isCg = prov === 'chatgpt';
  const loggedIn = isCg ? !!(await send({ type: 'RR_CHATGPT_STATUS' }).catch(() => null))?.auth : false;
  if (prov !== settings.provider) return; // 等待期間又切換了供應商
  const showModel = p.needs !== 'handoff' && (!isCg || loggedIn);
  $('model').classList.toggle('hidden', !showModel);
  if (!showModel) $('modelCustom').classList.add('hidden');
  $('cgBox').classList.toggle('hidden', !(isCg && !loggedIn));
  if (isCg && !loggedIn) {
    $('cgBox').innerHTML = t('<button id="cgLogin">登入 ChatGPT</button>');
    $('cgLogin').onclick = () => send({ type: 'RR_CHATGPT_SIGNIN' });
  }
  $('model').title = isCg && loggedIn ? t('已登入 ChatGPT，使用訂閱額度') : t('模型');
  const tag = `${prov}:${loggedIn}`;
  if (showModel && $('model').dataset.for !== tag) {
    $('model').dataset.for = tag;
    fillModelSelect($('model'), $('modelCustom'), prov, settings.models[prov], { compact: true });
  }
}


// ---------- 店家 ----------
function showStore(store) {
  state.store = store;
  const has = store?.isStore || store?.name;
  $('empty').classList.toggle('hidden', !!has);
  $('platform').textContent = PLATFORM[store?.platform] || t('手動輸入');
  $('detectSrc').textContent = store?.name ? (store.source === 'structured' ? t('已從頁面資料擷取') : t('從頁面文字擷取，請確認')) : '';
  $('name').value = store?.name || '';
  $('address').value = store?.address || '';
}

function currentStore() {
  const s = state.store || { platform: 'unknown', isStore: false };
  const name = $('name').value.trim(), address = $('address').value.trim();
  const edited = name !== (s.name || '') || address !== (s.address || '');
  return { ...s, name, address, ...(edited ? { lat: s.address === address ? s.lat : null, lng: s.address === address ? s.lng : null, storeId: `${s.storeId || 'manual'}|${name}|${address}` } : {}) };
}

async function refreshActive({ auto = true } = {}) {
  const r = await send({ type: 'RR_GET_ACTIVE' }).catch(() => null);
  if (!r?.ok) return;
  state.tabId = r.tabId;
  if (state.busy) return;
  showStore(r.store);
  $('error').classList.add('hidden');
  const detected = !!(r.store?.isStore && r.store.name);
  if (r.cached) { render(r.cached); highlight(false); }
  else {
    $('result').classList.add('hidden');
    if (auto && settings.autoAnalyze && detected) run();
    else highlight(detected);
  }
}

// ---------- 分析 ----------
// 偵測到店家、還沒查過時：讓「查評論」按鈕發光提示
function highlight(on) {
  $('analyze').classList.toggle('glow', on);
  $('detectHint').classList.toggle('hidden', !on);
}

async function run(opts = {}) {
  highlight(false);
  if (!(await accepted())) return showDisclaimer();
  const store = currentStore();
  if (!store.name) return showError(t('請輸入店名'));
  state.busy = true;
  state.partial = null;
  $('result').classList.add('hidden');
  $('analyze').disabled = true;
  $('error').classList.add('hidden');
  setProgress(t('開始…'));
  const r = await send(opts.confirm ? { type: 'RR_CONFIRM', key: opts.confirm, tabId: state.tabId } : opts.resummarize ? { type: 'RR_RESUMMARIZE', key: opts.resummarize, tabId: state.tabId } : { type: 'RR_ANALYZE', store, tabId: state.tabId, opts }).catch((e) => ({ ok: false, error: e.message }));
  state.busy = false;
  $('analyze').disabled = false;
  setProgress(null);
  // Google 地圖沒載入成功：自動重新查詢（等同重按「查評論」），最多 3 次
  const attempt = opts.attempt || 0;
  if (((!r?.ok && r?.retry) || (r?.ok && r.result?.incomplete)) && attempt < 3) {
    setProgress(t('Google 地圖還沒載入成功，自動重新查詢第 {n} 次（共 3 次）…', { n: attempt + 1 }));
    await new Promise((ok) => setTimeout(ok, 1500));
    return run({ ...opts, force: true, attempt: attempt + 1 });
  }
  if (attempt >= 3) send({ type: 'RR_CLOSE_MAPS' }).catch(() => {});
  if (!r?.ok) {
    // 已經顯示部分結果時保留，只把 AI 區塊標成失敗
    if (state.partial) render({ ...state.partial, pending: false, aiError: r?.error || t('AI 總結失敗') });
    return showError(r?.error || t('分析失敗'), r?.retry || /Google 地圖|Maps/.test(r?.error || ''));
  }
  state.partial = null;
  render(r.result);
}

const setProgress = (t) => { $('progress').classList.toggle('hidden', !t); $('progressText').textContent = t || ''; };
const showError = (t, retry = false) => {
  $('error').className = 'alert bad';
  $('error').textContent = t;
  if (retry) {
    $('error').insertAdjacentHTML('beforeend', t('<div class="small" style="margin-top:6px">已自動重新查詢 3 次。可能是網路較慢或 Google 地圖暫時擋下，稍等一下再查一次。</div><button class="primary retry">再查一次</button>'));
    $('error').querySelector('.retry').onclick = () => run({ force: true });
  }
  $('error').classList.remove('hidden');
};

// ---------- 畫面 ----------
// 沒有 AI 時（或 AI 還在產生）用本機統計下結論：依嚴重程度挑第一個成立的
function localHeadline(res) {
  const lvl = res.scan?.maxLevel || 0, opsLvl = res.ops?.maxLevel || 0, st = res.stats || {};
  const lowPct = st.n ? Math.round((st.low / st.n) * 100) : 0;
  const worst = worstDimension(res.dims, null);
  const facts = [lowPct ? t('1–2 星佔 {p}%', { p: lowPct }) : '', worst ? t('最多負評：{d}（👎{n}）', { d: t(worst.label), n: worst.neg }) : ''].filter(Boolean).join('・');
  if (opsLvl >= 3) return ['bad', t('評論提到店家營運異常'), facts];
  if (lvl >= 3) return ['bad', t('評論中出現嚴重衛生相關描述'), facts];
  if (st.n >= 5 && lowPct >= 50) return ['bad', t('近期評論有 {p}% 是 1–2 星', { p: lowPct }), facts];
  if (lvl >= 2) return ['warn', t('評論中有衛生相關抱怨'), facts];
  if (worst) return ['warn', t('負評集中在「{d}」', { d: t(worst.label) }), facts];
  if (lvl >= 1) return ['warn', t('評論中有提到衛生/環境問題'), facts];
  return ['ok', t('評論關鍵字沒有掃到明顯問題'), facts];
}

const PENDING = t('<span class="pend"><span class="spinner"></span>AI 總結產生中…</span>');
const modelName = (prov, model) => `${t(PROVIDERS[prov]?.short) || prov}${model ? ` ${model}` : ''}`;
// 結果是用別的模型產生的？（目前設定是「自動」時只比供應商）
function mismatch(res) {
  if (res.pending || !res.reviews?.length) return false;
  const want = settings.models[settings.provider];
  return res.provider !== settings.provider || (!!want && want !== res.model);
}

function renderPick(res) {
  const c = res.candidates || [];
  $('result').innerHTML = `<section class="card alertcard"><h3>${t('Google 地圖上找不到「{name}」', { name: esc(res.store?.name) })}</h3>
    <div class="small">${t('外送平台的店名常和 Google 上不同（也可能是同一間店用好幾個店名）。')}${c.length ? t('店名和門牌都對不上。下面是 Google 地圖的搜尋結果，如果有正確的店家就選它：') : t('這個地址附近也找不到餐飲店家。')}</div>
    ${c.map((x) => `<button class="cand" ${x.url ? `data-url="${esc(x.url)}"` : `data-place="${esc(x.id)}"`}><b>${esc(x.name)}</b>${x.nearby ? `<span class="nb">${t('地址附近')}</span>` : ''}<div class="small muted">${esc(x.address || '')}${x.maps ? '' : `｜${x.rating ?? '?'}★`}${!x.maps && x.count ? t('（{n} 則）', { n: x.count }) : ''}${x.match?.distance != null ? t('｜距外送地址 {d} m', { d: x.match.distance }) : ''}${x.match?.cityOk === false ? `｜<b style="color:var(--bad)">${t('不同縣市')}</b>` : ''}</div></button>`).join('')}
    <div class="small muted" style="margin-top:8px">${t('也可以修改上方的店名或地址，再按「查評論」。')}</div></section>`;
  $('result').classList.remove('hidden');
  $('result').querySelectorAll('[data-place]').forEach((b) => (b.onclick = () => run({ placeId: b.dataset.place })));
  $('result').querySelectorAll('[data-url]').forEach((b) => (b.onclick = () => run({ placeUrl: b.dataset.url })));
}

function renderConfirm(res) {
  const p = res.place || {}, st = res.store || {}, m = p.match || {};
  const why = !st.address ? t('外送頁沒有地址可以比對') : m.cityOk === false ? t('<b>不在同一個縣市</b>') : t('門牌號碼不一樣');
  const others = (res.candidates || []).filter((c) => c.id && c.id !== p.id);
  $('result').innerHTML = `<section class="card alertcard"><h3>${t('請先確認是同一家店')}</h3>
    <div class="small">${t('{why}，確認後才會產生總結。', { why })}</div>
    <div class="cmp"><div><span class="pill">${t('外送平台')}</span><b>${esc(st.name)}</b><div class="small">${esc(st.address || t('（沒有地址）'))}</div></div>
    <div><span class="pill">${t('Google 地圖')}</span><b>${esc(p.name)}</b><div class="small">${esc(p.address || '')}</div>
      <div class="small muted">${p.rating ?? '?'}★${p.count ? t('・{n} 則評論', { n: p.count }) : ''}${m.distance != null ? t('・距外送地址約 {d} m', { d: m.distance.toLocaleString() }) : ''}</div></div></div>
    <div class="row gap"><button id="cfYes" class="primary grow">${t('是同一家，繼續分析')}</button><a class="btnlink" href="${esc(p.url)}" target="_blank">${t('在地圖上看')}</a></div>
    ${others.length ? `<div class="small muted" style="margin-top:10px">${t('不是這家？選其他候選：')}</div>${others.map((x) => `<button class="cand" data-place="${esc(x.id)}"><b>${esc(x.name)}</b><div class="small muted">${esc(x.address || '')}${x.match?.distance != null ? t('｜距 {d} m', { d: x.match.distance }) : ''}</div></button>`).join('')}` : ''}
    <div class="small muted" style="margin-top:8px">${t('不是這家的話，修改上方的店名（例如改成 Google 上的名字）或地址，再按「查評論」。')}</div></section>`;
  $('result').classList.remove('hidden');
  $('cfYes').onclick = () => run({ confirm: res.key });
  $('result').querySelectorAll('[data-place]').forEach((b) => (b.onclick = () => run({ placeId: b.dataset.place })));
}

function render(res) {
  if (res.needsPick) return renderPick(res);
  if (res.needsConfirm) return renderConfirm(res);
  if (!res.pending && !res.viewingPrevious) state.current = res;
  const ai = res.ai || {};
  const waiting = res.pending || res.aiError;
  const aiNote = res.pending ? PENDING : res.aiError ? `<span class="pend err">${t('AI 總結失敗：')}${esc(res.aiError)}</span>` : '';
  const p = res.place || {};
  const lvl = res.scan?.maxLevel || 0;
  const [locCls, locHead, locFacts] = localHeadline(res);
  const vClass = VERDICT_CLASS[ai.verdict] || locCls;
  const tagHtml = Object.entries(res.scan?.tags || {})
    .map(([tg, n]) => [tg, n, Math.max(...res.scan.flagged.filter((f) => f.hygiene.tags.includes(tg)).map((f) => f.hygiene.level))])
    .sort((a, b) => b[2] - a[2] || b[1] - a[1])
    .map(([tg, n, l]) => `<span class="tag l${l}">${esc(t(tg))} ×${n}</span>`).join('');

  const head = res.handoff
    ? `<section class="card verdict ${vClass}"><h2>${esc(locHead)}</h2>
        ${locFacts ? `<div class="small">${esc(locFacts)}</div>` : ''}<div class="small muted">${t('這是本機關鍵字與星等統計；完整總結請交給網頁版模型。')}</div><div class="tags">${tagHtml}</div></section>
       <section class="card handoff"><h3>${t('交給 {site}', { site: res.handoff.provider === 'handoff-claude' ? 'claude.ai' : 'chatgpt.com' })}</h3>
        <div class="small muted" style="margin-bottom:8px">${t('總結、推薦／避雷品項會出現在對方網頁的回覆裡。')}</div>
        <button id="doHandoff" class="primary">${t('開啟並填入 prompt')}</button>
        <details><summary>${t('查看 prompt')}</summary><textarea readonly>${esc(res.handoff.prompt)}</textarea></details></section>`
    : waiting ? `<section class="card verdict ${vClass}"><h2>${esc(locHead)}</h2>
        ${locFacts ? `<div class="small">${esc(locFacts)}</div>` : ''}<div class="small">${aiNote}</div><div class="tags">${tagHtml}</div></section>`
    : `<section class="card verdict ${vClass}">
        <h2>${esc(t(ai.verdict || '總結'))}</h2>
        ${ai.one_liner ? `<div class="one">${esc(ai.one_liner)}</div>` : ''}
        <div class="small">${t('評論提到的衛生風險：')}<b>${esc(t(ai.hygiene_risk || '—'))}</b>　${t('信心：')}${esc(t(ai.confidence || '—'))}</div>
        <div class="tags">${tagHtml}</div></section>`;

  // 四面向
  const hyLvl = { 低: 'ok', 中: 'warn', 高: 'bad' }[ai.hygiene_risk] || (lvl >= 3 ? 'bad' : lvl >= 1 ? 'warn' : res.reviews?.length ? 'ok' : 'none');
  const hyText = ai.hygiene_risk ? t('風險{r}', { r: t(ai.hygiene_risk) }) : { bad: t('有嚴重描述'), warn: t('有抱怨'), ok: t('沒掃到'), none: '—' }[hyLvl];
  const cell = (k, icon, label, value, cls, sub, line) => `<button class="dim ${cls}" data-dim="${k}"><div class="dl">${icon} ${label}</div><div class="dv">${value}</div><div class="ds">${sub}</div>${line ? `<div class="dline">${esc(line)}</div>` : ''}</button>`;
  const dimCells = [cell('hygiene', '🧼', t('衛生'), esc(hyText), hyLvl, t('{n} 則提到', { n: res.scan?.flagged?.length || 0 }), ai.hygiene_findings?.[0]?.detail)];
  for (const [k, d] of Object.entries(DIMENSIONS)) {
    const a = ai.dimensions?.[k] || {}, loc = res.dims?.[k] || { pos: [], neg: [] };
    const sc = typeof a.score === 'number' ? a.score : null;
    const cls = sc == null ? (loc.neg.length >= loc.pos.length && loc.neg.length ? 'warn' : loc.pos.length ? 'ok' : 'none') : sc >= 4 ? 'ok' : sc >= 3 ? 'warn' : 'bad';
    const value = sc != null ? `${sc.toFixed(1)}<small>/5</small>` : loc.pos.length + loc.neg.length ? (loc.pos.length === loc.neg.length ? t('兩極') : loc.pos.length > loc.neg.length ? t('偏正面') : t('偏負面')) : t('資料不足');
    dimCells.push(cell(k, d.icon, t(d.label), value, cls, `👍 ${a.pos ?? loc.pos.length}　👎 ${a.neg ?? loc.neg.length}`, res.pending ? t('AI 評分產生中…') : a.summary));
  }
  const worst = worstDimension(res.dims, res.ai);
  const worstText = ai.biggest_issue || (worst ? `${t(worst.label)}${worst.score != null ? ` ${worst.score.toFixed(1)}/5` : (getLang() === 'en' ? ' ' : '') + t('偏負面')}${t('（👎 {n} 則）', { n: worst.neg })}` : '');
  const worstHtml = worstText ? `<div class="worst">${t('最大問題：')}<b>${esc(worstText)}</b></div>` : '';
  const othersHtml = res.others?.length ? `<button class="others" data-dim="other">${t('另有 {n} 則低分評論沒對到面向，點開看', { n: res.others.length })}</button>` : '';
  const dimHtml = `<section class="card"><h3>${t('四個面向')}${res.ai ? '' : res.pending ? t('（先顯示本機關鍵字統計，AI 評分產生中）') : t('（本機關鍵字統計）')}</h3>${worstHtml}<div class="dims">${dimCells.join('')}</div>${othersHtml}<div id="dimDetail"></div></section>`;

  const opsTags = Object.entries(res.ops?.tags || {}).map(([tg, n]) => `<span class="tag l3">${esc(t(tg))} ×${n}</span>`).join('');
  const opsHtml = res.ops?.maxLevel || ai.operations?.alert ? `<section class="card alertcard"><h3>${t('⚠ 店家營運警示')}</h3>
      ${ai.operations?.summary ? `<div>${esc(ai.operations.summary)}</div>` : t('<div class="small">有評論提到這家店可能用多個店名接單、已關店仍接單或謊報出餐，下單前請多確認。</div>')}
      <div class="tags">${opsTags}</div><button class="others" data-dim="ops">${t('看相關評論原文')}</button></section>` : '';

  const m = p.match || {};
  const placeHtml = `<section class="card place">
      <div class="row between"><div><b>${esc(p.name)}</b><div class="meta">${esc(p.address || '')}</div></div>
      <div class="stars">${p.rating ?? '—'}★</div></div>
      <div class="meta">${p.count ? t('{n} 則 Google 評論（星等含所有年份）', { n: p.count.toLocaleString() }) + '　' : ''}<a href="${esc(p.url)}" target="_blank">${t('在 Google Maps 開啟')}</a>${p.closed ? `　<b style="color:var(--bad)">${t('已永久歇業')}</b>` : ''}</div>
      <div class="match ${p.matchedBy === 'address' ? 'medium' : m.level}">${p.confirmedByUser ? t('你已確認是同一家') : p.matchedBy === 'address' ? t('門牌相同（Google 上的店名不同）') : MATCH_TEXT[m.level] ? t(MATCH_TEXT[m.level]) : ''}${m.distance != null ? t('（距外送地址約 {d} m）', { d: m.distance }) : ''}</div>
      ${res.candidates?.length > 1 ? `<details class="cands"><summary>${t('不是這家？選其他候選')}</summary>${res.candidates.map((c) => `<button data-place="${esc(c.id)}">${esc(c.name)}｜${esc(c.address)}｜${c.rating ?? '?'}★（${c.match.score}）</button>`).join('')}</details>` : ''}
    </section>`;

  const findings = (ai.hygiene_findings || []).map((f) => {
    const r = res.reviews?.[f.review_index];
    return `<div class="finding ${(r?.hygiene?.level ?? 3) >= 3 ? '' : 'l2'}"><div class="h">${esc(f.issue)}</div><div class="s">${esc(f.when || r?.date || '')}${f.rating ? `　${f.rating}★` : ''}</div><div class="q">${esc(f.detail)}</div></div>`;
  }).join('');
  const flagged = (res.scan?.flagged || []).slice(0, 12).map((r) => `<div class="finding l${r.hygiene.level === 3 ? '' : r.hygiene.level}"><div class="h">${esc(r.hygiene.tags.map((x) => t(x)).join(t('、')))}${res.key && r.id ? `<button class="dismiss" data-dismiss="${esc(r.id)}" title="${t('這則不是衛生問題')}">${t('✕ 誤判')}</button>` : ''}</div><div class="s">${r.rating ?? '?'}★　${esc(r.date)}</div><div class="q">${esc(r.text.slice(0, 280))}${r.text.length > 280 ? '…' : ''}</div></div>`).join('');

  // 有 AI 結果時，空的清單也顯示，讓人知道是「評論沒提到」而不是功能壞掉
  const hasAi = !!res.ai && !waiting;
  const list = (title, arr, fmt = (x) => esc(x), empty = t('評論沒有提到')) => arr?.length ? `<section class="card"><h3>${title}</h3><ul class="clean">${arr.map((x) => `<li>${fmt(x)}</li>`).join('')}</ul></section>` : hasAi ? `<section class="card"><h3>${title}</h3><div class="small muted">${empty}</div></section>` : '';
  // 「四神豬腸湯（近期有具體好評）」→ 品名加粗、理由小字
  const dish = (txt) => { const m = String(txt).match(/^(.+?)\s*[（(](.+)[）)]\s*$/) || String(txt).match(/^(.+?)[：:]\s*(.+)$/); return m ? `<b>${esc(m[1])}</b><small>${esc(m[2])}</small>` : `<b>${esc(txt)}</b>`; };
  const raCol = (cls, title, arr, empty) => `<div class="ra ${cls}"><h4>${title}</h4>${arr?.length ? `<ul>${arr.map((x) => `<li>${dish(x)}</li>`).join('')}</ul>` : `<div class="small muted">${empty}</div>`}</div>`;
  const raHtml = hasAi ? `<section class="ragrid">${raCol('rec', t('👍 推薦品項'), ai.recommended_items, t('評論沒有提到值得推薦的品項'))}${raCol('avoid', t('⚠️ 避雷品項'), ai.avoid_items, t('評論沒有提到要避開的品項'))}</section>` : '';
  const items = res.items || [];
  const itemCls = (x) => (x.avg == null ? '' : x.avg >= 4 ? 'ok' : x.avg <= 2.5 ? 'bad' : 'warn');
  const itemsHtml = items.length ? `<section class="card"><h3>${t('菜單品項的評價（對照外送頁菜單統計）')}</h3>${items.map((x, i) => `<button class="itemrow ${itemCls(x)}" data-dim="item:${i}"><b>${esc(x.label)}</b><span>${t('{n} 則・平均 {avg}★', { n: x.n, avg: x.avg ?? '?' })}・👍${x.pos} 👎${x.neg}</span></button>`).join('')}</section>`
    : '';
  const dist = res.stats?.dist || [];
  const mx = Math.max(1, ...dist);
  const distHtml = `<div class="dist">${[5, 4, 3, 2, 1].map((s) => `<span>${s}★</span><span class="bar"><i style="width:${(dist[s - 1] / mx) * 100}%"></i></span><span>${dist[s - 1] || 0}</span>`).join('')}</div>`;

  const resumHtml = mismatch(res) ? `<div class="alert warn resum">${t('這份總結是用「{a}」產生的。要用現在選的「{b}」重新總結嗎？', { a: esc(modelName(res.provider, res.model)), b: esc(modelName(settings.provider, settings.models[settings.provider])) })}<div class="small">${t('會沿用已抓到的 {n} 則評論，不重新讀 Google。', { n: res.reviews.length })}</div>
      <div class="row gap"><button id="resumYes" class="primary">${t('重新總結')}</button><button id="resumNo" class="ghost">${t('保留目前的')}</button></div></div>` : '';
  const prevHtml = res.previous?.length ? `<details class="prev"><summary>${t('其他模型的總結（{n}）', { n: res.previous.length })}</summary>${res.previous.map((x, i) => `<button data-prev="${i}">${esc(modelName(x.provider, x.model))}・${esc(t(x.ai?.verdict || ''))}・${new Date(x.at).toLocaleString()}</button>`).join('')}</details>` : '';
  const lowMatch = p.match?.level === 'low' && !p.confirmedByUser && p.matchedBy !== 'address' && p.matchedBy !== 'url' ? `<section class="card alertcard"><h3>${t('⚠ 可能比對錯店家')}</h3>
      <div class="small">${t('Google 找到的是「{name}」（{addr}）', { name: esc(p.name), addr: esc(p.address || '') })}${p.match?.cityOk === false ? t('，和外送地址<b>不在同一個縣市</b>') : ''}${p.match?.distance != null ? t('，距外送地址約 {d} m', { d: p.match.distance.toLocaleString() }) : ''}${t('。下面的評論可能不是這家店的。')}</div>
      <div class="row gap"><a class="btnlink" href="${esc(p.url)}" target="_blank">${t('在 Google 地圖確認')}</a></div>
      <div class="small muted" style="margin-top:6px">${t('可以修改上方店名（例如改成 Google 上的店名）或地址後再查一次')}${res.candidates?.length > 1 ? t('，或在下方「不是這家？」選其他候選') : ''}${t('。')}</div></section>` : '';
  const mapsFail = res.warnings?.some((w) => /Google 地圖讀取失敗|Couldn't read Google Maps/.test(w)) ? t('<button class="primary retry" id="retryMaps" style="margin:0 12px 10px;width:calc(100% - 24px)">再查一次（重新讀取 Google 地圖）</button>') : '';
  $('result').innerHTML = `${resumHtml}${lowMatch}${head}${opsHtml}${raHtml}${dimHtml}${placeHtml}
    ${res.warnings?.length ? `<div class="alert warn">${res.warnings.map(esc).join('<br>')}</div>${mapsFail}` : ''}
    ${findings || flagged ? `<section class="card"><h3>${t('評論提到的衛生 / 食安問題')}</h3>${findings || ''}${findings && flagged ? t('<details><summary>關鍵字命中的原文（可能誤判）</summary>') + flagged + '</details>' : flagged ? t('<div class="small muted" style="margin-bottom:4px">關鍵字比對結果，可能誤判；不是的話按「✕ 誤判」移除。</div>') + flagged : ''}</section>` : ''}
    ${waiting ? `<section class="card"><h3>${t('總結・差評重點・優點・推薦／避雷品項・外送相關')}</h3>${aiNote}</section>` : ''}
    ${ai.summary ? `<section class="card"><h3>${t('總結')}</h3><div>${esc(ai.summary)}</div></section>` : ''}
    ${itemsHtml}
    ${list(t('優點'), ai.top_praises, undefined, t('評論沒有提到明顯優點'))}
    ${list(t('差評重點'), ai.top_complaints, (c) => `${esc(c.point || c)}${c.mentions ? ` <span class="muted small">×${c.mentions}</span>` : ''}`)}
    ${ai.delivery_notes ? `<section class="card"><h3>${t('外送相關')}</h3><div>${esc(ai.delivery_notes)}</div></section>` : ''}
    <section class="card"><h3>${res.recency?.extended ? t('近 {m} 個月只有 {w} 則，已往前補到最新 {k} 則（最舊：{o}）', { m: res.recency.months, w: res.recency.within, k: res.recency.kept, o: esc(res.recency.oldest) }) : res.recency?.months ? (res.recency.within > res.recency.kept ? t('近 {m} 個月最新 {k} 則（共讀到 {w} 則）', { m: res.recency.months, k: res.recency.kept, w: res.recency.within }) : t('近 {m} 個月共 {k} 則評論', { m: res.recency.months, k: res.recency.kept })) : t('最新 {k} 則評論', { k: res.recency?.kept ?? res.reviews?.length ?? 0 })}${t('・星等分布')}</h3>${distHtml}
      <details><summary>${t('看全部 {n} 則', { n: res.reviews?.length || 0 })}</summary>${(res.reviews || []).map((r) => `<div class="rev"><div class="s">${r.rating ?? '?'}★　${esc(r.date)}　${esc(r.author)}</div>${esc(r.text)}</div>`).join('')}</details></section>
    <div class="actions${res.pending ? ' hidden' : ''}"><button id="dlMd">${t('下載 Markdown')}</button><button id="dlJson">${t('下載 JSON')}</button><button id="delOne" class="ghost">${t('刪除紀錄')}</button></div>
    ${prevHtml}
    <div class="note">${esc(short())}</div>
    <div class="foot">${res.viewingPrevious ? t('舊的總結・') : res.pending ? '' : res.aiError ? t('未儲存・') : res.fromHistory ? t('歷史紀錄・') : res.cached ? t('快取結果・') : t('已存到本機紀錄・')}${new Date(res.at).toLocaleString()}・${esc(t(PROVIDERS[res.provider]?.label) || res.provider)} ${esc(res.model || '')}</div>`;
  $('result').classList.remove('hidden');

  $('result').querySelectorAll('[data-place]').forEach((b) => (b.onclick = () => run({ placeId: b.dataset.place })));
  $('doHandoff')?.addEventListener('click', () => handoff(res.handoff));
  $('resumYes')?.addEventListener('click', () => run({ resummarize: res.key }));
  $('retryMaps')?.addEventListener('click', () => run({ force: true }));
  $('result').querySelectorAll('[data-dismiss]').forEach((b) => (b.onclick = async () => {
    const r = await send({ type: 'RR_DISMISS', key: res.key, reviewId: b.dataset.dismiss });
    if (r?.ok) render({ ...r.result, ai: res.ai, provider: res.provider, model: res.model });
  }));
  $('resumNo')?.addEventListener('click', () => $('result').querySelector('.resum')?.remove());
  $('result').querySelectorAll('[data-prev]').forEach((b) => (b.onclick = () => {
    const x = res.previous[+b.dataset.prev];
    render({ ...res, ai: x.ai, handoff: null, provider: x.provider, model: x.model, viewingPrevious: true });
  }));
  $('result').querySelectorAll('[data-dim]').forEach((b) => (b.onclick = () => showDim(res, b.dataset.dim, b)));
  const fn = `${safeName(res.store?.name)}_${new Date(res.at).toISOString().slice(0, 10)}`;
  $('dlMd').onclick = () => download(`${fn}.md`, toMarkdown(res));
  $('dlJson').onclick = () => download(`${fn}.json`, JSON.stringify({ disclaimer: disclaimer(), ...res }, null, 2), 'application/json');
  $('delOne').onclick = async () => { if (res.key && confirm(t('刪除這筆紀錄？'))) { await send({ type: 'RR_HISTORY_DELETE', keys: [res.key] }); $('result').classList.add('hidden'); } };
}

// ---------- 免責聲明 ----------
const accepted = async () => (await chrome.storage.local.get('disclaimerAccepted')).disclaimerAccepted === DISCLAIMER_VERSION;
function showDisclaimer() {
  $('discList').innerHTML = disclaimer().map((d) => `<li>${esc(d)}</li>`).join('');
  $('disclaimer').classList.remove('hidden');
  $('disclaimer').scrollIntoView();
}
$('acceptDisc').onclick = async () => { await chrome.storage.local.set({ disclaimerAccepted: DISCLAIMER_VERSION }); $('disclaimer').classList.add('hidden'); refreshActive(); };

// ---------- 紀錄 ----------
const VD = (v, l) => v ? `<span class="vd ${VERDICT_CLASS[v] || 'none'}">${esc(t(v))}</span>` : l >= 2 ? `<span class="vd ${l >= 3 ? 'bad' : 'warn'}">${t('衛生關鍵字')}</span>` : '';
let histItems = [];
async function openHistory() {
  $('mainView').classList.add('hidden'); $('historyView').classList.remove('hidden');
  histItems = (await send({ type: 'RR_HISTORY' }))?.items || [];
  drawHistory();
}
function drawHistory() {
  const q = $('histSearch').value.trim().toLowerCase();
  const items = histItems.filter((i) => !q || `${i.name} ${i.place}`.toLowerCase().includes(q));
  $('histList').innerHTML = items.length ? items.map((i) => `<button class="hist" data-key="${esc(i.key)}"><div class="n">${esc(i.name)}${VD(i.verdict, i.maxLevel)}</div>
    <div class="s">${esc(PLATFORM[i.platform] || '')}・Google ${i.rating ?? '?'}★・${new Date(i.at).toLocaleString()}</div>${Object.values(i.dims || {}).some((x) => x != null) ? `<div class="s">${Object.entries(DIMENSIONS).map(([k, d]) => `${t(d.label)} ${i.dims[k] ?? '—'}`).join('　')}</div>` : ''}${i.one ? `<div class="s">${esc(i.one)}</div>` : ''}</button>`).join('')
    : t('<p class="muted small" style="margin:12px 14px">還沒有紀錄。</p>');
  $('histList').querySelectorAll('[data-key]').forEach((b) => (b.onclick = async () => {
    const r = await send({ type: 'RR_HISTORY_GET', key: b.dataset.key });
    if (!r?.result) return;
    closeHistory(); showStore(r.result.store); render(r.result);
  }));
}
function closeHistory() { $('historyView').classList.add('hidden'); $('mainView').classList.remove('hidden'); }
$('openHistory').onclick = openHistory;
$('closeHistory').onclick = closeHistory;
$('histSearch').oninput = drawHistory;
$('exportAll').onclick = async () => {
  const r = await send({ type: 'RR_HISTORY_EXPORT' });
  download(`delivery-review-radar_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ disclaimer: disclaimer(), exportedAt: new Date().toISOString(), results: r.results }, null, 2), 'application/json');
};
$('clearHist').onclick = async () => {
  if (!histItems.length || !confirm(t('刪除全部 {n} 筆紀錄？', { n: histItems.length }))) return;
  await send({ type: 'RR_HISTORY_DELETE', keys: histItems.map((i) => i.key) });
  openHistory();
};

function showDim(res, k, btn) {
  let box = $('dimDetail');
  if (k.startsWith('item:')) { box = btn.parentElement.querySelector('.itemDetail') || btn.parentElement.appendChild(Object.assign(document.createElement('div'), { className: 'itemDetail' })); }
  if (k === 'ops') setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  if (box.dataset.k === k) { box.dataset.k = ''; box.innerHTML = ''; btn.classList.remove('on'); return; }
  $('result').querySelectorAll('.dim.on').forEach((x) => x.classList.remove('on')); btn.classList.add('on');
  box.dataset.k = k;
  const rv = res.reviews || [];
  const item = (r, tone) => `<div class="finding ${tone}"><div class="s">${r.rating ?? '?'}★　${esc(r.date)}</div><div class="q">${esc((r.text || '').slice(0, 240))}${r.text?.length > 240 ? '…' : ''}</div></div>`;
  let html;
  if (k === 'hygiene') html = (res.scan?.flagged || []).slice(0, 8).map((r) => item(r, r.hygiene.level >= 3 ? '' : 'l2')).join('');
  else if (k.startsWith('item:')) html = (res.items?.[+k.slice(5)]?.idx || []).slice(0, 10).map((i) => item(rv[i], rv[i].rating >= 4 ? 'pos' : 'l2')).join('');
  else if (k === 'other') html = (res.others || []).slice(0, 10).map((i) => item(rv[i], 'l2')).join('');
  else if (k === 'ops') html = (res.ai?.operations?.review_idx?.length ? res.ai.operations.review_idx : res.ops?.idx || []).filter((i) => rv[i]).slice(0, 10).map((i) => item(rv[i], '')).join('');
  else {
    const a = res.ai?.dimensions?.[k];
    const d = a?.neg_idx || a?.pos_idx ? { neg: (a.neg_idx || []).filter((i) => rv[i]), pos: (a.pos_idx || []).filter((i) => rv[i]) } : res.dims?.[k] || { pos: [], neg: [] };
    html = `${d.neg.length ? `<div class="small muted" style="margin-top:8px">${t('負面')}</div>${d.neg.slice(0, 6).map((i) => item(rv[i], 'l2')).join('')}` : ''}${d.pos.length ? `<div class="small muted" style="margin-top:8px">${t('正面')}</div>${d.pos.slice(0, 6).map((i) => item(rv[i], 'pos')).join('')}` : ''}`;
  }
  box.innerHTML = html || t('<p class="small muted">沒有評論提到這個面向。</p>');
}

async function handoff({ provider, prompt }) {
  // 剪貼簿當備援；主要是背景直接填進輸入框
  await navigator.clipboard.writeText(prompt).catch(() => {});
  const site = provider === 'handoff-claude' ? 'claude.ai' : 'chatgpt.com';
  setProgress(t('開啟 {site} 並填入 prompt…', { site }));
  const r = await send({ type: 'RR_HANDOFF', provider, prompt }).catch(() => null);
  setProgress(null);
  if (r?.filled) { $('error').className = 'alert ok'; $('error').textContent = t('已填進 {site} 的輸入框，到分頁按送出就好。', { site }); $('error').classList.remove('hidden'); }
  else showError(t('沒辦法自動填入（可能還沒登入 {site}）。prompt 已複製到剪貼簿，請在輸入框貼上（⌘V / Ctrl+V）。', { site }));
}

// ---------- 事件 ----------
$('analyze').onclick = () => run();
$('refresh').onclick = () => run({ force: true });
$('openOptions').onclick = () => chrome.runtime.openOptionsPage();
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'RR_PROGRESS') setProgress(msg.step);
  if (msg.type === 'RR_PARTIAL' && state.busy) { state.partial = msg.result; render(msg.result); }
  if (msg.type === 'RR_CHATGPT_AUTH') { $('model').dataset.for = ''; syncModel(); if (!msg.ok) showError(msg.error); }
  if (msg.type === 'RR_TAB_SWITCHED') refreshActive();
  if (msg.type === 'RR_ACTIVE_STORE' && msg.tabId === state.tabId && !state.busy && msg.store?.url !== state.store?.url) refreshActive();
});
chrome.storage.onChanged.addListener((c) => { if (c.settings && (c.settings.newValue?.lang || 'auto') !== (c.settings.oldValue?.lang || 'auto')) return location.reload(); if (c.settings) getSettings().then((s) => { settings = s; $('provider').value = s.provider; syncModel(); }); });

applyI18n();
$('langBtn').textContent = getLang() === 'en' ? '中文' : 'EN';
$('langBtn').onclick = async () => { const s = await getSettings(); s.lang = getLang() === 'en' ? 'zh' : 'en'; await saveSettings(s); location.reload(); };
await initModelPicker();
if (!(await accepted())) showDisclaimer();
refreshActive();
