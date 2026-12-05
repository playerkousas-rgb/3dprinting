import {test} from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import {cutModel,cutWithFallback,solidFromGeometry,toGeometry,solidCentroid,suggestPlacement,assertNoPartIntersections,assertIntegratedInsertionPath,choosePuzzleTab} from '../js/geometry.js';
import * as THREE from 'three';
const M=await Module(); M.setup();
test('600 mm cube fits 180 mm limit and adapts holes to large interfaces',()=>{
  const source=new THREE.BoxGeometry(600,600,600);
  const {solid,size}=solidFromGeometry(M,source,600);
  const result=cutModel(M,solid,size,180);
  assert.equal(result.parts.length,64); assert.equal(result.jointCount,432);assert.ok(result.joints.every(j=>j.centers.length===3));
  const polygon=8*Math.sin(2*Math.PI/16);
  const holeVolume=polygon*(16*12 + 0.5*(4*0.5+0.5**2/3)); // bore plus 0.5 mm entrance chamfer
  for(const part of result.parts){const box=part.solid.boundingBox();for(let i=0;i<3;i++) assert.ok(box.max[i]-box.min[i]<=180.0001); assert.ok(part.holes>=6);assert.ok(Math.abs(part.solid.volume()-(150**3-part.holes*holeVolume))<0.1, 'holes remove expected volume');const geo=toGeometry(part.solid);assert.ok(geo.index.count>0);geo.dispose();part.solid.delete();}
  solid.delete();source.dispose();
});
test('invalid inputs fail closed',()=>{const solid=M.Manifold.cube([20,20,20]);assert.throws(()=>cutModel(M,solid,[20,20,20],0));solid.delete();});
test('thin cut face without room for pins refuses export',()=>{
  const solid=M.Manifold.cube([100,10,10]);
  assert.throws(()=>cutModel(M,solid,[100,10,10],50),/插銷窿/);solid.delete();
});
test('closed STL mesh over 200,000 triangles is not rejected by the old fixed cap',()=>{
 const geometry=new THREE.TorusGeometry(30,10,320,320).toNonIndexed();assert.ok(geometry.getAttribute('position').count/3>200000);
 const {solid}=solidFromGeometry(M,geometry,100);assert.ok(solid.volume()>0);solid.delete();geometry.dispose();
});
test('a connected U-shaped model becomes three connected printable components with pins',()=>{
  const arm1=M.Manifold.cube([240,25,40]);const raw=M.Manifold.cube([240,25,40]);const arm2=raw.translate([0,75,0]);raw.delete();
  const bridge=M.Manifold.cube([30,100,40]);const arms=arm1.add(arm2),u=arms.add(bridge);
  const result=cutModel(M,u,[240,100,40],120);
  assert.equal(result.parts.length,3);assert.equal(result.jointCount,4);assert.equal(result.joints.length,2);
  assert.deepEqual(result.parts.map(p=>p.holes).sort((a,b)=>a-b),[2,2,4]);
  for(const p of result.parts){const b=p.solid.boundingBox();for(let i=0;i<3;i++)assert.ok(b.max[i]-b.min[i]<=120.0001);p.solid.delete();}
  arm1.delete();arm2.delete();bridge.delete();arms.delete();u.delete();
});
test('separate input objects fail closed instead of exporting unconnected parts',()=>{
  const a=M.Manifold.cube([40,40,40]);const base=M.Manifold.cube([40,40,40]);const b=base.translate([100,0,0]);base.delete();const separated=a.add(b);
  assert.throws(()=>cutModel(M,separated,[140,40,40],70),/未能找到可連接的切口/);
  a.delete();b.delete();separated.delete();
});
test('two separated contact regions between the same parts get two pins each',()=>{
  const a=M.Manifold.cube([240,25,40]);const raw=M.Manifold.cube([240,25,40]);const b=raw.translate([0,75,0]);raw.delete();
  const left=M.Manifold.cube([30,100,40]),rb=M.Manifold.cube([30,100,40]),right=rb.translate([210,0,0]);rb.delete();
  const ab=a.add(b),abc=ab.add(left),shape=abc.add(right);const result=cutModel(M,shape,[240,100,40],120);
  assert.equal(result.parts.length,2);assert.equal(result.joints.length,2);assert.equal(result.jointCount,4);assert.deepEqual(result.parts.map(p=>p.holes),[4,4]);
  for(const p of result.parts)p.solid.delete();for(const m of [a,b,left,right,ab,abc,shape])m.delete();
});

