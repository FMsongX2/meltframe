import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decodeRecipe, encodeRecipe, fromFloat, LedgeField, materialIds, PbfEngine,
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
      bytes[6]=3;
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
