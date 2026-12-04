// Geometry processing is deliberately fail-closed when joints cannot fit.
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';

export function solidFromGeometry(M, input, target) {
  if (!Number.isFinite(target) || target <= 0 || target > 5000) throw Error('目標尺寸必須介乎 0 至 5000 mm。');
  if (!input.attributes.position || input.attributes.position.count > 600000) throw Error('STL 超過 20 萬個三角面，請先簡化模型。');
  const geometry = input.clone();
  for (const name of Object.keys(geometry.attributes)) if (name !== 'position') geometry.deleteAttribute(name);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox, size = box.getSize(new THREE.Vector3());
  const longest = Math.max(size.x,size.y,size.z);
  if (!Number.isFinite(longest) || longest <= 0 || !Number.isFinite(box.min.x + box.min.y + box.min.z)) throw Error('STL 尺寸無效。');
  geometry.translate(-box.min.x,-box.min.y,-box.min.z);
  geometry.scale(target/longest,target/longest,target/longest);
  const welded = mergeVertices(geometry, 0.00001);
  const positions = welded.getAttribute('position').array;
  const indices = welded.index.array;
  let solid;
  try { solid = new M.Manifold(new M.Mesh({numProp:3, vertProperties: new Float32Array(positions), triVerts:new Uint32Array(indices)})); }
  catch { throw Error('STL 必須係封閉、方向正確、無破面的實心模型；請先修復 STL。'); }
  if (solid.isEmpty() || solid.volume() <= 0) throw Error('STL 唔係有效的封閉實心模型。');
  geometry.dispose(); welded.dispose();
  return {solid, size:[size.x,size.y,size.z].map(n=>n*target/longest)};
}

export function cutModel(M, solid, size, maxEdge) {
  if (!Number.isFinite(maxEdge) || maxEdge < 30 || maxEdge > 5000) throw Error('打印機最大邊長必須介乎 30 至 5000 mm。');
  const counts=size.map(n=>Math.max(1,Math.ceil((n-1e-7)/maxEdge)));
  if (counts.reduce((a,b)=>a*b,1)>125) throw Error('格仔超過 125 格，請增加打印機尺寸或縮小模型。');
  const width=size.map((n,i)=>n/counts[i]);
  const parts=[], map=new Map();
  for(let z=0;z<counts[2];z++) for(let y=0;y<counts[1];y++) for(let x=0;x<counts[0];x++) {
    const idx=[x,y,z], corner=idx.map((n,i)=>n*width[i]);
    const box=M.Manifold.cube(width).translate(corner);
    const piece=solid.intersect(box); box.delete();
    if(piece.isEmpty() || piece.volume() < 1e-6) {piece.delete(); continue;}
    const components=piece.decompose(); const disconnected=components.length !== 1; for(const c of components)c.delete();
    if(disconnected){piece.delete();for(const p of parts)p.solid.delete();throw Error('切件包含互不連接的實體，暫不能安全匯出；請先修整模型。');}
    const p={idx, solid:piece, holes:0}; parts.push(p); map.set(idx.join(','),p);
  }
  let jointCount=0;
  const fail=()=>{ for(const p of parts)p.solid.delete(); throw Error('有切口放唔落兩個插銷窿，已停止匯出。請調整尺寸或先修整模型；暫不支援薄壁及細小切面。'); };
  for(const a of parts) for(let axis=0;axis<3;axis++) {
    const next=[...a.idx]; next[axis]++; const b=map.get(next.join(',')); if(!b) continue;
    const other=[0,1,2].filter(i=>i!==axis), plane=(a.idx[axis]+1)*width[axis];
    // An overlap with a thin slab indicates actual material crossing this interface.
    const slabSize=[...width]; slabSize[axis]=0.2;
    const slabPos=a.idx.map((n,i)=>n*width[i]); slabPos[axis]=plane-0.1;
    const slab=M.Manifold.cube(slabSize).translate(slabPos), cross=solid.intersect(slab); slab.delete();
    const area=cross.volume(); cross.delete(); if(area < 1e-7) continue;
    const candidates=[];
    for(let i=1;i<=7;i++) for(let j=1;j<=7;j++) {
      const c=[0,0,0];c[axis]=plane;c[other[0]]=(a.idx[other[0]]+i/8)*width[other[0]];c[other[1]]=(a.idx[other[1]]+j/8)*width[other[1]];
      if(other.some(k=>c[k]-a.idx[k]*width[k]<6 || (a.idx[k]+1)*width[k]-c[k]<6)) continue;
      // Probe a larger cylinder to reserve 1 mm of material around and behind the hole.
      let probe=M.Manifold.cylinder(26,5,5,16,true);
      if(axis===0){const r=probe.rotate([0,90,0]);probe.delete();probe=r;} else if(axis===1){const r=probe.rotate([90,0,0]);probe.delete();probe=r;}
      const moved=probe.translate(c);probe.delete(); probe=moved;
      const ia=a.solid.intersect(probe), ib=b.solid.intersect(probe); const ratio=(ia.volume()+ib.volume())/probe.volume();ia.delete();ib.delete();probe.delete();
      if(ratio > 0.9999) candidates.push(c);
    }
    let pair=null, best=0;
    for(const c of candidates) for(const d of candidates) {const dist=Math.hypot(c[other[0]]-d[other[0]],c[other[1]]-d[other[1]]);if(dist>best){best=dist;pair=[c,d];}}
    if(!pair || best<12) fail();
    for(const c of pair) {
      let hole=M.Manifold.cylinder(24,4,4,16,true);
      if(axis===0){const r=hole.rotate([0,90,0]);hole.delete();hole=r;} else if(axis===1){const r=hole.rotate([90,0,0]);hole.delete();hole=r;}
      const h=hole.translate(c);hole.delete();
      const aa=a.solid.subtract(h), bb=b.solid.subtract(h); a.solid.delete();b.solid.delete();a.solid=aa;b.solid=bb;h.delete(); a.holes++;b.holes++;jointCount++;
    }
  }
  return {parts, jointCount, counts};
}

export function toGeometry(solid) {
  const mesh=solid.getMesh(), props=mesh.vertProperties, positions=new Float32Array(props.length/mesh.numProp*3);
  for(let i=0;i<positions.length/3;i++) for(let j=0;j<3;j++) positions[i*3+j]=props[i*mesh.numProp+j];
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setIndex(new THREE.BufferAttribute(mesh.triVerts,1));geometry.computeVertexNormals();return geometry;
}
