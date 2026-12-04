import { describe, expect, it } from 'vitest';
import { applyEffect, curveLut, DEFAULTS } from './effects';
import { oklchToRgb, rgbToOklch } from './color';
import { gradColor } from '../tools/gradient';

const img = (w: number, h: number, fill?: [number, number, number, number]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  if (fill) for (let i = 0; i < w * h; i++) data.set(fill, i * 4);
  return { width: w, height: h, data };
};

describe('effects', () => {
  it('outline goes around a pixel', () => {
    const a = img(5, 5);
    a.data.set([255, 0, 0, 255], (2 * 5 + 2) * 4);
    const out = applyEffect('outline', a, { ...DEFAULTS.outline, color: [0, 0, 255, 255] });
    expect([...out.data.slice((2 * 5 + 1) * 4, (2 * 5 + 1) * 4 + 4)]).toEqual([0, 0, 255, 255]);
    expect(out.data[(1 * 5 + 1) * 4 + 3]).toBe(255); // square corners include diagonals
    const round = applyEffect('outline', a, { ...DEFAULTS.outline, corners: 'round' });
    expect(round.data[(0 * 5 + 0) * 4 + 3]).toBe(0);
  });
  it('invert, posterize, offset wrap, mirror', () => {
    const a = img(2, 1, [10, 20, 30, 255]);
    expect([...applyEffect('invert', a, DEFAULTS.invert).data.slice(0, 4)]).toEqual([245, 235, 225, 255]);
    expect(applyEffect('posterize', a, { levels: 2, dither: 'none' }).data[0]).toBe(0);
    const b = img(3, 1);
    b.data.set([1, 0, 0, 255], 0);
    expect(applyEffect('offset', b, { dx: -1, dy: 0, wrap: true, scale: 100 }).data[2 * 4]).toBe(1);
    expect(applyEffect('mirror', b, { h: true, v: false }).data[2 * 4]).toBe(1);
  });
  it('rotate 90 keeps pixel count, palettize picks nearest', () => {
    const a = img(4, 4);
    a.data.set([9, 9, 9, 255], 0);
    const r = applyEffect('rotate', a, { angle: 90, smooth: false });
    let n = 0;
    for (let i = 3; i < r.data.length; i += 4) if (r.data[i]) n++;
    expect(n).toBe(1);
    const p = applyEffect('palettize', img(1, 1, [250, 10, 10, 255]), { dither: 'none' }, [
      [0, 0, 0, 255],
      [255, 0, 0, 255]
    ]);
    expect([...p.data]).toEqual([255, 0, 0, 255]);
  });
  it('curves and drop shadow', () => {
    const lut = curveLut([
      [0, 0],
      [255, 255]
    ]);
    expect(lut[128]).toBe(128);
    const a = img(3, 3);
    a.data.set([255, 255, 255, 255], 0);
    const s = applyEffect('dropShadow', a, { color: [0, 0, 0, 255], opacity: 100, dx: 1, dy: 1, blur: 0 });
    expect(s.data[(1 * 3 + 1) * 4 + 3]).toBe(255);
  });
});

describe('colour', () => {
  it('OKLCh round trip', () => {
    for (const c of [[216, 56, 74], [0, 0, 0], [255, 255, 255], [30, 120, 240]] as [number, number, number][]) {
      const back = oklchToRgb(rgbToOklch(...c));
      back.forEach((v, i) => expect(Math.abs(v - c[i])).toBeLessThanOrEqual(1));
    }
  });
  it('gradient steps', () => {
    const out = [0, 0, 0, 0];
    const g = { a: { x: 0, y: 0 }, b: { x: 9, y: 0 }, type: 'linear' as const, steps: 2, dither: 'none' as const, c0: [0, 0, 0, 255] as [number, number, number, number], c1: [255, 255, 255, 255] as [number, number, number, number] };
    gradColor(g, 1, 0, out);
    expect(out[0]).toBe(0);
    gradColor(g, 8, 0, out);
    expect(out[0]).toBe(255);
  });
});

import { edgeScale } from './resample';
describe('edge-aware scaling', () => {
  it('cuts a staircase corner and only uses source colours', () => {
    // 2x2: red on the diagonal, transparent elsewhere
    const data = new Uint8ClampedArray(16);
    data.set([255, 0, 0, 255], 0);
    data.set([255, 0, 0, 255], 12);
    data.set([0, 0, 255, 255], 4);
    data.set([0, 0, 255, 255], 8);
    const out = edgeScale({ width: 2, height: 2, data }, 8, 8, true);
    const colours = new Set<string>();
    for (let i = 0; i < out.data.length; i += 4) colours.add(out.data.slice(i, i + 4).join());
    expect([...colours].sort()).toEqual(['0,0,255,255', '255,0,0,255']);
    // nearest would keep the top-right quarter fully blue; edge scaling moves some pixels
    let diff = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (out.data[(y * 8 + x) * 4] !== ((x < 4) === (y < 4) ? 255 : 0)) diff++;
    expect(diff).toBeGreaterThan(0);
  });
});
