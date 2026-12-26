import {CASCADE3D_SPEC,bowlFloorY} from '../physics/courses';
import {SCALE} from '../physics/fixed';
import {buildInflatedMesh} from '../physics/inflate3d';
import {meshBounds} from '../physics/glb3d';
import {materialIds,materials} from '../physics/materials';
import {MASK_H,MASK_W} from '../physics/pbf';
import type {SimulationSnapshot} from '../physics/types';
import type {Scene} from '../prep';
import {defaultOrbit,fov,lookAt,multiply,orbitCameraEye,perspective,rotationZ,translation} from './mat4';

const {wheel,cradle,pegs,chutes,bowl}=CASCADE3D_SPEC;
const solidVertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 coord;
layout(location=3) in vec4 aColor;
out vec4 vColor;
uniform mat4 vp,model;
out vec3 world,N;
out vec2 uv;
void main(){
  world=(model*vec4(position,1.)).xyz; N=mat3(model)*normal;uv=coord;
  vColor=aColor;
  gl_Position=vp*vec4(world,1.);
}`;
const solidFragment=`#version 300 es
precision highp float;
in vec3 world,N;
in vec2 uv;
in vec4 vColor;
uniform int kind,useVertexColor;
uniform vec2 meshYRange;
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
    float wave=.035*sin(14.*world.x+9.*world.z)+.022*cos(18.*world.z-11.*world.x);
    float edge=meshYRange.x+meshYRange.y*front-world.y+wave*meshYRange.y;
    vec2 maskUV=(world.xy-vec2(-.35,meshYRange.x))/vec2(.7,meshYRange.y);
    if((front<1.&&edge<0.)||texture(holes,maskUV).r>.48)discard;
    vec3 pigment=useVertexColor==1?vColor.rgb:texture(photo,uv).rgb;
    vec3 lit=pigment*(.74+.36*light)+.33*spec+.06*panel+(.12+.32*panel)*fres;
    if(front<1.){
      float rim=1.-smoothstep(0.,.022,edge);
      float shimmer=.5+.5*sin(61.*world.x-44.*world.z+front*29.);
      lit=mix(lit,vec3(1.,.38+.28*shimmer,.065),.9*rim);
      lit+=vec3(1.,.86,.42)*stripe(edge,.004,.004)*(.55+.4*fres);
    }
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
uniform float radius;
out float phase;
void main(){
  localUV=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  center=(view*vec4(particle.xyz,1.)).xyz;dye=pigment;
  phase=particle.w;
  gl_Position=phase<=.001?vec4(2.,2.,0.,1.):projection*vec4(center+vec3(localUV*radius,0.),1.);
}`;
const sphere=(front=false)=>`#version 300 es
precision highp float;
in vec2 localUV;
in vec4 dye;
in vec3 center;
in float phase;
uniform float radius;
uniform mat4 projection;
uniform int material;
uniform float grain,refraction;
uniform sampler2D sceneColor;
${front?`layout(location=0) out float outDepth;
layout(location=1) out vec4 albedo;
layout(location=2) out vec4 meta;`:'layout(location=0) out vec4 color;'}
void main(){
  float d=dot(localUV,localUV);if(d>1.)discard;
  vec3 n=vec3(localUV,sqrt(1.-d)),surfPos=center+n*radius;
  vec4 clip=projection*vec4(surfPos,1.);
  gl_FragDepth=.5+.5*clip.z/clip.w;
`;
const frontFragment=sphere(true)+`
  outDepth=-surfPos.z;
  albedo=vec4(dye.yzw,1.);
  meta=vec4(n.xy*.5+.5,dye.x,1.);
}`;
const thicknessFragment=sphere()+`
  float w=pow(max(1.-d,0.),2.)*.28*smoothstep(0.,.65,phase);
  color=vec4(dye.yzw*w,w);
}`;
// Shared material response for fused surfaces and analytical spheres.
const opticsBody=`
  vec3 body=pigment*(.72+.45*diffuse);
  vec3 rgb;
  if(material==2){
    rgb=mix(body*1.12,studio*mix(vec3(1.),max(pigment,vec3(.38)),.65),.64);
    f*=.48;
  }else if(material==3){
    rgb=body*(1.10+.06*sin(19.*n.y+3.*sin(n.x*9.)));
    spec*=.45;f*=.25;
  }else{
    float opacity=.54;
    if(material==0){body=mix(body,vec3(.65,.90,1.),.08);opacity=.20;spec*=1.22;}
    if(material==1){
      body=mix(body,vec3(1.,.64,.18),.15);
      through*=vec3(1.,.92,.78)*mix(vec3(1.),max(pigment,vec3(.3)),.38);
    }
    if(material==5){
      opacity=.68;through*=mix(vec3(1.),max(pigment,vec3(.3)),.55);
      spec+=.36*pow(max(dot(r,normalize(vec3(-.68,.22,.7))),0.),48.);
    }
    rgb=mix(through,body,mix(opacity+.12*min(1.,depth),.98,grain));
    rgb+=body*(.28*edge+.22*max(0.,-dot(n,l)))*min(depth,1.);
    if(material==4){rgb+=vec3(1.,.32,.035)*(.18*heat+.92*edge*edge);f*=.35;}
  }
  float sparkle=smoothstep(.35,1.,grain);
  color=vec4(mix(rgb,studio,.75*f)+spec+(.72+1.35*sparkle)*glint+.15*edge*edge*sparkle,1.);
}`;
const liquidFragment=sphere()+`
  vec3 v=normalize(-center),l=normalize(vec3(-.53,.67,.48)),r=reflect(-v,n);
  float edge=1.-clamp(dot(n,v),0.,1.),f=pow(edge,3.);
  float spec=.83*pow(max(0.,dot(n,normalize(l+v))),82.);
  float glint=pow(max(0.,dot(r,normalize(vec3(.74,.3,.55)))),145.);
  float diffuse=max(0.,dot(n,l)),heat=dye.x,depth=n.z;
  vec3 pigment=dye.yzw;
  vec3 studio=mix(vec3(.13,.11,.14),vec3(.92,.96,1.),smoothstep(-.22,.12,r.y));
  studio+=.52*smoothstep(.91,.99,abs(r.x));
  vec2 uv=gl_FragCoord.xy/vec2(540.,960.);
  vec3 through=texture(sceneColor,clamp(uv-n.xy*refraction*vec2(1.,.5625),.002,.998)).rgb;
