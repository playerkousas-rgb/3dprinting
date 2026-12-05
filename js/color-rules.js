/** Validate all explicit source-face assignments before changing any colors.
 * Rules replace previous explicit assignments, starting from original colors.
 * Face IDs are zero-based source triangle indices, never cut-part indices. */
export function applyFaceColorRules(faceCount, originalColors, rules) {
  if(!Number.isSafeInteger(faceCount)||faceCount<0||!Array.isArray(rules)||rules.length>1000)throw new Error('Invalid face color rules.');
  if(originalColors!==null&&(!Array.isArray(originalColors)||originalColors.length!==faceCount))throw new Error('Invalid source colors.');
  const seen=new Set(),normalized=[];let total=0;
  for(const rule of rules){
    if(!rule||typeof rule!=='object'||typeof rule.color!=='string'||!/^#[0-9a-f]{6}$/i.test(rule.color)||!Array.isArray(rule.faceIndices)||!rule.faceIndices.length||typeof rule.label!=='string'||rule.label.length>100)throw new Error('Each rule needs a label, #RRGGBB color and non-empty faceIndices.');
    total+=rule.faceIndices.length;if(total>1000000)throw new Error('At most 1,000,000 face assignments per request.');
    for(const face of rule.faceIndices){if(!Number.isSafeInteger(face)||face<0||face>=faceCount)throw new Error('Face index is outside the source mesh.');if(seen.has(face))throw new Error('A face cannot appear in more than one rule.');seen.add(face);}
    normalized.push({label:rule.label,color:rule.color.toUpperCase(),faceIndices:[...rule.faceIndices]});
  }
  if(!total)return {colors:originalColors?.slice()||null,rules:normalized,faceCount:0};
  const colors=originalColors?.slice()||Array(faceCount).fill('#D0D0D0');
  for(const rule of normalized)for(const face of rule.faceIndices)colors[face]=rule.color;
  return {colors,rules:normalized,faceCount:total};
}
