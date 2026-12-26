'use client';
import Link from 'next/link';
import {useEffect,useRef,useState,type PointerEvent} from 'react';
import {Activity,Camera,ChevronRight,Copy,Download,Droplet,Flame,Minus,Pause,Play,RotateCcw,Spline,Upload,Video,Waves,Wind} from 'lucide-react';
import type {Ledge,MaterialId,Point,WorkerInput} from '../lib/physics/types';
import type {Scene} from '../lib/prep';
import {demo,openSession} from './studio-session';
import UploadPrepModal from './UploadPrepModal';
import GravityCompass from './GravityCompass';

const demos={espresso:'Espresso',apple:'Ruby Apple',toy:'Ceramic Robot'};
const swatches:[MaterialId,string,string][]=[['honey','Honey','Amber ribbons'],['mercury','Mercury','Mirror beads'],['oil_paint','Oil Paint','Rich pigment'],['water','Water','Clear splash'],['molten_glass','Molten Glass','Radiant folds']];
const tools=[['Heat Torch',Flame],['Stir',Wind],['Ledges',Spline]] as const;
type Tool=typeof tools[number][0];
type Source=keyof typeof demos|Scene;
const unit=(v:number)=>Math.max(0,Math.min(1,v));

export default function MeltStudio(){
  const [source,select]=useState<Source>('espresso'),[revision,reset]=useState(0),[file,setFile]=useState<File>();
  const picker=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null);
  function choose(s:Source){select(s);reset(n=>n+1);setFile(undefined);}
  function pick(input:HTMLInputElement){setFile(input.files?.[0]);input.value='';}
  return <>
    <header><div className="nav"><Link href="/" className="brand"><Droplet fill="currentColor"/> MELTFRAME</Link><span className="tag">Every photo has a melting point.</span>
      <nav><Link href="/" aria-current="page">Studio</Link><Link href="/gallery">Gallery</Link><Link href="/benchmark">Benchmark</Link></nav>
      <button className="upload" onClick={()=>picker.current?.click()}><Upload/> Upload Photo</button>
      <button className="camera" aria-label="Take a photo" onClick={()=>camera.current?.click()}><Camera/></button>
      <input hidden ref={picker} type="file" accept="image/*" onChange={e=>pick(e.currentTarget)}/>
      <input hidden ref={camera} type="file" accept="image/*" capture="environment" onChange={e=>pick(e.currentTarget)}/></div></header>
    <main>
      <div className="scenes"><h1>Studio</h1><div className="controls">{(Object.keys(demos) as (keyof typeof demos)[]).map(id=><button key={id} aria-pressed={source===id} onClick={()=>choose(id)}><span style={{backgroundImage:`url(/demos/${id}/photo.webp)`}}/>{demos[id]}</button>)}</div></div>
      <Workspace key={revision} source={source} reset={()=>choose(source)}/>
    </main>
    {file&&<UploadPrepModal file={file} load={choose} close={()=>setFile(undefined)}/>}
  </>;
}
function Workspace({source,reset}:{source:Source;reset:()=>void}){
  const host=useRef<HTMLDivElement>(null),hud=useRef<HTMLSpanElement>(null),session=useRef<ReturnType<typeof openSession>|null>(null);
  const [ready,setReady]=useState(false),[playing,setPlaying]=useState(false),[started,setStarted]=useState(false),[wave,setWave]=useState(false);
  const [material,setMaterial]=useState<MaterialId>('honey'),[tool,setTool]=useState<Tool>('Heat Torch'),[ledges,setLedges]=useState<Ledge[]>([]);
  const [message,notify]=useState(''),[recording,record]=useState(false),[stats,toggle]=useState(true);
  const drag=useRef<{point:Point;line:number;vertex:number}|null>(null),cursor=useRef<HTMLDivElement>(null);
  const ratio=typeof source==='string'?4/3:source.meta.width/source.meta.height;
  const [gravity,setGravity]=useState<Point>([0,980]),[tilted,setTilted]=useState(false);
  const pour=useRef(0);
  useEffect(()=>{
    const abort=new AbortController();
    async function start(){
      const scene=typeof source==='string'?await demo(source,abort.signal):source;
      if(abort.signal.aborted)return;
      setMaterial(scene.meta.defaultMaterial);setLedges(scene.meta.ledges);
      const worker=new Worker(new URL('../workers/physics.worker.ts',import.meta.url),{type:'module'});
      try{session.current=openSession(worker,scene,host.current!,hud.current!,notify,()=>setReady(true));}
      catch(error){worker.terminate();throw error;}
    }
    start().catch(e=>{if(!abort.signal.aborted)notify(String(e));});
    return ()=>{cancelAnimationFrame(pour.current);abort.abort();session.current?.dispose();session.current=null;};
  },[source]);
  const send=(m:WorkerInput)=>session.current?.send(m);
  function play(value:boolean){session.current?.play(value);setPlaying(value);setStarted(true);}
  function melt(){
    send({type:'setMeltWave',wave:{active:!wave,duration:240}});setWave(!wave);play(true);
  }
  function steer(value:Point){
    setGravity(value);send({type:'setGravity',gravity:value});
  }
  function tiltPour(){
    cancelAnimationFrame(pour.current);
    setTilted(!tilted);
    const start=performance.now(),[x,y]=gravity,targetX=tilted?0:420,targetY=tilted?980:880;
    function advance(now:number){
      const t=unit((now-start)/260),f=t*t*(3-2*t);
      steer([Math.round(x+(targetX-x)*f),Math.round(y+(targetY-y)*f)]);
      if(t<1)pour.current=requestAnimationFrame(advance);
    }
    pour.current=requestAnimationFrame(advance);
  }
  function update(lines:Ledge[]){setLedges(lines);send({type:'setLedges',ledges:lines});}
  function pointer(e:PointerEvent<HTMLDivElement>,down=false){
    if(!ready)return;
    const box=e.currentTarget.getBoundingClientRect(),x=unit((e.clientX-box.left)/box.width),y=unit((e.clientY-box.top)/box.height);
    const point:Point=[x,y];cursor.current!.style.left=`${100*x}%`;cursor.current!.style.top=`${100*y}%`;
    if(down){
      e.currentTarget.setPointerCapture(e.pointerId);drag.current={point,line:-1,vertex:-1};
      if(tool==='Ledges'){
        let closest=24;
        ledges.forEach((line,i)=>line.points.forEach(([a,b],j)=>{const d=Math.hypot((a-x)*box.width,(b-y)*box.height);if(d<closest){closest=d;drag.current={point,line:i,vertex:j};}}));
        if(drag.current.line<0){drag.current={point,line:ledges.length,vertex:1};setLedges([...ledges,{points:[point,point],friction:.42,restitution:.04,oneWay:true}]);}
        return;
      }
      if(!playing)play(true);
    }
    const state=drag.current;if(!state||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    if(tool==='Ledges'){
      setLedges(lines=>lines.map((line,i)=>i===state.line?{...line,points:line.points.map((p,j)=>j===state.vertex?point:p)}:line));return;
    }
    const pos={x:Math.round(x*65535),y:Math.round(y*65535),radius:85};
    const impulse=(v:number)=>Math.round(Math.max(-1600,Math.min(1600,v*16000)));
    send({type:'pointerEvent',event:tool==='Heat Torch'?{...pos,type:'torch',heat:62000}:{...pos,type:'stir',dx:impulse(x-state.point[0]),dy:impulse(y-state.point[1])}});
    state.point=point;
  }
  return <div className="workspace">
    <div className="workbench">
      <div className="stage" style={{aspectRatio:ratio,maxWidth:`${ratio*70}vh`,backgroundImage:typeof source==='string'?`url(/demos/${source}/photo.webp)`:'none'}}>
        <div ref={host} className="surface"/>
        <div className={`overlay ${tool==='Ledges'?'shelf':tool==='Stir'?'stir':'heat'}`} onPointerDown={e=>pointer(e,true)} onPointerMove={e=>pointer(e)} onLostPointerCapture={()=>{if(tool==='Ledges'&&drag.current)update(ledges.filter(l=>l.points.some(([x,y])=>x!==l.points[0][0]||y!==l.points[0][1])));drag.current=null;}}>
          <div className="cursor" ref={cursor} style={{width:`${16.6*Math.max(1,1/ratio)}%`}}/>
          {tool==='Ledges'&&<svg width="100%" height="100%">{ledges.map((line,i)=><g key={i}>{line.points.map(([x,y],j)=><g key={j}>{j>0&&<line x1={`${line.points[j-1][0]*100}%`} y1={`${line.points[j-1][1]*100}%`} x2={`${x*100}%`} y2={`${y*100}%`}/>}<circle cx={`${x*100}%`} cy={`${y*100}%`} r="7"/></g>)}</g>)}</svg>}
        </div>
        {!started&&<button className="primary melt" disabled={!ready} onClick={melt}><Droplet fill="currentColor"/> Melt It <ChevronRight/></button>}
      </div>
      <fieldset className="transport controls" disabled={!ready}>
        <button aria-pressed={wave} onClick={melt}><Waves/>{wave?'Stop Wave':'Melt / Wave'}</button>
        <button disabled={!started} onClick={()=>play(!playing)}>{playing?<Pause/>:<Play/>}{playing?'Pause':'Resume'}</button>
        <button aria-pressed={tilted} onClick={tiltPour}><Droplet/>Tilt Pour</button>
        <button onClick={reset}><RotateCcw/>Reset</button>
        <button onClick={()=>session.current?.png()}><Download/>Export PNG</button>
        <button aria-pressed={recording} onClick={()=>record(session.current?.record()??false)}><Video/>{recording?'Stop recording':'Record WebM'}</button>
      </fieldset>
      <div className="hud"><button aria-label="Toggle telemetry" aria-pressed={stats} onClick={()=>toggle(!stats)}><Activity/></button><span hidden={!stats} ref={hud}/>
        <button disabled={!ready} onClick={()=>send({type:'requestStateHash'})}><Copy/>Copy State Hash</button></div>
      {message&&<button className="message" onClick={()=>notify('')}>{message}</button>}
    </div>
    <fieldset className="rail" disabled={!ready}>
      <h3>Material</h3>
      <div className="materials">{swatches.map(([id,name,hint])=><button key={id} aria-pressed={material===id} onClick={()=>{setMaterial(id);send({type:'setMaterial',material:id});}}><i className={id}/><span>{name}<small>{hint}</small></span></button>)}</div>
      <h3>Tools</h3><div className="tools">{tools.map(([name,Icon])=><button key={name} aria-pressed={tool===name} onClick={()=>setTool(name)}><Icon/>{name}</button>)}</div>
      <p>{tool==='Ledges'?'Drag an endpoint or draw a shelf.':tool==='Stir'?'Drag through liquid to create currents.':'Brush the photo to melt a single area.'}</p>
      {tool==='Ledges'&&<button onClick={()=>update([])}><Minus/>Clear ledges</button>}
      <GravityCompass gravity={gravity} change={value=>{cancelAnimationFrame(pour.current);setTilted(false);steer(value);}}/>
    </fieldset>
  </div>;
}
