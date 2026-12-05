import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import JSZip from 'jszip';
import Module from 'manifold-3d';
import {make3MF,read3MF} from '../js/three-mf.js';
import {solidFromGeometry,cutModel,toGeometry,colorsForSolid} from '../js/geometry.js';
const M=await Module();M.setup();
test('3MF triangle colours survive cutting and output, new cut faces are neutral',async()=>{
 const cube=new THREE.BoxGeometry(100,100,100);const colors=Array.from({length:12},(_,i)=>i%2?'#FF0000':'#0000FF');
 const bytes=await make3MF(cube,colors);const source=await read3MF(bytes);assert.deepEqual(source.colors,colors);
 const {solid,colorID,size}=solidFromGeometry(M,source.geometry,100,source.colors);
 const result=cutModel(M,solid,size,60);assert.equal(result.parts.length,8);
 let red=0,blue=0,neutral=0;
 for(const p of result.parts){const partColors=colorsForSolid(p.solid,colorID,source.colors);assert.equal(partColors.length,p.solid.getMesh().triVerts.length/3);red+=partColors.filter(x=>x==='#FF0000').length;blue+=partColors.filter(x=>x==='#0000FF').length;neutral+=partColors.filter(x=>x==='#D0D0D0').length;const geom=toGeometry(p.solid);const again=await read3MF(await make3MF(geom,partColors));assert.deepEqual(again.colors,partColors);again.geometry.dispose();geom.dispose();p.solid.delete();}
 assert.ok(red>0 && blue>0 && neutral>0);solid.delete();source.geometry.dispose();cube.dispose();
});
test('3MF with unsupported slicer paint is rejected, never silently discarded',async()=>{
 const cube=new THREE.BoxGeometry(100,100,100),data=await make3MF(cube,Array(12).fill('#FF0000')),zip=await JSZip.loadAsync(data);let xml=await zip.file('3D/3dmodel.model').async('string');xml=xml.replace('<triangle ', '<triangle paint_color="1" ');zip.file('3D/3dmodel.model',xml);const painted=await zip.generateAsync({type:'uint8array'});await assert.rejects(()=>read3MF(painted),/塗色/);cube.dispose();
});
test('3MF archives with slicer metadata are rejected rather than stripped',async()=>{
 const cube=new THREE.BoxGeometry(100,100,100),zip=await JSZip.loadAsync(await make3MF(cube,Array(12).fill('#FF0000')));zip.file('Metadata/model_settings.config','<config/>');const data=await zip.generateAsync({type:'uint8array'});await assert.rejects(()=>read3MF(data),/塗色/);cube.dispose();
});
test('3MF mesh values are scaled from inches to millimeters',async()=>{
 const cube=new THREE.BoxGeometry(1,1,1),zip=await JSZip.loadAsync(await make3MF(cube,Array(12).fill('#FF0000')));const file='3D/3dmodel.model';zip.file(file,(await zip.file(file).async('string')).replace('unit="millimeter"','unit="inch"'));const input=await read3MF(await zip.generateAsync({type:'uint8array'}));input.geometry.computeBoundingBox();const width=input.geometry.boundingBox.max.x-input.geometry.boundingBox.min.x;assert.ok(Math.abs(width-25.4)<0.001);input.geometry.dispose();cube.dispose();
});
test('3MF with gradient triangle properties is rejected',async()=>{
 const cube=new THREE.BoxGeometry(100,100,100),zip=await JSZip.loadAsync(await make3MF(cube,Array(12).fill('#FF0000')));const file='3D/3dmodel.model';zip.file(file,(await zip.file(file).async('string')).replace('p1="0"','p1="0" p2="1"'));const data=await zip.generateAsync({type:'uint8array'});await assert.rejects(()=>read3MF(data),/塗色/);cube.dispose();
});
test('integrated pegs preserve original 3MF colors and create neutral surfaces',async()=>{
 const cube=new THREE.BoxGeometry(100,40,40),colors=Array.from({length:12},(_,i)=>i%2?'#FF0000':'#0000FF'),input=await read3MF(await make3MF(cube,colors));
 const prepared=solidFromGeometry(M,input.geometry,100,input.colors),result=cutModel(M,prepared.solid,prepared.size,60,()=>{},{jointType:'integrated',clearance:0.4});const found=new Set();
 for(const p of result.parts){const g=toGeometry(p.solid),c=colorsForSolid(p.solid,prepared.colorID,input.colors),read=await read3MF(await make3MF(g,c));read.colors.forEach(v=>found.add(v));read.geometry.dispose();g.dispose();p.solid.delete();}
 assert.ok(found.has('#FF0000')&&found.has('#0000FF')&&found.has('#D0D0D0'));prepared.solid.delete();input.geometry.dispose();cube.dispose();
});
test('dovetail keeps source 3MF face colors on cut pieces',async()=>{
 const cube=new THREE.BoxGeometry(100,40,40),colors=Array.from({length:12},(_,i)=>i%2?'#FF0000':'#0000FF'),input=await read3MF(await make3MF(cube,colors));
 const prepared=solidFromGeometry(M,input.geometry,100,input.colors),result=cutModel(M,prepared.solid,prepared.size,60,()=>{},{jointType:'dovetail',clearance:0.4}),found=new Set();
 for(const p of result.parts){const g=toGeometry(p.solid),c=colorsForSolid(p.solid,prepared.colorID,input.colors),read=await read3MF(await make3MF(g,c));read.colors.forEach(v=>found.add(v));read.geometry.dispose();g.dispose();p.solid.delete();}
 assert.ok(found.has('#FF0000')&&found.has('#0000FF')&&found.has('#D0D0D0'));prepared.solid.delete();input.geometry.dispose();cube.dispose();
});

