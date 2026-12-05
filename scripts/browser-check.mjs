import { chromium as playwright } from 'playwright-core';
import chromium from '@sparticuz/chromium';
import { createServer, preview } from 'vite';
import { BoxGeometry, Mesh } from 'three';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import JSZip from 'jszip';
import {make3MF,read3MF} from '../js/three-mf.js';
import Module from 'manifold-3d';
import {toGeometry} from '../js/geometry.js';
import assert from 'node:assert/strict';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const production=process.env.TEST_PRODUCTION === '1';
const server=production ? await preview({preview:{host:'127.0.0.1',port:0}}) : await createServer({server:{host:'127.0.0.1',port:0}});if(!production) await server.listen();
const browser=await playwright.launch({executablePath:await chromium.executablePath(),headless:true,args:[...chromium.args,'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
try {
  const url=server.resolvedUrls.local[0];
  if(production && process.env.TEST_OPEN !== '1') {
    await page.goto(url); await page.waitForSelector('#scoutStoreGate');
    assert.equal(await page.locator('#scoutStoreGate').isVisible(),true, 'direct entry blocked');
    const links=await page.locator('#scoutStoreGate a').allTextContents(); assert.equal(links.length,1,'gate shows only APP STORE');
    for (const origin of ['https://scoutappstore.vercel.app/', 'https://scout-circulars.vercel.app/']) {
      const ctx=await browser.newContext({extraHTTPHeaders:{Referer:origin}});const p=await ctx.newPage();await p.goto(url);await p.waitForSelector('canvas');assert.equal(await p.locator('#scoutStoreGate').count(),0,origin);await ctx.close();
    }
    const broken=await browser.newPage();await broken.route('**/store_gate.js',route=>route.fulfill({status:404}));await broken.goto(url);await broken.waitForFunction(()=>document.body.textContent.includes('入口檢查未能載入'));await broken.close();
    await page.close();
    console.log('PASS: missing gate fails closed; production gate blocks direct access and permits the two configured referrers');
    process.exitCode=0;
  } else {
  await page.goto(url);
  await page.waitForSelector('canvas');
  if(production) {assert.equal(await page.locator('#scoutStoreGate').count(),0); assert.equal(await page.locator('#test-mode').isVisible(),true);}
  for(const width of [390,768,1440]){await page.setViewportSize({width,height:900});await page.screenshot({path:`/tmp/colorcut-${width}.png`}); const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false,`overflow at ${width}`);}
  const data=new STLExporter().parse(new Mesh(new BoxGeometry(600,600,600)),{binary:true});
  await page.locator('#file').setInputFiles({name:'cube.stl',mimeType:'model/stl',buffer:Buffer.from(data.buffer)});
  await page.locator('#cut').click();
  await page.waitForFunction(()=>document.querySelector('#download').disabled===false,null,{timeout:120000});
  assert.equal(await page.locator('#part-count').textContent(),'64');
  assert.equal(await page.locator('#pin-count').textContent(),'432');
  const promise=page.waitForEvent('download');await page.locator('#download').click();const download=await promise;
  const zip=await JSZip.loadAsync(await readFile(await download.path()));
  const names=Object.keys(zip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.stl'));
  assert.equal(names.length,64);assert.ok(zip.file('pin.stl'));assert.ok(zip.file('README.txt'));const guide=await zip.file('README.txt').async('string');assert.match(guide,/接合 \/ Joints: 144/);assert.match(guide,/part-001\.stl/);assert.match(guide,/3 pins/);assert.match(guide,/solid centroid/);assert.match(guide,/candidate base: [+-][XYZ] down/);assert.match(guide,/exports are not rotated/);assert.match(guide,/Hole entrance chamfer: 0.5 mm/);
  for(const name of names){const buf=await zip.file(name).async('nodebuffer');const ab=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);const geo=new STLLoader().parse(ab);geo.computeBoundingBox();const size=geo.boundingBox.getSize({x:0,y:0,z:0,subVectors(a,b){this.x=a.x-b.x;this.y=a.y-b.y;this.z=a.z-b.z;return this;}});assert.ok(Math.max(size.x,size.y,size.z)<=180.001,name);geo.dispose();}
  // Exploding the view must visibly move parts without changing exported geometry.
  const viewport=page.locator('#viewport canvas');const assembled=await viewport.screenshot();
  await page.locator('#explode').fill('100');await page.waitForTimeout(200);const exploded=await viewport.screenshot();assert.notDeepEqual(exploded,assembled);
  const de=page.waitForEvent('download');await page.locator('#download').click();const explodedZip=await JSZip.loadAsync(await readFile(await (await de).path()));
  assert.deepEqual(await explodedZip.file(names[0]).async('nodebuffer'),await zip.file(names[0]).async('nodebuffer'));assert.equal(await explodedZip.file('README.txt').async('string'),guide);
  await page.locator('#explode').fill('0');
  // Color a connected planar region on the source STL, then verify the
  // resulting colored 3MF survives splitting and reset invalidates the export.
  await page.locator('#paint-color').fill('#12ab34');await page.locator('#paint-mode').click();
  await page.locator('#viewport canvas').click({position:{x:Math.floor((await page.locator('#viewport canvas').boundingBox()).width/2),y:Math.floor((await page.locator('#viewport canvas').boundingBox()).height/2)}});
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已上色'),null,{timeout:30000});
  await page.locator('#target').fill('100');await page.locator('#edge').fill('60');await page.locator('#cut').click();await page.waitForFunction(()=>!document.querySelector('#download').disabled,null,{timeout:120000});
  await page.locator('#auto-orient').check();const dp=page.waitForEvent('download');await page.locator('#download').click();const paintedZip=await JSZip.loadAsync(await readFile(await (await dp).path()));const paintedNames=Object.keys(paintedZip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.3mf'));assert.equal(paintedNames.length,8);const orientMeta=JSON.parse(await paintedZip.file('transforms.json').async('string'));assert.equal(orientMeta.parts.length,8);assert.ok(orientMeta.parts.every(p=>p.candidateApplied));await page.locator('#auto-orient').uncheck();
  const paintedColors=new Set();for(const n of paintedNames){const m=await read3MF(await paintedZip.file(n).async('uint8array'));m.colors.forEach(c=>paintedColors.add(c));m.geometry.dispose();}assert.ok(paintedColors.has('#12AB34'));assert.ok(paintedColors.has('#D0D0D0'));
  await page.locator('#paint-mode').click();assert.equal(await page.locator('#download').isDisabled(),true);await page.locator('#paint-reset').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已還原原色'));
  // Console API has an independent worker and uses the same archive generator.
  const small=new STLExporter().parse(new Mesh(new BoxGeometry(100,100,100)),{binary:true});
  const apiResult=await page.evaluate(async bytes=>{
    const api=window.ColorCut,file=new File([new Uint8Array(bytes)],'box.stl');
    const loaded=await api.loadSTL(file);api.setTargetSize(100);api.setMaxEdge(60);api.setClearance(0.8);
    const mesh=api.getSourceMesh(),original=mesh.positions[0];mesh.positions[0]=999999;const meshIsolated=api.getSourceMesh().positions[0]===original;
    const painted=await api.setColorRule({faceIndex:0,color:'#12ab34'}),progress=[];
    const cut=await api.autoCut({onProgress:p=>progress.push(p.stage)}),copy=api.getParts();copy.parts[0].grid[0]=999;
    const isolated=api.getParts().parts[0].grid[0]!==999;const blob=await api.exportAll({autoOrient:true});const encoded=Array.from(new Uint8Array(await blob.arrayBuffer()));
    api.setTargetSize(120);let invalidated=false;try{await api.exportAll();}catch{invalidated=true;}
    const task=api.autoCut();const cancelled=api.cancel();let rejected=false;try{await task;}catch(e){rejected=/cancelled/i.test(e.message);}
    api.dispose();return {loaded,meshIsolated,painted,cut,progress,isolated,invalidated,cancelled,rejected,encoded};
  },Array.from(new Uint8Array(small.buffer)));
  assert.equal(apiResult.loaded.triangles,12);assert.equal(apiResult.meshIsolated,true);assert.equal(apiResult.painted.faceCount,2);assert.equal(apiResult.cut.parts.length,8);assert.equal(apiResult.cut.pinCount,24);assert.ok(apiResult.progress.includes('split'));assert.equal(apiResult.isolated,true);assert.equal(apiResult.invalidated,true);assert.equal(apiResult.cancelled,true);assert.equal(apiResult.rejected,true);
  const apiZip=await JSZip.loadAsync(Buffer.from(apiResult.encoded));assert.equal(JSON.parse(await apiZip.file('transforms.json').async('string')).parts.length,8);assert.match(await apiZip.file('README.txt').async('string'),/Diameter clearance: 0.8 mm/);const apiNames=Object.keys(apiZip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.3mf'));assert.equal(apiNames.length,8);const apiColors=new Set();for(const n of apiNames){const m=await read3MF(await apiZip.file(n).async('uint8array'));m.colors.forEach(c=>apiColors.add(c));m.geometry.dispose();}assert.ok(apiColors.has('#12AB34'));
  // Experimental integrated connectors: separate pins are not exported.
  const longBox=new BoxGeometry(100,40,40),longStl=new STLExporter().parse(new Mesh(longBox),{binary:true});longBox.dispose();
  await page.locator('#file').setInputFiles({name:'long.stl',mimeType:'model/stl',buffer:Buffer.from(longStl.buffer)});await page.locator('#target').fill('100');await page.locator('#edge').fill('60');await page.locator('#joint-type').selectOption('integrated');await page.locator('#cut').click();await page.waitForFunction(()=>!document.querySelector('#download').disabled,null,{timeout:120000});
  assert.equal(await page.locator('#part-count').textContent(),'2');assert.equal(await page.locator('#pin-count').textContent(),'0');const di=page.waitForEvent('download');await page.locator('#download').click();const izip=await JSZip.loadAsync(await readFile(await (await di).path()));assert.equal(izip.file('pin.stl'),null);const iguide=await izip.file('README.txt').async('string');assert.match(iguide,/Integrated cylindrical pegs/);assert.match(iguide,/male/);assert.match(iguide,/female/);assert.match(iguide,/ideal straight insertion/);
  for(const n of Object.keys(izip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.stl'))){const buf=await izip.file(n).async('nodebuffer');const geo=new STLLoader().parse(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));geo.computeBoundingBox();const b=geo.boundingBox;assert.ok(Math.max(b.max.x-b.min.x,b.max.y-b.min.y,b.max.z-b.min.z)<=60.001);geo.dispose();}
  const integratedApi=await page.evaluate(async bytes=>{const api=window.ColorCut;await api.loadSTL(new File([new Uint8Array(bytes)],'long.stl'));api.setTargetSize(100);api.setMaxEdge(60);api.setJointType('integrated');const result=await api.autoCut();const blob=await api.exportAll();api.dispose();return {result,bytes:Array.from(new Uint8Array(await blob.arrayBuffer()))};},Array.from(new Uint8Array(longStl.buffer)));
  assert.equal(integratedApi.result.jointType,'integrated');assert.equal(integratedApi.result.connectorCount,2);assert.equal(integratedApi.result.pinCount,0);const apiIntegratedZip=await JSZip.loadAsync(Buffer.from(integratedApi.bytes));assert.equal(apiIntegratedZip.file('pin.stl'),null);assert.match(await apiIntegratedZip.file('README.txt').async('string'),/Integrated cylindrical pegs/);
  await page.locator('#joint-type').selectOption('dovetail');await page.locator('#cut').click();await page.waitForFunction(()=>!document.querySelector('#download').disabled,null,{timeout:120000});
  assert.equal(await page.locator('#part-count').textContent(),'2');assert.equal(await page.locator('#pin-count').textContent(),'0');const dd=page.waitForEvent('download');await page.locator('#download').click();const dz=await JSZip.loadAsync(await readFile(await (await dd).path()));assert.equal(dz.file('pin.stl'),null);const dg=await dz.file('README.txt').async('string');assert.match(dg,/Sliding dovetail/);assert.match(dg,/slide axis Y/);assert.match(dg,/no lock/);
  for(const n of Object.keys(dz.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.stl'))){const buf=await dz.file(n).async('nodebuffer'),geo=new STLLoader().parse(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));geo.computeBoundingBox();const b=geo.boundingBox;assert.ok(Math.max(b.max.x-b.min.x,b.max.y-b.min.y,b.max.z-b.min.z)<=60.001);geo.dispose();}
  const doveApi=await page.evaluate(async bytes=>{const api=window.ColorCut;await api.loadSTL(new File([new Uint8Array(bytes)],'long.stl'));api.setTargetSize(100);api.setMaxEdge(60);api.setJointType('dovetail');const r=await api.autoCut();const b=await api.exportAll();api.dispose();return {r,bytes:Array.from(new Uint8Array(await b.arrayBuffer()))};},Array.from(new Uint8Array(longStl.buffer)));
  assert.equal(doveApi.r.jointType,'dovetail');assert.equal(doveApi.r.connectorCount,1);assert.equal(doveApi.r.joints[0].slideAxis,1);assert.match(await (await JSZip.loadAsync(Buffer.from(doveApi.bytes))).file('README.txt').async('string'),/Sliding dovetail/);
  await page.locator('#joint-type').selectOption('integrated');
  await page.locator('#file').setInputFiles({name:'cube.stl',mimeType:'model/stl',buffer:Buffer.from(small.buffer)});await page.locator('#cut').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('單一切分方向'));assert.equal(await page.locator('#download').isDisabled(),true);await page.locator('#joint-type').selectOption('pins');
  // One grid cell contains two separate arms; both must connect to the bridge.
  const M=await Module();M.setup();const arm1=M.Manifold.cube([240,25,40]),base=M.Manifold.cube([240,25,40]),arm2=base.translate([0,75,0]);base.delete();const bridge=M.Manifold.cube([30,100,40]),arms=arm1.add(arm2),u=arms.add(bridge),ug=toGeometry(u);
  const uStl=new STLExporter().parse(new Mesh(ug),{binary:true});await page.locator('#file').setInputFiles({name:'u-shape.stl',mimeType:'model/stl',buffer:Buffer.from(uStl.buffer)});await page.locator('#target').fill('240');await page.locator('#edge').fill('120');await page.locator('#clearance').fill('0.8');await page.locator('#cut').click();await page.waitForFunction(()=>!document.querySelector('#download').disabled,null,{timeout:120000});assert.equal(await page.locator('#part-count').textContent(),'3');assert.equal(await page.locator('#pin-count').textContent(),'4');
  const du=page.waitForEvent('download');await page.locator('#download').click();const uzip=await JSZip.loadAsync(await readFile(await (await du).path()));const uguide=await uzip.file('README.txt').async('string');assert.match(uguide,/接合 \/ Joints: 2/);assert.match(uguide,/同格編號 component 2/);assert.match(uguide,/Pin diameter: 7.2 mm/);assert.match(uguide,/Diameter clearance: 0.8 mm/);const pinBuf=await uzip.file('pin.stl').async('nodebuffer');const pinGeo=new STLLoader().parse(pinBuf.buffer.slice(pinBuf.byteOffset,pinBuf.byteOffset+pinBuf.byteLength));pinGeo.computeBoundingBox();assert.ok(Math.abs(pinGeo.boundingBox.max.x-pinGeo.boundingBox.min.x-7.2)<0.001);pinGeo.dispose();await page.locator('#clearance').fill('2');assert.equal(await page.locator('#download').isDisabled(),true);await page.locator('#cut').click();assert.match(await page.locator('#status').textContent(),/0 至 1/);await page.locator('#clearance').fill('0.4');ug.dispose();for(const item of [arm1,arm2,bridge,arms,u])item.delete();
  const cube=new BoxGeometry(100,100,100), colorList=Array.from({length:12},(_,i)=>i%2?'#FF0000':'#0000FF');
  const metadata=[{name:'Title',value:'Example & <model> 🧭',preserve:'true'},{name:'Designer',value:'Scout'}];
  const objectInfo={name:'Shape & \"model\"',partnumber:'P-01'};
  const colored=await make3MF(cube,colorList,metadata,objectInfo);await page.locator('#file').setInputFiles({name:'color.3mf',mimeType:'model/3mf',buffer:Buffer.from(colored)});
  await page.locator('#target').fill('100');await page.locator('#edge').fill('60');await page.locator('#cut').click();await page.waitForFunction(()=>!document.querySelector('#download').disabled,null,{timeout:120000});
  assert.equal(await page.locator('#part-count').textContent(),'8');const d2=page.waitForEvent('download');await page.locator('#download').click();const zip2=await JSZip.loadAsync(await readFile(await (await d2).path()));
  const threeNames=Object.keys(zip2.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.3mf'));assert.equal(threeNames.length,8);const found=new Set();for(const n of threeNames){const v=await read3MF(await zip2.file(n).async('uint8array'));v.colors.forEach(c=>found.add(c));assert.deepEqual(v.metadata,metadata);assert.deepEqual(v.objectInfo,objectInfo);v.geometry.dispose();}assert.ok(found.has('#FF0000')&&found.has('#0000FF')&&found.has('#D0D0D0'));
  const uncoloredMeta=await make3MF(cube,null,metadata,objectInfo);await page.locator('#file').setInputFiles({name:'uncolored.3mf',mimeType:'model/3mf',buffer:Buffer.from(uncoloredMeta)});await page.locator('#cut').click();await page.waitForFunction(()=>!document.querySelector('#download').disabled,null,{timeout:120000});const dm=page.waitForEvent('download');await page.locator('#download').click();const mzip=await JSZip.loadAsync(await readFile(await (await dm).path())),mnames=Object.keys(mzip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.3mf'));assert.equal(mnames.length,8);assert.match(await mzip.file('README.txt').async('string'),/metadata.*copied/);for(const name of mnames){const p=await read3MF(await mzip.file(name).async('uint8array'));assert.deepEqual(p.metadata,metadata);assert.deepEqual(p.objectInfo,objectInfo);assert.equal(p.colors,null);p.geometry.dispose();}
  const uncoloredPlain=await make3MF(cube,null);await page.locator('#file').setInputFiles({name:'plain.3mf',mimeType:'model/3mf',buffer:Buffer.from(uncoloredPlain)});await page.locator('#cut').click();await page.waitForFunction(()=>!document.querySelector('#download').disabled,null,{timeout:120000});const dp3=page.waitForEvent('download');await page.locator('#download').click();const plainZip=await JSZip.loadAsync(await readFile(await (await dp3).path()));assert.equal(Object.keys(plainZip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.stl')).length,8);cube.dispose();
  await page.locator('#lang').click();assert.equal(await page.locator('h1').textContent(),'Big models, made printable.');
  assert.equal(await page.locator('#like').isHidden(),true,'unverified APP STORE slug stays hidden');
  await page.locator('#edge').fill('0');assert.equal(await page.locator('#download').isDisabled(),true);await page.locator('#cut').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Printer edge must'));await page.locator('#edge').fill('180');
  let report; await page.route('https://script.google.com/macros/s/**',async route=>{report=JSON.parse(route.request().postData()); await route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},body:'ok'});});
  await page.locator('#report-open').click(); await page.locator('[name=title]').fill('Test'); await page.locator('[name=desc]').fill('Test report'); await page.locator('#report-form button[type=submit]').click(); await page.waitForFunction(()=>document.querySelector('#report-status').textContent.includes('cannot confirm')); assert.equal(report.type,'issue'); assert.equal(report.sourceApp,'ColorCut v1.1'); assert.equal(report.desc,'Test report');
  await page.locator('#report-close').click();const large=Buffer.alloc(50*1024*1024+1024);Buffer.from(data.buffer).copy(large);
  const path=join(tmpdir(),`colorcut-large-${process.pid}.stl`);await writeFile(path,large);page.once('dialog',dialog=>dialog.accept());try {await page.locator('#file').setInputFiles(path);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Loaded 12 triangles'),null,{timeout:60000});assert.equal(await page.locator('#cut').isDisabled(),false);} finally {await unlink(path);}
  // Distinct parent origin, explicit approval and real postMessage exchange.
  const parentPage=await browser.newPage();const port=new URL(url).port,parentOrigin=`http://localhost:${port}`;
  const childUrl=new URL(url);childUrl.searchParams.set('embed','1');childUrl.searchParams.set('parentOrigin',parentOrigin);
  await parentPage.route(`${parentOrigin}/bridge-harness`,route=>route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><iframe id="child" src="${childUrl.href}" style="width:1200px;height:900px"></iframe><script>window.messages=[];window.addEventListener('message',e=>{if(e.source===document.querySelector('#child').contentWindow&&e.origin===${JSON.stringify(new URL(url).origin)})window.messages.push(e.data)});</script>`}));
  await parentPage.goto(`${parentOrigin}/bridge-harness`);const child=parentPage.frameLocator('#child');await child.locator('canvas').waitFor();
  assert.equal(await child.locator('#canvas-bridge').isVisible(),true);assert.equal(await child.locator('#bridge-origin').textContent(),parentOrigin);
  assert.equal(await parentPage.evaluate(()=>window.messages.length),0,'no model access before file selection');
  await child.locator('#file').setInputFiles({name:'box.stl',mimeType:'model/stl',buffer:Buffer.from(small.buffer)});await parentPage.waitForFunction(()=>window.messages.some(m=>m.type==='ready'),null,{timeout:60000});
  const call=async(type,extra={})=>parentPage.evaluate(async({type,extra,origin})=>{
    const frame=document.querySelector('#child'),ready=window.messages.find(m=>m.type==='ready'),id=crypto.randomUUID();
    return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('bridge timeout')),120000);const handler=e=>{if(e.source!==frame.contentWindow||e.origin!==origin||e.data?.id!==id)return;clearTimeout(timer);window.removeEventListener('message',handler);if(e.data?.result?.zip instanceof ArrayBuffer)e.data.result.zip=Array.from(new Uint8Array(e.data.result.zip));resolve(e.data);};window.addEventListener('message',handler);frame.contentWindow.postMessage({channel:'scout.colorcut',version:1,session:ready.session,id,type,...extra},origin);});
  },{type,extra,origin:new URL(url).origin});
  const source=await call('source');assert.equal(source.result.triangleCount,12);assert.equal(source.result.positions.length,108);
  assert.equal((await call('configure',{target:100,maxEdge:60,clearance:0.4})).type,'result');
  const rules=[{label:'hat',color:'#ffdd00',faceIndices:[0,1]},{label:'shirt',color:'#0044ff',faceIndices:[4,5]}];
  const applied=await call('face-colors',{rules});assert.equal(applied.result.faceCount,4);assert.deepEqual((await call('color-rules')).result,rules.map(r=>({...r,color:r.color.toUpperCase()})));
  const invalidRules=await call('face-colors',{rules:[{label:'bad',color:'#ffffff',faceIndices:[999]}]});assert.equal(invalidRules.type,'error');assert.equal((await call('color-rules')).result.length,2);
  const bridgeSplit=await call('split');assert.equal(bridgeSplit.result.parts.length,8);
  const bridgeExport=await call('export');const bridgeZip=await JSZip.loadAsync(Buffer.from(bridgeExport.result.zip));assert.ok(bridgeZip.file('pin.stl'));assert.ok(bridgeZip.file('README.txt'));const bridgeNames=Object.keys(bridgeZip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.3mf'));assert.equal(bridgeNames.length,8);const bridgeColors=new Set();for(const n of bridgeNames){const m=await read3MF(await bridgeZip.file(n).async('uint8array'));m.colors.forEach(c=>bridgeColors.add(c));m.geometry.dispose();}assert.ok(bridgeColors.has('#FFDD00'));assert.ok(bridgeColors.has('#0044FF'));
  await child.locator('#bridge-disconnect').click();await parentPage.waitForFunction(()=>document.querySelector('#child').contentWindow!==null);assert.equal(await child.locator('#bridge-connect').isVisible(),true);await parentPage.close();
  assert.deepEqual(errors,[]);console.log('PASS: 390/768/1440 overflow, STL input → 64 parts / 432 pins → ZIP / STL dimensions, U-shaped model, custom clearance, integrated joint and exploded preview, direct face-color API, file-selected cross-origin bridge, painted STL, console API and assembly guide, coloured 3MF split/export, padded 50 MiB+ STL accepted, language toggle and mocked Scout Admin report');
  }
} finally {await browser.close();if(production) await new Promise(resolve=>server.httpServer.close(resolve)); else await server.close();}
