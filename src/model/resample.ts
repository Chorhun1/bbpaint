// Image size interpolation (SPEC 4.8). Colours are interpolated premultiplied so transparent
// pixels do not bleed dark edges.
import type { Image } from '../io/png';

export const RESAMPLE_METHODS = ['nearest', 'bilinear', 'cubic', 'lanczos', 'scale3x', 'cleanEdge', 'omniScale'] as const;
export type ResampleMethod = (typeof RESAMPLE_METHODS)[number];
/** Methods that are not built yet (shown disabled with a note). */
export const RESAMPLE_LATER = new Set<ResampleMethod>();

export function nearest(img: Image, W: number, H: number): Image {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / H));
    for (let x = 0; x < W; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / W));
      const s = (sy * img.width + sx) * 4;
      out[(y * W + x) * 4] = img.data[s];
      out[(y * W + x) * 4 + 1] = img.data[s + 1];
      out[(y * W + x) * 4 + 2] = img.data[s + 2];
      out[(y * W + x) * 4 + 3] = img.data[s + 3];
    }
  }
  return { width: W, height: H, data: out };
}

/** Integer upscale by repeating pixels (export scale). */
export function scaleInt(img: Image, k: number): Image {
  if (k === 1) return img;
  return nearest(img, img.width * k, img.height * k);
}

type Kernel = { radius: number; fn: (x: number) => number };

const KERNELS: Record<'bilinear' | 'cubic' | 'lanczos', Kernel> = {
  bilinear: { radius: 1, fn: (x) => Math.max(0, 1 - Math.abs(x)) },
  cubic: {
    radius: 2,
    fn: (x) => {
      const a = -0.5;
      x = Math.abs(x);
      if (x <= 1) return (a + 2) * x ** 3 - (a + 3) * x ** 2 + 1;
      if (x < 2) return a * x ** 3 - 5 * a * x ** 2 + 8 * a * x - 4 * a;
      return 0;
    }
  },
  lanczos: {
    radius: 3,
    fn: (x) => {
      if (x === 0) return 1;
      if (Math.abs(x) >= 3) return 0;
      const px = Math.PI * x;
      return (3 * Math.sin(px) * Math.sin(px / 3)) / (px * px);
    }
  }
};

/** Separable resampling, one axis at a time. */
function convolve(img: Image, W: number, H: number, k: Kernel): Image {
  const pre = new Float32Array(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    const a = img.data[i * 4 + 3] / 255;
    pre[i * 4] = img.data[i * 4] * a;
    pre[i * 4 + 1] = img.data[i * 4 + 1] * a;
    pre[i * 4 + 2] = img.data[i * 4 + 2] * a;
    pre[i * 4 + 3] = img.data[i * 4 + 3];
  }
  const pass = (src: Float32Array, sw: number, sh: number, dw: number, dh: number, horizontal: boolean): Float32Array => {
    const out = new Float32Array(dw * dh * 4);
    const srcLen = horizontal ? sw : sh;
    const dstLen = horizontal ? dw : dh;
    const scale = srcLen / dstLen;
    const support = k.radius * Math.max(1, scale);
    for (let d = 0; d < dstLen; d++) {
      const centre = (d + 0.5) * scale - 0.5;
      const lo = Math.ceil(centre - support), hi = Math.floor(centre + support);
      const weights: number[] = [];
      let sum = 0;
      for (let s = lo; s <= hi; s++) {
        const w = k.fn((s - centre) / Math.max(1, scale));
        weights.push(w);
        sum += w;
      }
      const lines = horizontal ? dh : dw;
      for (let l = 0; l < lines; l++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let s = lo, j = 0; s <= hi; s++, j++) {
          const sc = Math.min(srcLen - 1, Math.max(0, s));
          const idx = horizontal ? (l * sw + sc) * 4 : (sc * sw + l) * 4;
          const w = weights[j] / sum;
          r += src[idx] * w;
          g += src[idx + 1] * w;
          b += src[idx + 2] * w;
          a += src[idx + 3] * w;
        }
        const o = horizontal ? (l * dw + d) * 4 : (d * dw + l) * 4;
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = a;
      }
    }
    return out;
  };
  const h = pass(pre, img.width, img.height, W, img.height, true);
  const v = pass(h, W, img.height, W, H, false);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const a = Math.max(0, Math.min(255, v[i * 4 + 3]));
    out[i * 4 + 3] = Math.round(a);
    if (a < 0.5) continue;
    const f = 255 / a;
    out[i * 4] = Math.round(v[i * 4] * f);
    out[i * 4 + 1] = Math.round(v[i * 4 + 1] * f);
    out[i * 4 + 2] = Math.round(v[i * 4 + 2] * f);
  }
  return { width: W, height: H, data: out };
}

const same = (d: Uint8ClampedArray, a: number, b: number) =>
  d[a] === d[b] && d[a + 1] === d[b + 1] && d[a + 2] === d[b + 2] && d[a + 3] === d[b + 3];

