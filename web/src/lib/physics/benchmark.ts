import {fromFloat} from './fixed';
import {materialIds} from './materials';
import {PbfEngine} from './pbf';
import {decodeRecipe,encodeRecipe} from './recipe';
import type {DemoMeta,MaterialId} from './types';

export const particleTiers=[2000,4000,6000,8500,12000] as const;
const width=160,height=120,seed=0x5eed;
function fixture(){
  const rgba=new Uint8ClampedArray(width*height*4);
  let area=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(x-80)/53,v=(y-43)/32;
    if(u*u+v*v>1)continue;
    const p=4*(y*width+x);
    rgba[p]=128+125*u;rgba[p+1]=128+125*v;rgba[p+2]=250-220*u*u;rgba[p+3]=255;area++;
  }
  const meta:DemoMeta={id:'benchmark',title:'Gradient ellipse',width,height,defaultMaterial:'water',
    lightDirection:[-.48,-.72,.5],foregroundCoverage:area/(width*height),assets:{photo:'',plate:'',foreground:'',mask:''},
    ledges:[{points:[[0,.8],[1,.8]],oneWay:true,friction:.42,restitution:.04}]};
  return {rgba,meta,seed};
}
function melting(material:MaterialId,particleCount=400,duration=60){
  const engine=new PbfEngine({...fixture(),material,particleCount});
  engine.queueEvent({type:'meltWave',tick:0,wave:{active:true,duration}});
  return engine;
}
function finite(e:PbfEngine,i:number){
  return Number.isFinite(e.x[i])&&Number.isFinite(e.y[i])&&Number.isFinite(e.vx[i])&&Number.isFinite(e.vy[i]);
}
function escaped(e:PbfEngine,i:number){
  return e.x[i]<0||e.x[i]>fromFloat(e.worldW)||e.y[i]<0||e.y[i]>fromFloat(e.worldH);
}
export function runConservationSuite(particleCount=400){
  return materialIds.map(material=>{
    const e=melting(material,particleCount),colors=e.rgba.slice();
    let nanOrOutOfBounds=0,wallEscapes=0,minParticles=particleCount,minPigments=particleCount;
    for(let tick=0;tick<240;tick++){
      e.step();
      let particles=0,pigments=0;
      for(let i=0;i<e.count;i++){
        if(e.particleId[i]===i)particles++;
        if(e.rgba[i]===colors[i])pigments++;
        const outside=escaped(e,i);
        if(outside)wallEscapes++;
        if(outside||!finite(e,i))nanOrOutOfBounds++;
      }
      minParticles=Math.min(minParticles,particles);minPigments=Math.min(minPigments,pigments);
    }
    return {material,particleCount,ticks:e.tick,particleConservationPct:100*minParticles/particleCount,
      pigmentConservationPct:100*minPigments/particleCount,nanOrOutOfBounds,wallEscapes};
  });
}
export function runLedgeStressTest(){
  const e=melting('water'),shelf=fromFloat(e.worldH*e.recipe.ledges[0].points[0][1]);
  let ledgeTunnelingCount=0,extremeNanCount=0,wallEscapes=0,shelfContacts=0;
  for(let tick=0;tick<240;tick++){
    const sign=tick%120<60?1:-1,spot={tick,x:32768,y:32768,radius:1024};
    e.queueEvent({tick,type:'gravity',gravity:[-3200*sign,3200*sign]});
    e.queueEvent({...spot,type:'torch',heat:65535});
    e.queueEvent({...spot,type:'stir',dx:-32000*sign,dy:26000*sign});
    e.step();
    for(let i=0;i<e.count;i++){
      if(!finite(e,i))extremeNanCount++;
      if(escaped(e,i))wallEscapes++;
      if(e.y[i]>shelf)ledgeTunnelingCount++;
      if(e.y[i]===shelf-2)shelfContacts++;
    }
  }
  return {ledgeTunnelingCount,extremeNanCount,wallEscapes,shelfContacts};
}
export function runDeterminismCheck(){
  const original=melting('honey');
  for(let i=0;i<80;i++){
    const spot={tick:i*3,x:18000+i*977%30000,y:16000+Math.min(34000,i*650),radius:170};
    original.queueEvent(i%2?{...spot,type:'stir',dx:i%4===1?220:-220,dy:-90}:{...spot,type:'torch',heat:52000});
  }
  original.recipe.ticks=240;
  const bytes=encodeRecipe(original.recipe),recipeBytes=bytes.byteLength;
  const replay=new PbfEngine({...fixture(),recipe:decodeRecipe(bytes)});
  const checkpoints=[60,120,240].map(tick=>{
    while(original.tick<tick){original.step();replay.step();}
    return {tick,original:original.computeStateHash(),replay:replay.computeStateHash()};
  });
  return {recipeBytes,compressionRatioVs25Mb:25_000_000/recipeBytes,checkpoints,
    allMatched:checkpoints.every(c=>c.original===c.replay)};
}
export function runScalingPoint(particleCount:number,ticks=24){
  const e=melting('water',particleCount,12);
  for(let i=0;i<4;i++)e.step();
  const start=performance.now();
  for(let i=0;i<ticks;i++)e.step();
  const avgMsPerTick=(performance.now()-start)/ticks;
  return {particleCount,ticks,avgMsPerTick,estimatedFps:Math.min(120,1000/Math.max(.1,avgMsPerTick)),meltedRatio:e.meltedRatio};
}
export function runCoreBenchmark(){
  return {conservation:runConservationSuite(),stress:runLedgeStressTest(),determinism:runDeterminismCheck()};
}
export type BenchmarkReport=ReturnType<typeof runCoreBenchmark>&{scaling:ReturnType<typeof runScalingPoint>[]};
export type BenchmarkProgress={status:string;report:Partial<BenchmarkReport>}|{status:'Complete';report:BenchmarkReport;complete:true};
