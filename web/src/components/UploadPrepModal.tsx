'use client';
import {useEffect,useRef,useState,type PointerEvent} from 'react';
import {X} from 'lucide-react';
import type {ScenePhysics} from '../lib/ai/analyze';
import {applyBrushStroke,autoSegmentBorderBackground,decontaminateEdges,normalize,paint,reconstructCleanPlate,surface,type Photo,type Scene} from '../lib/prep';

function prepare(photo:Photo,mask:Uint8Array,preview:boolean){
  const {rgba,width:w,height:h}=photo;
  return {foreground:decontaminateEdges(rgba,mask,w,h),plate:reconstructCleanPlate(rgba,mask,w,h,{preview})};
}
export default function UploadPrepModal({file,close,load}:{file:File;close:()=>void;load:(scene:Scene)=>void}){
  const fg=useRef<HTMLCanvasElement>(null),bg=useRef<HTMLCanvasElement>(null),dialog=useRef<HTMLDialogElement>(null);
  const data=useRef<{photo:Photo;mask:Uint8Array}|null>(null);
  const [mode,setMode]=useState<'add'|'erase'>('add'),[size,setSize]=useState(22),[error,setError]=useState(''),[ready,setReady]=useState(false);
  const last=useRef<[number,number]|null>(null);
  function refresh(preview=false){
    const current=data.current;if(!current)return;
    const {photo,mask}=current;
    try{
      const result=prepare(photo,mask,preview);
      paint(fg.current!.getContext('2d')!,result.foreground);paint(bg.current!.getContext('2d')!,result.plate);
      setReady(!preview&&mask.some(a=>a>128));setError('');
    }catch(e){
      paint(fg.current!.getContext('2d')!,decontaminateEdges(photo.rgba,mask,photo.width,photo.height));
      setReady(false);setError(String(e));
    }
  }
  useEffect(()=>{
    let active=true;const modal=dialog.current!;modal.showModal();
    normalize(file).then(photo=>{
      if(!active)return;
      const {width,height,rgba}=photo;
      for(const canvas of [fg.current!,bg.current!]){canvas.width=width;canvas.height=height;}
      data.current={photo,mask:autoSegmentBorderBackground(rgba,width,height)};refresh();
    }).catch(e=>{if(active)setError(String(e));});
    return ()=>{active=false;modal.close();};
  },[file]);
  function brush(e:PointerEvent<HTMLCanvasElement>){
    const current=data.current;if(!current||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    const {photo:{width:w,height:h},mask}=current,bounds=e.currentTarget.getBoundingClientRect();
    const x=(e.clientX-bounds.left)*w/bounds.width,y=(e.clientY-bounds.top)*h/bounds.height;
    const [a,b]=last.current??[x,y],steps=Math.max(1,Math.ceil(Math.hypot(x-a,y-b)/(.5*size)));
    for(let i=1;i<=steps;i++)applyBrushStroke(mask,w,h,a+(x-a)*i/steps,b+(y-b)*i/steps,size,mode);
    last.current=[x,y];refresh(true);
  }
  const [physics,setPhysics]=useState<ScenePhysics>(),[analyzing,setAnalyzing]=useState(false);
  async function analyze(){
    setAnalyzing(true);setError('');
    try{
      const {photo:{width,height},mask}=data.current!;
      const scale=Math.min(1,512/Math.max(width,height)),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
      const ctx=surface(w,h);
      ctx.drawImage(bg.current!,0,0,w,h);ctx.drawImage(fg.current!,0,0,w,h);
      const pixels=ctx.getImageData(0,0,w,h).data;
      let r=0,g=0,b=0;
      for(let i=0;i<pixels.length;i+=4){r+=pixels[i];g+=pixels[i+1];b+=pixels[i+2];}
      const total=w*h*255;
      const bottomEdgeY=(Math.floor(mask.findLastIndex(a=>a>128)/width)+1)/height;
      const stats={meanR:r/total,meanG:g/total,meanB:b/total,meanLuminance:(.2126*r+.7152*g+.0722*b)/total,bottomEdgeY};
      const response=await fetch('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({width,height,stats,imageDataUrl:ctx.canvas.toDataURL('image/jpeg',.8)})});
      if(!response.ok)throw new Error();
      setPhysics(await response.json());
    }catch{setError('Analysis unavailable. You can still load the photo manually.');}
    finally{setAnalyzing(false);}
  }
  function accept(){
    const {photo:{width,height},mask}=data.current!;
    const foreground=surface(width,height),plate=surface(width,height);
    foreground.drawImage(fg.current!,0,0);plate.drawImage(bg.current!,0,0);
    load({foreground:foreground.canvas,plate:plate.canvas,meta:{id:'upload',title:'Your photo',width,height,defaultMaterial:physics?.material??'honey',lightDirection:physics?.lightDirection??[-.48,-.72,.5],ledges:physics?.ledges??[],foregroundCoverage:mask.reduce((s,a)=>s+a,0)/(255*mask.length),assets:{photo:'',foreground:'',plate:'',mask:''}}});
  }
  return <dialog ref={dialog} onCancel={close} aria-label="Prepare photo">
    <div className="row"><h2>Prepare your photo</h2><button onClick={close} aria-label="Close"><X/></button></div>
    <p>Paint to refine the cutout. Optional Auto Physics sends a JPEG preview (up to 512 px) for scene analysis. Otherwise preparation stays on this device.</p>
    <div className="previews"><section><h3>Foreground Cutout</h3><canvas ref={fg} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);brush(e);}} onPointerMove={brush} onLostPointerCapture={()=>{last.current=null;refresh();}}/></section>
      <section><h3>Clean Background Plate</h3><canvas ref={bg}/></section></div>
    <div className="controls"><button aria-pressed={mode==='add'} onClick={()=>setMode('add')}>Add</button><button aria-pressed={mode==='erase'} onClick={()=>setMode('erase')}>Erase</button>
      <label>Brush size <input type="range" min="2" max="90" value={size} onChange={e=>setSize(+e.target.value)}/></label>
      <button disabled={!ready||analyzing} onClick={analyze}>{analyzing?'Analyzing…':'Auto Physics'}</button>
      <button className="primary" disabled={!ready||analyzing} onClick={accept}>Load into Studio</button></div>
    {physics&&<p role="status"><span className="badge">{physics.source==='bedrock-nova'?'Bedrock Nova 2 Lite':'Local Heuristic'}</span> {physics.rationale}</p>}
    {error&&<p role="alert">{error}</p>}
  </dialog>;
}
