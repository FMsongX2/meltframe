import type {AudioTelemetry,MaterialId} from '../physics/types';

// Start/end frequency, decay and low-pass cutoff.
const voices:Record<MaterialId,[number,number,number,number]>={
  jelly:[280,640,.15,3200],honey:[180,360,.2,580],water:[450,1150,.105,6500],
  mercury:[900,1800,.09,8500],molten_glass:[330,395,.23,5100],oil_paint:[150,260,.085,410]
};
function graph(){
  const ctx=new AudioContext(),master=ctx.createGain(),compressor=ctx.createDynamicsCompressor();
  const capture=ctx.createMediaStreamDestination?.();
  master.connect(compressor).connect(ctx.destination);
  if(capture)compressor.connect(capture);
  const noise=ctx.createBufferSource(),bed=ctx.createGain(),filter=ctx.createBiquadFilter();
  const buffer=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate),samples=buffer.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
  noise.buffer=buffer;noise.loop=true;filter.type='bandpass';filter.Q.value=.65;bed.gain.value=0;
  noise.connect(filter).connect(bed).connect(master);noise.start();
  function hit(material:MaterialId,level:number,granularity=0){
    const [start,end,duration,cutoff]=voices[material],now=ctx.currentTime;
    const tone=ctx.createBiquadFilter();tone.frequency.value=cutoff+3400*granularity;tone.connect(master);
    function envelope(volume:number,length:number){
      const amp=ctx.createGain();amp.gain.setValueAtTime(0,now);
      amp.gain.linearRampToValueAtTime(volume*level,now+.003);
      amp.gain.exponentialRampToValueAtTime(.0001,now+length*(1-.48*granularity));amp.connect(tone);return amp;
    }
    function ring(a:number,b:number,volume:number,length:number,type:OscillatorType='sine'){
      const osc=ctx.createOscillator();osc.type=type;osc.frequency.setValueAtTime(a,now);
      osc.frequency.exponentialRampToValueAtTime(b,now+length*.42);
      osc.connect(envelope(volume,length));osc.start(now);osc.stop(now+length);
    }
    ring(start,end,.24,duration,material==='jelly'?'triangle':'sine');
    if(granularity)ring(1850+700*granularity,1850+580*granularity,.16*granularity,.065);
    if(material==='jelly')ring(1120,1280,.047,.035);
    if(material==='mercury')ring(2450,2410,.08,.068);
    if(material==='molten_glass')ring(1320,1310,.055,.17);
    if(material==='molten_glass'||material==='oil_paint'||material==='water'){
      const burst=ctx.createBufferSource();burst.buffer=buffer;
      burst.connect(envelope(.14,material==='oil_paint'?.08:.028));burst.start(now,now%1,.09);
    }
  }
  return {ctx,master,noise,bed,filter,hit,track:capture?.stream.getAudioTracks()[0]??null};
}
export function createAsmrEngine(){
  let audio:ReturnType<typeof graph>|undefined,muted=false,nextHit=0;
  function setMuted(value:boolean){
    muted=value;
    if(audio)audio.master.gain.setTargetAtTime(value?0:.7,audio.ctx.currentTime,.015);
  }
  return {
    unlock(){
      if(typeof AudioContext==='undefined')return;
      if(!audio){audio=graph();audio.master.gain.value=muted?0:.7;}
      if(audio.ctx.state==='suspended')void audio.ctx.resume().catch(()=>setMuted(true));
    },
    setMuted,isMuted:()=>muted,
    update(t:AudioTelemetry,material:MaterialId,activeFluidCount:number,particleCount:number,granularity=0){
      if(!audio)return;
      const now=audio.ctx.currentTime,flow=Math.min(1,t.meanSpeed/5)*activeFluidCount/Math.max(1,particleCount);
      audio.bed.gain.setTargetAtTime(.055*flow*(1-.32*granularity),now,.055);
      audio.filter.frequency.setTargetAtTime(320+flow*1450+1050*granularity,now,.08);
      if(!muted&&activeFluidCount&&now>=nextHit&&t.pegHits+t.wheelHits+t.ledgeHits){
        audio.hit(material,Math.min(1,Math.sqrt(t.impactEnergy)/10),granularity);nextHit=now+.07;
      }
    },
    pause(){if(audio)audio.bed.gain.setTargetAtTime(0,audio.ctx.currentTime,.015);},
    getRecordingTrack:()=>muted?null:audio?.track??null,
    dispose(){if(audio){audio.noise.stop();audio.track?.stop();void audio.ctx.close();audio=undefined;}}
  };
}
