import {chromium as playwright} from 'playwright-core';
import chromium from '@sparticuz/chromium';
import {createServer} from 'vite';
import assert from 'node:assert/strict';
const server=await createServer({server:{host:'127.0.0.1',port:0}});await server.listen();
const browser=await playwright.launch({executablePath:await chromium.executablePath(),headless:true,args:chromium.args});
try {
  const page=await browser.newPage();let calls=0, requestData;
  await page.route('https://generativelanguage.googleapis.com/**',async route=>{
    calls++;requestData={url:route.request().url(),body:route.request().postDataJSON()};
    if(calls===1)await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({candidates:[{content:{parts:[{text:'<img src=x onerror=alert(1)> reply'}]}}]})});
    else await route.fulfill({status:403,body:'denied'});
  });
  await page.goto(server.resolvedUrls.local[0]+'canvas-gemini-probe_v1.0.html');
  assert.equal(calls,0);await page.locator('#prompt').fill('test message');await page.locator('#send').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已收到'));
  assert.equal(calls,1);assert.equal(requestData.url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.deepEqual(requestData.body,{contents:[{role:'user',parts:[{text:'test message'}]}]});
  assert.equal(await page.locator('#result img').count(),0);assert.equal(await page.locator('#result').textContent(),'<img src=x onerror=alert(1)> reply');
  await page.locator('#send').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('HTTP 403'));
  assert.equal(await page.locator('#send').isDisabled(),false);console.log('PASS: explicit text-only request, no key in URL, safe response rendering and HTTP failure');
} finally {await browser.close();await server.close();}
