// Effects (SPEC 4.9). Each effect turns one layer image into a new image of the same size.
// The caller limits the result to the selection and records undo.
import type { Image } from '../io/png';
import type { RGBA } from './color';
import { hsvToRgb, rgbToHsv } from './color';
import { threshold, type Dither } from '../tools/gradient';
import { nearest } from './resample';

export type EffectId =
  | 'offset'
  | 'mirror'
  | 'rotate'
  | 'isometric'
  | 'desaturate'
  | 'invert'
  | 'hsv'
  | 'brightness'
  | 'curves'
  | 'palettize'
  | 'posterize'
  | 'gradient'
  | 'gradientMap'
  | 'outline'
  | 'blur'
  | 'motionBlur'
  | 'glow'
  | 'dropShadow'
  | 'radialShadow';

export const EFFECT_GROUPS: { group: string; ids: EffectId[] }[] = [
  { group: 'transform', ids: ['offset', 'mirror', 'rotate', 'isometric'] },
  { group: 'color', ids: ['desaturate', 'invert', 'hsv', 'brightness', 'curves', 'palettize', 'posterize', 'gradientMap'] },
  { group: 'draw', ids: ['gradient', 'outline'] },
  { group: 'blur', ids: ['blur', 'motionBlur'] },
  { group: 'light', ids: ['glow', 'dropShadow', 'radialShadow'] }
];

export type Stop = { pos: number; color: RGBA };
export type Params = Record<string, number | boolean | string | number[][] | RGBA | RGBA[] | Stop[] | number[]>;

const S = (pos: number, color: RGBA): Stop => ({ pos, color });
const line = (): number[][] => [
  [0, 0],
  [255, 255]
];

export const DEFAULTS: Record<EffectId, Params> = {
  offset: { dx: 0, dy: 0, wrap: true, scale: 100 },
  mirror: { h: true, v: false },
  rotate: { angle: 0, cx: -1, cy: -1, method: 'rotsprite' },
  isometric: { face: 'top' },
  desaturate: { r: true, g: true, b: true, a: false, amount: 100, method: 'luma' },
  invert: { r: true, g: true, b: true, a: false },
  hsv: { hue: 0, sat: 0, val: 0, wrap: false },
  brightness: { rShift: 0, gShift: 0, bShift: 0, brightness: 0, contrast: 100, saturation: 100, rValue: 100, gValue: 100, bValue: 100, tint: [255, 255, 255, 255], tintAmount: 0, wrap: false },
  curves: { channel: 'rgb', rgb: line(), r: line(), g: line(), b: line(), a: line() },
  palettize: { dither: 'none', strength: 50 },
  posterize: { levels: 4, dither: 'none', strength: 50 },
  gradient: {
    stops: [S(0, [20, 16, 36, 255]), S(1, [255, 230, 160, 255])],
    type: 'linear',
    x0: -1,
    y0: -1,
    x1: -1,
    y1: -1,
    repeat: 'none',
    steps: 0,
    dither: 'none',
    blend: 'replace'
  },
  gradientMap: { stops: [S(0, [20, 16, 36, 255]), S(0.5, [216, 56, 74, 255]), S(1, [255, 230, 160, 255])], steps: 0, dither: 'none', repeat: 'none', count: 1 },
  outline: { stops: [S(0, [0, 0, 0, 255]), S(1, [80, 40, 120, 255])], gradient: false, thickness: 1, where: 'outside', shape: 'square', threshold: 1 },
  blur: { kind: 'gaussian', radius: 2, alpha: true, keepColors: false },
  motionBlur: { angle: 0, length: 4, alpha: true, keepColors: false },
  glow: { mode: 'outer', color: [255, 220, 120, 255], radius: 3, strength: 100, threshold: 180, bands: 0, dither: 'none' },
  dropShadow: { color: [0, 0, 0, 255], opacity: 60, dx: 1, dy: 1, blur: 0 },
  radialShadow: { cx: -1, cy: -1, length: 4, color: [0, 0, 0, 255], opacity: 50 }
};

export const DITHERS = ['none', 'bayer2', 'bayer4', 'bayer8', 'checker', 'hlines', 'vlines', 'diag', 'cluster', 'noise', 'floyd'] as const;

const at = (img: Image, x: number, y: number) => (y * img.width + x) * 4;
const copy = (img: Image): Image => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });
const blank = (img: Image): Image => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data.length) });
const clamp = (v: number, lo = 0, hi = 255) => (v < lo ? lo : v > hi ? hi : v);
const wrapByte = (v: number) => ((Math.round(v) % 256) + 256) % 256;

