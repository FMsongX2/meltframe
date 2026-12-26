import {decodeImage,surface,type Scene} from '../lib/prep';
import type {Buffers,ColorMode,CourseId,DemoMeta,MeltRecipe,WorkerInput,WorkerOutput} from '../lib/physics/types';
import {parseGlb} from '../lib/physics/glb3d';
import {getCourseSpec} from '../lib/physics/courses';
import {createAsmrEngine} from '../lib/audio/asmr';
import {createCascadeBackplate,buildCourseForegroundCanvas} from '../lib/renderer/cascade-art';
import {isDemo,type MeltDetail} from '../lib/backend/curated';
import {createFluidRenderer} from '../lib/renderer/webgl-fluid';
import {createFluidRenderer3D} from '../lib/renderer/webgl-3d';

export async function demo(id:string,signal:AbortSignal,melt?:MeltDetail,recipe?:MeltRecipe):Promise<Scene>{
  async function get(path:string){const response=await fetch(path,{signal});if(!response.ok)throw new Error('Could not open demo');return response;}
  let meta:DemoMeta;
  if(isDemo(id))meta=await (await get(`/demos/${id}/meta.json`)).json();
  else if(melt?.dimensions&&recipe){
    const [width,height]=melt.dimensions,base=`/api/melts/${melt.id}/assets`;
    meta={id,title:melt.title,width,height,defaultMaterial:recipe.material,lightDirection:recipe.lightDirection,ledges:recipe.ledges,foregroundCoverage:0,
      assets:{photo:melt.thumbnailUrl,foreground:`${base}/foreground`,plate:`${base}/plate`,mask:`${base}/mask`}};
  }else throw new Error('Unsupported scene.');
  if(recipe)meta.lightDirection=recipe.lightDirection;
  async function asset(path:string){
    const image=await decodeImage(await (await get(path)).blob());
    const ctx=surface(meta.width,meta.height);ctx.drawImage(image,0,0);if('close' in image)image.close();return ctx.canvas;
  }
  async function model(path:string){
    try{return await parseGlb(await (await get(path)).arrayBuffer());}
    catch{return undefined;}
  }
  const [foreground,plate,mesh3d]=await Promise.all([asset(meta.assets.foreground),asset(meta.assets.plate),meta.assets.model?model(meta.assets.model):undefined]);
  return {meta,foreground,plate,mesh3d};
}
function save(blob:Blob,ext:string){
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=`meltframe.${ext}`;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
type SessionOptions={course?:CourseId;colorMode?:ColorMode;recipe?:MeltRecipe;particleCount?:number;granularity?:number;onRecipe?:(recipe:MeltRecipe)=>void;onTick?:(tick:number)=>void;onHash?:(hash:string)=>void};
export function openSession(worker:Worker,scene:Scene,host:HTMLElement,hud:HTMLElement|null,notify:(s:string)=>void,ready:()=>void,options:SessionOptions={}){
  const {meta,foreground}=scene;
  const rgba=foreground.getContext('2d')!.getImageData(0,0,meta.width,meta.height).data;
  let playing=false,raf=0,last=0,busy=true,first=true,buffers:Buffers|undefined,recorder:MediaRecorder|undefined;
  let restarting=false;
  const course=options.recipe?.course??options.course??'shelf',asmr=createAsmrEngine();
  const restore=()=>{if(!busy)ping();};
  function flatRenderer(){
    const {width,height}=getCourseSpec(course,meta.width,meta.height,meta.ledges);
    const display=course==='shelf'?scene:{...scene,meta:{...meta,width,height},
      plate:createCascadeBackplate(course,width,height),
      foreground:buildCourseForegroundCanvas(foreground,meta.width,meta.height,course,width,height)};
    return createFluidRenderer(host,display,restore,course);
  }
  const orbit=course==='cascade3d'?createFluidRenderer3D(host,scene,restore):undefined;
  const renderer=orbit??flatRenderer();
  function send(message:WorkerInput,transfer:Transferable[]=[]){
    if(orbit&&message.type==='pointerEvent'){
      const {yaw,pitch,distance}=orbit.getOrbit();
      message.event.view=[Math.round(yaw*1000),Math.round(pitch*1000),Math.round(distance*1000)];
    }
    worker.postMessage(message,transfer);
  }
  let spin=0,previousTime=0,dragX=0,dragY=0;
  const gestures=new AbortController();
  if(orbit){
    const options={signal:gestures.signal};
    host.addEventListener('pointerdown',e=>{
      host.setPointerCapture(e.pointerId);dragX=e.clientX;dragY=e.clientY;
    },options);
    host.addEventListener('pointermove',e=>{
      if(!host.hasPointerCapture(e.pointerId))return;
      const {yaw,pitch}=orbit.getOrbit();
      orbit.setOrbit(yaw+(dragX-e.clientX)*.012,pitch+(e.clientY-dragY)*.007);
      dragX=e.clientX;dragY=e.clientY;
    },options);
  }
  function rotate(now:number){
    if(!orbit)return;
    const {yaw,pitch}=orbit.getOrbit();
    orbit.setOrbit(yaw+Math.min(50,now-previousTime)*.00032,pitch);
    previousTime=now;spin=requestAnimationFrame(rotate);
  }
  function ping(){
    busy=true;send({type:'stepTicks',count:0,buffers},buffers?[buffers.mask.buffer,buffers.particles.buffer]:[]);buffers=undefined;
  }
  function pulse(time:number){
    raf=0;if(!playing||busy)return;
    if(time-last<15.8){raf=requestAnimationFrame(pulse);return;}
    last=time;ping();
  }
  function play(value:boolean){
    playing=value;send({type:value?'play':'pause'});
    if(!value)asmr.pause();
    if(value&&!raf&&!busy)raf=requestAnimationFrame(pulse);
  }
  worker.onerror=e=>{play(false);notify(e.message||'Physics worker unavailable.');};
  worker.onmessage=({data:f}:MessageEvent<WorkerOutput>)=>{
    if(f.type==='error'){play(false);notify(f.message);return;}
    if(restarting){
      if(f.type!=='frame'||f.tick!==0)return;
      restarting=false;
    }
    if(f.type==='recipe'){options.onRecipe?.(f.recipe);return;}
    if(f.type==='hash'){
      if(options.onHash){options.onHash(f.hash);return;}
      if(navigator.clipboard)navigator.clipboard.writeText(f.hash).then(()=>notify(`Copied ${f.hash.slice(0,12)}…`),()=>notify(f.hash));else notify(f.hash);
      return;
    }
    if(f.type!=='frame')return;
    busy=false;renderer.render(f);buffers={mask:f.mask,particles:f.particles};
    if(playing)asmr.update(f.audio,f.material,f.activeFluidCount,f.particleCount,f.granularity);
    if(first){first=false;ready();}
    options.onTick?.(f.tick);
    if(hud&&(f.tick%6===0||!playing||f.tick===1))hud.textContent=`${Math.round(f.fps)} FPS   /   Physics ${f.stepMs.toFixed(1)} ms   /   ${f.particleCount.toLocaleString('en-US')} particles   /   ${Math.round(f.meltedRatio*100)}% melted   /   Recipe size ${(f.recipeBytes/1024).toFixed(2)} KB vs 25 MB video`;
    if(playing&&!raf)raf=requestAnimationFrame(pulse);
  };
  // The worker seeks to recipe.ticks on init. Replay streams the same events from zero.
  const recipe=options.recipe?{...options.recipe,ticks:0}:undefined;
  const mobile=matchMedia('(max-width: 680px)').matches;
  const particleCount=options.particleCount??(orbit?(mobile?2000:3200):(mobile?4500:8500));
  send({type:'init',rgba,meta,recipe,course,particleCount,granularity:options.granularity,material:meta.defaultMaterial,
    mesh3d:scene.mesh3d,colorMode:options.colorMode},[rgba.buffer]);
  return {send,play,resetOrbit:()=>orbit?.resetOrbit(),
    autoOrbit(active:boolean){cancelAnimationFrame(spin);if(active){previousTime=performance.now();spin=requestAnimationFrame(rotate);}},
    unlockAudio:asmr.unlock,setMuted:asmr.setMuted,isMuted:asmr.isMuted,getAudioTrack:asmr.getRecordingTrack,
    restart(){restarting=true;busy=true;send({type:'reset'});play(true);},
    async png(){const blob=await renderer.exportPng();if(blob)save(blob,'png');else notify('Could not capture this frame.');},
    record(){
      if(recorder){recorder.stop();recorder=undefined;renderer.stopCapture();return false;}
      if(typeof MediaRecorder==='undefined'||!MediaRecorder.isTypeSupported('video/webm')||!HTMLCanvasElement.prototype.captureStream){notify('WebM recording is unavailable in this browser. Export a PNG instead.');return false;}
      const stream=renderer.getCaptureCanvas().captureStream(30),chunks:Blob[]=[];
      try{
        if(!asmr.isMuted())asmr.unlock();
        const track=asmr.getRecordingTrack()?.clone();
        if(track)stream.addTrack(track);
        try{recorder=new MediaRecorder(stream,{mimeType:'video/webm'});}
        catch(error){
          if(!track)throw error;
          stream.removeTrack(track);track.stop();recorder=new MediaRecorder(stream,{mimeType:'video/webm'});
        }
        recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());if(chunks.length)save(new Blob(chunks,{type:'video/webm'}),'webm');};
        recorder.start();return true;
      }catch{renderer.stopCapture();stream.getTracks().forEach(t=>t.stop());recorder=undefined;notify('Recording is unavailable.');return false;}
    },
    dispose(){gestures.abort();cancelAnimationFrame(spin);cancelAnimationFrame(raf);if(recorder?.state==='recording')recorder.stop();worker.terminate();renderer.dispose();asmr.dispose();}
  };
}
