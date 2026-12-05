import * as THREE from 'three';
import {validateCutPlanes} from './cut-planes.js';
import {createArchive} from './exporter.js';

// A separate, local-only engine session. No UI automation or network upload.
export class ColorCutEngine {
  constructor(){this.worker=null;this.pending=null;this.exporting=false;this.loaded=false;this.sourcePositions=null;this.colorRules=[];this.target=600;this.edge=180;this.clearance=0.4;this.jointType='pins';this.puzzleMinHeight=0;this.connectorCount=0;this.insertionChecked=false;this.cutPlanes=null;this.fallbackUsed=false;this.usedCutPlanes=null;this.parts=[];this.joints=[];this.pinCount=0;}
  assertIdle(){if(this.pending||this.exporting)throw new Error('A ColorCut operation is already in progress.');}
  clearResults(){for(const p of this.parts)p.geometry.dispose();this.parts=[];this.joints=[];this.pinCount=0;this.connectorCount=0;this.insertionChecked=false;this.fallbackUsed=false;this.usedCutPlanes=null;}
  resetWorker(){if(this.worker)this.worker.terminate();this.worker=null;this.loaded=false;this.sourcePositions=null;this.colorRules=[];this.cutPlanes=null;}
  callWorker(payload, expected, onProgress){
    if(!this.worker)throw new Error('Load a model first.');
    this.assertIdle();
    return new Promise((resolve,reject)=>{
      this.pending={resolve,reject,expected,onProgress};
      try{this.worker.postMessage(payload);}catch(error){this.pending=null;reject(error);}
    });
  }
  createWorker(){
    this.worker=new Worker(new URL('./cut-worker.js',import.meta.url),{type:'module'});
    this.worker.onmessage=({data})=>{
      const pending=this.pending;if(!pending)return;
      if(data.type==='progress'){try{pending.onProgress?.({...data});}catch{}return;}
      if(data.type==='error'){this.pending=null;pending.reject(new Error(data.message));return;}
      if(data.type===pending.expected){this.pending=null;pending.resolve(data);}
    };
    this.worker.onerror=()=>{const pending=this.pending;this.pending=null;this.resetWorker();this.clearResults();pending?.reject(new Error('Background processing failed.'));};
  }
  async loadSTL(file,{allowLarge=false}={}){
    this.assertIdle();
    if(!(file instanceof Blob))throw new TypeError('Provide a File or Blob containing an STL.');
    if(file.size===0)throw new Error('The STL is empty.');
    if(file.size>50*1024*1024&&!allowLarge)throw new Error('Large file: call loadSTL(file, {allowLarge:true}) after accepting the memory risk.');
    // Force STL parsing regardless of File.name; no hidden 3MF or network fetch.
    const source=new File([file],'model.stl',{type:'model/stl'});
    this.clearResults();this.resetWorker();this.createWorker();const active=this.worker;
    try{const result=await this.callWorker({type:'load',file:source},'loaded');this.loaded=true;this.sourcePositions=result.positions;return {triangles:result.triangles};}
    catch(error){if(this.worker===active)this.resetWorker();throw error;}
  }
  getSourceMesh(){this.assertIdle();if(!this.loaded)throw new Error('Load a model first.');return {positions:this.sourcePositions.slice(),triangleCount:this.sourcePositions.length/9};}
  getModelInfo(){
    this.assertIdle();if(!this.loaded)throw new Error('Load a model first.');
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],p=this.sourcePositions;
    for(let i=0;i<p.length;i++){const axis=i%3;min[axis]=Math.min(min[axis],p[i]);max[axis]=Math.max(max[axis],p[i]);}
    const size=max.map((v,i)=>v-min[i]),longest=Math.max(...size),scale=this.target/longest;
    if(!Number.isFinite(scale)||scale<=0)throw new Error('Invalid model bounds.');
    return {triangleCount:p.length/9,sourceBounds:{min,max},scaledSize:size.map(v=>v*scale),scale,scaledOrigin:[0,0,0],target:this.target,maxEdge:this.edge,cutPlanes:structuredClone(this.cutPlanes)};
  }
  setCutPlanes(value){this.assertIdle();if(!this.loaded)throw new Error('Load a model first.');const planes=validateCutPlanes(value);this.cutPlanes=planes;this.clearResults();}
  setTargetSize(value){this.assertIdle();if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>5000)throw new RangeError('Target size must be greater than 0 and at most 5000 mm.');if(value!==this.target)this.cutPlanes=null;this.target=value;this.clearResults();}
  setMaxEdge(value){this.assertIdle();if(typeof value!=='number'||!Number.isFinite(value)||value<30||value>5000)throw new RangeError('Printer edge must be 30–5000 mm.');this.edge=value;this.clearResults();}
  setClearance(value){this.assertIdle();if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1)throw new RangeError('Diameter clearance must be 0–1 mm.');this.clearance=value;this.clearResults();}
  setJointType(value){this.assertIdle();if(!['pins','none','puzzle','integrated','dovetail'].includes(value))throw new RangeError('Invalid joint type.');this.jointType=value;this.clearResults();}
  setPuzzleMinHeight(value){this.assertIdle();if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>5000)throw new RangeError('Puzzle minimum height must be 0–5000 mm.');this.puzzleMinHeight=value;this.clearResults();}
  async setColorRule({faceIndex,color}){
    this.assertIdle();if(!this.loaded)throw new Error('Load a model first.');
    if(!Number.isInteger(faceIndex)||faceIndex<0||typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw new Error('Supply a source triangle index and #RRGGBB color.');
    this.clearResults();const result=await this.callWorker({type:'paint',face:faceIndex,color},'painted');this.colorRules=null;return {faceCount:result.faces};
  }
  async setFaceColors(rules){
    this.assertIdle();if(!this.loaded)throw new Error('Load a model first.');
    const result=await this.callWorker({type:'set-face-colors',rules},'face-colors-set');
    this.clearResults();this.colorRules=result.rules;return {faceCount:result.faceCount,ruleCount:result.rules.length};
  }
  getColorRules(){this.assertIdle();if(!this.loaded)throw new Error('Load a model first.');return this.colorRules===null?null:structuredClone(this.colorRules);}
  async resetColors(){this.assertIdle();if(!this.loaded)throw new Error('Load a model first.');await this.callWorker({type:'reset-paint'},'painted');this.clearResults();this.colorRules=[];}

  async autoCut({onProgress}={}){
    this.assertIdle();if(!this.loaded)throw new Error('Load a model first.');if(onProgress!==undefined&&typeof onProgress!=='function')throw new TypeError('onProgress must be a function.');
    this.clearResults();const result=await this.callWorker({type:'cut',target:this.target,edge:this.edge,jointType:this.jointType,clearance:this.clearance,puzzleMinHeight:this.puzzleMinHeight,cutPlanes:this.cutPlanes},'cut',onProgress);
    this.parts=result.parts.map(p=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p.positions,3));g.setIndex(new THREE.BufferAttribute(p.index,1));return {idx:p.idx,component:p.component,centroid:p.centroid,placement:p.placement,geometry:g,colors:p.colors};});
    this.joints=result.joints;this.pinCount=result.jointCount;this.connectorCount=result.connectorCount;this.insertionChecked=result.insertionChecked===true;this.fallbackUsed=result.fallbackUsed===true;this.usedCutPlanes=result.cutPlanes||this.cutPlanes;return this.getParts();
  }
  getParts(){
    this.assertIdle();
    return {parts:this.parts.map((p,i)=>{p.geometry.computeBoundingBox();return {index:i,grid:[...p.idx],component:p.component,centroid:[...p.centroid],placement:p.placement?{...p.placement}:null,bounds:{min:p.geometry.boundingBox.min.toArray(),max:p.geometry.boundingBox.max.toArray()},colored:!!p.colors};}),joints:structuredClone(this.joints),pinCount:this.pinCount,connectorCount:this.connectorCount,jointType:this.jointType,insertionChecked:this.insertionChecked,fallbackUsed:this.fallbackUsed,usedCutPlanes:structuredClone(this.usedCutPlanes)};
  }
  // Internal UI preview uses independent geometry copies; no transform changes export.
  getPreviewParts(){this.assertIdle();return this.parts.map(p=>({geometry:p.geometry.clone(),colors:p.colors?.slice()||null}));}
  async exportAll({autoOrient=false}={}){
    this.assertIdle();if(!this.parts.length)throw new Error('Split a model before exporting.');this.exporting=true;
    try{return await createArchive(this.parts,this.joints,this.pinCount,this.clearance,this.jointType,{autoOrient,insertionChecked:this.insertionChecked,fallbackUsed:this.fallbackUsed});}finally{this.exporting=false;}
  }
  cancel(){
    if(this.exporting)throw new Error('ZIP generation cannot be cancelled.');
    if(!this.pending)return false;
    const pending=this.pending;this.pending=null;this.resetWorker();this.clearResults();pending.reject(new Error('Operation cancelled; reload the model.'));return true;
  }
  dispose(){this.assertIdle();this.resetWorker();this.clearResults();}
}
