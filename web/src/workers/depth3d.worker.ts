import type {DepthWorkerMessage} from '../lib/prep/depth3d';

const size=518,area=size*size;
const base='https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/';
const port=self as unknown as {postMessage(message:DepthWorkerMessage,transfer?:Transferable[]):void};

async function model(url:string,signal:AbortSignal){
  let cache:Cache|undefined;
  try{
    cache=await caches.open('meltframe-depth-v1');
    const hit=await cache.match(url);
    if(hit)return await hit.arrayBuffer();
  }catch{ /* Private browsing may disable storage. */ }
  const response=await fetch(url,{signal});
  if(!response.ok)throw new Error(`Model download failed (${response.status})`);
  const bytes=await response.arrayBuffer();
  try{await cache?.put(url,new Response(bytes));}catch{ /* Storage quota is optional. */ }
  return bytes;
}

function preprocess(rgba:Uint8ClampedArray,width:number,height:number){
  const pixels=new Float32Array(3*area),mean=[.485,.456,.406],std=[.229,.224,.225],background=[103,99,95];
  for(let y=0;y<size;y++){
    const row=Math.floor((y+.5)*height/size)*width;
    for(let x=0;x<size;x++){
      const i=4*(row+Math.floor((x+.5)*width/size)),alpha=rgba[i+3]/255;
      for(let c=0;c<3;c++){
        const value=alpha*rgba[i+c]+(1-alpha)*background[c];
        pixels[c*area+y*size+x]=(value/255-mean[c])/std[c];
      }
    }
  }
  return pixels;
}

function resize(values:Float32Array,w:number,h:number,width:number,height:number){
  if(!w||!h||values.length!==w*h)throw new Error('Invalid depth dimensions');
  const depth=new Float32Array(width*height);
  for(let y=0;y<height;y++){
    const v=Math.max(0,(y+.5)*h/height-.5),top=Math.floor(v),bottom=Math.min(h-1,top+1),fy=v-top;
    for(let x=0;x<width;x++){
      const u=Math.max(0,(x+.5)*w/width-.5),left=Math.floor(u),right=Math.min(w-1,left+1),fx=u-left;
      const a=values[top*w+left]*(1-fx)+values[top*w+right]*fx;
      const b=values[bottom*w+left]*(1-fx)+values[bottom*w+right]*fx;
      const value=a*(1-fy)+b*fy;
      if(!Number.isFinite(value))throw new Error('Invalid depth output');
      depth[y*width+x]=value;
    }
  }
  return depth;
}

self.onmessage=async({data:{rgba,width,height}}:MessageEvent<{rgba:Uint8ClampedArray;width:number;height:number}>)=>{
  const controller=new AbortController(),{signal}=controller;
  function fallback(reason:string){
    if(signal.aborted)return;
    controller.abort();port.postMessage({type:'fallback',reason});
  }
  const timer=setTimeout(()=>fallback('Depth inference timed out'),15000);
  const progress=(stage:string,pct:number)=>port.postMessage({type:'progress',stage,pct});
  try{
    progress('Starting Depth Anything V2',20);
    const ort=await import('onnxruntime-web');
    ort.env.wasm.wasmPaths='/ort/';ort.env.wasm.numThreads=1;
    const input=new ort.Tensor('float32',preprocess(rgba,width,height),[1,3,size,size]);
    const gpu=typeof navigator!=='undefined'&&'gpu' in navigator;
    for(const provider of gpu?['webgpu','wasm']:['wasm']){
      signal.throwIfAborted();
      const accelerated=provider==='webgpu',start=accelerated?25:gpu?55:30;
      try{
        progress(accelerated?'Loading WebGPU model':'Loading WASM model',start);
        const bytes=await model(base+(accelerated?'model_q4f16.onnx':'model_quantized.onnx'),signal);
        signal.throwIfAborted();
        progress('Preparing depth session',start+10);
        const session=await ort.InferenceSession.create(bytes,{executionProviders:[provider]});
        signal.throwIfAborted();
        progress('Estimating depth',start+20);
        const outputs=await session.run({[session.inputNames[0]]:input});
        const {data,dims}=outputs[session.outputNames[0]];
        if(!(data instanceof Float32Array))throw new Error('Unexpected depth tensor');
        const depth=resize(data,dims[dims.length-1],dims[dims.length-2],width,height);
        signal.throwIfAborted();
        port.postMessage({type:'depth',depth,source:'neural-depth'},[depth.buffer]);
        return;
      }catch(error){if(!accelerated)throw error;}
    }
  }catch(error){fallback(String(error));}
  finally{clearTimeout(timer);}
};
