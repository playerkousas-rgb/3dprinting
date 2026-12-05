import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCanvasBridge,requestedParentOrigin} from '../js/canvas-bridge.js';
test('parent origin requires an exact HTTPS origin, with localhost for development',()=>{
  assert.equal(requestedParentOrigin('?embed=1&parentOrigin=https%3A%2F%2Fexample.org'),'https://example.org');
  assert.equal(requestedParentOrigin('?embed=1&parentOrigin=http%3A%2F%2Flocalhost%3A5173'),'http://localhost:5173');
  for(const q of ['?embed=1&parentOrigin=null','?embed=1&parentOrigin=https%3A%2F%2Fexample.org%2F','?embed=1&parentOrigin=http%3A%2F%2Fexample.org','?parentOrigin=https%3A%2F%2Fexample.org'])assert.equal(requestedParentOrigin(q),null);
});
test('bridge requires exact parent, origin and random session; rejects invalid commands and closes',async()=>{
  let handler,closed=0;globalThis.window={addEventListener:(t,h)=>{handler=h;},removeEventListener:()=>{handler=null;}};
  const sent=[],parent={postMessage:(m,o)=>sent.push({m,o})};let disposed=0,called=0;
  const api={cancel:()=>{},dispose:()=>disposed++,getSourceMesh:()=>{called++;return {positions:new Float32Array([1,2,3]),triangleCount:0};},setTargetSize:()=>called++,setMaxEdge:()=>called++,setClearance:()=>called++,setJointType:()=>called++};
  const bridge=createCanvasBridge({api,parent,origin:'https://trusted.example',session:'random-session',onClose:()=>closed++});
  assert.equal(sent[0].m.type,'ready');assert.equal(sent[0].o,'https://trusted.example');
  const msg={channel:'scout.colorcut',version:1,session:'random-session',id:'1',type:'source'};
  for(const wrong of [{source:{},origin:'https://trusted.example',data:msg},{source:parent,origin:'https://evil.example',data:msg},{source:parent,origin:'https://trusted.example',data:{...msg,session:'wrong'}}])await handler(wrong);
  assert.equal(called,0);assert.equal(sent.length,1);
  await handler({source:parent,origin:'https://trusted.example',data:msg});assert.equal(called,1);assert.equal(sent.at(-1).m.type,'result');
  await handler({source:parent,origin:'https://trusted.example',data:{...msg,type:'configure',target:600,maxEdge:1,clearance:0.4}});assert.equal(sent.at(-1).m.type,'error');assert.equal(called,1);
  await handler({source:parent,origin:'https://trusted.example',data:{...msg,type:'configure',target:600,maxEdge:180,clearance:0.4,jointType:'bad'}});assert.equal(sent.at(-1).m.type,'error');assert.equal(called,1,'invalid joint must not partially update settings');
  await handler({source:parent,origin:'https://trusted.example',data:{...msg,type:'configure',target:600,maxEdge:180,clearance:0.4,jointType:'integrated'}});assert.equal(sent.at(-1).m.type,'result');assert.equal(called,5);
  await handler({source:parent,origin:'https://trusted.example',data:{...msg,type:'configure',target:100,maxEdge:60,clearance:0.4,jointType:'dovetail'}});assert.equal(sent.at(-1).m.type,'result');assert.equal(called,9);
  bridge.close();assert.equal(disposed,1);assert.equal(closed,1);assert.equal(handler,null);delete globalThis.window;
});

test('preview failures are reported without falsely claiming a completed mutation failed',async()=>{
 let handler;globalThis.window={addEventListener:(t,h)=>{handler=h;},removeEventListener:()=>{handler=null;}};
 const sent=[],parent={postMessage:m=>sent.push(m)},api={setFaceColors:async()=>({faceCount:2,ruleCount:1}),getColorRules:()=>[],resetColors:async()=>{},autoCut:async()=>({parts:[{}],pinCount:2}),getPreviewParts:()=>[],cancel:()=>{},dispose:()=>{}};
 const bridge=createCanvasBridge({api,parent,origin:'https://trusted.example',session:'session',onColors:()=>{throw Error('preview failed');},onSplit:()=>{throw Error('preview failed');}});
 for(const type of ['face-colors','reset-colors','split']){await handler({source:parent,origin:'https://trusted.example',data:{channel:'scout.colorcut',version:1,session:'session',id:type,type,rules:[]}});assert.equal(sent.at(-1).type,'result');assert.equal(sent.at(-1).result.previewError,true);}
 assert.equal(sent.find(m=>m.id==='face-colors').result.faceCount,2);assert.equal(sent.find(m=>m.id==='split').result.pinCount,2);bridge.close();delete globalThis.window;
});

test('model info and cut plane commands are origin scoped, validated and copied',async()=>{
 let handler;globalThis.window={addEventListener:(t,h)=>{handler=h;},removeEventListener:()=>{}};
 const sent=[],parent={postMessage:m=>sent.push(m)},sets=[],api={getModelInfo:()=>({scale:2,sourceBounds:{min:[1,2,3],max:[51,42,33]}}),setCutPlanes:p=>sets.push(p),cancel:()=>{},dispose:()=>{}};
 const bridge=createCanvasBridge({api,parent,origin:'https://trusted.example',session:'s'});
 const call=async(type,data={})=>handler({source:parent,origin:'https://trusted.example',data:{channel:'scout.colorcut',version:1,session:'s',id:type,type,...data}});
 await call('model-info');assert.equal(sent.at(-1).result.scale,2);
 for(const planes of [[[30,20],[],[]],[[NaN],[],[]],[[1]],[[0],[],[]]]){await call('cut-planes',{planes});assert.equal(sent.at(-1).type,'error');}
 assert.equal(sets.length,0);const planes=[[40],[],[]];await call('cut-planes',{planes});assert.equal(sent.at(-1).type,'result');planes[0][0]=99;assert.equal(sets[0][0][0],40);
 await call('cut-planes',{planes:null});assert.equal(sets[1],null);bridge.close();delete globalThis.window;
});
