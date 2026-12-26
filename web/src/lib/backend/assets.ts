import 'server-only';
import {S3Client} from '@aws-sdk/client-s3';
import {z} from 'zod';
import {adminBackend,failure,isS3Configured,isServerBackendConfigured,verifiedUserId} from './server';

export const maxBytes=5_242_880;
const dimension=z.int().min(1).max(2048);
export const uploadSchema=z.strictObject({kind:z.enum(['foreground','mask','plate','thumbnail']),mimeType:z.enum(['image/png','image/webp','image/jpeg']),byteSize:z.int().min(1).max(maxBytes),width:dimension,height:dimension});
export function imageType(bytes:Buffer){
  if(bytes.readUIntBE(0,3)===0xffd8ff)return 'image/jpeg';
  if(bytes.toString('hex',0,8)==='89504e470d0a1a0a')return 'image/png';
  if(bytes.toString('latin1',0,4)==='RIFF'&&bytes.toString('latin1',8,12)==='WEBP')return 'image/webp';
}
let client:S3Client|undefined;
export const storage=()=>client??=new S3Client({region:process.env.BUCKET_REGION??process.env.AWS_REGION??'us-east-1',requestChecksumCalculation:'WHEN_REQUIRED'});
export async function assetOwner(request:Request){
  if(!isS3Configured()||!isServerBackendConfigured())return failure('Cloud storage is not configured.',503);
  const userId=await verifiedUserId(request.headers.get('authorization'));
  if(!userId)return failure('Sign in required.',401);
  return {userId,db:adminBackend()!,Bucket:process.env.BUCKET_NAME!,s3:storage()};
}
