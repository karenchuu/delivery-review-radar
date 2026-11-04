// 頁面（側邊欄、設定頁）先 import 這個：讀完語言設定，其他模組的 t() 才會用對語言。
// background service worker 不能用 top-level await，改在每次處理前呼叫 setLang。
import { initLang } from './i18n.js';
await initLang();