test('larger contact area receives up to four well spaced pins',()=>{
  const shape=M.Manifold.cube([400,200,200]),result=cutModel(M,shape,[400,200,200],200);
  assert.equal(result.parts.length,2);assert.equal(result.jointCount,4);
  const centers=result.joints[0].centers;
  for(let i=0;i<centers.length;i++)for(let j=i+1;j<centers.length;j++)assert.ok(Math.hypot(centers[i][1]-centers[j][1],centers[i][2]-centers[j][2])>=12);
  for(const p of result.parts)p.solid.delete();shape.delete();
});

test('solid centroid is correct for translated and cut solids',()=>{
  const cube=M.Manifold.cube([20,40,60]), moved=cube.translate([100,200,300]);
  const center=solidCentroid(moved);for(const [actual,expected] of center.map((v,i)=>[v,[110,220,330][i]]))assert.ok(Math.abs(actual-expected)<1e-5);
  const hole=M.Manifold.cube([10,40,60]),remaining=cube.subtract(hole);const c=solidCentroid(remaining);
  assert.ok(Math.abs(c[0]-15)<1e-5);assert.ok(Math.abs(c[1]-20)<1e-5);assert.ok(Math.abs(c[2]-30)<1e-5);
  for(const m of [cube,moved,hole,remaining])m.delete();
});

test('hole entrances are tapered toward the seam on both sides of every axis',()=>{
  for(let axis=0;axis<3;axis++){
    const size=[40,40,40];size[axis]=100;
    const cube=M.Manifold.cube(size),result=cutModel(M,cube,size,50);
    const joint=result.joints[0],center=joint.centers[0],radial=(axis+1)%3;
    for(const [partIndex,side] of [[joint.a,-1],[joint.b,1]]){
      for(const [depth,shouldBeSolid] of [[0.1,false],[0.45,true],[1,true]]) {
        const point=[...center];point[axis]+=side*depth;point[radial]+=4.25;
        const sphere=M.Manifold.sphere(0.02,12),probe=sphere.translate(point);sphere.delete();
        const overlap=result.parts[partIndex].solid.intersect(probe);
        assert.equal(overlap.volume()>probe.volume()*0.9,shouldBeSolid,`axis ${axis}, side ${side}, depth ${depth}`);
        overlap.delete();probe.delete();
      }
    }
    for(const part of result.parts)part.solid.delete();cube.delete();
  }
});

test('placement candidate uses a real planar supporting face, otherwise returns none',()=>{
  const cube=M.Manifold.cube([20,40,60]), moved=cube.translate([100,200,300]);
  const advice=suggestPlacement(moved);assert.equal(advice.axis,0);assert.equal(advice.side,-1);assert.ok(Math.abs(advice.area-2400)<0.01);
  const sphere=M.Manifold.sphere(20,24);assert.equal(suggestPlacement(sphere),null);
  for(const m of [cube,moved,sphere])m.delete();
});

