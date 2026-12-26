import {consumeServerQuota,failure} from '../../../lib/backend/server';

const fallback=()=>Response.json({available:false,fallback:'browser-neural-depth'});
const limit=1_500_000;

export async function POST(request:Request){
  const url=process.env.IMAGE_TO_3D_URL;
  if(!url)return fallback();
  const tooLarge=()=>failure('Image payload exceeds 1.5 MB.',413);
  if(Number(request.headers.get('content-length'))>limit)return tooLarge();
  const reader=request.body?.getReader(),decoder=new TextDecoder();
  let body='',length=0,imageDataUrl:unknown;
  try{
    while(reader){
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.byteLength;
      if(length>limit){void reader.cancel();return tooLarge();}
      body+=decoder.decode(value,{stream:true});
    }
    imageDataUrl=JSON.parse(body+decoder.decode()).imageDataUrl;
  }catch{return failure('Invalid JSON.',400);}
  if(typeof imageDataUrl!=='string'||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(imageDataUrl))return failure('Invalid image.',400);
  const ip=request.headers.get('x-forwarded-for')?.split(',')[0].trim()||request.headers.get('x-real-ip')||'local';
  if(!(await consumeServerQuota(ip,'reconstruct3d',5,3600)).allowed)return failure('Hourly reconstruction limit reached.',429);
  try{
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({imageDataUrl}),signal:AbortSignal.timeout(12000)});
    if(!response.ok)return fallback();
    if(response.headers.get('content-type')?.includes('model/gltf-binary'))return new Response(await response.arrayBuffer(),{headers:{'Content-Type':'model/gltf-binary'}});
    return Response.json(await response.json());
  }catch{return fallback();}
}
