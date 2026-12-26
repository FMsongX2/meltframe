'use client';
import Link from 'next/link';
import {Volume2,VolumeX} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {demoDetail,demos,isDemo,parseRecipe,sharedRecipe,type FamilyMember,type MeltDetail} from '../lib/backend/curated';
import {recipeHashHex} from '../lib/physics/recipe';
import {demo,openSession} from './studio-session';
import {backend,getSessionUser} from '../lib/backend/browser';

type ReplayData={melt:MeltDetail;family:FamilyMember[]};
async function loadReplay(id:string,signal:AbortSignal):Promise<ReplayData>{
  if(id==='recipe'){
    const query=new URLSearchParams(window.location.search),scene=query.get('s');
    if(!scene||!isDemo(scene))throw new Error();
    const melt=demoDetail(id,`${demos[scene]} · Shared Recipe`,sharedRecipe(scene,query.get('r')));
    return {melt,family:[melt]};
  }
  const response=await fetch(`/api/melts/${encodeURIComponent(id)}`,{signal});
  if(!response.ok)throw new Error();
  return response.json();
}
export default function MeltViewer({id}:{id:string}){
  const [data,setData]=useState<ReplayData>(),[error,setError]=useState(false);
  useEffect(()=>{
    const abort=new AbortController();
    loadReplay(id,abort.signal).then(setData).catch(()=>{if(!abort.signal.aborted)setError(true);});
    return ()=>abort.abort();
  },[id]);
  if(!data)return <main className="collection"><p role="status">{error?'This melt is unavailable or its recipe is invalid.':'Opening replay…'}</p><Link href="/gallery">Browse Gallery</Link></main>;
  const {melt,family}=data;
  const remix=id==='recipe'?`/?s=${melt.scene}&r=${melt.recipeBase64}`:`/?remix=${id}`;
  return <main className="collection replay"><div className="row"><h1>{melt.title}</h1>{melt.allowRemix&&<Link className="action primary" href={remix}>Remix Physics in Studio</Link>}</div>
    <div className="workspace"><Player melt={melt}/>
      <aside className="rail lineage"><h3>Remix Lineage</h3>
        {family.map(member=><Link key={member.id} aria-current={member.id===id?'page':undefined} href={id==='recipe'?`/m/recipe?s=${melt.scene}&r=${melt.recipeBase64}`:`/m/${member.id}`} style={{marginLeft:`${Math.min(member.depth,5)*10}px`}}>
          <small>{member.depth?`Gen ${member.depth}`:'Root'}</small>{member.title}</Link>)}
        <Reactions melt={melt}/>
      </aside>
    </div></main>;
}
function Player({melt}:{melt:MeltDetail}){
  const host=useRef<HTMLDivElement>(null),session=useRef<ReturnType<typeof openSession>|null>(null);
  const [playing,setPlaying]=useState(false),[tick,setTick]=useState(0),[hash,setHash]=useState(''),[digest,setDigest]=useState(''),[error,setError]=useState('');
  const [ready,setReady]=useState(false);
  const [sound,setSound]=useState(false),[auto,setAuto]=useState(false);
  const vertical=melt.course!=='shelf';
  const total=melt.expectedTicks,ratio=vertical?9/16:isDemo(melt.scene)?4/3:melt.dimensions![0]/melt.dimensions![1];
  useEffect(()=>{
    const abort=new AbortController();
    async function start(){
      const recipe=parseRecipe(melt.recipeBase64),digest=recipeHashHex(recipe);
      setDigest(digest);
      if(digest!==melt.recipeHash){setError('Recipe hash mismatch. Replay stopped.');return;}
      const scene=await demo(recipe.scene,abort.signal,melt,recipe);
      if(abort.signal.aborted)return;
      const worker=new Worker(new URL('../workers/physics.worker.ts',import.meta.url),{type:'module'});
      try{
        session.current=openSession(worker,scene,host.current!,null,setError,()=>{
          setReady(true);
          if(total){session.current!.play(true);setPlaying(true);}
        },{recipe,onHash:setHash,onTick:current=>{
          setTick(current);
          if(current===total){session.current!.play(false);setPlaying(false);session.current!.send({type:'requestStateHash'});}
        }});
      }catch(e){worker.terminate();throw e;}
    }
    start().catch(()=>{if(!abort.signal.aborted)setError('Unable to open this scene for replay.');});
    return ()=>{abort.abort();session.current?.dispose();session.current=null;};
  },[melt,total]);
  function restart(){
    setTick(0);setHash('');session.current?.restart();setPlaying(true);
  }
  return <section className="workbench">
    <div className="stage" style={{aspectRatio:ratio,maxWidth:vertical?'min(420px, max(240px, calc((100dvh - 215px) * 9 / 16)))':`min(100%, max(320px, calc((100dvh - 235px) * ${ratio})))`,backgroundImage:`url(${melt.thumbnailUrl})`}}><div className="surface" ref={host} style={melt.course==='cascade3d'?{touchAction:'none',cursor:'grab'}:undefined}/></div>
    {melt.course==='cascade3d'&&<div className="controls transport">
      <small>Drag canvas to orbit</small>
      <button disabled={!ready} onClick={()=>{setAuto(false);session.current?.autoOrbit(false);session.current?.resetOrbit();}}>Reset View</button>
      <button disabled={!ready} aria-pressed={auto} onClick={()=>{session.current?.autoOrbit(!auto);setAuto(!auto);}}>Auto-Orbit</button>
    </div>}
    {error&&<p role="alert">{error}</p>}
    <div className="controls transport"><button disabled={!ready||!!error||tick===total} onClick={()=>{session.current?.play(!playing);setPlaying(!playing);}}>{playing?'Pause':'Play'}</button>
      <button disabled={!ready} aria-pressed={sound} onClick={()=>{session.current?.unlockAudio();session.current?.setMuted(sound);setSound(!sound);}}>{sound?<Volume2/>:<VolumeX/>}ASMR Sound</button>
      <button disabled={!ready||!!error} onClick={restart}>Restart Replay</button><span>Tick {tick} / {total}</span></div>
    <div className="rail verification"><h3>Recipe Bytes vs 25 MB Video</h3><h2>{melt.recipeBytes} B recipe</h2>
      <h3>Recipe SHA-256</h3><code>{digest}</code>
      <h3>Computed State SHA-256</h3><code>{hash||'Computed at the final tick'}</code>
      {hash&&melt.finalStateHash&&<p>{hash===melt.finalStateHash?'State verified':'State hash mismatch'}</p>}
    </div>
  </section>;
}
function Reactions({melt}:{melt:MeltDetail}){
  const curated=melt.source!=='cloud';
  const [counts,setCounts]=useState(melt.reactions),[busy,setBusy]=useState(false);
  const [message,setMessage]=useState(curated?'Curated showcase · Reactions unlock on published cloud melts.':'Sign in when cloud backend is active to react.');
  async function react(reaction:keyof typeof counts){
    setBusy(true);
    try{
      const client=backend();
      if(!client||!await getSessionUser())return;
      const {error}=await client.from('melt_reactions').insert({melt_id:melt.id,reaction});
      if(error){setMessage(error.code==='23505'?'You already reacted to this melt.':'Reaction unavailable.');return;}
      setCounts({...counts,[reaction]:counts[reaction]+1});setMessage('Reaction saved.');
    }catch{setMessage('Reaction unavailable.');}finally{setBusy(false);}
  }
  return <><div className="controls">{(['love','wow','fire'] as const).map(key=><button key={key} disabled={curated||busy} onClick={()=>react(key)}>{key[0].toUpperCase()+key.slice(1)} {counts[key]}</button>)}</div><small role="status">{message}</small></>;
}
