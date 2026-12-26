import {CASCADE3D_SPEC,bowlFloorY} from '../physics/courses';
import {SCALE} from '../physics/fixed';
import {buildInflatedMesh} from '../physics/inflate3d';
import {materialIds} from '../physics/materials';
import {MASK_H,MASK_W} from '../physics/pbf';
import type {SimulationSnapshot} from '../physics/types';
import type {Scene} from '../prep';
import {defaultOrbit,fov,lookAt,multiply,orbitCameraEye,perspective,rotationZ,translation} from './mat4';

const {wheel,cradle,pegs,chutes,bowl}=CASCADE3D_SPEC;
const solidVertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 coord;
uniform mat4 vp,model;
out vec3 world,N;
out vec2 uv;
void main(){
  world=(model*vec4(position,1.)).xyz; N=mat3(model)*normal;uv=coord;
  gl_Position=vp*vec4(world,1.);
}`;
const solidFragment=`#version 300 es
precision highp float;
in vec3 world,N;
in vec2 uv;
uniform int kind;
uniform float front;
uniform vec3 eye;
uniform sampler2D photo,holes;
out vec4 color;
float stripe(float v,float center,float width){return 1.-smoothstep(0.,width,abs(v-center));}
void main(){
  vec3 n=normalize(N),v=normalize(eye-world),l=normalize(vec3(-.55,.82,.62)),r=reflect(-v,n);
  float fres=pow(1.-clamp(abs(dot(n,v)),0.,1.),3.);
  float light=max(dot(n,l),0.),spec=pow(max(dot(n,normalize(v+l)),0.),60.);
  float panel=stripe(r.y,.62,.16)+stripe(r.x,-.65,.09)*.66;
  vec3 gold=mix(vec3(.55,.388,.125),vec3(.96,.85,.54),.24+.48*light+.24*r.y);
  gold+=vec3(1.,.88,.55)*(.56*panel+.8*spec+.36*fres)-.19*stripe(r.y,-.16,.18);
  if(kind==0){color=vec4(gold,1.);return;}
  if(kind==1){
    vec3 p=world*24.;float a=p.x*.7+p.z+sin(p.y+p.x*.4)+.26*sin(3.*p.z+p.x*2.)+.06*sin(9.*p.x+p.y);
    vec3 stone=vec3(.98,.937,.84)*(.70+.31*light+.042*sin(a*2.))+.17*spec;
    color=vec4(mix(stone,gold,.84*stripe(sin(a),0.,.16)),1.);return;
  }
  if(kind==2){
    float edge=2.36+.6*front-world.y-.013*sin(24.*world.x+12.*world.z);
    if(edge<0.||texture(holes,(world.xy-vec2(-.35,2.36))/vec2(.7,.6)).r>.48)discard;
    vec3 pigment=texture(photo,uv).rgb;
    vec3 lit=pigment*(.71+.38*light)+.33*spec+.07*panel+.14*fres;
    if(front<.999)lit=mix(lit,vec3(1.,.64,.19),.86*(1.-smoothstep(0.,.014,edge)));
    color=vec4(lit,1.);return;
  }
  if(kind==3){
    color=vec4(mix(vec3(.62,.84,.91),vec3(1.,.99,.96),.5+fres*.5),min(.88,.085+.6*fres+.46*panel+spec));return;
  }
  float dist=length(world.xz);
  vec3 floorColor=mix(vec3(.91,.855,.78),vec3(.796,.725,.635),smoothstep(0.,4.,dist));
  color=vec4(floorColor*(1.-.28*exp(-dist*dist*7.)-.16*exp(-dist*dist*29.)),1.);
}`;
const liquidVertex=`#version 300 es
layout(location=0) in vec4 particle;
layout(location=1) in vec4 pigment;
uniform mat4 view,projection;
out vec2 localUV;
out vec4 dye;
out vec3 center;
out float radius;
void main(){
  localUV=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  center=(view*vec4(particle.xyz,1.)).xyz;dye=pigment;
  radius=.024*smoothstep(0.,.65,particle.w);
  gl_Position=projection*vec4(center+vec3(localUV*radius,0.),1.);
}`;
const liquidFragment=`#version 300 es
precision highp float;
in vec2 localUV;
in vec4 dye;
in vec3 center;
in float radius;
uniform mat4 projection;
uniform int material;
out vec4 color;
void main(){
  float d=dot(localUV,localUV);if(d>1.)discard;
  vec3 n=normalize(vec3(localUV,sqrt(1.-d)));
  vec4 clip=projection*vec4(center+n*radius,1.);
  gl_FragDepth=.5+.5*clip.z/clip.w;
  vec3 v=normalize(-center),l=normalize(vec3(-.53,.67,.48)),r=reflect(-v,n);
  float f=pow(1.-clamp(dot(n,v),0.,1.),3.);
  float spec=pow(max(0.,dot(n,normalize(l+v))),82.);
  float glint=pow(max(0.,dot(r,normalize(vec3(.74,.3,.55)))),55.);
  float light=max(0.,dot(n,l));vec3 p=dye.yzw;
  vec3 studio=mix(vec3(.13,.11,.14),vec3(.92,.96,1.),smoothstep(-.22,.12,r.y));
  studio+=.52*smoothstep(.91,.99,abs(r.x));
  vec3 rgb=p*(.74+.31*light);
  if(material==0)rgb=mix(rgb,vec3(.7,.91,1.),.36)+.45*f+.15*studio;
  if(material==1)rgb=mix(rgb,vec3(1.,.48,.055),.42)+vec3(.32,.18,.025)*d;
  if(material==2)rgb=mix(rgb,studio,.84);
  if(material==3){rgb*=1.1+.09*sin(n.y*17.+sin(n.x*9.)*3.);spec*=.22;}
  if(material==4)rgb+=vec3(1.,.32,.035)*(.19*dye.x+.72*d*d);
  if(material==5){rgb+=p*(.31*d+.13*max(0.,-dot(n,l)))+vec3(1.,.68,.65)*(.25*f+.58*glint);}
  color=vec4(rgb+spec*.83+studio*f*.26,1.);
}`;

// Hardware is batched by finish. Only the wheel model changes per tick.
function hardware(){
  const gold:number[]=[],stone:number[]=[],rotor:number[]=[],glass:number[]=[],floor:number[]=[];
  function box(out:number[],cx:number,cy:number,cz:number,w:number,h:number,d:number,angle=0){
    const c=Math.cos(angle),s=Math.sin(angle);
    for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
      const n=[0,0,0];n[axis]=sign;
      for(const corner of [0,1,3,0,3,2]){
        const p=n.slice();p[(axis+1)%3]=corner&1?sign:-sign;p[(axis+2)%3]=corner&2?1:-1;
        const x=p[0]*w/2,y=p[1]*h/2;
        out.push(cx+x*c-y*s,cy+x*s+y*c,cz+p[2]*d/2,n[0]*c-n[1]*s,n[0]*s+n[1]*c,n[2]);
      }
    }
  }
  // Sweep a radius/axial profile around X, Y or Z. The profile includes
  // end faces and narrow chamfers so cylinders catch the studio lights.
  type Profile=[number,number][];
  function revolve(out:number[],axis:number,x:number,y:number,z:number,profile:Profile,segments=32){
    for(let j=1;j<profile.length;j++){
      const [r0,t0]=profile[j-1],[r1,t1]=profile[j],a=t1-t0,b=r0-r1;
      for(let i=0;i<segments;i++)for(const k of [0,1,3,0,3,2]){
        const theta=2*Math.PI*(i+(k&1))/segments,c=Math.cos(theta),s=Math.sin(theta),r=k&2?r1:r0,t=k&2?t1:t0;
        if(axis===0)out.push(x+t,y+r*c,z+r*s,b,a*c,a*s);
        if(axis===1)out.push(x+r*s,y+t,z+r*c,a*s,b,a*c);
        if(axis===2)out.push(x+r*c,y+r*s,z+t,a*c,a*s,b);
      }
    }
  }
  function rod(out:number[],axis:number,x:number,y:number,z:number,r:number,h:number){
    const bevel=Math.min(r*.17,h*.25);
    revolve(out,axis,x,y,z,[[0,-h],[r-bevel,-h],[r,-h+bevel],[r,h-bevel],[r-bevel,h],[0,h]]);
  }
  for(const z of cradle.rods)rod(gold,0,0,cradle.y,z,cradle.rodRadius,cradle.xHalf);
  for(const sign of [-1,1]){
    rod(gold,0,0,cradle.y,sign*cradle.zHalf,cradle.frameRadius,cradle.xHalf);
    rod(gold,2,sign*cradle.xHalf,cradle.y,0,cradle.frameRadius,cradle.zHalf);
  }
  for(const p of pegs)rod(gold,2,p.cx,p.cy,0,p.r,p.zHalf);
  for(const ramp of chutes){
    const {cx,cy,cos,sin,angle,length,thickness,zHalf,height,rail}=ramp;
    const strip=(out:number[],y:number,z:number,h:number,d:number)=>box(out,cx-y*sin,cy+y*cos,z,length,h,d,angle);
    strip(stone,-thickness/2,0,thickness,zHalf*2);
    for(const sign of [-1,1]){
      strip(glass,height/2,sign*(rail+.005),height,.01);
      strip(gold,height,sign*(rail+.005),.006,.013);
      for(const y of [-.006,.006-thickness]){
        strip(gold,y,sign*zHalf,.011,.009);strip(gold,y,sign*(zHalf+.004),.006,.005);
      }
    }
  }
  for(let k=0;k<wheel.blades;k++){
    const angle=k*Math.PI*2/wheel.blades,r=wheel.radius/2;
    box(rotor,r*Math.cos(angle),r*Math.sin(angle),0,wheel.radius,wheel.bladeThickness,2*wheel.zHalf,angle);
  }
  rod(rotor,2,0,0,0,wheel.hubRadius,wheel.zHalf+.012);
  for(const sign of [-1,1])rod(rotor,2,0,0,sign*(wheel.zHalf+.016),wheel.hubRadius*.65,.009);
  const shell:Profile=[[0,bowl.floor-.028],[bowl.base,bowl.floor-.028]],rim:Profile=[];
  for(let i=0;i<=40;i++){
    const r=bowl.base+(bowl.radius-bowl.base)*i/40;
    shell.push([r+.009,bowlFloorY(r)-.012]);
  }
  shell.push([bowl.radius+.009,bowl.height],[bowl.radius,bowl.height]);
  for(let i=40;i>=0;i--){const r=bowl.base+(bowl.radius-bowl.base)*i/40;shell.push([r,bowlFloorY(r)]);}
  shell.push([0,bowl.floor]);revolve(glass,1,0,0,0,shell,96);
  for(let i=0;i<=12;i++)rim.push([bowl.radius+.005+.009*Math.cos(i*Math.PI/6),bowl.height+.009*Math.sin(i*Math.PI/6)]);
  revolve(gold,1,0,0,0,rim,96);
  box(floor,0,.04,0,28,.02,28);
  return {gold,stone,rotor,glass,floor};
}

function pipeline(gl:WebGL2RenderingContext,scene:Scene){
  function program(vertex:string,fragment:string){
    const p=gl.createProgram()!;
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
      const shader=gl.createShader(type)!;gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)??'Shader compilation failed');
      gl.attachShader(p,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p)??'Shader link failed');
    return p;
  }
  const solid=program(solidVertex,solidFragment),fluid=program(liquidVertex,liquidFragment);
  const wall=program(`#version 300 es
  void main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.,.9999,1.);}`,
  `#version 300 es
  precision highp float;out vec4 color;
  void main(){color=vec4(mix(vec3(.796,.725,.635),vec3(.925,.886,.831),gl_FragCoord.y/960.),1.);}`);
  const loc=(name:string)=>gl.getUniformLocation(solid,name),model=loc('model'),kind=loc('kind'),vp=loc('vp'),eyeLoc=loc('eye'),front=loc('front');
  const viewLoc=gl.getUniformLocation(fluid,'view'),mat=gl.getUniformLocation(fluid,'material');
  const projection=perspective(fov,9/16,.08,32),identity=translation(0,0,0);
  gl.useProgram(fluid);gl.uniformMatrix4fv(gl.getUniformLocation(fluid,'projection'),false,projection);
  gl.useProgram(solid);gl.uniform1i(loc('holes'),1);
  function texture(unit:number){
    gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  }
  texture(0);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,scene.foreground);
  texture(1);gl.texStorage2D(gl.TEXTURE_2D,1,gl.R8,MASK_W,MASK_H);
  function vao(){const v=gl.createVertexArray();gl.bindVertexArray(v);return v;}
  function buffer(data:Float32Array){
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,data as Float32Array<ArrayBuffer>,gl.STATIC_DRAW);
  }
  function attr(index:number,n:number,stride=0,offset=0){gl.enableVertexAttribArray(index);gl.vertexAttribPointer(index,n,gl.FLOAT,false,stride,offset);}
  function batch(data:number[],finish:number){
    const v=vao(),count=data.length/6;buffer(new Float32Array(data));attr(0,3,24);attr(1,3,24,12);
    return ()=>{gl.bindVertexArray(v);gl.uniform1i(kind,finish);gl.drawArrays(gl.TRIANGLES,0,count);};
  }
  const parts=hardware(),gold=batch(parts.gold,0),stone=batch(parts.stone,1),rotor=batch(parts.rotor,0),glass=batch(parts.glass,3),floor=batch(parts.floor,4);
  const {width,height}=scene.meta,photo=vao();
  const mesh=buildInflatedMesh(scene.foreground.getContext('2d')!.getImageData(0,0,width,height).data,width,height);
  buffer(mesh.positions);attr(0,3);buffer(mesh.normals);attr(1,3);buffer(mesh.uvs);attr(2,2);
  const count=mesh.indices.length;gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
  const drops=vao(),particles=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,particles);
  for(let i=0;i<2;i++){attr(i,4,32,16*i);gl.vertexAttribDivisor(i,1);}
  gl.enable(gl.DEPTH_TEST);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  let previous:SimulationSnapshot|undefined;
  return (frame:SimulationSnapshot,orbit:typeof defaultOrbit)=>{
    if(previous!==frame){
      gl.bindBuffer(gl.ARRAY_BUFFER,particles);gl.bufferData(gl.ARRAY_BUFFER,frame.particles as Float32Array<ArrayBuffer>,gl.DYNAMIC_DRAW);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,MASK_W,MASK_H,gl.RED,gl.UNSIGNED_BYTE,frame.mask as Uint8Array<ArrayBuffer>);
      previous=frame;
    }
    const {yaw,pitch,distance,targetY}=orbit,eye=orbitCameraEye(yaw,pitch,distance,targetY),view=lookAt(eye,[0,targetY,0]);
    gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(wall);gl.bindVertexArray(null);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.useProgram(solid);gl.uniformMatrix4fv(vp,false,multiply(projection,view));gl.uniform3fv(eyeLoc,eye);
    gl.uniformMatrix4fv(model,false,identity);floor();stone();gold();
    gl.uniformMatrix4fv(model,false,multiply(translation(wheel.cx,wheel.cy,wheel.cz),rotationZ(frame.wheelAngle/SCALE)));rotor();
    gl.uniformMatrix4fv(model,false,identity);
    if(frame.meltFrontY!==0){
      gl.uniform1f(front,frame.meltFrontY??1);gl.uniform1i(kind,2);gl.bindVertexArray(photo);gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
    }
    gl.useProgram(fluid);gl.uniformMatrix4fv(viewLoc,false,view);gl.uniform1i(mat,materialIds.indexOf(frame.material));
    gl.bindVertexArray(drops);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,frame.particleCount);
    gl.useProgram(solid);gl.enable(gl.BLEND);gl.depthMask(false);glass();gl.depthMask(true);gl.disable(gl.BLEND);
  };
}

export function createFluidRenderer3D(host:HTMLElement,scene:Scene,onRestore:()=>void){
  const make=(height=960)=>{const c=document.createElement('canvas');c.width=540;c.height=height;return c;};
  const original=make(),gl=original.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:true});
  const hud=make(64).getContext('2d')!;hud.canvas.style.cssText='height:6.66667%;pointer-events:none';
  let canvas=original,draw:ReturnType<typeof pipeline>|undefined,lost=false,capturing=false;
  let output:CanvasRenderingContext2D|undefined,last:SimulationSnapshot|undefined,orbit={...defaultOrbit};
  function mount(){
    draw=undefined;
    if(gl)try{draw=pipeline(gl,scene);canvas=original;}catch(error){console.error(error);}
    if(!draw){
      canvas=make();const ctx=canvas.getContext('2d')!;ctx.fillStyle='#ece2d4';ctx.fillRect(0,0,540,960);
      ctx.fillStyle='#463221';ctx.textAlign='center';ctx.font='20px sans-serif';ctx.fillText('3D Cascade requires WebGL2.',270,470);
      ctx.fillText('Try Golden Cascade in this browser.',270,505);
    }
    host.replaceChildren(canvas,hud.canvas);
  }
  function composite(){
    output??=make().getContext('2d')!;output.drawImage(canvas,0,0);output.drawImage(hud.canvas,0,0);return output.canvas;
  }
  function redraw(){
    if(!last||lost)return;
    draw?.(last,orbit);if(capturing)composite();
  }
  function setOrbit(yaw:number,pitch:number,distance=orbit.distance){
    orbit={yaw:yaw%(2*Math.PI),pitch:Math.max(.035,Math.min(.85,pitch)),distance:Math.max(3,Math.min(8,distance)),targetY:defaultOrbit.targetY};redraw();
  }
  const lose=(e:Event)=>{e.preventDefault();lost=true;};
  const restore=()=>{last=undefined;mount();lost=false;onRestore();};
  mount();original.addEventListener('webglcontextlost',lose);original.addEventListener('webglcontextrestored',restore);
  return {
    setOrbit,getOrbit:()=>({...orbit}),resetOrbit(){orbit={...defaultOrbit};redraw();},
    render(frame:SimulationSnapshot){
      last=frame;hud.clearRect(0,0,540,64);hud.font='600 17px system-ui';hud.textAlign='center';
      const label=`${frame.audio.totalImpacts} impacts · ${Math.round(100*frame.meltedRatio)}%`,w=hud.measureText(label).width+36;
      hud.fillStyle='rgba(40,29,19,.79)';hud.beginPath();hud.roundRect(270-w/2,12,w,38,19);hud.fill();
      hud.fillStyle='#fff5d8';hud.fillText(label,270,37);redraw();
    },
    getCaptureCanvas(){capturing=true;return composite();},stopCapture(){capturing=false;},
    exportPng:()=>new Promise<Blob|null>(resolve=>composite().toBlob(resolve,'image/png')),
    dispose(){original.removeEventListener('webglcontextlost',lose);original.removeEventListener('webglcontextrestored',restore);gl?.getExtension('WEBGL_lose_context')?.loseContext();canvas.remove();hud.canvas.remove();}
  };
}
