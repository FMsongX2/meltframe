import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {buildSculptedMeshFromDepth,estimatePhotometricDepth,parseGlb,parseGlbSync,sampleMeshVolume3D,PbfEngine3D,bowlFloorY,MASK_H,MASK_W,type DemoMeta} from '..';

function demo(id:string){
  const file=readFileSync(`public/demos/${id}/model.glb`);
  return parseGlbSync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength) as ArrayBuffer);
}

it.each(['espresso','apple','toy'])('fits the full %s model and preserves Blender pigments',id=>{
  const {positions,colors,vertexCount,triangleCount}=demo(id);
  expect(vertexCount).toBeGreaterThan(100);expect(triangleCount).toBeGreaterThan(100);
  const clusters=new Set<number>();
  let left=Infinity,right=-Infinity,near=Infinity,far=-Infinity;
  for(let i=0;i<vertexCount;i++){
    const x=positions[i*3],y=positions[i*3+1],z=positions[i*3+2];
    if(!(y>=2.37&&y<=2.99))throw new Error(`Invalid height ${y}`);
    left=Math.min(left,x);right=Math.max(right,x);near=Math.min(near,z);far=Math.max(far,z);
    clusters.add((colors![4*i]>>5)*64+(colors![4*i+1]>>5)*8+(colors![4*i+2]>>5));
  }
  expect(left+right).toBeCloseTo(0,5);expect(near+far).toBeCloseTo(0,5);
  expect(right-left).toBeLessThanOrEqual(.66001);expect(far-near).toBeLessThanOrEqual(.42001);
  expect(clusters.size).toBeGreaterThanOrEqual(3);
});

// Interleaved geometry, distinct accessor offsets, and an unreferenced mesh instance.
function fixture(componentType:number,colorType:number,scene?:number){
  const bin=new ArrayBuffer(116),data=new DataView(bin);
  for(let i=0;i<3;i++){
    const k=4+i*32;
    data.setFloat32(k,i===1?1:0,true);data.setFloat32(k+4,i===2?1:0,true);
    data.setFloat32(k+12,i===1?1:0,true);data.setFloat32(k+16,i===2?1:0,true);
    if(colorType===5126)data.setFloat32(k+20,.5,true);
    else if(colorType===5123)data.setUint16(k+20,32768,true);
    else data.setUint8(k+20,128);
    if(componentType===5125)data.setUint32(104+i*4,i,true);
    else if(componentType===5123)data.setUint16(104+i*2,i,true);
    else data.setUint8(104+i,i);
  }
  const doc={asset:{version:'2.0'},scene,scenes:[{nodes:[0]}],nodes:[
    {children:[1],rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],scale:[2,1,1]},
    {mesh:0,translation:[1,0,0]}, {mesh:0,matrix:[-1,0,0,0,0,1,0,0,0,0,1,0,5,0,0,1]}
  ],meshes:[{primitives:[{attributes:{POSITION:0,TEXCOORD_0:1,COLOR_0:2},indices:componentType?3:undefined},
    {attributes:{POSITION:0},material:0},{attributes:{POSITION:0}}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[0,.5,0,1]}}],buffers:[{byteLength:116}],
    bufferViews:[{buffer:0,byteOffset:4,byteStride:32,byteLength:96},{buffer:0,byteOffset:100,byteLength:16}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'},
      {bufferView:0,byteOffset:12,componentType:5126,count:3,type:'VEC2'},
      {bufferView:0,byteOffset:20,componentType:colorType,normalized:colorType!==5126,count:3,type:'VEC3'},
      {bufferView:1,byteOffset:4,componentType:componentType||5121,count:3,type:'SCALAR'}]};
  const text=JSON.stringify(doc),json=new TextEncoder().encode(text.padEnd(Math.ceil(text.length/4)*4));
  const buffer=new ArrayBuffer(28+json.length+bin.byteLength);
  new Uint32Array(buffer,0,5).set([0x46546c67,2,buffer.byteLength,json.length,0x4e4f534a]);
  new Uint8Array(buffer,20).set(json);new Uint32Array(buffer,20+json.length,2).set([bin.byteLength,0x004e4942]);
  new Uint8Array(buffer,28+json.length).set(new Uint8Array(bin));return buffer;
}

