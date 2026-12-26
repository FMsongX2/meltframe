'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {Download,Droplet,Play} from 'lucide-react';
import {materialLabels} from '../lib/physics/materials';
import {particleTiers,type BenchmarkProgress,type BenchmarkReport} from '../lib/physics/benchmark';

function Badge({pass}:{pass:boolean}){
  return <strong className={pass?'pass':'fail'}>{pass?'PASS':'FAIL'}</strong>;
}
function ScalingChart({points}:{points:BenchmarkReport['scaling']}){
  const budget=16.6,peak=Math.max(budget,...points.map(p=>p.avgMsPerTick));
  const y=(ms:number)=>190-145*ms/peak;
  return <svg className="scaling" viewBox="0 0 380 220" role="img" aria-label="Measured milliseconds per physics tick by particle count">
    <text x="8" y="17">ms / tick</text><text x="372" y="17" textAnchor="end">16.6 ms (60 FPS)</text>
    <path d="M8 190H372" stroke="#55545c"/>
    {particleTiers.map((count,i)=>{
      const point=points[i],top=point?y(point.avgMsPerTick):190;
      return <g key={count} transform={`translate(${46+72*i} 0)`} textAnchor="middle">
        {point&&<><rect x="-21" width="42" y={top} height={190-top} fill="var(--gold)" rx="4"/>
          <text y={top-7}>{point.avgMsPerTick.toFixed(2)}</text></>}
        <text y="209">{count/1000}k</text>
      </g>;
    })}
    <path d={`M8 ${y(budget)}H372`} stroke="#f4f1ea" strokeDasharray="4 4"/>
  </svg>;
}
function download(report:BenchmarkReport,timestamp:string){
  const json=JSON.stringify({timestamp,userAgent:navigator.userAgent,...report},null,2);
  const link=document.createElement('a');
  link.download=`meltframe-${timestamp.replaceAll(':','-')}.json`;
  link.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
export default function BenchmarkSuite(){
  const worker=useRef<Worker|null>(null);
  const [running,setRunning]=useState(false),[timestamp,setTimestamp]=useState('');
  const [state,setState]=useState<BenchmarkProgress>({status:'Ready to run locally in this browser.',report:{}});
  useEffect(()=>()=>worker.current?.terminate(),[]);
  function run(){
    setRunning(true);setState({status:'Starting physics worker…',report:{}});
    const task=new Worker(new URL('../workers/benchmark.worker.ts',import.meta.url),{type:'module'});
    worker.current=task;
    function finish(){task.terminate();worker.current=null;setRunning(false);}
    task.onerror=event=>{finish();setState({status:event.message||'Benchmark worker unavailable.',report:{}});};
    task.onmessage=({data}:MessageEvent<BenchmarkProgress>)=>{
      setState(data);
      if('complete' in data){setTimestamp(new Date().toISOString());finish();}
    };
    task.postMessage('run');
  }
  const {conservation,stress,determinism,scaling}=state.report;
  return <>
    <header><div className="nav"><Link href="/" className="brand"><Droplet fill="currentColor"/> MELTFRAME</Link><span className="tag">Every photo has a melting point.</span>
      <nav><Link href="/">Studio</Link><Link href="/gallery">Gallery</Link><Link href="/benchmark" aria-current="page">Benchmark</Link></nav>
    </div></header>
    <main className="bench">
      <div className="row"><h1>Benchmark</h1><div className="controls">
        {'complete' in state&&<button onClick={()=>download(state.report,timestamp)}><Download/>Download JSON Report</button>}
        <button className="primary" disabled={running} onClick={run}><Play/>Run Live Benchmark</button>
      </div></div>
      <p role="status">{state.status}</p>
      <section><h3>Section A</h3><h2>Conservation &amp; Safety Matrix</h2>
        <p>400 particles per material · 240 ticks · Exact pigment per particle</p>
        {conservation&&<table><thead><tr><th>Material</th><th>Mass</th><th>Pigment</th><th>Invalid</th><th>Escapes</th><th>Result</th></tr></thead>
          <tbody>{conservation.map(row=><tr key={row.material}><th>{materialLabels[row.material]}</th>
            <td>{row.particleConservationPct}%</td><td>{row.pigmentConservationPct}%</td><td>{row.nanOrOutOfBounds}</td><td>{row.wallEscapes}</td>
            <td><Badge pass={row.particleConservationPct===100&&row.pigmentConservationPct===100&&!row.nanOrOutOfBounds&&!row.wallEscapes}/></td>
          </tr>)}</tbody></table>}
        {stress&&<div className="stress"><div>Extreme gravity, heat and stir <Badge pass={!stress.extremeNanCount&&!stress.wallEscapes}/><p>{stress.extremeNanCount} non-finite states · {stress.wallEscapes} wall escapes</p></div>
          <div>One-way ledge <Badge pass={stress.shelfContacts>0&&!stress.ledgeTunnelingCount}/><p>{stress.shelfContacts} contacts · {stress.ledgeTunnelingCount} crossings</p></div></div>}
      </section>
      <section><h3>Section B</h3><h2>Deterministic Recipe vs 25 MB Video</h2>
        <p>80 interactions and a melt wave · Original and decoded replay</p>
        {determinism&&<><div className="metrics">
          <div>Recipe Size<b>{determinism.recipeBytes} bytes</b></div>
          <div>Compression vs 25 MB Video<b>{determinism.compressionRatioVs25Mb.toLocaleString('en-US',{maximumFractionDigits:2})}×</b></div>
        </div>
        {determinism.checkpoints.map(c=><div key={c.tick} className="proof">Tick {c.tick} · SHA-256 <Badge pass={c.original===c.replay}/>
          <div><code>Original<br/>{c.original}</code><code>Replay<br/>{c.replay}</code></div>
        </div>)}</>}
      </section>
      <section><h3>Section C</h3><h2>Real-Time Particle Scaling</h2>
        <p>Active melt · Four warmup ticks · Physics only, excluding rendering</p>
        <ScalingChart points={scaling??[]}/>
      </section>
    </main>
  </>;
}
