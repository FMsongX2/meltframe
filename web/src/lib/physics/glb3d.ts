import {multiply,translation} from '../renderer/mat4';
import {PCG32} from './fixed';
import type {Mesh3DData} from './types';

type Node3D={matrix?:number[];translation?:number[];rotation?:number[];scale?:number[];mesh?:number;children?:number[]};
type Primitive={attributes:Record<string,number>;indices?:number;material?:number;mode?:number};
type Document3D={
  scene?:number;scenes:{nodes:number[]}[];nodes:Node3D[];meshes:{primitives:Primitive[]}[];
  bufferViews:{buffer:number;byteOffset?:number;byteLength:number;byteStride?:number}[];
  accessors:{bufferView:number;byteOffset?:number;count:number;componentType:number;type:string;normalized?:boolean}[];
  materials?:{pbrMetallicRoughness?:{baseColorFactor?:number[];baseColorTexture?:{index:number}}}[];
  textures?:{source:number}[];images?:{bufferView?:number;mimeType?:string}[];
};
const unit=(v:number)=>Math.max(0,Math.min(1,v));
const srgb=(c:number)=>Math.round(255*unit(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055));

function localMatrix(node:Node3D){
  if(node.matrix)return new Float32Array(node.matrix);
  const [x,y,z,w]=node.rotation??[0,0,0,1],[a,b,c]=node.scale??[1,1,1],[tx,ty,tz]=node.translation??[0,0,0];
  return Float32Array.of(
    a*(1-2*(y*y+z*z)),a*2*(x*y+z*w),a*2*(x*z-y*w),0,
    b*2*(x*y-z*w),b*(1-2*(x*x+z*z)),b*2*(y*z+x*w),0,
    c*2*(x*z+y*w),c*2*(y*z-x*w),c*(1-2*(x*x+y*y)),0,tx,ty,tz,1);
}

export function meshBounds(p:Float32Array){
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
  for(let i=0;i<p.length;i+=3){
    minX=Math.min(minX,p[i]);maxX=Math.max(maxX,p[i]);
    minY=Math.min(minY,p[i+1]);maxY=Math.max(maxY,p[i+1]);
    minZ=Math.min(minZ,p[i+2]);maxZ=Math.max(maxZ,p[i+2]);
  }
  return {minX,minY,minZ,maxX,maxY,maxZ,height:Math.max(.05,maxY-minY)};
}

function smoothMeshNormals(p:Float32Array,indices:Uint32Array,n:Float32Array,start=0,end=indices.length){
  for(let i=start;i<end;i+=3){
    const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2];
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2],u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    for(let j=i;j<i+3;j++){
      const k=3*indices[j];n[k]+=y*w-z*v;n[k+1]+=z*u-x*w;n[k+2]+=x*v-y*u;
    }
  }
}
function normalizeNormals(n:Float32Array){
  for(let i=0;i<n.length;i+=3){
    const length=Math.hypot(n[i],n[i+1],n[i+2]);
    if(length){n[i]/=length;n[i+1]/=length;n[i+2]/=length;}
    else n[i+2]=1;
  }
}
export function recomputeNormals(mesh:Pick<Mesh3DData,'positions'|'indices'|'normals'>){
  mesh.normals.fill(0);smoothMeshNormals(mesh.positions,mesh.indices,mesh.normals);normalizeNormals(mesh.normals);
}

