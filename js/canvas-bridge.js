import {validateCutPlanes} from './cut-planes.js';
// A capability-limited bridge. Creation represents explicit user consent.
// Callers must independently verify the parent origin before constructing it.
export function createCanvasBridge({api,parent,origin,session,onClose=()=>{},onColors=()=>{},onSplit=()=>{}}){
  if(!api||!parent||typeof origin!=='string'||!session)throw new Error('Invalid bridge configuration.');
  let active=true,busy=false;
  const channel='scout.colorcut',version=1;
  const send=(type,id,payload={},transfer=[])=>{if(active)parent.postMessage({channel,version,session,type,id,...payload},origin,transfer);};
  async function receive(event){
    const d=event.data;
    if(!active||event.source!==parent||event.origin!==origin||!d||d.channel!==channel||d.version!==version||d.session!==session||typeof d.id!=='string'||d.id.length<1||d.id.length>100||typeof d.type!=='string')return;
    if(d.type==='disconnect'){send('disconnected',d.id);close();return;}
    if(busy){send('error',d.id,{error:'Another operation is in progress.'});return;}
    busy=true;
    try{
      let result,transfer=[];
      switch(d.type){
        case 'model-info': result=api.getModelInfo();break;
        case 'cut-planes': {const planes=validateCutPlanes(d.planes);api.setCutPlanes(planes);result={ok:true,planes};break;}
        case 'source': {const mesh=api.getSourceMesh();result=mesh;transfer=[mesh.positions.buffer];break;}
        case 'configure':
          // Validate all fields before mutating the session.
          if(typeof d.target!=='number'||!Number.isFinite(d.target)||d.target<=0||d.target>5000||typeof d.maxEdge!=='number'||!Number.isFinite(d.maxEdge)||d.maxEdge<30||d.maxEdge>5000||typeof d.clearance!=='number'||!Number.isFinite(d.clearance)||d.clearance<0||d.clearance>1||(d.jointType!==undefined&&!['pins','integrated','dovetail'].includes(d.jointType)))throw new Error('Invalid dimensions, clearance or joint type.');
          api.setTargetSize(d.target);api.setMaxEdge(d.maxEdge);api.setClearance(d.clearance);api.setJointType(d.jointType??'pins');result={ok:true};break;
        case 'face-colors': result=await api.setFaceColors(d.rules);if(active)try{onColors(api.getColorRules());}catch{result={...result,previewError:true};}break;
        case 'color-rules': result=api.getColorRules();break;
        case 'paint': result=await api.setColorRule({faceIndex:d.faceIndex,color:d.color});break;
        case 'reset-colors': await api.resetColors();result={ok:true};if(active)try{onColors([]);}catch{result.previewError=true;}break;
        case 'split': result=await api.autoCut();if(active)try{onSplit(api.getPreviewParts(),result);}catch{result={...result,previewError:true};}break;
        case 'parts': result=api.getParts();break;
        case 'export': {if(d.autoOrient!==undefined&&typeof d.autoOrient!=='boolean')throw new Error('Invalid orientation option.');const blob=await api.exportAll({autoOrient:d.autoOrient??false});const bytes=await blob.arrayBuffer();result={zip:bytes};transfer=[bytes];break;}
        default: throw new Error('Unsupported bridge request.');
      }
      send('result',d.id,{result},transfer);
    }catch(error){send('error',d.id,{error:error instanceof Error?error.message:'Operation failed.'});}
    finally{busy=false;if(!active){try{api.dispose();}catch{}}}
  }
  function close(){
    if(!active)return;send('closed',null);active=false;window.removeEventListener('message',receive);
    try{api.cancel();}catch{}try{api.dispose();}catch{}onClose();
  }
  window.addEventListener('message',receive);
  send('ready',null,{capabilities:['source','model-info','cut-planes','configure','face-colors','color-rules','paint','reset-colors','split','parts','export']});
  return {close};
}

export function requestedParentOrigin(search){
  const params=new URLSearchParams(search);if(params.get('embed')!=='1')return null;
  const raw=params.get('parentOrigin');if(!raw)return null;
  try{const u=new URL(raw);if(u.origin!==raw)return null;const local=['localhost','127.0.0.1'].includes(u.hostname);return u.protocol==='https:'||(local&&u.protocol==='http:')?u.origin:null;}catch{return null;}
}
