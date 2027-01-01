// Lighting layer: lights shone on everything below the layer inside its group, without touching
// pixels (an adjustment layer). The shape of the picture is guessed from its outline and its
// colour areas (each area a soft bulge), which gives a normal per pixel.
//
// A layer holds a small light rig, like a photo set:
//   key   the main light: lit side and shadow side
//   fill  a softer light that only lifts shadows (usually cool, from the other side)
//   rim   back light: a thin bright edge on the outline facing it
// The result is coloured the way pixel artists shade by hand (hue shifting): shadows do not just
// get darker, they lean toward a shadow colour and change saturation; lit parts lean toward the
// light's colour. Everything is worked out in OKLab so steps look even, then cut into a few
// clean steps. Hiding the layer shows the picture as it was.

export type LightRole = 'key' | 'fill' | 'rim';

export type Light = {
  role: LightRole;
  on: boolean;
  /** 'dir': sunlight from one direction; 'point': a lamp at (x, y) that fades with distance */
  kind: 'dir' | 'point';
  /** where the light comes from, degrees: 0 right, 90 top, 180 left, 270 bottom */
  angle: number;
  /** how high the light stands, degrees: 10 grazing .. 90 straight in front */
  height: number;
  /** lamp position and reach (pixels) */
  x: number;
  y: number;
  radius: number;
  /** strength 0..200 (%) */
  power: number;
  /** light colour 0xRRGGBB */
  color: number;
  /** key/fill: how far the light wraps around the shape 0..100; rim: edge width 1..4 px */
  spread: number;
};

export type LightParams = {
  lights: Light[];
  /** the light's area: centre and radius in pixels (radius 0: the whole picture), soft edge 0..100 */
  fx: number;
  fy: number;
  fr: number;
  feather: number;
  /** how dark the far side gets 0..100 */
  depth: number;
  /** shadow colour the dark side leans toward, and how much 0..100 */
  shadowColor: number;
  shadowHue: number;
  /** saturation change in shadows / in light, -100..100 */
  shadowSat: number;
  lightSat: number;
  /** how much lit parts take the light's colour 0..100 */
  lightHue: number;
  /** warm light with cool shadows (+) or cool light with warm shadows (-), -100..100 */
  temperature: number;
  /** brightness steps: 0 smooth, 2..6 */
  steps: number;
  /** how round the shapes are 0..100 */
  bulge: number;
  /** keep dark outlines as they are */
  keepOutline: boolean;
  /**
   * How the shape is guessed: 'round' soft bulges; 'facet' flat faces like hand-shaded pixel art
   * (each same-colour area gets one direction, big areas are split into a few faces).
   */
  shapeMode: 'round' | 'facet';
  /** facet: how many faces a big area is split into 0..100 (0: one face per colour area) */
  facets: number;
  /** facet: width of the bevel along the outline, pixels 0..4 */
  edge: number;
  /** facet: dark outline pixels take the direction of the surface next to them */
  mergeOutline: boolean;
  /** light mask from the picture: darker colours take less direct light 0..100 (0: off) */
  maskAuto: number;
  /** light mask: pixels darker than their neighbours (cracks, gaps) take less light 0..100 */
  cavity: number;
  /** the facet preset last picked ('' none), shown in the card */
  preset: string;
};

/**
 * Corrections painted by hand on a lighting layer, over the guessed shape. Both maps are the size
 * of the document they were made for (ignored when it no longer matches).
 *   normal  RGBA per pixel: RGB the direction as in a normal map (y up), A 255 where set
 *   mask    two bytes per pixel: how much direct light 0..255, and 1 where set
 * Kept unchanged once made (a change makes new arrays), so undo can hold on to them.
 */
export type HandEdits = { w: number; h: number; ver: number; normal: Uint8Array | null; mask: Uint8Array | null };

export const MAX_LIGHTS = 4;

export const ROLE_DEFAULTS: Record<LightRole, Light> = {
  key: { role: 'key', on: true, kind: 'dir', angle: 135, height: 40, x: 0, y: 0, radius: 48, power: 100, color: 0xfff1d6, spread: 0 },
  fill: { role: 'fill', on: true, kind: 'dir', angle: 20, height: 25, x: 0, y: 0, radius: 48, power: 40, color: 0xa9c4ff, spread: 40 },
  rim: { role: 'rim', on: true, kind: 'dir', angle: 45, height: 20, x: 0, y: 0, radius: 48, power: 90, color: 0xffe2a8, spread: 1 }
};

export const LIGHT_DEFAULTS: LightParams = {
  lights: [{ ...ROLE_DEFAULTS.key }],
  fx: 0,
  fy: 0,
  fr: 0,
  feather: 50,
  depth: 45,
  shadowColor: 0x3b3f8c,
  shadowHue: 45,
  shadowSat: 15,
  lightSat: -10,
  lightHue: 35,
  temperature: 20,
  steps: 3,
  bulge: 60,
  keepOutline: true,
  shapeMode: 'round',
  facets: 50,
  edge: 1,
  mergeOutline: true,
  maskAuto: 0,
  cavity: 0,
  preset: ''
};

