import type { MaterialId, RGB } from './types';
export const materialIds:MaterialId[]=['water','honey','mercury','oil_paint','molten_glass','jelly'];
export const materialLabels:Record<MaterialId,string>={water:'Water',honey:'Honey',mercury:'Mercury',oil_paint:'Oil Paint',molten_glass:'Molten Glass',jelly:'Jelly'};
export type Material={
  subsurface:number;
  viscosity:number;cohesion:number;tensileK:number;meltThreshold:number;meltBand:number;thermalDiffusion:number;meltSpeed:number;coolingRate:number;
  ior:number;roughness:number;opacity:number;refractionStrength:number;absorptionColor:RGB;tintColor:RGB;tintStrength:number;metallic:number;emissive:number;specularStrength:number;pigmentRetention:number;
};
export const materials:Record<MaterialId,Material>={
  water:{subsurface:0,viscosity:.035,cohesion:.001,tensileK:.024,meltThreshold:9500,meltBand:6500,thermalDiffusion:.24,meltSpeed:4500,coolingRate:32,
    ior:1.333,roughness:.14,opacity:.39,refractionStrength:.052,absorptionColor:[.35,.1,.03],tintColor:[.24,.65,1],tintStrength:.08,metallic:0,emissive:0,specularStrength:1.35,pigmentRetention:.8},
  honey:{subsurface:.25,viscosity:.68,cohesion:.014,tensileK:.009,meltThreshold:24500,meltBand:12500,thermalDiffusion:.09,meltSpeed:1550,coolingRate:18,
    ior:1.49,roughness:.16,opacity:.68,refractionStrength:.032,absorptionColor:[.05,.7,2.1],tintColor:[1,.39,.026],tintStrength:.16,metallic:0,emissive:0,specularStrength:1.45,pigmentRetention:.86},
  mercury:{subsurface:0,viscosity:.14,cohesion:.041,tensileK:.016,meltThreshold:14000,meltBand:4200,thermalDiffusion:.19,meltSpeed:3400,coolingRate:24,
    ior:2.4,roughness:.08,opacity:1,refractionStrength:.005,absorptionColor:[.1,.08,.07],tintColor:[.7,.8,1],tintStrength:.25,metallic:.88,emissive:0,specularStrength:2,pigmentRetention:.26},
  oil_paint:{subsurface:0,viscosity:.89,cohesion:.019,tensileK:.006,meltThreshold:28000,meltBand:14900,thermalDiffusion:.045,meltSpeed:1300,coolingRate:14,
    ior:1.46,roughness:.34,opacity:.96,refractionStrength:.009,absorptionColor:[.2,.22,.24],tintColor:[1,.8,.6],tintStrength:0,metallic:0,emissive:0,specularStrength:.72,pigmentRetention:1},
  jelly:{subsurface:.78,viscosity:.34,cohesion:.048,tensileK:.015,meltThreshold:14500,meltBand:7500,thermalDiffusion:.16,meltSpeed:2800,coolingRate:16,
    ior:1.44,roughness:.06,opacity:.78,refractionStrength:.042,absorptionColor:[.06,.35,.25],tintColor:[1,.28,.45],tintStrength:.12,metallic:0,emissive:0,specularStrength:1.95,pigmentRetention:.92},
  molten_glass:{subsurface:0,viscosity:.76,cohesion:.024,tensileK:.01,meltThreshold:35000,meltBand:14000,thermalDiffusion:.13,meltSpeed:2050,coolingRate:48,
    ior:1.62,roughness:.11,opacity:.65,refractionStrength:.055,absorptionColor:[.12,.82,1.6],tintColor:[1,.17,.025],tintStrength:.18,metallic:0,emissive:.55,specularStrength:1.65,pigmentRetention:.78}
};
