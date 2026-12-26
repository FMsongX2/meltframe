import {PCG32} from './fixed';

// Lower envelope of squared distance parabolas. A one-pixel exterior is
// background as well, including for images with no transparent pixels.
export function computeEdt2D(alpha:Uint8Array|Uint8ClampedArray,w:number,h:number){
  const out=new Float32Array(w*h),n=Math.max(w,h)+2;
  const f=new Float64Array(n),sites=new Int32Array(n),cuts=new Float64Array(n+1);
  function transform(start:number,stride:number,length:number){
    f[0]=f[length+1]=0;
    for(let i=0;i<length;i++)f[i+1]=out[start+i*stride];
    let k=0;sites[0]=0;cuts[0]=-Infinity;cuts[1]=Infinity;
    for(let q=1;q<=length+1;q++){
      let s:number;
      for(;;){
        const p=sites[k];s=(f[q]-f[p])/(2*(q-p))+(q+p)/2;
        if(s>cuts[k])break;
        k--;
      }
      sites[++k]=q;cuts[k]=s;cuts[k+1]=Infinity;
    }
    k=0;
    for(let q=1;q<=length;q++){
      while(cuts[k+1]<q)k++;
      out[start+(q-1)*stride]=(q-sites[k])**2+f[sites[k]];
    }
  }
  for(let i=0;i<out.length;i++)out[i]=alpha[i]>128?n*n:0;
  for(let y=0;y<h;y++)transform(y*w,1,w);
  for(let x=0;x<w;x++)transform(x,w,h);
  for(let i=0;i<out.length;i++)out[i]=Math.sqrt(out[i]);
  return out;
}

// Both consumers use the same occupied cells, diagonal and corner depths.
function field(rgba:Uint8ClampedArray,w:number,h:number,step:number){
  const alpha=new Uint8Array(w*h);
  let left=w,top=h,right=-1,bottom=-1;
  for(let i=0;i<alpha.length;i++)if((alpha[i]=rgba[4*i+3])>128){
    const x=i%w,y=Math.floor(i/w);
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  if(right<0)throw new Error('The cutout has no foreground.');
  const d=computeEdt2D(alpha,w,h),width=right-left+1,height=bottom-top+1;
  const scale=Math.min(.68/width,.56/height);
  step=Math.max(1,Math.min(Math.floor(step),Math.floor(Math.min(width,height)/24)));
  const nx=Math.ceil(width/step),ny=Math.ceil(height/step),stride=nx+1;
  const pixels=new Int32Array(nx*ny).fill(-1),depth=new Float32Array(stride*(ny+1));
  let maxD=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=(top+y)*w+left+x;if(!d[p])continue;
    const i=Math.floor(y/step)*nx+Math.floor(x/step);
    if(pixels[i]<0||d[p]>d[pixels[i]])pixels[i]=p;
    maxD=Math.max(maxD,d[p]);
  }
  const X=(i:number)=>Math.min(width,i*step),Y=(j:number)=>Math.min(height,j*step);
  const half=Math.min(.22,Math.min(width,height)*scale*.48);
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
    const p=(top+Math.min(height-1,Y(j)))*w+left+Math.min(width-1,X(i));
    depth[j*stride+i]=half*Math.pow(Math.max(1,d[p])/maxD,.55);
  }
  const worldX=(x:number)=>(x-width/2)*scale,worldY=(y:number)=>2.38+(height-y)*scale;
  return {pixels,depth,left,top,nx,ny,stride,X,Y,worldX,worldY,height};
}