/** Scale2x (EPX). */
function scale2x(img: Image): Image {
  const { width: W, height: H, data } = img;
  const out = new Uint8ClampedArray(W * H * 16);
  const at = (x: number, y: number) => (Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4;
  const put = (x: number, y: number, src: number) => out.set(data.subarray(src, src + 4), (y * W * 2 + x) * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const P = at(x, y), A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
      let e0 = P, e1 = P, e2 = P, e3 = P;
      if (!same(data, C, B) && !same(data, A, D)) {
        if (same(data, C, A)) e0 = A;
        if (same(data, A, B)) e1 = B;
        if (same(data, D, C)) e2 = C;
        if (same(data, B, D)) e3 = D;
      }
      put(2 * x, 2 * y, e0);
      put(2 * x + 1, 2 * y, e1);
      put(2 * x, 2 * y + 1, e2);
      put(2 * x + 1, 2 * y + 1, e3);
    }
  return { width: W * 2, height: H * 2, data: out };
}

/** Scale3x (AdvMAME3x). */
function scale3x(img: Image): Image {
  const { width: W, height: H, data } = img;
  const out = new Uint8ClampedArray(W * H * 36);
  const at = (x: number, y: number) => (Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4;
  const put = (x: number, y: number, src: number) => out.set(data.subarray(src, src + 4), (y * W * 3 + x) * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const A = at(x - 1, y - 1), B = at(x, y - 1), C = at(x + 1, y - 1);
      const D = at(x - 1, y), E = at(x, y), F = at(x + 1, y);
      const G = at(x - 1, y + 1), Hh = at(x, y + 1), I = at(x + 1, y + 1);
      const e = [E, E, E, E, E, E, E, E, E];
      const s = (a: number, b: number) => same(data, a, b);
      if (!s(B, Hh) && !s(D, F)) {
        e[0] = s(D, B) ? D : E;
        e[1] = (s(D, B) && !s(E, C)) || (s(B, F) && !s(E, A)) ? B : E;
        e[2] = s(B, F) ? F : E;
        e[3] = (s(D, B) && !s(E, G)) || (s(D, Hh) && !s(E, A)) ? D : E;
        e[5] = (s(B, F) && !s(E, I)) || (s(Hh, F) && !s(E, C)) ? F : E;
        e[6] = s(D, Hh) ? D : E;
        e[7] = (s(D, Hh) && !s(E, I)) || (s(Hh, F) && !s(E, G)) ? Hh : E;
        e[8] = s(Hh, F) ? F : E;
      }
      for (let k = 0; k < 9; k++) put(3 * x + (k % 3), 3 * y + ((k / 3) | 0), e[k]);
    }
  return { width: W * 3, height: H * 3, data: out };
}

/** Pixel-art scaler: repeated Scale2x/Scale3x up to at least the target, then nearest to the exact size. */
function scalePixelArt(img: Image, W: number, H: number): Image {
  let cur = img;
  let guard = 0;
  while ((cur.width < W || cur.height < H) && guard++ < 6) {
    const need = Math.max(W / cur.width, H / cur.height);
    cur = need >= 3 - 1e-6 && Math.abs(need - 2) > 1e-6 && need % 2 !== 0 ? scale3x(cur) : scale2x(cur);
  }
  return cur.width === W && cur.height === H ? cur : nearest(cur, W, H);
}

/**
 * Edge-aware pixel-art scaling for any factor (bbpaint's own take on the cleanEdge / OmniScale
 * idea). Each target pixel looks at the source pixel it lands in and the corner it is closest to:
 * when the two neighbours on that corner match each other and not the pixel itself, the corner is
 * cut along a 45 degree line. `slopes` also follows 2:1 and 1:2 steps, so gentle diagonals stay
 * smooth. No colours are mixed: the result only uses colours from the source.
 */
export function edgeScale(img: Image, W: number, H: number, slopes: boolean): Image {
  const w = img.width, h = img.height, d = img.data;
  const out = new Uint8ClampedArray(W * H * 4);
  const key = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const i = (y * w + x) * 4;
    return d[i + 3] === 0 ? 0 : ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  };
  for (let ty = 0; ty < H; ty++) {
    const sy = ((ty + 0.5) * h) / H;
    const iy = Math.min(h - 1, Math.floor(sy));
    const fy = sy - iy;
    for (let tx = 0; tx < W; tx++) {
      const sx = ((tx + 0.5) * w) / W;
      const ix = Math.min(w - 1, Math.floor(sx));
      const fx = sx - ix;
      let px = ix, py = iy;
      const c = key(ix, iy);
      const qx = fx < 0.5 ? -1 : 1, qy = fy < 0.5 ? -1 : 1;
      // distance from the corner along each axis (0 at the pixel edge, 0.5 at the centre)
      const u = qx < 0 ? fx : 1 - fx, v = qy < 0 ? fy : 1 - fy;
      const a = key(ix + qx, iy), b = key(ix, iy + qy);
      const oa = key(ix - qx, iy), ob = key(ix, iy - qy);
      if (a === b && a !== c && a !== -1 && a !== oa && b !== ob) {
        // 45 degree corner cut
        if (u + v < 0.5) {
          px = ix + qx;
        } else if (slopes) {
          // 2:1 steps: the same colour continues one more pixel along x or y
          const ax2 = key(ix + qx, iy - qy), by2 = key(ix - qx, iy + qy);
          if (ax2 === a && key(ix, iy - qy) === c && u * 0.5 + v < 0.5) px = ix + qx;
          else if (by2 === b && key(ix - qx, iy) === c && u + v * 0.5 < 0.5) py = iy + qy;
        }
      }
      const s = (py * w + px) * 4, o = (ty * W + tx) * 4;
      out[o] = d[s];
      out[o + 1] = d[s + 1];
      out[o + 2] = d[s + 2];
      out[o + 3] = d[s + 3];
    }
  }
  return { width: W, height: H, data: out };
}

export function resample(img: Image, W: number, H: number, method: ResampleMethod): Image {
  if (W === img.width && H === img.height) return img;
  switch (method) {
    case 'bilinear':
    case 'cubic':
    case 'lanczos':
      return convolve(img, W, H, KERNELS[method]);
    case 'scale3x':
      return W > img.width || H > img.height ? scalePixelArt(img, W, H) : nearest(img, W, H);
    case 'cleanEdge':
      return edgeScale(img, W, H, false);
    case 'omniScale':
      return edgeScale(img, W, H, true);
    default:
      return nearest(img, W, H);
  }
}