function readGlb(buffer:ArrayBuffer){
  const data=new DataView(buffer),size=buffer.byteLength;
  if(size<12||data.getUint32(0,true)!==0x46546c67||data.getUint32(4,true)!==2||data.getUint32(8,true)!==size)throw new Error('Invalid GLB 2 header');
  let json:Document3D|undefined,bin=0,length=0;
  for(let i=12;i<size;){
    const len=data.getUint32(i,true),kind=data.getUint32(i+4,true);i+=8;
    if(i+len>size)throw new Error('Truncated GLB chunk');
    if(kind===0x4e4f534a)json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,i,len)));
    if(kind===0x004e4942){bin=i;length=len;}
    i+=len;
  }
  if(!json||!bin)throw new Error('Missing GLB JSON or BIN');
  const doc=json;
  function view(id:number){
    const v=doc.bufferViews[id],offset=v.byteOffset??0;
    if(v.buffer!==0||offset<0||offset+v.byteLength>length)throw new Error('Invalid GLB buffer view');
    return {offset:bin+offset,size:v.byteLength,stride:v.byteStride};
  }
  function accessor(id:number,type:string){
    const a=doc.accessors[id];
    if(!a||a.type!==type)throw new Error(`Expected ${type} accessor`);
    const v=view(a.bufferView),offset=a.byteOffset??0,t=a.componentType;
    const bytes=t===5121?1:t===5123?2:4,components=type==='SCALAR'?1:Number(type[3]);
    const width=components*bytes,stride=v.stride??width;
    if(!Number.isSafeInteger(a.count)||a.count<1||offset<0||stride<width||offset+(a.count-1)*stride+width>v.size)throw new Error('Invalid GLB accessor bounds');
    if(type==='SCALAR'?![5121,5123,5125].includes(t):![5121,5123,5126].includes(t))throw new Error('Unsupported GLB component');
    const divisor=a.normalized&&t!==5126?(t===5121?255:65535):1;
    return {count:a.count,components,get(i:number,c=0){
      const p=v.offset+offset+i*stride+c*bytes;
      if(t===5126)return data.getFloat32(p,true);
      if(t===5125)return data.getUint32(p,true);
      return (t===5121?data.getUint8(p):data.getUint16(p,true))/divisor;
    }};
  }
  const parts:{primitive:Primitive;m:Float32Array}[]=[],seen=new Set<number>();
  let vertexCount=0,indexCount=0;
  function visit(id:number,parent:Float32Array){
    if(seen.has(id))throw new Error('Invalid GLB node hierarchy');
    seen.add(id);
    const node=doc.nodes[id],m=multiply(parent,localMatrix(node));
    if(node.mesh!==undefined)for(const primitive of doc.meshes[node.mesh].primitives){
      if((primitive.mode??4)!==4)throw new Error('Expected GLB triangle lists');
      const count=accessor(primitive.attributes.POSITION,'VEC3').count;
      const total=primitive.indices===undefined?count:accessor(primitive.indices,'SCALAR').count;
      if(total%3)throw new Error('Incomplete GLB triangle');
      vertexCount+=count;indexCount+=total;parts.push({primitive,m});
    }
    node.children?.forEach(child=>visit(child,m));
  }
  const identity=translation(0,0,0);
  if(doc.scene!==undefined)doc.scenes[doc.scene].nodes.forEach(id=>visit(id,identity));
  else{
    const children=new Set(doc.nodes.flatMap(node=>node.children??[]));
    doc.nodes.forEach((_,id)=>{if(!children.has(id))visit(id,identity);});
  }
  if(!indexCount)throw new Error('No GLB triangles');
  const positions=new Float32Array(vertexCount*3),normals=new Float32Array(positions.length),uvs=new Float32Array(vertexCount*2);
  const indices=new Uint32Array(indexCount),colors=new Uint8Array(vertexCount*4);
  const images=new Map<number,{start:number;end:number;colored:boolean}[]>();
  let base=0,cursor=0;
  for(const {primitive,m} of parts){
    const {POSITION,NORMAL,TEXCOORD_0,COLOR_0}=primitive.attributes;
    const pos=accessor(POSITION,'VEC3'),normal=NORMAL===undefined?null:accessor(NORMAL,'VEC3');
    const uv=TEXCOORD_0===undefined?null:accessor(TEXCOORD_0,'VEC2');
    const col=COLOR_0===undefined?null:accessor(COLOR_0,doc.accessors[COLOR_0].type==='VEC4'?'VEC4':'VEC3');
    for(const attr of [normal,uv,col])if(attr&&attr.count!==pos.count)throw new Error('Mismatched GLB attribute counts');
    const pbr=primitive.material===undefined?undefined:doc.materials?.[primitive.material]?.pbrMetallicRoughness;
    const factor=pbr?.baseColorFactor,texture=pbr?.baseColorTexture;
    const fallback=factor?[srgb(factor[0]),srgb(factor[1]),srgb(factor[2]),Math.round(255*(factor[3]??1))]:[220,215,205,255];
    if(texture){
      const id=doc.textures?.[texture.index]?.source;
      if(id!==undefined){
        const ranges=images.get(id)??[];ranges.push({start:base,end:base+pos.count,colored:!!col});images.set(id,ranges);
      }
    }
    // Cofactors give the inverse transpose up to determinant magnitude.
    const a=m[5]*m[10]-m[6]*m[9],b=m[6]*m[8]-m[4]*m[10],c=m[4]*m[9]-m[5]*m[8];
    const d=m[9]*m[2]-m[10]*m[1],e=m[10]*m[0]-m[8]*m[2],f=m[8]*m[1]-m[9]*m[0];
    const g=m[1]*m[6]-m[2]*m[5],h=m[2]*m[4]-m[0]*m[6],j=m[0]*m[5]-m[1]*m[4];
    const sign=m[0]*a+m[1]*b+m[2]*c<0?-1:1;
    for(let i=0;i<pos.count;i++){
      const k=base+i,x=pos.get(i),y=pos.get(i,1),z=pos.get(i,2);
      for(let r=0;r<3;r++)positions[3*k+r]=m[r]*x+m[4+r]*y+m[8+r]*z+m[12+r];
      if(normal){
        const u=normal.get(i),v=normal.get(i,1),w=normal.get(i,2);
        normals[3*k]=sign*(a*u+d*v+g*w);normals[3*k+1]=sign*(b*u+e*v+h*w);normals[3*k+2]=sign*(c*u+f*v+j*w);
      }
      if(uv){uvs[2*k]=uv.get(i);uvs[2*k+1]=uv.get(i,1);}
      if(col){
        for(let r=0;r<3;r++)colors[4*k+r]=srgb(col.get(i,r));
        colors[4*k+3]=col.components===4?Math.round(255*unit(col.get(i,3))):255;
      }else colors.set(fallback,4*k);
    }
    const list=primitive.indices===undefined?null:accessor(primitive.indices,'SCALAR'),start=cursor;
    for(let i=0;i<(list?.count??pos.count);i++){
      const index=list?list.get(i):i;
      if(index>=pos.count||!Number.isInteger(index))throw new Error('Invalid GLB index');
      indices[cursor++]=base+index;
    }
    if(sign<0)for(let i=start;i<cursor;i+=3){const tmp=indices[i];indices[i]=indices[i+1];indices[i+1]=tmp;}
    if(!normal)smoothMeshNormals(positions,indices,normals,start,cursor);
    base+=pos.count;
  }
  normalizeNormals(normals);
  const {minX,maxX,minY,maxY,minZ,maxZ}=meshBounds(positions);
  const scale=Math.min(.66/(maxX-minX),.58/(maxY-minY),.42/(maxZ-minZ));
  if(!Number.isFinite(scale))throw new Error('Invalid GLB bounds');
  for(let i=0;i<positions.length;i+=3){
    positions[i]=(positions[i]-(minX+maxX)/2)*scale;
    positions[i+1]=2.38+(positions[i+1]-minY)*scale;
    positions[i+2]=(positions[i+2]-(minZ+maxZ)/2)*scale;
  }
  const mesh:Mesh3DData={positions,normals,uvs,indices,colors,source:'glb',vertexCount,triangleCount:indexCount/3};
  return {mesh,images,doc,view};
}

