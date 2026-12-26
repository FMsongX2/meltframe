import {CASCADE3D_SPEC,bowlFloorY,bowlMaxR,courseIds} from './courses';
import {SCALE as S,fromFloat as q,clampInt,sha256HexSync} from './fixed';
import {sampleInflatedVolume3D} from './inflate3d';
import {sampleMeshVolume3D} from './glb3d';
import {materials,materialIds} from './materials';
import {MASK_W,MASK_H} from './pbf';
import {insertEvent} from './recipe';
import type {AudioTelemetry,ColorMode,EngineOptions,MaterialId,MeltRecipe,Point,RecipeEvent,Wave} from './types';
import {defaultOrbit,fov} from '../renderer/mat4';

const {cradle,chutes,wheel,pegs,bowl}=CASCADE3D_SPEC;
const MAX=65535,STRIDE=28,H=q(.055),Q=1024,ROW=32,SLICE=ROW*56,CELLS=SLICE*22;
const offsets=new Int32Array(27);
for(let i=0;i<27;i++)offsets[i]=(i%3-1)+(Math.floor(i/3)%3-1)*ROW+(Math.floor(i/9)-1)*SLICE;
const cell=(x:number,y:number,z:number)=>(16+(x>>12))+(2+(y>>12))*ROW+(11+(z>>12))*SLICE;
const limit=(v:number,b:number)=>Math.max(-b,Math.min(b,v));
const particleRadius=.016;

