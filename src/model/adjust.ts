// Adjustment layers: a colour change applied to everything below the layer (inside its group),
// without touching pixels. The CPU function and the GLSL below must give the same result.

export const ADJUST_TYPES = ['hsv', 'brightness', 'invert', 'posterize', 'tint', 'threshold'] as const;
export type AdjustType = (typeof ADJUST_TYPES)[number];
/** a, b, c meaning per type: hsv = hue (-180..180), saturation, value (-100..100);
 *  brightness = brightness, contrast (-100..100); posterize = levels (2..32);
 *  tint = colour as 0xRRGGBB in a, strength (0..100) in b; threshold = level (0..255). */
export type AdjustParams = { type: AdjustType; a: number; b: number; c: number };

export const ADJUST_DEFAULTS: Record<AdjustType, AdjustParams> = {
  hsv: { type: 'hsv', a: 0, b: 0, c: 0 },
  brightness: { type: 'brightness', a: 0, b: 0, c: 0 },
  invert: { type: 'invert', a: 0, b: 0, c: 0 },
  posterize: { type: 'posterize', a: 4, b: 0, c: 0 },
  tint: { type: 'tint', a: 0x4a9cf0, b: 50, c: 0 },
  threshold: { type: 'threshold', a: 128, b: 0, c: 0 }
};

export const adjustIndex = (t: AdjustType): number => ADJUST_TYPES.indexOf(t);

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function rgb2hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, mx > 0 ? d / mx : 0, mx];
}

function hsv2rgb(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

/** Straight colour 0..1 in, adjusted colour 0..1 out. */
export function adjustColor(p: AdjustParams, r: number, g: number, b: number): [number, number, number] {
  switch (p.type) {
    case 'hsv': {
      let [h, s, v] = rgb2hsv(r, g, b);
      h = (((h + p.a / 360) % 1) + 1) % 1;
      s = clamp01(p.b >= 0 ? s + (1 - s) * (p.b / 100) : s * (1 + p.b / 100));
      v = clamp01(p.c >= 0 ? v + (1 - v) * (p.c / 100) : v * (1 + p.c / 100));
      return hsv2rgb(h, s, v);
    }
    case 'brightness': {
      const br = p.a / 100, k = Math.tan(((p.b / 100 + 1) * Math.PI) / 4);
      const f = (c: number) => clamp01((c + br - 0.5) * k + 0.5);
      return [f(r), f(g), f(b)];
    }
    case 'invert':
      return [1 - r, 1 - g, 1 - b];
    case 'posterize': {
      const n = Math.max(2, Math.min(32, Math.round(p.a))) - 1;
      const f = (c: number) => Math.round(c * n) / n;
      return [f(r), f(g), f(b)];
    }
    case 'tint': {
      const tr = ((p.a >> 16) & 255) / 255, tg = ((p.a >> 8) & 255) / 255, tb = (p.a & 255) / 255;
      const l = 0.299 * r + 0.587 * g + 0.114 * b, k = clamp01(p.b / 100);
      return [r + (l * tr * 2 - r) * k, g + (l * tg * 2 - g) * k, b + (l * tb * 2 - b) * k].map(clamp01) as [number, number, number];
    }
    case 'threshold': {
      const l = (0.299 * r + 0.587 * g + 0.114 * b) * 255;
      const v = l >= p.a ? 1 : 0;
      return [v, v, v];
    }
  }
}

/** GLSL twin of adjustColor (uAdj = a, b, c; uAdjType = index in ADJUST_TYPES). */
export const ADJUST_GLSL = `
vec3 rgb2hsv(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn;
  float h = 0.0;
  if (d > 0.0) {
    if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
    if (h < 0.0) h += 1.0;
  }
  return vec3(h, mx > 0.0 ? d / mx : 0.0, mx);
}
float hk(float n, vec3 c) {
  float k = mod(n + c.x * 6.0, 6.0);
  return c.z - c.z * c.y * max(0.0, min(min(k, 4.0 - k), 1.0));
}
vec3 adjust(int t, vec3 p, vec3 c) {
  if (t == 0) {
    vec3 h = rgb2hsv(c);
    h.x = mod(mod(h.x + p.x / 360.0, 1.0) + 1.0, 1.0);
    h.y = clamp(p.y >= 0.0 ? h.y + (1.0 - h.y) * (p.y / 100.0) : h.y * (1.0 + p.y / 100.0), 0.0, 1.0);
    h.z = clamp(p.z >= 0.0 ? h.z + (1.0 - h.z) * (p.z / 100.0) : h.z * (1.0 + p.z / 100.0), 0.0, 1.0);
    return vec3(hk(5.0, h), hk(3.0, h), hk(1.0, h));
  }
  if (t == 1) {
    float k = tan((p.y / 100.0 + 1.0) * 3.14159265 / 4.0);
    return clamp((c + p.x / 100.0 - 0.5) * k + 0.5, 0.0, 1.0);
  }
  if (t == 2) return 1.0 - c;
  if (t == 3) {
    float n = clamp(floor(p.x + 0.5), 2.0, 32.0) - 1.0;
    return floor(c * n + 0.5) / n;
  }
  if (t == 4) {
    float a = p.x;
    vec3 tc = vec3(floor(a / 65536.0), mod(floor(a / 256.0), 256.0), mod(a, 256.0)) / 255.0;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    return clamp(c + (l * tc * 2.0 - c) * clamp(p.y / 100.0, 0.0, 1.0), 0.0, 1.0);
  }
  if (t == 5) {
    float l = dot(c, vec3(0.299, 0.587, 0.114)) * 255.0;
    return vec3(l >= p.x ? 1.0 : 0.0);
  }
  return c;
}`;