test('standard model metadata survives colored and uncolored 3MF round trips',async()=>{
 const cube=new THREE.BoxGeometry(100,40,40),metadata=[{name:'Title',value:'Model & <design> 🧭',preserve:'true'},{name:'Designer',value:'001'},{name:'Description',value:'Line 1\nLine 2'}];
 for(const colors of [null,Array.from({length:12},(_,i)=>i%2?'#FF0000':'#0000FF')]){
   const data=await make3MF(cube,colors,metadata),result=await read3MF(data);assert.deepEqual(result.metadata,metadata);assert.deepEqual(result.colors,colors);result.geometry.dispose();
 }
 cube.dispose();
});

test('standard metadata numeric XML entities decode and are re-escaped safely',async()=>{
 const cube=new THREE.BoxGeometry(10,10,10),zip=await JSZip.loadAsync(await make3MF(cube,null));const file='3D/3dmodel.model';let xml=await zip.file(file).async('string');xml=xml.replace('<resources>', '<metadata name="Title">A &#65; &#x1F9ED; &amp; &lt;B&gt;</metadata><resources>');zip.file(file,xml);
 const model=await read3MF(await zip.generateAsync({type:'uint8array'}));assert.deepEqual(model.metadata,[{name:'Title',value:'A A 🧭 & <B>'}]);
 const g=new THREE.BoxGeometry(10,10,10),again=await read3MF(await make3MF(g,null,model.metadata));assert.deepEqual(again.metadata,model.metadata);model.geometry.dispose();again.geometry.dispose();g.dispose();cube.dispose();
});

test('unknown, structured, CDATA and unsafe metadata fail closed',async()=>{
 const cube=new THREE.BoxGeometry(10,10,10),base=await make3MF(cube,null);
 for(const metadata of ['<metadata name="vendor:settings">x</metadata>','<metadata name="Title" custom="x">x</metadata>','<metadata name="Title"><other>x</other></metadata>','<metadata name="Title"><![CDATA[&amp;]]></metadata>','<custom:metadata xmlns:custom="urn:test" name="Title">x</custom:metadata>']){
   const zip=await JSZip.loadAsync(base),file='3D/3dmodel.model';zip.file(file,(await zip.file(file).async('string')).replace('<resources>',metadata+'<resources>'));
   const bytes=await zip.generateAsync({type:'uint8array'});await assert.rejects(()=>read3MF(bytes));
 }
 await assert.rejects(()=>make3MF(cube,null,[{name:'Title',value:'unsafe\u0000'}]));cube.dispose();
});


