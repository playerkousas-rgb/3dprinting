# 設計地圖

```text
APP STORE / 圖書館 --> 入口白名單 ──> 瀏覽器介面
                                           ├─ 背景 Worker：STL / 基本 3MF 載入與等比例縮放
                                           ├─ 格仔切件與插銷窿計算
                                           ├─ Three.js 預覽
                                           └─ STL / 彩色 3MF 分件及插銷 ZIP 匯出至用戶
介面 --> APP STORE 讚好／收藏（正式 slug 須核實）
介面 --> Scout Admin Apps Script ──> 管理員收件端
```

模型只在用戶瀏覽器處理；沒有模型上傳、登入或模型處理後台。依賴為靜態資源及 Three.js 等經確認的幾何／匯出程式庫；部署使用靜態託管。入口 gate 是使用流程限制，不是保護原始碼或敏感資料的安全邊界。入口來源偵測依賴實際來源資訊；須測試 APP STORE 和圖書館跳轉及直接開啟的情況。

回報參照 APP STORE 現有 Scout Admin 問題／意見表單及資料格式（`website` 的 `market.js`、`store.js` 和 `test/report.test.js`）；用戶主動送出的文字會離開瀏覽器，STL 不會自動上傳。現有機制使用 no-cors，瀏覽器不能確認收件端成功寫入，介面不能聲稱已收到；實際收件與私隱／保留政策仍須核實。

## 部署與測試狀態

`index_v1.1.html` → `sync-index.mjs` → Vite `index.html` → `dist/` → Vercel 靜態部署。正式預設 `entry-gate`；僅測試 Preview 可明確設 `VITE_GATE_MODE=open` 並在畫面提示。`VITE_STORE_SLUG` 只在 APP STORE 正式註冊及核實後設定。瀏覽器連 Scout Admin 是單向不透明請求，無法由前端證實資料成功入庫。

第一階段核心是自動切件、加插銷位及簡單匯出；格仔顏色只作分件／預覽輔助，不以正確配色或 AI 為前提。STL 流程必須持續支援。3MF 目前僅接受支援的單物件三角面色，保留來源面顏色，新增切面灰色；不可辨識的材質／塗色停止處理而不靜靜輸出無色模型。3MF 擴充不取代第一階段自動切件驗收。Worker 不可突破瀏覽器記憶體限制；3MF 解壓設大小安全上限。
