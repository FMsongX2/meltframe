import type {CourseId,CoursePeg,CourseWheel,Ledge,Point} from './types';

// Stable recipe byte order.
export const courseIds:CourseId[]=['shelf','cascade','plinko','cascade3d'];
export const bowl:Ledge={oneWay:false,friction:.12,restitution:.18,points:[
  [.11,.835],[.14,.89],[.24,.935],[.38,.952],[.62,.952],[.76,.935],[.86,.89],[.89,.835]
]};
function rail(points:Point[],friction:number,restitution:number,oneWay=false):Ledge{
  return {points,friction,restitution,oneWay};
}
const four=[.26,.42,.58,.74],five=[.19,.345,.5,.655,.81];
const row=(xs:number[],cy:number,r:number,restitution:number):CoursePeg[]=>xs.map(cx=>({cx,cy,r,restitution}));
const grates=Array.from({length:4},(_,i)=>{
  const x=.24+i*.15;
  return rail([[x,.275],[x+.07,.275]],.15,.1,true);
});
const wheel:CourseWheel={cx:.5,cy:.605,radius:.115,blades:6,bladeThickness:.011,hubRadius:.022};
const cascade={width:540,height:960,spawnBox:{x0:.23,y0:.06,x1:.77,y1:.24},grates,wheel,
  ledges:[rail([[.08,.355],[.56,.425]],.06,.18),rail([[.92,.465],[.44,.525]],.06,.18),bowl],
  pegs:[...row(four,.745,.02,.55),...row(five,.8,.018,.55)]};
const plinko={width:540,height:960,spawnBox:{x0:.24,y0:.06,x1:.76,y1:.24},grates:[],wheel:null,
  ledges:[rail([[.06,.30],[.14,.835]],.08,.35),rail([[.94,.30],[.86,.835]],.08,.35),bowl],
  pegs:[.33,.43,.53,.63,.73].flatMap((y,i)=>row(i%2?four:five,y,.022,.6))};
export function getCourseSpec(id:CourseId,fallbackWidth:number,fallbackHeight:number,shelfLedges:Ledge[]){
  if(id==='shelf')return {id,width:fallbackWidth,height:fallbackHeight,spawnBox:{x0:0,y0:0,x1:1,y1:1},ledges:shelfLedges,pegs:[],wheel:null,grates:[]};
  if(id==='cascade3d')return {id,width:540,height:960,spawnBox:cascade.spawnBox,ledges:[],pegs:CASCADE3D_SPEC.pegs,wheel:CASCADE3D_SPEC.wheel,grates:[]};
  return {id,...(id==='cascade'?cascade:plinko)};
}
export function computeCoursePlacement(imgW:number,imgH:number,course:CourseId){
  if(course==='shelf')return {dx:0,dy:0,dw:1,dh:1};
  const {width,height,spawnBox:{x0,y0,x1,y1}}=course==='plinko'?plinko:cascade;
  const scale=Math.min((x1-x0)*width/imgW,(y1-y0)*height/imgH),dw=imgW*scale/width,dh=imgH*scale/height;
  return {dx:(x0+x1-dw)/2,dy:(y0+y1-dh)/2,dw,dh};
}

export const CASCADE3D_SPEC={
  cradle:{y:2.34,xHalf:.38,zHalf:.22,rods:[-.15,-.05,.05,.15],rodRadius:.008,frameRadius:.013},
  chutes:[{cx:-.24,cy:1.96,angle:-.30},{cx:.24,cy:1.56,angle:.30}].map(c=>({
    ...c,cos:Math.cos(c.angle),sin:Math.sin(c.angle),length:.78,zHalf:.24,rail:.22,height:.12,thickness:.046
  })),
  wheel:{cx:0,cy:1.08,cz:0,radius:.26,zHalf:.24,blades:6,bladeThickness:.024,hubRadius:.052},
  pegs:[...row([-.36,-.12,.12,.36],.72,.036,.58),...row([-.46,-.23,0,.23,.46],.54,.033,.58)].map(p=>({...p,zHalf:.26})),
  bowl:{floor:.08,base:.18,radius:.48,lip:.40,height:.445}
};
const {floor,base,radius,lip}=CASCADE3D_SPEC.bowl;
export const bowlFloorY=(r:number)=>floor+(lip-floor)*(Math.max(0,r-base)/(radius-base))**2;
export const bowlMaxR=(y:number)=>base+(radius-base)*Math.sqrt(Math.max(0,Math.min(1,(y-floor)/(lip-floor))));
