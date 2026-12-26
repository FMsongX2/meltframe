import {PutObjectCommand} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {assetOwner,uploadSchema} from '../../../../lib/backend/assets';
import {consumeServerQuota,failure} from '../../../../lib/backend/server';

export async function POST(request:Request){
  const owner=await assetOwner(request);
  if(owner instanceof Response)return owner;
  const parsed=uploadSchema.safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return failure('Invalid upload metadata.',400);
  const {userId,db,Bucket,s3}=owner;
  if(!(await consumeServerQuota(userId,'upload',40,86400)).allowed)return failure('Daily upload limit reached.',429);
  const {kind,mimeType,byteSize,width,height}=parsed.data;
  const Key=`staging/${userId}/${crypto.randomUUID()}.${mimeType.split('/')[1]}`;
  try{
    const uploadUrl=await getSignedUrl(s3,new PutObjectCommand({Bucket,Key,ContentType:mimeType,ContentLength:byteSize}),{expiresIn:300,signableHeaders:new Set(['content-type'])});
    const {data,error}=await db.from('assets').insert({owner_id:userId,kind,object_key:Key,mime_type:mimeType,byte_size:byteSize,width,height,status:'pending'}).select('id').single();
    if(error||!data)return failure('Could not reserve upload.',503);
    return Response.json({assetId:data.id,uploadUrl,expiresIn:300});
  }catch{return failure('Upload unavailable.',503);}
}
