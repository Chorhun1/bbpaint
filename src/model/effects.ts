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
  | 'invert'
  | 'hsv'
  | 'brightness'
  | 'curves'
  | 'palettize'
  | 'posterize'
  | 'gradientMap'
  | 'outline'
  | 'dropShadow'
  | 'radialShadow';

export const EFFECT_GROUPS: { group: string; ids: EffectId[] }[] = [
  { group: 'transform', ids: ['offset', 'mirror', 'rotate', 'isometric'] },
  { group: 'color', ids: ['invert', 'hsv', 'brightness', 'curves', 'palettize', 'posterize', 'gradientMap'] },
  { group: 'outline', ids: ['outline'] },
  { group: 'shadow', ids: ['dropShadow', 'radialShadow'] }
];

export type Params = Record<string, number | boolean | string | number[][] | RGBA | RGBA[]>;
export type Stop = { pos: number; color: RGBA };

export const DEFAULTS: Record<EffectId, Params> = {
  offset: { dx: 0, dy: 0, wrap: true, scale: 100 },
  mirror: { h: true, v: false },
  rotate: { angle: 90, smooth: true },
  isometric: { face: 'top' },
  invert: { r: true, g: true, b: true, a: false },
  hsv: { hue: 0, sat: 0, val: 0 },
  brightness: { brightness: 0, contrast: 0 },
  curves: { channel: 'rgb', rgb: [[0, 0], [255, 255]], r: [[0, 0], [255, 255]], g: [[0, 0], [255, 255]], b: [[0, 0], [255, 255]] },
  palettize: { dither: 'none' },
  posterize: { levels: 4, dither: 'none' },
  gradientMap: { c0: [20, 16, 36, 255], c1: [255, 230, 160, 255], mid: false, cm: [216, 56, 74, 255] },
  outline: { color: [0, 0, 0, 255], color2: [80, 40, 120, 255], gradient: false, thickness: 1, where: 'outside', corners: 'square', threshold: 1 },
  dropShadow: { color: [0, 0, 0, 255], opacity: 60, dx: 1, dy: 1, blur: 0 },
  radialShadow: { cx: 0, cy: 0, length: 4, color: [0, 0, 0, 255], opacity: 50 }
};

const at = (img: Image, x: number, y: number) => (y * img.width + x) * 4;
const copy = (img: Image): Image => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });
const blank = (img: Image): Image => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data.length) });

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

