export type MaterialId='water'|'honey'|'mercury'|'oil_paint'|'molten_glass';
export type Point=[number,number];
export type RGB=[number,number,number];
export type Ledge={points:Point[];friction:number;restitution:number;oneWay:boolean};
export type DemoMeta={id:string;title:string;defaultMaterial:MaterialId;lightDirection:RGB;ledges:Ledge[];width:number;height:number;foregroundCoverage:number;assets:Record<'photo'|'foreground'|'plate'|'mask',string>};
// Pointer coordinates are normalized uint16, radius is in world units, impulses in units/s.
export type PointerInput={type:'torch';x:number;y:number;radius:number;heat:number}|{type:'stir';x:number;y:number;radius:number;dx:number;dy:number};
export type Wave={active:boolean;duration:number};
export type RecipeEvent={tick:number}&(PointerInput|{type:'gravity';gravity:Point}|{type:'material';material:MaterialId}|{type:'meltWave';wave:Wave}|{type:'ledges';ledges:Ledge[]});
export type MeltRecipe={version:1;engine:'pbf-q16-v1';seed:number;particleCount:number;ticks:number;material:MaterialId;gravity:Point;wave:Wave;lightDirection:RGB;ledges:Ledge[];scene:string;events:RecipeEvent[]};
export type EngineOptions={rgba:Uint8ClampedArray;meta:DemoMeta;particleCount?:number;material?:MaterialId;seed?:number;recipe?:MeltRecipe};
export type Buffers={particles:Float32Array;mask:Uint8Array};
export type SimulationSnapshot=Buffers&{type:'frame';tick:number;fps:number;stepMs:number;meltedRatio:number;activeFluidCount:number;particleCount:number;recipeBytes:number;material:MaterialId;radius:number};
export type WorkerInput=({type:'init'}&EngineOptions)|{type:'play'|'pause'|'reset'|'requestStateHash'|'requestRecipe'}|{type:'stepTicks';count:number;buffers?:Buffers}|{type:'setMaterial';material:MaterialId}|{type:'setGravity';gravity:Point}|{type:'setMeltWave';wave:Wave}|{type:'setLedges';ledges:Ledge[]}|{type:'pointerEvent';event:PointerInput}|{type:'loadRecipe';recipe:MeltRecipe};
export type WorkerOutput=SimulationSnapshot|{type:'hash';hash:string}|{type:'recipe';recipe:MeltRecipe}|{type:'error';message:string};
