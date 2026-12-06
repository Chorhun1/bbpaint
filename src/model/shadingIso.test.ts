import { describe, expect, it } from 'vitest';
import { shadingRows, rgbToHsl, hslToRgb, type RGB } from './colorShading';
import { isoBox, isoBoxSize } from './isoBox';

describe('colour shading', () => {
  const base: RGB = [70, 110, 160];
  const rows = shadingRows(base);
  it('keeps the base in the middle of every row', () => {
    for (const r of Object.values(rows)) {
      expect(r).toHaveLength(7);
      expect(r[3]).toEqual(base);
    }
  });
  it('shade row runs dark to light, leaning cool then warm', () => {
    const L = rows.shade.map((c) => rgbToHsl(c).l);
    for (let i = 1; i < 7; i++) expect(L[i]).toBeGreaterThan(L[i - 1]);
    // the darkest is bluer than the lightest
    const [d, l] = [rows.shade[0], rows.shade[6]];
    expect(d[2] / (d[0] + 1)).toBeGreaterThan(l[2] / (l[0] + 1));
  });
  it('no warmth: the shade row keeps the hue', () => {
    const r = shadingRows(base, 0);
    expect(Math.abs(rgbToHsl(r.shade[1]).h - rgbToHsl(base).h)).toBeLessThan(3);
  });
  it('hsl round trip', () => {
    for (const c of [[0, 0, 0], [255, 255, 255], [12, 200, 90], [250, 10, 140]] as RGB[]) expect(hslToRgb(rgbToHsl(c))).toEqual(c);
  });
});

describe('isometric box', () => {
  const o = { left: 4, right: 4, height: 5, corner: 2 as const, top: [1, 1, 1] as RGB, leftFace: [2, 2, 2] as RGB, rightFace: [3, 3, 3] as RGB, stroke: null, highlight: null };
  it('has the size from its steps', () => {
    const im = isoBox(o);
    expect([im.width, im.height]).toEqual([18, 14]);
    expect(isoBoxSize({ ...o, corner: 3 })).toEqual({ w: 19, h: 14 });
  });
  it('an even box is mirror-symmetric (left face mirrors right face)', () => {
    const im = isoBox(o);
    const a = (x: number, y: number) => im.data[(y * im.width + x) * 4 + 3];
    for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) expect(!!a(x, y)).toBe(!!a(im.width - 1 - x, y));
  });
});
