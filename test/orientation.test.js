import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import JSZip from 'jszip';
import {STLLoader} from 'three/addons/loaders/STLLoader.js';
import {createArchive,placementRotation} from '../js/exporter.js';
import {read3MF} from '../js/three-mf.js';

test('all six candidate normals rotate down with a right-handed, reversible transform',()=>{
  for(let axis=0;axis<3;axis++)for(const side of [-1,1]){
    const matrix=placementRotation({axis,side}),normal=new THREE.Vector3().setComponent(axis,side).transformDirection(matrix);
    assert.ok(normal.distanceTo(new THREE.Vector3(0,0,-1))<1e-9);assert.equal(matrix.determinant(),1);
    const point=new THREE.Vector3(3,7,11),roundtrip=point.clone().applyMatrix4(matrix).applyMatrix4(matrix.clone().invert());assert.ok(point.distanceTo(roundtrip)<1e-9);
  }
});

test('oriented archives keep colors and supply inverse transform; missing base keeps orientation',async()=>{
 const source=new THREE.BoxGeometry(20,40,60);source.translate(100,200,300);
 const part={geometry:source,idx:[0,0,0],component:1,centroid:[100,200,300],placement:{axis:0,side:-1,area:2400},colors:Array.from({length:12},(_,i)=>i%2?'#FF0000':'#0000FF')};
 const none={...part,placement:null,colors:null};
 const blob=await createArchive([part,none],[],0,0.4,'pins',{autoOrient:true}),zip=await JSZip.loadAsync(await blob.arrayBuffer());
 const meta=JSON.parse(await zip.file('transforms.json').async('string'));assert.equal(meta.parts[0].candidateApplied,true);assert.equal(meta.parts[1].candidateApplied,false);
 const colored=await read3MF(await zip.file('parts/part-001.3mf').async('uint8array'));assert.deepEqual(colored.colors,part.colors);colored.geometry.computeBoundingBox();
 const size=colored.geometry.boundingBox.getSize(new THREE.Vector3());assert.deepEqual(size.toArray(),[60,40,20]);
 const matrix=new THREE.Matrix4().fromArray(meta.parts[0].rotationColumnMajor).invert(),min=new THREE.Vector3().fromArray(meta.parts[0].rotatedMin);
 const original=source.attributes.position,exported=colored.geometry.attributes.position;
 // 3MF reader expands indexed triangles; map each restored vertex to an original vertex.
 for(let i=0;i<exported.count;i++){
   const point=new THREE.Vector3().fromBufferAttribute(exported,i).add(min).applyMatrix4(matrix);let found=false;
   for(let j=0;j<original.count;j++)if(point.distanceTo(new THREE.Vector3().fromBufferAttribute(original,j))<1e-5){found=true;break;}
   assert.ok(found,'exported vertex can be restored to original position');
 }
 const raw=await zip.file('parts/part-002.stl').async('nodebuffer'),g=new STLLoader().parse(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));g.computeBoundingBox();assert.deepEqual(g.boundingBox.getSize(new THREE.Vector3()).toArray(),[20,40,60]);
 assert.match(await zip.file('README.txt').async('string'),/transforms.json/);g.dispose();colored.geometry.dispose();source.dispose();
});