/** src over dst (straight alpha), in place in dst. */
function over(dst: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number) {
  const sa = a / 255, da = dst[i + 3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  dst[i] = (r * sa + dst[i] * da * (1 - sa)) / oa;
  dst[i + 1] = (g * sa + dst[i + 1] * da * (1 - sa)) / oa;
  dst[i + 2] = (b * sa + dst[i + 2] * da * (1 - sa)) / oa;
  dst[i + 3] = oa * 255;
}

// ---------- gradients with stops (shared by gradient, gradient map, outline) ----------
/** Colour at t (0..1). steps > 1: that many flat bands; dither (with x, y) mixes neighbouring bands. */
export function stopColor(stops: Stop[], t: number, out: number[], steps = 0, dither: string = 'none', x = 0, y = 0): void {
  const list = stops.length ? stops : [S(0, [0, 0, 0, 255])];
  t = clamp(t, 0, 1);
  if (steps > 1) {
    const f = t * (steps - 1);
    let k = Math.floor(f);
    const frac = f - k;
    if (dither !== 'none' && dither !== 'floyd') k += frac > threshold(dither as Dither, x, y) ? 1 : 0;
    else k = Math.round(f);
    t = Math.min(steps - 1, k) / (steps - 1);
  }
  let i = 0;
  while (i < list.length - 1 && t > list[i + 1].pos) i++;
  const a = list[i], b = list[Math.min(list.length - 1, i + 1)];
  const span = b.pos - a.pos;
  let u = span > 0 ? clamp((t - a.pos) / span, 0, 1) : 0;
  // no steps but a dither pattern: only the stop colours are used, mixed by the pattern
  if (steps <= 1 && dither !== 'none' && dither !== 'floyd') u = u > threshold(dither as Dither, x, y) ? 1 : 0;
  for (let k = 0; k < 4; k++) out[k] = a.color[k] + (b.color[k] - a.color[k]) * u;
}

/** Fast colour lookup for many pixels: a table when no pattern is involved, otherwise stopColor. */
export function gradientSampler(stops: Stop[], steps: number, dither: string): (t: number, x: number, y: number, out: number[]) => void {
  const sorted = sortStops(stops);
  const patterned = dither !== 'none' && dither !== 'floyd';
  if (patterned) return (t, x, y, out) => stopColor(sorted, t, out, steps, dither, x, y);
  const N = 1024;
  const lut = new Float32Array((N + 1) * 4);
  const c = [0, 0, 0, 0];
  for (let i = 0; i <= N; i++) {
    stopColor(sorted, i / N, c, steps, 'none');
    lut.set(c, i * 4);
  }
  return (t, _x, _y, out) => {
    const i = Math.round(clamp(t, 0, 1) * N) * 4;
    out[0] = lut[i];
    out[1] = lut[i + 1];
    out[2] = lut[i + 2];
    out[3] = lut[i + 3];
  };
}

export function sortStops(stops: Stop[]): Stop[] {
  return [...stops].sort((a, b) => a.pos - b.pos);
}

/** Start and end points; -1 means "not set yet": left to right through the middle. */
export function gradientEnds(p: Params, W: number, H: number): [number, number, number, number] {
  const n = (k: string) => p[k] as number;
  if (n('x0') < 0 && n('x1') < 0) return [0, H / 2, W, H / 2];
  return [n('x0'), n('y0'), n('x1'), n('y1')];
}

/** Fast per-pixel position: everything that does not depend on the pixel is worked out once. */
export function gradientMapper(p: Params, W: number, H: number): (x: number, y: number) => number {
  const [x0, y0, x1, y1] = gradientEnds(p, W, H);
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1, len = Math.sqrt(len2);
  const base = Math.atan2(dy, dx), mode = p.repeat as string;
  const kind = p.type as string;
  return (x, y) => {
    const px = x + 0.5 - x0, py = y + 0.5 - y0;
    let t: number;
    if (kind === 'radial') t = Math.sqrt(px * px + py * py) / len;
    else if (kind === 'angle') t = ((Math.atan2(py, px) - base) / (Math.PI * 2) + 2) % 1;
    else if (kind === 'diamond') t = (Math.abs(px * dx + py * dy) + Math.abs(-px * dy + py * dx)) / len2;
    else if (kind === 'reflect') t = Math.abs((px * dx + py * dy) / len2);
    else t = (px * dx + py * dy) / len2;
    return repeatT(t, mode);
  };
}

/** Position 0..1 along the gradient for pixel (x, y). */
export function gradientT(p: Params, x: number, y: number, W: number, H: number): number {
  const [x0, y0, x1, y1] = gradientEnds(p, W, H);
  const px = x + 0.5, py = y + 0.5;
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  let t: number;
  switch (p.type) {
    case 'radial':
      t = Math.hypot(px - x0, py - y0) / len;
      break;
    case 'angle':
      t = ((Math.atan2(py - y0, px - x0) - Math.atan2(dy, dx)) / (Math.PI * 2) + 2) % 1;
      break;
    case 'diamond':
      t = (Math.abs((px - x0) * dx + (py - y0) * dy) + Math.abs((px - x0) * -dy + (py - y0) * dx)) / (len * len);
      break;
    case 'reflect':
      t = Math.abs(((px - x0) * dx + (py - y0) * dy) / (len * len));
      break;
    default:
      t = ((px - x0) * dx + (py - y0) * dy) / (len * len);
  }
  return repeatT(t, p.repeat as string);
}

/** Applies the repeat mode; 'clip' gives NaN outside 0..1 (those pixels are left alone). */
export function repeatT(t: number, mode: string): number {
  if (mode === 'repeat') return ((t % 1) + 1) % 1;
  if (mode === 'mirror') {
    const m = ((t % 2) + 2) % 2;
    return m > 1 ? 2 - m : m;
  }
  if (mode === 'clip') return t < -1e-6 || t > 1 + 1e-6 ? NaN : clamp(t, 0, 1);
  return clamp(t, 0, 1);
}

function gradientFill(img: Image, p: Params): Image {
  const out = copy(img);
  const W = img.width, H = img.height;
  const sample = gradientSampler(p.stops as Stop[], p.steps as number, p.dither as string);
  const tAt = gradientMapper(p, W, H);
  const c = [0, 0, 0, 0];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = at(img, x, y);
      const has = img.data[i + 3] > 0;
      if (p.blend === 'inside' && !has) continue;
      const t = tAt(x, y);
      if (Number.isNaN(t)) continue;
      sample(t, x, y, c);
      if (p.blend === 'inside') {
        out.data[i] = c[0];
        out.data[i + 1] = c[1];
        out.data[i + 2] = c[2];
        out.data[i + 3] = (img.data[i + 3] * c[3]) / 255;
      } else if (p.blend === 'over') over(out.data, i, c[0], c[1], c[2], c[3]);
      else if (p.blend === 'behind') {
        out.data.set([c[0], c[1], c[2], c[3]], i);
        if (has) over(out.data, i, img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]);
      } else out.data.set([c[0], c[1], c[2], c[3]], i);
    }
  return out;
}

