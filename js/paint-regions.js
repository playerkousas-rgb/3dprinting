// Deliberately geometric, not semantic: select only edge-connected triangles
// whose normals remain close to the clicked face's normal.
export function coplanarRegion(positions, seed, maxAngleDegrees=5, colors=null) {
  const count=positions.length/9;
  if(!Number.isInteger(count)||!Number.isInteger(seed)||seed<0||seed>=count) throw Error('未能選取模型表面。');
  if(count>200000)throw Error('手動選色暫限 20 萬個三角面；仍可不選色直接切件。');
  const normals=new Float64Array(count*3),edges=new Map(),edgeKeys=new Array(count);
  const vertex=(i,j)=>`${positions[i*9+j*3]},${positions[i*9+j*3+1]},${positions[i*9+j*3+2]}`;
  for(let i=0;i<count;i++){
    const k=i*9,ax=positions[k+3]-positions[k],ay=positions[k+4]-positions[k+1],az=positions[k+5]-positions[k+2],bx=positions[k+6]-positions[k],by=positions[k+7]-positions[k+1],bz=positions[k+8]-positions[k+2];
    const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx,length=Math.hypot(nx,ny,nz);
    if(length){normals[i*3]=nx/length;normals[i*3+1]=ny/length;normals[i*3+2]=nz/length;}
    const v=[vertex(i,0),vertex(i,1),vertex(i,2)];edgeKeys[i]=[];
    for(let j=0;j<3;j++){const a=v[j],b=v[(j+1)%3],key=a<b?`${a}|${b}`:`${b}|${a}`;edgeKeys[i].push(key);const faces=edges.get(key);if(faces)faces.push(i);else edges.set(key,[i]);}
  }
  const n=seed*3,normal=[normals[n],normals[n+1],normals[n+2]];
  if(Math.hypot(...normal)<0.5)throw Error('未能選取模型表面。');
  const threshold=Math.cos(maxAngleDegrees*Math.PI/180),seen=new Uint8Array(count),queue=[seed],region=[];seen[seed]=1;
  for(let head=0;head<queue.length;head++){
    const face=queue[head];region.push(face);
    for(const key of edgeKeys[face])for(const next of edges.get(key)){
      if(seen[next])continue;seen[next]=1;if(colors && colors[next]!==colors[seed])continue;const i=next*3;
      if(normal[0]*normals[i]+normal[1]*normals[i+1]+normal[2]*normals[i+2]>=threshold)queue.push(next);
    }
  }
  return region;
}

// A connected 3D brush around the clicked point. This is not semantic part
// selection: radius and 3D proximity determine coverage, including curves.
export function brushRegion(positions,seed,point,radius){
  const count=positions.length/9;
  if(!Number.isInteger(count)||!Number.isInteger(seed)||seed<0||seed>=count||!Array.isArray(point)||point.length!==3||!point.every(Number.isFinite)||!Number.isFinite(radius)||radius<=0)throw Error('未能選取模型表面。');
  if(count>200000)throw Error('手動選色暫限 20 萬個三角面；仍可不選色直接切件。');
  const edges=new Map(),faceEdges=new Array(count),vertex=(i,j)=>`${positions[i*9+j*3]},${positions[i*9+j*3+1]},${positions[i*9+j*3+2]}`;
  for(let i=0;i<count;i++){
    const v=[vertex(i,0),vertex(i,1),vertex(i,2)],keys=[];
    for(let j=0;j<3;j++){const a=v[j],b=v[(j+1)%3],key=a<b?`${a}|${b}`:`${b}|${a}`;keys.push(key);const faces=edges.get(key);if(faces)faces.push(i);else edges.set(key,[i]);}faceEdges[i]=keys;
  }
  const inside=i=>{const k=i*9;for(let j=0;j<3;j++){const n=k+j*3;if(Math.hypot(positions[n]-point[0],positions[n+1]-point[1],positions[n+2]-point[2])<=radius)return true;}return false;};
  const seen=new Uint8Array(count),queue=[seed];seen[seed]=1;
  for(let head=0;head<queue.length;head++)for(const key of faceEdges[queue[head]])for(const next of edges.get(key)){if(seen[next])continue;seen[next]=1;if(inside(next))queue.push(next);}
  return queue;
}