test('integrated pegs fit printer dimensions and do not intersect mating parts',()=>{
  for(let axis=0;axis<3;axis++){
    const size=[40,40,40];size[axis]=100;const cube=M.Manifold.cube(size);
    const r=cutModel(M,cube,size,60,()=>{},{jointType:'integrated',clearance:0.4});assert.equal(r.insertionChecked,true);
    assert.equal(r.parts.length,2);assert.equal(r.jointCount,0);assert.equal(r.connectorCount,2);
    assert.equal(r.joints[0].type,'integrated');
    for(const p of r.parts){const box=p.solid.boundingBox();for(let i=0;i<3;i++)assert.ok(box.max[i]-box.min[i]<=60.0001);}
    const inter=r.parts[0].solid.intersect(r.parts[1].solid);assert.ok(inter.volume()<1e-5);inter.delete();
    const j=r.joints[0],a=r.parts[j.a].solid.boundingBox(),b=r.parts[j.b].solid.boundingBox();
    assert.ok(a.max[axis]>50+7.59);assert.ok(Math.abs(b.min[axis]-50)<1e-4);
    for(const p of r.parts)p.solid.delete();cube.delete();
  }
});

test('integrated connector reserves printer space for protrusions',()=>{
  const size=[360,40,40],cube=M.Manifold.cube(size),r=cutModel(M,cube,size,180,()=>{},{jointType:'integrated',clearance:0.4});
  assert.equal(r.parts.length,3);assert.equal(r.counts[0],3);for(const p of r.parts){const b=p.solid.boundingBox();assert.ok(b.max[0]-b.min[0]<=180);p.solid.delete();}cube.delete();
});

test('multi-axis integrated pegs fit in assembled pose but do not claim a checked insertion path',()=>{
  const solid=M.Manifold.cube([100,100,100]);const r=cutModel(M,solid,[100,100,100],60,()=>{},{jointType:'integrated',clearance:0.4});
  assert.equal(r.parts.length,8);assert.equal(r.insertionChecked,false);assert.ok(r.joints.some(j=>j.axis===0)&&r.joints.some(j=>j.axis===1)&&r.joints.some(j=>j.axis===2));assertNoPartIntersections(r.parts);for(const p of r.parts){const b=p.solid.boundingBox();assert.ok(b.max.every((v,i)=>v-b.min[i]<=60.0001));p.solid.delete();}solid.delete();
});


test('assembled collision validation rejects overlapping pieces but allows touching faces',()=>{
  const a=M.Manifold.cube([20,20,20]),raw=M.Manifold.cube([20,20,20]);
  const touching=raw.translate([20,0,0]),colliding=raw.translate([19,0,0]),apart=raw.translate([50,0,0]);
  assert.doesNotThrow(()=>assertNoPartIntersections([{solid:a},{solid:touching},{solid:apart}]));
  assert.throws(()=>assertNoPartIntersections([{solid:a},{solid:colliding}]),/互相穿插/);
  for(const m of [a,raw,touching,colliding,apart])m.delete();
});

test('integrated U-shaped model with multi-component cells exposes unchecked insertion',()=>{
  const a=M.Manifold.cube([240,25,40]),base=M.Manifold.cube([240,25,40]),b=base.translate([0,75,0]),bridge=M.Manifold.cube([30,100,40]),ab=a.add(b),shape=ab.add(bridge);
  const r=cutModel(M,shape,[240,100,40],140,()=>{},{jointType:'integrated',clearance:0.4});assert.equal(r.parts.length,3);assert.equal(r.insertionChecked,false);assertNoPartIntersections(r.parts);for(const p of r.parts)p.solid.delete();
  for(const m of [a,base,b,bridge,ab,shape])m.delete();
});

test('straight insertion sweep detects obstruction not visible in assembled position',()=>{
  const peg=M.Manifold.cylinder(7.6,3.8,3.8,16),moved=peg.translate([0,0,0]),obstacleBase=M.Manifold.cube([2,2,2]),obstacle=obstacleBase.translate([-1,-1,-5]);
  assertNoPartIntersections([{solid:moved},{solid:obstacle}]);
  assert.throws(()=>assertIntegratedInsertionPath(M,[{idx:[0,0,0],solid:moved},{idx:[0,0,1],solid:obstacle}],[{a:0,b:1,axis:2,centers:[[0,0,0]]}],0.4),/直線插入路徑受阻/);
  for(const m of [peg,moved,obstacleBase,obstacle])m.delete();
});