export function parseGlbSync(buffer:ArrayBuffer):Mesh3DData{return readGlb(buffer).mesh;}
const texel=(u:number,v:number,w:number,h:number)=>4*(Math.min(w-1,Math.floor(unit(u)*w))+w*Math.min(h-1,Math.floor(unit(v)*h)));

export async function parseGlb(buffer:ArrayBuffer):Promise<Mesh3DData>{
  const {mesh,images,doc,view}=readGlb(buffer);
  if(typeof createImageBitmap!=='function')return mesh;
  for(const [id,ranges] of images){
    const image=doc.images?.[id];if(image?.bufferView===undefined||!image.mimeType)continue;
    let bitmap:ImageBitmap|undefined;
    try{
      const {offset,size}=view(image.bufferView),bytes=new Uint8Array(buffer,offset,size);
      bitmap=await createImageBitmap(new Blob([bytes],{type:image.mimeType}));
      const {width,height}=bitmap;
      const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d');
      if(!ctx||!('drawImage' in ctx))continue;
      ctx.drawImage(bitmap,0,0);
      const pixels=ctx.getImageData(0,0,width,height).data;
      mesh.textureRgba=pixels;mesh.textureWidth=width;mesh.textureHeight=height;
      // A single texture can be sampled per fragment. Mixed materials share a vertex buffer.
      if(ranges.reduce((n,r)=>n+(r.colored?0:r.end-r.start),0)===mesh.vertexCount)delete mesh.colors;
      else for(const {start,end,colored} of ranges)if(!colored)for(let i=start;i<end;i++){
        const k=texel(mesh.uvs[2*i],mesh.uvs[2*i+1],width,height);
        for(let c=0;c<4;c++)mesh.colors![4*i+c]=pixels[k+c];
      }
    }catch{ /* Keep the synchronous material or vertex colors. */ }
    finally{bitmap?.close?.();}
  }
  return mesh;
}

