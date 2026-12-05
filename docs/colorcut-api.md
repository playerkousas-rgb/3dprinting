# ColorCut 本地 JavaScript API（開發中）

`window.ColorCut` 是獨立 session，不讀取或改變畫面中的模型；不發送模型到網絡。要在程式 API 使用模型，必須明確傳入 `File`／`Blob`。每次只能有一個操作。正式頁仍有入口閘門，API 不是繞過入口的安全邊界。

```js
// 在已載入 app 的 Console；file 是用戶選擇的 STL File 或 Blob。
await ColorCut.loadSTL(file);
ColorCut.setTargetSize(600); // 最長邊，mm
ColorCut.setMaxEdge(180);    // mm
ColorCut.setJointType('pins'); // 預設；亦可選 'none'、'puzzle'、'integrated'、'dovetail'
ColorCut.setPuzzleMinHeight(0); // 拼圖模式最小 Z 高度，毫米
ColorCut.setClearance(0.4);  // 插銷孔與銷的直徑差，mm
const result = await ColorCut.autoCut({onProgress: p => console.log(p.stage, p.current, p.total)});
console.log(result.parts, result.joints, result.pinCount);
const zip = await ColorCut.exportAll({autoOrient:true}); // 可選；預設 false，Blob 由用戶下載
```

- `loadSTL(file, {allowLarge:false})` 只按 STL 解析；超過 50 MiB 必須明確指定 `allowLarge:true` 才處理，仍可能耗盡記憶體；不讀 URL。失敗或取消後需重新載入。
- `getSourceMesh()` 回傳 `{positions: Float32Array, triangleCount}` 的副本，按來源順序每 9 個數字是一個三角面。這包含用戶模型數據，**不可在未經用戶同意下傳給 AI 或其他服務**。
- `setColorRule({faceIndex, color:'#RRGGBB'})` 非語意規則：從來源三角面索引選取相連、近乎共面且原色一致的區域，回傳 `{faceCount}`。20 萬面以上拒絕手動選色；`resetColors()` 還原。變更設定或選色會使舊切件失效。
- `getParts()` 回傳副本 `{parts, joints, pinCount}`；座標為縮放後原模型座標。零件只提供尺寸、格仔、重心、候選底面及顏色狀態，不提供可編輯幾何；用 `exportAll()` 取得實際 ZIP。
- `cancel()` 可終止載入／切件／選色並要求重新載入；ZIP 製作不能中斷。`dispose()` 清理空閒 session。所有操作可能因不支援的模型、薄切面或記憶體等原因失敗。

API 目前提供明確面號分色、平面選色及本地切件，**尚未驗證角色語意識別或完成可處理大型網格的 Canvas 客戶端；初步 iframe bridge 會在告知來源後於用戶選取 STL 時分享模型（見 [Canvas 計劃](gemini-canvas-plan.md)）；另有獨立本地 stdio MCP（見 [MCP 文件](mcp.md)）**。不保證輸出適合實物裝配，必須測印。

## 按來源面直接指揮分色

`getSourceMesh()` 回傳 STL **每個三角面的三個頂點**：第 `i` 面是 `positions[9*i..9*i+8]`，分別為 `(x,y,z)` × 3；索引由 0 開始，座標是載入檔案的原始座標，未套目標尺寸縮放。索引只在目前載入的 STL session 內有效。這讓指揮者可根據完整網格決定哪些面屬帽子、衣服等，再直接指定顏色：

```js
const mesh = ColorCut.getSourceMesh();
// 以下面號只示範 API 格式，並不代表任何真實角色部位。
await ColorCut.setFaceColors([
  {label:'帽子', color:'#FFDD00', faceIndices:[0,1]},
  {label:'衣服', color:'#0044FF', faceIndices:[4,5]}
]);
console.log(ColorCut.getColorRules());
await ColorCut.autoCut();
const zip = await ColorCut.exportAll();
```

`setFaceColors` 是**整套替換**：先以原檔顏色（STL 為灰色）為基礎，再一次套用各規則；未列出的面維持原色。最多 1000 組、每次共 100 萬個面指派；索引必須存在且不可重複，格式或任一索引錯誤時整批拒絕、保留舊配色和切件。`getColorRules()` 回傳副本；`resetColors()` 還原原色。如果先用 `setColorRule` 手動選平面，原本的整套指派紀錄會變為 `null`；再呼叫 `setFaceColors` 會從原色重新開始。切件後來源面顏色會透過 face ID 傳到 3MF；新切面與孔口為灰色。規則標籤只作記錄，不會自動推斷帽子或相似部位。

