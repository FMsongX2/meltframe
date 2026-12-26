import {z} from 'zod';
import {getCuratedMelt,getCuratedFamily} from '../../../../lib/backend/curated';
import {cloudMelt,columns} from '../../../../lib/backend/melts';
import {adminBackend,failure,isServerBackendConfigured} from '../../../../lib/backend/server';

export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){
  const {id}=await params,curated=getCuratedMelt(id);
  if(curated)return Response.json({melt:curated,family:getCuratedFamily(id),cloudConnected:isServerBackendConfigured()});
  const missing=()=>failure('Melt not found.',404);
  if(!z.uuid().safeParse(id).success||!isServerBackendConfigured())return missing();
  try{
    const db=adminBackend()!;
    const {data}=await db.from('melts').select(columns).eq('id',id).eq('visibility','public').maybeSingle();
    if(!data)return missing();
    const melt=cloudMelt(data as unknown as Parameters<typeof cloudMelt>[0]);
    const [tree,counts]=await Promise.all([db.rpc('list_remix_family',{p_root_lineage:melt.lineage.split('.')[0]}),db.from('melt_reaction_counts').select('reaction,count').eq('melt_id',id)]);
    for(const row of counts.data??[])melt.reactions[row.reaction as keyof typeof melt.reactions]=row.count;
    const family=tree.data?.map((row:{id:string;parent_id:string|null;lineage:string;title:string})=>({id:row.id,parentId:row.parent_id,title:row.title,lineage:row.lineage,depth:row.lineage.split('.').length-1}))??[melt];
    return Response.json({melt,family,cloudConnected:true});
  }catch{return failure('Cloud replay unavailable.',503);}
}
