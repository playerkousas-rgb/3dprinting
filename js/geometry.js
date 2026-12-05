// Geometry processing is deliberately fail-closed when joints cannot fit.
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';

export function solidFromGeometry(M, input, target, colors = null) {
  if (!Number.isFinite(target) || target <= 0 || target > 5000) throw Error('目標尺寸必須介乎 0 至 5000 mm。');
  const position=input?.attributes?.position,index=input?.index;
  if(!position||position.itemSize!==3||!Number.isSafeInteger(position.count)||position.count<3)throw Error('STL 無有效三角面。');
  const vertexCount=index?index.count:position.count;
  if(!Number.isSafeInteger(vertexCount)||vertexCount<3||vertexCount%3!==0)throw Error('STL 三角面資料無效。');
  for(let i=0;i<position.count;i++)if(!Number.isFinite(position.getX(i))||!Number.isFinite(position.getY(i))||!Number.isFinite(position.getZ(i)))throw Error('STL 包含無效頂點。');
  if(index)for(let i=0;i<index.count;i++){const v=index.getX(i);if(!Number.isSafeInteger(v)||v<0||v>=position.count)throw Error('STL 三角面索引無效。');}
  if(colors&&colors.length!==vertexCount/3)throw Error('3MF 顏色資料與三角面不符。');
  const geometry=input.clone();let welded,solid;
  try {
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position') geometry.deleteAttribute(name);
    geometry.computeBoundingBox();
    const box=geometry.boundingBox,size=box.getSize(new THREE.Vector3());
    const longest=Math.max(size.x,size.y,size.z);
    if(!Number.isFinite(longest)||longest<=0||![box.min.x,box.min.y,box.min.z].every(Number.isFinite))throw Error('STL 尺寸無效。');
    // Do not recompute cached bounds while transforming extreme input values.
    geometry.boundingBox=null;geometry.boundingSphere=null;
    geometry.translate(-box.min.x,-box.min.y,-box.min.z);
    if(!geometry.attributes.position.array.every(Number.isFinite))throw Error('STL 尺寸無效。');
    geometry.scale(target/longest,target/longest,target/longest);
    welded=mergeVertices(geometry,0.00001);
    const positions=welded.getAttribute('position').array,indices=welded.index.array;
    if(!positions.every(Number.isFinite))throw Error('STL 尺寸無效。');
    let colorID=null;
    const meshOptions={numProp:3,vertProperties:new Float32Array(positions),triVerts:new Uint32Array(indices)};
    if(colors){if(colors.length!==indices.length/3)throw Error('3MF 顏色資料與三角面不符。');colorID=M.Manifold.reserveIDs(1);meshOptions.faceID=Uint32Array.from({length:colors.length},(_,i)=>i);meshOptions.runIndex=new Uint32Array([0,indices.length]);meshOptions.runOriginalID=new Uint32Array([colorID]);}
    try{solid=new M.Manifold(new M.Mesh(meshOptions));}
    catch{throw Error('STL 必須係封閉、方向正確、無破面的實心模型；請先修復 STL。');}
    const volume=solid.volume();
    if(solid.isEmpty()||!Number.isFinite(volume)||volume<=0)throw Error('STL 唔係有效的封閉實心模型。');
    const result={solid,colorID,size:[size.x,size.y,size.z].map(n=>n*target/longest)};solid=null;return result;
  }finally{solid?.delete();geometry.dispose();welded?.dispose();}
}

// Check the assembled pose, not the insertion path. Bounding boxes avoid expensive
// booleans for disjoint pairs; touching faces do not constitute a volume collision.
export function assertNoPartIntersections(parts) {
  const bounds=parts.map(p=>p.solid.boundingBox());
  for(let i=0;i<parts.length;i++) for(let j=i+1;j<parts.length;j++) {
    const a=bounds[i],b=bounds[j];
    if([0,1,2].some(axis=>Math.min(a.max[axis],b.max[axis])-Math.max(a.min[axis],b.min[axis])<=1e-7))continue;
    const overlap=parts[i].solid.intersect(parts[j].solid);
    try {
      const volume=overlap.volume();
      if(!Number.isFinite(volume)||volume>1e-6)throw Error('接合後零件在組裝位置互相穿插，已停止匯出。請改用分離式插銷或調整尺寸。');
    } finally {overlap.delete();}
  }
}

