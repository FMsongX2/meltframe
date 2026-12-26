import {GetObjectCommand,HeadObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {assetOwner,imageType,maxBytes} from '../../../../lib/backend/assets';
import {failure} from '../../../../lib/backend/server';

export async function POST(request:Request){
  const owner=await assetOwner(request);
  if(owner instanceof Response)return owner;
  const parsed=z.strictObject({assetId:z.uuid()}).safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return failure('Invalid asset ID.',400);
  const {db,userId,Bucket,s3}=owner,{assetId}=parsed.data;
  try{
    const {data:asset}=await db.from('assets').select('kind,object_key,mime_type,byte_size,width,height').eq('id',assetId).eq('owner_id',userId).eq('status','pending').maybeSingle();
    if(!asset)return failure('Pending asset not found.',404);
    const object={Bucket,Key:asset.object_key};
    const head=await s3.send(new HeadObjectCommand(object));
    const size=head.ContentLength;
    if(!size||size<3||size>maxBytes||size!==Number(asset.byte_size)||head.ContentType!==asset.mime_type)return failure('Upload metadata mismatch.',400);
    const {Body}=await s3.send(new GetObjectCommand({...object,Range:`bytes=0-${size-1}`,IfMatch:head.ETag}));
    if(!Body)return failure('Missing upload.',400);
    const payload=await Body.transformToByteArray();
    const bytes=Buffer.from(payload.buffer,payload.byteOffset,payload.byteLength);
    if(bytes.length!==size||imageType(bytes)!==asset.mime_type)return failure('Invalid image content.',400);
    const sha256=createHash('sha256').update(bytes).digest('hex');
    // Never serve the staging key: the signed PUT may still be valid.
    const Key=`ready/${userId}/${assetId}/${sha256}`;
    await s3.send(new PutObjectCommand({Bucket,Key,Body:bytes,ContentType:asset.mime_type}));
    const {data}=await db.from('assets').update({status:'ready',object_key:Key,sha256:`\\x${sha256}`}).eq('id',assetId).eq('owner_id',userId).eq('status','pending').select('id').maybeSingle();
    if(!data)return failure('Asset could not be finalized.',409);
    return Response.json({assetId,kind:asset.kind,width:asset.width,height:asset.height,mimeType:asset.mime_type,byteSize:size,sha256,status:'ready'});
  }catch{return failure('Upload verification unavailable.',503);}
}
