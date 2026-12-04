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
