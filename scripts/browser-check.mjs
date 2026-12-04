import { chromium as playwright } from 'playwright-core';
import chromium from '@sparticuz/chromium';
import { createServer, preview } from 'vite';
import { BoxGeometry, Mesh } from 'three';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import JSZip from 'jszip';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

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
    const broken=await browser.newPage();await broken.route('**/store_gate_v1.0.js',route=>route.fulfill({status:404}));await broken.goto(url);await broken.waitForFunction(()=>document.body.textContent.includes('入口檢查未能載入'));await broken.close();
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
  assert.equal(await page.locator('#pin-count').textContent(),'288');
  const promise=page.waitForEvent('download');await page.locator('#download').click();const download=await promise;
  const zip=await JSZip.loadAsync(await readFile(await download.path()));
  const names=Object.keys(zip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.stl'));
  assert.equal(names.length,64);assert.ok(zip.file('pin.stl'));assert.ok(zip.file('README.txt'));
  for(const name of names){const buf=await zip.file(name).async('nodebuffer');const ab=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);const geo=new STLLoader().parse(ab);geo.computeBoundingBox();const size=geo.boundingBox.getSize({x:0,y:0,z:0,subVectors(a,b){this.x=a.x-b.x;this.y=a.y-b.y;this.z=a.z-b.z;return this;}});assert.ok(Math.max(size.x,size.y,size.z)<=180.001,name);geo.dispose();}
  await page.locator('#lang').click();assert.equal(await page.locator('h1').textContent(),'Big models, made printable.');
  assert.equal(await page.locator('#like').isHidden(),true,'unverified APP STORE slug stays hidden');
  await page.locator('#edge').fill('0');assert.equal(await page.locator('#download').isDisabled(),true);await page.locator('#cut').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Printer edge must'));await page.locator('#edge').fill('180');
  let report; await page.route('https://script.google.com/macros/s/**',async route=>{report=JSON.parse(route.request().postData()); await route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},body:'ok'});});
  await page.locator('#report-open').click(); await page.locator('[name=title]').fill('Test'); await page.locator('[name=desc]').fill('Test report'); await page.locator('#report-form button[type=submit]').click(); await page.waitForFunction(()=>document.querySelector('#report-status').textContent.includes('cannot confirm')); assert.equal(report.type,'issue'); assert.equal(report.sourceApp,'ColorCut v1.0'); assert.equal(report.desc,'Test report');
  assert.deepEqual(errors,[]);console.log('PASS: 390/768/1440 overflow, STL input → 64 parts / 288 pins → ZIP / STL dimensions, language toggle and mocked Scout Admin report');
  }
} finally {await browser.close();if(production) await new Promise(resolve=>server.httpServer.close(resolve)); else await server.close();}
