import {materialIds,materials,type CourseId,type SimulationSnapshot} from '../physics';
import {drawCascadeOverlay} from './cascade-art';
import type {Scene} from '../prep';
import {MASK_W,MASK_H} from '../physics/pbf';

const fullscreen=`#version 300 es
out vec2 uv;
void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(uv*2.-1.,0.,1.);}`;
const header=`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D a,b,c,d;
layout(location=0) out vec4 color;
`;
// All intermediates use row zero as photographic top. Only the display pass flips Y.
const base=header+`
float solid(vec2 p){return texture(b,p).a*texture(c,p).r;}
void main(){
 vec4 f=texture(b,uv);
 float solidAlpha=f.a*texture(c,uv).r;
 float contactShadow=(solid(uv-vec2(.004,.012))+solid(uv-vec2(.008,.020))+solid(uv-vec2(.002,.006)))/3.;
 contactShadow*=smoothstep(0.55, 0.72, uv.y);
 vec3 plate=texture(a,uv).rgb*(1.-.18*contactShadow*(1.-solidAlpha));
 color=vec4(mix(plate,f.rgb,solidAlpha),1.);
}`;
const vertex=`#version 300 es
layout(location=0) in vec4 particle;
layout(location=1) in vec4 pigment;
uniform vec2 radius;
out vec2 uv;
out vec3 rgb;
out float heat,phase;
void main(){
 uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
 gl_Position=vec4((particle.xy+uv*radius)*2.-1.,0.,1.);
 rgb=pow(pigment.rgb,vec3(2.2));heat=particle.w;phase=smoothstep(.04,.46,particle.z);
}`;
const splat=header+`in vec3 rgb; in float heat,phase;
layout(location=1) out vec4 thermal;
uniform float exponent;
void main(){float w=pow(max(1.-dot(uv,uv),0.),exponent)*phase*.17;
 color=vec4(rgb,1.)*w;thermal=vec4(w*heat,0.,0.,w);}`;
const blur=header+`uniform vec2 direction;
layout(location=1) out vec4 thermal;
vec4 filterField(sampler2D tex){
 return (texture(tex,uv)*6.+(texture(tex,uv-direction)+texture(tex,uv+direction))*4.
 +texture(tex,uv-direction*2.)+texture(tex,uv+direction*2.))/16.;}
void main(){color=filterField(a);thermal=filterField(b);}`;
const normals=header+`uniform vec2 pixel;
void main(){vec2 x=vec2(pixel.x,0.),y=vec2(0.,pixel.y);
 vec2 gradient=vec2(texture(a,uv+x).a-texture(a,uv-x).a,texture(a,uv+y).a-texture(a,uv-y).a);
 vec3 n=normalize(vec3(-gradient*8.,1.));
 color=vec4(n*.5+.5,texture(b,uv).r/max(.001,texture(a,uv).a));}`;
