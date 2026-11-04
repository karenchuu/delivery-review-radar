// 介面語言：zh（繁體中文，預設）或 en。翻譯表以中文原文為 key，查不到就顯示中文。
import { EN } from './i18n-en.js';

let LANG = 'zh';
export const getLang = () => LANG;
export const resolveLang = (pref) => (pref === 'en' || pref === 'zh' ? pref : /^zh/i.test(globalThis.navigator?.language || 'zh') ? 'zh' : 'en');
export function setLang(pref) {
  LANG = resolveLang(pref);
  if (globalThis.document) document.documentElement.lang = LANG === 'en' ? 'en' : 'zh-Hant';
  return LANG;
}
export async function initLang() {
  const { settings } = await chrome.storage.local.get('settings');
  return setLang(settings?.lang);
}

// t('近 {m} 個月', { m: 12 })
export function t(s, vars) {
  const str = LANG === 'en' && s != null ? EN[s] ?? s : s ?? '';
  return vars ? String(str).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')) : str;
}

// 翻譯靜態 HTML：data-i18n 的元素整段換（可含標籤）；其他文字節點、placeholder、title 逐一換
export function applyI18n(root = document.body) {
  if (LANG !== 'en') return;
  for (const el of root.querySelectorAll('[data-i18n]')) el.innerHTML = t(el.innerHTML.trim());
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    if (n.parentElement?.closest('[data-i18n], script, style, textarea')) continue;
    const k = n.nodeValue.trim();
    if (k && EN[k]) n.nodeValue = n.nodeValue.replace(k, EN[k]);
  }
  for (const el of root.querySelectorAll('[placeholder], [title]')) {
    for (const a of ['placeholder', 'title']) { const v = el.getAttribute(a); if (v && EN[v]) el.setAttribute(a, EN[v]); }
  }
  if (EN[document.title]) document.title = EN[document.title];
}
