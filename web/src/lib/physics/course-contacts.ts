import {bowl,type getCourseSpec} from './courses';
import {clampInt,fromFloat,SCALE} from './fixed';
import type {PbfEngine} from './pbf';

const turn=Math.round(Math.PI*2*SCALE);
// Positions, surface velocities and unit vectors are Q16. Reduce each product
// before accumulating torque so even a full particle buffer stays exact.
export class CourseContacts {
  private readonly pegs;
  private readonly wheel;
  private readonly floor;
  private readonly radius;
  private torque=0;
  constructor(spec:ReturnType<typeof getCourseSpec>,width:number,height:number,h:number){
    const x=(u:number)=>fromFloat(u*width),y=(v:number)=>fromFloat(v*height);
    this.radius=clampInt(h/5,SCALE,3*SCALE);
    this.pegs=spec.pegs.map(p=>({x:x(p.cx),y:y(p.cy),r:x(p.r)+this.radius,bounce:Math.round((p.restitution??.5)*100)}));
    const w=spec.wheel;
    this.wheel=w&&{x:x(w.cx),y:y(w.cy),r:x(w.radius),hub:x(w.hubRadius)+this.radius,
      thickness:x(w.bladeThickness/2)+this.radius,axes:new Int32Array(2*w.blades)};
    this.floor=bowl.points.map(([u,v])=>({x:x(u),y:y(v)}));
  }
  prepare(angle:number){
    const w=this.wheel;if(!w)return;
    for(let j=0;j<w.axes.length;j+=2){
      const a=(angle+Math.round(turn*j/w.axes.length))/SCALE;
      w.axes[j]=fromFloat(Math.cos(a));w.axes[j+1]=fromFloat(Math.sin(a));
    }
  }
  advance(e:PbfEngine){
    if(!this.wheel)return;
    const inertia=4000+e.count*15;
    e.wheelOmega=clampInt(Math.trunc(e.wheelOmega*985/1000)+Math.trunc(this.torque/inertia),-9500,9500);
    e.wheelAngle=(e.wheelAngle+e.wheelOmega+turn)%turn;
    this.torque=0;
  }
  private contact(e:PbfEngine,i:number,cx:number,cy:number,r:number,bounce:number,rotating=false){
    const dx=e.x[i]-cx,dy=e.y[i]-cy,d2=dx*dx+dy*dy;
    if(d2>=r*r)return;
    const d=Math.round(Math.sqrt(d2)),nx=d?Math.round(dx*SCALE/d):0,ny=d?Math.round(dy*SCALE/d):-SCALE;
    e.x[i]=cx+Math.round(nx*r/SCALE);e.y[i]=cy+Math.round(ny*r/SCALE);
    const w=rotating?this.wheel:null,rx=w?cx-w.x:0,ry=w?cy-w.y:0;
    const vx=e.vx[i]+Math.trunc(e.wheelOmega*ry/(2*SCALE)),vy=e.vy[i]-Math.trunc(e.wheelOmega*rx/(2*SCALE));
    const incoming=-Math.trunc((vx*nx+vy*ny)/SCALE);
    if(incoming<=0)return;
    const impulse=Math.trunc(incoming*(100+bounce+Math.trunc(e.granularity*28/255)+(e.material==='jelly'?12:0))/100);
    const ix=Math.trunc(impulse*nx/SCALE),iy=Math.trunc(impulse*ny/SCALE);
    e.vx[i]+=ix;e.vy[i]+=iy;
    if(w)this.torque+=Math.trunc((ry*ix-rx*iy)/SCALE);
    e.impact(w?'wheelHits':'pegHits',incoming);
  }
  resolve(e:PbfEngine,i:number){
    const {x,y,vx,vy}=e,w=this.wheel;
    if(w&&Math.abs(y[i]-w.y)<=w.r+w.thickness&&Math.abs(x[i]-w.x)<=w.r+w.thickness){
      this.contact(e,i,w.x,w.y,w.hub,30,true);
      for(let j=0;j<w.axes.length;j+=2){
        const a=w.axes[j],b=w.axes[j+1];
        const t=clampInt(((x[i]-w.x)*a+(y[i]-w.y)*b)/SCALE,0,w.r);
        if(t)this.contact(e,i,w.x+Math.round(a*t/SCALE),w.y+Math.round(b*t/SCALE),w.thickness,32,true);
      }
    }
    if(y[i]<this.pegs[0].y-this.pegs[0].r)return;
    for(const peg of this.pegs){
      if(y[i]<peg.y-peg.r)break;
      if(y[i]<peg.y+peg.r&&Math.abs(x[i]-peg.x)<peg.r)this.contact(e,i,peg.x,peg.y,peg.r,peg.bounce);
    }
    const floor=this.floor,last=floor[floor.length-1];
    if(y[i]<floor[0].y)return;
    // Catch drops outside the lip as well as exact vertex crossings.
    const u=clampInt(x[i],floor[0].x+this.radius,last.x-this.radius);
    if(u!==x[i]){x[i]=u;vx[i]=Math.trunc(-vx[i]/5);}
    for(let j=1;j<floor.length;j++){
      const a=floor[j-1],b=floor[j];if(u>b.x)continue;
      const bottom=a.y+Math.trunc((u-a.x)*(b.y-a.y)/(b.x-a.x))-2;
      if(y[i]>bottom){y[i]=bottom;vy[i]=-Math.trunc(Math.abs(vy[i])*((18+Math.trunc(e.granularity*24/255))/100));}
      break;
    }
  }
}