// ---------- transform ----------
function offset(img: Image, p: Params): Image {
  const out = blank(img);
  const W = img.width, H = img.height;
  const k = (p.scale as number) / 100;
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

/** Rotation around the centre. 'smooth' works like RotSprite: upscale x8 with a pixel-art scaler, rotate, sample back. */
function rotate(img: Image, p: Params): Image {
  const a = ((p.angle as number) * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const k = p.smooth ? 8 : 1;
  const src = k > 1 ? nearestScale2x3(img) : img;
  const out = blank(img);
  const cx = img.width / 2, cy = img.height / 2;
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

function nearestScale2x3(img: Image): Image {
  // Scale2x three times = x8, keeps edges smooth for the rotation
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
        // x' = u - v, y' = (u + v) / 2  ->  u = y' + x'/2, v = y' - x'/2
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

/** Monotone curve through points (x, y in 0..255) as a 256-entry table. */
export function curveLut(points: number[][]): Uint8ClampedArray {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let i = 0;
    while (i < pts.length - 2 && v > pts[i + 1][0]) i++;
    const [x0, y0] = pts[Math.max(0, i)], [x1, y1] = pts[Math.min(pts.length - 1, i + 1)];
    if (v <= pts[0][0]) lut[v] = pts[0][1];
    else if (v >= pts[pts.length - 1][0]) lut[v] = pts[pts.length - 1][1];
    else {
      const t = (v - x0) / Math.max(1, x1 - x0);
      const s = t * t * (3 - 2 * t); // smooth step between points
      lut[v] = Math.round(y0 + (y1 - y0) * (0.35 * t + 0.65 * s));
    }
  }
  return lut;
}

function nearestIn(palette: RGBA[], r: number, g: number, b: number): RGBA {
  let best = palette[0], bd = Infinity;
  for (const c of palette) {
    // weighted distance that follows how people see brightness
    const d = 2 * (c[0] - r) ** 2 + 4 * (c[1] - g) ** 2 + 3 * (c[2] - b) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

function quantize(img: Image, map: (r: number, g: number, b: number) => [number, number, number], dither: Dither | 'floyd'): Image {
  const out = copy(img);
  const W = img.width, H = img.height;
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
        const d = (threshold(dither as Dither, x, y) - 0.5) * 48;
        r += d;
        g += d;
        b += d;
      }
      const [nr, ng, nb] = map(Math.max(0, Math.min(255, r)), Math.max(0, Math.min(255, g)), Math.max(0, Math.min(255, b)));
      out.data[i] = nr;
      out.data[i + 1] = ng;
      out.data[i + 2] = nb;
      if (err) {
        const er = r - nr, eg = g - ng, eb = b - nb;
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

function gradientMap(img: Image, p: Params): Image {
  const stops: Stop[] = [{ pos: 0, color: p.c0 as RGBA }, ...(p.mid ? [{ pos: 0.5, color: p.cm as RGBA }] : []), { pos: 1, color: p.c1 as RGBA }];
  return perPixel(img, (c) => {
    const l = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
    let i = 0;
    while (i < stops.length - 2 && l > stops[i + 1].pos) i++;
    const a = stops[i], b = stops[i + 1];
    const t = Math.max(0, Math.min(1, (l - a.pos) / (b.pos - a.pos)));
    for (let k = 0; k < 3; k++) c[k] = Math.round(a.color[k] + (b.color[k] - a.color[k]) * t);
  });
}

// ---------- outline and shadow ----------
function outline(img: Image, p: Params): Image {
  const W = img.width, H = img.height;
  const th = p.threshold as number;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && img.data[at(img, x, y) + 3] >= th;
  const n = p.thickness as number;
  const round = p.corners === 'round';
  const out = copy(img);
  const c0 = p.color as RGBA, c1 = p.color2 as RGBA;
  const near = (x: number, y: number, want: boolean): number => {
    // distance (1..n) to the nearest pixel with solid === want, or 0
    for (let d = 1; d <= n; d++)
      for (let dy = -d; dy <= d; dy++)
        for (let dx = -d; dx <= d; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
          if (round && dx * dx + dy * dy > d * d + 0.5) continue;
          if (solid(x + dx, y + dy) === want) return d;
        }
    return 0;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = solid(x, y);
      let d = 0;
      if (!s && (p.where === 'outside' || p.where === 'center')) d = near(x, y, true);
      if (s && (p.where === 'inside' || p.where === 'center')) d = near(x, y, false);
      if (!d) continue;
      const t = p.gradient && n > 1 ? (d - 1) / (n - 1) : 0;
      const i = at(img, x, y);
      out.data[i] = c0[0] + (c1[0] - c0[0]) * t;
      out.data[i + 1] = c0[1] + (c1[1] - c0[1]) * t;
      out.data[i + 2] = c0[2] + (c1[2] - c0[2]) * t;
      out.data[i + 3] = c0[3];
    }
  return out;
}

function boxBlurAlpha(a: Float32Array, W: number, H: number, r: number): Float32Array {
  if (r <= 0) return a;
  const tmp = new Float32Array(a.length), out = new Float32Array(a.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[y * W + Math.min(W - 1, Math.max(0, x + k))];
      tmp[y * W + x] = s / (2 * r + 1);
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(H - 1, Math.max(0, y + k)) * W + x];
      out[y * W + x] = s / (2 * r + 1);
    }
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
  const blurred = boxBlurAlpha(a, W, H, p.blur as number);
  const c = p.color as RGBA, op = (p.opacity as number) / 100;
  const out = blank(img);
  for (let i = 0; i < W * H; i++) {
    const sa = blurred[i] * op;
    if (sa > 0) {
      out.data[i * 4] = c[0];
      out.data[i * 4 + 1] = c[1];
      out.data[i * 4 + 2] = c[2];
      out.data[i * 4 + 3] = sa * 255;
    }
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
  const cx = p.cx as number, cy = p.cy as number;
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
        if (out.data[j + 3] < a * 255) {
          out.data[j] = c[0];
          out.data[j + 1] = c[1];
          out.data[j + 2] = c[2];
          out.data[j + 3] = a * 255;
        }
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
        const rgb = hsvToRgb({
          h: (((h.h + (p.hue as number)) % 360) + 360) % 360,
          s: Math.max(0, Math.min(1, h.s * (1 + (p.sat as number) / 100))),
          v: Math.max(0, Math.min(1, h.v * (1 + (p.val as number) / 100)))
        });
        c[0] = rgb[0];
        c[1] = rgb[1];
        c[2] = rgb[2];
      });
    case 'brightness': {
      const br = (p.brightness as number) * 2.55, ct = (p.contrast as number) / 100;
      const f = (1 + ct) / (1 - Math.min(0.99, ct));
      return perPixel(img, (c) => {
        for (let k = 0; k < 3; k++) c[k] = Math.max(0, Math.min(255, (c[k] - 128) * f + 128 + br));
      });
    }
    case 'curves': {
      const all = curveLut(p.rgb as number[][]), r = curveLut(p.r as number[][]), g = curveLut(p.g as number[][]), b = curveLut(p.b as number[][]);
      return perPixel(img, (c) => {
        c[0] = r[all[c[0]]];
        c[1] = g[all[c[1]]];
        c[2] = b[all[c[2]]];
      });
    }
    case 'palettize':
      if (!palette.length) return img;
      return quantize(img, (r, g, b) => {
        const c = nearestIn(palette, r, g, b);
        return [c[0], c[1], c[2]];
      }, p.dither as Dither | 'floyd');
    case 'posterize': {
      const n = Math.max(2, p.levels as number);
      const q = (v: number) => Math.round(Math.round((v / 255) * (n - 1)) * (255 / (n - 1)));
      return quantize(img, (r, g, b) => [q(r), q(g), q(b)], p.dither as Dither | 'floyd');
    }
    case 'gradientMap':
      return gradientMap(img, p);
    case 'outline':
      return outline(img, p);
    case 'dropShadow':
      return dropShadow(img, p);
    case 'radialShadow':
      return radialShadow(img, p);
  }
}

export { nearest };
