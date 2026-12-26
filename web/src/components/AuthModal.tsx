'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {X} from 'lucide-react';
import {backend,getSessionUser} from '../lib/backend/browser';

export default function AuthModal({close,authenticated}:{close:()=>void;authenticated:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [signup,setSignup]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{const modal=dialog.current!;modal.showModal();return ()=>modal.close();},[]);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setMessage('');
    const form=new FormData(event.currentTarget),credentials={email:String(form.get('email')),password:String(form.get('password'))};
    try{
      const auth=backend()?.auth;
      if(!auth)throw new Error();
      const result=await (signup?auth.signUp.email(credentials):auth.signIn.email(credentials));
      if(result.error)throw result.error;
      if(await getSessionUser())authenticated();
      else setMessage('Check your email for verification, then sign in.');
    }catch{setMessage('Authentication failed. Check your credentials and try again.');}
    finally{setBusy(false);}
  }
  return <dialog className="auth" ref={dialog} onCancel={close} aria-labelledby="auth-title">
    <div className="row"><h2 id="auth-title">{signup?'Sign Up':'Sign In'}</h2><button onClick={close} aria-label="Close"><X/></button></div>
    <form onSubmit={submit}>
      <label>Email<input required type="email" name="email" autoComplete="email"/></label>
      <label>Password<input required type="password" name="password" autoComplete={signup?'new-password':'current-password'}/></label>
      <button className="primary" disabled={busy}>{signup?'Sign Up':'Sign In'}</button>
      <button type="button" disabled={busy} onClick={()=>{setSignup(!signup);setMessage('');}}>{signup?'Already registered? Sign In':'New here? Sign Up'}</button>
      <p role="status">{message}</p>
    </form>
  </dialog>;
}
