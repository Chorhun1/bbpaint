// Colour Shading (like PyxelEdit, and the Aseprite "Color Shading" script by Dominick John and
// CanadianBoy): from one base colour, four rows of seven suggestions with the base in the middle.
//   shade: darker and lighter, more saturated, the hue pulled toward cool (darker) or warm (lighter)
//   light: lightness only     sat: saturation only     hue: hue only
// Each shift moves a channel toward its end: +t goes t of the way to 1, -t goes t of the way to 0.
export type RGB = [number, number, number];
type HSL = { h: number; s: number; l: number };

export function rgbToHsl([r, g, b]: RGB): HSL {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h *= 60;
  return { h, s, l };
}

export function hslToRgb({ h, s, l }: HSL): RGB {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

const toward = (v: number, t: number) => (t >= 0 ? v + (1 - v) * t : v * (1 + t));
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] * (1 - t) + b[i] * t)) as RGB;

/** Warm and cool ends the shade row leans to (HSL hue). */
const WARM = 50;
const COOL = 215;

/** One suggestion: shift hue (fraction of a turn), saturation, lightness, then lean warm or cool. */
export function shiftColor(base: RGB, hue: number, sat: number, light: number, shade = 0): RGB {
  const c = rgbToHsl(base);
  const shifted = hslToRgb({ h: c.h + hue * 360, s: toward(c.s, sat), l: toward(c.l, light) });
  if (!shade) return shifted;
  const k = rgbToHsl(shifted);
  const target = hslToRgb({ ...k, h: shade > 0 ? WARM : COOL });
  return mix(shifted, target, Math.min(1, Math.abs(shade)));
}

export type ShadingRows = { shade: RGB[]; light: RGB[]; sat: RGB[]; hue: RGB[] };

/**
 * The four rows for a base colour. `warmth` scales how far the shade row leans warm/cool
 * (1 = as in the original script, 0 = no hue lean).
 */
export function shadingRows(base: RGB, warmth = 1): ShadingRows {
  const S = [
    [0.3, -0.6, -0.6],
    [0.2, -0.2, -0.3],
    [0.1, -0.1, -0.1],
    [0, 0, 0],
    [0.1, 0.1, 0.1],
    [0.2, 0.2, 0.2],
    [0.3, 0.5, 0.4]
  ];
  return {
    shade: S.map(([s, l, sh], i) => (i === 3 ? base : shiftColor(base, 0, s, l, sh * warmth))),
    light: [-0.4, -0.2, -0.1, 0, 0.1, 0.2, 0.4].map((l, i) => (i === 3 ? base : shiftColor(base, 0, 0, l))),
    sat: [-0.5, -0.2, -0.1, 0, 0.1, 0.2, 0.5].map((s, i) => (i === 3 ? base : shiftColor(base, 0, s, 0))),
    hue: [-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15].map((h, i) => (i === 3 ? base : shiftColor(base, h, 0, 0)))
  };
}
