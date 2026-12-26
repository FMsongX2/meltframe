import {sha256HexSync} from './fixed';
import {materialIds} from './materials';
import {courseIds} from './courses';
import type {Ledge,MeltRecipe,Point,RecipeEvent,Wave} from './types';

export function quantizeLedges(ledges:Ledge[]):Ledge[]{
  return ledges.map(l=>({...l,friction:Math.round(l.friction*255)/255,restitution:Math.round(l.restitution*255)/255,
    points:l.points.map(([x,y])=>[Math.round(x*65535)/65535,Math.round(y*65535)/65535])}));
}
export function insertEvent(events:RecipeEvent[],next:number,event:RecipeEvent){
  let i=events.length;
  while(i>next&&events[i-1].tick>event.tick)i--;
  if(event.type==='granularity'){
    for(let j=i-1;j>=next&&events[j].tick===event.tick;j--){
      if(events[j].type==='granularity'){events[j]=event;return;}
    }
  }
  events.splice(i,0,event);
}
export function encodeRecipe(r:MeltRecipe){
  const course=courseIds.indexOf(r.course??'shelf');
  const out:number[]=[77,70,82,49,course?2:1,1];
  function put(v:number,n=1,signed=false){
    const limit=2**(8*n);
    if(!Number.isInteger(v)||v< (signed?-limit/2:0)||v>=(signed?limit/2:limit))throw new RangeError('Invalid recipe field');
    for(let i=0;i<n;i++)out.push((v>>>(8*i))&255);
  }
  if(course)put(course);
  const u16=(v:number)=>put(v,2), i16=(v:number)=>put(v,2,true);
  function wave(w:Wave){put(+w.active);u16(w.duration);}
  function ledges(ls:Ledge[]){
    put(ls.length);
    for(const l of ls){put(l.points.length);for(const [x,y] of l.points){u16(Math.round(x*65535));u16(Math.round(y*65535));}
      put(Math.round(l.friction*255));put(Math.round(l.restitution*255));put(+l.oneWay);}
  }
  put(r.seed,4);u16(r.particleCount);put(r.ticks,4);put(materialIds.indexOf(r.material));i16(r.gravity[0]);i16(r.gravity[1]);wave(r.wave);
  for(const c of r.lightDirection)put(Math.round(c*127),1,true);
  ledges(r.ledges);const slug=new TextEncoder().encode(r.scene);put(slug.length);out.push(...slug);
  put(r.events.length,4);let last=0;
  for(const e of r.events){
    let gap=e.tick-last;last=e.tick;
    if(gap<0||gap>0xffffffff)throw new Error('Unordered events');
    while(gap>=128){put((gap&127)|128);gap>>>=7;}put(gap);
    switch(e.type){
      case 'torch':case 'stir':
        if(e.view&&r.course==='cascade3d'){put(e.type==='torch'?6:7);i16(e.view[0]);i16(e.view[1]);u16(e.view[2]);}
        else put(e.type==='torch'?0:1);
        u16(e.x);u16(e.y);u16(e.radius);
        if(e.type==='torch')u16(e.heat);else{i16(e.dx);i16(e.dy);}break;
      case 'gravity':put(2);i16(e.gravity[0]);i16(e.gravity[1]);break;
      case 'material':put(3);put(materialIds.indexOf(e.material));break;
      case 'meltWave':put(4);wave(e.wave);break;
      case 'ledges':put(5);ledges(e.ledges);break;
      case 'granularity':put(8);put(e.granularity);break;
    }
  }
  return Uint8Array.from(out);
}
export function decodeRecipe(bytes:Uint8Array):MeltRecipe{
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);let p=0;
  const byte=()=>v.getUint8(p++),u16=()=>v.getUint16((p+=2)-2,true),i16=()=>v.getInt16((p+=2)-2,true),u32=()=>v.getUint32((p+=4)-4,true);
  const magic=u32(),version=byte();
  if(magic!==0x3152464d||(version!==1&&version!==2)||byte()!==1)throw new Error('Unsupported recipe');
  const course=courseIds[version===2?byte():0];
  if(!course)throw new Error('Invalid course');
  function material(){const m=materialIds[byte()];if(!m)throw new Error('Invalid material');return m;}
  function wave(){return {active:!!byte(),duration:u16()};}
  function ledges(){return Array.from({length:byte()},()=>({points:Array.from({length:byte()},():Point=>[u16()/65535,u16()/65535]),friction:byte()/255,restitution:byte()/255,oneWay:!!byte()}));}
  const light=()=>v.getInt8(p++)/127;
  const r:MeltRecipe={version,course,engine:'pbf-q16-v1',seed:u32(),particleCount:u16(),ticks:u32(),material:material(),gravity:[i16(),i16()],wave:wave(),lightDirection:[light(),light(),light()],ledges:ledges(),scene:'',events:[]};
  const len=byte();r.scene=new TextDecoder('utf8',{fatal:true}).decode(bytes.subarray(p,p+len));p+=len;
  let tick=0;
  for(let n=u32();n>0;n--){
    let shift=0,b;
    do{if(shift>28)throw new Error('Invalid delta');b=byte();tick+=(b&127)*2**shift;shift+=7;}while(b&128);
    const type=byte();let event:RecipeEvent;
    switch(type){
      case 0:case 1:case 6:case 7:{
        if(type>=6&&course!=='cascade3d')throw new Error('Invalid orbit gesture');
        const view:[number,number,number]|undefined=type>=6?[i16(),i16(),u16()]:undefined;
        const x=u16(),y=u16(),radius=u16();
        event=type%2?{tick,type:'stir',x,y,radius,dx:i16(),dy:i16()}:{tick,type:'torch',x,y,radius,heat:u16()};
        if(view)event.view=view;
        break;
      }
      case 2:event={tick,type:'gravity',gravity:[i16(),i16()]};break;
      case 3:event={tick,type:'material',material:material()};break;
      case 4:event={tick,type:'meltWave',wave:wave()};break;
      case 5:event={tick,type:'ledges',ledges:ledges()};break;
      case 8:event={tick,type:'granularity',granularity:byte()};break;
      default:throw new Error('Unknown event');
    }
    r.events.push(event);
  }
  if(p!==bytes.length)throw new Error('Trailing bytes');return r;
}
export const recipeHashHex=(recipe:MeltRecipe)=>sha256HexSync(encodeRecipe(recipe));
export function recipeToBase64Url(recipe:MeltRecipe){
  let s='';for(const b of encodeRecipe(recipe))s+=String.fromCharCode(b);
  return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export const recipeFromBase64Url=(s:string)=>decodeRecipe(Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)));