// Conservative insertion check for the single-axis, one-component-per-cell case.
// Put the lower cell in place first, then translate the upper one from +axis.
// Sweeping every peg by its full exposed length covers the only cross-plane
// volume that can collide during this straight approach. More general assembly
// orders, mesh deformations, printer tolerances and insertion forces are excluded.
export function assertIntegratedInsertionPath(M, parts, joints, clearance) {
  const cells=new Set();
  for(const part of parts) {
    const key=part.idx.join(',');
    if(cells.has(key))throw Error('公母榫暫不支援同一格有多件，請改用分離式插銷。');
    cells.add(key);
  }
  const length=7.6,radius=(8-clearance)/2;
  for(const joint of joints) for(const center of joint.centers) {
    let sweep=M.Manifold.cylinder(length*2,radius,radius,16,true);
    if(joint.axis===0){const next=sweep.rotate([0,90,0]);sweep.delete();sweep=next;}
    else if(joint.axis===1){const next=sweep.rotate([-90,0,0]);sweep.delete();sweep=next;}
    const translated=sweep.translate(center);sweep.delete();sweep=translated;
    const hit=parts[joint.b].solid.intersect(sweep);sweep.delete();
    try {
      const volume=hit.volume();
      if(!Number.isFinite(volume)||volume>1e-6)throw Error('公母榫的直線插入路徑受阻，已停止匯出。請改用分離式插銷或調整尺寸。');
    } finally {hit.delete();}
  }
}

// Experimental sliding dovetail, deliberately restricted to two cuboid pieces.
// The rail spans one whole side of the face, so the matching socket is open at
// both ends. The second piece slides in parallel to the rail, not across the cut.
export function cutCuboidDovetail(M, solid, size, maxEdge, clearance, onProgress=()=>{}) {
  const axes=size.map((n,i)=>n>maxEdge+1e-7?i:-1).filter(i=>i>=0);
  if(axes.length!==1)throw Error('燕尾榫暫只支援長方體沿一個方向切成兩件，請改用插銷。');
  const axis=axes[0],slide=(axis+1)%3,lateral=(axis+2)%3,plane=size[axis]/2;
  if(plane+5>maxEdge+1e-7 || size[slide]<25 || size[lateral]<25 || plane<15)throw Error('燕尾榫尺寸不足或超過打印機範圍，請改用插銷或調整尺寸。');
  const bounds=solid.boundingBox();
  if(bounds.min.some(v=>Math.abs(v)>1e-5)||bounds.max.some((v,i)=>Math.abs(v-size[i])>1e-5))throw Error('燕尾榫暫只支援完整實心長方體，請改用插銷。');
  const whole=M.Manifold.cube(size);let missing,extra;
  try {
    missing=whole.subtract(solid);extra=solid.subtract(whole);
    if(!Number.isFinite(missing.volume())||!Number.isFinite(extra.volume())||missing.volume()>1e-6||extra.volume()>1e-6)throw Error('燕尾榫暫只支援完整實心長方體，請改用插銷。');
  } finally {whole.delete();missing?.delete();extra?.delete();}
  const rail=(start,end,extraClearance=0)=>{
    const center=size[lateral]/2, half=extraClearance/2, tip=5+extraClearance/2;
    const profile=[[-1,4+half],[0,4+half],[tip,6+half]],points=[];
    for(const [height,halfWidth] of profile)for(const v of [-1,1])for(const endPos of [start,end]){
      const pt=[0,0,0];pt[axis]=plane+height;pt[lateral]=center+v*halfWidth;pt[slide]=endPos;points.push(pt);
    }
    return M.Manifold.hull(points);
  };
  const pieces=[];
  try {
    for(let i=0;i<2;i++){
      const ext=[...size];ext[axis]=plane;const offset=[0,0,0];offset[axis]=i*plane;
      const raw=M.Manifold.cube(ext),box=raw.translate(offset);raw.delete();const piece=solid.intersect(box);box.delete();
      const idx=[0,0,0];idx[axis]=i;pieces.push({idx,component:1,solid:piece,holes:0});
    }
    const male=rail(0,size[slide]),female=rail(-0.5,size[slide]+0.5,clearance);
    const a=pieces[0].solid.add(male),b=pieces[1].solid.subtract(female);male.delete();female.delete();pieces[0].solid.delete();pieces[1].solid.delete();pieces[0].solid=a;pieces[1].solid=b;
    for(const p of pieces){const fragments=p.solid.decompose(),disconnected=fragments.length!==1;for(const f of fragments)f.delete();if(disconnected)throw Error('燕尾榫令切件分開，已停止匯出。');const box=p.solid.boundingBox();if(box.max.some((v,i)=>v-box.min[i]>maxEdge+1e-5))throw Error('接合後零件超出打印機尺寸，已停止匯出。');}
    assertNoPartIntersections(pieces);
    // Sweeping the full rail backwards over the sliding distance checks the
    // moving upper piece for obstruction during straight sliding insertion.
    const swept=rail(-size[slide],size[slide]),overlap=pieces[1].solid.intersect(swept);swept.delete();
    try{if(!Number.isFinite(overlap.volume())||overlap.volume()>1e-6)throw Error('燕尾榫滑入路徑受阻，已停止匯出。');}finally{overlap.delete();}
    const center=[0,0,0];center[axis]=plane;center[slide]=size[slide]/2;center[lateral]=size[lateral]/2;
    const counts=[1,1,1];counts[axis]=2;onProgress({stage:'joints',current:1,total:1});
    return {parts:pieces,jointCount:0,connectorCount:1,counts,joints:[{a:0,b:1,axis,slideAxis:slide,centers:[center],type:'dovetail'}],jointType:'dovetail'};
  }catch(error){for(const p of pieces)p.solid.delete();throw error;}
}

