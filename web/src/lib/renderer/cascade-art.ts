import {bowl,computeCoursePlacement,getCourseSpec} from '../physics/courses';
import {SCALE} from '../physics/fixed';
import type {CourseId} from '../physics/types';
export {computeCoursePlacement};

type Context=CanvasRenderingContext2D;
const W=540,H=960,tau=2*Math.PI;
const gold=['#8f6722','#fff2c6','#d8ad56','#915514','#ffe79a'];
function surface(width:number,height:number){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  return canvas.getContext('2d')!;
}
function stops(g:CanvasGradient,colors:string[]){
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g;
}
function shadow(c:Context){c.shadowColor='#47230c50';c.shadowBlur=10;c.shadowOffsetX=4;c.shadowOffsetY=7;}
function brass(c:Context,x:number,y:number,r:number){
  c.save();shadow(c);c.beginPath();c.arc(x,y,r,0,tau);
  c.fillStyle=stops(c.createRadialGradient(x-r*.34,y-r*.5,0,x,y,r),['#fffef7','#ffedaf','#deac4b','#8a5019','#ffdf82','#78430f']);
  c.fill();c.restore();c.beginPath();c.arc(x,y,r*.78,3.5,5.6);c.strokeStyle='#fff9dc';c.lineWidth=1.2;c.stroke();
}
function glassPath(){
  const path=new Path2D();
  for(const [x,y] of bowl.points)path.lineTo(x*W,y*H);
  path.bezierCurveTo(420,818,120,818,.11*W,.835*H);path.closePath();return path;
}
export function createCascadeBackplate(course:CourseId,width:number,height:number){
  const c=surface(width,height),spec=getCourseSpec(course,W,H,[]);
  c.scale(width/W,height/H);
  c.fillStyle=stops(c.createLinearGradient(0,0,W,H),['#ece2d4','#faf3e8','#cbb9a2']);c.fillRect(0,0,W,H);
  c.fillStyle=stops(c.createRadialGradient(240,390,180,270,480,600),['#fff0','#88582b0a','#57361347']);c.fillRect(0,0,W,H);
  c.lineCap='round';c.lineJoin='round';
  c.save();shadow(c);c.strokeStyle=stops(c.createLinearGradient(96,0,444,0),gold);c.lineWidth=3;
  for(const side of [-1,1]){
    c.beginPath();c.moveTo(270+side*174,116);c.quadraticCurveTo(270+side*174,228,270+side*140,264);c.stroke();
    brass(c,270+side*174,116,6);
  }
  for(const bar of spec.grates){
    const x=bar.points[0][0]*W,y=bar.points[0][1]*H;
    c.strokeStyle=stops(c.createLinearGradient(0,y-2,0,y+3),gold);c.lineWidth=5;
    c.beginPath();c.moveTo(x,y);c.lineTo(bar.points[1][0]*W,y);c.stroke();
  }
  c.restore();
  for(const ledge of spec.ledges){
    if(ledge===bowl)continue;
    const [[u,v],[s,t]]=ledge.points,dx=(s-u)*W,dy=(t-v)*H,length=Math.hypot(dx,dy);
    c.save();c.translate(u*W,v*H);c.rotate(Math.atan2(dy,dx));if(dx<0)c.scale(1,-1);
    const depth=course==='plinko'?9:19;
    c.save();shadow(c);c.beginPath();c.roundRect(0,0,length,depth,4);
    c.fillStyle=stops(c.createLinearGradient(0,0,0,depth),['#fffefa','#ede5d9','#fffaf2','#b09b85']);c.fill();c.restore();
    c.save();c.clip();
    for(let i=0;i<length;i+=31){
      const k=10+Math.sin(i)*18;c.beginPath();c.moveTo(i,0);c.lineTo(i+k*.4,depth*.45);
      c.lineTo(i+k*.3,depth*.62);c.lineTo(i+k,depth);c.strokeStyle=i%2?'#bd87378a':'#92857844';c.lineWidth=.9;c.stroke();
    }
    c.fillStyle=stops(c.createLinearGradient(0,0,length,0),gold);c.fillRect(0,0,length,2);c.fillRect(0,depth-3,length,3);c.restore();c.restore();
  }
  for(const peg of spec.pegs)brass(c,peg.cx*W,peg.cy*H,peg.r*W);
  c.save();shadow(c);c.fillStyle='#65503b33';c.beginPath();c.ellipse(270,918,119,9,0,0,tau);c.fill();c.restore();
  c.fillStyle='#ecfcff38';c.fill(glassPath());c.beginPath();c.ellipse(270,.835*H,210.6,12,0,0,tau);
  c.strokeStyle='#fffaf1da';c.lineWidth=3;c.stroke();
  return c.canvas;
}
export function buildCourseForegroundCanvas(sourceForeground:CanvasImageSource,imgW:number,imgH:number,course:CourseId,width:number,height:number){
  const c=surface(width,height),{dx,dy,dw,dh}=computeCoursePlacement(imgW,imgH,course);
  c.imageSmoothingQuality='high';c.drawImage(sourceForeground,dx*width,dy*height,dw*width,dh*height);return c.canvas;
}
export function drawCascadeOverlay(c:Context,course:CourseId,wheelAngle:number,width:number,height:number,totalImpacts:number,meltedRatio:number){
  if(course==='shelf')return;
  c.clearRect(0,0,width,height);c.save();c.scale(width/W,height/H);
  const {wheel}=getCourseSpec(course,W,H,[]);
  if(wheel){
    const r=wheel.radius*W,b=wheel.bladeThickness*W;
    c.save();c.translate(wheel.cx*W,wheel.cy*H);c.rotate(wheelAngle/SCALE);
    for(let i=0;i<wheel.blades;i++){
      c.save();shadow(c);c.fillStyle=stops(c.createLinearGradient(0,-b/2,0,b/2),gold);
      c.beginPath();c.roundRect(0,-b/2,r,b,2);c.fill();c.restore();
      c.fillStyle='#fff9da';c.fillRect(9,-b/2,r-11,.9);c.fillStyle='#8f6722';c.fillRect(r-4,-b*.75,4,b*1.5);
      c.rotate(tau/wheel.blades);
    }
    brass(c,0,0,wheel.hubRadius*W);brass(c,0,0,5);c.fillStyle='#59320c';c.fillRect(-3,-.8,6,1.6);c.restore();
  }
  const glass=glassPath();c.lineJoin='round';
  c.fillStyle=stops(c.createLinearGradient(60,0,480,0),['#f7ffffb5','#afddf224','#fff4','#f0ffff0a','#ffffff18','#97bfca4a','#fff9']);c.fill(glass);
  c.strokeStyle='#faffffcc';c.lineWidth=4;c.stroke(glass);
  c.beginPath();c.moveTo(82,821);c.bezierCurveTo(95,878,157,905,247,904);c.moveTo(445,837);c.quadraticCurveTo(438,861,404,876);
  c.strokeStyle='#ffffffbd';c.lineWidth=5;c.lineCap='round';c.stroke();
  c.beginPath();c.moveTo(.89*W,.835*H);c.bezierCurveTo(420,818,120,818,.11*W,.835*H);
  c.strokeStyle=stops(c.createLinearGradient(60,0,480,0),gold);c.lineWidth=5;c.stroke();
  c.fillStyle='#372719c9';c.beginPath();c.roundRect(150,15,240,34,17);c.fill();
  c.font='500 16px system-ui';c.textAlign='center';c.fillStyle='#fff4d8';c.fillText(`${totalImpacts} impacts · ${Math.round(meltedRatio*100)}%`,270,38);c.restore();
}