/** Ready-made facet shapes for kinds of picture (like Pixel Art Lighter's presets). */
export const SHAPE_PRESETS: { id: string; set: Partial<LightParams> }[] = [
  { id: 'architecture', set: { shapeMode: 'facet', bulge: 35, facets: 15, edge: 1, mergeOutline: true, maskAuto: 30, cavity: 45 } },
  { id: 'character', set: { shapeMode: 'facet', bulge: 70, facets: 55, edge: 2, mergeOutline: true, maskAuto: 20, cavity: 30 } },
  { id: 'object', set: { shapeMode: 'facet', bulge: 60, facets: 40, edge: 2, mergeOutline: true, maskAuto: 25, cavity: 35 } },
  { id: 'terrain', set: { shapeMode: 'facet', bulge: 40, facets: 80, edge: 1, mergeOutline: false, maskAuto: 45, cavity: 55 } }
];

/** Ready-made directions for one light. */
export const LIGHT_PRESETS: { id: string; angle: number; height: number }[] = [
  { id: 'topLeft', angle: 135, height: 40 },
  { id: 'top', angle: 90, height: 40 },
  { id: 'topRight', angle: 45, height: 40 },
  { id: 'front', angle: 90, height: 80 },
  { id: 'back', angle: 90, height: 12 },
  { id: 'bottom', angle: 270, height: 30 }
];

/** Ready-made light setups (the whole layer). */
export const LIGHT_RIGS: { id: string; make: (W: number, H: number) => Partial<LightParams> }[] = [
  { id: 'simple', make: () => ({ lights: [{ ...ROLE_DEFAULTS.key }], depth: 45, shadowColor: 0x3b3f8c, shadowHue: 45, lightHue: 35, temperature: 20 }) },
  {
    id: 'threePoint',
    make: () => ({
      lights: [{ ...ROLE_DEFAULTS.key }, { ...ROLE_DEFAULTS.fill }, { ...ROLE_DEFAULTS.rim, angle: 30 }],
      depth: 50,
      shadowColor: 0x3b3f8c,
      shadowHue: 45,
      lightHue: 35,
      temperature: 20
    })
  },
  {
    id: 'backlit',
    make: () => ({
      lights: [
        { ...ROLE_DEFAULTS.key, angle: 90, height: 75, power: 35, color: 0xd8dcff },
        { ...ROLE_DEFAULTS.rim, angle: 150, power: 130, spread: 2 },
        { ...ROLE_DEFAULTS.rim, angle: 30, power: 130, spread: 2 }
      ],
      depth: 60,
      shadowColor: 0x2d2a6e,
      shadowHue: 55,
      lightHue: 40,
      temperature: 30
    })
  },
  {
    id: 'sunset',
    make: () => ({
      lights: [
        { ...ROLE_DEFAULTS.key, angle: 165, height: 18, color: 0xffb06a, power: 115 },
        { ...ROLE_DEFAULTS.fill, angle: 20, color: 0x8f7cff, power: 45 },
        { ...ROLE_DEFAULTS.rim, angle: 170, color: 0xffcf7a, power: 100 }
      ],
      depth: 55,
      shadowColor: 0x4a2f7a,
      shadowHue: 65,
      lightHue: 60,
      temperature: 45
    })
  },
  {
    id: 'moonlight',
    make: () => ({
      lights: [
        { ...ROLE_DEFAULTS.key, angle: 60, height: 45, color: 0xb9cfff, power: 80 },
        { ...ROLE_DEFAULTS.rim, angle: 60, color: 0xd9e6ff, power: 80 }
      ],
      depth: 65,
      shadowColor: 0x1f2a5c,
      shadowHue: 60,
      shadowSat: -10,
      lightSat: -25,
      lightHue: 50,
      temperature: -35
    })
  },
  {
    id: 'lamp',
    make: (W, H) => ({
      lights: [
        { ...ROLE_DEFAULTS.key, kind: 'point', x: Math.round(W * 0.2), y: Math.round(H * 0.25), radius: Math.round(Math.max(W, H) * 0.9), color: 0xffc98a, power: 110 },
        { ...ROLE_DEFAULTS.fill, color: 0x7f9bd9, power: 25 }
      ],
      depth: 60,
      shadowColor: 0x352a5e,
      shadowHue: 50,
      lightHue: 55,
      temperature: 40
    })
  }
];

const num = (x: unknown, d: number, lo: number, hi: number) => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, Number(x))) : d);

