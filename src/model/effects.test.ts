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
    const out = applyEffect('outline', a, { ...DEFAULTS.outline, stops: [{ pos: 0, color: [0, 0, 255, 255] }] });
    expect([...out.data.slice((2 * 5 + 1) * 4, (2 * 5 + 1) * 4 + 4)]).toEqual([0, 0, 255, 255]);
    expect(out.data[(1 * 5 + 1) * 4 + 3]).toBe(255); // square corners include diagonals
    const round = applyEffect('outline', a, { ...DEFAULTS.outline, shape: 'diamond' });
    expect(round.data[(0 * 5 + 0) * 4 + 3]).toBe(0);
  });
  it('invert, posterize, offset wrap, mirror', () => {
    const a = img(2, 1, [10, 20, 30, 255]);
    expect([...applyEffect('invert', a, DEFAULTS.invert).data.slice(0, 4)]).toEqual([245, 235, 225, 255]);
    expect(applyEffect('posterize', a, { levels: 2, dither: 'none', strength: 50 }).data[0]).toBe(0);
    const b = img(3, 1);
    b.data.set([1, 0, 0, 255], 0);
    expect(applyEffect('offset', b, { dx: -1, dy: 0, wrap: true, scale: 100 }).data[2 * 4]).toBe(1);
    expect(applyEffect('mirror', b, { h: true, v: false }).data[2 * 4]).toBe(1);
  });
  it('rotate 90 keeps pixel count, palettize picks nearest', () => {
    const a = img(4, 4);
    a.data.set([9, 9, 9, 255], 0);
    const r = applyEffect('rotate', a, { angle: 90, cx: -1, cy: -1, method: 'nearest' });
    let n = 0;
    for (let i = 3; i < r.data.length; i += 4) if (r.data[i]) n++;
    expect(n).toBe(1);
    const p = applyEffect('palettize', img(1, 1, [250, 10, 10, 255]), { dither: 'none', strength: 50 }, [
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

describe('new effects', () => {
  it('desaturate only touches chosen channels', () => {
    const out = applyEffect('desaturate', img(1, 1, [200, 0, 0, 255]), { ...DEFAULTS.desaturate, g: false, b: false });
    expect(out.data[0]).toBe(60);
    expect(out.data[1]).toBe(0);
  });
  it('brightness defaults change nothing, tint colours', () => {
    const a = img(1, 1, [100, 150, 200, 255]);
    expect([...applyEffect('brightness', a, DEFAULTS.brightness).data]).toEqual([100, 150, 200, 255]);
    const t = applyEffect('brightness', a, { ...DEFAULTS.brightness, tint: [255, 0, 0, 255], tintAmount: 100 });
    expect(t.data[1]).toBe(0);
  });
  it('blur spreads, keepColors stays in the palette', () => {
    const a = img(7, 1);
    a.data.set([255, 0, 0, 255], 3 * 4);
    const b = applyEffect('blur', a, { ...DEFAULTS.blur, radius: 2 });
    expect(b.data[2 * 4 + 3]).toBeGreaterThan(0);
    const k = applyEffect('blur', a, { ...DEFAULTS.blur, radius: 2, keepColors: true });
    for (let i = 0; i < 7; i++) expect([0, 255]).toContain(k.data[i * 4 + 3]);
  });
  it('outer glow lights pixels next to the shape, bands make flat steps', () => {
    const a = img(9, 9);
    for (let y = 3; y <= 5; y++) for (let x = 3; x <= 5; x++) a.data.set([255, 255, 255, 255], (y * 9 + x) * 4);
    const g = applyEffect('glow', a, { ...DEFAULTS.glow, radius: 3, bands: 2 });
    const alpha = g.data[(4 * 9 + 6) * 4 + 3];
    expect(alpha).toBeGreaterThan(0);
    expect([128, 255]).toContain(alpha);
  });
  it('gradient goes from first to last stop along the line', () => {
    const a = img(10, 1);
    const g = applyEffect('gradient', a, { ...DEFAULTS.gradient, stops: [{ pos: 0, color: [0, 0, 0, 255] }, { pos: 1, color: [255, 255, 255, 255] }], x0: 0, y0: 0.5, x1: 10, y1: 0.5, steps: 0 });
    expect(g.data[0]).toBeLessThan(20);
    expect(g.data[9 * 4]).toBeGreaterThan(235);
  });
  it('rotate around a pivot', () => {
    const a = img(5, 5);
    a.data.set([1, 2, 3, 255], (0 * 5 + 2) * 4);
    const r = applyEffect('rotate', a, { angle: 90, cx: 2.5, cy: 2.5, method: 'nearest' });
    expect(r.data[(2 * 5 + 4) * 4 + 3]).toBe(255);
  });
});

import { rotateImageAt, rotationCentre } from './effects';
describe('rotating a placed picture', () => {
  it('90 degrees turns a bar and keeps it whole', () => {
    // a 4x1 bar at (2,4) turned around its centre
    const data = new Uint8ClampedArray(16).fill(255);
    const [cx, cy] = rotationCentre({ x: 2, y: 4, w: 4, h: 1 });
    const r = rotateImageAt({ x: 2, y: 4, width: 4, height: 1, data }, 90, cx, cy);
    expect([r.width, r.height]).toEqual([1, 4]);
    let n = 0;
    for (let i = 3; i < r.data.length; i += 4) if (r.data[i]) n++;
    expect(n).toBe(4);
    expect([r.x, r.y]).toEqual([3, 2]);
  });
  it('0 degrees changes nothing', () => {
    const data = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]);
    const r = rotateImageAt({ x: 1, y: 1, width: 2, height: 1, data }, 0, 2, 1.5);
    expect([r.x, r.y, r.width, r.height]).toEqual([1, 1, 2, 1]);
    expect([...r.data]).toEqual([...data]);
  });
});

import { shadeColor, shadingMap } from '../tools/painter';
describe('shading any colour', () => {
  it('darker and lighter by lightness, and the palette first in auto mode', () => {
    const mid = [120, 160, 90, 255];
    const d = shadeColor(mid, 1, { mode: 'light', step: 10, hue: 8 });
    const l = shadeColor(mid, -1, { mode: 'light', step: 10, hue: 8 });
    const lum = (c: ArrayLike<number>) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    expect(lum(d)).toBeLessThan(lum(mid));
    expect(lum(l)).toBeGreaterThan(lum(mid));
    const pal = [[255, 255, 255, 255], [10, 10, 10, 255]] as [number, number, number, number][];
    const m = shadingMap(pal, 1, { mode: 'auto', step: 10, hue: 0 });
    const out = [0, 0, 0, 0];
    expect(m([255, 255, 255, 255], out)).toBe(true);
    expect(out).toEqual([10, 10, 10, 255]);
    expect(m([120, 160, 90, 255], out)).toBe(true);
    expect(lum(out)).toBeLessThan(lum(mid));
    const only = shadingMap(pal, 1, { mode: 'palette', step: 10, hue: 0 });
    expect(only([120, 160, 90, 255], out)).toBe(false);
  });
});