// ---------- transform ----------
function offset(img: Image, p: Params): Image {
  const out = blank(img);
  const W = img.width, H = img.height;
  const k = Math.max(0.01, (p.scale as number) / 100);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let sx = Math.floor((x - (p.dx as number) - W / 2) / k + W / 2);
      let sy = Math.floor((y - (p.dy as number) - H / 2) / k + H / 2);
      if (p.wrap) {
        sx = ((sx % W) + W) % W;
        sy = ((sy % H) + H) % H;
      } else if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
      out.data.set(img.data.subarray(at(img, sx, sy), at(img, sx, sy) + 4), at(img, x, y));
    }
  return out;
}

function mirror(img: Image, p: Params): Image {
  const out = blank(img);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const sx = p.h ? img.width - 1 - x : x, sy = p.v ? img.height - 1 - y : y;
      out.data.set(img.data.subarray(at(img, sx, sy), at(img, sx, sy) + 4), at(img, x, y));
    }
  return out;
}

/** Centre of rotation; -1 means the middle of the picture. */
export function rotatePivot(p: Params, W: number, H: number): [number, number] {
  const cx = p.cx as number, cy = p.cy as number;
  return [cx < 0 ? W / 2 : cx, cy < 0 ? H / 2 : cy];
}

/** Rotation around the pivot. 'rotsprite': upscale x8 with a pixel-art scaler, rotate, sample back. */
function rotate(img: Image, p: Params): Image {
  const a = ((p.angle as number) * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const k = p.method === 'rotsprite' ? 8 : 1;
  const src = k > 1 ? nearestScale2x3(img) : img;
  const out = blank(img);
  const [cx, cy] = rotatePivot(p, img.width, img.height);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const sx = (dx * cos + dy * sin + cx) * k, sy = (-dx * sin + dy * cos + cy) * k;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      if (ix < 0 || iy < 0 || ix >= src.width || iy >= src.height) continue;
      out.data.set(src.data.subarray(at(src, ix, iy), at(src, ix, iy) + 4), at(img, x, y));
    }
  return out;
}

/**
 * Rotates a picture that sits at (img.x, img.y) around the document point (cx, cy). The result
 * grows to hold the turned corners. `src` may be the picture already scaled up 8 times with the
 * pixel-art scaler (smoother edges, like RotSprite); `k` is that scale.
 */
export function rotateImageAt(img: Image & { x: number; y: number }, angleDeg: number, cx: number, cy: number, src: Image = img, k = 1): Image & { x: number; y: number } {
  const a = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [px, py] of [[img.x, img.y], [img.x + img.width, img.y], [img.x, img.y + img.height], [img.x + img.width, img.y + img.height]]) {
    const dx = px - cx, dy = py - cy;
    const X = dx * cos - dy * sin + cx, Y = dx * sin + dy * cos + cy;
    x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y);
  }
  const ox = Math.floor(x0 + 1e-6), oy = Math.floor(y0 + 1e-6);
  const w = Math.max(1, Math.ceil(x1 - 1e-6) - ox), h = Math.max(1, Math.ceil(y1 - 1e-6) - oy);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = ox + x + 0.5 - cx, dy = oy + y + 0.5 - cy;
      const sx = (dx * cos + dy * sin + cx - img.x) * k, sy = (-dx * sin + dy * cos + cy - img.y) * k;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      if (ix < 0 || iy < 0 || ix >= src.width || iy >= src.height) continue;
      const si = (iy * src.width + ix) * 4;
      data.set(src.data.subarray(si, si + 4), (y * w + x) * 4);
    }
  return { width: w, height: h, data, x: ox, y: oy };
}

