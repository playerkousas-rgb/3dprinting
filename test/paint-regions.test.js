import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry} from 'three';
import {coplanarRegion} from '../js/paint-regions.js';
test('selects the two triangles of a cube face, not other faces',()=>{
  const box=new BoxGeometry(20,20,20).toNonIndexed();
  const selected=coplanarRegion(box.attributes.position.array,0);
  assert.deepEqual(selected.sort((a,b)=>a-b),[0,1]);
  assert.throws(()=>coplanarRegion(box.attributes.position.array,12));box.dispose();
});
test('does not jump across gaps or vertex-only contact',()=>{
  const p=new Float32Array([0,0,0, 1,0,0, 0,1,0, 1,0,0, 2,0,0, 2,1,0]);
  assert.deepEqual(coplanarRegion(p,0),[0]);
});

test('selection does not overwrite a neighboring pre-colored face',()=>{
  const box=new BoxGeometry(20,20,20).toNonIndexed(), colors=Array(12).fill('#AAAAAA');colors[1]='#0000FF';
  assert.deepEqual(coplanarRegion(box.attributes.position.array,0,5,colors),[0]);box.dispose();
});
