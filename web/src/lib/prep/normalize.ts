import type {Photo} from './types';
export function surface(width:number,height:number){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas is unavailable');return ctx;
}
export function paint(ctx:CanvasRenderingContext2D,rgba:Uint8ClampedArray){
  const pixels=ctx.createImageData(ctx.canvas.width,ctx.canvas.height);pixels.data.set(rgba);ctx.putImageData(pixels,0,0);
}
export async function decodeImage(blob:Blob){
  if(typeof createImageBitmap==='function')return createImageBitmap(blob,{imageOrientation:'from-image'});
  const url=URL.createObjectURL(blob),image=new Image();
  try{image.src=url;await image.decode();return image;}finally{URL.revokeObjectURL(url);}
}
export async function normalize(file:Blob):Promise<Photo>{
  if(!/^image\/(jpeg|png|webp|avif|gif|heic|heif)$/i.test(file.type)||!file.size||file.size>24*1024*1024)throw new Error('Choose a supported photo up to 24 MB.');
  const image=await decodeImage(file);
  try{
    const w=image.width,h=image.height;
    if(w*h>64000000||Math.max(w,h)>Math.min(w,h)*16)throw new Error('Image dimensions are too large or too narrow.');
    const scale=Math.min(1,768/Math.max(w,h)),width=Math.round(w*scale),height=Math.round(h*scale);
    const ctx=surface(width,height);ctx.fillStyle='#222';ctx.fillRect(0,0,width,height);ctx.drawImage(image,0,0,width,height);
    return {width,height,rgba:ctx.getImageData(0,0,width,height).data};
  }finally{if('close' in image)image.close();}
}