/**
 * Centre for turning a box: its middle, nudged by half a pixel when the width and height differ in
 * evenness so that quarter turns land exactly on the pixel grid.
 */
export function rotationCentre(b: { x: number; y: number; w: number; h: number }): [number, number] {
  const cx = b.x + b.w / 2;
  let cy = b.y + b.h / 2;
  if ((b.w - b.h) % 2) cy = Math.floor(cy);
  return [cx, cy];
}

/** The picture scaled up 8 times with the pixel-art scaler (for smooth rotation). */
export function rotspriteSource(img: Image): Image {
  return nearestScale2x3(img);
}

function nearestScale2x3(img: Image): Image {
  let cur = img;
  for (let i = 0; i < 3; i++) cur = scale2x(cur);
  return cur;
}

function scale2x(img: Image): Image {
  const { width: W, height: H, data } = img;
  const out = new Uint8ClampedArray(W * H * 16);
  const idx = (x: number, y: number) => (Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4;
  const same = (a: number, b: number) => data[a] === data[b] && data[a + 1] === data[b + 1] && data[a + 2] === data[b + 2] && data[a + 3] === data[b + 3];
  const put = (x: number, y: number, s: number) => out.set(data.subarray(s, s + 4), (y * W * 2 + x) * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const P = idx(x, y), A = idx(x, y - 1), B = idx(x + 1, y), C = idx(x - 1, y), D = idx(x, y + 1);
      let e0 = P, e1 = P, e2 = P, e3 = P;
      if (!same(C, B) && !same(A, D)) {
        if (same(C, A)) e0 = A;
        if (same(A, B)) e1 = B;
        if (same(D, C)) e2 = C;
        if (same(B, D)) e3 = D;
      }
      put(2 * x, 2 * y, e0);
      put(2 * x + 1, 2 * y, e1);
      put(2 * x, 2 * y + 1, e2);
      put(2 * x + 1, 2 * y + 1, e3);
    }
  return { width: W * 2, height: H * 2, data: out };
}

/** Flat picture onto an isometric face (2:1 pixel ratio), centred. */
function isometric(img: Image, p: Params): Image {
  const out = blank(img);
  const W = img.width, H = img.height;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = x - W / 2, dy = y - H / 2;
      let sx: number, sy: number;
      if (p.face === 'top') {
        sx = dy + dx / 2 + W / 2;
        sy = dy - dx / 2 + H / 2;
      } else if (p.face === 'left') {
        sx = dx + W / 2;
        sy = dy - dx / 2 + H / 2;
      } else {
        sx = dx + W / 2;
        sy = dy + dx / 2 + H / 2;
      }
      const ix = Math.floor(sx), iy = Math.floor(sy);
      if (ix < 0 || iy < 0 || ix >= W || iy >= H) continue;
      out.data.set(img.data.subarray(at(img, ix, iy), at(img, ix, iy) + 4), at(img, x, y));
    }
  return out;
}

// ---------- colour ----------
function perPixel(img: Image, fn: (c: number[]) => void): Image {
  const out = copy(img);
  const c = [0, 0, 0, 0];
  for (let i = 0; i < out.data.length; i += 4) {
    if (!out.data[i + 3]) continue;
    c[0] = out.data[i];
    c[1] = out.data[i + 1];
    c[2] = out.data[i + 2];
    c[3] = out.data[i + 3];
    fn(c);
    out.data[i] = c[0];
    out.data[i + 1] = c[1];
    out.data[i + 2] = c[2];
    out.data[i + 3] = c[3];
  }
  return out;
}

/** Smooth curve through the points (x, y in 0..255) as a 256-entry table: a monotone cubic
 *  spline (Fritsch-Carlson), so it bends softly through every point without overshooting. */
