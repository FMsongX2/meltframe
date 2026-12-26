'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {CURATED_MELTS,type MeltSummary} from '../lib/backend/curated';

import {materialLabels} from '../lib/physics/materials';
const filters={all:'All',jelly:materialLabels.jelly,honey:materialLabels.honey,mercury:materialLabels.mercury,
  oil_paint:materialLabels.oil_paint,water:materialLabels.water,molten_glass:materialLabels.molten_glass};
export default function GalleryView(){
  const [melts,setMelts]=useState<MeltSummary[]>(CURATED_MELTS),[connected,setConnected]=useState(false);
  const [material,setMaterial]=useState('all'),[search,setSearch]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/melts',{signal:controller.signal}).then(async response=>{
      if(!response.ok)return;
      const result=await response.json();setMelts(result.melts);setConnected(result.cloudConnected);
    }).catch(()=>setConnected(false));
    return ()=>controller.abort();
  },[]);
  const query=search.trim().toLowerCase();
  const results=melts.filter(m=>(material==='all'||m.material===material)&&`${m.title} ${m.scene} ${filters[m.material]}`.toLowerCase().includes(query));
  return <main className="collection">
    <div className="row"><h1>Gallery</h1><span className="badge">{connected?'Cloud + Curated':'Curated Demos'}</span></div>
    <div className="row filters"><div className="controls">{Object.entries(filters).map(([id,label])=><button key={id} aria-pressed={material===id} onClick={()=>setMaterial(id)}>{label}</button>)}</div>
      <input type="search" placeholder="Search melts" aria-label="Search melts" value={search} onChange={e=>setSearch(e.target.value)}/></div>
    <div className="cards">{results.map(m=><article key={m.id} className="rail">
      <div className="preview" style={{backgroundImage:`url(${m.thumbnailUrl})`}}><span className="badge">{m.depth?`Gen ${m.depth} Remix`:'Original'}</span></div>
      <h2>{m.title}</h2>
      {m.tagline&&<p className="card-note">{m.tagline}</p>}
      <div className="row"><span className="badge">{filters[m.material]}</span>{m.course!=='shelf'&&<span className="badge">{m.course==='cascade3d'?'3D Cascade':m.course==='cascade'?'Cascade 9:16':'Plinko 9:16'}</span>}<small>{m.recipeBytes} B recipe</small></div>
      <div className="controls"><Link className="action primary" href={`/m/${m.id}`}>Replay Live</Link>{m.allowRemix&&<Link className="action" href={`/?remix=${m.id}`}>Remix</Link>}</div>
    </article>)}</div>
    {!results.length&&<p role="status">No melts match this selection. Try another material or search term.</p>}
  </main>;
}