test('single-axis chain has collision-free sampled straight insertion at clearance limits',()=>{
 for(let axis=0;axis<3;axis++)for(const clearance of [0,1]){
  const size=[40,40,40];size[axis]=160;const cube=M.Manifold.cube(size);
  const r=cutModel(M,cube,size,60,()=>{},{jointType:'integrated',clearance});
  const ordered=[...r.parts].sort((a,b)=>a.idx[axis]-b.idx[axis]);assert.equal(ordered.length,4);
  for(let i=1;i<ordered.length;i++)for(const distance of [0,0.1,2,4,7.59,8,15,60,200]){
   const shift=[0,0,0];shift[axis]=distance;const moving=ordered[i].solid.translate(shift);
   for(let j=0;j<i;j++){const overlap=moving.intersect(ordered[j].solid);assert.ok(overlap.volume()<1e-5,`axis ${axis}, clearance ${clearance}, shift ${distance}`);overlap.delete();}moving.delete();
  }
  for(const p of r.parts)p.solid.delete();cube.delete();
 }
});

test('dovetail cuboids fit and slide together on every axis with clearance extremes',()=>{
 for(let axis=0;axis<3;axis++)for(const clearance of [0,0.4,1]){
  const size=[40,40,40];size[axis]=100;const cube=M.Manifold.cube(size);
  const r=cutModel(M,cube,size,60,()=>{},{jointType:'dovetail',clearance});assert.equal(r.parts.length,2);assert.equal(r.jointCount,0);assert.equal(r.connectorCount,1);
  const j=r.joints[0];assert.equal(j.axis,axis);assert.equal(j.slideAxis,(axis+1)%3);
  for(const p of r.parts){const b=p.solid.boundingBox();for(let i=0;i<3;i++)assert.ok(b.max[i]-b.min[i]<=60.0001);}
  for(const distance of [0,0.1,2,10,39,40,60]){const d=[0,0,0];d[j.slideAxis]=distance;const moved=r.parts[1].solid.translate(d),overlap=moved.intersect(r.parts[0].solid);assert.ok(overlap.volume()<1e-5,`axis ${axis} clearance ${clearance} shift ${distance}`);overlap.delete();moved.delete();}
  for(const p of r.parts)p.solid.delete();cube.delete();
 }
});

test('dovetail refuses non-cuboids, multiple axes, and pieces that are too long',()=>{
 const cube=M.Manifold.cube([100,40,40]),hole=M.Manifold.sphere(5,16),move=hole.translate([20,20,20]),hollow=cube.subtract(move);
 assert.throws(()=>cutModel(M,hollow,[100,40,40],60,()=>{},{jointType:'dovetail'}),/完整實心長方體/);
 const large=M.Manifold.cube([160,40,40]),multi=M.Manifold.cube([100,100,40]);
 assert.throws(()=>cutModel(M,large,[160,40,40],60,()=>{},{jointType:'dovetail'}),/尺寸不足或超過/);
 assert.throws(()=>cutModel(M,multi,[100,100,40],60,()=>{},{jointType:'dovetail'}),/一個方向/);
 for(const m of [cube,hole,move,hollow,large,multi])m.delete();
});

test('dovetail engages in cut-normal direction but slides along its rail',()=>{
 const cube=M.Manifold.cube([100,40,40]),r=cutModel(M,cube,[100,40,40],60,()=>{},{jointType:'dovetail',clearance:0.4});
 const shifted=r.parts[1].solid.translate([1,0,0]),collision=shifted.intersect(r.parts[0].solid);assert.ok(collision.volume()>0.1);collision.delete();shifted.delete();
 for(const p of r.parts)p.solid.delete();cube.delete();
});

