// Conservative 3MF subset: one built mesh, flat per-triangle base/color-group colors.
// Unsupported paint, textures, assemblies and gradient colors fail closed.
import JSZip from 'jszip';
import {XMLParser,XMLValidator} from 'fast-xml-parser';
import * as THREE from 'three';

const list=x=>x===undefined?[]:Array.isArray(x)?x:[x];
const attr=(obj,name)=>obj?.['@_'+name];
const key=(obj,name)=>Object.keys(obj||{}).find(k=>k===name||k.endsWith(':'+name));
const get=(obj,name)=>obj?.[key(obj,name)];
const unsupported=()=>new Error('此 3MF 包含暫未支援的物件、貼圖或切片器塗色資料；為免遺失顏色，已停止處理。');

// Reject unhandled structure instead of silently discarding extension data.
function checkNode(node,attributes,children){
  if(!node||typeof node!=='object'||Array.isArray(node))throw unsupported();
  for(const [k,v] of Object.entries(node)){
    if(k==='#text'&&typeof v==='string'&&!v.trim())continue;
    if(k.startsWith('@_')?attributes.includes(k.slice(2)):children.includes(k))continue;
    throw unsupported();
  }
}

// Only standard descriptive metadata is supported. Unknown or structured
// metadata might carry slicer semantics and is rejected rather than stripped.
const metadataNames=new Set(['Title','Designer','Description','Copyright','LicenseTerms','Rating','CreationDate','ModificationDate','Application']);
function decodeXmlText(text){
  if(typeof text!=='string'||text.length>65536)throw unsupported();
  const entity=/&(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g;
  if(text.replace(entity,'').includes('&'))throw unsupported();
  return text.replace(entity,entity=>{
    const word=entity.slice(1,-1),known={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
    if(word in known)return known[word];
    const n=word[1]==='x'?parseInt(word.slice(2),16):parseInt(word.slice(1),10);
    if(!Number.isInteger(n)||!(n===9||n===10||n===13||(n>=0x20&&n<=0xd7ff)||(n>=0xe000&&n<=0xfffd)||(n>=0x10000&&n<=0x10ffff)))throw unsupported();
    return String.fromCodePoint(n);
  });
}
function escapeXmlText(text){return text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function escapeXmlAttribute(text){return escapeXmlText(text).replace(/"/g,'&quot;').replace(/\r/g,'&#13;').replace(/\n/g,'&#10;').replace(/\t/g,'&#9;');}
function validateObjectInfo(info){
  if(!info||typeof info!=='object'||Array.isArray(info)||Object.keys(info).some(k=>!['name','partnumber'].includes(k)))throw unsupported();
  for(const value of Object.values(info)){if(typeof value!=='string'||value.length>65536||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(value))throw unsupported();for(const c of value){const n=c.codePointAt(0);if(n>=0xd800&&n<=0xdfff)throw unsupported();}}
  return info;
}
function validateMetadata(metadata){
  if(!Array.isArray(metadata)||metadata.length>32)throw unsupported();
  for(const item of metadata){
    if(!item||!metadataNames.has(item.name)||typeof item.value!=='string'||item.value.length>65536||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(item.value)||!(item.preserve===undefined||['true','false','1','0'].includes(item.preserve)))throw unsupported();
    for(const c of item.value){const n=c.codePointAt(0);if(n>=0xd800&&n<=0xdfff)throw unsupported();}
  }
  return metadata;
}

export async function read3MF(buffer){
  const zip=await JSZip.loadAsync(buffer,{checkCRC32:false});
  const entries=Object.values(zip.files).filter(f=>!f.dir);
  if(entries.length>1000 || entries.some(f=>!Number.isFinite(f._data?.uncompressedSize)) || entries.reduce((n,f)=>n+f._data.uncompressedSize,0)>512*1024*1024) throw Error('3MF 解壓後資料過大或格式無效，已停止處理。');
  const models=entries.filter(f=>/^3d\/[^/]+\.model$/i.test(f.name));
  if(models.length!==1) throw unsupported();
  const allowed=new Set(['[content_types].xml','_rels/.rels',models[0].name.toLowerCase()]);
  if(entries.some(f=>!allowed.has(f.name.toLowerCase())))throw unsupported();
  if(entries.some(f=>/\.(png|jpe?g|webp)$/i.test(f.name) || /^metadata\/.*\.(config|json|xml)$/i.test(f.name))) throw unsupported();
  const xml=await models[0].async('string');
  if(/<!DOCTYPE|<!ENTITY|paint_color|mmu_segmentation|paint_supports|paint_seam|face_property|slic3rpe:|bambu|prusaslicer|orcaslicer/i.test(xml)) throw unsupported();
  if(XMLValidator.validate(xml)!==true)throw Error('3MF 模型 XML 格式無效。');
  const obj=new XMLParser({ignoreAttributes:false,attributeNamePrefix:'@_',parseAttributeValue:false,parseTagValue:false,trimValues:false,processEntities:false}).parse(xml);
  const model=get(obj,'model');if(!model)throw Error('3MF 缺少模型資料。');
  if(Object.keys(model).some(k=>k.startsWith('@_')&&!['@_unit','@_xml:lang','@_requiredextensions','@_xmlns'].includes(k)&&!k.startsWith('@_xmlns:')))throw unsupported();
  if(Object.keys(model).some(k=>!k.startsWith('@_')&&!['metadata','resources','build'].includes(k)&&!(k==='#text'&&typeof model[k]==='string'&&!model[k].trim())))throw unsupported();
  const rawMetadata=list(get(model,'metadata'));
  if(rawMetadata.length&&xml.includes('<![CDATA['))throw unsupported();
  const metadata=validateMetadata(rawMetadata.map(entry=>{
    if(!entry||typeof entry!=='object'||Object.keys(entry).some(k=>!['@_name','@_preserve','#text'].includes(k)))throw unsupported();
    return {name:attr(entry,'name'),value:decodeXmlText(entry['#text']??''),...(attr(entry,'preserve')!==undefined?{preserve:attr(entry,'preserve')}:{})};
  }));
  const required=(attr(model,'requiredextensions')||'').trim().split(/\s+/).filter(Boolean);
  if(required.some(prefix=>prefix!=='m' || attr(model,'xmlns:m')!=='http://schemas.microsoft.com/3dmanufacturing/material/2015/02'))throw unsupported();
  const units={micron:0.001,millimeter:1,centimeter:10,inch:25.4,foot:304.8,meter:1000};
  const scale=units[attr(model,'unit')||'millimeter'];if(!scale)throw unsupported();
  const resources=get(model,'resources'),build=get(model,'build'),allObjects=list(get(resources,'object')),items=list(get(build,'item'));
  checkNode(build,[],['item']);
  for(const item of items)checkNode(item,['objectid','transform'],[]);
  if(items.length!==1 || allObjects.length!==1)throw unsupported();
  for(const k of Object.keys(resources||{}))if(k.startsWith('@_'))throw unsupported();
  for(const k of Object.keys(resources||{}))if(!k.startsWith('@_')&&!(k==='#text'&&typeof resources[k]==='string'&&!resources[k].trim())&&!['object','basematerials','colorgroup'].includes(k.split(':').pop()))throw unsupported();
  const target=allObjects.find(o=>attr(o,'id')===attr(items[0],'objectid'));
  if(!target || get(target,'components') || !get(target,'mesh'))throw unsupported();
  if(Object.keys(target).some(k=>k.startsWith('@_') && !['@_id','@_type','@_pid','@_pindex','@_name','@_partnumber'].includes(k)))throw unsupported();
  checkNode(target,['id','type','pid','pindex','name','partnumber'],['mesh']);
  if(attr(target,'type')!==undefined&&attr(target,'type')!=='model')throw unsupported();
  const objectInfo=validateObjectInfo(Object.fromEntries(['name','partnumber'].filter(k=>attr(target,k)!==undefined).map(k=>[k,decodeXmlText(attr(target,k))])));
  const meshes=get(target,'mesh'),verts=list(get(get(meshes,'vertices'),'vertex')),tris=list(get(get(meshes,'triangles'),'triangle'));
  checkNode(meshes,[],['vertices','triangles']);
  checkNode(get(meshes,'vertices'),[],['vertex']);checkNode(get(meshes,'triangles'),[],['triangle']);
  for(const vertex of verts)checkNode(vertex,['x','y','z'],[]);
  for(const tri of tris)checkNode(tri,['v1','v2','v3','pid','p1','p2','p3'],[]);
  if(!verts.length||!tris.length)throw Error('3MF 沒有可用的三角面。');
  const palettes=new Map();
  for(const mat of list(get(resources,'basematerials'))){
    checkNode(mat,['id'],['base']);const bases=list(get(mat,'base'));for(const base of bases)checkNode(base,['name','displaycolor'],[]);
    if(!attr(mat,'id')||palettes.has(attr(mat,'id')))throw unsupported();palettes.set(attr(mat,'id'),bases.map(b=>attr(b,'displaycolor')));
  }
  for(const mat of list(get(resources,'colorgroup'))){
    const colorKey=key(mat,'color');checkNode(mat,['id'],colorKey?[colorKey]:[]);const entries=list(get(mat,'color'));for(const color of entries)checkNode(color,['color'],[]);
    if(!attr(mat,'id')||palettes.has(attr(mat,'id')))throw unsupported();palettes.set(attr(mat,'id'),entries.map(c=>attr(c,'color')));
  }
  if(palettes.has(attr(target,'id')))throw unsupported();
  if(get(resources,'texture2d')||get(resources,'texture2dgroup')||get(resources,'multiproperties')||get(resources,'compositematerials'))throw unsupported();
  const transform=(attr(items[0],'transform')||'1 0 0 0 1 0 0 0 1 0 0 0').trim().split(/\s+/).map(Number);
  if(transform.length!==12||transform.some(n=>!Number.isFinite(n)))throw Error('3MF 物件位置無效。');
  const t=transform,mat=new THREE.Matrix4().set(t[0],t[3],t[6],t[9],t[1],t[4],t[7],t[10],t[2],t[5],t[8],t[11],0,0,0,1);
  const positions=new Float32Array(tris.length*9),colors=[];let hasColor=false;
  const v=new THREE.Vector3();
  for(let i=0;i<tris.length;i++){
    const tri=tris[i];
    for(const name of Object.keys(tri))if(name.startsWith('@_')&&!['@_v1','@_v2','@_v3','@_pid','@_p1','@_p2','@_p3'].includes(name))throw unsupported();
    for(let j=1;j<=3;j++){
      const rawIndex=attr(tri,'v'+j),index=Number(rawIndex),pt=verts[index];if(typeof rawIndex!=='string'||!/^\d+$/.test(rawIndex)||!Number.isSafeInteger(index)||!pt)throw Error('3MF 三角面索引無效。');
      if(['x','y','z'].some(k=>typeof attr(pt,k)!=='string'||!attr(pt,k).trim()))throw Error('3MF 頂點無效。');
      v.set(Number(attr(pt,'x')),Number(attr(pt,'y')),Number(attr(pt,'z'))).applyMatrix4(mat).multiplyScalar(scale);
      if(![v.x,v.y,v.z].every(n=>Number.isFinite(Math.fround(n))))throw Error('3MF 頂點無效。');positions.set([v.x,v.y,v.z],i*9+(j-1)*3);
    }
    const pid=attr(tri,'pid')??attr(target,'pid'),p1=attr(tri,'p1')??attr(target,'pindex');
    if(pid===undefined){if(p1!==undefined||attr(tri,'p2')!==undefined||attr(tri,'p3')!==undefined)throw unsupported();colors.push('#D0D0D0');continue;}
    const p2=attr(tri,'p2')??p1,p3=attr(tri,'p3')??p1;
    if(p1===undefined||p1!==p2||p1!==p3)throw unsupported();
    if(typeof p1!=='string'||!/^\d+$/.test(p1)||!Number.isSafeInteger(Number(p1)))throw unsupported();
    const color=palettes.get(pid)?.[Number(p1)];if(!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color||''))throw unsupported();
    if(color.length===9 && color.slice(7).toUpperCase()!=='FF')throw unsupported();
    colors.push(color.slice(0,7).toUpperCase());hasColor=true;
  }
  if(mat.determinant()<0)throw unsupported();
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  return {geometry,colors:hasColor?colors:null,metadata,objectInfo};
}

export async function make3MF(geometry,colors,metadata=[],objectInfo={}){
  validateMetadata(metadata);validateObjectInfo(objectInfo);
  const positions=geometry.attributes.position.array,index=geometry.index.array,palette=colors?[...new Set(colors)]:[],map=new Map(palette.map((v,i)=>[v,i]));
  let vertices='';for(let i=0;i<positions.length;i+=3)vertices+=`<vertex x="${positions[i]}" y="${positions[i+1]}" z="${positions[i+2]}"/>`;
  let triangles='';for(let i=0;i<index.length;i+=3)triangles+=`<triangle v1="${index[i]}" v2="${index[i+1]}" v3="${index[i+2]}"${colors?` pid="2" p1="${map.get(colors[i/3])}"`:""}/>`;
  const xml=`<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" requiredextensions="m">${metadata.map(m=>`<metadata name="${m.name}"${m.preserve!==undefined?` preserve="${m.preserve}"`:""}>${escapeXmlText(m.value)}</metadata>`).join('')}<resources>${colors?`<m:colorgroup id="2">${palette.map(c=>`<m:color color="${c}FF"/>`).join('')}</m:colorgroup>`:""}<object id="1" type="model"${Object.entries(objectInfo).map(([name,value])=>` ${name}="${escapeXmlAttribute(value)}"`).join('')}><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
  const zip=new JSZip();zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>');zip.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');zip.file('3D/3dmodel.model',xml);
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