// Pick a tab position using material on both sides of the seam. This is a
// geometric placement heuristic, not a guarantee of fit or interlocking.
export function choosePuzzleTab(M,solid,axis,plane,start,length,depth,height){
  const along=1-axis,dimensions=[0,0,height];dimensions[axis]=depth;dimensions[along]=length*0.4;
  let best=0.5,bestScore=0;
  for(const fraction of [0.5,0.375,0.625]){
    const volumes=[];
    for(const side of [-1,1]){
      const pos=[0,0,0];pos[axis]=plane+(side<0?-depth:0);pos[along]=start+length*(fraction-0.2);
      const block=M.Manifold.cube(dimensions),probe=block.translate(pos);block.delete();
      const intersection=solid.intersect(probe);probe.delete();
      try{const volume=intersection.volume();if(!Number.isFinite(volume))throw Error('未能計算拼圖接縫。');volumes.push(volume);}finally{intersection.delete();}
    }
    const score=Math.min(...volumes);
    if(score>bestScore+1e-6){bestScore=score;best=fraction;}
  }
  return {fraction:best,score:bestScore};
}

// Vertical XY jigsaw seams through the actual solid. Identical shared edge
// polylines partition space; optional contour clearance removes seam material. This does not
// assume a rectangular model or base; some irregular intersections may not lock.
export function cutPuzzle(M,solid,size,maxEdge,minHeight=0,onProgress=()=>{},clearance=0){
  if(!Number.isFinite(clearance)||clearance<0||clearance>1)throw Error('接合方式或公差無效。');
  if(!Number.isFinite(minHeight)||minHeight<0||minHeight>5000)throw Error('拼圖最小高度無效。');
  if(size[2]<minHeight)throw Error('模型 Z 高度低於設定的拼圖最小高度。');
  const counts=[0,1].map(i=>size[i]<=maxEdge+1e-7?1:Math.ceil(size[i]/(maxEdge/1.18)));counts.push(Math.ceil(size[2]/maxEdge));
  if(counts[0]*counts[1]*counts[2]>125)throw Error('格仔超過 125 格，請增加打印機尺寸或縮小模型。');
  const w=size[0]/counts[0],h=size[1]/counts[1],parts=[],tabPositions=new Map();
  const edge=(axis,fixed,start,length,internal,key)=>{
    const pt=(t,offset)=>axis===0?[start+length*t,fixed+offset]:[fixed+offset,start+length*t];
    const depth=internal?Math.min(length*0.14,(axis===0?h:w)*0.14):0;
    if(!depth)return [pt(0,0),pt(1,0)];
    if(!tabPositions.has(key))tabPositions.set(key,choosePuzzleTab(M,solid,1-axis,fixed,start,length,depth,size[2]));
    const center=tabPositions.get(key).fraction;
    return [pt(0,0),pt(center-.15,0),pt(center-.20,depth),pt(center+.20,depth),pt(center+.15,0),pt(1,0)];
  };
  try{
    for(let z=0;z<counts[2];z++)for(let y=0;y<counts[1];y++)for(let x=0;x<counts[0];x++){
      // Extend only exterior mask boundaries beyond the model so inward
      // offset creates clearance on seams without trimming the outer shape.
      const extra=clearance?clearance+1:0,x0=x*w-(x===0?extra:0),x1=(x+1)*w+(x===counts[0]-1?extra:0),y0=y*h-(y===0?extra:0),y1=(y+1)*h+(y===counts[1]-1?extra:0),cw=x1-x0,ch=y1-y0;
      const bottom=edge(0,y0,x0,cw,y>0,`h:${x},${y}`),right=edge(1,x1,y0,ch,x<counts[0]-1,`v:${x+1},${y}`);
      const top=edge(0,y1,x0,cw,y<counts[1]-1,`h:${x},${y+1}`).reverse(),left=edge(1,x0,y0,ch,x>0,`v:${x},${y}`).reverse();
      const polygon=[...bottom.slice(0,-1),...right.slice(0,-1),...top.slice(0,-1),...left.slice(0,-1)];
      const cross=M.CrossSection.ofPolygons([polygon]);let shrunk;
      const layerHeight=size[2]/counts[2];
      try{shrunk=clearance?cross.offset(-clearance/2):cross;const rawMask=M.Manifold.extrude(shrunk,layerHeight);const mask=rawMask.translate([0,0,z*layerHeight]);rawMask.delete();try{var piece=solid.intersect(mask);}finally{mask.delete();}}finally{if(shrunk&&shrunk!==cross)shrunk.delete();cross.delete();}
      try{if(!piece.isEmpty()&&piece.volume()>=1e-6){
        const fragments=piece.decompose();let component=0;
        for(let i=0;i<fragments.length;i++){
          const fragment=fragments[i];
          try{if(fragment.isEmpty()||fragment.volume()<1e-6){fragment.delete();continue;}const bounds=fragment.boundingBox();if(bounds.max.some((v,j)=>v-bounds.min[j]>maxEdge+1e-5))throw Error('拼圖零件超出打印機尺寸。');parts.push({idx:[x,y,z],component:++component,solid:fragment,holes:0});}
          catch(error){fragment.delete();for(const rest of fragments.slice(i+1))rest.delete();throw error;}
        }
      }}finally{piece.delete();}
      onProgress({stage:'split',current:(z*counts[1]+y)*counts[0]+x+1,total:counts[0]*counts[1]*counts[2]});
    }
    if(!parts.length)throw Error('模型切件後沒有可匯出的實體。');
    const puzzleUnverified=[...tabPositions.values()].filter(t=>t.score<1e-6).length;
    return {parts,joints:[],jointCount:0,connectorCount:0,counts,jointType:'puzzle',puzzleUnverified};
  }catch(e){for(const part of parts)part.solid.delete();throw e;}
}

