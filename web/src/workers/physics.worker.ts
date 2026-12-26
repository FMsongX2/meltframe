import {PbfEngine,PbfEngine3D,encodeRecipe,MASK_H,MASK_W,SCALE,type EngineOptions,type Buffers,type WorkerInput,type WorkerOutput,type RecipeEvent} from '../lib/physics';

const port=self as unknown as {postMessage(message:WorkerOutput,transfer?:Transferable[]):void};
let options:EngineOptions,engine:PbfEngine|PbfEngine3D,playing=false,last=0,size=0;
let previewGranularity=0;
function frame(stepMs:number,buffers?:Buffers){
  const particles=buffers?.particles??new Float32Array(engine.count*8),mask=buffers?.mask??new Uint8Array(MASK_W*MASK_H);
  let meltFrontY:number|undefined,radius:number;
  if(engine instanceof PbfEngine3D){meltFrontY=engine.fillRenderBuffer3D(particles,mask);radius=.024;}
  else{engine.fillRenderBuffer(particles,mask);radius=engine.h/SCALE/1024;}
  const now=performance.now();
  if(!size)size=encodeRecipe(engine.recipe).length;
  port.postMessage({type:'frame',colorMode:engine instanceof PbfEngine3D?engine.colorMode:undefined,
    granularity:previewGranularity/255,course:engine.course,is3d:engine instanceof PbfEngine3D,meltFrontY,wheelAngle:engine.wheelAngle,wheelOmega:engine.wheelOmega,audio:engine.audio,particles,mask,tick:engine.tick,particleCount:engine.count,meltedRatio:engine.meltedRatio,activeFluidCount:engine.activeFluidCount,material:engine.material,recipeBytes:size,stepMs,fps:last&&playing?1000/(now-last):0,radius},[particles.buffer,mask.buffer]);
  last=now;
}
function queue(event:RecipeEvent){engine.queueEvent(event);size=0;}
self.onmessage=({data:m}:MessageEvent<WorkerInput>)=>{
  try{
    if(m.type==='init'||m.type==='reset'||m.type==='loadRecipe'){
      if(m.type==='init')options=m;
      playing=false;size=last=0;
      const recipe=m.type==='loadRecipe'?m.recipe:options.recipe;
      const Engine=(recipe?.course??options.course)==='cascade3d'?PbfEngine3D:PbfEngine;
      engine=new Engine({...options,recipe});
      const ticks=engine.recipe.ticks;
      for(let i=0;i<ticks;i++)engine.step();
      previewGranularity=engine.granularity;
      if(engine.tick===0){
        for(const event of engine.recipe.events){
          if(event.tick>0)break;
          if(event.type==='granularity')previewGranularity=event.granularity;
        }
      }
      frame(0);return;
    }
    const tick=engine.tick;
    switch(m.type){
      case 'play':playing=true;last=0;break;
      case 'pause':playing=false;break;
      case 'stepTicks':{
        // count=0 is the animation-frame ping. Explicit manual steps also work while paused.
        const n=m.count||(playing?1:0),start=performance.now();
        for(let i=0;i<n;i++)engine.step();
        if(n)previewGranularity=engine.granularity;
        frame((performance.now()-start)/Math.max(1,n),m.buffers);break;
      }
      case 'setColorMode':
        if(engine instanceof PbfEngine3D)options.colorMode=engine.colorMode=m.colorMode;
        if(!playing)frame(0);
        break;
      case 'setGranularity':{
        const granularity=Math.max(0,Math.min(255,Math.round(m.granularity)));
        queue({tick,type:'granularity',granularity});previewGranularity=granularity;
        if(!playing)frame(0);
        break;
      }
      case 'setGravity':queue({tick,type:'gravity',gravity:m.gravity});break;
      case 'setMaterial':queue({tick,type:'material',material:m.material});break;
      case 'setMeltWave':queue({tick,type:'meltWave',wave:m.wave});break;
      case 'setLedges':queue({tick,type:'ledges',ledges:m.ledges});break;
      case 'pointerEvent':queue({tick,...m.event});break;
      case 'requestStateHash':port.postMessage({type:'hash',hash:engine.computeStateHash()});break;
      case 'requestRecipe':port.postMessage({type:'recipe',recipe:engine.recipe});break;
    }
  }catch(error){playing=false;port.postMessage({type:'error',message:String(error)});}
};
