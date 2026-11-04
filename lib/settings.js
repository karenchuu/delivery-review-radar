import { setLang } from './i18n.js';

export const DEFAULTS = {
  lang: 'auto', // 介面語言：auto（跟瀏覽器）、zh、en
  provider: 'handoff-claude',
  models: {},
  keys: {},
  baseUrls: {},
  source: 'auto', // auto: 有 Google key 就用 API 比對 + 讀 Maps 頁；api: 只用 API；maps: 只讀 Maps 頁
  maxReviews: 40,
  recencyMonths: 12, // 只看近 N 個月評論，0 = 不限
  recencyMin: 15, // 範圍內少於這個數量時……
  recencyFill: 15, // ……就往前補到這麼多則（最新的）
  scrapeWindow: 'popup',
  autoAnalyze: false, // 預設不自動查，偵測到店家時只把「查評論」按鈕亮起來
  cacheHours: 12,
};

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  // v1.0.6 起預設改成不自動查：舊設定一次性改回關閉（之後使用者自己打開就保留）
  // v1.0.10：門檻從 10 改成 15（一年內不到 15 則就補到 15 則）
  if (settings && !settings.recencyMigrated) { settings.recencyMin = 15; settings.recencyFill = 15; settings.recencyMigrated = true; await chrome.storage.local.set({ settings }); }
  if (settings && !settings.autoAnalyzeMigrated) { settings.autoAnalyze = false; settings.autoAnalyzeMigrated = true; await chrome.storage.local.set({ settings }); }
  setLang(settings?.lang);
  return { ...DEFAULTS, ...settings, models: { ...settings?.models }, keys: { ...settings?.keys }, baseUrls: { ...settings?.baseUrls } };
}

export const saveSettings = (s) => chrome.storage.local.set({ settings: s });
