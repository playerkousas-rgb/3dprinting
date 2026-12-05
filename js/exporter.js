import * as THREE from 'three';
import {STLExporter} from 'three/addons/exporters/STLExporter.js';
import JSZip from 'jszip';
import {make3MF} from './three-mf.js';

// Right-handed quarter turns. Matrices map original axes to export axes.
export function placementRotation(placement) {
  if(!placement)return new THREE.Matrix4();
  const {axis,side}=placement;
  if(![0,1,2].includes(axis)||![-1,1].includes(side))throw Error('Invalid candidate base.');
  if(axis===0)return side<0 ? new THREE.Matrix4().set(0,0,-1,0, 0,1,0,0, 1,0,0,0, 0,0,0,1) : new THREE.Matrix4().set(0,0,1,0, 0,1,0,0, -1,0,0,0, 0,0,0,1);
  if(axis===1)return side<0 ? new THREE.Matrix4().set(1,0,0,0, 0,0,-1,0, 0,1,0,0, 0,0,0,1) : new THREE.Matrix4().set(1,0,0,0, 0,0,1,0, 0,-1,0,0, 0,0,0,1);
  return side<0 ? new THREE.Matrix4() : new THREE.Matrix4().set(1,0,0,0, 0,-1,0,0, 0,0,-1,0, 0,0,0,1);
}

