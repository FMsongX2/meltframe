import {clampInt,fromFloat,SCALE} from './fixed';
import type {Ledge} from './types';

type Segment={x:number;y:number;dx:number;dy:number;length2:number;nx:number;ny:number;ledge:Ledge};
export class LedgeField {
  private segments:Segment[]=[];
  private distance=new Int32Array(65536);
  private nx=new Int32Array(65536);
  private ny=new Int32Array(65536);
  private width:number;
  private height:number;
  private margin:number;
  // Reused contact result; coordinates and velocities are Q16.
  x=0;y=0;vx=0;vy=0;
  constructor(worldW:number,worldH:number,ledges:Ledge[]){
    this.width=fromFloat(worldW);this.height=fromFloat(worldH);
    this.margin=Math.ceil((this.width+this.height)/256);
    for(const ledge of ledges)for(let i=1;i<ledge.points.length;i++){
      const a=ledge.points[i-1],b=ledge.points[i];
      const x=Math.round(a[0]*this.width),y=Math.round(a[1]*this.height);
      const dx=Math.round(b[0]*this.width)-x,dy=Math.round(b[1]*this.height)-y,length2=dx*dx+dy*dy;
      if(!length2)continue;
      const sign=(dx<0?-1:1)/Math.sqrt(length2);
      this.segments.push({x,y,dx,dy,length2,nx:fromFloat(dy*sign),ny:fromFloat(-dx*sign),ledge});
    }
    this.distance.fill(2147483647);
    for(const s of this.segments)for(let i=0;i<65536;i++){
      const x=(i&255)*this.width/255-s.x,y=(i>>>8)*this.height/255-s.y;
      const t=Math.max(0,Math.min(1,(x*s.dx+y*s.dy)/s.length2));
      const d=Math.round(Math.sqrt((x-t*s.dx)**2+(y-t*s.dy)**2));
      if(d<Math.abs(this.distance[i])){
        this.distance[i]=(x*s.nx+y*s.ny<0?-d:d);this.nx[i]=s.nx;this.ny[i]=s.ny;
      }
    }
  }
  private index(x:number,y:number){return clampInt(x*255/this.width+.5,0,255)+256*clampInt(y*255/this.height+.5,0,255);}
  sampleSdf(x:number,y:number){const i=this.index(x,y);return {distance:this.distance[i],nx:this.nx[i],ny:this.ny[i]};}
  resolveSweptLedges(px:number,py:number,x:number,y:number,slide=false){
    const dx=x-px,dy=y-py;
    this.x=x;this.y=y;this.vx=dx;this.vy=dy;
    if(Math.abs(this.distance[this.index(px,py)])>Math.abs(dx)+Math.abs(dy)+this.margin)return false;
    let first=2,hit:Segment|undefined;
    for(let i=0;i<this.segments.length;i++){
      const s=this.segments[i],den=dx*s.dy-dy*s.dx;
      if(!den||(s.ledge.oneWay&&den*(s.dx<0?-1:1)>=0))continue;
      const ax=s.x-px,ay=s.y-py;
      const t=(ax*s.dy-ay*s.dx)/den,u=(ax*dy-ay*dx)/den;
      if(t>=0&&t<=1&&u>=0&&u<=1&&t<first){first=t;hit=s;}
    }
    if(!hit)return false;
    const {nx,ny,ledge}=hit,dot=(dx*nx+dy*ny)/(SCALE*SCALE),side=dot>0?-1:1;
    this.x=Math.round(px+first*dx+side*2*nx/SCALE);
    this.y=Math.round(py+first*dy+side*2*ny/SCALE);
    this.vx=Math.trunc((dx-dot*nx)*(1-ledge.friction)-dot*nx*ledge.restitution);
    this.vy=Math.trunc((dy-dot*ny)*(1-ledge.friction)-dot*ny*ledge.restitution);
    if(slide){
      // Carry the unused tangential travel through contact, not through the wall.
      this.x+=Math.trunc((1-first)*(dx-dot*nx)*(1-ledge.friction));
      this.y+=Math.trunc((1-first)*(dy-dot*ny)*(1-ledge.friction));
      if(ledge.oneWay&&!hit.dy)this.vx+=Math.sign(this.x-hit.x-hit.dx/2)*Math.trunc(Math.abs(dy)/3);
    }
    return true;
  }
}
