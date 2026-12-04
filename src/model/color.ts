// Colours are kept as [r, g, b, a] with 0..255 channels (straight alpha).
export type RGBA = [number, number, number, number];

export const TRANSPARENT: RGBA = [0, 0, 0, 0];

export function rgbaEqual(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

const h2 = (v: number) => v.toString(16).padStart(2, '0');

export function toHex(c: RGBA, withAlpha = c[3] < 255): string {
  return '#' + h2(c[0]) + h2(c[1]) + h2(c[2]) + (withAlpha ? h2(c[3]) : '');
}

export function parseHex(text: string): RGBA | null {
  let s = text.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3,4}$/i.test(s)) s = [...s].map((c) => c + c).join('');
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return null;
  const n = (i: number) => (i < s.length ? parseInt(s.slice(i, i + 2), 16) : 255);
  return [n(0), n(2), n(4), n(6)];
}

export const cssColor = (c: RGBA): string => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(c[3] / 255).toFixed(3)})`;

export type HSV = { h: number; s: number; v: number };

export function rgbToHsv(r: number, g: number, b: number, keepHue = 0): HSV {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = keepHue;
  if (d > 0) {
    if (max === R) h = ((G - B) / d + 6) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToRgb({ h, s, v }: HSV): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}

// ---------- OKLab / OKLCh (perceptual colour, Björn Ottosson) ----------
const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

export type LCh = { L: number; C: number; h: number }; // L 0..1, C 0..~0.37, h degrees

export function rgbToOklch(r: number, g: number, b: number, keepHue = 0): LCh {
  const R = toLinear(r), G = toLinear(g), B = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, Bb);
  const h = C < 1e-4 ? keepHue : ((Math.atan2(Bb, A) * 180) / Math.PI + 360) % 360;
  return { L, C, h };
}

/** OKLCh to sRGB; null when the colour is outside what a screen can show. */
export function oklchToRgbRaw(c: LCh): [number, number, number] | null {
  const a = c.C * Math.cos((c.h * Math.PI) / 180), b = c.C * Math.sin((c.h * Math.PI) / 180);
  const l = (c.L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (c.L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (c.L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const R = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const G = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const B = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const e = 1e-4;
  if (R < -e || G < -e || B < -e || R > 1 + e || G > 1 + e || B > 1 + e) return null;
  return [R, G, B].map((v) => Math.round(Math.max(0, Math.min(1, fromLinear(Math.max(0, v)))) * 255)) as [number, number, number];
}

/** OKLCh to sRGB, lowering the chroma until it fits on screen. */
export function oklchToRgb(c: LCh): [number, number, number] {
  const direct = oklchToRgbRaw(c);
  if (direct) return direct;
  let lo = 0, hi = c.C;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (oklchToRgbRaw({ ...c, C: mid })) lo = mid;
    else hi = mid;
  }
  return oklchToRgbRaw({ ...c, C: lo }) ?? [0, 0, 0];
}

/** Nearest palette colour (weighted RGB distance); fully transparent stays transparent. */
export function makeSnapper(palette: number[]): (r: number, g: number, b: number, a: number, out: number[]) => void {
  const cols = palette.map((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255]).filter((_, i) => (palette[i] & 255) > 0);
  const cache = new Map<number, number>();
  return (r, g, b, a, out) => {
    if (a < 128 || !cols.length) {
      out[0] = out[1] = out[2] = out[3] = 0;
      return;
    }
    const key = (r << 16) | (g << 8) | b;
    let best = cache.get(key);
    if (best === undefined) {
      let bd = Infinity;
      best = 0;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const dr = c[0] - r, dg = c[1] - g, db = c[2] - b;
        const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      cache.set(key, best);
    }
    const c = cols[best];
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
    out[3] = 255;
  };
}