function cleanOne(v: unknown): Light {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Light>;
  const role: LightRole = o.role === 'fill' || o.role === 'rim' ? o.role : 'key';
  const d = ROLE_DEFAULTS[role];
  return {
    role,
    on: typeof o.on === 'boolean' ? o.on : true,
    kind: o.kind === 'point' ? 'point' : 'dir',
    angle: num(o.angle, d.angle, -720, 720),
    height: num(o.height, d.height, 5, 90),
    x: num(o.x, d.x, -100000, 100000),
    y: num(o.y, d.y, -100000, 100000),
    radius: num(o.radius, d.radius, 1, 100000),
    power: num(o.power, d.power, 0, 200),
    color: num(o.color, d.color, 0, 0xffffff) | 0,
    spread: role === 'rim' ? Math.round(num(o.spread, d.spread, 1, 4)) : num(o.spread, d.spread, 0, 100)
  };
}

/** Checks a stored value; a layer from 1.1.0 (one light, flat fields) becomes a one-light rig. */
export function cleanLight(v: unknown): LightParams {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const d = LIGHT_DEFAULTS;
  const old = !Array.isArray(o.lights);
  let lights: Light[] = old ? [cleanOne({ ...o, role: 'key', on: true })] : (o.lights as unknown[]).slice(0, MAX_LIGHTS).map(cleanOne);
  if (!lights.length) lights = [{ ...ROLE_DEFAULTS.key }];
  const warmth = num(o.warmth, 50, 0, 100);
  return {
    lights,
    fx: num(o.fx, 0, -100000, 100000),
    fy: num(o.fy, 0, -100000, 100000),
    fr: num(o.fr, 0, 0, 100000),
    feather: num(o.feather, d.feather, 0, 100),
    depth: old ? 100 - num(o.shadow, 55, 0, 100) : num(o.depth, d.depth, 0, 100),
    shadowColor: num(o.shadowColor, d.shadowColor, 0, 0xffffff) | 0,
    shadowHue: num(o.shadowHue, old ? warmth * 0.8 : d.shadowHue, 0, 100),
    shadowSat: num(o.shadowSat, d.shadowSat, -100, 100),
    lightSat: num(o.lightSat, d.lightSat, -100, 100),
    lightHue: num(o.lightHue, d.lightHue, 0, 100),
    temperature: num(o.temperature, old ? warmth * 0.4 : d.temperature, -100, 100),
    steps: Math.round(num(o.steps, d.steps, 0, 6)),
    bulge: num(o.bulge, d.bulge, 0, 100),
    keepOutline: typeof o.keepOutline === 'boolean' ? o.keepOutline : d.keepOutline,
    shapeMode: o.shapeMode === 'facet' ? 'facet' : 'round',
    facets: num(o.facets, d.facets, 0, 100),
    edge: Math.round(num(o.edge, d.edge, 0, 4)),
    mergeOutline: typeof o.mergeOutline === 'boolean' ? o.mergeOutline : d.mergeOutline,
    maskAuto: num(o.maskAuto, d.maskAuto, 0, 100),
    cavity: num(o.cavity, d.cavity, 0, 100),
    preset: typeof o.preset === 'string' && SHAPE_PRESETS.some((q) => q.id === o.preset) ? o.preset : ''
  };
}

/** Copy deep enough that editing one light never touches another layer's. */
export const copyLight = (p: LightParams): LightParams => ({ ...p, lights: p.lights.map((l) => ({ ...l })) });

// ---------- shape ----------

/** Two-pass chamfer distance (3-4) to the nearest `false` cell, in pixels. */
function distance(inside: Uint8Array, W: number, H: number): Float32Array<ArrayBuffer> {
  const BIG = 1e9;
  const d = new Float32Array(W * H);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? BIG : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : d[y * W + x]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  for (let i = 0; i < d.length; i++) d[i] /= 3;
  return d;
}

function blur(src: Float32Array<ArrayBuffer>, W: number, H: number, passes: number): Float32Array<ArrayBuffer> {
  let a = src, b = new Float32Array(src.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let s = 0, n = 0;
        for (let k = -1; k <= 1; k++) {
          const xx = x + k;
          if (xx < 0 || xx >= W) continue;
          s += a[y * W + xx];
          n++;
        }
        b[y * W + x] = s / n;
      }
    [a, b] = [b, a];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let s = 0, n = 0;
        for (let k = -1; k <= 1; k++) {
          const yy = y + k;
          if (yy < 0 || yy >= H) continue;
          s += a[yy * W + x];
          n++;
        }
        b[y * W + x] = s / n;
      }
    [a, b] = [b, a];
  }
  return a;
}

const lumOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const DARK = 0.13;

export type Shape = {
  /** per pixel normal x, y, z (y up) */
  n: Float32Array<ArrayBuffer>;
  /** distance (px) to the outside, counting dark outline pixels as outside (rim light) */
  edge: Float32Array<ArrayBuffer>;
  /** light mask from the picture, 0..1 per pixel (null: all 1) */
  m: Float32Array<ArrayBuffer> | null;
};