export function curveLut(points: number[][]): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  const pts = [...points].sort((a, b) => a[0] - b[0]).filter((p, i, a) => i === 0 || p[0] > a[i - 1][0]);
  const n = pts.length;
  if (n === 0) {
    for (let v = 0; v < 256; v++) lut[v] = v;
    return lut;
  }
  if (n === 1) return lut.fill(pts[0][1]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const d = new Array(n - 1).fill(0).map((_, i) => (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    const h = Math.hypot(a, b);
    if (h > 3) {
      m[i] = (3 / h) * a * d[i];
      m[i + 1] = (3 / h) * b * d[i];
    }
  }
  let k = 0;
  for (let v = 0; v < 256; v++) {
    if (v <= xs[0]) lut[v] = ys[0];
    else if (v >= xs[n - 1]) lut[v] = ys[n - 1];
    else {
      while (k < n - 2 && v > xs[k + 1]) k++;
      const h = xs[k + 1] - xs[k], t = (v - xs[k]) / h;
      const t2 = t * t, t3 = t2 * t;
      const y = (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
      lut[v] = Math.round(y);
    }
  }
  return lut;
}

/** Ready-made curves for the curves window. */
export const CURVE_PRESETS: Record<string, number[][]> = {
  reset: line(),
  brighter: [
    [0, 0],
    [110, 160],
    [255, 255]
  ],
  darker: [
    [0, 0],
    [150, 100],
    [255, 255]
  ],
  contrast: [
    [0, 0],
    [64, 40],
    [192, 216],
    [255, 255]
  ],
  soft: [
    [0, 30],
    [128, 128],
    [255, 225]
  ],
  fade: [
    [0, 50],
    [255, 220]
  ],
  invert: [
    [0, 255],
    [255, 0]
  ],
  steps: [
    [0, 0],
    [70, 40],
    [90, 120],
    [160, 140],
    [180, 220],
    [255, 255]
  ]
};

function nearestIn(palette: RGBA[], r: number, g: number, b: number): RGBA {
  let best = palette[0], bd = Infinity;
  for (const c of palette) {
    const d = 2 * (c[0] - r) ** 2 + 4 * (c[1] - g) ** 2 + 3 * (c[2] - b) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/** Colour reduction with ordered or error-diffusion dithering; strength 0..100. */
function quantize(img: Image, map: (r: number, g: number, b: number) => [number, number, number], dither: string, strength = 50): Image {
  const out = copy(img);
  const W = img.width, H = img.height;
  const k = strength / 100;
  const err = dither === 'floyd' ? new Float32Array(W * H * 3) : null;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = at(img, x, y);
      if (!img.data[i + 3]) continue;
      let r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      if (err) {
        const e = (y * W + x) * 3;
        r += err[e];
        g += err[e + 1];
        b += err[e + 2];
      } else if (dither !== 'none') {
        const d = (threshold(dither as Dither, x, y) - 0.5) * 96 * k;
        r += d;
        g += d;
        b += d;
      }
      const [nr, ng, nb] = map(clamp(r), clamp(g), clamp(b));
      out.data[i] = nr;
      out.data[i + 1] = ng;
      out.data[i + 2] = nb;
      if (err) {
        const er = (r - nr) * k * 2, eg = (g - ng) * k * 2, eb = (b - nb) * k * 2;
        const spread = (dx: number, dy: number, f: number) => {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || xx >= W || yy >= H) return;
          const e = (yy * W + xx) * 3;
          err[e] += er * f;
          err[e + 1] += eg * f;
          err[e + 2] += eb * f;
        };
        spread(1, 0, 7 / 16);
        spread(-1, 1, 3 / 16);
        spread(0, 1, 5 / 16);
        spread(1, 1, 1 / 16);
      }
    }
  return out;
}

function brightness(img: Image, p: Params): Image {
  const n = (k: string) => p[k] as number;
  const ct = n('contrast') / 100, sat = n('saturation') / 100, br = n('brightness') * 2.55;
  const tint = p.tint as RGBA, ta = n('tintAmount') / 100;
  const fix = p.wrap ? wrapByte : (v: number) => clamp(Math.round(v));
  const mul = [n('rValue') / 100, n('gValue') / 100, n('bValue') / 100];
  const add = [n('rShift'), n('gShift'), n('bShift')];
  return perPixel(img, (c) => {
    let v = [0, 1, 2].map((k) => c[k] * mul[k] + add[k] + br);
    v = v.map((x) => (x - 128) * ct + 128);
    const l = 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2];
    v = v.map((x) => l + (x - l) * sat);
    if (ta > 0) {
      const lt = clamp(l, 0, 255) / 255;
      v = v.map((x, k) => x + (tint[k] * lt - x) * ta);
    }
    c[0] = fix(v[0]);
    c[1] = fix(v[1]);
    c[2] = fix(v[2]);
  });
}

// ---------- outline ----------
/** Whether (dx, dy) at ring d is part of the outline brush shape. */
function inShape(shape: string, dx: number, dy: number, d: number): boolean {
  if (shape === 'round') return dx * dx + dy * dy <= d * d + d * 0.8;
  if (shape === 'diamond') return Math.abs(dx) + Math.abs(dy) <= d;
  return true;
}

function outline(img: Image, p: Params): Image {
  const W = img.width, H = img.height;
  const th = p.threshold as number;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && img.data[at(img, x, y) + 3] >= th;
  const n = Math.max(1, p.thickness as number);
  const shape = p.shape as string;
  const out = copy(img);
  const stops = sortStops(p.stops as Stop[]);
  const near = (x: number, y: number, want: boolean): number => {
    for (let d = 1; d <= n; d++)
      for (let dy = -d; dy <= d; dy++)
        for (let dx = -d; dx <= d; dx++) {
          if (!inShape(shape, dx, dy, d)) continue;
          if (inShape(shape, dx, dy, d - 1) && Math.max(Math.abs(dx), Math.abs(dy)) < d) continue;
          if (solid(x + dx, y + dy) === want) return d;
        }
    return 0;
  };
  const c = [0, 0, 0, 0];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = solid(x, y);
      let d = 0;
      if (!s && (p.where === 'outside' || p.where === 'center')) d = near(x, y, true);
      if (s && (p.where === 'inside' || p.where === 'center')) d = near(x, y, false);
      if (!d) continue;
      // gradient runs from the shape's edge (0) to the outline's far edge (1)
      stopColor(stops, p.gradient && n > 1 ? (d - 1) / (n - 1) : 0, c);
      const i = at(img, x, y);
      out.data[i] = c[0];
      out.data[i + 1] = c[1];
      out.data[i + 2] = c[2];
      out.data[i + 3] = c[3];
    }
  return out;
}