export class PbfEngine3D {
  readonly course='cascade3d';
  readonly count:number;
  readonly recipe:MeltRecipe;
  readonly x:Int32Array;readonly y:Int32Array;readonly z:Int32Array;
  readonly px:Int32Array;readonly py:Int32Array;readonly pz:Int32Array;
  readonly vx:Int32Array;readonly vy:Int32Array;readonly vz:Int32Array;
  readonly restX:Int32Array;readonly restY:Int32Array;readonly restZ:Int32Array;
  readonly temperature:Uint16Array;readonly phase:Uint16Array;
  readonly rgba:Uint32Array;readonly particleId:Uint32Array;
  readonly audio:AudioTelemetry={pegHits:0,wheelHits:0,ledgeHits:0,impactEnergy:0,meanSpeed:0,totalImpacts:0,wheelAngle:0};
  get totalImpacts(){return this.audio.totalImpacts;}
  tick=0;wheelAngle=0;wheelOmega=0;meltFrontY=1;activeFluidCount=0;meltedRatio=0;
  material:MaterialId;
  colorMode:ColorMode;
  private readonly coreRgba:Uint32Array;
  private readonly coreDepth:Uint8Array;
  readonly meshMinY:number;
  readonly meshHeight:number;
  private gravity:Point;private wave:Wave;private progress=0;private nextEvent=0;
  private readonly front:Float32Array;private readonly top:number;
  private readonly steps:number;
  private readonly starts=new Int32Array(CELLS+1);
  private readonly order:Int32Array;private readonly neighbours:Int32Array;private readonly sizes:Uint8Array;
  private readonly lambda:Int32Array;private readonly dx:Int32Array;private readonly dy:Int32Array;private readonly dz:Int32Array;
  private readonly sine=new Float64Array(wheel.blades);private readonly cosine=new Float64Array(wheel.blades);
  private torque=0;
  private readonly holes=new Uint8Array(MASK_W*MASK_H);
  granularity=0;
  constructor({recipe,rgba,meta,particleCount=3200,seed=42,material='jelly',granularity=0,mesh3d,colorMode='pigment'}:EngineOptions){
    this.colorMode=colorMode;
    this.recipe=recipe?{...recipe,events:recipe.events.slice()}:{version:2,course:this.course,engine:'pbf-q16-v1',seed,particleCount,ticks:0,material,gravity:[0,980],wave:{active:false,duration:240},lightDirection:meta.lightDirection,ledges:[],scene:meta.id,events:[]};
    this.material=this.recipe.material;this.gravity=this.recipe.gravity;this.wave=this.recipe.wave;
    if(!recipe&&granularity)this.queueEvent({tick:0,type:'granularity',granularity:clampInt(granularity,0,255)});
    const n=this.count=this.recipe.particleCount,ints=()=>new Int32Array(n);
    this.steps=n<=1200?2:1;
    this.x=ints();this.y=ints();this.z=ints();this.px=ints();this.py=ints();this.pz=ints();
    this.vx=ints();this.vy=ints();this.vz=ints();this.restX=ints();this.restY=ints();this.restZ=ints();
    this.temperature=new Uint16Array(n);this.phase=new Uint16Array(n);this.rgba=new Uint32Array(n);this.particleId=new Uint32Array(n);
    this.order=ints();this.neighbours=new Int32Array(n*STRIDE);this.sizes=new Uint8Array(n);
    this.lambda=ints();this.dx=ints();this.dy=ints();this.dz=ints();
    const mesh=mesh3d?sampleMeshVolume3D(mesh3d,n,this.recipe.seed):undefined;
    const cloud=mesh??sampleInflatedVolume3D(rgba,meta.width,meta.height,n,this.recipe.seed);
    this.meshMinY=mesh?.minY??2.36;this.meshHeight=mesh?.height??.6;
    this.coreRgba=new Uint32Array(n);this.coreDepth=mesh?.coreDepth??new Uint8Array(n);
    this.front=cloud.frontKey;let top=this.meshMinY+.02;
    for(let i=0;i<n;i++){
      this.restX[i]=this.px[i]=this.x[i]=q(cloud.x[i]);this.restY[i]=this.py[i]=this.y[i]=q(cloud.y[i]);this.restZ[i]=this.pz[i]=this.z[i]=q(cloud.z[i]);
      this.particleId[i]=i;this.rgba[i]=cloud.r[i]|cloud.g[i]<<8|cloud.b[i]<<16|0xff000000;
      if(mesh)this.coreRgba[i]=mesh.coreR[i]|mesh.coreG[i]<<8|mesh.coreB[i]<<16|0xff000000;
      else{
        this.coreDepth[i]=Math.round(255*Math.max(0,1-Math.abs(cloud.z[i])/.22));
        this.coreRgba[i]=Math.round(.32*cloud.r[i]+.68*248)|Math.round(.32*cloud.g[i]+.68*211)<<8|Math.round(.32*cloud.b[i]+.68*136)<<16|0xff000000;
      }
      top=Math.max(top,cloud.y[i]);
    }
    this.top=top;
  }
  queueEvent(event:RecipeEvent){
    if(event.tick<this.tick||!Number.isInteger(event.tick))throw new Error('Invalid tick');
    insertEvent(this.recipe.events,this.nextEvent,event);
  }
  private apply(e:RecipeEvent){
    switch(e.type){
      case 'material':this.material=e.material;return;
      case 'granularity':this.granularity=clampInt(e.granularity,0,255);return;
      case 'gravity':this.gravity=e.gravity;return;
      case 'meltWave':this.wave=e.wave;return;
      case 'ledges':return;
    }
    const yaw=e.view?e.view[0]/1000:defaultOrbit.yaw,pitch=e.view?e.view[1]/1000:defaultOrbit.pitch;
    const distance=e.view?e.view[2]/1000:defaultOrbit.distance;
    const a=Math.sin(yaw),b=Math.cos(yaw),c=Math.sin(pitch),d=Math.cos(pitch),focus=512/Math.tan(fov/2);
    for(let i=0;i<this.count;i++){
      const x=this.x[i]/S,y=this.y[i]/S-defaultOrbit.targetY,z=this.z[i]/S,forward=x*a+z*b;
      const zoom=focus/(distance-forward*d-y*c);
      const dx=(x*b-z*a)*zoom+576*(.5-e.x/MAX),dy=(forward*c-y*d)*zoom+1024*(.5-e.y/MAX);
      const weight=1-(dx*dx+dy*dy)/(e.radius*e.radius);if(!(weight>0))continue;
      if(e.type==='torch'){
        this.temperature[i]=Math.min(MAX,this.temperature[i]+weight*e.heat);
        if(this.temperature[i]>materials[this.material].meltThreshold){
          const u=clampInt((this.restX[i]/S+.35)*MASK_W/.7,0,MASK_W-1);
          const v=clampInt((this.restY[i]/S-this.meshMinY)*MASK_H/this.meshHeight,0,MASK_H-1);
          for(let j=Math.max(-3,-v);j<=Math.min(3,MASK_H-1-v);j++)
            for(let k=Math.max(-3,-u);k<=Math.min(3,MASK_W-1-u);k++)if(j*j+k*k<=10)this.holes[(v+j)*MASK_W+u+k]=255;
        }
      }else if(this.phase[i]){
        const gain=weight*S/(60000*this.steps);
        this.vx[i]+=gain*(e.dx*b+e.dy*c*a);this.vy[i]-=gain*e.dy*d;this.vz[i]+=gain*(-e.dx*a+e.dy*c*b);
      }
    }
  }
  private thermal(){
    const m=materials[this.material];
    if(this.wave.active)this.progress=Math.min(1,this.progress+1/Math.max(1,this.wave.duration));
    const span=this.top-this.meshMinY+.018;
    if(this.progress)this.meltFrontY=Math.max(0,(span-this.progress*span)/this.meshHeight);
    let active=0,sum=0;
    for(let i=0;i<this.count;i++){
      if(this.progress&&this.front[i]<=this.progress+1e-9)this.temperature[i]=MAX;
      const heat=this.temperature[i]-m.meltThreshold;
      if(heat>0)this.phase[i]=Math.min(MAX,this.phase[i]+Math.min(1,heat/m.meltBand)*m.meltSpeed*4);
      if(this.phase[i])active++;sum+=this.phase[i];
    }
    this.activeFluidCount=active;this.meltedRatio=sum/(this.count*MAX);
  }
  // Prefix ends become starts by filling in reverse. The padded grid makes
  // the 27-cell stencil branch free, including at the six world boundaries.
  private grid(){
    const {starts,order,x,y,z,phase,count,neighbours,sizes}=this;
    starts.fill(0);
    for(let i=0;i<count;i++)if(phase[i])starts[cell(x[i],y[i],z[i])]++;
    for(let k=1;k<=CELLS;k++)starts[k]+=starts[k-1];
    for(let i=count-1;i>=0;i--)if(phase[i])order[--starts[cell(x[i],y[i],z[i])]]=i;
    for(let i=0;i<count;i++)if(phase[i]){
      const key=cell(x[i],y[i],z[i]);let n=0;
      search:for(let t=0;t<27;t++){
        const c=key+offsets[t],end=Math.min(starts[c+1],starts[c]+STRIDE);
        for(let k=starts[c];k<end;k++){
          const j=order[k];if(j===i)continue;
          const a=x[i]-x[j],b=y[i]-y[j],d=z[i]-z[j];
          if(a*a+b*b+d*d<H*H){neighbours[i*STRIDE+n++]=j;if(n===STRIDE)break search;}
        }
      }
      sizes[i]=n;
    }
  }
  // Compact quadratic density kernel. Gradients use Q10 scratch precision
  // so the sum of all 28 squared gradients fits exactly in a JS number.
  private solve(){
    const {count,phase,neighbours,sizes,x,y,z,lambda,dx,dy,dz}=this;
    const cohesion=Math.round(materials[this.material].cohesion*Q*(255-this.granularity)/255);
    const repulseScale=Q+Math.trunc(this.granularity*2);
    for(let i=0;i<count;i++)if(phase[i]){
      let density=0,gx=0,gy=0,gz=0,squares=0;
      for(let k=i*STRIDE,end=k+sizes[i];k<end;k++){
        const j=neighbours[k],a=x[i]-x[j],b=y[i]-y[j],c=z[i]-z[j],r=Math.floor(Math.sqrt(a*a+b*b+c*c));
        if(!r||r>=H)continue;
        const w=Math.trunc((H-r)*Q/H),u=Math.trunc(a*w/r),v=Math.trunc(b*w/r),t=Math.trunc(c*w/r);
        density+=w*w;gx+=u;gy+=v;gz+=t;squares+=u*u+v*v+t*t;
      }
      lambda[i]=Math.trunc(Q*Math.max(0,density-Q*Q)/(Q*Q+squares+gx*gx+gy*gy+gz*gz));
    }
    for(let i=0;i<count;i++)if(phase[i]){
      let sx=0,sy=0,sz=0;
      for(let k=i*STRIDE,end=k+sizes[i];k<end;k++){
        const j=neighbours[k],a=x[i]-x[j],b=y[i]-y[j],c=z[i]-z[j],r=Math.floor(Math.sqrt(a*a+b*b+c*c));
        if(!r||r>=H)continue;
        const pressure=lambda[i]+lambda[j]+Math.max(0,Math.trunc((H-2*r)*repulseScale/H))-cohesion;
        const force=Math.trunc((H-r)*pressure/(Q*8));
        sx+=Math.trunc(a*force/r);sy+=Math.trunc(b*force/r);sz+=Math.trunc(c*force/r);
      }
      dx[i]=limit(sx,320);dy[i]=limit(sy,320);dz[i]=limit(sz,320);
    }
    for(let i=0;i<count;i++)if(phase[i]){x[i]+=dx[i];y[i]+=dy[i];z[i]+=dz[i];}
  }
  private hit(kind:'wheelHits'|'pegHits'|'ledgeHits',speed:number){
    if(speed<.004/this.steps)return;
    const a=this.audio;a[kind]++;a.totalImpacts++;a.impactEnergy+=(speed*60*this.steps)**2;
  }
  private contact(i:number){
    let x=this.x[i]/S,y=this.y[i]/S,z=this.z[i]/S;
    let vx=x-this.px[i]/S,vy=y-this.py[i]/S,vz=z-this.pz[i]/S;
    const R=particleRadius,g=this.granularity/255;
    if(Math.abs(y-cradle.y)<.04){
      for(let k=0;k<cradle.rods.length+4;k++){
        const alongZ=k>=cradle.rods.length+2,frame=k>=cradle.rods.length;
        if(Math.abs(alongZ?z:x)>(alongZ?cradle.zHalf:cradle.xHalf)+R)continue;
        const axis=frame?(k%2?1:-1)*(alongZ?cradle.xHalf:cradle.zHalf):cradle.rods[k];
        const a=(alongZ?x:z)-axis,b=y-cradle.y,r=Math.sqrt(a*a+b*b),radius=R+(frame?cradle.frameRadius:cradle.rodRadius);
        if(r>=radius||!r)continue;
        const nx=a/r,ny=b/r,speed=Math.max(0,-((alongZ?vx:vz)*nx+vy*ny));
        if(alongZ){x+=nx*(radius-r);vx+=1.12*speed*nx;}else{z+=nx*(radius-r);vz+=1.12*speed*nx;}
        y+=ny*(radius-r);vy+=1.12*speed*ny;this.hit('ledgeHits',speed);
      }
    }
    if(y>1.32&&y<2.29)for(let k=0;k<chutes.length;k++){
      // Measure t along the leftward tangent (-cos, -sin); positive Y is up.
      const ramp=chutes[k],a=x-ramp.cx,b=y-ramp.cy,c=ramp.cos,s=ramp.sin,t=-a*c-b*s,d=b*c-a*s;
      if(Math.abs(t)>ramp.length/2+R||d< -ramp.thickness-R||d>ramp.height+R||Math.abs(z)>ramp.zHalf+R)continue;
      const uphill=-Math.sign(s),over=t*uphill-(ramp.length/2-R);
      if(over>0&&d>0&&d<ramp.height+R){
        const impulse=1.15*Math.max(0,-(vx*c+vy*s)*uphill);
        x+=over*uphill*c;y+=over*uphill*s;
        vx+=impulse*uphill*c;vy+=impulse*uphill*s;
      }
      if(Math.abs(z)>ramp.rail-R){z=limit(z,ramp.rail-R);vz*=-.18;}
      if(d<R){
        const speed=Math.max(0,vx*s-vy*c);
        x-=s*(R-d);y+=c*(R-d);vx-=1.05*speed*s;vy+=1.05*speed*c;
        // Viscous wetting at the discharge edge turns the sheet into a
        // downward pour rather than launching it past the next obstacle.
        const edge=Math.max(0,1-(ramp.length/2+uphill*t)/.09);
        // Dry rolling resistance remains when the viscous film recedes.
        const wetting=(.03*materials[this.material].viscosity+.48*edge)*(1-.72*g);
        const friction=(.025+wetting)/this.steps;
        const loss=(vx*c+vy*s)*friction;
        vx-=loss*c;vy-=loss*s;
        this.hit('ledgeHits',speed);
      }
    }
    const rx=x-wheel.cx,ry=y-wheel.cy,rr=rx*rx+ry*ry;
    if(rr<(wheel.radius+R)**2&&Math.abs(z-wheel.cz)<=wheel.zHalf+R){
      const radius=Math.sqrt(rr),omega=this.wheelOmega/(S*60*this.steps);
      if(radius<wheel.hubRadius+R&&radius){
        const a=rx/radius,b=ry/radius,speed=Math.max(0,-a*vx-b*vy);
        x+=a*(wheel.hubRadius+R-radius);y+=b*(wheel.hubRadius+R-radius);vx+=1.2*speed*a;vy+=1.2*speed*b;this.hit('wheelHits',speed);
      }else for(let k=0;k<wheel.blades;k++){
        const a=this.cosine[k],b=this.sine[k],t=rx*a+ry*b,d=ry*a-rx*b,half=wheel.bladeThickness/2+R;
        if(t<0||t>wheel.radius+R||Math.abs(d)>=half)continue;
        const side=d<0?-1:1,nx=-b*side,ny=a*side;
        const speed=Math.max(0,-((vx+omega*ry)*nx+(vy-omega*rx)*ny)),impulse=(1.25+.24*g)*speed;
        x+=nx*(half-Math.abs(d));y+=ny*(half-Math.abs(d));vx+=nx*impulse;vy+=ny*impulse;
        this.torque-=q((rx*ny-ry*nx)*impulse*60*this.steps);
        this.hit('wheelHits',speed);break;
      }
    }
    if(y<1.35&&Math.abs(x)>.54){x=limit(x,.54);vx*=-.35;}
    if(y<.8&&y>.47)for(let k=0;k<pegs.length;k++){
      const p=pegs[k],a=x-p.cx,b=y-p.cy,r2=a*a+b*b;
      if(Math.abs(z)>p.zHalf+R||r2>=(p.r+R)**2||!r2)continue;
      const r=Math.sqrt(r2),nx=a/r,ny=b/r,speed=Math.max(0,-vx*nx-vy*ny),impulse=(1+p.restitution!+.28*g)*speed;
      x+=nx*(p.r+R-r);y+=ny*(p.r+R-r);vx+=nx*impulse;vy+=ny*impulse;this.hit('pegHits',speed);
    }
    if(y<bowl.height){
      const r=Math.sqrt(x*x+z*z),max=bowlMaxR(y-R)-R;
      if(r>max){
        const nx=x/r,nz=z/r,radial=vx*nx+vz*nz;
        x=nx*max;z=nz*max;
        const slope=y>bowl.lip?0:2*(bowl.lip-bowl.floor)*Math.max(0,max+R-bowl.base)/(bowl.radius-bowl.base)**2;
        const push=Math.max(0,(slope*radial-vy)/(1+slope*slope));
        const inward=y>bowl.lip?Math.max(0,radial):push*slope;
        vx-=nx*inward;vz-=nz*inward;vy+=push;
      }
      const floor=bowlFloorY(Math.min(r,max)+R)+R;
      if(y<=floor){
        y=floor;
        if(vy<0&&r<=max){this.hit('ledgeHits',-vy);vy*=-(.08+.34*g);}
        const rolling=.94+.03*g;vx*=rolling;vz*=rolling;
      }
    }
    if(Math.abs(x)>.88)vx*=-.25;if(Math.abs(z)>.52)vz*=-.25;if(y>3.12)vy*=-.25;
    this.x[i]=q(limit(x,.88));this.y[i]=q(Math.min(y,3.12));this.z[i]=q(limit(z,.52));
    const cap=.046/this.steps;
    this.vx[i]=q(limit(vx,cap));this.vy[i]=q(limit(vy,cap));this.vz[i]=q(limit(vz,cap));
  }
  private substep(){
    const {count,x,y,z,px,py,pz,vx,vy,vz,phase,steps}=this;
    const viscFactor=(255-Math.trunc(this.granularity*180/255))/255;
    const drag=q(1-(.001+materials[this.material].viscosity*viscFactor*.012)/steps),cap=q(.046/steps);
    const gravity=S*9.8/(980*3600*steps*steps),ax=Math.round(-this.gravity[0]*gravity),ay=Math.round(-this.gravity[1]*gravity);
    for(let i=0;i<count;i++)if(phase[i]){
      px[i]=x[i];py[i]=y[i];pz[i]=z[i];
      x[i]+=clampInt((Math.trunc(vx[i]*drag/S)+ax)*phase[i]/MAX,-cap,cap);
      y[i]+=clampInt((Math.trunc(vy[i]*drag/S)+ay)*phase[i]/MAX,-cap,cap);
      z[i]+=clampInt(Math.trunc(vz[i]*drag/S)*phase[i]/MAX,-cap,cap);
    }
    this.grid();this.solve();this.solve();
    for(let k=0;k<wheel.blades;k++){
      const angle=this.wheelAngle/S+k*2*Math.PI/wheel.blades;
      this.sine[k]=q(Math.sin(angle))/S;this.cosine[k]=q(Math.cos(angle))/S;
    }
    this.torque=0;
    for(let i=0;i<count;i++)if(phase[i])this.contact(i);
    this.wheelOmega=clampInt(this.wheelOmega*(1-.017/steps)+this.torque*420/count,-8*S,8*S);
    this.wheelAngle=(this.wheelAngle+Math.trunc(this.wheelOmega/(60*steps)))%q(2*Math.PI);
  }
  step(){
    const events=this.recipe.events,a=this.audio;
    while(events[this.nextEvent]?.tick===this.tick)this.apply(events[this.nextEvent++]);
    a.pegHits=a.wheelHits=a.ledgeHits=a.impactEnergy=0;
    this.thermal();
    if(this.activeFluidCount)for(let k=0;k<this.steps;k++)this.substep();
    let speed=0;
    for(let i=0;i<this.count;i++)if(this.phase[i])speed+=Math.sqrt(this.vx[i]**2+this.vy[i]**2+this.vz[i]**2);
    a.meanSpeed=speed*60*this.steps/(S*Math.max(1,this.activeFluidCount));a.wheelAngle=this.wheelAngle;
    this.recipe.ticks=++this.tick;
  }
  computeStateHash(){
    const bytes=new Uint8Array(28+28*this.count),view=new DataView(bytes.buffer);let p=0;
    for(const n of [this.tick,this.count,courseIds.indexOf(this.course),materialIds.indexOf(this.material),this.wheelAngle,this.wheelOmega,this.granularity]){view.setInt32(p,n,true);p+=4;}
    for(const field of [this.x,this.y,this.z,this.vx,this.vy,this.vz])for(const n of field){view.setInt32(p,n,true);p+=4;}
    for(const field of [this.temperature,this.phase])for(const n of field){view.setUint16(p,n,true);p+=2;}
    return sha256HexSync(bytes);
  }
  fillRenderBuffer3D(out:Float32Array,mask?:Uint8Array){
    for(let i=0;i<this.count;i++){
      const k=i*8,c=this.rgba[i];out[k]=this.x[i]/S;out[k+1]=this.y[i]/S;out[k+2]=this.z[i]/S;
      out[k+3]=this.phase[i]/MAX;out[k+4]=this.temperature[i]/MAX;
      let from=c,to=c,t=0;
      if(this.colorMode==='shell_core'){
        to=this.coreRgba[i];t=this.coreDepth[i]/255;
        if(this.coreDepth[i]>110)t=.45+.55*t;
      }else if(this.colorMode==='thermal'){
        const speed=Math.hypot(this.vx[i],this.vy[i],this.vz[i])/S,phase=this.phase[i];
        // The solver retains heat for replay. Cool only the displayed pigment at the bowl.
        const temp=out[k+4]*Math.max(0,Math.min(1,(out[k+1]-bowl.height)/.7));
        const glow=Math.max(0,Math.min(1,temp*.6+(phase>0&&phase<56000?.85*(1-phase/56000):0)+Math.min(.45,speed*9)));
        t=glow*3;
        if(t<1)to=0x24aaff;
        else if(t<2){from=0x24aaff;to=0x1f4bff;t-=1;}
        else{from=0x1f4bff;to=0xa8f2ff;t-=2;}
      }
      for(let j=0;j<3;j++){
        const a=(from>>>(8*j))&255,b=(to>>>(8*j))&255;
        out[k+5+j]=(a+(b-a)*t)/255;
      }
    }
    mask?.set(this.holes);return this.meltFrontY;
  }
}
