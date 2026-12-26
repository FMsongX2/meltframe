import {buildSculptedMeshFromDepth,estimatePhotometricDepth} from '../physics/inflate3d';
import type {Mesh3DData} from '../physics/types';

export type DepthStageProgress={stage:string;pct:number};
export type DepthWorkerMessage=({type:'progress'}&DepthStageProgress)|{type:'depth';depth:Float32Array;source:'neural-depth'}|{type:'fallback';reason:string};

function neuralDepth(rgba:Uint8ClampedArray,width:number,height:number,onProgress?:(p:DepthStageProgress)=>void,signal?:AbortSignal){
  return new Promise<Float32Array|undefined>(resolve=>{
    if(typeof Worker==='undefined'||signal?.aborted){resolve(undefined);return;}
    let worker:Worker|undefined;
    function stop(depth?:Float32Array){
      clearTimeout(timer);signal?.removeEventListener('abort',cancel);worker?.terminate();resolve(depth);
    }
    const cancel=()=>stop(),timer=setTimeout(cancel,16000);
    try{
      worker=new Worker(new URL('../../workers/depth3d.worker.ts',import.meta.url),{type:'module'});
      signal?.addEventListener('abort',cancel);
      worker.onerror=e=>{e.preventDefault();cancel();};
      worker.onmessageerror=cancel;
      worker.onmessage=({data}:MessageEvent<DepthWorkerMessage>)=>{
        if(data.type==='progress')onProgress?.({stage:data.stage,pct:data.pct});
        else stop(data.type==='depth'?data.depth:undefined);
      };
      const copy=new Uint8ClampedArray(rgba);
      worker.postMessage({rgba:copy,width,height},[copy.buffer]);
    }catch{cancel();}
  });
}

export async function reconstructPhotoToMesh3D(rgba:Uint8ClampedArray,width:number,height:number,onProgress?:(p:DepthStageProgress)=>void,signal?:AbortSignal):Promise<Mesh3DData>{
  onProgress?.({stage:'Foreground cutout ready',pct:10});
  const depth=await neuralDepth(rgba,width,height,onProgress,signal);
  signal?.throwIfAborted();
  onProgress?.({stage:depth?'Sculpting 3D atoms…':'Using instant local 3D sculpt…',pct:90});
  // Give the status bar a paint before the synchronous mesh pass.
  if(onProgress&&typeof requestAnimationFrame==='function')await new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
  signal?.throwIfAborted();
  return buildSculptedMeshFromDepth(rgba,depth??estimatePhotometricDepth(rgba,width,height),width,height,3,depth?'neural-depth':'photometric-3d');
}