export function sampleMeshVolume3D(mesh:Mesh3DData,targetCount=3200,seed=42){
  const {positions:p,normals,indices,colors,uvs,textureRgba,textureWidth,textureHeight}=mesh;
  const {minX,maxX,minY,maxY,minZ,maxZ,height}=meshBounds(p);
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2,cz=(minZ+maxZ)/2;
  const cdf=new Float64Array(indices.length/3);
  let total=0;
  for(let i=0;i<indices.length;i+=3){
    const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2];
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2],u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    total+=Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);cdf[i/3]=total;
  }
  if(!(total>0&&Number.isFinite(total)))throw new Error('Mesh has no usable surface');
  const rng=new PCG32(seed),random=()=>rng.next()/4294967296;
  const floats=()=>new Float32Array(targetCount),bytes=()=>new Uint8Array(targetCount);
  const x=floats(),y=floats(),z=floats(),frontKey=floats(),r=bytes(),g=bytes(),b=bytes(),coreR=bytes(),coreG=bytes(),coreB=bytes(),coreDepth=bytes();
  const inside=(value:number,center:number,max:number)=>center+Math.max(-.96*(max-center),Math.min(.96*(max-center),value-center));
  let a=0,d=0,c=0,u=0,v=0;
  const blend=(data:Float32Array|Uint8Array,stride:number,k:number)=>(1-u-v)*data[a*stride+k]+u*data[d*stride+k]+v*data[c*stride+k];
  for(let i=0;i<targetCount;i++){
    const key=random()*total;let lo=0,hi=cdf.length-1;
    while(lo<hi){const mid=(lo+hi)>>>1;if(cdf[mid]<=key)lo=mid+1;else hi=mid;}
    a=indices[3*lo];d=indices[3*lo+1];c=indices[3*lo+2];
    u=random();v=random();if(u+v>1){u=1-u;v=1-v;}
    let px=blend(p,3,0),py=blend(p,3,1),pz=blend(p,3,2);
    if(colors){r[i]=Math.round(blend(colors,4,0));g[i]=Math.round(blend(colors,4,1));b[i]=Math.round(blend(colors,4,2));}
    else if(textureRgba&&textureWidth&&textureHeight){
      const k=texel(blend(uvs,2,0),blend(uvs,2,1),textureWidth,textureHeight);
      r[i]=textureRgba[k];g[i]=textureRgba[k+1];b[i]=textureRgba[k+2];
    }else{r[i]=220;g[i]=215;b[i]=205;}
    if(i<Math.round(.72*targetCount))coreDepth[i]=Math.round(random()*55);
    else{
      const nx=blend(normals,3,0),ny=blend(normals,3,1),nz=blend(normals,3,2),len=Math.hypot(nx,ny,nz);
      const dist=Math.hypot(cx-px,cy-py,cz-pz)||1,valid=Number.isFinite(len)&&len>1e-6;
      const dx=(cx-px)/dist-(valid?.75*nx/len:0),dy=(cy-py)/dist-(valid?.75*ny/len:0),dz=(cz-pz)/dist-(valid?.75*nz/len:0);
      const step=(.02+random()*.085)/(Math.hypot(dx,dy,dz)||1);
      px=inside(px+dx*step,cx,maxX);py=inside(py+dy*step,cy,maxY);pz=inside(pz+dz*step,cz,maxZ);
      coreDepth[i]=Math.round(115+random()*140);
    }
    x[i]=px;y[i]=py;z[i]=pz;
    const sr=r[i],sg=g[i],sb=b[i],luma=.2126*sr+.7152*sg+.0722*sb;
    let cr=252,cg=240,cb=220,t=.45;
    if(Math.max(sr,sg,sb)-Math.min(sr,sg,sb)>75&&sr>=sb-20){cr=248;cg=238;cb=212;t=.72;}
    else if(luma>185){cr=120;cg=62;cb=24;t=.68;}
    else if(luma<95||sb>sr+20){cr=246;cg=188;cb=68;t=.56;}
    coreR[i]=Math.round(sr+(cr-sr)*t);coreG[i]=Math.round(sg+(cg-sg)*t);coreB[i]=Math.round(sb+(cb-sb)*t);
    const lobe=.035*Math.sin(14*px+9*pz)+.022*Math.cos(18*pz-11*px);
    frontKey[i]=unit(1-unit((py-minY)/height)+lobe-.04*(1-coreDepth[i]/255));
  }
  return {x,y,z,r,g,b,coreR,coreG,coreB,coreDepth,frontKey,minY,height};
}
