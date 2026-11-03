# Chrome 線上應用程式商店上架資料

上架時可以直接複製貼上的資料，都整理在這份文件裡。圖檔都在 `store/`；要重新產生的話執行 `node store/src/capture.mjs`。

---

## 1. 商店資訊（Store listing）

**名稱**（manifest 裡的 name，上限 75 字元）
```
外送評論雷達 Delivery Review Radar
```

**摘要**（manifest 裡的 description，上限 132 字元）
```
點外送前，自動比對店家的 Google 評論，整理衛生、味道、速度與服務。非 foodpanda、Uber Eats 或 Google 官方工具。
```

**類別**：生活風格（Lifestyle）。或者選「購物」也可以，兩者擇一。
**語言**：中文（台灣）

**詳細說明**
```
點外送前，先看評論雷達。

打開 foodpanda 或 Uber Eats 的店家頁，外送評論雷達會自動抓出店名和地址，比對到 Google 地圖上的同一家店，讀取近一年的評論，再用你選的 AI 模型整理成重點。不用再自己開 Google 一則一則翻差評。

功能：

🧼 衛生警示：蟑螂、吃到蟲、頭髮異物、拉肚子、發霉、沒熟，先用關鍵字掃過一遍，每則都能展開看評論原文
🍜 味道、⏱ 速度、🙂 服務：各面向 1–5 分，直接標出最大的問題
🚩 營運警示：標出評論提到的「一店多名」「已關店仍接單」等外送常見問題
🍽 品項統計：對照外送頁的菜單，看哪幾道菜被誇、哪幾道被罵
📅 只看近一年：排除過時評論，範圍可調 3～24 個月
🤖 模型自由選：可用 ChatGPT 訂閱登入、Claude、OpenAI、Gemini、OpenRouter API，或 Ollama 本機模型；也能一鍵把整理好的內容交給 claude.ai / chatgpt.com 網頁版
🔁 換模型不用重查：沿用已讀到的評論，直接用新模型重新總結
📋 本機紀錄：查過的店家存在你的瀏覽器裡，可搜尋、可匯出 Markdown / JSON

隱私：
・沒有任何中繼伺服器。API 金鑰、登入憑證和查詢紀錄都只存在你的瀏覽器
・評論只會送到你自己選的 AI 服務

使用方式：
1. 到 foodpanda 或 Uber Eats 打開任一店家頁
2. 點工具列上的雷達圖示，打開側邊欄
3. 按「查評論」（也可以設定成自動分析）

注意事項：
・本工具與 foodpanda、Uber Eats、Google 及任何店家皆無關聯，也未獲其授權或背書
・所有內容都是第三方評論的自動摘要，可能比對錯店家、斷章取義或內容過時，不構成對任何店家的事實認定，僅供個人參考。請勿截圖或公開散布，作為指控店家的依據。如有食安疑慮，請以衛生主管機關的公告為準
・讀取 Google 地圖評論時，會開一個小視窗，讀完會自動關閉
```

**圖片**

| 欄位 | 檔案 | 必填 |
|---|---|---|
| 商店圖示 128×128 | `store/icon-128.png` | 是 |
| 螢幕截圖 1280×800 | `store/screenshot-1` 到 `screenshot-5` | 至少 1 張 |
| 小型宣傳圖塊 440×280 | `store/promo-440x280.png` | 是 |
| 橫幅宣傳圖塊 1400×560 | `store/marquee-1400x560.png` | 否 |

英文版的圖放在 `store/en/`，檔名和中文版相同。新增英文版商店資訊時上傳這組；圖裡的側邊欄仍是實際的繁體中文介面，所以右下角都有註明。

---

## 2. 隱私權做法（Privacy practices）

**單一用途**
```
在使用者瀏覽 foodpanda 或 Uber Eats 店家頁時，找出 Google 地圖上的同一家店，讀取該店評論，並整理成衛生、味道、速度與服務的摘要，協助使用者決定是否點餐。
```

**權限說明**

