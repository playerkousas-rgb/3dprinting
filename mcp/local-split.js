import {realpath,stat,readFile,open,unlink} from 'node:fs/promises';
import path from 'node:path';
import Module from 'manifold-3d';
import {STLLoader} from 'three/addons/loaders/STLLoader.js';
import {solidFromGeometry,cutModel,toGeometry,solidCentroid,suggestPlacement} from '../js/geometry.js';
import {createArchive} from '../js/exporter.js';

const manifold=Module().then(m=>{m.setup();return m;});
const within=(root,p)=>{const r=path.relative(root,p);return r===''||(!r.startsWith(`..${path.sep}`)&&r!=='..'&&!path.isAbsolute(r));};
function requireRelative(p,ext){
  if(typeof p!=='string'||!p||path.isAbsolute(p)||p.includes('\0')||path.extname(p).toLowerCase()!==ext)throw new Error(`Use a relative ${ext} path inside the configured root.`);
}
export async function splitLocalSTL(rootDir,{input,output,target,maxEdge,clearance=0.4,allowLarge=false,jointType='pins',autoOrient=false}){
  requireRelative(input,'.stl');requireRelative(output,'.zip');
  if(!Number.isFinite(target)||target<=0||target>5000||!Number.isFinite(maxEdge)||maxEdge<30||maxEdge>5000||!Number.isFinite(clearance)||clearance<0||clearance>1||!['pins','integrated','dovetail'].includes(jointType)||typeof autoOrient!=='boolean'||typeof allowLarge!=='boolean')throw new Error('Invalid target, printer edge, clearance or export options.');
  const root=await realpath(rootDir),src=await realpath(path.resolve(root,input));
  if(!within(root,src))throw new Error('Input path is outside the configured root.');
  const outputPath=path.resolve(root,output),parent=await realpath(path.dirname(outputPath));
  if(!within(root,parent))throw new Error('Output path is outside the configured root.');
  const dest=path.join(parent,path.basename(outputPath));
  const info=await stat(src);if(!info.isFile()||!info.size)throw new Error('Input must be a non-empty file.');
  if(info.size>50*1024*1024&&!allowLarge)throw new Error('File exceeds 50 MiB; explicit allowLarge is required.');
  const bytes=await readFile(src);
  if(bytes.length>50*1024*1024&&!allowLarge)throw new Error('File exceeds 50 MiB; explicit allowLarge is required.');
  const arrayBuffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  const source=new STLLoader().parse(arrayBuffer),M=await manifold;let solid,result;const exportParts=[];
  try{
    const prepared=solidFromGeometry(M,source,target);solid=prepared.solid;
    result=cutModel(M,solid,prepared.size,maxEdge,()=>{},{jointType,clearance});
    for(const part of result.parts){const centroid=solidCentroid(part.solid);exportParts.push({idx:part.idx,component:part.component,geometry:toGeometry(part.solid),centroid,placement:suggestPlacement(part.solid,centroid),colors:null});}
    const blob=await createArchive(exportParts,result.joints,result.jointCount,clearance,jointType,{autoOrient,insertionChecked:result.insertionChecked===true});
    // Exclusive creation protects existing files; a failed write removes only
    // the file this process created. This is not an OS sandbox against races.
    const file=await open(dest,'wx');
    try{await file.writeFile(new Uint8Array(await blob.arrayBuffer()));await file.close();}
    catch(error){await file.close().catch(()=>{});await unlink(dest).catch(()=>{});throw error;}
    return {output:path.relative(root,dest),partCount:result.parts.length,pinCount:result.jointCount,jointCount:result.joints.length,connectorCount:result.connectorCount,jointType,autoOrient,insertionChecked:result.insertionChecked===true};
  } finally {source.dispose();solid?.delete();if(result)for(const p of result.parts)p.solid.delete();for(const p of exportParts)p.geometry.dispose();}
}
