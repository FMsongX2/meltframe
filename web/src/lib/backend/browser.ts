'use client';
import {createClient,type BackendClient} from '@aws-amplifygen3/backend-client-js';

let client:BackendClient|undefined;
export function isBackendConfigured(){return Boolean(process.env.AMPLIFY_BACKEND_URL&&process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);}
export function backend():BackendClient|null{
  if(!isBackendConfigured())return null;
  return client??=createClient(process.env.AMPLIFY_BACKEND_URL!,process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!,{auth:{sessionStore:'cookie'}});
}
async function session(){
  try{return (await backend()?.auth.getSession())?.data.session??null;}catch{return null;}
}
export async function getAccessToken(){return (await session())?.access_token??null;}
export async function getSessionUser():Promise<{id:string;email?:string;name?:string}|null>{
  const user=(await session())?.user;
  return user?{id:user.id,email:user.email??undefined,name:user.name??undefined}:null;
}