/** Cut into printable connected components. Safely placed round connectors use
 * two to four per mating region where possible, or one with an explicit warning. Fail rather than exporting disconnected or unpinned parts. */
export function cutModel(M, solid, size, maxEdge, onProgress = () => {}, options = {}) {
  const jointType=options.jointType??'pins',clearance=options.clearance??0.4;
  if(!['pins','none','puzzle','integrated','dovetail'].includes(jointType)||!Number.isFinite(clearance)||clearance<0||clearance>1)throw Error('接合方式或公差無效。');
  if (!Number.isFinite(maxEdge) || maxEdge < 30 || maxEdge > 5000) throw Error('打印機最大邊長必須介乎 30 至 5000 mm。');
  if(options.cutPlanes!=null&&['puzzle','dovetail'].includes(jointType))throw Error('此接合方式不支援指定切割平面。');
  if(jointType==='puzzle')return cutPuzzle(M,solid,size,maxEdge,options.puzzleMinHeight??0,onProgress,clearance);
  if(jointType==='dovetail')return cutCuboidDovetail(M,solid,size,maxEdge,clearance,onProgress);
  const protrusion=7.6;
  // Reserve space for positive-direction protrusions on split axes.
  const limit=jointType==='integrated'?maxEdge-protrusion:maxEdge;
  let boundaries;
  if(options.cutPlanes!=null){
    if(!Array.isArray(options.cutPlanes)||options.cutPlanes.length!==3||options.cutPlanes.some(a=>!Array.isArray(a)||a.length>124))throw Error('切割平面格式無效。');
    boundaries=options.cutPlanes.map((planes,axis)=>{
      let prev=0;for(const p of planes){if(typeof p!=='number'||!Number.isFinite(p)||p<=prev+1e-5||p>=size[axis]-1e-5)throw Error('切割平面必須位於模型內並按順序排列。');prev=p;}
      const edges=[0,...planes,size[axis]];
      if(edges.slice(1).some((v,i)=>v-edges[i]>(planes.length&&jointType==='integrated'?limit:maxEdge)+1e-5))throw Error('切割平面之間的距離超出打印機尺寸。');
      return edges;
    });
  }else boundaries=size.map(n=>{const count=n<=maxEdge+1e-7?1:Math.max(1,Math.ceil((n-1e-7)/limit));return Array.from({length:count+1},(_,i)=>n*i/count);});
  const counts=boundaries.map(a=>a.length-1);
  const cellCount=counts.reduce((a,b)=>a*b,1);
  if (cellCount>125) throw Error('格仔超過 125 格，請增加打印機尺寸或縮小模型。');
  const parts=[], cells=new Map(), joints=[];
  let cellDone=0;
  try {
    for(let z=0;z<counts[2];z++) for(let y=0;y<counts[1];y++) for(let x=0;x<counts[0];x++) {
      const idx=[x,y,z], corner=idx.map((n,i)=>boundaries[i][n]), width=idx.map((n,i)=>boundaries[i][n+1]-boundaries[i][n]);
      const rawBox=M.Manifold.cube(width), box=rawBox.translate(corner);rawBox.delete();
      const piece=solid.intersect(box);box.delete();
      if(!piece.isEmpty() && piece.volume()>=1e-6) {
        const components=piece.decompose();
        const cell=[];
        for(const component of components) {
          if(component.isEmpty() || component.volume()<1e-6) {component.delete();continue;}
          const p={idx,component:cell.length+1,solid:component,holes:0};parts.push(p);cell.push(p);
        }
        if(cell.length) cells.set(idx.join(','),cell);
      }
      piece.delete();cellDone++;
      if(cellDone===cellCount || cellDone%4===0)onProgress({stage:'split',current:cellDone,total:cellCount});
    }
    if(!parts.length) throw Error('模型切件後沒有可匯出的實體。');
    if(jointType==='none')return {parts,jointCount:0,connectorCount:0,counts,joints:[],jointType};
    // Checking the graph stops exports that contain isolated pieces.
    const graph=new Map(parts.map(p=>[p,new Set()]));
    let jointCount=0, connectorCount=0, checked=0;
    const neighborPairs=[];
    for(const a of parts) for(let axis=0;axis<3;axis++) {
      const next=[...a.idx];next[axis]++;
      for(const b of cells.get(next.join(','))||[])neighborPairs.push({a,b,axis});
    }
    for(const {a,b,axis} of neighborPairs) {
      const other=[0,1,2].filter(i=>i!==axis), plane=boundaries[axis][a.idx[axis]+1];
      const width=a.idx.map((n,i)=>boundaries[i][n+1]-boundaries[i][n]);
      // Compare thin slices from both sides at the same position. Unlike a slice
      // of the whole input, this identifies the actual pair of components.
      const slabSize=[...width];slabSize[axis]=0.2;
      const slabPos=a.idx.map((n,i)=>boundaries[i][n]);slabPos[axis]=plane-0.1;
      const base=M.Manifold.cube(slabSize),slab=base.translate(slabPos);base.delete();
      const sa=a.solid.intersect(slab), sb=b.solid.intersect(slab);slab.delete();
      const delta=[0,0,0];delta[axis]=0.1;
      const shifted=sa.translate(delta),overlap=shifted.intersect(sb);
      sa.delete();sb.delete();shifted.delete();
      const regions=overlap.isEmpty() ? [] : overlap.decompose();overlap.delete();
      try {
        for(const region of regions) {
          if(region.volume()<1e-7) continue;
          const bounds=region.boundingBox();
          // Area is the shared 0.1 mm overlap volume divided by its thickness.
          // This is a placement heuristic, not a structural-strength guarantee.
          const area=region.volume()/0.1;
          const desired=area>=30000 ? 4 : area>=10000 ? 3 : 2;
          let pair=null,fallback=null;
          // Retry with a finer grid if sparse sampling missed a narrow cut face.
          for(const steps of [8,16]) {
            const candidates=[];
            for(let i=1;i<steps;i++) for(let j=1;j<steps;j++) {
              const c=[0,0,0];c[axis]=plane;
              c[other[0]]=bounds.min[other[0]]+(bounds.max[other[0]]-bounds.min[other[0]])*i/steps;
              c[other[1]]=bounds.min[other[1]]+(bounds.max[other[1]]-bounds.min[other[1]])*j/steps;
              if(other.some(k=>c[k]-boundaries[k][a.idx[k]]<6 || boundaries[k][a.idx[k]+1]-c[k]<6)) continue;
              // Ensure this point belongs to this specific mating region, not just its bounding box.
              const rayStart=[...c],rayEnd=[...c];rayStart[axis]=plane-0.2;rayEnd[axis]=plane+0.3;
              if(region.rayCast(rayStart,rayEnd).length===0)continue;
              let probe=M.Manifold.cylinder(26,5,5,16,true);
              if(axis===0){const r=probe.rotate([0,90,0]);probe.delete();probe=r;} else if(axis===1){const r=probe.rotate([90,0,0]);probe.delete();probe=r;}
              const moved=probe.translate(c);probe.delete();probe=moved;
              const ia=a.solid.intersect(probe), ib=b.solid.intersect(probe);
              const ratio=(ia.volume()+ib.volume())/probe.volume();ia.delete();ib.delete();probe.delete();
              if(ratio>0.9999)candidates.push(c);
            }
            if(candidates.length){const mid=other.map(k=>(bounds.min[k]+bounds.max[k])/2);fallback=candidates.reduce((a,c)=>Math.hypot(c[other[0]]-mid[0],c[other[1]]-mid[1])<Math.hypot(a[other[0]]-mid[0],a[other[1]]-mid[1])?c:a);}
            let best=0;
            for(let i=0;i<candidates.length;i++) for(let j=i+1;j<candidates.length;j++) {
              const c=candidates[i],d=candidates[j],dist=Math.hypot(c[other[0]]-d[other[0]],c[other[1]]-d[other[1]]);
              if(dist>best){best=dist;pair=[c,d];}
            }
            if(best>=12) {
              // Farthest-point sampling keeps extra holes away from each other.
              while(pair.length<desired) {
                let next=null, furthest=12;
                for(const c of candidates) {
                  const distance=Math.min(...pair.map(d=>Math.hypot(c[other[0]]-d[other[0]],c[other[1]]-d[other[1]])));
                  if(distance>furthest){furthest=distance;next=c;}
                }
                if(!next) break;
                pair.push(next);
              }
              break;
            }
            pair=null;
          }
          // A single safely contained connector is weaker and can rotate.
          // UI and archive must explicitly warn users to secure it.
          if(!pair&&fallback)pair=[fallback];
          if(!pair) throw Error('有切口放唔落安全的插銷窿，已停止匯出。請調整尺寸或改用不加接合件；薄壁及細小切面可能無法安全開孔。');
          for(const c of pair) {
            if(jointType==='integrated') {
              // Peg grows from the lower-index part into a socket on its neighbour.
              // 2 mm of overlap anchors it; axial clearance at socket bottom is 0.4 mm.
              const makeCylinder=(length,radius,offset)=>{
                let cylinder=M.Manifold.cylinder(length,radius,radius,16,true);
                if(axis===0){const r=cylinder.rotate([0,90,0]);cylinder.delete();cylinder=r;}
                else if(axis===1){const r=cylinder.rotate([-90,0,0]);cylinder.delete();cylinder=r;}
                const location=[...c];location[axis]+=offset;
                const moved=cylinder.translate(location);cylinder.delete();return moved;
              };
              const peg=makeCylinder(9.6,(8-clearance)/2,2.8),socket=makeCylinder(8,4,4);
              const aa=a.solid.add(peg),bb=b.solid.subtract(socket);peg.delete();socket.delete();a.solid.delete();b.solid.delete();a.solid=aa;b.solid=bb;
              let cone=M.Manifold.cylinder(0.5,4.5,4,16,true);
              if(axis===0){const r=cone.rotate([0,90,0]);cone.delete();cone=r;}else if(axis===1){const r=cone.rotate([-90,0,0]);cone.delete();cone=r;}
              const entrance=[...c];entrance[axis]+=0.25;const chamfer=cone.translate(entrance);cone.delete();
              const chamfered=b.solid.subtract(chamfer);chamfer.delete();b.solid.delete();b.solid=chamfered;
              connectorCount++;continue;
            }
            let hole=M.Manifold.cylinder(24,4,4,16,true);
            if(axis===0){const r=hole.rotate([0,90,0]);hole.delete();hole=r;} else if(axis===1){const r=hole.rotate([90,0,0]);hole.delete();hole=r;}
            const h=hole.translate(c);hole.delete();
            const aa=a.solid.subtract(h),bb=b.solid.subtract(h);a.solid.delete();b.solid.delete();a.solid=aa;b.solid=bb;h.delete();
            // Lead-in chamfer on each side of the joint, 0.5 mm deep and
            // 0.5 mm radially. The placement probe already reserves radius 5.
            // The asymmetric cones must point in positive axis direction.
            for(const [part,side] of [[a,-1],[b,1]]) {
              let cone=M.Manifold.cylinder(0.5,side<0?4:4.5,side<0?4.5:4,16,true);
              if(axis===0){const r=cone.rotate([0,90,0]);cone.delete();cone=r;}
              else if(axis===1){const r=cone.rotate([-90,0,0]);cone.delete();cone=r;}
              const center=[...c];center[axis]+=side*0.25;
              const chamfer=cone.translate(center);cone.delete();
              const next=part.solid.subtract(chamfer);part.solid.delete();part.solid=next;chamfer.delete();
            }
            a.holes++;b.holes++;jointCount++;connectorCount++;
          }
          graph.get(a).add(b);graph.get(b).add(a);
          joints.push({a:parts.indexOf(a),b:parts.indexOf(b),axis,centers:pair,type:jointType});
        }
      } finally {for(const region of regions)region.delete();}
      checked++;if(checked===neighborPairs.length || checked%4===0)onProgress({stage:'joints',current:checked,total:neighborPairs.length});
    }
    // Pin subtraction must not accidentally split one part into loose fragments.
    for(const p of parts) {
      const fragments=p.solid.decompose();const disconnected=fragments.length!==1;
      for(const fragment of fragments)fragment.delete();
      const box=p.solid.boundingBox();
      if(box.max.some((v,i)=>v-box.min[i]>maxEdge+1e-5))throw Error('接合後零件超出打印機尺寸，已停止匯出。');
      if(disconnected) throw Error('插銷窿令切件分開，已停止匯出。請調整尺寸或先修整模型。');
    }
    if(jointType==='integrated')assertNoPartIntersections(parts);
    if(parts.length>1) {
      const visited=new Set([parts[0]]), pending=[parts[0]];
      while(pending.length){for(const next of graph.get(pending.pop()))if(!visited.has(next)){visited.add(next);pending.push(next);}}
      if(visited.size!==parts.length) throw Error('有切件未能找到可連接的切口，已停止匯出。請先檢查模型是否有分離的實體，或調整尺寸再試。');
    }
    const uniqueCells=new Set(parts.map(p=>p.idx.join(','))).size===parts.length;
    const insertionChecked=jointType==='integrated'&&counts.filter(n=>n>1).length<=1&&uniqueCells;
    if(insertionChecked)assertIntegratedInsertionPath(M,parts,joints,clearance);
    return {parts,jointCount,connectorCount,counts,joints,jointType,insertionChecked};
  } catch (error) {for(const p of parts)p.solid.delete();throw error;}
}

