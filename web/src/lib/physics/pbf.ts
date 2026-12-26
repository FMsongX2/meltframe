import {clampInt,fromFloat,PCG32,SCALE,sha256HexSync} from './fixed';
import {materialIds,materials} from './materials';
import {insertEvent,quantizeLedges} from './recipe';
import {LedgeField} from './sdf';
import {computeCoursePlacement,courseIds,getCourseSpec} from './courses';
import {CourseContacts} from './course-contacts';
import type {CourseId,AudioTelemetry} from './types';
import type {EngineOptions,MaterialId,MeltRecipe,Point,RecipeEvent,RGB,Wave} from './types';

const Q=4096, MAX=65535, STRIDE=36;
export const MASK_W=128,MASK_H=96;
// Dimensionless kernels in Q12. Spiky stores gradient magnitude divided by radius.
// Index Q is the zero-weight sentinel for candidates that leave the kernel.
const poly=new Int32Array(Q+1),spiky=new Int32Array(Q),corr=new Int32Array(Q+1);
for(let i=0;i<Q;i++){
  const r=Math.sqrt(Math.max(1,i)/Q);
  poly[i]=Math.round(Q*(1-i/Q)**3);spiky[i]=Math.round(Q*(1-r)**2/r);
  corr[i]=Math.round(Q*(1-i/Q)**12);
}
const mix=(v:number)=>{v=Math.imul(v^(v>>>16),0x7feb352d);v=Math.imul(v^(v>>>15),0x846ca68b);return (v^(v>>>16))>>>0;};

// Parabolic sine approximation, one turn per 65536 units, independent of libm.
function column(angle:number){
  const t=angle&32767;
  return Math.trunc(t*(32768-t)/65536)*(angle&32768?-1:1);
}

