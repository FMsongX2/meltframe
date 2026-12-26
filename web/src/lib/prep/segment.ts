function border(rgba:Uint8ClampedArray,w:number,h:number){
  const channels:number[][]=[[],[],[]];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(!x||!y||x===w-1||y===h-1){
    for(let c=0;c<3;c++)channels[c].push(rgba[(y*w+x)*4+c]);
  }
  return channels.map(values=>values.sort((a,b)=>a-b)[values.length>>1]);
}
// Four-connected multi-source breadth-first traversal. Each pixel enters the queue once.
export function propagate(queue:Int32Array,end:number,w:number,visit:(i:number,from:number)=>boolean){
  for(let p=0;p<end;p++){
    const i=queue[p];
    if(i%w&&visit(i-1,i))queue[end++]=i-1;
    if(i%w!==w-1&&visit(i+1,i))queue[end++]=i+1;
    if(i>=w&&visit(i-w,i))queue[end++]=i-w;
    if(i+w<queue.length&&visit(i+w,i))queue[end++]=i+w;
  }
  return end;
}
export function autoSegmentBorderBackground(rgba:Uint8ClampedArray,w:number,h:number){
  const [r,g,b]=border(rgba,w,h),n=w*h,queue=new Int32Array(n),labels=new Int32Array(n),mask=new Uint8Array(n);
  const distance=(i:number)=>Math.abs(rgba[4*i]-r)+Math.abs(rgba[4*i+1]-g)+Math.abs(rgba[4*i+2]-b);
  const deviations:number[]=[];
  const onBorder=(i:number)=>i<w||i>=n-w||i%w===0||i%w===w-1;
  for(let i=0;i<n;i++)if(onBorder(i)){
    queue[deviations.length]=i;
    deviations.push(distance(i));
  }
  deviations.sort((a,b)=>a-b);const threshold=Math.max(54,Math.min(225,2*deviations[deviations.length>>1]+30));
  // Only border-connected background can erase pixels inside the subject.
  const background=(i:number)=>{
    if(labels[i]||(distance(i)>=threshold&&rgba[i*4+3]>=128))return false;
    labels[i]=-1;
    return true;
  };
  let end=0;
  for(let p=0;p<deviations.length;p++){
    const i=queue[p];
    if(background(i))queue[end++]=i;
  }
  propagate(queue,end,w,background);
  const components:{id:number;count:number;touchesBorder:boolean}[]=[];
  let best=0,largest=0;
  for(let i=0;i<n;i++)if(!labels[i]){
    const id=components.length+1;
    let touchesBorder=onBorder(i);
    labels[i]=id;queue[0]=i;
    const count=propagate(queue,1,w,j=>{
      if(labels[j])return false;
      labels[j]=id;
      touchesBorder ||= onBorder(j);
      return true;
    });
    components.push({id,count,touchesBorder});
    if(count>largest){largest=count;best=id;}
  }
  const minimum=Math.max(25,Math.floor(largest*0.015));
  for(const {id,count,touchesBorder} of components){
    queue[id-1]=id===best||(!touchesBorder&&count>=minimum)?255:0;
  }
  for(let i=0;i<n;i++)if(labels[i]>0)mask[i]=queue[labels[i]-1];
  const soft=mask.slice();
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,sum=mask[i-1]+mask[i+1]+mask[i-w]+mask[i+w];
    soft[i]=sum===1020?255:Math.round((sum+4*mask[i])/8);
  }
  return soft;
}
export function decontaminateEdges(rgba:Uint8ClampedArray,mask:Uint8Array,w:number,h:number){
  const out=rgba.slice(),bg=border(rgba,w,h),queue=new Int32Array(w*h),owner=new Int32Array(w*h).fill(-1);let end=0;
  for(let i=0;i<mask.length;i++){
    out[i*4+3]=mask[i];if(mask[i]>=245)queue[end++]=owner[i]=i;
  }
  propagate(queue,end,w,(i,from)=>{if(!mask[i]||owner[i]>=0)return false;owner[i]=owner[from];return true;});
  for(let i=0;i<mask.length;i++)if(mask[i]>0&&mask[i]<245){
    const a=mask[i]/255;
    for(let c=0;c<3;c++){
      const j=i*4+c,unmixed=(rgba[j]-(1-a)*bg[c])/Math.max(.3,a);
      const interior=owner[i]<0?unmixed:rgba[owner[i]*4+c],weight=Math.min(1,a*1.6);
      out[j]=interior+(unmixed-interior)*weight;
    }
  }
  return out;
}
export function applyBrushStroke(mask:Uint8Array,w:number,h:number,cx:number,cy:number,radius:number,mode:'add'|'erase'){
  for(let y=Math.max(0,Math.floor(cy-radius));y<=Math.min(h-1,cy+radius);y++)for(let x=Math.max(0,Math.floor(cx-radius));x<=Math.min(w-1,cx+radius);x++){
    const d=(x-cx)**2+(y-cy)**2;if(d<=radius*radius)mask[y*w+x]=mode==='add'?255:0;
  }
  return mask;
}