// If a uniform grid cannot accommodate a round joint, try a bounded set of
// nearby full-axis planes. This is a geometric fallback, not semantic planning.
// Every candidate must pass the same connector, connectivity and size checks.
export function cutWithFallback(M,solid,size,maxEdge,onProgress=()=>{},options={}) {
  try{return {...cutModel(M,solid,size,maxEdge,onProgress,options),fallbackUsed:false};}
  catch(first){
    if(options.cutPlanes!=null||!['pins','integrated'].includes(options.jointType??'pins')||!String(first.message).includes('有切口放唔落安全的插銷窿'))throw first;
    const limit=(options.jointType==='integrated')?maxEdge-7.6:maxEdge;
    const counts=size.map(n=>n<=maxEdge+1e-7?1:Math.ceil((n-1e-7)/limit));
    if(counts.reduce((a,b)=>a*b,1)>125)throw first;
    const original=counts.map((count,axis)=>Array.from({length:count-1},(_,i)=>size[axis]*(i+1)/count));
    const candidates=[];
    for(let axis=0;axis<3;axis++)for(let i=0;i<original[axis].length;i++){
      const p=original[axis][i],prev=i?original[axis][i-1]:0,next=i+1<original[axis].length?original[axis][i+1]:size[axis];
      const low=Math.max(prev+0.01,next-limit),high=Math.min(next-0.01,prev+limit);
      for(const position of [low+0.01,high-0.01,(low+p)/2,(p+high)/2]){
        if(Math.abs(position-p)<0.01)continue;
        const plan=original.map(a=>a.slice());plan[axis][i]=position;candidates.push(plan);
      }
    }
    for(const [i,cutPlanes] of candidates.slice(0,6).entries()){
      onProgress({stage:'retry',current:i+1,total:Math.min(candidates.length,6)});
      try{return {...cutModel(M,solid,size,maxEdge,onProgress,{...options,cutPlanes}),fallbackUsed:true,cutPlanes};}
      catch(error){if(!String(error.message).includes('有切口放唔落安全的插銷窿')&&!String(error.message).includes('未能找到可連接的切口')&&!String(error.message).includes('插銷窿令切件分開')&&!String(error.message).includes('接合後零件超出打印機尺寸')&&!String(error.message).includes('公母榫的直線插入路徑受阻')&&!String(error.message).includes('互相穿插'))throw error;}
    }
    throw first;
  }
}

