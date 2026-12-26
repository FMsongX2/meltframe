import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decodeRecipe, encodeRecipe, fromFloat, LedgeField, materialIds, PbfEngine,
  PbfEngine3D, computeEdt2D, buildInflatedMesh, sampleInflatedVolume3D, bowlFloorY,
  recipeFromBase64Url, recipeHashHex, recipeToBase64Url, runCoreBenchmark, SCALE,
  type DemoMeta, type MaterialId, type RecipeEvent,
} from '..';

const meta: DemoMeta = {
  id: 'falling-square', title: 'Falling square', width: 80, height: 60,
  defaultMaterial: 'water', lightDirection: [-0.48, -0.72, 0.5],
  ledges: [{ points: [[0, 0.75], [1, 0.75]], friction: 0.42, restitution: 0.04, oneWay: true }],
  foregroundCoverage: 0.03, assets: { photo: '', foreground: '', plate: '', mask: '' },
};
const rgba = new Uint8ClampedArray(meta.width * meta.height * 4);
for (let y = 5; y < 17; y++) {
  for (let x = 34; x < 46; x++) {
    rgba.set([x * 5, y * 11, x + y, 255], (y * meta.width + x) * 4);
  }
}
const options = { meta, rgba, seed: 0xdecafbad, particleCount: 100 };
function melting(material: MaterialId) {
  const engine = new PbfEngine({ ...options, material });
  engine.queueEvent({ tick: 0, type: 'meltWave', wave: { active: true, duration: 30 } });
  return engine;
}
function recorded() {
  const engine = melting('honey');
  for (let i = 0; i < 80; i++) {
    const pos = { tick: i * 3, x: 30000 + (i * 107) % 6500, y: 11000 + Math.min(i * 920, 37500), radius: 165 };
    const e: RecipeEvent = i % 2
      ? { ...pos, type: 'stir', dx: i % 4 === 1 ? 120 : -145, dy: -70 }
      : { ...pos, type: 'torch', heat: 52000 };
    engine.queueEvent(e);
  }
  engine.recipe.ticks = 240;
  return engine;
}
function pigment(engine: PbfEngine) {
  return engine.rgba.reduce((total, color) => total + color, 0);
}

