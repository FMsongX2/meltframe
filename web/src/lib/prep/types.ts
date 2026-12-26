import type {DemoMeta,Mesh3DData} from '../physics/types';
export type Photo={width:number;height:number;rgba:Uint8ClampedArray};
export type Scene={meta:DemoMeta;foreground:HTMLCanvasElement;plate:HTMLCanvasElement;mesh3d?:Mesh3DData};
export type InpaintOptions={seed?:number;onProgress?:(fraction:number)=>void;preview?:boolean};
