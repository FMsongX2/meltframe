'use client';
import AppHeader from './AppHeader';
import {useEffect,useRef,useState,type PointerEvent} from 'react';
import {Activity,Camera,ChevronRight,Copy,Download,Droplet,Flame,Minus,Pause,Play,RotateCcw,Spline,Upload,Video,Volume2,VolumeX,Waves,Wind} from 'lucide-react';
import type {ColorMode,CourseId,Ledge,MaterialId,MeltRecipe,Mesh3DData,Point,WorkerInput} from '../lib/physics/types';
import {parseGlb} from '../lib/physics/glb3d';
import {encodeRecipe,recipeToBase64Url} from '../lib/physics/recipe';
import {demos,isDemo,parseRecipe,sharedRecipe,type MeltDetail} from '../lib/backend/curated';
import {getSessionUser,isBackendConfigured} from '../lib/backend/browser';
import AuthModal from './AuthModal';
import {surface,type Scene} from '../lib/prep';
import {demo,openSession} from './studio-session';
import UploadPrepModal from './UploadPrepModal';
import GravityCompass from './GravityCompass';

const courses:[CourseId,string][]=[['shelf','Photo Shelf'],['cascade','Golden Cascade'],['plinko','Plinko Drop'],['cascade3d','3D Cascade']];
const swatches:[MaterialId,string,string][]=[['jelly','Jelly','Glossy bounce'],['honey','Honey','Amber ribbons'],['mercury','Mercury','Mirror beads'],['oil_paint','Oil Paint','Rich pigment'],['water','Water','Clear splash'],['molten_glass','Molten Glass','Radiant folds']];
const tools=[['Heat Torch',Flame],['Stir',Wind],['Ledges',Spline]] as const;
type Tool=typeof tools[number][0]|'Orbit 3D';
type Source=keyof typeof demos|Scene;
const unit=(v:number)=>Math.max(0,Math.min(1,v));
const grains=['Chunky','Standard','Fine'];
const colors:[ColorMode,string][]=[['pigment','True Pigment'],['shell_core','Shell + Core'],['thermal','Thermal']];
type MeshInfo=Pick<Mesh3DData,'source'|'vertexCount'>;
function modelLabel(info?:MeshInfo){
  switch(info?.source){
    case 'glb':return `360° GLB Model · ${info.vertexCount.toLocaleString('en-US')} verts`;
    case 'neural-depth':return 'Neural 3D · Depth Anything V2';
    case 'photometric-3d':return `Photometric 3D · ${info.vertexCount.toLocaleString('en-US')} verts`;
    default:return 'Silhouette 3D';
  }
}
function grainCounts(is3d:boolean){
  const mobile=matchMedia('(max-width: 680px)').matches;
  return is3d?(mobile?[1200,2000,3200]:[1600,3200,5500]):(mobile?[2500,4500,6500]:[4000,8500,12000]);
}

