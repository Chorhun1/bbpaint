// Gradient fill (SPEC 4.3): from colour A at point a to colour B at point b, linear or radial,
// optionally in a few steps with an ordered-dither pattern between steps.
import type { RGBA } from '../model/color';

export type Dither = 'none' | 'bayer2' | 'bayer4' | 'bayer8' | 'checker' | 'hlines' | 'vlines' | 'diag' | 'cluster' | 'noise';

const B2 = [0, 2, 3, 1];
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function bayer8(): number[] {
  const out = new Array(64);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const v = 4 * B4[(y % 4) * 4 + (x % 4)] + B2[((y >> 2) % 2) * 2 + ((x >> 2) % 2)];
      out[y * 8 + x] = v;
    }
  return out;
}
const B8 = bayer8();
const LINES = [0, 2, 1, 3];
// clustered dots: grows a round dot from the middle of each 4x4 cell
const CLUSTER = [12, 5, 6, 13, 4, 0, 1, 7, 11, 3, 2, 8, 15, 10, 9, 14];

/** Threshold 0..1 for pixel (x, y). */
export function threshold(d: Dither, x: number, y: number): number {
  switch (d) {
    case 'bayer2':
      return (B2[(y & 1) * 2 + (x & 1)] + 0.5) / 4;
    case 'bayer4':
      return (B4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
    case 'bayer8':
      return (B8[(y & 7) * 8 + (x & 7)] + 0.5) / 64;
    case 'checker':
      return (x + y) & 1 ? 0.75 : 0.25;
    case 'hlines':
      return (LINES[y & 3] + 0.5) / 4;
    case 'vlines':
      return (LINES[x & 3] + 0.5) / 4;
    case 'diag':
      return (LINES[(x + y) & 3] + 0.5) / 4;
    case 'cluster':
      return (CLUSTER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
    case 'noise': {
      // stable per-pixel hash (white noise)
      let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }
    default:
      return 0.5;
  }
}

export type GradientSpec = { a: { x: number; y: number }; b: { x: number; y: number }; type: 'linear' | 'radial'; steps: number; dither: Dither; c0: RGBA; c1: RGBA };

/** Position 0..1 of a pixel centre along the gradient. */
export function gradT(g: GradientSpec, x: number, y: number): number {
  const px = x + 0.5, py = y + 0.5;
  const ax = g.a.x + 0.5, ay = g.a.y + 0.5, bx = g.b.x + 0.5, by = g.b.y + 0.5;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return 0;
  const t = g.type === 'radial' ? Math.hypot(px - ax, py - ay) / Math.sqrt(len2) : ((px - ax) * dx + (py - ay) * dy) / len2;
  return Math.max(0, Math.min(1, t));
}

/** Colour of pixel (x, y). With steps >= 2 the gradient is split into bands; dithering mixes neighbours. */
export function gradColor(g: GradientSpec, x: number, y: number, out: number[]): void {
  let t = gradT(g, x, y);
  if (g.steps >= 2) {
    const f = t * (g.steps - 1);
    let base = Math.floor(f);
    const frac = f - base;
    if (g.dither !== 'none' ? frac > threshold(g.dither, x, y) : frac >= 0.5) base++;
    t = Math.min(g.steps - 1, base) / (g.steps - 1);
  }
  for (let k = 0; k < 4; k++) out[k] = Math.round(g.c0[k] + (g.c1[k] - g.c0[k]) * t);
}