test('pretty-printed core 3MF retains whitespace inside descriptive metadata',async()=>{
 const cube=new THREE.BoxGeometry(10,10,10),zip=await JSZip.loadAsync(await make3MF(cube,Array(12).fill('#FF0000'),[{name:'Title',value:'  My title  '} ]));const file='3D/3dmodel.model';zip.file(file,(await zip.file(file).async('string')).replaceAll('><','>\n  <'));
 const result=await read3MF(await zip.generateAsync({type:'uint8array'}));assert.equal(result.metadata[0].value,'  My title  ');assert.equal(result.colors.length,12);result.geometry.dispose();cube.dispose();
});

test('object name and part number retain XML special characters; unsupported object types are rejected',async()=>{
 const cube=new THREE.BoxGeometry(20,40,60),info={name:'Object "quoted" & <shape>\n🧭',partnumber:'P-001'};
 const bytes=await make3MF(cube,null,[],info),model=await read3MF(bytes);assert.deepEqual(model.objectInfo,info);assert.equal(model.colors,null);model.geometry.dispose();
 const zip=await JSZip.loadAsync(bytes),file='3D/3dmodel.model';zip.file(file,(await zip.file(file).async('string')).replace('type="model"','type="support"'));const unsupported=await zip.generateAsync({type:'uint8array'});await assert.rejects(()=>read3MF(unsupported));cube.dispose();
});

test('unhandled object, mesh, vertex, triangle and build data is rejected rather than dropped',async()=>{
 const cube=new THREE.BoxGeometry(10,10,10),base=await make3MF(cube,null),file='3D/3dmodel.model';
 const changes=[
  ['<mesh>','<unknown/><mesh>'],
  ['<vertices>','<extra/><vertices>'],
  ['<vertex ','<vertex vendor:flag="1" '],
  ['<triangle ','<triangle vendor:flag="1" '],
  ['<triangle ','<triangle p2="0" '],
  ['<item objectid="1"','<item vendor:flag="1" objectid="1"'],
  ['<build>','<build><unknown/>']
 ];
 for(const [from,to] of changes){const zip=await JSZip.loadAsync(base);zip.file(file,(await zip.file(file).async('string')).replace(from,to));const data=await zip.generateAsync({type:'uint8array'});await assert.rejects(()=>read3MF(data),undefined,from);}
 cube.dispose();
});

test('rejects unsupported model and palette data, duplicate resource IDs and invalid indices',async()=>{
 const cube=new THREE.BoxGeometry(10,10,10),base=await make3MF(cube,Array(12).fill('#FF0000')),file='3D/3dmodel.model';
 const changes=[
  ['unit="millimeter"','unit="millimeter" vendor:settings="x"'],
  ['<resources>','<resources custom="x">'],
  ['<m:colorgroup id="2">','<m:colorgroup id="2" vendor:settings="x">'],
  ['<m:color color=','<m:color vendor:settings="x" color='],
  ['</m:colorgroup>','</m:colorgroup><basematerials id="2"><base name="x" displaycolor="#FF0000"/></basematerials>'],
  ['v1="0"','v1=""'],
  ['p1="0"','p1=""'],
  ['<m:colorgroup id="2">','<m:colorgroup id="1">']
 ];
 for(const [from,to] of changes){const zip=await JSZip.loadAsync(base),xml=await zip.file(file).async('string');assert.ok(xml.includes(from),from);zip.file(file,xml.replace(from,to));const data=await zip.generateAsync({type:'uint8array'});await assert.rejects(()=>read3MF(data),undefined,from);}
 const zip=await JSZip.loadAsync(base),xml=await zip.file(file).async('string');zip.file(file,xml.replace(/ x="[^"]*"/,' x=""'));await assert.rejects(()=>zip.generateAsync({type:'uint8array'}).then(read3MF));
 const huge=await JSZip.loadAsync(base);huge.file(file,xml.replace(/ x="[^"]*"/,' x="1e100"'));await assert.rejects(()=>huge.generateAsync({type:'uint8array'}).then(read3MF));cube.dispose();
});