export default function MeltStudio(){
  const [source,select]=useState<Source>('espresso'),[revision,reset]=useState(0),[file,setFile]=useState<File>();
  const picker=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null);
  const [auth,setAuth]=useState(false),[signedIn,setSignedIn]=useState(false),[error,setError]=useState('');
  const [remix,setRemix]=useState<MeltRecipe>();
  const [course,setCourse]=useState<CourseId>('shelf');
  const loading=useRef<AbortController|null>(null);
  function choose(s:Source,nextCourse?:CourseId){
    loading.current?.abort();setError('');setRemix(undefined);select(s);reset(n=>n+1);setFile(undefined);
    if(nextCourse)setCourse(nextCourse);
  }
  useEffect(()=>{
    const abort=new AbortController();loading.current=abort;
    const params=new URLSearchParams(window.location.search),id=params.get('remix');
    if(isBackendConfigured())getSessionUser().then(user=>setSignedIn(!!user));
    async function restore(){
      let melt:MeltDetail|undefined;
      if(id){
        const response=await fetch(`/api/melts/${encodeURIComponent(id)}`,{signal:abort.signal});
        if(!response.ok)throw new Error();
        melt=(await response.json()).melt as MeltDetail;
        if(!melt.allowRemix)throw new Error();
      }
      const recipe=melt?parseRecipe(melt.recipeBase64):sharedRecipe(params.get('s'),params.get('r'));
      const scene=await demo(recipe.scene,abort.signal,melt,recipe);
      if(abort.signal.aborted)return;
      // Start a new timeline using the last edited controls, not the original gestures.
      let granularity=0;
      for(const event of recipe.events){
        if(event.type==='material')recipe.material=event.material;
        if(event.type==='granularity')granularity=event.granularity;
        if(event.type==='gravity')recipe.gravity=event.gravity;
        if(event.type==='ledges')recipe.ledges=event.ledges;
      }
      scene.meta.defaultMaterial=recipe.material;scene.meta.ledges=recipe.ledges;
      setCourse(recipe.course??'shelf');
      setRemix({...recipe,ticks:0,events:granularity?[{tick:0,type:'granularity',granularity}]:[],wave:{...recipe.wave,active:false}});
      select(scene);reset(n=>n+1);
    }
    if(id||params.has('r'))restore().catch(()=>{if(!abort.signal.aborted)setError('This recipe could not be remixed. Choose a demo instead.');});
    return ()=>loading.current?.abort();
  },[]);
  async function pick(input:HTMLInputElement){
    const f=input.files?.[0];input.value='';
    if(!f)return;
    loading.current?.abort();
    if(!/\.glb$/i.test(f.name)&&f.type!=='model/gltf-binary'){setFile(f);return;}
    const abort=new AbortController();loading.current=abort;
    try{
      const mesh3d=await parseGlb(await f.arrayBuffer());
      if(abort.signal.aborted)return;
      choose({mesh3d,foreground:surface(256,256).canvas,plate:surface(256,256).canvas,
        meta:{id:'upload',title:f.name,width:256,height:256,defaultMaterial:'jelly',ledges:[],lightDirection:[-.48,-.72,.5],
          foregroundCoverage:0,assets:{photo:'',foreground:'',plate:'',mask:''}}},'cascade3d');
    }catch{
      if(!abort.signal.aborted)window.alert('Could not open this model. Try a GLB 2.0 file with uncompressed triangle meshes.');
    }
  }
  return <>
    <AppHeader active="studio" actions={<>
      {isBackendConfigured()&&!signedIn&&<button onClick={()=>setAuth(true)}>Sign In</button>}
      <button className="upload" aria-label="Upload Photo" onClick={()=>picker.current?.click()}><Upload/><span>Upload Photo</span></button>
      <button className="camera" aria-label="Take a photo" onClick={()=>camera.current?.click()}><Camera/></button>
      <input hidden ref={picker} type="file" accept="image/*,.glb,model/gltf-binary" onChange={e=>pick(e.currentTarget)}/>
      <input hidden ref={camera} type="file" accept="image/*" capture="environment" onChange={e=>pick(e.currentTarget)}/>
    </>}/>
    <main>
      <h1 className="sr-only">Studio</h1>
      <div className="scenes"><div className="controls" role="group" aria-label="Scene">{(Object.keys(demos) as (keyof typeof demos)[]).map(id=><button key={id} aria-pressed={source===id} onClick={()=>choose(id)}><span style={{backgroundImage:`url(/demos/${id}/photo.webp)`}}/>{demos[id]}</button>)}</div>
        <div className="controls courses" role="group" aria-label="Course">{courses.map(([id,label])=><button key={id} aria-pressed={id===course} disabled={id!=='cascade3d'&&typeof source!=='string'&&source.meta.id==='upload'&&source.mesh3d?.source==='glb'} onClick={()=>{if(id!==course)choose(source,id);}}>{label}</button>)}</div></div>
      {error&&<p role="alert">{error}</p>}
      <Workspace key={revision} course={course} source={source} remix={remix} reset={()=>reset(n=>n+1)}/>
    </main>
    {auth&&<AuthModal close={()=>setAuth(false)} authenticated={()=>{setSignedIn(true);setAuth(false);}}/>}
    {file&&<UploadPrepModal file={file} load={choose} close={()=>setFile(undefined)}/>}
  </>;
}
async function shareRecipe(recipe:MeltRecipe,notify:(message:string)=>void){
  if(!isDemo(recipe.scene)){notify('Uploaded photos stay local. Sharing them requires configured cloud storage.');return;}
  const size=encodeRecipe(recipe).length;
  if(size>65536){notify('This recipe exceeds the 64 KB sharing limit.');return;}
  const url=`${location.origin}/m/recipe?s=${recipe.scene}&r=${recipeToBase64Url(recipe)}`;
  try{await navigator.clipboard.writeText(url);notify(`Copied ${size} B recipe link`);}
  catch{window.prompt(`Copy ${size} B recipe link`,url);}
}
function Workspace({course,source,reset,remix}:{course:CourseId;source:Source;reset:()=>void;remix?:MeltRecipe}){
  const host=useRef<HTMLDivElement>(null),hud=useRef<HTMLSpanElement>(null),session=useRef<ReturnType<typeof openSession>|null>(null);
  const [ready,setReady]=useState(false),[playing,setPlaying]=useState(false),[started,setStarted]=useState(false),[wave,setWave]=useState(false);
  const is3d=course==='cascade3d',[auto,setAuto]=useState(false);
  const [colorMode,setColorMode]=useState<ColorMode>('pigment'),[meshInfo,setMeshInfo]=useState<MeshInfo>();
  const [material,setMaterial]=useState<MaterialId>('honey'),[tool,setTool]=useState<Tool>(is3d?'Orbit 3D':'Heat Torch'),[ledges,setLedges]=useState<Ledge[]>([]);
  const [message,notify]=useState(''),[recording,record]=useState(false),[stats,toggle]=useState(true);
  const drag=useRef<{point:Point;line:number;vertex:number}|null>(null),cursor=useRef<HTMLDivElement>(null);
  const vertical=course!=='shelf',ratio=vertical?9/16:typeof source==='string'?4/3:source.meta.width/source.meta.height;
  const [muted,mute]=useState(false);
  const [gravity,setGravity]=useState<Point>(remix?.gravity??[0,980]),[tilted,setTilted]=useState(false);
  const pour=useRef(0);
  const initial=remix?.events[0];
  const [granularity,setGranularity]=useState(initial?.type==='granularity'?initial.granularity:0);
  const granularityPct=Math.round(granularity*100/255);
  const [density,setDensity]=useState(()=>({
    preset:remix?grainCounts(is3d).indexOf(remix.particleCount):1,
    particleCount:remix?.particleCount,material:remix?.material,granularity,colorMode
  }));
  useEffect(()=>{
    const abort=new AbortController();
    async function start(){
      const photo=typeof source==='string'?await demo(source,abort.signal):source;
      if(abort.signal.aborted)return;
      const defaultMaterial=density.material??(vertical?'jelly':photo.meta.defaultMaterial);
      const scene:Scene={...photo,meta:{...photo.meta,defaultMaterial,ledges:vertical?[]:photo.meta.ledges}};
      const recipe:MeltRecipe|undefined=remix&&{...remix,material:defaultMaterial,particleCount:density.particleCount??remix.particleCount,
        events:density.granularity?[{type:'granularity',tick:0,granularity:density.granularity}]:[]};
      setMaterial(scene.meta.defaultMaterial);setLedges(scene.meta.ledges);
      const mesh=scene.mesh3d;
      setMeshInfo(mesh&&{source:mesh.source,vertexCount:mesh.vertexCount});
      const worker=new Worker(new URL('../workers/physics.worker.ts',import.meta.url),{type:'module'});
      try{session.current=openSession(worker,scene,host.current!,hud.current!,notify,()=>setReady(true),{
        course,recipe,colorMode:density.colorMode,particleCount:density.particleCount,granularity:density.granularity,onRecipe:r=>shareRecipe(r,notify)
      });}
      catch(error){worker.terminate();throw error;}
    }
    start().catch(e=>{if(!abort.signal.aborted)notify(String(e));});
    return ()=>{cancelAnimationFrame(pour.current);abort.abort();session.current?.dispose();session.current=null;};
  },[source,remix,course,vertical,density]);
  const send=(m:WorkerInput)=>session.current?.send(m);
  function morph(pct:number){
    const value=Math.round(pct*2.55);
    setGranularity(value);send({type:'setGranularity',granularity:value});
  }
  function resize(preset:number){
    if(preset===density.preset)return;
    setReady(false);setStarted(false);setPlaying(false);setWave(false);setAuto(false);mute(false);
    setGravity(remix?.gravity??[0,980]);setTilted(false);
    setDensity({preset,particleCount:grainCounts(is3d)[preset],material,granularity,colorMode});
  }
  function play(value:boolean){session.current?.play(value);setPlaying(value);setStarted(true);}
  function melt(){
    session.current?.unlockAudio();
    send({type:'setMeltWave',wave:{active:!wave,duration:240}});setWave(!wave);play(true);
  }
  function steer(value:Point){
    setGravity(value);send({type:'setGravity',gravity:value});
  }
  function tiltPour(){
    cancelAnimationFrame(pour.current);
    setTilted(!tilted);
    const start=performance.now(),[x,y]=gravity,targetX=tilted?0:420,targetY=tilted?980:880;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){steer([targetX,targetY]);return;}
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
      <div className="stage" style={{aspectRatio:ratio,maxWidth:vertical?'min(420px, max(240px, calc((100dvh - 215px) * 9 / 16)))':`min(100%, max(320px, calc((100dvh - 235px) * ${ratio})))`,backgroundImage:!vertical&&typeof source==='string'?`url(/demos/${source}/photo.webp)`:'none'}}>
        <div ref={host} className="surface" style={is3d?{touchAction:'none',cursor:'grab'}:undefined}/>
        <div hidden={tool==='Orbit 3D'} className={`overlay ${tool==='Ledges'?'shelf':tool==='Stir'?'stir':'heat'}`} onPointerDown={e=>pointer(e,true)} onPointerMove={e=>pointer(e)} onLostPointerCapture={()=>{if(tool==='Ledges'&&drag.current)update(ledges.filter(l=>l.points.some(([x,y])=>x!==l.points[0][0]||y!==l.points[0][1])));drag.current=null;}}>
          <div className="cursor" ref={cursor} style={{width:`${16.6*Math.max(1,1/ratio)}%`}}/>
          {tool==='Ledges'&&<svg width="100%" height="100%">{ledges.map((line,i)=><g key={i}>{line.points.map(([x,y],j)=><g key={j}>{j>0&&<line x1={`${line.points[j-1][0]*100}%`} y1={`${line.points[j-1][1]*100}%`} x2={`${x*100}%`} y2={`${y*100}%`}/>}<circle cx={`${x*100}%`} cy={`${y*100}%`} r="7"/></g>)}</g>)}</svg>}
        </div>
        {!started&&<button className="primary melt" disabled={!ready} onClick={melt}><Droplet fill="currentColor"/> Melt It <ChevronRight/></button>}
      </div>
      <fieldset className="transport controls" disabled={!ready}>
        <button aria-pressed={wave} onClick={melt}><Waves/>{wave?'Stop Wave':'Melt Wave'}</button>
        <button disabled={!started} onClick={()=>play(!playing)}>{playing?<Pause/>:<Play/>}{!started?'Play':playing?'Pause':'Resume'}</button>
        <button aria-pressed={tilted} onClick={tiltPour}><Droplet/>Tilt Pour</button>
        <button onClick={reset}><RotateCcw/>Reset</button>
        <button aria-pressed={!muted} onClick={()=>{session.current?.unlockAudio();session.current?.setMuted(!muted);mute(!muted);}}>{muted?<VolumeX/>:<Volume2/>}ASMR Sound</button>
        <button onClick={()=>send({type:'requestRecipe'})}><Copy/>Share Recipe</button>
        <button onClick={()=>session.current?.png()}><Download/>Export PNG</button>
        <button aria-pressed={recording} onClick={()=>record(session.current?.record()??false)}><Video/>{recording?'Stop Recording':vertical?'Record Shorts':'Record WebM'}</button>
      </fieldset>
      <div className="hud"><button aria-label="Toggle telemetry" aria-pressed={stats} onClick={()=>toggle(!stats)}><Activity/></button><span hidden={!stats} ref={hud}/>
        <button disabled={!ready} onClick={()=>send({type:'requestStateHash'})}><Copy/>Copy State Hash</button></div>
      {message&&<button className="message" onClick={()=>notify('')}>{message}</button>}
    </div>
    <fieldset className="rail" disabled={!ready}>
      {is3d&&ready&&<div className="model-pill" aria-label="3D Source">{modelLabel(meshInfo)}</div>}
      <h3>Material</h3>
      <div className="materials">{swatches.map(([id,name,hint])=><button key={id} aria-pressed={material===id} onClick={()=>{setMaterial(id);send({type:'setMaterial',material:id});}}><i className={id}/><span>{name}<small>{hint}</small></span></button>)}</div>
      <section className="grain">
        <div className="grain-heading"><h3>Granularity</h3><output>{granularityPct<34?'Liquid':granularityPct<=66?'Gel':'Beads'} · {granularityPct}%</output></div>
        <input type="range" min={0} max={100} step={1} value={granularityPct} aria-label="Granularity" onChange={e=>morph(e.currentTarget.valueAsNumber)}/>
        <div className="grain-buttons">{['Liquid','Gel','Beads'].map((name,i)=>
          <button key={name} aria-pressed={granularityPct===50*i} onClick={()=>morph(50*i)}>{name}</button>)}</div>
        <h3>Grain Size</h3>
        <div className="grain-buttons" role="group" aria-label="Grain Size">{grains.map((name,i)=>
          <button key={name} disabled={recording} aria-pressed={density.preset===i} onClick={()=>resize(i)}>{name}</button>)}</div>
        {is3d&&<><h3>Atom Color</h3>
          <div className="grain-buttons" role="group" aria-label="Atom Color">{colors.map(([mode,label])=>
            <button key={mode} aria-pressed={colorMode===mode} onClick={()=>{setColorMode(mode);send({type:'setColorMode',colorMode:mode});}}>{label}</button>)}</div>
        </>}
        <small className="grain-note">Granularity morphs live. Grain size restarts the drop.</small>
      </section>
      <h3>Tools</h3><div className="tools">
        {is3d&&<button aria-pressed={tool==='Orbit 3D'} onClick={()=>setTool('Orbit 3D')}><Camera/>Orbit 3D</button>}
        {tools.map(([name,Icon])=>is3d&&name==='Ledges'?null:<button key={name} aria-pressed={tool===name} onClick={()=>setTool(name)}><Icon/>{name}</button>)}
      </div>
      {is3d&&<div className="controls">
        <button onClick={()=>{setAuto(false);session.current?.autoOrbit(false);session.current?.resetOrbit();}}>Reset View</button>
        <button aria-pressed={auto} onClick={()=>{session.current?.autoOrbit(!auto);setAuto(!auto);}}>Auto-Orbit</button>
      </div>}
      <p>{tool==='Orbit 3D'?'Drag to orbit the sculpture and course.':tool==='Ledges'?'Drag an endpoint or draw a shelf.':tool==='Stir'?'Drag through liquid to create currents.':'Brush the photo to melt a single area.'}</p>
      {tool==='Ledges'&&<button onClick={()=>update([])}><Minus/>Clear Ledges</button>}
      <GravityCompass gravity={gravity} change={value=>{cancelAnimationFrame(pour.current);setTilted(false);steer(value);}}/>
    </fieldset>
  </div>;
}
