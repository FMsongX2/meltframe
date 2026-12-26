import {GetObjectCommand} from '@aws-sdk/client-s3';
import {z} from 'zod';
import {storage} from '../../../../../../lib/backend/assets';
import {adminBackend,failure,isS3Configured} from '../../../../../../lib/backend/server';

// Keep private keys out of public responses and canvas reads on the studio origin.
export async function GET(_:Request,{params}:{params:Promise<{id:string;kind:string}>}){
  const {id,kind}=await params,db=adminBackend();
  const missing=()=>failure('Image not found.',404);
  if(!db||!isS3Configured()||!z.uuid().safeParse(id).success||!['foreground','plate','mask','thumbnail'].includes(kind))return missing();
  try{
    const {data:melt}=await db.from('melts').select('foreground_id,plate_id,mask_id,thumbnail_id').eq('visibility','public').eq('id',id).maybeSingle();
    const assetId=melt?.[`${kind}_id` as keyof typeof melt];
    if(!assetId)return missing();
    const {data}=await db.from('assets').select('object_key,mime_type').eq('id',assetId).eq('kind',kind).eq('status','ready').maybeSingle();
    if(!data)return missing();
    const {Body}=await storage().send(new GetObjectCommand({Bucket:process.env.BUCKET_NAME,Key:data.object_key}));
    if(!Body)return missing();
    return new Response(Body.transformToWebStream(),{headers:{'Content-Type':data.mime_type,'X-Content-Type-Options':'nosniff'}});
  }catch{return failure('Image unavailable.',503);}
}
