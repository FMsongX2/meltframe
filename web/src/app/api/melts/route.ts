import {CURATED_MELTS,formatLtreeLabel,parseRecipe,type MeltDetail} from '../../../lib/backend/curated';
import {cloudMelt,columns,publishSchema} from '../../../lib/backend/melts';
import {adminBackend,failure,isServerBackendConfigured,verifiedUserId} from '../../../lib/backend/server';
import {encodeRecipe} from '../../../lib/physics/recipe';

export async function GET(request:Request){
  const material=new URL(request.url).searchParams.get('material');
  let cloud:MeltDetail[]=[],cloudConnected=false;
  try{
    const db=adminBackend();
    if(db){
      const query=db.from('melts').select(columns).eq('visibility','public').order('published_at',{ascending:false}).limit(50);
      const {data}=await (material?query.eq('material',material):query);
      if(data){cloud=data.map(row=>cloudMelt(row as unknown as Parameters<typeof cloudMelt>[0]));cloudConnected=true;}
    }
  }catch{/* Curated recipes are available independently of Aurora. */}
  const melts=[...cloud,...CURATED_MELTS].filter(m=>!material||m.material===material);
  return Response.json({melts,cloudConnected});
}
export async function POST(request:Request){
  if(!isServerBackendConfigured())return failure('Cloud backend is not configured.',503);
  const owner=await verifiedUserId(request.headers.get('authorization'));
  if(!owner)return failure('Sign in required.',401);
  const parsed=publishSchema.safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return failure('Invalid melt metadata.',400);
  const {title,visibility,allowRemix,parentId,foregroundId,maskId,plateId,thumbnailId,recipeBase64,finalStateHash}=parsed.data;
  let recipe,bytes;
  try{recipe=parseRecipe(recipeBase64);bytes=Buffer.from(encodeRecipe(recipe));}
  catch{return failure('Invalid binary recipe.',400);}
  if(parsed.data.course&&parsed.data.course!==recipe.course)return failure('Recipe course mismatch.',400);
  if(bytes.length>65536)return failure('Recipe exceeds 65536 bytes.',400);
  const db=adminBackend()!,id=crypto.randomUUID();
  let lineage=formatLtreeLabel(id);
  try{
    const required=new Map([[foregroundId,'foreground'],[maskId,'mask'],[plateId,'plate']]);
    if(thumbnailId)required.set(thumbnailId,'thumbnail');
    const {data:assets}=await db.from('assets').select('id,kind,width,height').in('id',[...required.keys()]).eq('owner_id',owner).eq('status','ready');
    if(assets?.length!==(thumbnailId?4:3)||assets.some(a=>required.get(a.id)!==a.kind))return failure('Ready assets required.',400);
    const foreground=assets.find(a=>a.kind==='foreground')!;
    if(assets.some(a=>a.kind!=='thumbnail'&&(a.width!==foreground.width||a.height!==foreground.height)))return failure('Asset dimensions must match.',400);
    if(parentId){
      const {data:parent}=await db.from('melts').select('lineage').eq('id',parentId).eq('visibility','public').eq('allow_remix',true).maybeSingle();
      if(!parent)return failure('Remix not permitted.',403);
      lineage=`${parent.lineage}.${lineage}`;
    }
    const {error}=await db.from('melts').insert({id,owner_id:owner,parent_id:parentId,lineage,title,visibility,allow_remix:allowRemix,foreground_id:foregroundId,mask_id:maskId,plate_id:plateId,thumbnail_id:thumbnailId,
      engine_version:recipe.engine,course:recipe.course??'shelf',material:recipe.material,recipe:`\\x${bytes.toString('hex')}`,final_state_hash:`\\x${finalStateHash}`,published_at:visibility==='public'?new Date().toISOString():null});
    if(error)return failure('Could not publish melt.',503);
    return Response.json({id,lineage,url:`/m/${id}`});
  }catch{return failure('Publishing unavailable.',503);}
}
