# 外送評論雷達 Delivery Review Radar

**中文** | [English](README.en.md)

點外送前，自動比對店家的 Google 評論，整理衛生、味道、速度與服務。

在 foodpanda 或 Uber Eats 的店家頁打開側邊欄，擴充會依序做這些事：

1. 抓出店名、地址和菜單
2. 比對到 Google 地圖上的同一家店
3. 依「最新」排序讀取近一年的評論（不到 15 則時往前補到最新 15 則）
4. 用你選的模型整理重點

> 非 foodpanda、Uber Eats 或 Google 官方工具。所有內容都是第三方評論的自動摘要，僅供個人參考，見[免責聲明](#免責聲明)。

![使用示範](docs/demo.gif)

實際操作錄影（約 26 秒，部分片段加速）。[下載 MP4](docs/demo.mp4)

## 功能

- **中英文介面**：側邊欄右上角按「EN／中文」切換，設定頁也能選；預設跟隨瀏覽器語言。英文介面下，AI 總結也會用英文寫
- **店家比對**：同時比對店名、縣市、門牌和距離。店名對不上時改用地址找門牌相同的店；門牌也對不上時，會先請你確認，確認後才產生總結
- **衛生警示**：蟑螂、吃到蟲、頭髮異物、拉肚子、發霉、沒熟。先用關鍵字掃過（會看上下文、排除否定句），再交給 AI 逐則判斷；關鍵字誤判可以一鍵移除
- **四個面向**：衛生、味道、速度、服務，各面向 1–5 分，並直接標出最大的問題
- **營運警示**：一店多名、已關店仍接單、謊報出餐
- **品項統計**：對照外送頁的菜單，看哪些菜被誇、哪些被罵（不需要模型）
- **只看近 N 個月**：依最新排序，預設 12 個月；範圍內不到 15 則時往前補到最新 15 則，可調 3、6、24 個月或不限
- **推薦與避雷品項**：左右並排，一眼看出該點什麼、該避開什麼
- **先顯示再總結**：本機統計先出來，AI 總結的區塊顯示「產生中」
- **自動重新查詢**：Google 地圖沒載入成功時，自動重新查詢最多 3 次
- **換模型不重查**：沿用已讀到的評論，直接用新模型重新總結，舊的總結也會保留
- **本機紀錄**：可搜尋，也能匯出成 Markdown 或 JSON

## 模型

模型清單從各家的 `/models` API 即時取得，選單預設「自動」，會挑最新的快速級模型（mini、flash、haiku）。

| 選項 | 費用 | 說明 |
|---|---|---|
| ChatGPT 訂閱（Sign in with ChatGPT） | 用 ChatGPT 方案額度 | OpenAI 官方的開源／個人專案流程，目前是預覽版 |
| 交給 claude.ai / chatgpt.com | 用你的網頁版訂閱 | 開新分頁，自動把 prompt 填進輸入框，你自己按送出 |
| Claude、OpenAI、Gemini、OpenRouter API | 按用量計費 | 自己的 API 金鑰 |
| Ollama | 免費 | 本機模型，資料不會離開你的電腦 |

Claude 的 Pro／Max 訂閱依 Anthropic 條款不能給第三方工具使用，所以要用 Claude 只能填 API key，或選「交給 claude.ai」。

## 安裝（開發版）

1. Chrome 打開 `chrome://extensions`，開啟右上角的「開發人員模式」
2. 點「載入未封裝項目」，選這個資料夾
3. 到 foodpanda 或 Uber Eats 的店家頁，點工具列上的雷達圖示打開側邊欄
4. 偵測到店家時「查評論」按鈕會發光，按下去開始分析（預設不會自動查，可在設定頁打開）

## 開發

```bash
npm install            # 只有測試要用的 jsdom
npm test               # 店家擷取、比對、關鍵字、時間範圍等單元測試
npm run pack           # 產生 dist/delivery-review-radar-<版本>.zip，用來上架
npm run store-images   # 重新產生商店截圖與宣傳圖（需要 Playwright）
```

```
background.js        主流程：比對店家、讀評論、總結、紀錄
content/extract.js   從外送頁擷取店名、地址、菜單
content/delivery.js  外送頁的 content script
content/gmaps.js     注入到擴充自己開的 Google 地圖分頁，讀取評論
lib/                 關鍵字、比對、模型、prompt、匯出
sidepanel/ options/  介面
store/               商店素材與上架文案（LISTING.md）
docs/privacy.html    隱私權政策
```

## 已知限制

- 讀取 Google 地圖評論依賴畫面結構（`data-review-id`、`aria-label`），Google 改版可能失效，要改都在 `content/gmaps.js`
- 讀取 Google 地圖頁面不在 Google 服務條款允許的範圍內，適合個人少量使用。Places API 是官方管道，但每家店最多只回 5 則評論
- 關鍵字掃描抓不到反諷，也會有誤判，這部分要靠 AI 逐則判斷

## 隱私

沒有中繼伺服器，金鑰、登入憑證和紀錄都只存在 `chrome.storage.local`，詳見 [docs/privacy.html](docs/privacy.html)。

## 免責聲明

本工具僅供個人點餐前參考。所有內容整理自 Google 地圖上第三方使用者公開發表的評論，經關鍵字比對與 AI 自動摘要產生，可能比對錯店家、斷章取義、內容過時或錯誤。結果不代表作者意見，也不構成對任何店家衛生狀況、食品安全或合法性的事實陳述或認定。本工具與 foodpanda、Uber Eats、Google 及任何店家皆無關聯。請勿把結果公開散布，作為指控店家的依據；如有食安疑慮，請以主管機關的公告為準。

## 授權

[AGPL-3.0](LICENSE)。Copyright © 2026 Karen。