/** The guessed shape of a premultiplied RGBA picture (0..1). */
export function lightShape(acc: ArrayLike<number>, W: number, H: number, bulge: number): Shape {
  const N = W * H;
  const inside = new Uint8Array(N);
  const body = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const a = acc[i * 4 + 3];
    inside[i] = a > 0.5 ? 1 : 0;
    body[i] = inside[i] && lumOf(acc[i * 4] / a, acc[i * 4 + 1] / a, acc[i * 4 + 2] / a) >= DARK ? 1 : 0;
  }
  // colour areas: a pixel next to a clearly different colour (or to empty space) is an edge
  const areaIn = new Uint8Array(N);
  const col = (i: number, c: number) => (acc[i * 4 + 3] > 0 ? acc[i * 4 + c] / acc[i * 4 + 3] : 0);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!inside[i]) continue;
      let edge = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) { edge = true; break; }
        const j = yy * W + xx;
        if (!inside[j]) { edge = true; break; }
        const diff = Math.abs(col(i, 0) - col(j, 0)) + Math.abs(col(i, 1) - col(j, 1)) + Math.abs(col(i, 2) - col(j, 2));
        if (diff > 0.45) { edge = true; break; }
      }
      areaIn[i] = edge ? 0 : 1;
    }
  const dShape = distance(inside, W, H);
  const dArea = distance(areaIn, W, H);
  let max = 1;
  for (let i = 0; i < N; i++) if (dShape[i] > max) max = dShape[i];
  const R = Math.max(3, Math.min(28, max));
  const k = 0.25 + (bulge / 100) * 1.5;
  const h = new Float32Array(N);
  // one big soft dome for the whole shape, small ones for colour areas (kept gentle: clean light)
  for (let i = 0; i < N; i++) {
    if (!inside[i]) continue;
    const s = Math.min(dShape[i] / R, 1);
    h[i] = (Math.sqrt(s * (2 - s)) * R * 0.55 + Math.min(dArea[i], 2) * 0.35) * k;
  }
  const hs = blur(h, W, H, 2);
  const n = new Float32Array(N * 3);
  const at = (x: number, y: number) => hs[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const gx = (at(x + 1, y) - at(x - 1, y)) / 2, gy = (at(x, y + 1) - at(x, y - 1)) / 2;
      // screen y grows downwards; the normal's y points up
      const nx = -gx, ny = gy, l = Math.hypot(nx, ny, 1);
      n[i * 3] = nx / l;
      n[i * 3 + 1] = ny / l;
      n[i * 3 + 2] = 1 / l;
    }
  return { n, edge: distance(body, W, H), m: null };
}

/**
 * The shape as flat faces, the way pixel artists shade by hand:
 *   1. a height from the silhouette (a dome) and the brightness (light colours stand out)
 *   2. same-colour areas that touch are one group; each group gets one direction, the average of
 *      the height's slope over it. With `facets` a big group is split by which way it slopes
 *      (2 to 12 directions), each part its own flat face
 *   3. a bevel `edge` pixels wide along the outline tilts outwards (8 directions)
 *   4. with `mergeOutline` dark outline pixels take the direction of the surface next to them
 */
