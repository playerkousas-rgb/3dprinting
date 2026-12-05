# Gemini Canvas 參考與連線測試

用戶指示參考現有 SCOUT SYSTEM 項目：

- [DrawTheRoute canvas-app.html](https://github.com/playerkousas-rgb/drawtheroute/blob/main/canvas-app.html)：`apiKey` 保持空字串，`fetch` 呼叫 `generateContent?key=`；檔案註解說 Gemini Canvas 會攔截請求。本項目參考這個思路，但依真理倉 C13 用唯一空 `API_KEY` slot、`credentials: include` 和不帶 key 的 URL；**不假定或宣稱在所有 Canvas 環境必定生效**。
- [MakeMovie 3D 主題故事影片生成器](https://github.com/playerkousas-rgb/makemovie/blob/main/tools/3D%E4%B8%BB%E9%A1%8C%E6%95%85%E4%BA%8B%E5%BD%B1%E7%89%87%E7%94%9F%E6%88%90%E5%99%A8_v3.1.html)：同樣描述空 key／Canvas 攔截，但也有自訂 key 及 localStorage。ColorCut 連線測試不掃描 window 內的 key、不提供或儲存自訂 key。
- DrawTheRoute 亦使用獨立 Canvas HTML 與正式引擎之間的 iframe／訊息橋。ColorCut 已有初步在用戶選檔時分享模型的本地 bridge，已有 Canvas 客戶端原型，但尚未驗證實際 Gemini Canvas 整合。

## 目前交付

`canvas-gemini-probe_v1.0.html` 是獨立文字連線測試，供貼入 Gemini Canvas。用戶明確按鈕後才將文字送出；不讀取 STL／3MF，也不要求用戶輸入、記錄或儲存 API key；如平台填入唯一 slot，會以 header 傳送而非放在 URL。沒有 key 便直接在一般瀏覽器開啟，不能保證可用。Gemini 回覆作純文字顯示。該檔在 `.vercelignore` 中排除，不是 production 頁面。

以本地 Chromium 模擬 Gemini 請求可驗證請求形狀、手動觸發、失敗及安全顯示；**尚未在真實 Gemini Canvas 測試注入或 AI 連線**，亦未驗證模型可用性、配額或服務政策。

## 尚需設計與驗收

1. 擴充並驗證現有本地 API 及初步 bridge；source／origin／session 及請求 ID 已檢查，已有 Canvas 客戶端請求逾時；取消及正式部署與閘門仍待測試。不能猜正式網址；不接受 opaque origin。
2. AI 要辨認角色部位，需要可用的模型視覺／幾何表示以及對應回原始三角面的可靠方案；只傳名稱或純文字不能知道實際網格。用戶必須清楚知道及同意哪些圖片、幾何或其他資料會發往 Gemini；原本離線切件不可因此被迫上傳。
3. 將 AI 回覆視為不可信建議，驗證格式、索引及範圍，自動套用並顯示配色摘要供用戶檢查，然後由用戶切件；不得執行模型輸出或隱藏輸出限制。
4. MCP 的真實 Agent 使用、Canvas 完整流程、真實 3D 角色與多色 slicer、實印裝配及用戶驗收仍未完成。連線測試不等於已完成第五階段。

## 初步 Canvas bridge（未等於 AI 整合）

網頁以 `?embed=1&parentOrigin=<精確 origin>` 在 iframe 載入時，顯示來源及風險提示；用戶選 STL 後即建立獨立本地 API session 並分享給顯示的來源，不另彈確認。家長頁收到隨機 session 的 `ready` 訊息，可透過 `scout.colorcut` v1 `postMessage` 呼叫 `source`、`configure`、`face-colors`、`color-rules`、`paint`、`reset-colors`、`split`、`parts`、`export` 及 `disconnect`。每個請求須有 request ID，驗證 parent window、精確 origin 及 session；只用精確 targetOrigin 發送。用戶可中斷；換檔及取消亦中斷。`source` 包含模型完整三角面，選檔後父頁可讀取／轉發，須只信任該來源；同源頁面本身亦不受此 bridge 隔離。橋接目前只支援 STL，不自動連 Gemini。

Chromium 已以兩個不同本地 origin 測同意後讀取、設定、切件及 ZIP；單元測試拒絕不符 origin／window／session。正式入口 gate 未因 iframe 放行而改變；實際 Vercel CSP、入口、Gemini Canvas 是否使用 opaque origin 及注入尚未驗證，可能需要額外設計才可使用。

## 用戶釐清的 Gemini 分工

Gemini 應根據用戶自然語言要求，讀取 STL 每個三角面的頂點，判斷部位並直接指揮 ColorCut API 指定哪些面用甚麼顏色，再控制切件；工具驗證和執行，不代替 Gemini 思考。現有 bridge 的 `source` 與 `face-colors` 支援原始幾何和精確面指派，已有 Gemini 工具呼叫與自動套色原型，但分批查詢及總數限制不等於可分析整個大型網格，仍需大型角色及真實 Gemini 測試。提供頂點不等於已證明 AI 可以可靠辨認帽子等語意部位。

## Canvas 原型（v1.0）

`canvas-colorcut_v1.0.html` 是可貼入 Canvas 的獨立 HTML，明確指定用戶自己的 ColorCut 根網址，選擇 STL 後自動連接並分享網格；按重新分析或追加分析會傳送用戶要求、模型座標範圍及由本地三角面繪製的三張正軸視向 PNG 示意圖（每張最多均勻抽樣 30,000 面，依深度排序，可能缺面、遮擋或排序不準；圖片顯示於畫面）；1,000 面或以下傳送全部頂點，更大的模型由 Gemini 呼叫 `read_face_range` 逐段查詢或 `read_faces_in_box` 按空間範圍查詢（依三角面中心點篩選；跨範圍的面不一定被包括），每個查詢最多回傳 500 面、空間查詢每次最多掃描 20,000 面、同一輪最多 8 個讀取查詢、每次分析最多讀 10,000 面及 24 輪（重讀亦計算）；配色呼叫須單獨一輪，未讀的面不得指定顏色；再以 function calling 請模型提出 `set_face_colors`，驗證面號及顏色後自動套用並展示標籤／數量。可多次追加：保留沒有重新指派的舊色、重複面以新色覆蓋，顯示成功批次累計已讀／已指派面數；追加時把先前成功批次的已讀面號壓縮成最多 200 個區段作進度提示（可能截斷，並非上色清單）；各次仍獨立、指派前須於當次讀取，可能重讀及漏讀，並非自動完整掃描或證明辨認正確。分析錯誤保留現有結果；若套用請求時逾時則狀態未確認，須核對並重新切件。亦可完全不經 AI 直接切件匯出。配色及切件會同步顯示在 ColorCut 的三維預覽；若預覽更新失敗，會明確回報已套色或已切件，並停止一鍵後續步驟，不把舊預覽當作新結果。這不代表 AI 能認對部位。Canvas 連線期間，嵌入頁的本地切件／選色操作暫停，避免與 Canvas 獨立 session 混淆，下載仍在 Canvas 操作。空 key slot 使用 C13 方式；實際 Canvas 注入、跨來源 iframe／閘門與 function calling 尚未實測，opaque origin 不能連接。

本地 Chromium 使用**模擬 Gemini 回覆**驗證三張 PNG 請求及取樣上限、選檔前不分享、按分析前不傳 Gemini、function call 提案及自動套用、3MF 雙色 ZIP、拒絕非法面號及中斷；不是實際 Gemini 或路飛驗收。測試命令 `node scripts/canvas-app-check.mjs`。兩個 Canvas HTML 不部署到 Vercel。

- 以模擬 Gemini 在 Chromium 驗證彩色三維預覽與切件展開畫面，及實際匯出 ZIP 保留同一組顏色；尚未驗證真實 Gemini／角色模型。

- 新增逐段查詢：Chromium 用模擬 Gemini 對 2,048 面環面要求第 123–127 面，測試工具回傳 45 個座標、只有讀過的面可上色、無效範圍被拒絕。這不是模型理解或大型角色配色驗證。

- AI 空間查詢：按原始 STL 座標盒、三角面中心點及分頁 offset 回傳面號與三個頂點；只計算回傳的面，最多每頁 500 面、每次掃描最多 20,000 面；即使本頁沒有匹配面，`nextOffset` 非 null 仍代表未掃描完畢，必須繼續分頁。模擬測試空間篩選、分頁及無效範圍；不可推論真實 Gemini 能完整辨認部位。

- 模擬測試已驗證無 AI 切 STL、追加時覆蓋同面並保留其他色、累計讀面數、分析失敗保留舊配色和 ZIP；真實 Gemini 及大型角色尚未驗證。

- 多視圖只是幾何形狀的輔助上下文，正軸視圖不能呈現所有背面，不能用來代替原始面號資料；每輪分析仍只允許指派該輪提供給 Gemini 的面。尚未在真實 Gemini 驗證多模態圖片及工具呼叫是否正確。

- 可在同一輪處理最多八個 Gemini 讀取 function calls，按原順序回覆並保留 ID；超限、重複 ID、混合讀取與配色或任一無效查詢會中止本次分析，不套用部分配色。模擬測試驗證多查詢及累積限額；真實 Gemini function calling 尚未驗證。

## Gemini 指揮切件原型

Canvas 有獨立「讓 Gemini 指揮切件及準備 ZIP」按鈕，將要求、模型包圍盒、面數、現有設定、後續切件／ZIP 大小摘要送往 Gemini；不發送 ZIP 或完整頂點。模型可依序呼叫 `configure_cut`、`split_model`、`prepare_export`、`finish`，只有固定的資料命令，不執行產生的程式；工具驗證設定、次序及結果。由 Canvas 顯示本地準備的下載連結及實際狀態，AI 的文字摘要不代表執行成功。更改設定、配色或連線會撤銷舊連結。只支援每次各設定／切件／打包一次，最多 8 輪；不等於一般任意工具代理或自動修改切平面。Chromium 模擬測試已驗證燕尾榫切件、帶原有配色的 3MF、擺位 ZIP、錯誤尺寸／次序及多呼叫拒絕；真實 Gemini Canvas、注入、工具遵循和角色模型仍未驗證。

## 一鍵流程

一鍵按鈕用同一份自然語言要求，將最多 100,000 面按三角面中心的空間順序、每批最多 500 面向 Gemini 發送原始全局面號、頂點及取樣圖（空間順序只用於分批，不是語意判斷；面號可能不連續）；每批獨立對話，所有批次成功、合併及驗證後才一次取代原配色，再自動進行獨立對話的受限切件指揮及本地 ZIP 準備。整批不能確定時 Gemini 可跳過該批，面維持原色；如果所有批次都沒指派任何面則不套用。每批亦收到三張以紅色標記本批三角面投影位置的全模型抽樣圖（紅色並非模型配色；遮擋面亦投影，可能重疊，並非精確可見性），協助定位；每批會收到之前批次的部位／顏色清單，要求沿用相同部位標籤和色碼；若同一標籤（忽略首尾空格及大小寫）出現不同色碼則停止，保留原配色。不同標籤是否代表同一部位仍由 Gemini 判斷，不能保證正確。可能需要 200 次以上請求，會消耗時間及服務額度。分析期間可按停止，取消目前 Gemini 請求、停止後續批次並保留原配色和 ZIP（已發出請求仍可能計費）；套用請求一旦發出則不可安全取消。任一批次失敗均不套用已收集的建議。配色階段可能只識別／指派部分面，一鍵結果顯示本次指派及維持原色的面數；更改要求或另行操作時清除舊的一鍵狀態，仍必須核對預覽；切件階段只收到配色標籤、顏色及數量摘要，未傳 ZIP。某一階段失敗、工具中斷或會話更換即停止後續步驟；若切件階段失敗，已套用的配色保留，不假稱 ZIP 已準備。下載連結需要用戶點擊，無逐次確認。Chromium 模擬已驗證 2,048 面分五批、跨批合併及中途失敗不套用，以及一鍵彩色 3MF／燕尾榫 ZIP、配色錯誤不啟動切件、切件錯誤保留配色、AI 提前結束不冒認 ZIP，以及連線中斷不繼續；真實 Gemini、完整人物配色及實印仍未驗證。

## 連續面號指派

Gemini 可選用 `set_face_color_ranges`，為每種顏色明確提供一組 `start`（由零開始）及 `count`，作為壓縮的面號清單；工具會逐個展開，驗證每面已在**當次**分析讀取、範圍不重複／越界、指派總數不超過 10,000。只有全部通過才交給既有面配色 API；其他限制仍不變。連續面號不保證屬同一部位，應由 Gemini 判斷，工具不代替語意識別。模擬測試已驗證兩批讀取、600 面的範圍上色、未讀／重疊／越界及混合指令拒絕並保留既有配色；真實 Gemini 行為未驗證。

- 大型稀疏空間盒查詢現在每次最多掃描 20,000 個來源面，以 `scanned`、`scanLimit` 和 `nextOffset` 回報進度，避免單次查詢掃完整個模型。Chromium 模擬驗證 32,768 面網格空頁分段及邊界不漏面；這會增加稀疏查詢所需輪次，仍受每次分析 24 輪／10,000 個回傳面限制。