// Shared by the UI and programmatic API to keep output and assembly guidance identical.
export async function createArchive(parts,joints,pinCount,cutClearance,jointType='pins',{autoOrient=false,insertionChecked=false,fallbackUsed=false}={}) {
  if(typeof insertionChecked!=='boolean')throw new TypeError('insertionChecked must be a boolean.');
  if(typeof fallbackUsed!=='boolean')throw new TypeError('fallbackUsed must be a boolean.');
  if(typeof autoOrient!=='boolean')throw new TypeError('autoOrient must be a boolean.');
  const transforms=[];
  const label=i=>`part-${String(i+1).padStart(3,'0')}.${parts[i].colors||parts[i].metadata?.length||Object.keys(parts[i].objectInfo||{}).length?'3mf':'stl'}`;
  const zip=new JSZip(),exporter=new STLExporter(),locations=[];
  for(let i=0;i<parts.length;i++){
    const g=parts[i].geometry.clone();g.computeBoundingBox();const min=g.boundingBox.min.clone();
    locations.push([min.x,min.y,min.z]);
    const rotation=autoOrient?placementRotation(parts[i].placement):new THREE.Matrix4();
    g.applyMatrix4(rotation);g.computeBoundingBox();const rotatedMin=g.boundingBox.min.clone();g.translate(-rotatedMin.x,-rotatedMin.y,-rotatedMin.z);
    // original = inverse rotation * (export + rotatedMin); Matrix4 is column-major.
    transforms.push({file:`parts/${label(i)}`,candidateApplied:!!(autoOrient&&parts[i].placement),rotationColumnMajor:rotation.toArray(),rotatedMin:rotatedMin.toArray()});
    if(parts[i].colors||parts[i].metadata?.length||Object.keys(parts[i].objectInfo||{}).length)zip.file(`parts/${label(i)}`,await make3MF(g,parts[i].colors,parts[i].metadata||[],parts[i].objectInfo||{}));
    else zip.file(`parts/${label(i)}`,exporter.parse(new THREE.Mesh(g),{binary:true}).buffer);
    g.dispose();
  }
  if(autoOrient)zip.file('transforms.json',JSON.stringify({version:1,units:'millimeter',formula:'original = inverse(rotationColumnMajor) * (exported + rotatedMin)',parts:transforms},null,2));
  if(pinCount){const radius=(8-cutClearance)/2;const pin=new THREE.CylinderGeometry(radius,radius,23.6,16);pin.rotateX(Math.PI/2);pin.translate(radius,radius,11.8);zip.file('pin.stl',exporter.parse(new THREE.Mesh(pin),{binary:true}).buffer);pin.dispose();}
  const fmt=v=>v.map(n=>Number(n.toFixed(2))).join(', ');
  const placement=p=>p.placement ? `${p.placement.side<0?'-':'+'}${'XYZ'[p.placement.axis]} down, ${Number(p.placement.area.toFixed(2))} mm²` : '未找到候選面 / no candidate';
  const partLines=parts.map((p,i)=>`${label(i)} | 格仔 grid [${p.idx.join(', ')}] | 同格編號 component ${p.component} | 原位置 origin [${fmt(locations[i])}] mm | 實心重心 solid centroid [${fmt(p.centroid)}] mm | 候選底面 candidate base: ${placement(p)}`).join('\n');
  const jointLines=joints.map((j,i)=>{
    if(jointType==='dovetail')return `${i+1}. ${label(j.a)} (rail) → ${label(j.b)} (slot) | slide axis ${'XYZ'[j.slideAxis]}, from positive direction | center [${fmt(j.centers[0])}] mm`;
    return `${i+1}. ${jointType==='integrated'?`${label(j.a)} (male) → ${label(j.b)} (female)`: `${label(j.a)} ↔ ${label(j.b)}`} | ${j.centers.length} ${jointType==='integrated'?'pegs':'pins'} | ${'XYZ'[j.axis]} | ${j.centers.map(c=>`[${fmt(c)}]`).join(' / ')} mm`;
  }).join('\n') || '沒有切口 / No split interfaces.';
  const instructions=jointType==='none'?'不加接合件；請自行選擇黏合或固定方式。 / No connectors; choose your own joining or fixing method.':jointType==='puzzle'?'沿 Z 軸垂直拼圖形切割；打印後在 XY 平面拼回。若有水平分層，層與層須自行固定。切縫按設定的拼圖輪廓公差預留，可能需要修整；不規則形狀及薄弱位置不保證互扣，請先測印。 / Vertical jigsaw cuts with contour clearance; horizontal layers require separate fixing. Test fit and finish as needed. Irregular shapes may not interlock.':jointType==='dovetail'?`列印兩件各一次，無需獨立插銷。把母槽件由指定滑動軸的正方向，沿滑軌直線推入，並按需要另行固定防止滑出。理想幾何已檢查，實物須先測印。\nPrint each of the two parts once. Slide the slot part in from the positive slide-axis direction; secure it separately to prevent sliding out. Ideal geometry is checked; test print first.`:jointType==='integrated'?(insertionChecked?`列印各件一次，無需獨立插銷。以切分軸格仔由小至大順序直線組裝；已檢查理想幾何的直線插入，不保證實物可裝配。\nPrint each part once and assemble in ascending grid order. Ideal straight insertion is checked, but physical fit is not guaranteed.`:`列印各件一次，無需獨立插銷。多方向或同格多件的裝配路徑未驗證，可能無法組裝；請在切片軟件檢查並先測印，必要時改用分離插銷或無接合件。\nPrint each part once. Multi-axis or multi-component insertion path is unchecked and may not assemble; inspect and test print first.`):`列印 parts 資料夾所有檔案各一次，並將 pin.stl 打印 ${pinCount} 枝。\nPrint each part once and pin.stl ${pinCount} times.`;
  const jointSpec=jointType==='none'?'無接合件 / No connectors.':jointType==='puzzle'?`無額外插銷；拼圖名義切縫：${cutClearance} mm。 / No separate pins; puzzle nominal seam gap: ${cutClearance} mm.`:jointType==='dovetail'?`燕尾滑榫 / Sliding dovetail: neck 8 mm, tip 12 mm, height 5 mm. 槽比榫額外闊 / Slot extra width: ${cutClearance} mm; extra depth: ${cutClearance/2} mm. 開放式滑軌未設鎖止。Open-ended rail has no lock.`:jointType==='integrated'?`公母圓柱榫 / Integrated cylindrical pegs: diameter ${Number((8-cutClearance).toFixed(3))} mm, projection 7.6 mm; socket diameter 8 mm, depth 8 mm.\n${insertionChecked?'只檢查指定順序的理想直線插入。 / Only the specified ideal straight insertion is checked.':'未檢查插入路徑。 / Insertion path is unchecked.'} 未模擬變形、材料、強度或打印誤差。 / Deformation, materials, strength and printing inaccuracies are not simulated.`:`插銷直徑 / Pin diameter: ${Number((8-cutClearance).toFixed(3))} mm; length: 23.6 mm.\n插銷窿直徑 / Hole diameter: 8 mm; depth: 12 mm per side.\n孔口倒角 / Hole entrance chamfer: 0.5 mm deep and 0.5 mm radial.`;
  const clearanceLine=['dovetail','none','puzzle'].includes(jointType)?'':`直徑公差 / Diameter clearance: ${cutClearance} mm (socket minus peg).`;
  const singlePinWarning=['pins','integrated'].includes(jointType)&&joints.some(j=>j.centers.length===1)?'注意：部分接合位只有一個圓形接合件，可能旋轉或較弱；請使用黏合固定並先測印。\nWarning: some joints have only one round connector and may rotate or be weak; glue and test print first.\n':'';
  const fallbackWarning=fallbackUsed?'注意：系統曾移動切割平面以尋找接合位置；請檢查是否有碎件及能否裝配。\nWarning: alternative cut planes were tried to find connector locations; inspect for fragments and assembly.\n':'';
  const metadataNote=parts.some(p=>p.metadata?.length||Object.keys(p.objectInfo||{}).length)?'支援的來源 3MF 描述資料（例如標題及作者）已複製至每個 3MF 零件，分享前請檢查。\nSupported descriptive source 3MF metadata (such as title and designer) was copied to each 3MF part; review before sharing.\n':'';
  const orientationNotes=autoOrient?'已按候選底面旋轉匯出；沒有候選面的零件保留原方向。原位置只作參考；還原旋轉和平移請看 transforms.json。\nCandidate bases were rotated down when available; otherwise the original orientation is kept. See transforms.json to restore the original coordinates.':'各件 STL／3MF 已平移至原點，並無自動調整打印方向。 exports are not rotated.';
  zip.file('README.txt',`ColorCut v1.4 — 組裝資料 / Assembly guide\n\n1. 先打印少量測試件及插銷，確認公差；不保證所有材料及打印機都能裝配。\n2. ${instructions}\n3. 用下列配對資料辨認接合件；每列所需插銷數量見清單。零件未自動印上編號，請自行標記；切件及插銷數據尚須實物驗證。\n\nPrint a test piece first. Mark the part names yourself; see each joint line for its connectors.\n\n${singlePinWarning}${fallbackWarning}${metadataNote}\n零件 / Parts: ${parts.length}\n${partLines}\n\n接合 / Joints: ${joints.length}\n${jointLines}\n\n${jointSpec}\n${clearanceLine}\n格仔由 0 開始。原位置及接合中心是模型座標（毫米），${orientationNotes}\n重心假設零件為均勻實心，不代表不同填充率打印件的真實重心。候選底面只比較軸向極值平面，實心重心投影須落在接觸三角面上；面積最大者列出。±X/Y/Z 代表原模型該方向一側朝下。請在 slicer 自行檢查擺位、接觸、支撐及打印機尺寸；這不是穩定性或可打印性保證。\nCentroids assume homogeneous solid parts; infill affects real balance. Candidate base: the largest axis-aligned extreme face whose contact triangle contains the centroid projection. ±X/Y/Z refers to the original model side facing down. Check orientation, support, contact and printer dimensions in your slicer; this does not guarantee stability or printability.\nGrid indices start at 0. Origins and joint centers are original model coordinates in mm. See the orientation note above for exported part coordinates.\n`);
  return zip.generateAsync({type:'blob'});
}
