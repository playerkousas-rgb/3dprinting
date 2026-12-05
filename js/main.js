import '../css/style.css';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createArchive} from './exporter.js';
import {ColorCutEngine} from './api.js';
import {createCanvasBridge,requestedParentOrigin} from './canvas-bridge.js';

// Only an explicit build-time opt-in opens a test deployment. Production defaults to the entry gate.
if(import.meta.env.PROD) {
  if(typeof window.initStoreGate !== 'function') { document.body.textContent='入口檢查未能載入，請重新整理或稍後再試。 / Entry check failed. Please reload.'; throw new Error('Entry gate unavailable'); }
  window.initStoreGate({appKey:'colorcut',mode:import.meta.env.VITE_GATE_MODE === 'open' ? 'open' : 'entry-gate',portalIds:['appstore','library'],silentPortalIds:['library']});
}
const $=id=>document.getElementById(id);
if(import.meta.env.PROD && import.meta.env.VITE_GATE_MODE === 'open') document.getElementById('test-mode').hidden=false;
const supportSlug=import.meta.env.VITE_STORE_SLUG;
if(supportSlug && /^[a-z0-9][a-z0-9-]{0,79}$/.test(supportSlug) && window.ScoutStoreGate) { const link=document.getElementById('like');link.href=window.ScoutStoreGate.getAppStoreUrl(supportSlug);link.hidden=false; }
const en={toolEyebrow:'CHOOSE YOUR WORKFLOW',toolHeading:'What would you like to do?',toolIntro:'Choose a task, then load a model. You can still change joints and colors later.',toolLocal:'Processed on your device · no sign-in',toolRecommended:'POPULAR',toolAuto:'Automatically split a large model',toolAutoDesc:'Split to fit your printer, with separate pins by default.',toolSimple:'STRAIGHT CUTS',toolPlain:'Split without connectors',toolPlainDesc:'Split to fit your printer, without pin holes.',toolExperimental:'EXPERIMENTAL',toolPuzzle:'Terrain / relief puzzle',toolPuzzleDesc:'Cut vertically through the model with puzzle-shaped edges.',toolOptional:'OPTIONAL',toolPaint:'Paint a model',toolPaintDesc:'Paint with a brush or flat selection, then split and export 3MF.',toolChoose:'Choose →',toolNote:'Straight grid cuts fit the printer size but do not recognize model parts and can create small fragments. Test joints and puzzle fit first.',testMode:'Test deployment: the entry gate is temporarily disabled.',report:'Report an issue',like:'Like / Save ↗',eyebrow:'3D PRINTING WORKSPACE',title:'Big models, made printable.',subtitle:'Set your dimensions, split the model, and assemble with pins.',private:'Your model stays on your device',privateDesc:'Your STL is never uploaded',settings:'Cut settings',choose:'Choose an STL or 3MF file',filehint:'STL or supported 3MF · large files depend on device memory',target:'Target longest edge',targetHint:'The longest edge scales to this value (default 600 mm)',edge:'Printer maximum edge',edgeHint:'Every part must fit in X, Y and Z',clearance:'Pin diameter clearance',clearanceHint:'Round joints: diameter difference; dovetail: extra slot width; puzzle: nominal seam gap (0–1 mm). Test print first.',paintTitle:'Optional surface colors',paintHint:'Optional. Turn on and click the model: Use a connected-surface brush or select nearly flat triangles; not semantic parts. Limit: 200,000 triangles. Colored output uses 3MF.',paintTool:'Paint tool',paintBrush:'Surface brush',paintFlat:'Connected flat surface',paintRadius:'Brush size (% of longest edge)',paintColor:'Color',paintMode:'Click to color surfaces',paintReset:'Restore original colors',jointType:'Joint type',jointNone:'No connectors (straight cuts)',jointPuzzle:'Vertical jigsaw cuts (experimental)',puzzleMinHeight:'Minimum Z height for puzzle',puzzleHint:'Vertical cuts through the model; if Z is too tall, horizontal layers need separate fixing. Test fit.',jointPins:'Separate pins (default)',jointIntegrated:'Integrated round pegs (experimental)',jointDovetail:'Sliding dovetail (experimental: cuboid, two parts only)',jointTypeHint:'Multi-axis or multi-component peg insertion paths are unchecked and may not assemble. Dovetail requires a solid cuboid split in two. Test print first.',joint:'Joint locations',jointHint:'Round joints use two to four connectors when possible; one may rotate and needs glue. Test print first.',cut:'Split model →',cancel:'Cancel processing',initial:'Choose a closed STL or supported 3MF model to begin.',bridgeTitle:'Canvas connection request',bridgeInfo:'Choosing an STL on this embedded page shares the model and results with the origin below, which may send them to Gemini. Select a file only if you trust this origin.',bridgeOrigin:'Requesting origin:',bridgeConnect:'Reconnect and share selected model',bridgeDisconnect:'Disconnect',autoOrient:'Orient exports using candidate bases (optional)',autoOrientHint:'Uses axis-aligned faces and solid centroids only; preview is unchanged. Check support and stability in your slicer.',explodeLabel:'Assembled ↔ exploded view',explodeHint:'Preview only; exported files are unchanged.',preview:'Model preview',previewHint:'Drag to rotate · scroll to zoom',waiting:'Waiting for model',empty:'Your model will appear here',emptyHint:'Upload an STL and set the dimensions',parts:'Parts',pins:'Separate pins',download:'Download ZIP ↓',notice:'Closed STL and basic single-object 3MF with flat face colors are supported. Unsupported paint or textures are rejected. Supported 3MF titles and authors are copied to every 3MF part; review before sharing. New cut faces are gray; test print before assembly.',footer:'Automatic splitting and assembly · beta',reportTitle:'Report to the administrator',reportInfo:'Your report is sent to Scout Admin. Do not include passwords or sensitive data; your STL is not attached.',reportSubject:'Issue title',reportDetails:'Details',send:'Send report'};
const zh=Object.fromEntries([...document.querySelectorAll('[data-i18n]')].map(el=>[el.dataset.i18n,el.innerHTML]));let language='zh';
$('lang').onclick=()=>{language=language==='zh'?'en':'zh';document.documentElement.lang=language==='zh'?'zh-Hant':'en';$('lang').textContent=language==='zh'?'English':'中文';for(const el of document.querySelectorAll('[data-i18n]')) {if(el.id==='filename' && $('file').files.length) continue;el.innerHTML=(language==='zh'?zh:en)[el.dataset.i18n]||el.innerHTML;}};
const tr=(a,b)=>language==='zh'?a:b;
const errorTranslations={
  '目標尺寸必須介乎 0 至 5000 mm。':'Target size must be between 0 and 5000 mm.',
  'STL 超過 20 萬個三角面，請先簡化模型。':'The STL exceeds 200,000 triangles. Simplify it first.',
  'STL 尺寸無效。':'The STL dimensions are invalid.',
  'STL 必須係封閉、方向正確、無破面的實心模型；請先修復 STL。':'The STL must be a closed solid with correctly oriented faces. Repair it first.',
  'STL 唔係有效的封閉實心模型。':'The STL is not a valid closed solid.',
  '打印機最大邊長必須介乎 30 至 5000 mm。':'Printer edge must be between 30 and 5000 mm.',
  '格仔超過 125 格，請增加打印機尺寸或縮小模型。':'The grid exceeds 125 cells. Increase the printer size or scale down the model.',
  '切件包含互不連接的實體，暫不能安全匯出；請先修整模型。':'A part contains disconnected solids. Repair the model before exporting.',
  '有切口放唔落安全的插銷窿，已停止匯出。請調整尺寸或改用不加接合件；薄壁及細小切面可能無法安全開孔。':'No safe pin hole fits on a cut face. Adjust dimensions or use no connectors.',
  '未能選取模型表面。':'Could not select the model surface.',
  '手動選色暫限 20 萬個三角面；仍可不選色直接切件。':'Manual coloring is limited to 200,000 triangles; you can still split without coloring.',
  '顏色格式無效。':'Invalid color.',
  '公母榫暫只支援單一切分方向，請改用分離式插銷或調整尺寸。':'Integrated pegs currently support splits along one axis only; use separate pins or adjust the dimensions.',
  '接合後零件在組裝位置互相穿插，已停止匯出。請改用分離式插銷或調整尺寸。':'Parts overlap in the assembled position; export stopped. Use separate pins or adjust the dimensions.',
  '公母榫暫不支援同一格有多件，請改用分離式插銷。':'Integrated pegs currently do not support multiple pieces in one grid cell. Use separate pins.',
  '公母榫的直線插入路徑受阻，已停止匯出。請改用分離式插銷或調整尺寸。':'The straight insertion path is blocked; export stopped. Use separate pins or adjust the dimensions.',
  '燕尾榫暫只支援長方體沿一個方向切成兩件，請改用插銷。':'Dovetails require a cuboid split in two along one axis; use pins instead.',
  '燕尾榫尺寸不足或超過打印機範圍，請改用插銷或調整尺寸。':'Dovetail dimensions do not fit; use pins or adjust dimensions.',
  '燕尾榫暫只支援完整實心長方體，請改用插銷。':'Dovetails currently require a complete solid cuboid; use pins instead.',
  '燕尾榫令切件分開，已停止匯出。':'The dovetail disconnected a part; export stopped.',
  '燕尾榫滑入路徑受阻，已停止匯出。':'The dovetail slide path is blocked; export stopped.',
  '接合方式或公差無效。':'Invalid joint type or clearance.',
  '接合後零件超出打印機尺寸，已停止匯出。':'A joint makes a part exceed the printer size; export stopped.',
  '無法計算切件重心。':'Could not calculate the part centroid.',
  '拼圖最小高度無效。':'Invalid puzzle minimum height.',
  '模型 Z 高度低於設定的拼圖最小高度。':'The model Z height is below the puzzle minimum.',
  '拼圖模式不切 Z 軸；模型高度超過打印機尺寸。':'Puzzle mode does not split Z; model height exceeds printer size.',
  '拼圖零件超出打印機尺寸。':'A puzzle piece exceeds printer size.',
  'STL 無有效三角面。':'The STL has no valid triangles.',
  '模型切件後沒有可匯出的實體。':'No solid parts remain after splitting.',
  '插銷窿令切件分開，已停止匯出。請調整尺寸或先修整模型。':'Pin holes disconnected a part. Adjust dimensions or repair the model.',
  '有切件未能找到可連接的切口，已停止匯出。請先檢查模型是否有分離的實體，或調整尺寸再試。':'Some parts have no connected joint. Check for disconnected solids or adjust the dimensions.',
  '檔案是空的。':'The file is empty.',
  '此 3MF 包含暫未支援的物件、貼圖或切片器塗色資料；為免遺失顏色，已停止處理。':'This 3MF contains unsupported objects, textures or slicer paint; processing stopped to prevent color loss.',
  '3MF 解壓後資料過大或格式無效，已停止處理。':'The unpacked 3MF is too large or invalid; processing stopped.',
  '3MF 顏色資料與切件不符，已停止匯出。':'The 3MF color data no longer matches the split faces; export stopped.'
};
const message=e=>language==='en' ? (errorTranslations[e.message] || e.message || 'Operation failed.') : (e.message || '操作失敗。');
let canvasBridge=null, bridgeLoading=false, remotePreview=false,selectedTool='auto',pendingPaint=false;
let geometry=null, parts=[], joints=[], pinCount=0, cutClearance=0.4, cutJointType='pins', cutInsertionChecked=false, cutFallbackUsed=false, worker=null, selectedFile=null, sourceVisualColors=null, paintMode=false;
const viewport=$('viewport'), scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(38,1,.1,20000);camera.position.set(700,550,800);
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0xffffff,0);viewport.appendChild(renderer.domElement);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;
scene.add(new THREE.HemisphereLight(0xffffff,0xa4b8a7,2));const light=new THREE.DirectionalLight(0xffffff,2.3);light.position.set(1,2,3);scene.add(light);
const group=new THREE.Group();scene.add(group);const colors=[0x479876,0xe6ae60,0x7aa2c5,0xd97e72,0x8c94bb,0xb6bd73,0x78b9a8];
function clearPreview(){for(const child of [...group.children]){group.remove(child);child.geometry.dispose();child.material.dispose();}}
function frameBox(box){const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());const d=Math.max(size.x,size.y,size.z,1);controls.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(d*1.4,d*1.1,d*1.7));camera.near=d/1000;camera.far=d*100;camera.updateProjectionMatrix();controls.update();}
function frame(geo){geo.computeBoundingBox();frameBox(geo.boundingBox);}
function show(g,color,faceColors=null){
  if(faceColors){const visual=g.index?g.toNonIndexed():g.clone();g.dispose();const values=new Float32Array(faceColors.length*9),c=new THREE.Color();faceColors.forEach((hex,i)=>{c.set(hex);for(let j=0;j<3;j++)values.set([c.r,c.g,c.b],i*9+j*3);});visual.setAttribute('color',new THREE.BufferAttribute(values,3));g=visual;}
  const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:faceColors?0xffffff:color,vertexColors:!!faceColors,roughness:.8,metalness:0,side:THREE.DoubleSide}));group.add(mesh);return mesh;
}
function resize(){const w=viewport.clientWidth,h=viewport.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}new ResizeObserver(resize).observe(viewport);resize();function render(){requestAnimationFrame(render);controls.update();renderer.render(scene,camera);}render();
function clearParts(){remotePreview=false;$('explode').value='0';$('explode').disabled=true;for(const child of group.children)child.position.set(0,0,0);for(const p of parts)p.geometry.dispose();parts=[];joints=[];pinCount=0;$('download').disabled=true;$('part-count').textContent='—';$('pin-count').textContent='—';}
function resetWorker(){if(worker)worker.terminate();worker=null;}
function busy(value){if(!canvasBridge)$('bridge-connect').disabled=value||!geometry||bridgeLoading;$('cancel').hidden=!value;const controlled=value||!!canvasBridge;$('cut').disabled=controlled||!geometry;$('target').disabled=controlled;$('edge').disabled=controlled;$('clearance').disabled=controlled;$('joint-type').disabled=controlled;$('puzzle-min-height').disabled=controlled;$('auto-orient').disabled=controlled;$('explode').disabled=value||(!parts.length&&!remotePreview);for(const id of ['paint-mode','paint-reset','paint-color','paint-tool','paint-radius'])$(id).disabled=controlled||!geometry;for(const card of document.querySelectorAll('.tool-card'))card.disabled=controlled;}
function startWorker(){
  resetWorker();worker=new Worker(new URL('./cut-worker.js',import.meta.url),{type:'module'});
  worker.onmessage=({data})=>{
    if(data.type==='loaded'){
      geometry?.dispose();geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(data.positions,3));geometry.computeVertexNormals();
      sourceVisualColors=data.colors;paintMode=false;$('paint-mode').setAttribute('aria-pressed','false');clearPreview();show(geometry.clone(),0x6da88c,sourceVisualColors);frame(geometry);$('empty').hidden=true;busy(false);$('badge').textContent=tr('已載入','Loaded');
      $('status').textContent=tr(`模型已載入：${Math.round(data.triangles).toLocaleString()} 個三角面。大型模型可能較慢或受記憶體限制。`,`Loaded ${Math.round(data.triangles).toLocaleString()} triangles. Large models may be slow or exceed available memory.`);
      if(pendingPaint&&!canvasOrigin){pendingPaint=false;$('paint-mode').click();}
      if(canvasOrigin && selectedFile && /\.stl$/i.test(selectedFile.name) && !canvasBridge)$('bridge-connect').click();
    }else if(data.type==='painted'){
      sourceVisualColors=data.colors;clearParts();clearPreview();show(geometry.clone(),0x6da88c,sourceVisualColors);busy(false);$('badge').textContent=tr('已載入','Loaded');$('status').textContent=data.reset?tr('已還原原色。','Original colors restored.'):tr(`已上色 ${data.faces} 個三角面；可繼續選色或切件。`,`Colored ${data.faces} triangles. Continue or split the model.`);
    }else if(data.type==='progress'){
      const label=data.stage==='split'?tr('正在切件','Splitting'):data.stage==='retry'?tr('嘗試其他切口位置','Trying alternative cut locations'):tr('正在檢查接合位','Checking joint locations');$('status').textContent=`${label} ${data.current} / ${data.total}`;
    }else if(data.type==='cut'){
      parts=data.parts.map(p=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p.positions,3));g.setIndex(new THREE.BufferAttribute(p.index,1));g.computeVertexNormals();return {idx:p.idx,component:p.component,centroid:p.centroid,placement:p.placement,geometry:g,colors:p.colors,metadata:p.metadata,objectInfo:p.objectInfo};});
      joints=data.joints;pinCount=data.jointCount;cutInsertionChecked=data.insertionChecked===true;cutFallbackUsed=data.fallbackUsed===true;paintMode=false;$('paint-mode').setAttribute('aria-pressed','false');clearPreview();parts.forEach((p,i)=>show(p.geometry.clone(),colors[i%colors.length],p.colors));
      if(group.children.length){const all=new THREE.Box3().setFromObject(group);frameBox(all);}
      $('explode').value='0';$('part-count').textContent=parts.length;$('pin-count').textContent=pinCount;$('badge').textContent=tr('切件完成','Split complete');$('download').disabled=false;busy(false);
      const singlePin=['pins','integrated'].includes(data.jointType)&&data.joints.some(j=>j.centers.length===1);$('status').textContent=data.jointType==='integrated'&&!cutInsertionChecked?tr('已完成公母榫切件；多方向或同格多件的插入路徑未驗證，可能無法裝配，請先檢查及測印。','Integrated joints generated; insertion path for multi-axis or multi-component cuts is unchecked and may not assemble. Inspect and test print first.'):singlePin?tr('計算完成：部分接合位只有一個圓形接合件，可能旋轉或較弱，請加膠固定並先測印。','Some joints have only one round connector and may rotate or be weak; glue and test print first.'):data.jointType==='puzzle'&&data.puzzleUnverified?tr('計算完成：部分拼圖接縫未找到兩側材料，可能不能互扣；請檢查預覽及自行固定。','Some puzzle seams have no material on both sides and may not interlock. Inspect and secure as needed.'):tr('計算完成。請先檢查預覽並測試打印。','Calculation complete. Inspect the preview and test print first.');if(data.fallbackUsed)$('status').textContent+=tr(' 已自動嘗試其他切口位置；請特別檢查碎件及裝配。',' Alternative cut positions were tried automatically; inspect for fragments and assembly.');
    }else if(data.type==='error'){busy(false);$('status').textContent=message(new Error(data.message));$('badge').textContent=tr('未完成','Not completed');}
  };
  worker.onerror=()=>{resetWorker();busy(false);$('cut').disabled=true;$('status').textContent=tr('背景處理失敗，可能記憶體不足。請重新選擇模型或使用較有記憶體的裝置。','Background processing failed, possibly due to insufficient memory. Reopen the model or use a device with more memory.');};
}
$('file').onchange=()=>{
  if(canvasBridge)canvasBridge.close();resetWorker();clearParts();clearPreview();geometry?.dispose();geometry=null;sourceVisualColors=null;paintMode=false;$('paint-mode').setAttribute('aria-pressed','false');selectedFile=$('file').files[0];if(!selectedFile){busy(false);return;}
  $('filename').textContent=selectedFile.name;$('empty').hidden=false;
  if(!/\.(stl|3mf)$/i.test(selectedFile.name)||selectedFile.size===0){busy(false);$('status').textContent=tr('請選擇非空的 STL 或 3MF 檔案。','Choose a non-empty STL or 3MF file.');return;}
  if(selectedFile.size>50*1024*1024&&!window.confirm(tr('這是大型檔案，處理時間較長並可能耗盡裝置記憶體。繼續嗎？','This large file may take a long time and exhaust device memory. Continue?'))){busy(false);$('status').textContent=tr('已取消載入。','Loading cancelled.');return;}
  startWorker();busy(true);$('status').textContent=tr('正在背景載入模型；大型檔案可能需要較長時間。','Loading in the background; large files may take time.');worker.postMessage({type:'load',file:selectedFile});
};
$('explode').oninput=()=>{
  if(!remotePreview&&(!parts.length||group.children.length!==parts.length))return;
  if(!group.children.length)return;
  // Preview meshes remain in source coordinates; only object transforms change.
  for(const child of group.children)child.position.set(0,0,0);
  const all=new THREE.Box3().setFromObject(group),center=all.getCenter(new THREE.Vector3()),extent=all.getSize(new THREE.Vector3());
  const distance=Math.max(extent.x,extent.y,extent.z)*0.35*Number($('explode').value)/100;
  for(const child of group.children){child.geometry.computeBoundingBox();const direction=child.geometry.boundingBox.getCenter(new THREE.Vector3()).sub(center);if(direction.lengthSq()>1e-12)child.position.copy(direction.normalize().multiplyScalar(distance));}
};
$('paint-mode').onclick=()=>{if(!geometry||!worker)return;paintMode=!paintMode;$('paint-mode').setAttribute('aria-pressed',String(paintMode));if(paintMode)markTool('paint');else markTool({pins:'auto',none:'plain',puzzle:'puzzle'}[$('joint-type').value]||null);if(paintMode){clearParts();clearPreview();show(geometry.clone(),0x6da88c,sourceVisualColors);frame(geometry);$('badge').textContent=tr('已載入','Loaded');$('status').textContent=tr('點擊模型上色；可選曲面筆刷或平面模式，拖曳可旋轉。','Click to paint with a brush or select a flat region; drag to rotate.');}};
$('paint-reset').onclick=()=>{if(!worker||!geometry)return;busy(true);worker.postMessage({type:'reset-paint'});};
let pointerStart=null;
renderer.domElement.addEventListener('pointerdown',e=>{pointerStart=[e.clientX,e.clientY];});
renderer.domElement.addEventListener('pointerup',e=>{
  if(!paintMode||!pointerStart||!geometry||!worker||$('paint-mode').disabled||Math.hypot(e.clientX-pointerStart[0],e.clientY-pointerStart[1])>4)return;
  const rect=renderer.domElement.getBoundingClientRect(),pointer=new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),ray=new THREE.Raycaster();
  ray.setFromCamera(pointer,camera);const hit=ray.intersectObjects(group.children)[0];
  if(hit&&Number.isInteger(hit.faceIndex)){busy(true);$('status').textContent=tr('正在選取相連平面…','Selecting connected flat faces…');const mode=$('paint-tool').value,box=geometry.boundingBox||geometry.computeBoundingBox()||geometry.boundingBox,size=box.getSize(new THREE.Vector3()),percentage=Number($('paint-radius').value);if(mode==='brush'&&(!Number.isFinite(percentage)||percentage<1||percentage>50)){busy(false);$('status').textContent=tr('筆刷大小必須介乎 1 至 50%。','Brush size must be 1–50%.');return;}worker.postMessage({type:'paint',face:hit.faceIndex,color:$('paint-color').value,mode,point:hit.point.toArray(),radius:Math.max(size.x,size.y,size.z)*percentage/100});}
});
$('cancel').onclick=()=>{if(canvasBridge)canvasBridge.close();resetWorker();clearParts();geometry?.dispose();geometry=null;clearPreview();$('empty').hidden=false;$('file').value='';$('filename').textContent=tr('選擇 STL 或 3MF 檔案','Choose an STL or 3MF file');busy(false);$('status').textContent=tr('已取消，請重新選擇模型。','Cancelled. Choose the model again.');};
for(const id of ['edge','target','clearance','joint-type','puzzle-min-height']) $(id).addEventListener('input',()=>{if(parts.length){clearParts();$('status').textContent=tr('設定已更改，請重新切件。','Settings changed. Split the model again.');}});
function markTool(tool){selectedTool=tool;for(const card of document.querySelectorAll('.tool-card'))card.setAttribute('aria-pressed',String(card.dataset.tool===tool));}
for(const card of document.querySelectorAll('.tool-card'))card.addEventListener('click',()=>{
  const tool=card.dataset.tool;markTool(tool);pendingPaint=tool==='paint'&&!geometry;
  if(tool==='paint'){
    if(geometry&&!paintMode)$('paint-mode').click();
    if(!geometry)$('status').textContent=tr('請先選擇模型，載入後會開啟上色。','Choose a model first; painting will start after it loads.');
  }else{
    if(paintMode){paintMode=false;$('paint-mode').setAttribute('aria-pressed','false');}
    const target={auto:'pins',plain:'none',puzzle:'puzzle'}[tool];
    if(target&&$('joint-type').value!==target){$('joint-type').value=target;$('joint-type').dispatchEvent(new Event('input',{bubbles:true}));$('joint-type').dispatchEvent(new Event('change',{bubbles:true}));}
  }
  (geometry&&tool==='paint'?$('paint-tools'):$('workspace')).scrollIntoView({block:'start'});
});
$('joint-type').addEventListener('change',()=>{$('puzzle-height-label').hidden=$('joint-type').value!=='puzzle';if(selectedTool!=='paint'){const tool={pins:'auto',none:'plain',puzzle:'puzzle'}[$('joint-type').value]||null;markTool(tool);}});
$('cut').onclick=()=>{if(!geometry||!worker)return;const raw=$('clearance').value, clearance=Number(raw);if(raw.trim()===''||!Number.isFinite(clearance)||clearance<0||clearance>1){clearParts();$('status').textContent=tr('插銷直徑公差必須介乎 0 至 1 mm。','Pin diameter clearance must be between 0 and 1 mm.');return;}cutClearance=clearance;cutJointType=$('joint-type').value;clearParts();busy(true);$('status').textContent=tr('正在背景計算切件及接合位，可以取消。','Calculating parts and joints in the background. You can cancel.');worker.postMessage({type:'cut',target:Number($('target').value),edge:Number($('edge').value),jointType:cutJointType,clearance:cutClearance,puzzleMinHeight:Number($('puzzle-min-height').value)});};
$('download').onclick=async()=>{
  if(!parts.length)return;
  // Keep the job stable while ZIP generation yields to the browser.
  $('download').disabled=true;for(const card of document.querySelectorAll('.tool-card'))card.disabled=true;$('file').disabled=true;$('cut').disabled=true;$('target').disabled=true;$('edge').disabled=true;$('clearance').disabled=true;$('joint-type').disabled=true;$('auto-orient').disabled=true;$('explode').disabled=true;for(const id of ['paint-mode','paint-reset','paint-color','paint-tool','paint-radius'])$(id).disabled=true;
  $('status').textContent=tr('正在打包 ZIP，請稍候。','Preparing the ZIP; please wait.');
  try{
    const blob=await createArchive(parts,joints,pinCount,cutClearance,cutJointType,{autoOrient:$('auto-orient').checked,insertionChecked:cutInsertionChecked,fallbackUsed:cutFallbackUsed}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='colorcut-parts.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    $('status').textContent=tr('ZIP 已準備好；請先打印測試件。','ZIP is ready; print a test piece first.');
  }catch(e){$('status').textContent=tr('ZIP 匯出失敗：','ZIP export failed: ')+e.message;}
  finally{$('file').disabled=false;busy(false);$('download').disabled=!parts.length;}
};
$('report-open').onclick=()=>$('report-dialog').showModal();$('report-close').onclick=()=>$('report-dialog').close();$('report-form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);$('report-status').textContent=tr('正在送出…','Sending…');try{await fetch('https://script.google.com/macros/s/AKfycbxj5BDDGgjs559smkK4Z5aYImWYeXbN5af8U1ObON0z9WnsN6QJW4I1XWolhs5kQ_H-UQ/exec',{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain'},body:JSON.stringify({type:'issue',sourceApp:'ColorCut v1.4',title:String(f.get('title')).trim(),desc:String(f.get('desc')).trim(),severity:'中',troopId:'',name:'',contact:''})});$('report-status').textContent=tr('已送出請求；瀏覽器無法確認管理員是否收到。','Request sent; your browser cannot confirm receipt.');}catch{$('report-status').textContent=tr('未能送出，請檢查網絡後重試。','Could not send. Check your connection and retry.');}};

// On an embedded page the displayed origin and sharing notice precede file selection.
const canvasOrigin=window.parent!==window?requestedParentOrigin(location.search):null;
if(canvasOrigin){
  $('canvas-bridge').hidden=false;$('bridge-origin').textContent=canvasOrigin;
  $('bridge-status').textContent=tr('選擇 STL 後自動連線。','Selecting an STL connects automatically.');
  $('bridge-connect').onclick=async()=>{
    if(bridgeLoading||canvasBridge||!selectedFile||!geometry)return;
    if(!/\.stl$/i.test(selectedFile.name)){$('bridge-status').textContent=tr('Canvas 連線暫只支援 STL，請選擇 STL。','Canvas bridge currently supports STL only; choose an STL.');return;}
    const file=selectedFile,engine=new ColorCutEngine();bridgeLoading=true;$('bridge-connect').disabled=true;$('bridge-status').textContent=tr('正在為 Canvas 載入模型…','Loading the model for Canvas…');
    try{
      await engine.loadSTL(file,{allowLarge:file.size>50*1024*1024});
      if(selectedFile!==file||!geometry){engine.dispose();throw new Error('模型已更改，請重新確認。');}
      canvasBridge=createCanvasBridge({api:engine,parent:window.parent,origin:canvasOrigin,session:crypto.randomUUID(),
        onColors:rules=>{
          if(!geometry)return;clearParts();clearPreview();paintMode=false;$('paint-mode').setAttribute('aria-pressed','false');
          const preview=Array(geometry.attributes.position.count/3).fill('#D0D0D0');for(const rule of rules)for(const face of rule.faceIndices)preview[face]=rule.color;
          show(geometry.clone(),0x6da88c,preview);frame(geometry);$('badge').textContent=tr('Canvas 配色預覽','Canvas color preview');
          $('status').textContent=tr('Canvas 配色已顯示；切件及下載請使用 Canvas。','Canvas colors shown; split and download from Canvas.');
        },
        onSplit:(previewParts,result)=>{
          clearParts();clearPreview();paintMode=false;$('paint-mode').setAttribute('aria-pressed','false');
          try{previewParts.forEach((p,i)=>show(p.geometry,colors[i%colors.length],p.colors));}catch(e){for(const p of previewParts)p.geometry.dispose();throw e;}
          remotePreview=true;$('explode').disabled=false;$('part-count').textContent=result.parts.length;$('pin-count').textContent=result.pinCount;
          if(group.children.length){const all=new THREE.Box3().setFromObject(group);frameBox(all);}
          $('badge').textContent=tr('Canvas 切件預覽','Canvas split preview');$('status').textContent=tr('Canvas 切件已顯示；請在 Canvas 下載 ZIP。','Canvas parts shown; download the ZIP from Canvas.');
        },
        onClose:()=>{canvasBridge=null;clearParts();busy(false);if(geometry){clearPreview();show(geometry.clone(),0x6da88c,sourceVisualColors);frame(geometry);$('badge').textContent=tr('已載入','Loaded');}$('bridge-disconnect').hidden=true;$('bridge-connect').hidden=false;$('bridge-connect').disabled=!geometry;$('bridge-status').textContent=tr('連線已中斷。','Connection closed.');}});
      busy(false);$('bridge-connect').hidden=true;$('bridge-disconnect').hidden=false;$('bridge-status').textContent=tr('已連線；模型及結果可由上方來源讀取。','Connected; the origin above can read the model and results.');
    }catch(e){try{engine.dispose();}catch{}$('bridge-status').textContent=tr('連線失敗：','Connection failed: ')+e.message;}
    finally{bridgeLoading=false;if(!canvasBridge){$('bridge-connect').disabled=!geometry;if(selectedFile!==file && geometry && /\.stl$/i.test(selectedFile?.name||''))$('bridge-connect').click();}}
  };
  $('bridge-disconnect').onclick=()=>canvasBridge?.close();
}

// Independent session for Console/Canvas clients. UI state is not modified.
window.ColorCut = new ColorCutEngine();
