# 第一階段測試及設計記錄

## 相近產品調查（P1；2026-12-04）

- [BedSplit Lite](https://github.com/mendbox/bedsplit-lite) README：Blender 外掛，按打印尺寸切成封閉 STL；作者寫明插銷屬付費版。ColorCut 是純瀏覽器、多件 ZIP，第一階段嘗試兩孔分離式插銷；沒有引用其 GPL 程式碼，亦未實測該產品。
- [AutoSlice STL](https://github.com/ficoart/autoslice-stl)：GitHub 描述為瀏覽器 STL 自動切件；目前 repo 內容／授權未充分核實，未引用其程式碼或實測。
- [SCOUT3D](https://github.com/playerkousas-rgb/SCOUT3D)：現有 3D 制服預覽工具，並非 STL 切件；本項目不引入其程式碼。

## 自動測試

- 600mm 立方體、最大 180mm：64 件、288 枝插銷；驗各件尺寸及切口窿挖走的體積。薄切面無法放窿時拒絕匯出。
- Headless Chromium：完整載入立方體 STL → 切件 → 下載 ZIP → 重新解析 64 個 STL 檢查尺寸；切換英語、輸入無效值使匯出失效；模擬 Scout Admin 請求並核對格式。真實管理員收件未測。
- 正式 build：模擬 APP STORE、圖書館 Referer 放行；直接打開被攔、缺 gate 時 fail closed。實際部署入口仍需驗證。
- Chrome 390、768、1440 寬度測試無橫向溢出並截圖檢視，非真機測試。

## ROUND 1 設計檢視

- Idea：把大型模型按可打印尺寸拆成可組裝件。Live thing：載入 STL、計算、預覽、下載。
- Squint／階層：桌面設定與預覽並列，手機改上下排列；主要動作靠近設定。
- Edges／Space：三寬度截圖無水平溢出；手機及平板預覽在首屏以下，需滾動。
- Type：標題一行，繁中內容可見；瀏覽器測試環境需另裝中文字型，未在實機驗字型。
- Sameness：設定、預覽、狀態各有不同用途；Substance：沒填假數字，初始值是用戶可改的設定。
- Top 3 待改善：手機預覽在下方（390／768 圖）；模型計算會暫時佔用主執行緒（未量度大檔）；英文切換後部分動態狀態需真機再審。未做使用者測試，故不報視覺／易用性評分。

## 尚未完成

實體打印、切面裝配強度；APP STORE／圖書館實際跳轉；正式 slug、讚好／收藏；Scout Admin 真實入庫及資料保留政策；Vercel 真實部署及手機測試。未完成前不宣稱第一階段驗收完成。
