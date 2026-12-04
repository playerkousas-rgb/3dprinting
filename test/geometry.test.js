import {test} from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import {cutModel,solidFromGeometry,toGeometry} from '../js/geometry.js';
import * as THREE from 'three';
const M=await Module(); M.setup();
test('600 mm cube fits 180 mm limit and has two holes per interface',()=>{
  const source=new THREE.BoxGeometry(600,600,600);
  const {solid,size}=solidFromGeometry(M,source,600);
  const result=cutModel(M,solid,size,180);
  assert.equal(result.parts.length,64); assert.equal(result.jointCount,288);
  const holeVolume=8*16*Math.sin(2*Math.PI/16)*12; // area of 16-sided polygon, radius 4, times depth 12
  for(const part of result.parts){const box=part.solid.boundingBox();for(let i=0;i<3;i++) assert.ok(box.max[i]-box.min[i]<=180.0001); assert.ok(part.holes>=6);assert.ok(Math.abs(part.solid.volume()-(150**3-part.holes*holeVolume))<0.1, 'holes remove expected volume');const geo=toGeometry(part.solid);assert.ok(geo.index.count>0);geo.dispose();part.solid.delete();}
  solid.delete();source.dispose();
});
test('invalid inputs fail closed',()=>{const solid=M.Manifold.cube([20,20,20]);assert.throws(()=>cutModel(M,solid,[20,20,20],0));solid.delete();});
test('thin cut face without room for pins refuses export',()=>{
  const solid=M.Manifold.cube([100,10,10]);
  assert.throws(()=>cutModel(M,solid,[100,10,10],50),/插銷窿/);solid.delete();
});
