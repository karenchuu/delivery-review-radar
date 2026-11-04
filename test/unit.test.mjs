import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const { extract, cleanTitle } = require('../content/extract.js');
import { nameSim, scoreCandidate, rankCandidates, confidence } from '../lib/match.js';
import { scanReview, scanAll } from '../lib/keywords.js';
import { parseJson, buildPrompt } from '../lib/prompt.js';

const doc = (html) => new JSDOM(html).window.document;

test('Uber Eats JSON-LD', () => {
  const d = doc(`<html><head><title>麥味登 台北民生店 Delivery Menu | Order Online | Uber Eats</title>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Restaurant","name":"麥味登 台北民生店","address":{"@type":"PostalAddress","streetAddress":"台北市松山區民生東路四段 97 號","addressLocality":"台北市","addressCountry":"TW"},"geo":{"@type":"GeoCoordinates","latitude":25.0587,"longitude":121.5545},"servesCuisine":["早餐"]}</script>
    </head><body><h1>麥味登 台北民生店</h1></body></html>`);
  const r = extract(d, 'https://www.ubereats.com/tw/store/麥味登-台北民生店/abc123?diningMode=DELIVERY');
  assert.equal(r.platform, 'ubereats'); assert.equal(r.isStore, true);
  assert.equal(r.name, '麥味登 台北民生店');
  assert.equal(r.address, '台北市松山區民生東路四段97號');
  assert.equal(r.lat, 25.0587); assert.equal(r.source, 'structured');
});

test('foodpanda preloaded state, 避開推薦店家', () => {
  const state = { vendor: { name: '八方雲集 大安店', address: '台北市大安區復興南路一段 200 號', latitude: '25.0401', longitude: '121.5437', cuisines: [{}] }, recommended: [{ name: '別家', address: '台北市信義區', latitude: 25.03, longitude: 121.56, cuisines: [] }] };
  const d = doc(`<html><head><meta property="og:title" content="八方雲集 大安店 外送 | foodpanda"></head><body><h1>八方雲集 大安店</h1>
    <script>window.__PRELOADED_STATE__ = ${JSON.stringify(state)};</script></body></html>`);
  const r = extract(d, 'https://www.foodpanda.com.tw/restaurant/x1y2/ba-fang-yun-ji-da-an');
  assert.equal(r.name, '八方雲集 大安店'); assert.equal(r.lng, 121.5437); assert.equal(r.storeId, 'x1y2/ba-fang-yun-ji-da-an');
});

test('DOM fallback 地址', () => {
  const d = doc(`<html><head><title>阿婆麵線 | foodpanda</title></head><body><h1>阿婆麵線</h1><p>地址：臺北市中正區汀州路三段 15 號 1 樓</p></body></html>`);
  const r = extract(d, 'https://www.foodpanda.com.tw/restaurant/abcd/a-po');
  assert.equal(r.name, '阿婆麵線'); assert.match(r.address, /汀州路三段15號/); assert.equal(r.source, 'dom');
});

test('cleanTitle', () => {
  assert.equal(cleanTitle('鼎泰豐 101 店 Delivery Menu | Order Online'), '鼎泰豐 101 店');
  assert.equal(cleanTitle('鼎泰豐 外送菜單 | foodpanda'), '鼎泰豐');
});

test('比對分數', () => {
  const store = { name: '八方雲集 大安店', address: '台北市大安區復興南路一段 200 號', lat: 25.0401, lng: 121.5437 };
  const right = { id: 'a', name: '八方雲集 台北大安店', address: '106台灣台北市大安區復興南路一段200號', lat: 25.0402, lng: 121.5436 };
  const wrong = { id: 'b', name: '八方雲集 信義店', address: '110台灣台北市信義區松仁路 50號', lat: 25.033, lng: 121.567 };
  const ranked = rankCandidates(store, [wrong, right]);
  assert.equal(ranked[0].id, 'a'); assert.equal(confidence(ranked[0].match.score), 'high');
  assert.ok(ranked[1].match.score < 0.5, `wrong score ${ranked[1].match.score}`);
  assert.ok(nameSim('Starbucks 星巴克', '星巴克 Starbucks') > 0.4);
  assert.equal(scoreCandidate({ name: 'A店' }, { name: 'A店' }).score >= 0.7, true);
});