`+opticsBody;

const screenVertex=`#version 300 es
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
const screen=`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
uniform sampler2D field;
const vec2 pixel=1./vec2(540.,960.);
`;
const bilateral=screen+`
out float depth;
uniform vec2 axis;
uniform int kernel;
uniform float sigmaZ;
void main(){
  float z=texture(field,uv).r;
  depth=z;
  if(z<=0.)return;
  float sum=z,total=1.;
  for(int i=-kernel;i<=kernel;i++){
    if(i==0)continue;
    float other=texture(field,uv+pixel*axis*float(i)).r;
    if(other<=0.||abs(z-other)>sigmaZ)continue;
    float spatial=float(i)/float(kernel),delta=(other-z)/sigmaZ;
    float w=exp(-2.*spatial*spatial-1.5*delta*delta);
    sum+=w*other;total+=w;
  }
  depth=sum/total;
}`;
const compositeFragment=screen+`
out vec4 color;
uniform sampler2D sceneColor,sceneDepth,albedo,thickTex,metaTex;
uniform vec2 projScale,projZ;
uniform float grain,refraction;
uniform vec3 absorption;
uniform int material;
vec3 positionAt(vec2 p,float z){return vec3((p*2.-1.)*z/projScale,-z);}
vec3 tangent(vec2 stepUV,float z,vec3 p){
  float a=texture(field,uv-stepUV).r,b=texture(field,uv+stepUV).r;
  // Average centered slopes at two scales only inside a continuous surface.
  bool left=abs(z-a)<.035,right=abs(z-b)<.035;
  if(left&&right){
    vec3 nearSlope=(positionAt(uv+stepUV,b)-positionAt(uv-stepUV,a))*.5;
    vec2 span=2.*stepUV;
    float c=texture(field,uv-span).r,d=texture(field,uv+span).r;
    if(abs(c-a)<.035&&abs(d-b)<.035)
      return .5*nearSlope+.125*(positionAt(uv+span,d)-positionAt(uv-span,c));
    return nearSlope;
  }
  if(!left&&!right)return positionAt(uv+stepUV,z)-p;
  if(left)return p-positionAt(uv-stepUV,a);
  return positionAt(uv+stepUV,b)-p;
}
void main(){
  float z=texture(field,uv).r,opaque=texture(sceneDepth,uv).r;
  if(z<=0.){color=texture(sceneColor,uv);gl_FragDepth=opaque;return;}
  gl_FragDepth=min(opaque,.5+.5*(projZ.x*(-z)+projZ.y)/z);
  vec3 p=positionAt(uv,z);
  vec4 meta=texture(metaTex,uv);
  float heat=meta.b;
  vec2 beadXY=meta.rg*2.-1.;
  vec3 bead=normalize(vec3(beadXY,sqrt(max(0.,1.-dot(beadXY,beadXY)))));
  vec3 n=bead;
  if(grain<.96){
    vec3 dx=tangent(vec2(pixel.x,0.),z,p),dy=tangent(vec2(0.,pixel.y),z,p);
    n=normalize(mix(normalize(cross(dx,dy)),bead,smoothstep(.62,.96,grain)));
  }
  vec4 thick=texture(thickTex,uv);
  vec3 front=texture(albedo,uv).rgb;
  vec3 pigment=mix(front,thick.rgb/max(thick.a,.001),.18*smoothstep(.001,.08,thick.a)*(1.-smoothstep(.45,.90,grain)));
  vec3 v=normalize(-p),l=normalize(vec3(-.53,.67,.48)),r=reflect(-v,n);
  float edge=1.-clamp(dot(n,v),0.,1.),f=.055+.945*pow(edge,3.5);
  float diffuse=max(dot(n,l),0.);
  vec2 panel=abs(vec2(dot(r,normalize(vec3(.48,0.,.53))),r.y-l.y));
  float softbox=(1.-smoothstep(.24,.30,panel.x))*(1.-smoothstep(.065,.105,panel.y))*smoothstep(.75,.9,dot(r,l));
  vec3 h=normalize(l+v);
  float spec=.58*softbox+.24*pow(max(dot(n,h),0.),36.)+.90*pow(max(dot(n,h),0.),140.);
  float glint=pow(max(dot(r,normalize(vec3(.74,.3,.55))),0.),145.);
  vec3 studio=mix(vec3(.14,.09,.08),vec3(.88,.94,1.),smoothstep(-.18,.18,r.y));
  studio+=vec3(1.,.85,.61)*.65*smoothstep(.92,.98,abs(r.x));
  float depth=min(2.5,.1+thick.a*1.35);
  vec3 through=vec3(0.);
  if(material!=2&&material!=3){
    vec2 offset=-n.xy*vec2(1.,.5625)*refraction*(.65+min(depth,1.))*(1.-.85*grain);
    vec2 sampleUV=clamp(uv+offset,.002,.998);
    if(texture(sceneDepth,sampleUV).r<gl_FragDepth)sampleUV=uv;
    through=texture(sceneColor,sampleUV).rgb*exp(-absorption*depth*1.05);
  }
`+opticsBody;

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
    const end=Math.sign(sin)*length/2;
    box(glass,cx+end*cos-height*sin/2,cy+end*sin+height*cos/2,0,.01,height,rail*2,angle);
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
  const programs:WebGLProgram[]=[];
  function program(vertex:string,fragment:string){
    const p=gl.createProgram()!;programs.push(p);
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
      const shader=gl.createShader(type)!;gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
        const message=gl.getShaderInfoLog(shader);gl.deleteShader(shader);
        throw new Error(message??'Shader compilation failed');
      }
      gl.attachShader(p,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p)??'Shader link failed');
    return p;
  }
  const solid=program(solidVertex,solidFragment);
  const wall=program(`#version 300 es
  void main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.,.9999,1.);}`,
  `#version 300 es
  precision highp float;out vec4 color;
  void main(){color=vec4(mix(vec3(.796,.725,.635),vec3(.925,.886,.831),gl_FragCoord.y/960.),1.);}`);
  const loc=(name:string)=>gl.getUniformLocation(solid,name),model=loc('model'),kind=loc('kind'),vp=loc('vp'),eyeLoc=loc('eye'),front=loc('front');
  const projection=perspective(fov,9/16,.08,32),identity=translation(0,0,0);
  gl.useProgram(solid);gl.uniform1i(loc('holes'),1);
  function texture(unit:number){
    gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  }
  const modelMesh=scene.mesh3d;
  const range=modelMesh?meshBounds(modelMesh.positions):{minY:2.36,height:.6};
  gl.uniform2f(loc('meshYRange'),range.minY,range.height);
  const hasTexture=Boolean(modelMesh?.textureRgba&&modelMesh.textureWidth&&modelMesh.textureHeight);
  const useVColor=Boolean(modelMesh?.colors&&!hasTexture);
  gl.uniform1i(loc('useVertexColor'),useVColor?1:0);
  texture(0);
  if(hasTexture)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,modelMesh!.textureWidth!,modelMesh!.textureHeight!,0,gl.RGBA,gl.UNSIGNED_BYTE,modelMesh!.textureRgba as Uint8ClampedArray<ArrayBuffer>);
  else if(useVColor)gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,1,1);
  else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,scene.foreground);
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
  const mesh=modelMesh??buildInflatedMesh(scene.foreground.getContext('2d')!.getImageData(0,0,width,height).data,width,height);
  if(useVColor){
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,modelMesh!.colors as Uint8Array<ArrayBuffer>,gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,4,gl.UNSIGNED_BYTE,true,0,0);
  }else{gl.disableVertexAttribArray(3);gl.vertexAttrib4f(3,1,1,1,1);}
  buffer(mesh.positions);attr(0,3);buffer(mesh.normals);attr(1,3);buffer(mesh.uvs);attr(2,2);
  const count=mesh.indices.length;gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices as Uint32Array<ArrayBuffer>,gl.STATIC_DRAW);
  const drops=vao(),particles=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,particles);
  for(let i=0;i<2;i++){attr(i,4,32,16*i);gl.vertexAttribDivisor(i,1);}
  const W=540,H=960,zero=new Float32Array(4);
  const uniform=(p:WebGLProgram,name:string)=>gl.getUniformLocation(p,name);
  function spheres(fragment:string){
    const p=program(liquidVertex,fragment);
    const viewLoc=uniform(p,'view'),radiusLoc=uniform(p,'radius'),mat=uniform(p,'material');
    gl.useProgram(p);gl.uniformMatrix4fv(uniform(p,'projection'),false,projection);
    const grain=uniform(p,'grain'),refraction=uniform(p,'refraction');
    if(grain){
      texture(2);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,W,H);
      gl.uniform1i(uniform(p,'sceneColor'),2);
    }
    return (frame:SimulationSnapshot,view:ReturnType<typeof lookAt>,radius:number)=>{
      gl.useProgram(p);gl.uniformMatrix4fv(viewLoc,false,view);gl.uniform1f(radiusLoc,radius);
      if(mat)gl.uniform1i(mat,materialIds.indexOf(frame.material));
      if(grain){
        gl.uniform1f(grain,frame.granularity);gl.uniform1f(refraction,materials[frame.material].refractionStrength);
        gl.activeTexture(gl.TEXTURE2);gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,W,H);
      }
      gl.bindVertexArray(drops);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,frame.particleCount);
    };
  }
  // Photo and mask stay resident on units 0 and 1 across all fluid passes.
  function bind(unit:number,t:WebGLTexture|null){
    gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);
  }
  function fusion(){
    if(!gl.getExtension('EXT_color_buffer_float'))return;
    const textures:WebGLTexture[]=[],fbos:WebGLFramebuffer[]=[],start=programs.length;
    function attachment(format:number,filter:number=gl.NEAREST){
      const t=gl.createTexture();
      if(!t)throw new Error('Cannot allocate fluid texture');
      textures.push(t);bind(2,t);gl.texStorage2D(gl.TEXTURE_2D,1,format,W,H);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      if(format===gl.DEPTH_COMPONENT24)gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.NONE);
      return t;
    }
    function target(colors:WebGLTexture[],depth?:WebGLTexture){
      const fbo=gl.createFramebuffer();
      if(!fbo)throw new Error('Cannot allocate fluid framebuffer');
      fbos.push(fbo);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
      gl.drawBuffers(colors.map((t,i)=>{
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,t,0);
        return gl.COLOR_ATTACHMENT0+i;
      }));
      if(depth)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Incomplete fluid framebuffer');
      return fbo;
    }
    try{
      const sceneColor=attachment(gl.RGBA8,gl.LINEAR),sceneDepth=attachment(gl.DEPTH_COMPONENT24);
      const sceneFbo=target([sceneColor],sceneDepth);
      const rawDepth=attachment(gl.R32F),albedo=attachment(gl.RGBA8),fluidMeta=attachment(gl.RGBA8);
      const fluidFbo=target([rawDepth,albedo,fluidMeta],attachment(gl.DEPTH_COMPONENT24));
      const thick=attachment(gl.RGBA16F,gl.LINEAR),thickFbo=target([thick],sceneDepth);
      const a=attachment(gl.R32F),b=attachment(gl.R32F),blurA=target([a]),blurB=target([b]);
      bind(2,null);
      const surface=spheres(frontFragment),volume=spheres(thicknessFragment);
      const blur=program(screenVertex,bilateral),optics=program(screenVertex,compositeFragment);
      const axis=uniform(blur,'axis'),kernel=uniform(blur,'kernel'),sigma=uniform(blur,'sigmaZ');
      gl.useProgram(blur);gl.uniform1i(uniform(blur,'field'),2);
      gl.useProgram(optics);
      ['field','sceneColor','sceneDepth','albedo','thickTex','metaTex'].forEach((name,i)=>gl.uniform1i(uniform(optics,name),i+2));
      gl.uniform2f(uniform(optics,'projScale'),projection[0],projection[5]);
      gl.uniform2f(uniform(optics,'projZ'),projection[10],projection[14]);
      const grain=uniform(optics,'grain'),material=uniform(optics,'material');
      const absorption=uniform(optics,'absorption'),refraction=uniform(optics,'refraction');
      function draw(frame:SimulationSnapshot,view:ReturnType<typeof lookAt>,radius:number,g:number){
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,sceneFbo);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,fluidFbo);
        gl.blitFramebuffer(0,0,W,H,0,0,W,H,gl.DEPTH_BUFFER_BIT,gl.NEAREST);
        gl.clearBufferfv(gl.COLOR,0,zero);gl.clearBufferfv(gl.COLOR,1,zero);gl.clearBufferfv(gl.COLOR,2,zero);
        surface(frame,view,radius);

        gl.bindFramebuffer(gl.FRAMEBUFFER,thickFbo);gl.clearBufferfv(gl.COLOR,0,zero);
        gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
        volume(frame,view,radius);
        gl.disable(gl.BLEND);gl.depthMask(true);gl.bindVertexArray(null);

        let field=rawDepth;
        const smooth=1-g;
        if(smooth>.04){
          gl.disable(gl.DEPTH_TEST);gl.useProgram(blur);
          gl.uniform1i(kernel,Math.round(2+8*smooth**.85));gl.uniform1f(sigma,.02+.20*smooth);
          for(let i=0;i<6;i++){
            const horizontal=i%2===0;
            gl.bindFramebuffer(gl.FRAMEBUFFER,horizontal?blurA:blurB);
            bind(2,field);gl.uniform2f(axis,horizontal?1:0,horizontal?0:1);
            gl.drawArrays(gl.TRIANGLES,0,3);field=horizontal?a:b;
          }
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,W,H);
        gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.ALWAYS);gl.useProgram(optics);
        bind(2,field);bind(3,sceneColor);bind(4,sceneDepth);bind(5,albedo);bind(6,thick);bind(7,fluidMeta);
        const m=materials[frame.material];
        gl.uniform1f(grain,g);gl.uniform1i(material,materialIds.indexOf(frame.material));
        gl.uniform3fv(absorption,m.absorptionColor);gl.uniform1f(refraction,m.refractionStrength);
        gl.drawArrays(gl.TRIANGLES,0,3);gl.depthFunc(gl.LESS);
        for(let unit=2;unit<=7;unit++)bind(unit,null);
      }
      return {sceneFbo,draw};
    }catch(error){
      gl.useProgram(null);
      for(const fbo of fbos)gl.deleteFramebuffer(fbo);
      for(const t of textures)gl.deleteTexture(t);
      for(const p of programs.splice(start))gl.deleteProgram(p);
      console.warn('Using analytical spheres:',error);
    }finally{
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.activeTexture(gl.TEXTURE1);
    }
  }
  const ssfr=fusion(),direct=ssfr?undefined:spheres(liquidFragment);
  gl.enable(gl.DEPTH_TEST);gl.viewport(0,0,W,H);
  let previous:SimulationSnapshot|undefined;
  return (frame:SimulationSnapshot,orbit:typeof defaultOrbit)=>{
    if(previous!==frame){
      gl.activeTexture(gl.TEXTURE1);
      gl.bindBuffer(gl.ARRAY_BUFFER,particles);gl.bufferData(gl.ARRAY_BUFFER,frame.particles as Float32Array<ArrayBuffer>,gl.DYNAMIC_DRAW);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,MASK_W,MASK_H,gl.RED,gl.UNSIGNED_BYTE,frame.mask as Uint8Array<ArrayBuffer>);
      previous=frame;
    }
    const {yaw,pitch,distance,targetY}=orbit,eye=orbitCameraEye(yaw,pitch,distance,targetY),view=lookAt(eye,[0,targetY,0]);
    const fused=frame.activeFluidCount?ssfr:undefined;
    gl.bindFramebuffer(gl.FRAMEBUFFER,fused?.sceneFbo??null);
    gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(wall);gl.bindVertexArray(null);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.useProgram(solid);gl.uniformMatrix4fv(vp,false,multiply(projection,view));gl.uniform3fv(eyeLoc,eye);
    gl.uniformMatrix4fv(model,false,identity);floor();stone();gold();
    gl.uniformMatrix4fv(model,false,multiply(translation(wheel.cx,wheel.cy,wheel.cz),rotationZ(frame.wheelAngle/SCALE)));rotor();
    gl.uniformMatrix4fv(model,false,identity);
    if(frame.meltFrontY!==0){
      gl.uniform1f(front,frame.meltFrontY??1);gl.uniform1i(kind,2);gl.bindVertexArray(photo);gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
    }
    if(frame.activeFluidCount){
      const g=Math.max(0,Math.min(1,frame.granularity??0));
      const sizeScale=Math.pow(3200/Math.max(400,frame.particleCount),1/3);
      const radius=.024*sizeScale*((fused?2.08:1.5)*(1-g)+.9*g);
      if(fused)fused.draw(frame,view,radius,g);
      else direct!(frame,view,radius);
    }
    gl.useProgram(solid);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);glass();gl.depthMask(true);gl.disable(gl.BLEND);gl.bindVertexArray(null);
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
    if(gl)try{draw=pipeline(gl,scene);canvas=original;}catch(error){
      console.error(error);gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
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
      const label=`${frame.audio.totalImpacts.toLocaleString('en-US')} impacts · ${Math.round(100*frame.meltedRatio)}%`,w=hud.measureText(label).width+36;
      hud.fillStyle='rgba(40,29,19,.79)';hud.beginPath();hud.roundRect(270-w/2,12,w,38,19);hud.fill();
      hud.fillStyle='#fff5d8';hud.fillText(label,270,37);redraw();
    },
    getCaptureCanvas(){capturing=true;return composite();},stopCapture(){capturing=false;},
    exportPng:()=>new Promise<Blob|null>(resolve=>composite().toBlob(resolve,'image/png')),
    dispose(){original.removeEventListener('webglcontextlost',lose);original.removeEventListener('webglcontextrestored',restore);gl?.getExtension('WEBGL_lose_context')?.loseContext();canvas.remove();hud.canvas.remove();}
  };
}
