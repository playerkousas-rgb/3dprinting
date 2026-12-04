import '../css/style.css';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {STLLoader} from 'three/addons/loaders/STLLoader.js';
import {STLExporter} from 'three/addons/exporters/STLExporter.js';
import JSZip from 'jszip';
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import {solidFromGeometry,cutModel,toGeometry} from './geometry.js';

// Only an explicit build-time opt-in opens a test deployment. Production defaults to the entry gate.
if(import.meta.env.PROD) {
  if(typeof window.initStoreGate !== 'function') { document.body.textContent='入口檢查未能載入，請重新整理或稍後再試。 / Entry check failed. Please reload.'; throw new Error('Entry gate unavailable'); }
  window.initStoreGate({appKey:'colorcut',mode:import.meta.env.VITE_GATE_MODE === 'open' ? 'open' : 'entry-gate',portalIds:['appstore','library'],silentPortalIds:['library']});
}
const $=id=>document.getElementById(id);
if(import.meta.env.PROD && import.meta.env.VITE_GATE_MODE === 'open') document.getElementById('test-mode').hidden=false;
const supportSlug=import.meta.env.VITE_STORE_SLUG;
if(supportSlug && /^[a-z0-9][a-z0-9-]{0,79}$/.test(supportSlug) && window.ScoutStoreGate) { const link=document.getElementById('like');link.href=window.ScoutStoreGate.getAppStoreUrl(supportSlug);link.hidden=false; }
const en={testMode:'Test deployment: the entry gate is temporarily disabled.',report:'Report an issue',like:'Like / Save ↗',eyebrow:'3D PRINTING WORKSPACE',title:'Big models, made printable.',subtitle:'Set your dimensions, split the model, and assemble with pins.',private:'Your model stays on your device',privateDesc:'Your STL is never uploaded',settings:'Cut settings',choose:'Choose an STL file',filehint:'STL files · up to 50 MB',target:'Target longest edge',targetHint:'Model scales proportionally',edge:'Printer maximum edge',edgeHint:'Every part must fit in X, Y and Z',joint:'Separate alignment pins',jointHint:'Two holes per interface. Hole diameter 8 mm, pin diameter 7.6 mm; test print the fit first.',cut:'Split model →',initial:'Choose a closed STL model to begin.',preview:'Model preview',previewHint:'Drag to rotate · scroll to zoom',waiting:'Waiting for model',empty:'Your model will appear here',emptyHint:'Upload an STL and set the dimensions',parts:'Parts',pins:'Pins',download:'Download ZIP ↓',notice:'Only closed solid STLs are supported. Export stops if a cut face is too small or thin. Physical assembly requires a test print.',footer:'Phase one: cut and assemble',reportTitle:'Report to the administrator',reportInfo:'Your report is sent to Scout Admin. Do not include passwords or sensitive data; your STL is not attached.',reportSubject:'Issue title',reportDetails:'Details',send:'Send report'};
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
  '有切口放唔落兩個插銷窿，已停止匯出。請調整尺寸或先修整模型；暫不支援薄壁及細小切面。':'Two pin holes do not fit on a cut face. Export stopped; adjust the dimensions or repair the model.',
  'STL 無有效三角面。':'The STL has no valid triangles.'
};
const message=e=>language==='en' ? (errorTranslations[e.message] || e.message || 'Operation failed.') : (e.message || '操作失敗。');
let geometry=null, parts=[], pinCount=0, modulePromise=Module({locateFile:()=>wasmUrl}).then(m=>{m.setup();return m});
const viewport=$('viewport'), scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(38,1,.1,20000);camera.position.set(700,550,800);
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0xffffff,0);viewport.appendChild(renderer.domElement);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;
scene.add(new THREE.HemisphereLight(0xffffff,0xa4b8a7,2));const light=new THREE.DirectionalLight(0xffffff,2.3);light.position.set(1,2,3);scene.add(light);
const group=new THREE.Group();scene.add(group);const colors=[0x479876,0xe6ae60,0x7aa2c5,0xd97e72,0x8c94bb,0xb6bd73,0x78b9a8];
function clearPreview(){for(const child of [...group.children]){group.remove(child);child.geometry.dispose();child.material.dispose();}}
function frame(geo){geo.computeBoundingBox();const center=geo.boundingBox.getCenter(new THREE.Vector3()),size=geo.boundingBox.getSize(new THREE.Vector3());const d=Math.max(size.x,size.y,size.z,1);controls.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(d*1.4,d*1.1,d*1.7));camera.near=d/1000;camera.far=d*100;camera.updateProjectionMatrix();controls.update();}
function show(g,color){const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color,roughness:.8,metalness:0,side:THREE.DoubleSide}));group.add(mesh);return mesh;}
function resize(){const w=viewport.clientWidth,h=viewport.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}new ResizeObserver(resize).observe(viewport);resize();function render(){requestAnimationFrame(render);controls.update();renderer.render(scene,camera);}render();
function clearParts(){for(const p of parts)p.solid.delete();parts=[];pinCount=0;$('download').disabled=true;$('part-count').textContent='—';$('pin-count').textContent='—';}
$('file').onchange=async()=>{clearParts();clearPreview();geometry?.dispose();geometry=null;const file=$('file').files[0];if(!file)return;$('filename').textContent=file.name;$('cut').disabled=true;
try{if(!/\.stl$/i.test(file.name)||file.size>50*1024*1024||file.size===0)throw Error(tr('請選擇不超過 50 MB 的 STL 檔案。','Choose an STL file under 50 MB.'));geometry=new STLLoader().parse(await file.arrayBuffer());if(!geometry.attributes.position || geometry.attributes.position.count<3)throw Error('STL 無有效三角面。');show(geometry.clone(),0x6da88c);frame(geometry);$('empty').hidden=true;$('cut').disabled=false;$('badge').textContent=tr('已載入','Loaded');$('status').textContent=tr('模型已載入。請確認尺寸後開始切件。','Model loaded. Check dimensions and start cutting.');}catch(e){$('empty').hidden=false;$('status').textContent=message(e);}};
for(const id of ['edge','target']) $(id).addEventListener('input',()=>{if(parts.length){clearParts();$('status').textContent=tr('尺寸已更改，請重新切件。','Dimensions changed. Split the model again.');}});
$('cut').onclick=async()=>{if(!geometry)return;clearParts();$('cut').disabled=true;$('status').textContent=tr('正在計算切件及插銷窿，請稍候…','Calculating parts and pin holes…');await new Promise(r=>setTimeout(r,30));let solid;
try{const M=await modulePromise;const prepared=solidFromGeometry(M,geometry,Number($('target').value));solid=prepared.solid;const result=cutModel(M,solid,prepared.size,Number($('edge').value));parts=result.parts;pinCount=result.jointCount;clearPreview();parts.forEach((p,i)=>show(toGeometry(p.solid),colors[i%colors.length]));if(group.children.length){const all=new THREE.Box3().setFromObject(group);const tmp=new THREE.BoxGeometry();tmp.boundingBox=all;frame(tmp);tmp.dispose();}$('part-count').textContent=parts.length;$('pin-count').textContent=pinCount;$('badge').textContent=tr('切件完成','Split complete');$('download').disabled=false;$('status').textContent=tr('計算完成。請先檢查預覽並測試打印。','Calculation complete. Inspect the preview and test print first.');}
catch(e){console.error(e);$('status').textContent=message(e);$('badge').textContent=tr('切件失敗','Split failed');}finally{solid?.delete();$('cut').disabled=false;}};
$('download').onclick=async()=>{if(!parts.length)return;$('download').disabled=true;try{const zip=new JSZip(), exporter=new STLExporter();for(let i=0;i<parts.length;i++){const g=toGeometry(parts[i].solid);g.computeBoundingBox();const min=g.boundingBox.min;g.translate(-min.x,-min.y,-min.z);const mesh=new THREE.Mesh(g);const data=exporter.parse(mesh,{binary:true});zip.file(`parts/part-${String(i+1).padStart(3,'0')}.stl`,data.buffer);g.dispose();}
if(pinCount){const pin=new THREE.CylinderGeometry(3.8,3.8,23.6,16);pin.rotateX(Math.PI/2);pin.translate(3.8,3.8,11.8);zip.file('pin.stl',exporter.parse(new THREE.Mesh(pin),{binary:true}).buffer);pin.dispose();}
zip.file('README.txt',`ColorCut v1.0\nParts: ${parts.length}\nPrint pin.stl ${pinCount} times. Pin diameter 7.6 mm, length 23.6 mm; hole diameter 8 mm, depth 12 mm per side.\nEach part was translated to the origin for printing. Grid positions (X,Y,Z, zero-based):\n${parts.map((p,i)=>`part-${String(i+1).padStart(3,'0')}: ${p.idx.join(',')}`).join('\n')}\nTest print the fit before printing all parts.\n`);const blob=await zip.generateAsync({type:'blob'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='colorcut-parts.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch(e){$('status').textContent=tr('ZIP 匯出失敗：','ZIP export failed: ')+e.message;}finally{$('download').disabled=false;}};
$('report-open').onclick=()=>$('report-dialog').showModal();$('report-close').onclick=()=>$('report-dialog').close();$('report-form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);$('report-status').textContent=tr('正在送出…','Sending…');try{await fetch('https://script.google.com/macros/s/AKfycbxj5BDDGgjs559smkK4Z5aYImWYeXbN5af8U1ObON0z9WnsN6QJW4I1XWolhs5kQ_H-UQ/exec',{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain'},body:JSON.stringify({type:'issue',sourceApp:'ColorCut v1.0',title:String(f.get('title')).trim(),desc:String(f.get('desc')).trim(),severity:'中',troopId:'',name:'',contact:''})});$('report-status').textContent=tr('已送出請求；瀏覽器無法確認管理員是否收到。','Request sent; your browser cannot confirm receipt.');}catch{$('report-status').textContent=tr('未能送出，請檢查網絡後重試。','Could not send. Check your connection and retry.');}};