describe('PBF invariants', () => {
  it.each(['shelf','cascade','cascade3d'] as const)('coalesces pending opcode 8 edits in %s without changing legacy bytes',course=>{
    const Engine=course==='cascade3d'?PbfEngine3D:PbfEngine;
    const engine=new Engine({...options,course});
    const legacy=encodeRecipe(engine.recipe);
    expect(encodeRecipe(decodeRecipe(legacy))).toEqual(legacy);
    const hash=engine.computeStateHash();
    engine.queueEvent({tick:0,type:'granularity',granularity:12});
    engine.queueEvent({tick:0,type:'material',material:'water'});
    engine.queueEvent({tick:1,type:'granularity',granularity:255});
    engine.queueEvent({tick:0,type:'granularity',granularity:128});
    expect(engine.computeStateHash()).toBe(hash);
    const bytes=encodeRecipe(engine.recipe);
    expect(bytes.slice(0,legacy.length-4)).toEqual(legacy.slice(0,-4));
    expect([...bytes.slice(legacy.length)]).toEqual([0,8,128,0,3,0,1,8,255]);
    expect(decodeRecipe(bytes).events).toEqual(engine.recipe.events);
    engine.step();expect(engine.granularity).toBe(128);
    engine.step();expect(engine.granularity).toBe(255);
    for(const granularity of [-1,.5,256])expect(()=>encodeRecipe({...engine.recipe,events:[{tick:0,type:'granularity',granularity}]})).toThrow(RangeError);
  });

  it.each(['shelf','cascade','plinko'] as const)('changes %s trajectories mid-melt and replays every grain',course=>{
    const init={...options,course,material:'jelly' as const};
    const engine=new PbfEngine(init),liquid=new PbfEngine(init);
    for(const e of [engine,liquid])e.queueEvent({type:'meltWave',tick:0,wave:{active:true,duration:60}});
    engine.queueEvent({tick:30,type:'granularity',granularity:255});
    const replay=new PbfEngine({...options,recipe:decodeRecipe(encodeRecipe(engine.recipe))});
    const colors=engine.rgba.slice();
    for(let t=0;t<180;t++){engine.step();liquid.step();replay.step();}
    expect(engine.activeFluidCount).toBe(options.particleCount);
    expect(engine.rgba).toEqual(colors);
    expect(engine.x).not.toEqual(liquid.x);
    expect(engine.computeStateHash()).toBe(replay.computeStateHash());
  });
  it('conserves every benchmark pigment, catches shelf crossings and replays the binary recipe', () => {
    const report = runCoreBenchmark();
    console.log(JSON.stringify(report));
    expect(report.conservation.map(row => row.material)).toEqual(materialIds);
    for (const row of report.conservation) {
      expect(row).toMatchObject({ particleConservationPct: 100, pigmentConservationPct: 100, nanOrOutOfBounds: 0, wallEscapes: 0 });
    }
    expect(report.stress.shelfContacts).toBeGreaterThan(0);
    expect(report.stress).toMatchObject({ ledgeTunnelingCount: 0, extremeNanCount: 0, wallEscapes: 0 });
    expect(report.determinism.allMatched).toBe(true);
    expect(report.determinism.checkpoints.map(c => c.tick)).toEqual([60, 120, 240]);
    for (const { original, replay } of report.determinism.checkpoints) {
      expect(original).toMatch(/^[a-f0-9]{64}$/);
      expect(replay).toBe(original);
    }
  });

  it.each(materialIds)('conserves all particles and pigment for 240 ticks: %s', material => {
    const engine = melting(material);
    const sum = pigment(engine), colors = engine.rgba.slice();
    expect(sum).toBeGreaterThan(0);
    for (let i = 0; i < 240; i++) {
      engine.step();
      expect(engine.count).toBe(options.particleCount);
      expect(pigment(engine)).toBe(sum);
    }
    expect(engine.rgba).toEqual(colors);
    expect(engine.activeFluidCount).toBe(engine.count);
  });

  it.each(['cascade','plinko'] as const)('drives %s with jelly and replays every impact', course => {
    const original = new PbfEngine({...options,course,material:'jelly'});
    original.queueEvent({tick:0,type:'meltWave',wave:{active:true,duration:240}});
    original.recipe.ticks=260;
    const bytes=encodeRecipe(original.recipe);
    const replay=new PbfEngine({meta,rgba,recipe:decodeRecipe(bytes)});
    expect([original.worldW,original.worldH]).toEqual([576,1024]);
    let pegs=0,wheel=0,deepest=0;
    for(let tick=0;tick<260;tick++){
      original.step();replay.step();
      pegs+=original.audio.pegHits;wheel+=original.audio.wheelHits;
      deepest=Math.max(deepest,...original.y);
      expect(original.audio).toEqual(replay.audio);
    }
    const hash=original.computeStateHash();
    console.log({course,pegs,wheel,deepest:deepest/SCALE,angle:original.wheelAngle,omega:original.wheelOmega,
      totalImpacts:original.totalImpacts,recipe:recipeHashHex(original.recipe),hash,replay:replay.computeStateHash()});
    expect(deepest).toBeLessThanOrEqual(fromFloat(.952*original.worldH));
    expect(deepest).toBeGreaterThan(fromFloat(.835*original.worldH));
    expect(original.totalImpacts).toBeGreaterThan(0);
    expect(pegs).toBeGreaterThan(0);
    if(course==='cascade'){
      expect(wheel).toBeGreaterThan(0);
      expect(original.wheelAngle).not.toBe(0);
    }else expect(original.wheelAngle).toBe(0);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(replay.computeStateHash()).toBe(hash);
  });

  it.each(['shelf','cascade','plinko'] as const)('encodes compact %s recipes with 80 pointer events',course=>{
    const {recipe}=recorded();
    const bytes=encodeRecipe({...recipe,course});
    const decoded=decodeRecipe(bytes);
    expect(decoded.version).toBe(course==='shelf'?1:2);
    expect(decoded.course).toBe(course);
    expect(decoded.events).toEqual(recipe.events);
    expect(bytes.length).toBeLessThan(2048);
    expect(encodeRecipe(decoded)).toEqual(bytes);
    console.log(course,bytes.length,recipeHashHex(decoded));
    if(course!=='shelf'){
      bytes[6]=4;
      expect(()=>decodeRecipe(bytes)).toThrow(/invalid course/i);
    }
  });

  it('stays finite and inside the world during gravity flips and rapid impulses', () => {
    const engine = melting('water');
    let touchedWall = false;
    for (let tick = 0; tick < 240; tick++) {
      const sign = tick % 120 < 60 ? 1 : -1;
      engine.queueEvent({ tick, type: 'gravity', gravity: [-980 * sign, 980 * sign] });
      const spot = { tick, x: 32768, y: 32768, radius: 1024 };
      engine.queueEvent({ ...spot, type: 'torch', heat: 65535 });
      engine.queueEvent({ ...spot, type: 'stir', dx: -32000 * sign, dy: 26000 * sign });
      engine.step();
      for (let i = 0; i < engine.count; i++) {
        const x = engine.x[i], y = engine.y[i];
        if (![x, y, engine.vx[i], engine.vy[i]].every(Number.isFinite) ||
            x < 0 || x > engine.worldW * SCALE || y < 0 || y > engine.worldH * SCALE) {
          throw new Error(`Invalid particle ${i} at tick ${tick}: ${x}, ${y}`);
        }
        if (x === 0 || x === engine.worldW * SCALE || y === 0) touchedWall = true;
      }
    }
    expect(touchedWall).toBe(true);
  });

  it('replays 80 interactions with identical state SHA-256 at ticks 60, 120 and 240', () => {
    const original = recorded();
    const recipe = decodeRecipe(encodeRecipe(original.recipe));
    const replay = new PbfEngine({ meta, rgba, recipe });
    const hashes = new Set<string>();
    for (const checkpoint of [60, 120, 240]) {
      while (original.tick < checkpoint) { original.step(); replay.step(); }
      const hash = original.computeStateHash();
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
      expect(replay.computeStateHash()).toBe(hash);
      hashes.add(hash);
      console.log(`Replay tick ${checkpoint}: ${hash}`);
    }
    expect(hashes.size).toBe(3);
  });

  it('settles falling liquid above a one-way shelf without a single crossing', () => {
    const engine = melting('water');
    const shelf = fromFloat(engine.worldH * engine.recipe.ledges[0].points[0][1]);
    expect(Math.max(...engine.y)).toBeLessThan(shelf - fromFloat(300));
    for (let tick = 0; tick < 240; tick++) {
      engine.step();
      const bottom = Math.max(...engine.y);
      expect(bottom).toBeLessThanOrEqual(shelf + 1);
      if (tick >= 210) expect(bottom).toBeGreaterThan(shelf - SCALE);
    }
    const field = new LedgeField(engine.worldW, engine.worldH, engine.recipe.ledges);
    const x = fromFloat(500);
    expect(field.resolveSweptLedges(x, 0, x, fromFloat(768))).toBe(true);
    expect(field.y).toBeLessThanOrEqual(shelf);
    expect(field.resolveSweptLedges(x, fromFloat(768), x, 0)).toBe(false);
  });

  it('preserves canonical fields, fits 80 interactions in 2 KiB and detects corruption', () => {
    const { recipe } = recorded();
    expect(recipe.events.filter(e => e.type === 'torch' || e.type === 'stir')).toHaveLength(80);
    const bytes = encodeRecipe(recipe), decoded = decodeRecipe(bytes);
    expect(bytes.byteLength).toBeLessThan(2048);
    expect(decoded).toEqual(recipe);
    expect(recipeFromBase64Url(recipeToBase64Url(recipe))).toEqual(recipe);
    expect(encodeRecipe(decoded)).toEqual(bytes);
    const digest = createHash('sha256').update(bytes).digest('hex');
    expect(recipeHashHex(decoded)).toBe(digest);
    expect(recipeHashHex(recipe)).toBe(digest);
    console.log(`80 interactions + wave: ${bytes.byteLength} bytes; recipe SHA-256: ${digest}`);
    bytes[bytes.length - 1] ^= 1;
    expect(recipeHashHex(decodeRecipe(bytes))).not.toBe(digest);
    bytes[0] ^= 1;
    expect(() => decodeRecipe(bytes)).toThrow(/unsupported recipe/i);
  });
});