it.each([[0,5126],[5121,5121],[5123,5123],[5125,5126]])('reads index type %i and converts linear type %i to sRGB',(indices,color)=>{
  const mesh=parseGlbSync(fixture(indices,color,0));
  expect(mesh.triangleCount).toBe(3);expect(mesh.positions[4]-mesh.positions[1]).toBeCloseTo(.58);
  expect(mesh.positions[6]-mesh.positions[0]).toBeCloseTo(-.29);
  expect(mesh.normals[2]).toBeCloseTo(1);expect(mesh.uvs[2]).toBe(1);
  expect([...mesh.colors!.slice(0,4)]).toEqual([188,0,0,255]);
  expect([...mesh.colors!.slice(12,16)]).toEqual([0,188,0,255]);
  expect([...mesh.colors!.slice(24,28)]).toEqual([220,215,205,255]);
});

it('uses all roots without a scene, preserves reflected winding and rejects invalid headers',async()=>{
  const buffer=fixture(5121,5121),mesh=await parseGlb(buffer);
  expect(mesh.triangleCount).toBe(6);expect(mesh.normals[29]).toBeCloseTo(1);
  const header=new Uint32Array(buffer,0,2);header[1]=1;expect(()=>parseGlbSync(buffer)).toThrow(/header/);
  header[1]=2;header[0]=0;expect(()=>parseGlbSync(buffer)).toThrow(/header/);
});

it('samples reproducible finite shell and contrasting core atoms with a top-down wave',()=>{
  const mesh=demo('apple'),a=sampleMeshVolume3D(mesh,500,77);
  expect(a).toEqual(sampleMeshVolume3D(mesh,500,77));
  expect(a.coreDepth.filter(d=>d<80)).toHaveLength(360);expect(a.coreDepth.filter(d=>d>100)).toHaveLength(140);
  expect(a.coreDepth.some((d,i)=>d>100&&(a.coreR[i]!==a.r[i]||a.coreG[i]!==a.g[i]||a.coreB[i]!==a.b[i]))).toBe(true);
  expect(a.frontKey.every((key,i)=>Number.isFinite(a.x[i]+a.y[i]+a.z[i])&&key>=0&&key<=1&&Math.abs(key-1+(a.y[i]-a.minY)/a.height)<.1)).toBe(true);
});

it('skips degenerate triangles and samples a texture when vertex colors are absent',()=>{
  const mesh=parseGlbSync(fixture(0,5126,0));mesh.indices.set([0,0,0]);
  delete mesh.colors;mesh.textureWidth=mesh.textureHeight=1;mesh.textureRgba=Uint8ClampedArray.of(15,70,211,255);
  const a=sampleMeshVolume3D(mesh,32);
  expect(a.r.every((v,i)=>v===15&&a.g[i]===70&&a.b[i]===211)).toBe(true);
  mesh.indices.fill(0);expect(()=>sampleMeshVolume3D(mesh)).toThrow(/surface/);
});

