// Full-axis planes in the scaled, translated model coordinate system, in mm.
// Validate before changing a session; geometry validation checks actual size.
export function validateCutPlanes(value) {
  if(value===null)return null;
  if(!Array.isArray(value)||value.length!==3||value.some(axis=>!Array.isArray(axis)||axis.length>124))throw new Error('Cut planes must be three arrays.');
  const result=value.map(axis=>{
    let previous=0;
    return axis.map(p=>{if(typeof p!=='number'||!Number.isFinite(p)||p<=previous+1e-5||p>=5000)throw new Error('Cut plane positions must be finite, positive and strictly increasing.');previous=p;return p;});
  });
  if(result.reduce((n,a)=>n*(a.length+1),1)>125)throw new Error('Cut planes exceed 125 cells.');
  return result;
}
