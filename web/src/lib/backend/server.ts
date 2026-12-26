import 'server-only';
import {createClient,type BackendClient} from '@aws-amplifygen3/backend-client-js';
import {fromNodeProviderChain} from '@aws-sdk/credential-providers';

export const isServerBackendConfigured=()=>Boolean(process.env.AMPLIFY_BACKEND_URL&&process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);
export const isS3Configured=()=>Boolean(process.env.BUCKET_NAME);
export const isBedrockConfigured=()=>Boolean(process.env.BEDROCK_MODEL_ID);
let admin:BackendClient|undefined;
export function adminBackend():BackendClient|null{
  if(!isServerBackendConfigured())return null;
  return admin??=createClient(process.env.AMPLIFY_BACKEND_URL!,{awsCredentialsProvider:fromNodeProviderChain()});
}
export async function verifiedUserId(authorization:string|null):Promise<string|null>{
  const token=authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token||!isServerBackendConfigured())return null;
  try{
    const client=createClient(process.env.AMPLIFY_BACKEND_URL!,process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!,{webTokenProvider:()=>token});
    const {data,error}=await client.rpc('whoami');
    return !error&&typeof data==='string'&&data?data:null;
  }catch{return null;}
}
const counters=new Map<string,{start:number;used:number}>();
export async function consumeServerQuota(principal:string,operation:string,limit:number,windowSeconds:number):Promise<{allowed:boolean;used:number}>{
  try{
    const result=await adminBackend()?.rpc('consume_quota',{p_principal:principal,p_operation:operation,p_limit:limit,p_window:`${windowSeconds} seconds`});
    if(result?.data?.[0])return result.data[0];
  }catch{/* Use the process-local window while the database is unreachable. */}
  const key=`${operation}:${principal}`,start=Math.floor(Date.now()/(windowSeconds*1000));
  let entry=counters.get(key);
  if(entry?.start!==start){
    if(counters.size>=4096)counters.delete(counters.keys().next().value!);
    entry={start,used:0};counters.set(key,entry);
  }
  const allowed=entry.used<limit;
  if(allowed)entry.used++;
  return {allowed,used:entry.used};
}
export const failure=(error:string,status:number)=>Response.json({error},{status});
