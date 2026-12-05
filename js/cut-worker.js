import * as THREE from 'three';
import {STLLoader} from 'three/addons/loaders/STLLoader.js';
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import {solidFromGeometry,cutWithFallback,toGeometry,colorsForSolid,solidCentroid,suggestPlacement} from './geometry.js';
import {applyFaceColorRules} from './color-rules.js';
import {coplanarRegion,brushRegion} from './paint-regions.js';
import {read3MF} from './three-mf.js';

let source=null, sourceColors=null, originalColors=null, sourceMetadata=[], sourceObjectInfo={};
const modulePromise=Module({locateFile:()=>wasmUrl}).then(m=>{m.setup();return m});
self.onmessage=async ({data})=>{
  try{
    if(data.type==='load'){
      source?.dispose();source=null;sourceColors=null;originalColors=null;sourceMetadata=[];sourceObjectInfo={};
      if(!data.file.size) throw Error('檔案是空的。');
      const buffer=await data.file.arrayBuffer();
      let loaded;
      if(/\.3mf$/i.test(data.file.name)){const parsed=await read3MF(buffer);loaded=parsed.geometry;sourceColors=parsed.colors;sourceMetadata=parsed.metadata;sourceObjectInfo=parsed.objectInfo;}else loaded=new STLLoader().parse(buffer);
      if(!loaded.attributes.position || loaded.attributes.position.count<3) {loaded.dispose();throw Error('STL 無有效三角面。');}
      const p=loaded.getAttribute('position');
      if(!Number.isFinite(p.array[0])) {loaded.dispose();throw Error('STL 尺寸無效。');}
      source=loaded;originalColors=sourceColors?.slice()||null;
      const clone=p.array.slice();
      self.postMessage({type:'loaded',positions:clone,triangles:p.count/3,hasColor:!!sourceColors,colors:sourceColors},[clone.buffer]);
    }else if(data.type==='paint'){
      if(!source)throw Error('請先選擇模型。');
      if(!/^#[0-9a-f]{6}$/i.test(data.color))throw Error('顏色格式無效。');
      const faces=data.mode==='brush'?brushRegion(source.attributes.position.array,data.face,data.point,data.radius):coplanarRegion(source.attributes.position.array,data.face,5,sourceColors);
      if(!sourceColors)sourceColors=Array(source.attributes.position.count/3).fill('#D0D0D0');
      for(const face of faces)sourceColors[face]=data.color.toUpperCase();
      self.postMessage({type:'painted',colors:sourceColors,faces:faces.length});
    }else if(data.type==='set-face-colors'){
      if(!source)throw Error('請先選擇模型。');
      const result=applyFaceColorRules(source.attributes.position.count/3,originalColors,data.rules);
      sourceColors=result.colors;
      self.postMessage({type:'face-colors-set',rules:result.rules,faceCount:result.faceCount});
    }else if(data.type==='reset-paint'){
      if(!source)throw Error('請先選擇模型。');
      sourceColors=originalColors?.slice()||null;
      self.postMessage({type:'painted',colors:sourceColors,faces:0,reset:true});
    }else if(data.type==='cut'){
      if(!source)throw Error('請先選擇模型。');
      const M=await modulePromise;let solid;let result;
      try{
        const prepared=solidFromGeometry(M,source,data.target,sourceColors);solid=prepared.solid;
        result=cutWithFallback(M,solid,prepared.size,data.edge,progress=>self.postMessage({type:'progress',...progress}),{jointType:data.jointType,clearance:data.clearance,puzzleMinHeight:data.puzzleMinHeight,cutPlanes:data.cutPlanes});
        const transfer=[],parts=result.parts.map(part=>{
          const geometry=toGeometry(part.solid),positions=geometry.attributes.position.array,index=geometry.index.array;
          transfer.push(positions.buffer,index.buffer);geometry.dispose();
          const centroid=solidCentroid(part.solid),placement=suggestPlacement(part.solid,centroid);
          return {idx:part.idx,component:part.component,centroid,placement,positions,index,colors:sourceColors ? colorsForSolid(part.solid,prepared.colorID,sourceColors) : null,metadata:sourceMetadata,objectInfo:sourceObjectInfo};
        });
        self.postMessage({type:'cut',parts,joints:result.joints,jointCount:result.jointCount,connectorCount:result.connectorCount,jointType:result.jointType,puzzleUnverified:result.puzzleUnverified||0,insertionChecked:result.insertionChecked===true,fallbackUsed:result.fallbackUsed===true,cutPlanes:result.cutPlanes||null},transfer);
      }finally{solid?.delete();if(result)for(const part of result.parts)part.solid.delete();}
    }
  }catch(error){self.postMessage({type:'error',message:error?.message||'計算失敗，請嘗試較小或較簡單的模型。'});}
};