const optics=header+`uniform vec3 light,absorption,tint;
uniform vec4 surface,finish;
uniform vec2 response;
uniform float grain;
void main(){
 vec2 p=vec2(uv.x,1.-uv.y);
 vec4 fluid=texture(b,p),field=texture(c,p);
 vec3 N=normalize(field.rgb*2.-1.),L=normalize(light),V=vec3(0.,0.,1.);
 float h=fluid.a*4.,metal=finish.x;
 float opacity=1.-smoothstep(.55,.95,grain);
 float shadow=smoothstep(.01,.24,texture(b,p+L.xy*.009).a)*opacity;
 vec3 scene=pow(texture(a,p).rgb,vec3(2.2))*(1.-.32*shadow);
 vec3 pigment=fluid.rgb/max(.001,fluid.a);
 vec3 refracted=pow(texture(d,p+N.xy*min(h,1.4)*surface.w).rgb,vec3(2.2))*exp(-absorption*h);
 vec3 dye=mix(tint,pigment,response.x);
 vec3 liquid=mix(refracted,dye,surface.z);
 liquid=mix(liquid,liquid*tint+tint*.17,finish.w);
 float diffuse=max(0.,dot(N,L));liquid*=.69+.41*diffuse;
 float f0=pow((surface.x-1.)/(surface.x+1.),2.);
 float F=f0+(1.-f0)*pow(clamp(1.-N.z,0.,1.),5.);
 vec3 R=reflect(-V,N);
 vec3 studio=mix(vec3(.035,.027,.04),vec3(.75,.84,.96),smoothstep(-.24,.20,-R.y));
 studio+=vec3(.72)*smoothstep(.82,.98,abs(dot(R,normalize(vec3(.74,-.26,.57)))));
 studio*=.63+.37*R.z;
 liquid=mix(liquid,studio,mix(F,1.,metal));
 float spec=pow(max(dot(N,normalize(L+V)),0.),mix(145.,9.,surface.y));
 liquid+=finish.z*spec+vec3(.96,.91,.78)*F*.25;
 liquid+=pigment*response.y*.55*(1.-smoothstep(.18,1.15,h))*smoothstep(.05,.35,h);
 liquid+=response.y*vec3(.94,.98,1.)*pow(max(0.,dot(R,normalize(vec3(.56,-.62,.55)))),96.);
 liquid+=finish.y*vec3(1.85,.46,.04)*smoothstep(.45,.95,field.a)
   *(.30+.70*clamp(1.-h*.42,0.,1.))*min(1.,h*1.4);
 float coverage=smoothstep(.032,.22,h)*opacity;
 liquid*=.76+.24*smoothstep(.08,.48,h);
 color=vec4(pow(max(vec3(0.),mix(scene,liquid,coverage)),vec3(1./2.2)),1.);
}`;

const beadVertex=`#version 300 es
layout(location=0) in vec4 particle;
layout(location=1) in vec4 pigment;
uniform vec2 radius;
out vec2 uv;
out vec4 dye;
void main(){
 uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
 vec2 p=vec2(particle.x,1.-particle.y)+uv*radius;
 gl_Position=particle.z>.04?vec4(p*2.-1.,0.,1.):vec4(2.,2.,0.,1.);
 dye=vec4(pigment.rgb,particle.w);
}`;
const beads=header+`
in vec4 dye;
uniform int material;
uniform float grain;
void main(){
 float d=dot(uv,uv),aa=max(.001,fwidth(d));
 if(d>1.)discard;
 vec3 n=vec3(uv,sqrt(1.-d)),l=normalize(vec3(-.52,.63,.59));
 vec3 r=reflect(vec3(0.,0.,-1.),n);
 float f=pow(1.-n.z,3.),shine=pow(max(dot(r,l),0.),14.);
 vec3 studio=mix(vec3(.09,.08,.12),vec3(.98,.97,.91),smoothstep(-.17,.13,r.y));
 vec3 p=dye.rgb*(.66+.43*max(dot(n,l),0.));
 if(material==0)p=mix(p,vec3(.52,.86,1.),.32);
 if(material==1)p=mix(p,vec3(1.,.47,.04),.45)+vec3(.28,.13,.02)*d;
 if(material==2)p=mix(p,studio,.89);
 if(material==3){p*=1.18;shine*=.42;}
 if(material==4)p+=vec3(1.,.31,.04)*(.27*dye.a+.56*d*d);
 if(material==5)p+=dye.rgb*.34*d+vec3(.22,.12,.13)*f;
 p*=1.-.42*smoothstep(.52,1.,d)*max(0.,-n.y);
 color=vec4(p+.42*f*studio+shine,smoothstep(.32,.92,grain)*(1.-smoothstep(1.-aa,1.,d)));
}`;