// Volume centroid for a homogeneous closed solid (not the centre of a sliced,
// partially filled print). Translate near the origin to reduce cancellation.
export function solidCentroid(solid) {
  const origin=solid.boundingBox().min, mesh=solid.getMesh(), vertices=mesh.vertProperties, triangles=mesh.triVerts, stride=mesh.numProp;
  let volume6=0, sx=0, sy=0, sz=0;
  for(let i=0;i<triangles.length;i+=3) {
    const coords=[];
    for(let j=0;j<3;j++){const k=triangles[i+j]*stride;coords.push([vertices[k]-origin[0],vertices[k+1]-origin[1],vertices[k+2]-origin[2]]);}
    const [a,b,c]=coords;
    const v=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
    volume6+=v;sx+=v*(a[0]+b[0]+c[0]);sy+=v*(a[1]+b[1]+c[1]);sz+=v*(a[2]+b[2]+c[2]);
  }
  if(!Number.isFinite(volume6)||Math.abs(volume6)<1e-12)throw Error('無法計算切件重心。');
  const result=[sx,sy,sz].map((n,i)=>origin[i]+n/(4*volume6));
  if(result.some(n=>!Number.isFinite(n)))throw Error('無法計算切件重心。');
  return result;
}

/** Conservative axis-aligned placement candidate, NOT a printability test.
 * Only considers bounding-box faces whose actual coplanar triangles include
 * the homogeneous centroid projection. Never rotates or changes the output. */