describe('3D Cascade',()=>{
  it('inflates a circular cutout into a closed, smooth mesh and a seeded volume',()=>{
    const size=65,alpha=new Uint8Array(size*size),image=new Uint8ClampedArray(alpha.length*4);
    for(let i=0;i<alpha.length;i++)if(Math.hypot(i%size-32,Math.floor(i/size)-32)<=27){
      alpha[i]=255;image.set([201,37,58,255],i*4);
    }
    const d=computeEdt2D(alpha,size,size);
    expect(d[32*size+32]).toBe(Math.max(...d));
    expect(d[32*size+32]).toBeCloseTo(Math.sqrt(730));
    expect(computeEdt2D(new Uint8Array(9),3,3)).toEqual(new Float32Array(9));
    expect(computeEdt2D(new Uint8Array(9).fill(255),3,3)).toEqual(Float32Array.of(1,1,1,1,2,1,1,1,1));
    const {positions,normals,indices}=buildInflatedMesh(image,size,size);
    const vertices=positions.length/3,edges=new Map<number,number>();
    expect(vertices).toBeGreaterThan(0);
    expect(positions.every(Number.isFinite)).toBe(true);
    expect(normals.length).toBe(positions.length);
    for(let i=0;i<normals.length;i+=3)expect(Math.hypot(normals[i],normals[i+1],normals[i+2])).toBeCloseTo(1,5);
    expect(indices.length%3).toBe(0);
    for(let i=0;i<indices.length;i++){
      const a=indices[i],b=indices[i%3===2?i-2:i+1],edge=Math.min(a,b)*vertices+Math.max(a,b);
      if(a>=vertices||a===b)throw new Error('Invalid triangle');
      edges.set(edge,(edges.get(edge)??0)+1);
    }
    expect(new Set(edges.values())).toEqual(new Set([2]));
    const cloud=sampleInflatedVolume3D(image,size,size,400,42);
    expect(cloud.z).toHaveLength(400);
    expect(Math.min(...cloud.z)).toBeLessThan(-.05);expect(Math.max(...cloud.z)).toBeGreaterThan(.05);
    expect(cloud.r.every((r,i)=>r===201&&cloud.g[i]===37&&cloud.b[i]===58)).toBe(true);
    expect(cloud.z).toEqual(sampleInflatedVolume3D(image,size,size,400,42).z);
    console.log({vertices,triangles:indices.length/3,minZ:Math.min(...cloud.z),maxZ:Math.max(...cloud.z)});
  });
  function cascade(granularity=0){
    const engine=new PbfEngine3D({...options,particleCount:400,material:'jelly',seed:42,granularity});
    engine.queueEvent({type:'meltWave',tick:0,wave:{active:true,duration:240}});
    return engine;
  }
  it.each(['liquid','beads','morph'])('conserves and replays 400 particles through the wheel, pegs and bowl: %s',mode=>{
    const engine=cascade(mode==='beads'?255:0),pigment=engine.rgba.slice(),ids=engine.particleId.slice();
    if(mode==='morph'){
      engine.queueEvent({tick:100,type:'granularity',granularity:128});
      engine.queueEvent({tick:190,type:'granularity',granularity:255});
    }
    let pegHits=0,wheelHits=0,minY=Infinity;
    for(let t=0;t<260;t++){
      engine.step();pegHits+=engine.audio.pegHits;wheelHits+=engine.audio.wheelHits;
      if(t===100&&mode==='morph')expect(engine.granularity).toBe(128);
      for(let i=0;i<400;i++){
        const y=engine.y[i]/SCALE,r=Math.hypot(engine.x[i],engine.z[i])/SCALE;
        minY=Math.min(y,minY);
        if(!Number.isFinite(r+y)||y<.07||y<.445&&bowlFloorY(r)>y)throw new Error(`Escape at ${t}: ${r}, ${y}`);
      }
    }
    expect(engine.count).toBe(400);expect(engine.activeFluidCount).toBe(400);
    expect(engine.rgba).toEqual(pigment);expect(engine.particleId).toEqual(ids);
    expect(minY).toBeLessThan(.15);expect(pegHits).toBeGreaterThan(0);expect(wheelHits).toBeGreaterThan(0);
    expect(engine.wheelAngle).not.toBe(0);
    expect(engine.granularity).toBe(mode==='liquid'?0:255);
    const recipe=decodeRecipe(encodeRecipe(engine.recipe)),replay=new PbfEngine3D({...options,recipe});
    for(let i=0;i<recipe.ticks;i++)replay.step();
    expect(engine.computeStateHash()).toMatch(/^[a-f0-9]{64}$/);
    expect(replay.computeStateHash()).toBe(engine.computeStateHash());
    console.log({minY,pegHits,wheelHits,wheelAngle:engine.wheelAngle,totalImpacts:engine.totalImpacts,hash:engine.computeStateHash()});
  });
  it('separates bead trajectories from liquid even with identical seeds',()=>{
    const liquid=cascade(),beads=cascade(255);
    for(let t=0;t<120;t++){liquid.step();beads.step();}
    expect(beads.y).not.toEqual(liquid.y);
    expect(beads.computeStateHash()).not.toBe(liquid.computeStateHash());
  });
  it('replays a compact course byte 3 recipe bit for bit including orbit-relative gestures',()=>{
    const engine=cascade();
    engine.queueEvent({type:'torch',tick:0,x:32768,y:10000,radius:85,heat:62000,view:[340,220,4650]});
    engine.queueEvent({type:'stir',tick:120,x:32768,y:34000,radius:130,dx:480,dy:-250,view:[-710,300,4650]});
    engine.queueEvent({type:'gravity',tick:175,gravity:[-120,960]});
    engine.queueEvent({type:'material',tick:200,material:'honey'});
    for(let i=0;i<260;i++)engine.step();
    const bytes=encodeRecipe(engine.recipe),recipe=decodeRecipe(bytes);
    expect(bytes[6]).toBe(3);expect(bytes.length).toBeLessThan(2048);
    expect(recipe).toMatchObject({course:'cascade3d',version:2,ticks:260,events:engine.recipe.events});
    const replay=new PbfEngine3D({meta,rgba,recipe});
    for(let i=0;i<recipe.ticks;i++)replay.step();
    const hash=engine.computeStateHash();
    expect(hash).toMatch(/^[a-f0-9]{64}$/);expect(replay.computeStateHash()).toBe(hash);
    console.log({bytes:bytes.length,hash,replay:replay.computeStateHash()});
  });
});