// ---------- blur ----------
/** Separable blur of a premultiplied float image (4 channels). */
function blurFloat(src: Float32Array, W: number, H: number, kernel: Float32Array): Float32Array {
  const r = (kernel.length - 1) / 2;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        if (xx < 0 || xx >= W) continue;
        const w = kernel[k + r], s = (y * W + xx) * 4;
        tmp[o] += src[s] * w;
        tmp[o + 1] += src[s + 1] * w;
        tmp[o + 2] += src[s + 2] * w;
        tmp[o + 3] += src[s + 3] * w;
      }
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        if (yy < 0 || yy >= H) continue;
        const w = kernel[k + r], s = (yy * W + x) * 4;
        out[o] += tmp[s] * w;
        out[o + 1] += tmp[s + 1] * w;
        out[o + 2] += tmp[s + 2] * w;
        out[o + 3] += tmp[s + 3] * w;
      }
    }
  return out;
}

function kernelOf(kind: string, radius: number): Float32Array {
  const r = Math.max(0, Math.round(radius));
  const k = new Float32Array(2 * r + 1);
  const sigma = Math.max(0.5, r / 2);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    k[i + r] = kind === 'box' ? 1 : Math.exp(-(i * i) / (2 * sigma * sigma));
    sum += k[i + r];
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return k;
}

function toPremul(img: Image): Float32Array {
  const f = new Float32Array(img.data.length);
  for (let i = 0; i < f.length; i += 4) {
    const a = img.data[i + 3] / 255;
    f[i] = img.data[i] * a;
    f[i + 1] = img.data[i + 1] * a;
    f[i + 2] = img.data[i + 2] * a;
    f[i + 3] = a;
  }
  return f;
}

function fromPremul(f: Float32Array, img: Image, keepAlpha: boolean): Image {
  const out = blank(img);
  for (let i = 0; i < f.length; i += 4) {
    const a = f[i + 3];
    if (a <= 0.002) continue;
    if (keepAlpha && !img.data[i + 3]) continue;
    out.data[i] = f[i] / a;
    out.data[i + 1] = f[i + 1] / a;
    out.data[i + 2] = f[i + 2] / a;
    out.data[i + 3] = keepAlpha ? img.data[i + 3] : a * 255;
  }
  return out;
}

/** Keeps pixel art crisp: every colour goes back to the nearest colour the picture already had. */
function snapToOwnColors(res: Image, src: Image): Image {
  const set = new Map<number, RGBA>();
  for (let i = 0; i < src.data.length && set.size <= 256; i += 4)
    if (src.data[i + 3]) set.set((src.data[i] << 16) | (src.data[i + 1] << 8) | src.data[i + 2], [src.data[i], src.data[i + 1], src.data[i + 2], 255]);
  if (!set.size || set.size > 256) return res;
  const pal = [...set.values()];
  const out = perPixel(res, (c) => {
    const n = nearestIn(pal, c[0], c[1], c[2]);
    c[0] = n[0];
    c[1] = n[1];
    c[2] = n[2];
    c[3] = c[3] < 128 ? 0 : 255;
  });
  for (let i = 3; i < out.data.length; i += 4) if (!out.data[i]) out.data[i - 3] = out.data[i - 2] = out.data[i - 1] = 0;
  return out;
}

function blur(img: Image, p: Params): Image {
  const res = fromPremul(blurFloat(toPremul(img), img.width, img.height, kernelOf(p.kind as string, p.radius as number)), img, !p.alpha);
  return p.keepColors ? snapToOwnColors(res, img) : res;
}

function motionBlur(img: Image, p: Params): Image {
  const W = img.width, H = img.height;
  const src = toPremul(img);
  const out = new Float32Array(src.length);
  const n = Math.max(1, Math.round(p.length as number));
  const a = ((p.angle as number) * Math.PI) / 180;
  const ux = Math.cos(a), uy = Math.sin(a);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      let cnt = 0;
      for (let s = -n; s <= n; s++) {
        const xx = Math.round(x + ux * s), yy = Math.round(y + uy * s);
        cnt++;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const q = (yy * W + xx) * 4;
        out[o] += src[q];
        out[o + 1] += src[q + 1];
        out[o + 2] += src[q + 2];
        out[o + 3] += src[q + 3];
      }
      for (let k = 0; k < 4; k++) out[o + k] /= cnt;
    }
  const res = fromPremul(out, img, !p.alpha);
  return p.keepColors ? snapToOwnColors(res, img) : res;
}

