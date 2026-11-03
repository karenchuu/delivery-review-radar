// 產生 Chrome 線上應用程式商店素材：node store/src/capture.mjs
// 1) 用示範資料載入擴充，擷取側邊欄各區塊  2) 把 slides.html 輸出成商店要求的尺寸
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { demoHistory } from './demo.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, '../..');
const shots = path.join(here, 'shots'), out = path.resolve(here, '..');
fs.mkdirSync(shots, { recursive: true });

const ctx = await chromium.launchPersistentContext(fs.mkdtempSync('/tmp/drr-'), {
  channel: 'chromium', headless: true, deviceScaleFactor: 2, locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 380, height: 1000 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
const id = sw.url().split('/')[2];
const seed = Object.fromEntries(demoHistory().map((r) => [r.key, r]));
await sw.evaluate((seed) => chrome.storage.local.set({
  ...seed, disclaimerAccepted: 1,
  settings: { provider: 'chatgpt', autoAnalyze: false },
  chatgptAuth: { email: 'you@example.com', access_token: 'demo', planUsage: true, expires_at: Date.now() + 864e5 },
}), seed);

const page = await ctx.newPage();
await page.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
await page.waitForTimeout(500);

// 紀錄頁
await page.click('#openHistory'); await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/history.png` });
// 結果頁
await page.click('.hist'); await page.waitForTimeout(500);
await page.evaluate(() => document.querySelector('#empty')?.classList.add('hidden'));
await page.screenshot({ path: `${shots}/panel-full.png`, fullPage: true });
const els = { verdict: '.verdict', dims: '.dims', place: '.place', top: 'header.top' };
for (const [k, sel] of Object.entries(els)) await (await page.$(sel)).screenshot({ path: `${shots}/el-${k}.png` });
const cards = await page.$$('#result > section.card');
for (const c of cards) {
  const h = await c.$eval('h3', (e) => e.textContent).catch(() => '');
  if (h.includes('衛生 / 食安')) await c.screenshot({ path: `${shots}/el-findings.png` });
  if (h === '總結') await c.screenshot({ path: `${shots}/el-summary.png` });
  if (h === '差評重點') await c.screenshot({ path: `${shots}/el-complaints.png` });
}
// 截圖用的是假登入，抓不到模型清單：換成正常的「自動（建議）」顯示
await page.evaluate(() => { const s = document.querySelector('#model'); s.classList.remove('hidden'); s.innerHTML = '<option>自動（建議）</option>'; document.querySelector('#cgBox').classList.add('hidden'); });
await (await page.$('#storeCard')).screenshot({ path: `${shots}/el-store.png` });
// 展開「速度」面向
await page.click('[data-dim="speed"]'); await page.waitForTimeout(200);
await (await page.$$('#result > section.card'))[1].screenshot({ path: `${shots}/el-dims-open.png` });
await ctx.close();

// 2) 輸出商店圖
const b = await chromium.launch();
const sizes = { s1: [1280, 800], s2: [1280, 800], s3: [1280, 800], s4: [1280, 800], s5: [1280, 800], promo: [440, 280], marquee: [1400, 560] };
// 中文版輸出到 store/，英文版輸出到 store/en/（側邊欄截圖仍是實際的中文介面）
fs.mkdirSync(`${out}/en`, { recursive: true });
for (const [file, dir] of [['slides.html', out], ['slides.en.html', `${out}/en`]]) {
  for (const [k, [w, h]] of Object.entries(sizes)) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await p.goto(`file://${here}/${file}#${k}`);
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${dir}/${k === 'promo' ? 'promo-440x280' : k === 'marquee' ? 'marquee-1400x560' : `screenshot-${k.slice(1)}-1280x800`}.png` });
    await p.close();
  }
}
await b.close();
console.log('done →', out);
