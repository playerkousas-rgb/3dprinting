# ColorCut 本機 MCP（測試版）

這是 Node.js **stdio** MCP server，不是網頁或公開 API；模型在執行 server 的電腦本機讀取及處理，不會自動上傳。需要 Node.js ≥20.19，並先在本 repo 執行 `npm ci`。在支援 MCP 的本機客戶端設定：

- command：`node`
- args：此 repo 的絕對路徑 + `/mcp/server.js`
- env：`COLORCUT_ROOT` 設為准許輸入／輸出的本機資料夾絕對路徑（如未設定，使用 server 的工作目錄）。

提供 `split_stl`：`input`／`output` 為 root 內相對路徑（`.stl`／`.zip`），`target`、`maxEdge` 以 mm 計，`clearance` 預設 0.4 mm，`jointType` 可設 `pins`（預設）、`integrated` 或 `dovetail`；`autoOrient:true` 可按候選底面旋轉匯出，預設 false。公母榫的多軸或同格多件不檢查裝配路徑，可能無法組裝；燕尾榫只支援完整實心長方體單軸兩件，且開放式滑軌沒有鎖止。兩者均屬實驗性，須先測印。自動擺位只是啟發式，須在 slicer 檢查。超過 50 MiB 的 STL 須明確設 `allowLarge: true`。輸出父資料夾須已存在，ZIP 已存在時拒絕覆蓋。回傳路徑、件數、獨立銷數、接合數、接合方式、擺位選項及是否檢查裝配路徑，不回傳模型檔案本身。**使用前應由用戶確認讀取和輸出位置**；工具會在磁碟建立檔案。

路徑正規化及符號連結檢查可防一般越界，並非用來對抗惡意本機用戶競爭更改檔案的操作系統 sandbox；請只用可信任的目錄及 MCP 客戶端。server 只有單個工作、無 HTTP／網絡傳輸、亦未實作 MCP 取消：大型計算可佔用記憶體並阻塞至完成，需終止進程才能中止。STL 限封閉實心、格仔最多 125 個，薄壁或小切面可能拒絕；不提供語意分色、3MF 匯入或 AI。插銷強度及實物裝配未保證。

`node --test test/mcp.test.js` 透過真正 stdio MCP client 測試列工具、切 8 件 ZIP、兩種實驗性接合及擺位 ZIP、拒絕不支援模型、參數錯誤、禁止覆蓋、相對路徑及符號連結越界；並非真實 Agent／Gemini Canvas 整合測試。