// ---------- glow ----------
/** Turns a 0..1 strength into `bands` flat steps (0 = smooth), with optional dithering. */
function band(v: number, bands: number, dither: string, x: number, y: number): number {
  if (bands < 1) return v;
  const f = v * bands;
  let k = Math.floor(f);
  if (dither !== 'none' && dither !== 'floyd') {
    if (f - k > threshold(dither as Dither, x, y)) k++;
  } else k = Math.round(f);
  return Math.min(bands, k) / bands;
}

function glow(img: Image, p: Params): Image {
  const W = img.width, H = img.height;
  const r = Math.max(1, p.radius as number), strength = (p.strength as number) / 100;
  const bands = p.bands as number, dither = p.dither as string;
  const col = p.color as RGBA;
  const kernel = kernelOf('gaussian', r);
  const out = copy(img);
  if (p.mode === 'bloom') {
    // bright pixels spill their own colour around them
    const bright = new Float32Array(W * H * 4);
    const th = p.threshold as number;
    for (let i = 0; i < W * H; i++) {
      const o = i * 4, a = img.data[o + 3] / 255;
      const l = 0.299 * img.data[o] + 0.587 * img.data[o + 1] + 0.114 * img.data[o + 2];
      if (a <= 0 || l < th) continue;
      bright[o] = img.data[o] * a;
      bright[o + 1] = img.data[o + 1] * a;
      bright[o + 2] = img.data[o + 2] * a;
      bright[o + 3] = a;
    }
    const b = blurFloat(bright, W, H, kernel);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        if (b[o + 3] <= 0.001) continue;
        const ga = band(Math.min(1, b[o + 3] * strength * 2), bands, dither, x, y);
        if (ga <= 0) continue;
        const gr = b[o] / b[o + 3], gg = b[o + 1] / b[o + 3], gb = b[o + 2] / b[o + 3];
        if (out.data[o + 3]) {
          // screen the light onto the picture
          out.data[o] = 255 - ((255 - out.data[o]) * (255 - gr * ga)) / 255;
          out.data[o + 1] = 255 - ((255 - out.data[o + 1]) * (255 - gg * ga)) / 255;
          out.data[o + 2] = 255 - ((255 - out.data[o + 2]) * (255 - gb * ga)) / 255;
        } else out.data.set([gr, gg, gb, ga * 255], o);
      }
    return out;
  }
  const mask = new Float32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) mask[i * 4 + 3] = p.mode === 'inner' ? 1 - img.data[i * 4 + 3] / 255 : img.data[i * 4 + 3] / 255;
  const b = blurFloat(mask, W, H, kernel);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const ia = img.data[o + 3];
      if (p.mode === 'inner') {
        if (!ia) continue;
        const ga = band(Math.min(1, b[o + 3] * strength * 1.6), bands, dither, x, y);
        if (ga > 0) over(out.data, o, col[0], col[1], col[2], (ga * col[3] * ia) / 255);
      } else {
        if (ia >= 255) continue;
        const ga = band(Math.min(1, b[o + 3] * strength * 1.6), bands, dither, x, y);
        if (ga <= 0) continue;
        const keep = [out.data[o], out.data[o + 1], out.data[o + 2], out.data[o + 3]];
        out.data.set([col[0], col[1], col[2], ga * col[3]], o);
        if (keep[3]) over(out.data, o, keep[0], keep[1], keep[2], keep[3]);
      }
    }
  return out;
}

// ---------- shadow ----------
function blurAlpha(a: Float32Array, W: number, H: number, r: number): Float32Array {
  if (r <= 0) return a;
  const f = new Float32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) f[i * 4 + 3] = a[i];
  const b = blurFloat(f, W, H, kernelOf('box', r));
  const out = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) out[i] = b[i * 4 + 3];
  return out;
}

function dropShadow(img: Image, p: Params): Image {
  const W = img.width, H = img.height;
  const a = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sx = x - (p.dx as number), sy = y - (p.dy as number);
      if (sx >= 0 && sy >= 0 && sx < W && sy < H) a[y * W + x] = img.data[at(img, sx, sy) + 3] / 255;
    }
  const blurred = blurAlpha(a, W, H, p.blur as number);
  const c = p.color as RGBA, op = (p.opacity as number) / 100;
  const out = blank(img);
  for (let i = 0; i < W * H; i++) {
    const sa = blurred[i] * op;
    if (sa > 0) out.data.set([c[0], c[1], c[2], sa * 255], i * 4);
    const k = i * 4;
    if (img.data[k + 3]) over(out.data, k, img.data[k], img.data[k + 1], img.data[k + 2], img.data[k + 3]);
  }
  return out;
}