經授權的 Canvas bridge 可用 `source` 取得網格、`face-colors`（`rules` 同上）直接下達指派、`color-rules` 查詢、`configure` 設尺寸、`split` 切件及 `export` 取 ZIP。橋接只執行經驗證的資料命令，不會執行 AI 產生的程式碼。已有受控的 function calling 原型，仍未驗證真實 Gemini 理解用戶指令／辨識三角面，需避免將網格數據在未告知用戶下發給外部服務。Canvas 可分批讀面，但單次分析有限額，未讀到的面不會上色；大量三角面仍可能超過模型上下文，需進一步設計；僅有 API 不證明 Gemini 能準確辨認任意 STL。

`setJointType("integrated")` 可支援多軸及同格多件；公榫直徑 8 mm 減公差、突出 7.6 mm，母孔直徑 8 mm、深 8 mm，檢查尺寸及組裝位置碰撞。只有單軸且每格一件檢查指定理想直線插入；其他情況 `getParts().insertionChecked` 為 false、裝配路徑未驗證，可能無法組裝，必須檢查及測印。`pinCount` 只計獨立插銷。

`exportAll({autoOrient:true})` 依候選底面旋轉匯出（無候選面保留原方向），不修改 session 幾何或預覽；`transforms.json` 記錄每件的 column-major 旋轉矩陣與旋轉後最小座標，還原公式為 `original = inverse(rotationColumnMajor) * (exported + rotatedMin)`，以 mm 計並受浮點誤差影響。Canvas bridge `export` 可選 boolean `autoOrient`。候選底面僅為軸向實心重心啟發式，非穩定或可打印保證。MCP 亦可選擇旋轉擺位。

`setJointType("dovetail")` 僅允許完整實心長方體沿單一軸切兩件，其他維度至少 25 mm 且含榫零件須符合上限。其槽寬額外增加 clearance，深度額外增加 clearance/2；滑動方向為 `joints[].slideAxis` 的正方向移入。會檢查理想位置及滑動掃掠，開放式滑軌無鎖止，未驗證強度、打印支撐及實際裝配。Canvas bridge 的 `configure` 亦可設定 `dovetail`；MCP 亦可選擇此榫型，受相同限制。

## 無接合件與垂直拼圖

`setJointType("none")` 不開孔，直接切件。`setJointType("puzzle")` 按 XY 邊界垂直切穿模型，無需底板；`setPuzzleMinHeight(mm)` 設定輸入縮放後的最低 Z 高度，預設 0。現有 clearance 控制拼圖輪廓間名義切縫：各側向內偏移一半；Z 超過打印機尺寸會水平分層，層與層須自行固定。不規則模型不保證所有位置形成互扣或可按順序組裝；請先檢查及測印。Canvas bridge 和 MCP 暫未新增這兩個選項。

## 模型座標與指定切割平面（開發中）

`getModelInfo()` 提供來源 `sourceBounds`、三角面總數、`scale`、縮放後 `scaledSize`、目標及打印機尺寸。切件座標是毫米，對應公式為 `scaled = (source - sourceBounds.min) * scale`。面索引仍使用來源三角面順序；重新載入模型後不得沿用。切割後的新三角面沒有相同的來源面索引。模型資訊及網格包含用戶資料；只可在用戶同意後分享。

`setCutPlanes([[x1,x2],[y1],[z1]])` 可指定各軸貫穿全模型的平面，值是上述縮放座標（非來源座標），並非局部或斜向切割。每軸位置須遞增、落在模型內，每一格須符合打印機尺寸，最多 125 格；公母榫另預留突出部分。指定的平面與拼圖／燕尾模式不能同時使用。`setCutPlanes(null)` 恢復預設；重新載入或更改目標尺寸會清除指定平面。結果的 `usedCutPlanes`、`joints` 是縮放座標。指定平面不等於 AI 已接入，亦不能指定接合位；Canvas bridge 新增 `model-info` 和 `cut-planes` 命令，沿用相同的來源、session 和用戶同意限制。

預設插銷及公母榫切面找不到安全位置時，會最多試六個鄰近的全模型平面，再執行原有尺寸、接合和連通檢查；只有檢查成功才輸出。`fallbackUsed` 表示曾採用替代切口。這只是有限次幾何重試，不是智能辨認模型、最少件數規劃或裝配保證；可能仍失敗、產生碎件或不能組裝，尤其多方向公母榫。請檢查及先測印。