export class PbfEngine {
  readonly count:number;readonly worldW:number;readonly worldH:number;readonly h:number;
  readonly recipe:MeltRecipe;
  x:Int32Array;y:Int32Array;px:Int32Array;py:Int32Array;vx:Int32Array;vy:Int32Array;restX:Int32Array;restY:Int32Array;
  temperature:Uint16Array;phase:Uint16Array;sourceU:Uint16Array;sourceV:Uint16Array;
  lambda:Int32Array;dx:Int32Array;dy:Int32Array;rgba:Uint32Array;particleId:Uint32Array;
  cellCounts:Uint32Array;cellOffsets:Uint32Array;cellCursor:Uint32Array;sortedIds:Uint32Array;
  private columns:number;private rows:number;private cell:Int32Array;
  private ids:Uint32Array;private gx:Int32Array;private gy:Int32Array;private kernel:Uint16Array;private degree:Uint8Array;
  private density:Int32Array;private heat:Int32Array;private front:Int32Array;
  private maskCell:Uint32Array;private maskOwner=new Int32Array(MASK_W*MASK_H);
  private maskSum=new Uint32Array(MASK_W*MASK_H);private maskCount=new Uint32Array(MASK_W*MASK_H);
  private field:LedgeField;private wave:Wave;private start=0;private gravity:Point;private nextEvent=0;
  tick=0;rho0=Q;material:MaterialId;activeFluidCount=0;meltedRatio=0;
  readonly course:CourseId;
  private readonly contacts?:CourseContacts;
  private readonly fixedLedges;
  wheelAngle=0;wheelOmega=0;
  readonly audio:AudioTelemetry={pegHits:0,wheelHits:0,ledgeHits:0,impactEnergy:0,meanSpeed:0,totalImpacts:0,wheelAngle:0};
  get totalImpacts(){return this.audio.totalImpacts;}
  granularity=0;
  constructor({rgba,meta,particleCount=8500,material=meta.defaultMaterial,seed=42,recipe,course='shelf',granularity=0}:EngineOptions){
    const {width,height}=meta;
    this.course=course=recipe?.course??course;
    const spec=getCourseSpec(course,width,height,meta.ledges),vertical=course!=='shelf';
    const worldScale=1024/Math.max(spec.width,spec.height);
    const box=computeCoursePlacement(width,height,course);
    const scale=vertical?box.dw*spec.width*worldScale/width:worldScale;
    if(width<1||height<1||rgba.length!==width*height*4)throw new Error('Invalid foreground');
    this.worldW=spec.width*worldScale;this.worldH=spec.height*worldScale;
    this.fixedLedges=vertical?[...spec.grates,...spec.ledges]:[];
    const n=this.count=recipe?.particleCount??particleCount;
    if(!Number.isInteger(n)||n<1||n>65535)throw new Error('Invalid particle count');
    this.recipe=recipe?{...recipe,course,events:recipe.events.slice()}:{version:vertical?2:1,course,engine:'pbf-q16-v1',seed,particleCount:n,ticks:0,material,gravity:[0,980],wave:{active:false,duration:240},lightDirection:meta.lightDirection.map(x=>Math.round(x*127)/127) as RGB,ledges:vertical?[]:quantizeLedges(meta.ledges),scene:meta.id,events:[]};
    this.material=this.recipe.material;this.wave=this.recipe.wave;this.gravity=this.recipe.gravity;
    if(!recipe&&granularity)this.queueEvent({tick:0,type:'granularity',granularity:clampInt(granularity,0,255)});
    this.field=new LedgeField(this.worldW,this.worldH,vertical?this.fixedLedges:this.recipe.ledges);
    const ints=()=>new Int32Array(n),shorts=()=>new Uint16Array(n);
    this.x=ints();this.y=ints();this.px=ints();this.py=ints();this.vx=ints();this.vy=ints();this.restX=ints();this.restY=ints();
    this.temperature=shorts();this.phase=shorts();this.sourceU=shorts();this.sourceV=shorts();
    this.lambda=ints();this.dx=ints();this.dy=ints();this.particleId=new Uint32Array(n);this.rgba=new Uint32Array(n);
    this.cell=ints();this.density=ints();this.heat=ints();this.front=ints();this.maskCell=new Uint32Array(n);
    this.ids=new Uint32Array(n*STRIDE);this.gx=new Int32Array(n*STRIDE);this.gy=new Int32Array(n*STRIDE);
    this.kernel=new Uint16Array(n*STRIDE);this.degree=new Uint8Array(n);
    let area=0,left=width,right=0,top=height,bottom=0;
    for(let i=0;i<width*height;i++)if(rgba[4*i+3]>128){
      area++;const x=i%width,y=Math.floor(i/width);left=Math.min(left,x);right=Math.max(right,x+1);top=Math.min(top,y);bottom=Math.max(bottom,y+1);
    }
    if(!area)throw new Error('Add foreground with the brush before loading.');
    const random=new PCG32(this.recipe.seed),salt=random.next();
    let spacing=Math.sqrt(area/(n*.8660254)),total=0;
    // Count first, then distribute surplus uniformly instead of truncating the bottom rows.
    const lattice=(write:boolean)=>{
      let k=0,seen=0,id=0;
      for(let row=0;;row++){
        const cy=top+(row+.38)*spacing*.8660254;if(cy>=bottom)break;
        for(let cx=left+(.23+.5*(row&1))*spacing;cx<right;cx+=spacing){
          const bits=mix(salt+k++),x=cx+spacing*((bits&255)-128)/2400,y=cy+spacing*(((bits>>8)&255)-128)/2400;
          const p=4*(Math.floor(y)*width+Math.floor(x));
          if(x>=right||y>=bottom||rgba[p+3]<=128)continue;
          seen++;if(!write||seen*n<(id+1)*total)continue;
          this.x[id]=this.restX[id]=fromFloat(box.dx*this.worldW+x*scale);
          this.y[id]=this.restY[id]=fromFloat(box.dy*this.worldH+y*scale);
          this.sourceU[id]=Math.round(x/width*MAX);this.sourceV[id]=Math.round(y/height*MAX);
          this.rgba[id]=rgba[p]|rgba[p+1]<<8|rgba[p+2]<<16|rgba[p+3]<<24;this.particleId[id]=id;
          const u=Math.trunc((x-left)*MAX/(right-left)),v=Math.trunc((y-top)*MAX/(bottom-top));
          const ribbons=2*column(4*u+salt)+column(7*u+(salt>>>8))+column(11*u+(salt>>>16));
          const sides=Math.max(0,Math.abs(u-32768)-22000);
          this.front[id]=clampInt(4500+v*.78+ribbons-sides+(bits&2047)-1024,0,59000);
          const cell=Math.floor((box.dy+box.dh*y/height)*MASK_H)*MASK_W+Math.floor((box.dx+box.dw*x/width)*MASK_W);
          this.maskCell[id]=cell;this.maskCount[cell]++;id++;
        }
      }
      return seen;
    };
    while((total=lattice(false))<n)spacing*=Math.max(.5,Math.sqrt(total/n)*.99);
    lattice(true);this.initCoverage();
    this.h=fromFloat(Math.max(1.75,spacing*scale*2.02));
    if(vertical)this.contacts=new CourseContacts(spec,this.worldW,this.worldH,this.h);
    this.columns=Math.floor(fromFloat(this.worldW)/this.h)+3;this.rows=Math.floor(fromFloat(this.worldH)/this.h)+3;
    const cells=this.columns*this.rows;
    this.cellCounts=new Uint32Array(cells);this.cellOffsets=new Uint32Array(cells+1);this.cellCursor=new Uint32Array(cells);this.sortedIds=new Uint32Array(n);
    this.buildGridAndNeighbors();
    this.evaluateDensityAndLambda(true);
    const interior=this.density.slice().sort();this.rho0=interior[Math.floor(n*.68)];
    for(let i=0;i<n;i++)if(this.density[i]<this.rho0*.8)this.front[i]=Math.max(0,this.front[i]-5500);
  }
  private initCoverage(){
    const queue=new Int32Array(this.maskCount.length);let end=0;
    this.maskOwner.fill(-1);
    for(let i=0;i<queue.length;i++)if(this.maskCount[i])queue[end++]=this.maskOwner[i]=i;
    for(let p=0;p<end;p++){
      const i=queue[p];
      for(const j of [i-MASK_W,i+MASK_W,i-1,i+1])if(this.maskOwner[j]===-1&&Math.abs(i%MASK_W-j%MASK_W)<=1){this.maskOwner[j]=this.maskOwner[i];queue[end++]=j;}
    }
  }
  queueEvent(event:RecipeEvent){
    if(event.tick<this.tick||!Number.isInteger(event.tick))throw new Error('Invalid tick');
    if(event.type==='ledges')event={...event,ledges:quantizeLedges(event.ledges)};
    insertEvent(this.recipe.events,this.nextEvent,event);
  }
  private apply(e:RecipeEvent){
    switch(e.type){
      case 'material':this.material=e.material;return;
      case 'granularity':this.granularity=clampInt(e.granularity,0,255);return;
      case 'gravity':this.gravity=e.gravity;return;
      case 'ledges':this.field=new LedgeField(this.worldW,this.worldH,[...this.fixedLedges,...e.ledges]);return;
      case 'meltWave':this.wave=e.wave;this.start=this.tick;return;
    }
    const x=Math.round(e.x*this.worldW*16/MAX),y=Math.round(e.y*this.worldH*16/MAX),r=e.radius*16;
    for(let i=0;i<this.count;i++){
      const dx=(this.x[i]>>12)-x,dy=(this.y[i]>>12)-y,d2=dx*dx+dy*dy;
      if(d2>=r*r)continue;
      const weight=Math.trunc((r*r-d2)*Q/(r*r));
      if(e.type==='torch')this.temperature[i]=Math.min(MAX,this.temperature[i]+Math.trunc(weight*e.heat/Q));
      else if(this.phase[i]){
        this.vx[i]+=Math.trunc((e.dx-dy/4)*weight*16/120);this.vy[i]+=Math.trunc((e.dy+dx/4)*weight*16/120);
      }
    }
  }
  private buildGridAndNeighbors(){
    const {x,y,h,count,columns,cellCounts,cellOffsets,cellCursor,cell,sortedIds}=this;
    cellCounts.fill(0);
    for(let i=0;i<count;i++){
      const c=columns*(1+Math.trunc(y[i]/h))+1+Math.trunc(x[i]/h);cell[i]=c;cellCounts[c]++;
    }
    let offset=0;
    for(let c=0;c<cellCounts.length;c++){cellCursor[c]=cellOffsets[c]=offset;offset+=cellCounts[c];}
    cellOffsets[cellCounts.length]=offset;
    for(let i=0;i<count;i++)sortedIds[cellCursor[cell[i]]++]=i;
    const {degree,ids}=this,radius2=h*h;
    degree.fill(0);
    // Visit each pair once in stable cell order: remaining row, then row below.
    for(let p=0;p<count;p++){
      const i=sortedIds[p],c=cell[i],xi=x[i],yi=y[i];
      for(let row=c;row<=c+columns;row+=columns){
        const end=cellOffsets[row+2];
        for(let q=row===c?p+1:cellOffsets[row-1];q<end;q++){
          const j=sortedIds[q],dx=xi-x[j],dy=yi-y[j];
          if(dx*dx+dy*dy>=radius2)continue;
          if(degree[i]<STRIDE)ids[i*STRIDE+degree[i]++]=j;
          if(degree[j]<STRIDE)ids[j*STRIDE+degree[j]++]=i;
        }
      }
    }
  }
  private evaluateDensityAndLambda(all:boolean){
    const {x,y,h,count,phase,ids,degree,kernel,gx,gy}=this;
    for(let i=0;i<count;i++){
      if(!all&&!phase[i])continue;
      let rho=Q,sx=0,sy=0,sum=0;
      for(let k=i*STRIDE,end=k+degree[i];k<end;k++){
        const j=ids[k],rx=Math.trunc((x[i]-x[j])*Q/h),ry=Math.trunc((y[i]-y[j])*Q/h);
        const d=(rx*rx+ry*ry)>>>12;
        if(d>=Q){kernel[k]=Q;gx[k]=gy[k]=0;continue;}
        kernel[k]=d;rho+=poly[d];
        if(!phase[i])continue;
        const a=Math.trunc(rx*spiky[d]/Q),b=Math.trunc(ry*spiky[d]/Q);
        gx[k]=a;gy[k]=b;
        sx+=a;sy+=b;sum+=Math.trunc((a*a+b*b)*phase[j]/MAX);
      }
      this.density[i]=rho; // Self contribution is always at least Q.
      if(!phase[i]){this.lambda[i]=0;continue;}
      // Compression-only constraint; regularization bounds free surface corrections.
      const denom=Q*Q+sum+Math.trunc((sx*sx+sy*sy)*this.phase[i]/MAX);
      this.lambda[i]=clampInt((rho-this.rho0)*Q*Q/denom,0,Q/3);
    }
  }
  private thermal(){
    const m=materials[this.material],front=Math.trunc((this.tick-this.start)*MAX/Math.max(1,this.wave.duration));
    const diffusivity=Math.round(m.thermalDiffusion*Q);
    let melted=0,active=0;
    for(let i=0;i<this.count;i++){
      let delta=0;const t=this.temperature[i];
      for(let k=i*STRIDE,end=k+this.degree[i];k<end;k++)delta+=(this.temperature[this.ids[k]]-t)*poly[this.kernel[k]];
      const injection=this.wave.active&&front>=this.front[i]?m.meltSpeed:0;
      this.heat[i]=clampInt(t+injection-m.coolingRate+Math.trunc(delta*diffusivity/(Q*this.density[i])),0,MAX);
      const f=clampInt((this.heat[i]-m.meltThreshold+m.meltBand)*Q/(2*m.meltBand),0,Q);
      this.phase[i]=Math.round(f*f*(3*Q-2*f)*MAX/(Q*Q*Q));
      melted+=this.phase[i];if(this.phase[i])active++;
    }
    this.temperature.set(this.heat);this.meltedRatio=melted/(MAX*this.count);this.activeFluidCount=active;
  }
  impact(kind:'ledgeHits'|'pegHits'|'wheelHits',speed:number){
    if(speed<SCALE/2)return;
    this.audio[kind]++;this.audio.totalImpacts++;this.audio.impactEnergy+=(speed/SCALE)**2;
  }
  private substep(){
    const {x,y,vx,vy,px,py,h,phase,count,field}=this,m=materials[this.material];
    // The portrait rig uses a smaller physical length scale than a photo shelf.
    const acceleration=this.contacts?4:1;
    const ax=Math.round(this.gravity[0]*SCALE*acceleration/14400),ay=Math.round(this.gravity[1]*SCALE*acceleration/14400);
    const limit=this.contacts?8*SCALE:Math.floor(.4*h);
    const g=this.granularity,viscScale=255-Math.trunc(g*190/255);
    const visc=g?m.viscosity*viscScale/255:m.viscosity;
    const drag=Q-Math.round(visc*visc*290),tensile=Math.round((m.tensileK+.032*g/255)*Q);
    const cohesion=Math.round(g?m.cohesion*Q*(255-g)/255:m.cohesion*Q);
    const viscosity=Math.round(g?m.viscosity*Q*viscScale/255:m.viscosity*Q);
    for(let i=0;i<count;i++){
      if(!phase[i]){x[i]=this.restX[i];y[i]=this.restY[i];vx[i]=vy[i]=this.lambda[i]=0;continue;}
      px[i]=x[i];py[i]=y[i];
      x[i]+=Math.trunc((Math.trunc(vx[i]*drag/Q)+ax)*phase[i]/MAX);
      y[i]+=Math.trunc((Math.trunc(vy[i]*drag/Q)+ay)*phase[i]/MAX);
      this.constrain(i,limit);
    }
    this.buildGridAndNeighbors();
    for(let pass=0;pass<3;pass++){
      // Solids only need weights for heat diffusion, not pressure corrections.
      this.evaluateDensityAndLambda(pass===2);
      for(let i=0;i<count;i++)if(phase[i]){
        let sx=0,sy=0;
        for(let k=i*STRIDE,end=k+this.degree[i];k<end;k++){
          const j=this.ids[k],d=this.kernel[k];
          const pressure=this.lambda[i]+this.lambda[j]+Math.trunc(tensile*corr[d]/Q)-(d>800?cohesion:0);
          sx+=pressure*this.gx[k];sy+=pressure*this.gy[k];
        }
        this.dx[i]=Math.trunc(Math.trunc(sx/(Q*5))*h/Q*phase[i]/MAX);
        this.dy[i]=Math.trunc(Math.trunc(sy/(Q*5))*h/Q*phase[i]/MAX);
      }
      for(let i=0;i<count;i++)if(phase[i]){x[i]+=this.dx[i];y[i]+=this.dy[i];this.constrain(i,limit);}
    }
    const w=fromFloat(this.worldW),height=fromFloat(this.worldH);
    for(let i=0;i<count;i++)if(phase[i]){
      if(field.resolveSweptLedges(px[i],py[i],x[i],y[i],!!this.contacts)){
        this.impact('ledgeHits',Math.abs(x[i]-px[i]-field.vx)+Math.abs(y[i]-py[i]-field.vy));
      }
      x[i]=clampInt(field.x,0,w);y[i]=clampInt(field.y,0,height);vx[i]=field.vx;vy[i]=field.vy;
      if(x[i]===0||x[i]===w){vx[i]=-vx[i]/5;vy[i]=vy[i]*.88;}
      if(y[i]===0||y[i]===height){vy[i]=-vy[i]/5;vx[i]=vx[i]*.88;}
      this.contacts?.resolve(this,i);
    }
    for(let i=0;i<count;i++)if(phase[i]){
      let sx=0,sy=0;
      for(let k=i*STRIDE,end=k+this.degree[i];k<end;k++){
        const j=this.ids[k],weight=poly[this.kernel[k]];sx+=(vx[j]-vx[i])*weight;sy+=(vy[j]-vy[i])*weight;
      }
      this.dx[i]=Math.trunc(Math.trunc(sx/this.density[i])*viscosity/Q);this.dy[i]=Math.trunc(Math.trunc(sy/this.density[i])*viscosity/Q);
    }
    for(let i=0;i<count;i++)if(phase[i]){vx[i]+=this.dx[i];vy[i]+=this.dy[i];}
  }
  private constrain(i:number,limit:number){
    // Octagonal upper bound on length avoids a square root.
    const dx=this.x[i]-this.px[i],dy=this.y[i]-this.py[i],a=Math.abs(dx),b=Math.abs(dy);
    const length=Math.max(a,b)+Math.ceil(Math.min(a,b)/2);
    if(length>limit){this.x[i]=this.px[i]+Math.trunc(dx*limit/length);this.y[i]=this.py[i]+Math.trunc(dy*limit/length);}
    this.x[i]=clampInt(this.x[i],0,fromFloat(this.worldW));this.y[i]=clampInt(this.y[i],0,fromFloat(this.worldH));
  }
  step(){
    const events=this.recipe.events;
    while(events[this.nextEvent]?.tick===this.tick)this.apply(events[this.nextEvent++]);
    const a=this.audio;
    a.pegHits=a.wheelHits=a.ledgeHits=a.impactEnergy=0;
    this.contacts?.prepare(this.wheelAngle);
    this.thermal();this.substep();this.substep();this.recipe.ticks=++this.tick;
    this.contacts?.advance(this);
    a.wheelAngle=this.wheelAngle;
    let speed=0;
    for(let i=0;i<this.count;i++)if(this.phase[i])speed+=Math.sqrt(this.vx[i]**2+this.vy[i]**2);
    a.meanSpeed=speed/(SCALE*Math.max(1,this.activeFluidCount));
  }
  computeStateHash(){
    const bytes=new Uint8Array(28+20*this.count),view=new DataView(bytes.buffer);let p=0;
    for(const n of [this.tick,this.count,materialIds.indexOf(this.material),courseIds.indexOf(this.course),this.wheelAngle,this.wheelOmega,this.granularity]){view.setUint32(p,n,true);p+=4;}
    for(const field of [this.x,this.y,this.vx,this.vy])for(const n of field){view.setInt32(p,n,true);p+=4;}
    for(const field of [this.temperature,this.phase])for(const n of field){view.setUint16(p,n,true);p+=2;}
    return sha256HexSync(bytes);
  }
  fillRenderBuffer(out:Float32Array,mask:Uint8Array=new Uint8Array(MASK_W*MASK_H)){
    this.maskSum.fill(0);
    for(let i=0;i<this.count;i++){
      const k=i*8,c=this.rgba[i],f=this.phase[i]/MAX;
      out[k]=this.x[i]/(SCALE*this.worldW);out[k+1]=this.y[i]/(SCALE*this.worldH);out[k+2]=f;out[k+3]=this.temperature[i]/MAX;
      out[k+4]=(c&255)/255;out[k+5]=((c>>>8)&255)/255;out[k+6]=((c>>>16)&255)/255;out[k+7]=this.sourceU[i]/MAX;
      this.maskSum[this.maskCell[i]]+=clampInt(255*(.35-f)/.25,0,255);
    }
    for(let i=0;i<mask.length;i++){const j=this.maskOwner[i];mask[i]=Math.round(this.maskSum[j]/this.maskCount[j]);}
    return mask;
  }
}