test('invalid mesh coordinates, malformed triangles and indexes fail before solid conversion',()=>{
 const invalid=new THREE.BoxGeometry(10,10,10);invalid.attributes.position.setX(0,NaN);assert.throws(()=>solidFromGeometry(M,invalid,100),/無效頂點/);invalid.dispose();
 const short=new THREE.BufferGeometry();short.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0,0,0,1],3));assert.throws(()=>solidFromGeometry(M,short,100),/三角面資料/);short.dispose();
 const indexed=new THREE.BoxGeometry(10,10,10);indexed.index.setX(0,999);assert.throws(()=>solidFromGeometry(M,indexed,100),/索引無效/);indexed.dispose();
 const tooLarge=new THREE.BoxGeometry(10,10,10);tooLarge.attributes.position.setX(0,3e38);tooLarge.attributes.position.setX(1,-3e38);assert.throws(()=>solidFromGeometry(M,tooLarge,100),/尺寸無效/);tooLarge.dispose();
 const ok=new THREE.BoxGeometry(10,10,10);assert.throws(()=>solidFromGeometry(M,ok,100,['#FFFFFF']),/顏色資料/);ok.dispose();
});

test('no connectors exports thin and disconnected cut components without pin restrictions',()=>{
 const s=M.Manifold.cube([100,8,8]);const r=cutModel(M,s,[100,8,8],50,()=>{},{jointType:'none'});assert.equal(r.parts.length,2);assert.equal(r.jointCount,0);assert.equal(r.joints.length,0);assert.ok(Math.abs(r.parts.reduce((a,p)=>a+p.solid.volume(),0)-s.volume())<1e-5);for(const p of r.parts)p.solid.delete();s.delete();
});
test('vertical puzzle cuts interlock within bed, preserve volume, support relief and optional minimum height',()=>{
 const base=M.Manifold.cube([100,100,12]),hillRaw=M.Manifold.sphere(22,24),hill=hillRaw.translate([50,50,22]);hillRaw.delete();const solid=base.add(hill);base.delete();hill.delete();const size=[100,100,44];
 assert.throws(()=>cutModel(M,solid,size,60,()=>{},{jointType:'puzzle',puzzleMinHeight:45}),/高度/);
 const result=cutModel(M,solid,size,60,()=>{},{jointType:'puzzle',clearance:0});assert.equal(result.parts.length,4);assert.equal(result.jointCount,0);assert.ok(Math.abs(result.parts.reduce((n,p)=>n+p.solid.volume(),0)-solid.volume())<0.05);
 for(const p of result.parts){const b=p.solid.boundingBox();assert.ok(b.max.every((v,i)=>v-b.min[i]<=60.00001));}assertNoPartIntersections(result.parts);assert.ok(result.parts[0].solid.boundingBox().max[0]>50);for(const p of result.parts)p.solid.delete();const spaced=cutModel(M,solid,size,60,()=>{},{jointType:'puzzle',clearance:0.4});assert.equal(spaced.parts.length,4);assert.ok(spaced.parts.reduce((n,p)=>n+p.solid.volume(),0)<solid.volume());assertNoPartIntersections(spaced.parts);for(const p of spaced.parts)p.solid.delete();solid.delete();
});

test('small solid seam can fall back to a safely contained single separate pin',()=>{
 const solid=M.Manifold.cube([100,20,20]),r=cutModel(M,solid,[100,20,20],60);assert.equal(r.parts.length,2);assert.equal(r.jointCount,1);assert.equal(r.joints[0].centers.length,1);for(const p of r.parts)p.solid.delete();solid.delete();
});

test('tall irregular model receives vertical puzzle cuts and printable horizontal layers',()=>{
 const body=M.Manifold.cube([100,100,100]),r=cutModel(M,body,[100,100,100],60,()=>{},{jointType:'puzzle',clearance:0});assert.equal(r.parts.length,8);assert.deepEqual(r.counts,[2,2,2]);assert.ok(Math.abs(r.parts.reduce((n,p)=>n+p.solid.volume(),0)-body.volume())<0.1);for(const p of r.parts){const b=p.solid.boundingBox();assert.ok(b.max.every((v,i)=>v-b.min[i]<=60.0001));p.solid.delete();}body.delete();
});

