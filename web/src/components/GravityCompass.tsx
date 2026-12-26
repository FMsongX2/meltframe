import {ArrowUp} from 'lucide-react';
import {useState,type PointerEvent} from 'react';
import type {Point} from '../lib/physics/types';

export default function GravityCompass({change}:{change:(g:Point)=>void}){
  const [degrees,set]=useState(180);
  function tilt(angle:number){
    const d=(Math.round(angle)+360)%360,r=d*Math.PI/180;set(d);
    change([Math.round(980*Math.sin(r)),Math.round(-980*Math.cos(r))]);
  }
  function drag(e:PointerEvent<HTMLButtonElement>){
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
    const box=e.currentTarget.getBoundingClientRect();
    tilt(Math.atan2(e.clientX-box.left-box.width/2,box.top+box.height/2-e.clientY)*180/Math.PI);
  }
  return <div className="row gravity"><div><h3>Gravity</h3><span>{degrees}° · 980 px/s²</span></div>
    <button aria-label="Gravity direction" role="slider" aria-valuemin={0} aria-valuemax={359} aria-valuenow={degrees}
      onKeyDown={e=>{if(e.key.startsWith('Arrow')){e.preventDefault();tilt(degrees+(['ArrowUp','ArrowRight'].includes(e.key)?5:-5));}}}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag(e);}} onPointerMove={drag}>
      <ArrowUp style={{transform:`rotate(${degrees}deg)`}}/></button></div>;
}
