import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,symlink,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {BoxGeometry,Mesh} from 'three';
import {STLExporter} from 'three/addons/exporters/STLExporter.js';
import {STLLoader} from 'three/addons/loaders/STLLoader.js';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import JSZip from 'jszip';

const serverFile=fileURLToPath(new URL('../mcp/server.js',import.meta.url));
test('MCP stdio cuts a local STL and prevents overwrites and path escape',async()=>{
  const temp=await mkdtemp(path.join(tmpdir(),'colorcut-mcp-')),root=path.join(temp,'root');await mkdir(root);
  const stl=new STLExporter().parse(new Mesh(new BoxGeometry(100,100,100)),{binary:true});await writeFile(path.join(root,'box.stl'),Buffer.from(stl.buffer));
  await writeFile(path.join(temp,'secret.stl'),Buffer.from(stl.buffer));await symlink(path.join(temp,'secret.stl'),path.join(root,'link.stl'));await symlink(temp,path.join(root,'escape'));
  const client=new Client({name:'colorcut-test',version:'1.0.0'}),transport=new StdioClientTransport({command:process.execPath,args:[serverFile],env:{...process.env,COLORCUT_ROOT:root},stderr:'pipe'});
  try{
    await client.connect(transport);const tools=await client.listTools();assert.deepEqual(tools.tools.map(t=>t.name),['split_stl']);
    const args={input:'box.stl',output:'parts.zip',target:100,maxEdge:60,clearance:0.8};
    const out=await client.callTool({name:'split_stl',arguments:args});assert.ok(!out.isError,JSON.stringify(out));assert.equal(out.structuredContent.partCount,8);assert.equal(out.structuredContent.pinCount,24);
    const zip=await JSZip.loadAsync(await readFile(path.join(root,'parts.zip')));assert.equal(Object.keys(zip.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.stl')).length,8);assert.ok(zip.file('pin.stl'));assert.match(await zip.file('README.txt').async('string'),/Diameter clearance: 0.8 mm/);
    assert.equal(out.structuredContent.jointType,'pins');assert.equal(out.structuredContent.connectorCount,24);assert.equal(out.structuredContent.autoOrient,false);
    const long=new STLExporter().parse(new Mesh(new BoxGeometry(100,40,40)),{binary:true});await writeFile(path.join(root,'long.stl'),Buffer.from(long.buffer));
    for(const [jointType,expected] of [['integrated',2],['dovetail',1]]){
      const output=`${jointType}.zip`,res=await client.callTool({name:'split_stl',arguments:{input:'long.stl',output,target:100,maxEdge:60,clearance:0.6,jointType,autoOrient:true}});
      assert.ok(!res.isError,JSON.stringify(res));assert.equal(res.structuredContent.partCount,2);assert.equal(res.structuredContent.pinCount,0);assert.equal(res.structuredContent.connectorCount,expected);assert.equal(res.structuredContent.jointType,jointType);assert.equal(res.structuredContent.autoOrient,true);
      const archive=await JSZip.loadAsync(await readFile(path.join(root,output)));assert.equal(archive.file('pin.stl'),null);assert.equal(JSON.parse(await archive.file('transforms.json').async('string')).parts.length,2);
      assert.match(await archive.file('README.txt').async('string'),jointType==='integrated'?/Integrated cylindrical pegs/:/Sliding dovetail/);
      const names=Object.keys(archive.files).filter(n=>n.startsWith('parts/')&&n.endsWith('.stl'));assert.equal(names.length,2);
      for(const name of names){const data=await archive.file(name).async('nodebuffer'),g=new STLLoader().parse(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));g.computeBoundingBox();const b=g.boundingBox;assert.ok(Math.max(b.max.x-b.min.x,b.max.y-b.min.y,b.max.z-b.min.z)<=60.001);g.dispose();}
    }
    const badJoint=await client.callTool({name:'split_stl',arguments:{...args,output:'bad.zip',jointType:'unrecognized'}});assert.equal(badJoint.isError,true);
    const noMulti=await client.callTool({name:'split_stl',arguments:{...args,output:'not-supported.zip',jointType:'dovetail'}});assert.equal(noMulti.isError,true);await assert.rejects(readFile(path.join(root,'not-supported.zip')),{code:'ENOENT'});
    const before=await readFile(path.join(root,'parts.zip'));const again=await client.callTool({name:'split_stl',arguments:args});assert.equal(again.isError,true);assert.deepEqual(await readFile(path.join(root,'parts.zip')),before);
    for(const input of ['../secret.stl','link.stl']){const r=await client.callTool({name:'split_stl',arguments:{...args,input,output:'x.zip'}});assert.equal(r.isError,true);}
    const escaped=await client.callTool({name:'split_stl',arguments:{...args,output:'escape/out.zip'}});assert.equal(escaped.isError,true);
    const invalid=await client.callTool({name:'split_stl',arguments:{...args,output:'x.zip',maxEdge:0}});assert.equal(invalid.isError,true);
  }finally{await client.close();await rm(temp,{recursive:true,force:true});}
});
