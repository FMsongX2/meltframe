import type {CourseId,CoursePeg,CourseWheel,Ledge,Point} from './types';

export const courseIds:CourseId[]=['shelf','cascade','plinko'];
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
  return {id,...(id==='cascade'?cascade:plinko)};
}
export function computeCoursePlacement(imgW:number,imgH:number,course:CourseId){
  if(course==='shelf')return {dx:0,dy:0,dw:1,dh:1};
  const {width,height,spawnBox:{x0,y0,x1,y1}}=course==='cascade'?cascade:plinko;
  const scale=Math.min((x1-x0)*width/imgW,(y1-y0)*height/imgH),dw=imgW*scale/width,dh=imgH*scale/height;
  return {dx:(x0+x1-dw)/2,dy:(y0+y1-dh)/2,dw,dh};
}
