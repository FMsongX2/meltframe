import {Suspense} from 'react';
import GalleryHeader from '../../../components/GalleryHeader';
import MeltViewer from '../../../components/MeltViewer';

async function Replay({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  return <MeltViewer key={id} id={id}/>;
}
export default function Page({params}:{params:Promise<{id:string}>}){
  return <><GalleryHeader/><Suspense fallback={<main>Opening replay…</main>}><Replay params={params}/></Suspense></>;
}