export function buildInflatedMesh(rgba:Uint8ClampedArray,width:number,height:number,gridStep=4){
  const {pixels,depth,left,top,nx,ny,stride,X,Y,worldX,worldY}=field(rgba,width,height,gridStep);
  const ids=new Int32Array(depth.length).fill(-1),pos:number[]=[],uv:number[]=[],faces:number[]=[];
  function vertex(i:number,j:number,p:number){
    const k=j*stride+i;
    if(ids[k]>=0){
      // Diagonally touching islands need separate rim edges at their corner.
      if(!i||!j||i===nx||j===ny)return ids[k];
      const se=j*nx+i;
      const diagonal=(pixels[se-1]<0&&pixels[se-nx]<0)||(pixels[se]<0&&pixels[se-nx-1]<0);
      if(!diagonal)return ids[k];
    }
    const x=X(i),y=Y(j),a=worldX(x),b=worldY(y),z=depth[k];
    const u=(left+x)/width,v=(top+y)/height;
    const inside=x+left<width&&y+top<height&&rgba[4*((top+y)*width+left+x)+3]>128;
    ids[k]=pos.length/3;pos.push(a,b,z,a,b,-z);
    const s=inside?u:(p%width+.5)/width,t=inside?v:(Math.floor(p/width)+.5)/height;
    uv.push(s,t,s,t);return ids[k];
  }
  function rim(a:number,b:number){faces.push(a,a+1,b,b,a+1,b+1);}
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const k=j*nx+i,p=pixels[k];if(p<0)continue;
    const a=vertex(i,j,p),b=vertex(i+1,j,p),c=vertex(i,j+1,p),d=vertex(i+1,j+1,p);
    faces.push(a,c,b,b,c,d,a+1,b+1,c+1,b+1,d+1,c+1);
    if(!i||pixels[k-1]<0)rim(a,c);
    if(!j||pixels[k-nx]<0)rim(b,a);
    if(i===nx-1||pixels[k+1]<0)rim(d,b);
    if(j===ny-1||pixels[k+nx]<0)rim(c,d);
  }
  const normals=new Float32Array(pos.length);
  for(let i=0;i<faces.length;i+=3){
    const a=faces[i]*3,b=faces[i+1]*3,c=faces[i+2]*3;
    const x=pos[b]-pos[a],y=pos[b+1]-pos[a+1],z=pos[b+2]-pos[a+2];
    const u=pos[c]-pos[a],v=pos[c+1]-pos[a+1],w=pos[c+2]-pos[a+2];
    for(let j=i;j<i+3;j++){
      const k=3*faces[j];normals[k]+=y*w-z*v;normals[k+1]+=z*u-x*w;normals[k+2]+=x*v-y*u;
    }
  }
  for(let i=0;i<normals.length;i+=3){
    const n=Math.hypot(normals[i],normals[i+1],normals[i+2]);
    normals[i]/=n;normals[i+1]/=n;normals[i+2]/=n;
  }
  return {positions:new Float32Array(pos),normals,uvs:new Float32Array(uv),indices:new Uint32Array(faces)};
}

export function sampleInflatedVolume3D(rgba:Uint8ClampedArray,width:number,height:number,targetCount=3200,seed=42){
  const f=field(rgba,width,height,4),{pixels,depth,nx,stride,X,Y}=f;
  const rng=new PCG32(seed),random=()=>rng.next()/4294967296;
  const weights=new Float64Array(pixels.length);
  let sum=0;
  for(let k=0;k<pixels.length;k++){
    const i=k%nx,j=Math.floor(k/nx),a=j*stride+i;
    if(pixels[k]>=0)sum+=(X(i+1)-X(i))*(Y(j+1)-Y(j))*(.08+depth[a]+depth[a+stride+1]);
    weights[k]=sum;
  }
  const floats=()=>new Float32Array(targetCount),bytes=()=>new Uint8Array(targetCount);
  const x=floats(),y=floats(),z=floats(),r=bytes(),g=bytes(),b=bytes(),u=floats(),v=floats(),frontKey=floats();
  let k=0;
  for(let n=0;n<targetCount;n++){
    const key=(n+random())*sum/targetCount;while(weights[k]<=key)k++;
    const i=k%nx,j=Math.floor(k/nx),a=j*stride+i,s=random(),t=random();
    const px=X(i)+s*(X(i+1)-X(i)),py=Y(j)+t*(Y(j+1)-Y(j));
    const half=s+t<=1?depth[a]*(1-s-t)+depth[a+1]*s+depth[a+stride]*t:
      depth[a+stride+1]*(s+t-1)+depth[a+1]*(1-t)+depth[a+stride]*(1-s);
    x[n]=f.worldX(px);y[n]=f.worldY(py);
    const side=2*random()-1;z[n]=half*(random()<.28?Math.sign(side)*(.92+.08*Math.abs(side)):side);
    u[n]=(px+f.left)/width;v[n]=(py+f.top)/height;
    let p=Math.floor(py+f.top)*width+Math.floor(px+f.left);if(rgba[p*4+3]<=128)p=pixels[k];
    r[n]=rgba[p*4];g[n]=rgba[p*4+1];b[n]=rgba[p*4+2];
    frontKey[n]=Math.max(0,Math.min(1,py/f.height+.023*Math.sin(24*x[n]+12*z[n])));
  }
  return {x,y,z,r,g,b,u,v,frontKey};
}