| 權限 | 說明（可直接貼上） |
|---|---|
| storage | 儲存使用者的設定、自行填入的 API 金鑰、ChatGPT 登入憑證，以及查過店家的摘要紀錄，全部存在本機。 |
| unlimitedStorage | 查詢紀錄包含評論文字，會隨使用次數增加；使用者可隨時在擴充內刪除或匯出。 |
| sidePanel | 分析結果顯示在瀏覽器側邊欄，讓使用者一邊看外送菜單、一邊看評論摘要。 |
| tabs | 讀取目前分頁網址，判斷是否為 foodpanda / Uber Eats 店家頁；開啟 Google 地圖分頁讀取評論，讀完後關閉；把總結交給 claude.ai / chatgpt.com 時開新分頁。 |
| scripting | 在 foodpanda / Uber Eats 頁面讀取店名、地址與菜單；把讀取評論的程式注入「擴充自己開啟的」Google 地圖分頁；在使用者要求時，把 prompt 填入 claude.ai / chatgpt.com 的輸入框（不會自動送出）。 |
| webNavigation | 「Sign in with ChatGPT」登入流程中，偵測 OpenAI 導回 http://127.0.0.1:1455/auth/callback 的那一刻，取得授權碼。 |
| clipboardWrite | 把整理好的 prompt 複製到剪貼簿，作為自動填入失敗時的備援。 |
| 主機權限：foodpanda、Uber Eats 網域 | 在店家頁讀取店名、地址與菜單。 |
| 主機權限：google.com/maps | 開啟該店的 Google 地圖頁並讀取評論。 |
| 主機權限：places.googleapis.com | 使用者自行填入 Google Places API 金鑰時，用來精準比對店家。 |
| 主機權限：api.anthropic.com、api.openai.com、generativelanguage.googleapis.com、openrouter.ai | 把評論送到使用者自己選擇、自己提供金鑰的 AI 服務做摘要。 |
| 主機權限：auth.openai.com | 「Sign in with ChatGPT」的授權與換發 token。 |
| 主機權限：claude.ai、chatgpt.com | 使用者選「交給網頁版」時，把 prompt 填進輸入框。 |
| 主機權限：localhost、127.0.0.1 | 連線使用者本機的 Ollama 模型；以及 ChatGPT 登入的 loopback 回呼網址。 |
| 選用主機權限：https://*/*、http://*/* | 只有在使用者自訂 OpenAI 相容端點時，才會針對該網域請求授權。 |

**遠端程式碼**：選「否，我沒有使用遠端程式碼」。所有 JavaScript 都包在擴充套件裡，沒有使用 eval，也不會載入外部腳本。

**資料使用**：勾選以下兩項。
- **網站內容**：店家頁的店名、地址、菜單，以及 Google 地圖上的評論文字，會送到使用者選擇的 AI 服務做摘要
- **驗證資訊**：使用者自行填入的 API 金鑰、ChatGPT 登入憑證，只存在本機，只會送到對應的服務

勾選三項聲明：
- 不會出售或轉移使用者資料給第三方（已核准的用途除外）
- 不會將資料用於與單一用途無關的目的
- 不會將資料用於判斷信用或放貸

**隱私權政策網址**：先把 `docs/privacy.html` 放上 GitHub Pages，網址會是 `https://<你的帳號>.github.io/delivery-review-radar/privacy.html`。

---

## 3. 上架步驟

1. **註冊開發人員帳號**：到 Chrome 線上應用程式商店開發人員資訊主頁，用 Google 帳號註冊，需要繳一次性註冊費（以註冊頁顯示的金額為準）。
2. **打包**：執行 `npm run pack`，會在 `dist/` 產生只含擴充本體的 zip。
3. **上傳**：在資訊主頁新增項目，上傳 zip。
4. **填寫資料**：照上面的第 1、2 節填寫「商店資訊」和「隱私權做法」。
5. **發佈設定**：建議第一次先選「**不公開**」（只有拿到連結的人能安裝），自己和朋友測一陣子，再改成公開。
6. **送審**：主機權限多的擴充審核通常比較久。被退件時，信裡會寫明原因，照著修改再送就好。

**送審前檢查**
- [ ] 在真實的 foodpanda 和 Uber Eats 店家頁各測過一次
- [ ] 隱私權政策網址打得開
- [ ] 截圖右下角都有標「示意畫面：店家與評論皆為虛構」
- [ ] 隱私權政策裡的聯絡信箱已經換成自己的