export function facetShape(acc: ArrayLike<number>, W: number, H: number, p: Pick<LightParams, 'bulge' | 'facets' | 'edge' | 'mergeOutline'>): Shape {
  const N = W * H;
  const inside = new Uint8Array(N);
  const dark = new Uint8Array(N);
  const lum = new Float32Array(N);
  const key = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    const a = acc[i * 4 + 3];
    if (a <= 0.5) continue;
    inside[i] = 1;
    const r = acc[i * 4] / a, g = acc[i * 4 + 1] / a, b = acc[i * 4 + 2] / a;
    lum[i] = lumOf(r, g, b);
    dark[i] = lum[i] < DARK ? 1 : 0;
    key[i] = (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
  }
  // 1. height
  const dShape = distance(inside, W, H);
  let max = 1;
  for (let i = 0; i < N; i++) if (dShape[i] > max) max = dShape[i];
  const R = Math.max(3, Math.min(28, max));
  const k = 0.2 + (p.bulge / 100) * 1.6;
  const h = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!inside[i]) continue;
    const s = Math.min(dShape[i] / R, 1);
    h[i] = (Math.sqrt(s * (2 - s)) * R * 0.55 + lum[i] * 2.5) * k;
  }
  const hs = blur(h, W, H, 1);
  const at = (f: Float32Array, x: number, y: number) => f[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  const slope = new Float32Array(N * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!inside[i]) continue;
      const nx = -(at(hs, x + 1, y) - at(hs, x - 1, y)) / 2, ny = (at(hs, x, y + 1) - at(hs, x, y - 1)) / 2;
      const l = Math.hypot(nx, ny, 1);
      slope[i * 3] = nx / l;
      slope[i * 3 + 1] = ny / l;
      slope[i * 3 + 2] = 1 / l;
    }
  // 2. groups split into faces: a face is touching pixels of one colour sloping the same way
  const bins = p.facets <= 0 ? 1 : Math.round(2 + (p.facets / 100) * 10);
  const binOf = (i: number) => {
    if (bins === 1) return 0;
    const nx = slope[i * 3], ny = slope[i * 3 + 1];
    if (Math.hypot(nx, ny) < 0.12) return bins; // nearly facing front: its own face
    const a = (Math.atan2(ny, nx) / (Math.PI * 2) + 1 + 0.5 / bins) % 1;
    return Math.floor(a * bins) % bins;
  };
  const inFace = (i: number) => inside[i] && (!p.mergeOutline || !dark[i]);
  const bin = new Int16Array(N);
  for (let i = 0; i < N; i++) if (inFace(i)) bin[i] = binOf(i);
  const face = new Int32Array(N).fill(-1);
  const n = new Float32Array(N * 3);
  const stack: number[] = [];
  const members: number[] = [];
  let faces = 0;
  for (let s0 = 0; s0 < N; s0++) {
    if (!inFace(s0) || face[s0] >= 0) continue;
    const id = faces++;
    face[s0] = id;
    stack.push(s0);
    members.length = 0;
    let sx = 0, sy = 0, sz = 0;
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      sx += slope[i * 3];
      sy += slope[i * 3 + 1];
      sz += slope[i * 3 + 2];
      const x = i % W, y = (i / W) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j < 0 || face[j] >= 0 || !inFace(j) || key[j] !== key[i] || bin[j] !== bin[i]) continue;
        face[j] = id;
        stack.push(j);
      }
    }
    const l = Math.hypot(sx, sy, sz) || 1;
    for (const i of members) {
      n[i * 3] = sx / l;
      n[i * 3 + 1] = sy / l;
      n[i * 3 + 2] = sz / l;
    }
  }
  // 3. bevel along the outline (inside a merged dark outline), pointing outwards in one of 8 directions
  const faceIn = new Uint8Array(N);
  for (let i = 0; i < N; i++) faceIn[i] = inFace(i) ? 1 : 0;
  const dFace = p.edge > 0 ? distance(faceIn, W, H) : dShape;
  if (p.edge > 0)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!faceIn[i] || dFace[i] > p.edge + 0.01) continue;
        const gx = at(dFace, x - 1, y) - at(dFace, x + 1, y), gy = at(dFace, x, y + 1) - at(dFace, x, y - 1);
        if (!gx && !gy) continue;
        const a = Math.round(Math.atan2(gy, gx) / (Math.PI / 4)) * (Math.PI / 4);
        const ox = Math.cos(a) * 0.9, oy = Math.sin(a) * 0.9;
        const vx = n[i * 3] + ox, vy = n[i * 3 + 1] + oy, vz = n[i * 3 + 2];
        const l = Math.hypot(vx, vy, vz) || 1;
        n[i * 3] = vx / l;
        n[i * 3 + 1] = vy / l;
        n[i * 3 + 2] = vz / l;
      }
  // 4. outlines take the direction of the nearest surface pixel
  if (p.mergeOutline) {
    let front: number[] = [];
    const done = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (inFace(i)) { done[i] = 1; front.push(i); }
    while (front.length) {
      const next: number[] = [];
      for (const i of front) {
        const x = i % W, y = (i / W) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
          if (j < 0 || done[j] || !inside[j]) continue;
          done[j] = 1;
          n[j * 3] = n[i * 3];
          n[j * 3 + 1] = n[i * 3 + 1];
          n[j * 3 + 2] = n[i * 3 + 2];
          next.push(j);
        }
      }
      front = next;
    }
    // an outline with no surface at all (a lone line drawing) faces front
    for (let i = 0; i < N; i++) if (inside[i] && !done[i]) n[i * 3 + 2] = 1;
  }
  const body = new Uint8Array(N);
  for (let i = 0; i < N; i++) body[i] = inside[i] && !dark[i] ? 1 : 0;
  return { n, edge: distance(body, W, H), m: null };
}

/**
 * The light mask guessed from the picture: 1 takes all the direct light, 0 none.
 *   maskAuto  darker colours take less (from the picture's darkest to its lightest colour)
 *   cavity    a pixel darker than the pixels around it (a crack, a gap) takes less
 */
export function autoMask(acc: ArrayLike<number>, W: number, H: number, maskAuto: number, cavity: number): Float32Array<ArrayBuffer> | null {
  if (maskAuto <= 0 && cavity <= 0) return null;
  const N = W * H;
  const lum = new Float32Array(N);
  let lo = 1, hi = 0;
  for (let i = 0; i < N; i++) {
    const a = acc[i * 4 + 3];
    if (a <= 0) { lum[i] = -1; continue; }
    lum[i] = lumOf(acc[i * 4] / a, acc[i * 4 + 1] / a, acc[i * 4 + 2] / a);
    if (lum[i] < lo) lo = lum[i];
    if (lum[i] > hi) hi = lum[i];
  }
  const span = Math.max(0.05, hi - lo);
  const m = new Float32Array(N).fill(1);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (lum[i] < 0) continue;
      let v = 1 - (maskAuto / 100) * (1 - (lum[i] - lo) / span);
      if (cavity > 0) {
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= W || yy >= H || lum[yy * W + xx] < 0) continue;
            s += lum[yy * W + xx];
            c++;
          }
        if (c) v -= (cavity / 100) * Math.max(0, Math.min(1, (s / c - lum[i]) * 4));
      }
      m[i] = Math.max(0, Math.min(1, v));
    }
  return m;
}

