import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyFaceColorRules} from '../js/color-rules.js';
test('arbitrary source triangles can be grouped, recolored and reset without mutating input',()=>{
  const original=['#123456','#AAAAAA','#BBBBBB','#CCCCCC'],rules=[{label:'hat',color:'#ffdd00',faceIndices:[0,2]},{label:'shirt',color:'#0044ff',faceIndices:[1]}];
  const out=applyFaceColorRules(4,original,rules);
  assert.deepEqual(out.colors,['#FFDD00','#0044FF','#FFDD00','#CCCCCC']);assert.equal(out.faceCount,3);assert.equal(out.rules[0].label,'hat');assert.deepEqual(original,['#123456','#AAAAAA','#BBBBBB','#CCCCCC']);
  assert.deepEqual(applyFaceColorRules(4,original,[]).colors,original);assert.equal(applyFaceColorRules(4,null,[]).colors,null);
});
test('invalid and overlapping face rules reject the entire request',()=>{
  const original=['#FF0000','#00FF00'];
  for(const rules of [[{label:'hat',color:'#ffffff',faceIndices:[-1]}],[{label:'hat',color:'#ffffff',faceIndices:[2]}],[{label:'hat',color:'#ffffff',faceIndices:[0,0]}],[{label:'x',color:'#f00',faceIndices:[0]}],[{label:'x',color:'#ffffff',faceIndices:[0]},{label:'y',color:'#000000',faceIndices:[0]}]])assert.throws(()=>applyFaceColorRules(2,original,rules));
  assert.deepEqual(original,['#FF0000','#00FF00']);
});