test('puzzle cuts preserve an irregular solid without requiring a flat base',()=>{
 const raw=M.Manifold.sphere(45,24),solid=raw.translate([45,45,45]);raw.delete();const r=cutModel(M,solid,[90,90,90],60,()=>{},{jointType:'puzzle',clearance:0});assert.ok(r.parts.length>1);assert.ok(Math.abs(r.parts.reduce((sum,p)=>sum+p.solid.volume(),0)-solid.volume())<0.1);for(const p of r.parts){const b=p.solid.boundingBox();assert.ok(b.max.every((v,i)=>v-b.min[i]<=60.0001));p.solid.delete();}solid.delete();
});

test('small single-axis seam can use one integral round peg',()=>{
 const solid=M.Manifold.cube([100,20,20]),r=cutModel(M,solid,[100,20,20],60,()=>{},{jointType:'integrated'});assert.equal(r.parts.length,2);assert.equal(r.connectorCount,1);assert.equal(r.joints[0].centers.length,1);assertNoPartIntersections(r.parts);for(const p of r.parts)p.solid.delete();solid.delete();
});

test('puzzle tab placement favours material on both sides rather than a fixed seam midpoint',()=>{
 const foot=M.Manifold.cube([100,40,20]),stem=M.Manifold.cube([20,100,20]),solid=foot.add(stem);foot.delete();stem.delete();const result=choosePuzzleTab(M,solid,0,50,0,100,14,20);assert.equal(result.fraction,0.375);assert.ok(result.score>0);solid.delete();
});

test('explicit nonuniform cut planes place pins at the requested seam and enforce printer bounds',()=>{
  const shape=M.Manifold.cube([100,40,40]);
  for(const jointType of ['none','pins','integrated']){
    const result=cutModel(M,shape,[100,40,40],70,()=>{},{jointType,cutPlanes:[[40],[],[]]});
    assert.equal(result.parts.length,2);
    if(jointType!=='none')assert.ok(result.joints[0].centers.every(c=>Math.abs(c[0]-40)<1e-5));
    for(const p of result.parts){const b=p.solid.boundingBox();assert.ok(b.max.every((v,i)=>v-b.min[i]<=70+1e-5));p.solid.delete();}
  }
  for(const planes of [[[20],[],[]],[[60,40],[],[]],[[100],[],[]],[[NaN],[],[]]])assert.throws(()=>cutModel(M,shape,[100,40,40],70,()=>{},{jointType:'pins',cutPlanes:planes}));
  assert.throws(()=>cutModel(M,shape,[100,40,40],70,()=>{},{jointType:'puzzle',cutPlanes:[[50],[],[]]}),/不支援/);
  shape.delete();
});


test('fallback moves a cut away from a narrow neck only when safe connector validation succeeds',()=>{
 const left=M.Manifold.cube([48,40,40]),r=M.Manifold.cube([48,40,40]),right=r.translate([52,0,0]);r.delete();
 const n=M.Manifold.cube([4,8,8]),neck=n.translate([48,16,16]);n.delete();const tmp=left.add(neck),shape=tmp.add(right);
 assert.throws(()=>cutModel(M,shape,[100,40,40],70,()=>{},{jointType:'pins'}),/插銷窿/);
 const result=cutWithFallback(M,shape,[100,40,40],70,()=>{},{jointType:'pins'});assert.equal(result.fallbackUsed,true);assert.equal(result.parts.length,2);assert.ok(result.joints[0].centers[0][0]<48||result.joints[0].centers[0][0]>52);
 for(const p of result.parts){const b=p.solid.boundingBox();assert.ok(b.max.every((v,i)=>v-b.min[i]<=70+1e-5));p.solid.delete();}for(const x of [left,right,neck,tmp,shape])x.delete();
});

test('fallback never exports a thin part when no candidate can hold a connector',()=>{
 const solid=M.Manifold.cube([100,8,8]);let retries=0;
 assert.throws(()=>cutWithFallback(M,solid,[100,8,8],70,p=>{if(p.stage==='retry')retries++;},{jointType:'pins'}),/插銷窿/);
 assert.ok(retries>0&&retries<=6);solid.delete();
});
