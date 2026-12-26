type Vec3=[number,number,number];
export const defaultOrbit={yaw:.34,pitch:.22,distance:4.65,targetY:1.48};
export const fov=.76;
export function orbitCameraEye(yaw:number,pitch:number,dist:number,targetY:number):Vec3{
  const radius=dist*Math.cos(pitch);
  return [radius*Math.sin(yaw),targetY+dist*Math.sin(pitch),radius*Math.cos(yaw)];
}
export function perspective(angle:number,aspect:number,near:number,far:number){
  const f=1/Math.tan(angle/2),d=1/(near-far);
  return Float32Array.of(f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*d,-1, 0,0,2*far*near*d,0);
}
function cross(a:Vec3,b:Vec3):Vec3{return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function unit(a:Vec3):Vec3{const n=Math.hypot(...a);return [a[0]/n,a[1]/n,a[2]/n];}
function dot(a:Vec3,b:Vec3){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
export function lookAt(eye:Vec3,target:Vec3,up:Vec3=[0,1,0]){
  const z=unit([eye[0]-target[0],eye[1]-target[1],eye[2]-target[2]]),x=unit(cross(up,z)),y=cross(z,x);
  return Float32Array.of(x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1);
}
export function multiply(a:Float32Array,b:Float32Array){
  const out=new Float32Array(16);
  for(let i=0;i<16;i++){
    const r=i%4,c=i-r;out[i]=a[r]*b[c]+a[r+4]*b[c+1]+a[r+8]*b[c+2]+a[r+12]*b[c+3];
  }
  return out;
}
export function translation(x:number,y:number,z:number){return Float32Array.of(1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1);}
export function rotationZ(angle:number){const c=Math.cos(angle),s=Math.sin(angle);return Float32Array.of(c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1);}
export function scale(x:number,y:number,z:number){return Float32Array.of(x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1);}