/** What the shape depends on, besides the picture. */
export const shapeKey = (p: LightParams) => `${p.shapeMode}:${p.bulge}:${p.facets}:${p.edge}:${p.mergeOutline}:${p.maskAuto}:${p.cavity}`;

/** The guessed shape for the settings (round or faceted), with its light mask. */
export function guessShape(acc: ArrayLike<number>, W: number, H: number, p: LightParams): Shape {
  const s = p.shapeMode === 'facet' ? facetShape(acc, W, H, p) : lightShape(acc, W, H, p.bulge);
  s.m = autoMask(acc, W, H, p.maskAuto, p.cavity);
  return s;
}

// The shape only changes when the picture under the light does: keep the last few.
const cache: { key: string; s: Shape }[] = [];
let frozen = false;
/**
 * While a stroke or drag is going on, the guessed shape is kept as it was when it started (working
 * it out again on every move is what makes drawing under a light slow); it is redone afterwards.
 */
export function freezeLightShape(on: boolean): void {
  frozen = on;
}
export const lightShapeFrozen = () => frozen;
/** The kept shape while frozen (null when there is none for this size and these settings). */
export function frozenShapeFor(W: number, H: number, p: LightParams): Shape | null {
  if (!frozen) return null;
  return cache.find((c) => c.key.startsWith(`${W}x${H}|${shapeKey(p)}|`))?.s ?? null;
}
export function cachedShape(acc: Float32Array, W: number, H: number, p: LightParams): Shape {
  const sk = `${W}x${H}|${shapeKey(p)}|`;
  if (frozen) {
    const hit = cache.find((c) => c.key.startsWith(sk));
    if (hit) return hit.s;
  }
  let h = 2166136261;
  for (let i = 0; i < acc.length; i++) h = Math.imul(h ^ Math.round(acc[i] * 255), 16777619);
  const key = `${sk}${h >>> 0}`;
  const hit = cache.find((c) => c.key === key);
  if (hit) return hit.s;
  const s = guessShape(acc, W, H, p);
  cache.unshift({ key, s });
  if (cache.length > 6) cache.pop();
  return s;
}

// ---------- colour (OKLab) ----------
const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLin = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

