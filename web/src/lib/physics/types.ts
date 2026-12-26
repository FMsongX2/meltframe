export type MaterialId='water'|'honey'|'mercury'|'oil_paint'|'molten_glass'|'jelly';
export type CourseId='shelf'|'cascade'|'plinko'|'cascade3d';
export type CoursePeg={cx:number;cy:number;r:number;restitution?:number};
export type CourseWheel={cx:number;cy:number;radius:number;blades:number;bladeThickness:number;hubRadius:number};
export type AudioTelemetry={pegHits:number;wheelHits:number;ledgeHits:number;impactEnergy:number;meanSpeed:number;totalImpacts:number;wheelAngle:number};
export type Point=[number,number];
export type RGB=[number,number,number];
export type Ledge={points:Point[];friction:number;restitution:number;oneWay:boolean};
export type ColorMode='pigment'|'shell_core'|'thermal';
export type Mesh3DSource='glb'|'neural-depth'|'photometric-3d'|'silhouette';
export type Mesh3DData={
  positions:Float32Array;normals:Float32Array;uvs:Float32Array;colors?:Uint8Array;indices:Uint32Array;
  textureRgba?:Uint8ClampedArray;textureWidth?:number;textureHeight?:number;
  source:Mesh3DSource;vertexCount:number;triangleCount:number;
};
export type DemoMeta={id:string;title:string;defaultMaterial:MaterialId;lightDirection:RGB;ledges:Ledge[];width:number;height:number;foregroundCoverage:number;assets:Record<'photo'|'foreground'|'plate'|'mask',string>&{model?:string}};
// Pointer coordinates are normalized uint16, radius is in world units, impulses in units/s.
// Optional orbit in milliradians and millimetres, recorded only for 3D gestures.
export type PointerInput={view?:[number,number,number]}&({type:'torch';x:number;y:number;radius:number;heat:number}|{type:'stir';x:number;y:number;radius:number;dx:number;dy:number});
export type Wave={active:boolean;duration:number};
export type RecipeEvent={tick:number}&(PointerInput|{type:'granularity';granularity:number}|{type:'gravity';gravity:Point}|{type:'material';material:MaterialId}|{type:'meltWave';wave:Wave}|{type:'ledges';ledges:Ledge[]});
export type MeltRecipe={version:1|2;course?:CourseId;engine:'pbf-q16-v1';seed:number;particleCount:number;ticks:number;material:MaterialId;gravity:Point;wave:Wave;lightDirection:RGB;ledges:Ledge[];scene:string;events:RecipeEvent[]};
export type EngineOptions={mesh3d?:Mesh3DData;colorMode?:ColorMode;granularity?:number;course?:CourseId;rgba:Uint8ClampedArray;meta:DemoMeta;particleCount?:number;material?:MaterialId;seed?:number;recipe?:MeltRecipe};
export type Buffers={particles:Float32Array;mask:Uint8Array};
export type SimulationSnapshot=Buffers&{type:'frame';colorMode?:ColorMode;granularity:number;course:CourseId;is3d?:boolean;meltFrontY?:number;wheelAngle:number;wheelOmega:number;audio:AudioTelemetry;tick:number;fps:number;stepMs:number;meltedRatio:number;activeFluidCount:number;particleCount:number;recipeBytes:number;material:MaterialId;radius:number};
export type WorkerInput=({type:'init'}&EngineOptions)|{type:'setColorMode';colorMode:ColorMode}|{type:'setGranularity';granularity:number}|{type:'play'|'pause'|'reset'|'requestStateHash'|'requestRecipe'}|{type:'stepTicks';count:number;buffers?:Buffers}|{type:'setMaterial';material:MaterialId}|{type:'setGravity';gravity:Point}|{type:'setMeltWave';wave:Wave}|{type:'setLedges';ledges:Ledge[]}|{type:'pointerEvent';event:PointerInput}|{type:'loadRecipe';recipe:MeltRecipe};
export type WorkerOutput=SimulationSnapshot|{type:'hash';hash:string}|{type:'recipe';recipe:MeltRecipe}|{type:'error';message:string};
