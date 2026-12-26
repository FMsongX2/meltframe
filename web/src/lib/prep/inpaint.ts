import type {InpaintOptions} from './types';
import {propagate} from './segment';

export function reconstructCleanPlate(rgba:Uint8ClampedArray,mask:Uint8Array,w:number,h:number,options:InpaintOptions={}){
  const {onProgress,preview}=options;let seed=options.seed??91;
  onProgress?.(0);
  const n=w*h,queue=new Int32Array(n),depth=new Int32Array(n).fill(-1),out=rgba.slice();let end=0;
  for(let i=0;i<n;i++){
    out[i*4+3]=255;
    if(mask[i]>8){depth[i]=0;queue[end++]=i;}
  }
  const fringe=Math.max(1,Math.round(Math.min(w,h)/140));
  propagate(queue,end,w,(i,from)=>{if(depth[i]>=0||depth[from]>=fringe)return false;depth[i]=depth[from]+1;return true;});
  end=0;
  for(let i=0;i<n;i++)if(depth[i]<0)queue[end++]=i;
  if(!end)throw new Error('Erase part of the mask to expose background.');
  const known=end;
  const donor=new Int32Array(n);
  for(let i=0;i<known;i++)donor[queue[i]]=queue[i];
  propagate(queue,end,w,(i,from)=>{
    if(depth[i]<0)return false;
    depth[i]=depth[from]-1;donor[i]=donor[from];
    for(let c=0;c<3;c++)out[i*4+c]=out[from*4+c];return true;
  });
  onProgress?.(.25);
  if(!preview){
    // Coarse-to-fine directional diffusion. Borrow a small amount of high frequency
    // texture from nearby known pixels rather than blurring the entire photograph.
    let step=1;while(step<Math.min(w,h)/6)step*=2;
    const levels=Math.log2(step)+1;
    for(let level=1;step>=1;step/=2,level++){
      for(let pass=0;pass<2;pass++)for(let p=known;p<n;p++){
        const i=queue[pass?p:known+n-1-p],x=i%w,y=Math.floor(i/w);
        const a=x>=step?i-step:i,b=x+step<w?i+step:i,d=y>=step?i-step*w:i,e=y+step<h?i+step*w:i;
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const dx=seed%7-3,dy=(seed>>>8)%7-3;
        const nx=x+dx,ny=y+dy;
        let nearby=donor[i];
        if(step===1&&nx>=0&&nx<w&&ny>=0&&ny<h){
          const sample=ny*w+nx;
          if(depth[sample]===-1)nearby=sample;
        }
        for(let c=0;c<3;c++){
          const j=4*i+c;
          const horizontal=out[a*4+c]+out[b*4+c],vertical=out[d*4+c]+out[e*4+c];
          const detail=nearby===donor[i]?0:rgba[nearby*4+c]-rgba[donor[i]*4+c];
          out[j]=(horizontal*3+vertical*2+2*out[j])/12+detail*.09;
        }
      }
      onProgress?.(.25+.7*level/levels);
    }
  }
  onProgress?.(1);return out;
}