function toLab(r: number, g: number, b: number, out: number[]): void {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  out[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

function fromLab(L: number, a: number, b: number, out: number[]): void {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const R = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const G = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const B = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  out[0] = Math.max(0, Math.min(1, fromLin(Math.max(0, R))));
  out[1] = Math.max(0, Math.min(1, fromLin(Math.max(0, G))));
  out[2] = Math.max(0, Math.min(1, fromLin(Math.max(0, B))));
}

const hexLab = (c: number) => {
  const o = [0, 0, 0];
  toLab(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, o);
  return o;
};
// direction of "warm" in OKLab (an orange)
const WARM = (() => {
  const o = hexLab(0xff9a3c);
  const l = Math.hypot(o[1], o[2]);
  return [o[1] / l, o[2] / l];
})();

/** A ready-to-use form of the parameters (light directions, colours in OKLab). */
type Prepared = {
  p: LightParams;
  q: (u: number) => number;
  shadow: number[];
  lights: { l: Light; lab: number[]; dx: number; dy: number; dz: number; up: number }[];
};

function prepare(p: LightParams): Prepared {
  const rad = (v: number) => (v * Math.PI) / 180;
  const k = p.steps >= 2 ? p.steps - 1 : 0;
  return {
    p,
    q: (u: number) => (k ? Math.round(u * k) / k : u),
    shadow: hexLab(p.shadowColor),
    lights: p.lights
      .filter((l) => l.on && l.power > 0)
      .map((l) => ({
        l,
        lab: hexLab(l.color),
        dx: Math.cos(rad(l.angle)) * Math.cos(rad(l.height)),
        dy: Math.sin(rad(l.angle)) * Math.cos(rad(l.height)),
        dz: Math.sin(rad(l.height)),
        up: Math.tan(rad(Math.min(85, l.height))) * Math.max(4, l.radius * 0.3)
      }))
  };
}

/**
 * How lit one pixel is: u from -1 (deep shadow) through 0 (as drawn) to +1 (fully lit); `out`
 * gets the colour of the light that reaches it (OKLab a, b, weighted).
 */
function shade(P: Prepared, x: number, y: number, nx: number, ny: number, nz: number, edge: number, out: number[]): number {
  let u = 0, wa = 0, wb = 0, w = 0;
  for (const L of P.lights) {
    const l = L.l, pw = l.power / 100;
    let lx = L.dx, ly = L.dy, lz = L.dz, fade = 1;
    if (l.kind === 'point') {
      const dx = l.x - (x + 0.5), dy = y + 0.5 - l.y;
      const len = Math.hypot(dx, dy, L.up) || 1;
      lx = dx / len;
      ly = dy / len;
      lz = L.up / len;
      const f = Math.max(0, 1 - Math.hypot(dx, dy) / l.radius);
      fade = f * f * (3 - 2 * f);
    }
    let c: number;
    if (l.role === 'rim') {
      // a thin edge on the outline side that faces the light
      if (edge > l.spread + 0.01) continue;
      const nl = Math.hypot(nx, ny), ll = Math.hypot(lx, ly);
      if (nl < 0.02 || ll < 0.02) continue;
      const face = (nx * lx + ny * ly) / (nl * ll);
      if (face < 0.35) continue;
      c = Math.min(1, (face - 0.35) / 0.4) * pw * fade;
    } else {
      const t = nx * lx + ny * ly + nz * lz - lz;
      let side = t >= 0 ? t / Math.max(0.15, 1 - lz) : t / Math.max(0.15, lz);
      side = Math.max(-1, Math.min(1, side + (l.spread / 100) * 0.6));
      if (l.kind === 'point') side = side * 0.6 + (fade * 2 - 1) * 0.75;
      if (l.role === 'fill') c = Math.max(0, side + 0.35) * 0.75 * pw;
      else c = side >= 0 ? side * pw : side * Math.min(1, pw);
    }
    u += c;
    if (c > 0) {
      wa += L.lab[1] * c;
      wb += L.lab[2] * c;
      w += c;
    }
  }
  out[0] = w ? wa / w : 0;
  out[1] = w ? wb / w : 0;
  return Math.max(-1, Math.min(1, u));
}

/**
 * u after the light mask m (0..1): a pixel that takes less direct light gets less of the lit side
 * and leans toward the shadow side.
 */
export const masked = (u: number, m: number) => (m >= 1 ? u : Math.max(-1, (u > 0 ? u * m : u) - (1 - m) * 0.5));

// ---------- what the canvas shows: the lit picture, or the maps (to check and correct them) ----------
export type LightView = 'final' | 'normal' | 'mask';
let canvasView: LightView = 'final';
export const lightView = () => canvasView;
export function setLightView(v: LightView): void {
  canvasView = v;
}

/** Hand edits that fit a picture of this size (null otherwise). */
export const handFor = (hand: HandEdits | null | undefined, W: number, H: number) => (hand && hand.w === W && hand.h === H ? hand : null);

/** The direction at pixel i: painted by hand, else guessed. */
export function normalAt(S: Shape, hand: HandEdits | null, i: number, out: number[]): void {
  const hn = hand?.normal;
  if (hn && hn[i * 4 + 3] === 255) {
    const x = hn[i * 4] / 127.5 - 1, y = hn[i * 4 + 1] / 127.5 - 1, z = Math.max(0, hn[i * 4 + 2] / 127.5 - 1);
    const l = Math.hypot(x, y, z) || 1;
    out[0] = x / l;
    out[1] = y / l;
    out[2] = z / l;
    return;
  }
  out[0] = S.n[i * 3];
  out[1] = S.n[i * 3 + 1];
  out[2] = S.n[i * 3 + 2];
}

/** The light mask at pixel i (0..1): painted by hand, else guessed, else 1. */
export function maskAt(S: Shape, hand: HandEdits | null, i: number): number {
  const hm = hand?.mask;
  if (hm && hm[i * 2 + 1]) return hm[i * 2] / 255;
  return S.m ? S.m[i] : 1;
}

/** A direction as normal map bytes (OpenGL style: y up, as Godot and Unity read it). */
export const encodeNormal = (x: number, y: number, z: number): [number, number, number] => [Math.round((x + 1) * 127.5), Math.round((y + 1) * 127.5), Math.round((z + 1) * 127.5)];

const lab = [0, 0, 0];

/** The colour of a base colour (sRGB 0..1) at light level u, lit by light colour (la, lb). */
function tone(P: Prepared, r: number, g: number, b: number, u: number, la: number, lb: number, out: number[]): void {
  const p = P.p;
  toLab(r, g, b, lab);
  let L = lab[0], A = lab[1], B = lab[2];
  const temp = p.temperature / 100;
  if (u < 0) {
    const s = -u;
    L *= 1 - s * (p.depth / 100) * 0.85;
    const k = 1 + (p.shadowSat / 100) * s;
    A *= k;
    B *= k;
    // lean toward the shadow colour (its hue, a little of its chroma), and cooler with temperature
    const h = (p.shadowHue / 100) * s;
    A += (P.shadow[1] - A * 0.35) * h * 0.55;
    B += (P.shadow[2] - B * 0.35) * h * 0.55;
    A -= WARM[0] * temp * s * 0.035;
    B -= WARM[1] * temp * s * 0.035;
  } else if (u > 0) {
    // dark colours brighten less than light ones (a dark coat stays a dark coat)
    L += (1 - L) * u * 0.5 * (0.35 + 0.65 * L);
    const k = 1 + (p.lightSat / 100) * u;
    A *= k;
    B *= k;
    const h = (p.lightHue / 100) * u;
    A += la * h * 1.4;
    B += lb * h * 1.4;
    A += WARM[0] * temp * u * 0.035;
    B += WARM[1] * temp * u * 0.035;
  }
  fromLab(L, A, B, out);
}

/**
 * Shines the lights on a premultiplied RGBA buffer (0..1) in place, mixed in by `opacity`.
 * `region` limits the work to part of the picture (the rest is left as it is).
 */
/**
 * `view`: 'normal' or 'mask' writes that map instead (the canvas only; exports always get the lit
 * picture).
 */
export function applyLight(acc: Float32Array, W: number, H: number, p: LightParams, opacity: number, shape?: Shape, region?: { x: number; y: number; w: number; h: number }, handEdits?: HandEdits | null, view: LightView = 'final'): void {
  const P = prepare(p);
  if (!P.lights.length && view === 'final') return;
  const S = shape ?? cachedShape(acc, W, H, p);
  const hand = handFor(handEdits, W, H);
  const nv = [0, 0, 1];
  const ab = [0, 0];
  const c = [0, 0, 0];
  const band = (p.fr * p.feather) / 100;
  const x0 = region ? Math.max(0, region.x) : 0, y0 = region ? Math.max(0, region.y) : 0;
  const x1 = region ? Math.min(W, region.x + region.w) : W, y1 = region ? Math.min(H, region.y + region.h) : H;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = y * W + x, o = i * 4;
      const a = acc[o + 3];
      if (a <= 0) continue;
      if (view !== 'final') {
        // the maps themselves, over the whole picture
        if (view === 'normal') {
          normalAt(S, hand, i, nv);
          const e = encodeNormal(nv[0], nv[1], nv[2]);
          acc[o] = (e[0] / 255) * a;
          acc[o + 1] = (e[1] / 255) * a;
          acc[o + 2] = (e[2] / 255) * a;
        } else {
          const m = maskAt(S, hand, i) * a;
          acc[o] = acc[o + 1] = acc[o + 2] = m;
        }
        continue;
      }
      // the light's area: full inside the circle, fading out over the soft edge
      let k = opacity;
      if (p.fr > 0) {
        const d = Math.hypot(x + 0.5 - p.fx, y + 0.5 - p.fy) - p.fr;
        if (d > 0) {
          if (d >= band) continue;
          const f = 1 - d / band;
          k *= f * f * (3 - 2 * f);
        }
      }
      const r = acc[o] / a, g = acc[o + 1] / a, b = acc[o + 2] / a;
      if (p.keepOutline && lumOf(r, g, b) < DARK) continue;
      normalAt(S, hand, i, nv);
      const u = P.q(masked(shade(P, x, y, nv[0], nv[1], nv[2], S.edge[i], ab), maskAt(S, hand, i)));
      if (!u) continue;
      tone(P, r, g, b, u, ab[0], ab[1], c);
      acc[o] += (c[0] * a - acc[o]) * k;
      acc[o + 1] += (c[1] * a - acc[o + 1]) * k;
      acc[o + 2] += (c[2] * a - acc[o + 2]) * k;
    }
}

/** Centre and radius that cover the drawn pixels of a premultiplied buffer (with a little room). */
export function fitArea(acc: ArrayLike<number>, W: number, H: number): { fx: number; fy: number; fr: number } {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (acc[(y * W + x) * 4 + 3] <= 0) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  if (x1 < 0) return { fx: W / 2, fy: H / 2, fr: Math.max(W, H) / 2 };
  const fx = (x0 + x1 + 1) / 2, fy = (y0 + y1 + 1) / 2;
  return { fx: Math.round(fx), fy: Math.round(fy), fr: Math.ceil(Math.hypot(x1 + 1 - x0, y1 + 1 - y0) / 2 + 2) };
}

/**
 * What one colour becomes from the deepest shadow to full light, as the key light would draw it
 * (the ramp in the settings card).
 */
export function lightRamp(p: LightParams, rgb: [number, number, number], n = 7): [number, number, number][] {
  const P = prepare(p);
  const key = P.lights.find((l) => l.l.role === 'key') ?? P.lights[0];
  const la = key ? key.lab[1] : 0, lb = key ? key.lab[2] : 0;
  const out: [number, number, number][] = [];
  const c = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const u = P.q(-1 + (2 * i) / (n - 1));
    tone(P, rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, u, la, lb, c);
    out.push([Math.round(c[0] * 255), Math.round(c[1] * 255), Math.round(c[2] * 255)]);
  }
  return out;
}
