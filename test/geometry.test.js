import {test} from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import {cutModel,solidFromGeometry,toGeometry,solidCentroid,suggestPlacement,assertNoPartIntersections,assertIntegratedInsertionPath} from '../js/geometry.js';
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
    const r=cutModel(M,cube,size,60,()=>{},{jointType:'integrated',clearance:0.4});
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

test('integrated option refuses splits on multiple axes rather than claiming they assemble',()=>{
  const solid=M.Manifold.cube([100,100,100]);
  assert.throws(()=>cutModel(M,solid,[100,100,100],60,()=>{},{jointType:'integrated',clearance:0.4}),/單一切分方向/);
  solid.delete();
});


test('assembled collision validation rejects overlapping pieces but allows touching faces',()=>{
  const a=M.Manifold.cube([20,20,20]),raw=M.Manifold.cube([20,20,20]);
  const touching=raw.translate([20,0,0]),colliding=raw.translate([19,0,0]),apart=raw.translate([50,0,0]);
  assert.doesNotThrow(()=>assertNoPartIntersections([{solid:a},{solid:touching},{solid:apart}]));
  assert.throws(()=>assertNoPartIntersections([{solid:a},{solid:colliding}]),/互相穿插/);
  for(const m of [a,raw,touching,colliding,apart])m.delete();
});

test('integrated option rejects a multi-component U-shaped cell',()=>{
  const a=M.Manifold.cube([240,25,40]),base=M.Manifold.cube([240,25,40]),b=base.translate([0,75,0]),bridge=M.Manifold.cube([30,100,40]),ab=a.add(b),shape=ab.add(bridge);
  assert.throws(()=>cutModel(M,shape,[240,100,40],140,()=>{},{jointType:'integrated',clearance:0.4}),/同一格有多件/);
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