type Draw=(frame:SimulationSnapshot)=>void;
function pipeline(gl:WebGL2RenderingContext,scene:Scene):Draw{
  const {width:w,height:h,lightDirection}=scene.meta,hw=Math.ceil(w/2),hh=Math.ceil(h/2);
  function program(frag:string,vert=fullscreen){
    const p=gl.createProgram()!;
    for(const [kind,source] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]] as const){
      const shader=gl.createShader(kind)!;gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)??'Shader failure');
      gl.attachShader(p,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p)??'Link failure');
    gl.useProgram(p);for(let i=0;i<4;i++)gl.uniform1i(gl.getUniformLocation(p,'abcd'[i]),i);
    return p;
  }
  const A=program(base),B=program(splat,vertex),C=program(blur),D=program(normals),E=program(optics);
  const F=program(beads,beadVertex);
  function texture(width:number,height:number,format:number,source?:HTMLCanvasElement){
    const t=gl.createTexture()!;gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texStorage2D(gl.TEXTURE_2D,1,format,width,height);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    if(source)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,source);
    return t;
  }
  const plate=texture(w,h,gl.RGBA8,scene.plate),fg=texture(w,h,gl.RGBA8,scene.foreground),mask=texture(MASK_W,MASK_H,gl.R8);
  function target(width:number,height:number,format:number,mrt=false):{fbo:WebGLFramebuffer;textures:WebGLTexture[];width:number;height:number}{
    const fbo=gl.createFramebuffer()!;gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    const textures=[texture(width,height,format)];if(mrt)textures.push(texture(width,height,format));
    gl.drawBuffers(textures.map((t,i)=>{
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,t,0);return gl.COLOR_ATTACHMENT0+i;
    }));
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){
      gl.deleteFramebuffer(fbo);textures.forEach(t=>gl.deleteTexture(t));
      if(format!==gl.RGBA8)return target(width,height,gl.RGBA8,mrt);
      throw new Error('Incomplete fluid framebuffer');
    }
    return {fbo,textures,width,height};
  }
  const fmt=gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float')?gl.RGBA16F:gl.RGBA8;
  const background=target(w,h,gl.RGBA8),layers=target(hw,hh,fmt,true),temp=target(hw,hh,fmt,true),normal=target(hw,hh,gl.RGBA8);
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  for(let i=0;i<2;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,i*16);gl.vertexAttribDivisor(i,1);}
  const loc=(p:WebGLProgram,key:string)=>gl.getUniformLocation(p,key);
  gl.useProgram(E);gl.uniform3fv(loc(E,'light'),lightDirection);
  gl.useProgram(D);gl.uniform2f(loc(D,'pixel'),1/hw,1/hh);
  const radius=loc(B,'radius'),direction=loc(C,'direction');
  const exponent=loc(B,'exponent'),grain=loc(E,'grain'),beadRadius=loc(F,'radius'),beadGrain=loc(F,'grain'),finish=loc(F,'material');
  function use(p:WebGLProgram,to:ReturnType<typeof target>|null,...textures:WebGLTexture[]){
    gl.useProgram(p);gl.bindFramebuffer(gl.FRAMEBUFFER,to?.fbo??null);gl.viewport(0,0,to?.width??w,to?.height??h);
    textures.forEach((t,i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);});
  }
  const quad=()=>gl.drawArrays(gl.TRIANGLES,0,3);
  let previous='';
  return frame=>{
    use(A,background,plate,fg,mask);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,MASK_W,MASK_H,gl.RED,gl.UNSIGNED_BYTE,frame.mask as Uint8Array<ArrayBuffer>);quad();
    use(B,layers);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    const g=Math.max(0,Math.min(1,frame.granularity??0)),size=frame.radius*Math.max(w,h);
    const r=Math.max(3.5,size*(1.42-.8*g));
    gl.uniform1f(exponent,3-2.15*g);
    gl.uniform2f(radius,r/w,r/h);gl.bufferData(gl.ARRAY_BUFFER,frame.particles as Float32Array<ArrayBuffer>,gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,frame.particleCount);gl.disable(gl.BLEND);
    if(g<=.92){
      use(C,temp,...layers.textures);gl.uniform2f(direction,(1-g)/hw,0);quad();
      use(C,layers,...temp.textures);gl.uniform2f(direction,0,(1-g)/hh);quad();
    }
    use(D,normal,...layers.textures);quad();
    use(E,null,background.textures[0],layers.textures[0],normal.textures[0],plate);
    gl.uniform1f(grain,g);
    if(previous!==frame.material){
      previous=frame.material;const m=materials[frame.material];
      gl.uniform3fv(loc(E,'absorption'),m.absorptionColor);gl.uniform3fv(loc(E,'tint'),m.tintColor);
      gl.uniform4f(loc(E,'surface'),m.ior,m.roughness,m.opacity,m.refractionStrength);
      gl.uniform4f(loc(E,'finish'),m.metallic,m.emissive,m.specularStrength,m.tintStrength);gl.uniform2f(loc(E,'response'),m.pigmentRetention,m.subsurface);
    }
    quad();
    if(g>.30){
      const bead=Math.max(2.4,size*.54);
      gl.useProgram(F);gl.uniform2f(beadRadius,bead/w,bead/h);gl.uniform1f(beadGrain,g);
      gl.uniform1i(finish,materialIds.indexOf(frame.material));
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,frame.particleCount);gl.disable(gl.BLEND);
    }
  };
}
function fallback(canvas:HTMLCanvasElement,scene:Scene):Draw{
  const ctx=canvas.getContext('2d')!,solid=document.createElement('canvas'),small=document.createElement('canvas');
  const {width:w,height:h}=canvas;solid.width=w;solid.height=h;small.width=MASK_W;small.height=MASK_H;
  const layer=solid.getContext('2d')!,mask=small.getContext('2d')!,pixels=mask.createImageData(MASK_W,MASK_H);
  return frame=>{
    ctx.drawImage(scene.plate,0,0);layer.globalCompositeOperation='copy';layer.drawImage(scene.foreground,0,0);
    for(let i=0;i<frame.mask.length;i++)pixels.data[4*i+3]=frame.mask[i];
    mask.putImageData(pixels,0,0);layer.globalCompositeOperation='destination-in';layer.drawImage(small,0,0,w,h);ctx.drawImage(solid,0,0);
    const p=frame.particles,m=materials[frame.material],radius=frame.radius*Math.max(w,h)*.55;
    for(let i=0;i<p.length;i+=8)if(p[i+2]>.06){
      const x=p[i]*w,y=p[i+1]*h;
      const channel=(j:number)=>Math.round(255*(p[i+4+j]*m.pigmentRetention+m.tintColor[j]*(1-m.pigmentRetention)));
      ctx.globalAlpha=Math.min(1,p[i+2]*3)*m.opacity;ctx.fillStyle=`rgb(${channel(0)},${channel(1)},${channel(2)})`;
      ctx.beginPath();ctx.arc(x,y,radius,0,2*Math.PI);ctx.fill();
    }
    ctx.globalAlpha=1;
  };
}
export function createFluidRenderer(host:HTMLElement,scene:Scene,onRestore:()=>void,course:CourseId='shelf'){
  const make=()=>{const c=document.createElement('canvas');c.width=scene.meta.width;c.height=scene.meta.height;return c;};
  let canvas=make(),draw:Draw,lost=false;
  const gl=canvas.getContext('webgl2',{preserveDrawingBuffer:true,alpha:false,antialias:false});
  function initialize(){
    if(gl){try{draw=pipeline(gl,scene);return;}catch(error){console.warn('Using Canvas2D:',error);canvas=make();}}
    draw=fallback(canvas,scene);
  }
  const overlay=course==='shelf'?null:make().getContext('2d')!;
  if(overlay)overlay.canvas.style.cssText='position:absolute;inset:0;pointer-events:none';
  function mount(){
    initialize();host.replaceChildren(canvas);
    if(overlay)host.append(overlay.canvas);
  }
  let output:CanvasRenderingContext2D|undefined,capturing=false;
  function composite(){
    if(!overlay)return canvas;
    output??=make().getContext('2d')!;
    output.drawImage(canvas,0,0);output.drawImage(overlay.canvas,0,0);
    return output.canvas;
  }
  mount();
  const original=canvas;
  const lose=(e:Event)=>{e.preventDefault();lost=true;};
  const restore=()=>{mount();lost=false;onRestore();};
  original.addEventListener('webglcontextlost',lose);original.addEventListener('webglcontextrestored',restore);
  return {
    render(f:SimulationSnapshot){
      if(lost)return;
      draw(f);
      if(overlay)drawCascadeOverlay(overlay,course,f.wheelAngle,canvas.width,canvas.height,f.audio.totalImpacts,f.meltedRatio);
      if(capturing)composite();
    },
    getCaptureCanvas(){capturing=true;return composite();},
    stopCapture(){capturing=false;},
    exportPng:()=>new Promise<Blob|null>(resolve=>composite().toBlob(resolve,'image/png')),
    dispose(){original.removeEventListener('webglcontextlost',lose);original.removeEventListener('webglcontextrestored',restore);gl?.getExtension('WEBGL_lose_context')?.loseContext();canvas.remove();overlay?.canvas.remove();}};
}