export function suggestPlacement(solid, centroid=solidCentroid(solid)) {
  const bounds=solid.boundingBox(), mesh=solid.getMesh(), vertices=mesh.vertProperties, triangles=mesh.triVerts, stride=mesh.numProp;
  const candidates=[];
  for(let axis=0;axis<3;axis++) for(const side of [-1,1]) {
    const other=[0,1,2].filter(i=>i!==axis), plane=side<0?bounds.min[axis]:bounds.max[axis];
    const epsilon=Math.max(1e-5,Math.min(0.001,(bounds.max[axis]-bounds.min[axis])*1e-7));
    let area=0, supported=false;
    for(let i=0;i<triangles.length;i+=3) {
      const p=[];
      for(let j=0;j<3;j++){const k=triangles[i+j]*stride;p.push([vertices[k],vertices[k+1],vertices[k+2]]);}
      if(p.some(v=>Math.abs(v[axis]-plane)>epsilon))continue;
      const [u,v]=other, cross=(a,b,q)=>(b[u]-a[u])*(q[v]-a[v])-(b[v]-a[v])*(q[u]-a[u]);
      const twice=cross(p[0],p[1],p[2]);if(Math.abs(twice)<1e-10)continue;
      area+=Math.abs(twice)/2;
      const d=[cross(p[0],p[1],centroid),cross(p[1],p[2],centroid),cross(p[2],p[0],centroid)];
      const tolerance=1e-8*Math.max(1,Math.abs(twice));
      if(d.every(x=>x>=-tolerance)||d.every(x=>x<=tolerance))supported=true;
    }
    if(supported && area>0)candidates.push({axis,side,area});
  }
  candidates.sort((a,b)=>b.area-a.area);
  return candidates[0]||null;
}

export function toGeometry(solid) {
  const mesh=solid.getMesh(), props=mesh.vertProperties, positions=new Float32Array(props.length/mesh.numProp*3);
  for(let i=0;i<positions.length/3;i++) for(let j=0;j<3;j++) positions[i*3+j]=props[i*mesh.numProp+j];
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setIndex(new THREE.BufferAttribute(mesh.triVerts,1));geometry.computeVertexNormals();return geometry;
}

// Preserve the input face IDs through booleans; new cut and pin faces are neutral.
export function colorsForSolid(solid, originalID, sourceColors) {
  const mesh=solid.getMesh(), out=new Array(mesh.triVerts.length/3).fill('#D0D0D0');
  for(let run=0;run<mesh.runOriginalID.length;run++) {
    if(mesh.runOriginalID[run]!==originalID) continue;
    for(let t=mesh.runIndex[run]/3;t<mesh.runIndex[run+1]/3;t++) {
      const c=sourceColors[mesh.faceID[t]];
      if(!c) throw Error('3MF 顏色資料與切件不符，已停止匯出。');
      out[t]=c;
    }
  }
  return out;
}