it.each(['neural-depth','photometric-3d'] as const)('sculpts an outward watertight %s cutout with tapered relief',source=>{
  const w=96,rgba=new Uint8ClampedArray(w*w*4);
  for(let i=0;i<w*w;i++)if(Math.hypot(i%w-48,Math.floor(i/w)-48)<40)rgba.set([201,35,54,255],4*i);
  const depth=estimatePhotometricDepth(rgba,w,w);
  expect(depth[0]).toBe(0);expect(depth[48*w+48]).toBeGreaterThan(depth[48*w+12]);
  const {positions:p,indices,normals,colors}=buildSculptedMeshFromDepth(rgba,depth,w,w,3,source);
  expect(indices.length).toBeGreaterThan(0);expect(normals.every(Number.isFinite)).toBe(true);
  expect(colors!.every((v,i)=>i%4!==0||v===201)).toBe(true);
  const edges=new Map<number,number>();let volume=0;
  for(let k=0;k<indices.length;k+=3){
    const a=3*indices[k],b=3*indices[k+1],c=3*indices[k+2];
    volume+=p[a]*(p[b+1]*p[c+2]-p[b+2]*p[c+1])+p[a+1]*(p[b+2]*p[c]-p[b]*p[c+2])+p[a+2]*(p[b]*p[c+1]-p[b+1]*p[c]);
    for(let j=0;j<3;j++){
      const u=indices[k+j],v=indices[k+(j+1)%3],id=Math.min(u,v)*p.length+Math.max(u,v);
      edges.set(id,(edges.get(id)??0)+1);
    }
  }
  expect(volume).toBeGreaterThan(0);expect(new Set(edges.values())).toEqual(new Set([2]));
  const z=p.filter((_,i)=>i%3===2);expect(Math.max(...z)).toBeGreaterThan(.14);expect(Math.min(...z)).toBeLessThan(-.14);
  const flat=buildSculptedMeshFromDepth(rgba,depth.fill(1),w,w);
  expect(Math.max(...flat.positions.filter((_,i)=>i%3===2))).toBeLessThan(Math.max(...z));
});

const meta:DemoMeta={id:'toy',title:'Toy',width:1,height:1,defaultMaterial:'jelly',lightDirection:[0,1,0],ledges:[],foregroundCoverage:1,assets:{photo:'',foreground:'',plate:'',mask:''}};
it('contains toy atoms for 180 ticks and switches display RGB without changing replay state',()=>{
  const engine=new PbfEngine3D({meta,rgba:new Uint8ClampedArray(4),mesh3d:demo('toy'),particleCount:500});
  engine.queueEvent({tick:0,type:'meltWave',wave:{active:true,duration:220}});
  const out=new Float32Array(engine.count*8);
  for(let t=0;t<180;t++){
    engine.step();engine.fillRenderBuffer3D(out);
    if(!out.every(Number.isFinite))throw new Error(`Nonfinite frame ${t}`);
    for(let i=0;i<out.length;i+=8){
      const x=out[i],y=out[i+1],z=out[i+2];
      if(Math.abs(x)>.881||Math.abs(z)>.521||y>3.121||y<.07||(y<.445&&y<bowlFloorY(Math.hypot(x,z))))throw new Error(`Escape at ${t}`);
    }
  }
  expect(engine.activeFluidCount).toBeGreaterThan(0);
  const hash=engine.computeStateHash(),frames=[];
  for(const mode of ['pigment','shell_core','thermal'] as const){
    engine.colorMode=mode;engine.fillRenderBuffer3D(out);
    expect(engine.computeStateHash()).toBe(hash);
    const rgb=out.filter((_,i)=>i%8>=5);
    expect(rgb.every(v=>v>=0&&v<=1)).toBe(true);
    for(const prev of frames)expect(rgb.reduce((sum,v,i)=>sum+Math.abs(v-prev[i]),0)/rgb.length).toBeGreaterThan(.01);
    frames.push(rgb);
  }
});

it('clips torch holes at both ends of the mesh height',()=>{
  const engine=new PbfEngine3D({meta,rgba:new Uint8ClampedArray(4),mesh3d:demo('toy'),particleCount:500});
  engine.queueEvent({tick:0,type:'torch',radius:2000,x:32768,y:32768,heat:65535});engine.step();
  const mask=new Uint8Array(MASK_W*MASK_H);engine.fillRenderBuffer3D(new Float32Array(engine.count*8),mask);
  expect(mask.subarray(0,MASK_W).includes(255)).toBe(true);expect(mask.subarray(-MASK_W).includes(255)).toBe(true);
});