/** Long shadow pointing away from a centre point (like a light at the centre). */
function radialShadow(img: Image, p: Params): Image {
  const W = img.width, H = img.height;
  const out = blank(img);
  const c = p.color as RGBA, op = (p.opacity as number) / 100;
  const len = p.length as number;
  const cx = (p.cx as number) < 0 ? W / 2 : (p.cx as number), cy = (p.cy as number) < 0 ? H / 2 : (p.cy as number);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = at(img, x, y);
      if (!img.data[i + 3]) continue;
      const vx = x + 0.5 - cx, vy = y + 0.5 - cy;
      const l = Math.hypot(vx, vy) || 1;
      for (let s = 1; s <= len; s++) {
        const tx = Math.floor(x + 0.5 + (vx / l) * s), ty = Math.floor(y + 0.5 + (vy / l) * s);
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) break;
        const j = at(img, tx, ty);
        const a = (img.data[i + 3] / 255) * op * (1 - (s - 1) / Math.max(1, len));
        if (out.data[j + 3] < a * 255) out.data.set([c[0], c[1], c[2], a * 255], j);
      }
    }
  for (let i = 0; i < out.data.length; i += 4) if (img.data[i + 3]) over(out.data, i, img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]);
  return out;
}

/** Applies an effect. `palette` is used by palettize. */
export function applyEffect(id: EffectId, img: Image, p: Params, palette: RGBA[] = []): Image {
  switch (id) {
    case 'offset':
      return offset(img, p);
    case 'mirror':
      return mirror(img, p);
    case 'rotate':
      return rotate(img, p);
    case 'isometric':
      return isometric(img, p);
    case 'desaturate': {
      const k = (p.amount as number) / 100;
      return perPixel(img, (c) => {
        const l = p.method === 'average' ? (c[0] + c[1] + c[2]) / 3 : p.method === 'max' ? Math.max(c[0], c[1], c[2]) : 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
        if (p.r) c[0] += (l - c[0]) * k;
        if (p.g) c[1] += (l - c[1]) * k;
        if (p.b) c[2] += (l - c[2]) * k;
        if (p.a) c[3] += (l - c[3]) * k;
      });
    }
    case 'invert':
      return perPixel(img, (c) => {
        if (p.r) c[0] = 255 - c[0];
        if (p.g) c[1] = 255 - c[1];
        if (p.b) c[2] = 255 - c[2];
        if (p.a) c[3] = 255 - c[3];
      });
    case 'hsv':
      return perPixel(img, (c) => {
        const h = rgbToHsv(c[0], c[1], c[2]);
        let s = h.s * (1 + (p.sat as number) / 100), v = h.v * (1 + (p.val as number) / 100);
        if (p.wrap) {
          s = s > 1 ? s % 1 : Math.max(0, s);
          v = v > 1 ? v % 1 : Math.max(0, v);
        } else {
          s = clamp(s, 0, 1);
          v = clamp(v, 0, 1);
        }
        const rgb = hsvToRgb({ h: (((h.h + (p.hue as number)) % 360) + 360) % 360, s, v });
        c[0] = rgb[0];
        c[1] = rgb[1];
        c[2] = rgb[2];
      });
    case 'brightness':
      return brightness(img, p);
    case 'curves': {
      const all = curveLut(p.rgb as number[][]), r = curveLut(p.r as number[][]), g = curveLut(p.g as number[][]), b = curveLut(p.b as number[][]);
      const a = curveLut((p.a as number[][]) ?? line());
      return perPixel(img, (c) => {
        c[0] = r[all[c[0]]];
        c[1] = g[all[c[1]]];
        c[2] = b[all[c[2]]];
        c[3] = a[c[3]];
      });
    }
    case 'palettize':
      if (!palette.length) return img;
      return quantize(
        img,
        (r, g, b) => {
          const c = nearestIn(palette, r, g, b);
          return [c[0], c[1], c[2]];
        },
        p.dither as string,
        p.strength as number
      );
    case 'posterize': {
      const n = Math.max(2, p.levels as number);
      const q = (v: number) => Math.round(Math.round((v / 255) * (n - 1)) * (255 / (n - 1)));
      return quantize(img, (r, g, b) => [q(r), q(g), q(b)], p.dither as string, p.strength as number);
    }
    case 'gradient':
      return gradientFill(img, p);
    case 'gradientMap': {
      const sample = gradientSampler(p.stops as Stop[], p.steps as number, p.dither as string);
      const count = Math.max(1, (p.count as number) || 1);
      const mode = (p.repeat as string) || 'none';
      const out = copy(img);
      const c = [0, 0, 0, 0];
      for (let y = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++) {
          const i = at(img, x, y);
          if (!img.data[i + 3]) continue;
          const l = (0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]) / 255;
          const t = mode === 'none' ? l : repeatT(l * count - (mode === 'repeat' && l >= 1 ? 1e-6 : 0), mode);
          if (Number.isNaN(t)) continue;
          sample(t, x, y, c);
          out.data[i] = c[0];
          out.data[i + 1] = c[1];
          out.data[i + 2] = c[2];
          out.data[i + 3] = (img.data[i + 3] * c[3]) / 255;
        }
      return out;
    }
    case 'outline':
      return outline(img, p);
    case 'blur':
      return blur(img, p);
    case 'motionBlur':
      return motionBlur(img, p);
    case 'glow':
      return glow(img, p);
    case 'dropShadow':
      return dropShadow(img, p);
    case 'radialShadow':
      return radialShadow(img, p);
  }
}

export { nearest };
