# ColorCut v1.0

瀏覽器內的大模型切件工具：把 STL 按打印機尺寸分件，加上分離式插銷窿，供打印後組裝。

## 部署 Vercel 測試

1. 用本分支匯入 Vercel；Framework 選 Vite（或跟 `vercel.json`），Build Command 是 `npm run build`，Output Directory 是 `dist`，Node.js 需 20.19 以上。
2. **測試直開**：在 Vercel 的 Environment Variables，**只對 Preview** 設 `VITE_GATE_MODE` 為 `open`，然後重新部署該 Preview。畫面會顯示「測試模式：入口白名單暫時關閉」。此變數是公開的建置設定，不是密碼；測試網址知道的人都可以打開。
3. **恢復正式白名單**：Production 不設此變數（或刪除後重新部署）；預設只接受 APP STORE 及圖書館入口。正式入口必須先有此 App 的連結，否則直開會被攔截。本機模擬已測兩個 Referer，實際兩站跳轉仍需驗證。
4. 用戶部署後 Vercel 提供的 `VERCEL_URL` 如有開啟系統環境變數，會自動產生該部署的絕對 `og:image`。若沒有提供則不輸出圖片網址，需在部署後核實。
5. 讚好／收藏：正式 Vercel host 註冊到 APP STORE 並核實 slug 後，才設定 `VITE_STORE_SLUG` 並重新部署；未核實前按鈕保持隱藏，不能猜 slug。

## 使用

1. 選擇 50 MB 以下、不超過 20 萬三角面、封閉且方向正確的實心 STL。模型不會上傳到伺服器。
2. 設定目標最長邊及打印機最大邊長；切件後檢查預覽，再下載 ZIP。每個 STL 為方便打印平移至原點；ZIP 內 README 列出格仔座標，插銷 STL 需按數量自行複製打印。
3. 首次務必先打印測試插銷及切面：目前插銷直徑 7.6 mm、長 23.6 mm，窿直徑 8 mm、每側深 12 mm；打印機、物料及擺位會影響配合。

## 現況與限制

- **可供測試，未完成第一階段實物驗收。** 600mm 立方體／180mm 上限已在 Chromium 完成 STL 上載、切出 64 件、下載 ZIP 並檢查每件尺寸；亦有自動測試每側切口挖窿體積。但未實際打印，不可保證能否組裝或拎起不散。
- 薄壁、小切面、開口、非流形或切後含多個不相連實體的模型可能被拒絕；不支援自動修復或保證所有複雜模型可切。插銷位置採樣有限，找不到安全位置會停止匯出。材料強度、切面平整和裝配強度沒有保證。
- 預覽顏色只用來區分件，沒有按部位上色。Gemini、MCP、3MF、進階榫等為後續階段。
- 回報由用戶主動送到現有 Scout Admin Apps Script；回報文字會離開裝置，模型不會自動附上。`no-cors` 無法證實接收端已收到。已模擬請求格式，管理員實際收件及資料保留政策仍待核實。
- 白名單是前端導流，不是保安機制；實際部署、真機、APP STORE／圖書館跳轉及 Scout Admin 真實收件仍需測試。讚好／收藏仍須正式 slug。
- 已跑真理倉 PREFLIGHT／guard／final_check；機器通過不等於實物打印驗收。設計檢查及未完成項目見 [測試記錄](docs/01-test-review.md)。

## 開發

`npm ci --include=dev`，`npm run dev`（開發預覽不啟用入口閘門）；`npm run check` 跑幾何測試；`npm run build` 建置至 dist。`npm run test:browser` 需要可用的 Chromium 系統程式庫。`index_v1.0.html` 是版號來源，`sync-index.mjs` 產生 `index.html`。

Three.js（MIT）、Manifold（Apache-2.0）、JSZip（MIT／GPL-3.0-or-later）各依其上游授權。入口 gate 來自 playerkousas-rgb/readme 的 `templates/vercel/store_gate_v1.0.js`。

© SCOUT SYSTEM