test('衛生關鍵字', () => {
  assert.deepEqual(scanReview('湯裡面有一隻蟑螂！！').tags, ['蟑螂/老鼠']);
  assert.equal(scanReview('吃完拉肚子一整晚').level, 2);
  assert.equal(scanReview('冬蟲夏草雞湯很好喝'), null);
  assert.deepEqual(scanReview('青菜裡有菜蟲').tags, ['吃到蟲']);
  assert.equal(scanReview('好吃，會再訂'), null);
  assert.ok(scanReview('Found a cockroach in my rice').level === 3);
  const s = scanAll([{ text: '飯裡有頭髮', rating: 2 }, { text: '有蟑螂', rating: 1 }, { text: '讚', rating: 5 }]);
  assert.equal(s.flagged[0].text, '有蟑螂'); assert.equal(s.maxLevel, 3);
});

test('parseJson', () => {
  assert.equal(parseJson('```json\n{"verdict":"放心點"}\n```').verdict, '放心點');
  assert.equal(parseJson('好的，以下是結果：{"verdict":"建議避開"} 以上').verdict, '建議避開');
  assert.equal(parseJson('沒有 JSON').parseError, true);
  const p = buildPrompt({ store: { name: 'X', platform: 'foodpanda' }, place: { name: 'X', rating: 4.1, count: 100 }, reviews: [{ rating: 1, date: '1 週前', text: '有蟲', hygiene: { tags: ['吃到蟲'] } }], scan: { tags: { 吃到蟲: 1 } }, st: { n: 1, low: 1 } });
  assert.match(p, /\[0\] 1★ 1 週前 ⚠吃到蟲/);
});

import { scanDims, dimTags } from '../lib/keywords.js';
test('面向關鍵字', () => {
  assert.deepEqual(dimTags('超好吃但等了40分鐘，老闆很親切'), ['味道+', '速度-', '服務+']);
  assert.deepEqual(dimTags('難吃又態度很差'), ['味道-', '服務-']);
  assert.deepEqual(dimTags('普通'), []);
  const d = scanDims([{ text: '好吃', rating: 5 }, { text: '太鹹了', rating: 2 }, { text: '出餐很快', rating: 4 }]);
  assert.deepEqual([d.taste.pos, d.taste.neg, d.speed.pos], [[0], [1], [2]]);
  assert.equal(d.taste.avgRating, 3.5);
});

import { ageDays, withinMonths } from '../lib/age.js';
test('評論時間範圍', () => {
  assert.deepEqual(['5 天前', '3 週前', '11 個月前', '1 年前', '2 年前', 'a month ago', '3 weeks ago', '一個月前', '已編輯：2 個月前', '亂寫'].map((d) => ageDays(d)), [5, 21, 330, 365, 730, 30, 21, 30, 60, null]);
  assert.equal(ageDays('2026-01-01T00:00:00Z', Date.parse('2026-01-11T00:00:00Z')), 10);
  assert.deepEqual([330, 365, null].map((d) => withinMonths(d, 12)), [true, false, true]);
  assert.equal(withinMonths(400, 0), true);
  assert.equal(withinMonths(365, 24), true);
});

test('預設模型挑快速級', async () => {
  globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
  const { pickDefault } = await import('../lib/llm.js');
  assert.equal(pickDefault([{ id: 'claude-opus-5-5' }, { id: 'claude-sonnet-5-5' }, { id: 'claude-haiku-5-5' }]), 'claude-haiku-5-5');
  assert.equal(pickDefault([{ id: 'gemini-3-flash-preview' }, { id: 'gemini-2.5-flash' }, { id: 'gemini-2.5-pro' }]), 'gemini-2.5-flash');
  assert.equal(pickDefault([{ id: 'llama3:70b' }]), 'llama3:70b');
  assert.equal(pickDefault([]), null);
});

