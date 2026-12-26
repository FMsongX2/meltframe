import { describe, expect, it } from 'vitest';
import {
  applyBrushStroke, autoSegmentBorderBackground, decontaminateEdges, reconstructCleanPlate,
} from '..';

const w = 48, h = 48;
const index = (x: number, y: number) => y * w + x;
function square(background: number[]) {
  const rgba = new Uint8ClampedArray(w * h * 4), mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = index(x, y);
      const inside = x >= 16 && x < 32 && y >= 16 && y < 32;
      rgba.set(inside ? [240, 0, 0, 255] : background, i * 4);
      mask[i] = inside ? 255 : 0;
    }
  }
  return { rgba, mask };
}

describe('photo preparation', () => {
  it('never borrows texture across opposite edges of a masked image', () => {
    for (const edge of [0, w - 1]) {
      const rgba = new Uint8ClampedArray(w * h * 4), mask = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        mask[index(edge, y)] = 255;
        rgba[4 * index(w - 1 - edge, y)] = 255;
      }
      const plate = reconstructCleanPlate(rgba, mask, w, h);
      for (let y = 0; y < h; y++) expect(plate[4 * index(edge, y)]).toBe(0);
    }
  });

  it('fills enclosed highlights and keeps detached interior details but not border noise', () => {
    const white = [255, 255, 255, 255], green = [0, 150, 0, 255];
    const { rgba } = square(white);
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
      rgba.set(white, index(22 + x, 22 + y) * 4);
      rgba.set(green, index(5 + x, 5 + y) * 4);
      rgba.set(green, index(43 + x, 5 + y) * 4);
    }
    rgba.set(green, index(0, 24) * 4);
    const mask = autoSegmentBorderBackground(rgba, w, h);
    expect(mask[index(24, 24)]).toBe(255);
    expect(mask[index(7, 7)]).toBe(255);
    expect(mask[index(45, 7)]).toBe(0);
    expect(mask[index(0, 24)]).toBe(0);
    expect(mask[index(12, 12)]).toBe(0);
  });

  it('isolates a centered red square and allows local erase and add strokes', () => {
    const { rgba, mask: truth } = square([155, 155, 155, 255]);
    rgba.set([240, 0, 0, 255], index(4, 4) * 4);
    const mask = autoSegmentBorderBackground(rgba, w, h);
    expect(mask.map(a => a > 128 ? 255 : 0)).toEqual(truth);
    expect(mask[index(16, 24)]).toBeLessThan(255);
    applyBrushStroke(mask, w, h, 24, 24, 3, 'erase');
    expect(mask[index(24, 24)]).toBe(0);
    expect(mask[index(26, 24)]).toBe(0);
    expect(mask[index(28, 24)]).toBe(255);
    applyBrushStroke(mask, w, h, 24, 24, 2, 'add');
    expect(mask[index(24, 24)]).toBe(255);
    expect(mask[index(27, 24)]).toBe(0);
  });

  it('removes green spill from half-transparent edges and propagates red into thin rims', () => {
    const { rgba, mask } = square([0, 255, 0, 255]);
    for (const [x, alpha] of [[16, 128], [15, 32]]) {
      const i = index(x, 24);
      mask[i] = alpha;
      rgba.set([240 * alpha / 255, 255 - alpha, 0, 255], 4 * i);
    }
    const clean = decontaminateEdges(rgba, mask, w, h);
    for (const x of [15, 16]) {
      const i = index(x, 24);
      expect(clean[4 * i]).toBeGreaterThan(200);
      expect(clean[4 * i + 1]).toBeLessThan(3);
      expect(clean[4 * i + 3]).toBe(mask[i]);
    }
    expect(clean[3]).toBe(0);
  });

  it('restores the masked hole with opaque surrounding color and deterministic progress', () => {
    const background = [118, 137, 151, 255];
    const { rgba, mask } = square(background);
    for (let i = 0; i < mask.length; i++) if (mask[i]) rgba[4 * i + 3] = 0;
    const progress: number[] = [];
    const plate = reconstructCleanPlate(rgba, mask, w, h, { seed: 17, onProgress: p => progress.push(p) });
    expect(plate.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
    expect(plate.every((v, i) => Math.abs(v - background[i % 4]) <= 1)).toBe(true);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress.every((v, i) => !i || v >= progress[i - 1])).toBe(true);
    for (let i = 0; i < mask.length; i++) if (!mask[i]) rgba[i * 4] += i % 13;
    const textured = reconstructCleanPlate(rgba, mask, w, h, { seed: 17 });
    expect(textured).toEqual(reconstructCleanPlate(rgba, mask, w, h, { seed: 17 }));
  });
});