import { scanOps, otherNegatives, menuMentions, worstDimension } from '../lib/keywords.js';
test('擴充後的速度、美味、服務詞庫', () => {
  for (const t of ['外送超久', '做半小時還出不了餐', '等了十五分鐘還沒好', '一路等到 10 點', '等等個一個小時']) assert.ok(dimTags(t).includes('速度-'), t);
  for (const t of ['味道怪怪的', '蛋還焦掉', '牛肉麵是甜的', '不太合胃口']) assert.ok(dimTags(t).includes('味道-'), t);
  for (const t of ['店家還在裝傻', '備註不要蔥完全被當空氣', '已接單所以不能取消']) assert.ok(dimTags(t).includes('服務-'), t);
  assert.deepEqual(dimTags('24 小時營業很方便，等了 5 分鐘就拿到'), ['速度-']); // 已知限制：短等待也算負面，交給 AI 判斷
});
test('營運異常與其他負評', () => {
  const o = scanOps([{ text: '同一家店用好幾個不同店名在接單' }, { text: '外送員到了才發現早就關店' }, { text: '好吃' }]);
  assert.deepEqual(o.tags, { 一店多名: 1, 已關店仍接單: 1 }); assert.deepEqual(o.idx, [0, 1]);
  assert.deepEqual(otherNegatives([{ rating: 1, text: '不會再來了' }, { rating: 1, text: '很難吃' }, { rating: 5, text: '讚' }, { rating: 1, text: '有夠爛' }]), [0, 3]);
});
test('菜單品項統計與最大問題', () => {
  const m = menuMentions([{ rating: 1, text: '水餃是甜的' }, { rating: 5, text: '紅油抄手好吃' }, { rating: 2, text: '牛肉麵涼了' }], ['鮮肉水餃 10 顆', '紅油抄手（10 顆）', '紅燒牛肉麵', '白飯']);
  assert.deepEqual(m.map((x) => [x.key, x.avg]).sort(), [['水餃', 1], ['牛肉麵', 2], ['紅油抄手', 5]]);
  assert.equal(worstDimension({ taste: { pos: [1], neg: [2, 3] }, speed: { pos: [], neg: [1, 2, 3, 4] }, service: { pos: [], neg: [] } })?.key, 'speed');
  assert.equal(worstDimension({}, { dimensions: { taste: { score: 2.1 }, speed: { score: 3.0 }, service: { score: 4 } } })?.key, 'taste');
});

test('Uber Eats：不能抓到頁首的送達地址', () => {
  const d = doc(`<html><head><title>Order 咖哩逗陣 Delivery Online | Taipei | Menu &amp; Prices | Uber Eats</title>
    <script>window.__REDUX_STATE__ = ${JSON.stringify({ eater: { name: 'Order', address: '景平路423號2樓a室', latitude: 25.0, longitude: 121.5 } })};</script></head>
    <body><header><button data-testid="delivery-location" class="addressButton">景平路423號2 樓 a 室 · Now</button></header>
    <main><h1>咖哩逗陣</h1><div><span>4.7 (65)</span><p>台北市萬華區環河南路二段245號 Taipei, Apac 100 Taiwan,</p></div></main></body></html>`);
  const r = extract(d, 'https://www.ubereats.com/tw/store/咖哩逗陣/abc');
  assert.equal(r.name, '咖哩逗陣');
  assert.equal(r.address, '台北市萬華區環河南路二段245號');
  assert.equal(r.lat, null);
});

test('不同縣市不能當成同一家', () => {
  const st = { name: '咖哩逗陣', address: '台北市萬華區環河南路二段245號' };
  const r = rankCandidates(st, [{ id: 'tn', name: '咖哩鬥陣', address: '700臺南市中西區水仙里普濟街53號' }, { id: 'tp', name: '咖哩逗陣', address: '108台北市萬華區環河南路二段245號' }]);
  assert.equal(r[0].id, 'tp'); assert.equal(r[1].match.cityOk, false); assert.ok(r[1].match.score < 0);
});

test('地址清理', async () => {
  const { cleanAddress } = await import('../lib/match.js');
  assert.equal(cleanAddress('(△)新北市中和區連城路452-1號'), '新北市中和區連城路452-1號');
  assert.equal(cleanAddress('地址：台北市大安區光明路 88 號 2 樓'), '台北市大安區光明路88號2樓');
  assert.equal(require('../content/extract.js').cleanAddress('（★）台北市萬華區環河南路二段245號 Taipei'), '台北市萬華區環河南路二段245號');
  assert.equal(scoreCandidate({ name: '鼎創咖哩', address: '新北市中和區連城路452-1號' }, { name: '某某咖哩飯', address: '235新北市中和區連城路452之1號' }).addrMatch, 1);
});

test('地址正規化：2段＝二段、郵遞區號與里名不影響', async () => {
  const { normAddr } = await import('../lib/match.js');
  assert.equal(normAddr('234新北市永和區秀林里秀朗路二段80號'), '新北市永和區秀朗路二段80號');
  assert.equal(normAddr('新北市永和區秀林里秀朗路2段80號'), '新北市永和區秀朗路二段80號');
  assert.equal(normAddr('臺北市中正區汀州路３段１５號'), '台北市中正區汀州路三段15號');
  const m = scoreCandidate({ name: '晨間廚房 (永和秀朗店)', address: '新北市永和區秀林里秀朗路2段80號' }, { name: '晨間廚房早午餐永和秀朗店', address: '234新北市永和區秀林里秀朗路二段80號' });
  assert.equal(m.addrMatch, 1); assert.equal(m.cityOk, true);
  assert.equal(scoreCandidate({ name: 'A', address: '新北市中和區連城路452-1號' }, { name: 'A', address: '235新北市中和區連城路452之1號' }).addrMatch, 1);
  assert.equal(scoreCandidate({ name: "A", address: "10090臺北市中正區文盛里汀州路三段119號" }, { name: "A", address: "台北市中正區汀洲路三段119號" }).addrMatch, 1); // 州/洲 異體字
  assert.equal(scoreCandidate({ name: 'A', address: '新北市永和區秀朗路二段80號' }, { name: 'A', address: '新北市永和區秀朗路二段82號' }).addrMatch, 0.5);
});

test('衛生關鍵字誤判：上下文、否定、星等', () => {
  const praise = '厚片好好吃 服務也很好 尤其是紅色頭髮的男生 講話溫柔 態度也很好';
  assert.equal(scanReview(praise, 5), null);
  assert.equal(scanReview(praise), null); // 沒有星等也不該算異物
  assert.deepEqual(scanReview('水餃裡吃到一根頭髮', 2).tags, ['異物']);
  assert.deepEqual(scanReview('有頭髮在水餃裡', 2).tags, ['異物']);
  assert.deepEqual(scanReview('飯裡面有頭髮', 1).tags, ['異物']);
  assert.equal(scanReview('環境很乾淨，沒有蟑螂', 5), null);
  assert.equal(scanReview('吃完不會拉肚子，推', 5), null);
  assert.deepEqual(scanReview('湯裡面有一隻蟑螂', 1).tags, ['蟑螂/老鼠']);
  assert.deepEqual(scanReview('東西好吃但桌上有蟑螂爬過', 4).tags, ['蟑螂/老鼠']); // 嚴重的即使高星也保留
  assert.equal(scanReview('有點髒但很好吃', 5), null); // 高星的輕微抱怨不列
});
