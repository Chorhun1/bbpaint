// Lighting layer: a light shone on everything below the layer inside its group, without touching
// pixels (an adjustment layer). The shape of the picture is guessed from its outline and its
// colour areas (each area a soft bulge), which gives a normal per pixel; the light then makes the
// lit side brighter and warmer and the far side darker and cooler, in a few clean steps so it
// still reads as pixel art. Turning the layer's eye off shows the picture as it was.

export type LightParams = {
  /** 'dir': sunlight from one direction; 'point': a lamp at (x, y) that fades with distance */
  kind: 'dir' | 'point';
  /** where the light comes from, degrees: 0 right, 90 top, 180 left, 270 bottom */
  angle: number;
  /** how high the light stands, degrees: 10 grazing .. 90 straight in front */
  height: number;
  /** lamp position (pixels) and reach (pixels) */
  x: number;
  y: number;
  radius: number;
  /** strength of the light 0..200 (%) */
  power: number;
  /** brightness of the shadowed side 0..100 (%) */
  shadow: number;
  /** light colour 0xRRGGBB */
  color: number;
  /** brightness steps: 0 smooth, 2..6 */
  steps: number;
  /** how round the shapes are 0..100 */
  bulge: number;
  /** warm light, cool shadows 0..100 */
  warmth: number;
  /** keep dark outlines as they are */
  keepOutline: boolean;
};

export const LIGHT_DEFAULTS: LightParams = {
  kind: 'dir',
  angle: 135,
  height: 40,
  x: 0,
  y: 0,
  radius: 48,
  power: 100,
  shadow: 55,
  color: 0xfff2dc,
  steps: 3,
  bulge: 60,
  warmth: 50,
  keepOutline: true
};

/** Ready-made directions for the panel. */
export const LIGHT_PRESETS: { id: string; angle: number; height: number }[] = [
  { id: 'topLeft', angle: 135, height: 40 },
  { id: 'top', angle: 90, height: 40 },
  { id: 'topRight', angle: 45, height: 40 },
  { id: 'front', angle: 90, height: 80 },
  { id: 'back', angle: 90, height: 12 },
  { id: 'bottom', angle: 270, height: 30 }
];

export function cleanLight(v: unknown): LightParams {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<LightParams>;
  const n = (x: unknown, d: number, lo: number, hi: number) => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, Number(x))) : d);
  const d = LIGHT_DEFAULTS;
  return {
    kind: o.kind === 'point' ? 'point' : 'dir',
    angle: n(o.angle, d.angle, -720, 720),
    height: n(o.height, d.height, 5, 90),
    x: n(o.x, d.x, -100000, 100000),
    y: n(o.y, d.y, -100000, 100000),
    radius: n(o.radius, d.radius, 1, 100000),
    power: n(o.power, d.power, 0, 200),
    shadow: n(o.shadow, d.shadow, 0, 100),
    color: n(o.color, d.color, 0, 0xffffff) | 0,
    steps: Math.round(n(o.steps, d.steps, 0, 6)),
    bulge: n(o.bulge, d.bulge, 0, 100),
    warmth: n(o.warmth, d.warmth, 0, 100),
    keepOutline: o.keepOutline ?? d.keepOutline
  };
}

/** Two-pass chamfer distance (3-4) to the nearest `false` cell, in pixels. */
function distance(inside: Uint8Array, W: number, H: number): Float32Array {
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

/** Per-pixel normals (x, y, z) of a premultiplied RGBA picture (0..1), from its guessed shape. */
export function lightNormals(acc: ArrayLike<number>, W: number, H: number, bulge: number): Float32Array<ArrayBuffer> {
  const N = W * H;
  const inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) inside[i] = acc[i * 4 + 3] > 0.5 ? 1 : 0;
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
  const out = new Float32Array(N * 3);
  const at = (x: number, y: number) => hs[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const gx = (at(x + 1, y) - at(x - 1, y)) / 2, gy = (at(x, y + 1) - at(x, y - 1)) / 2;
      // screen y grows downwards; the normal's y points up
      let nx = -gx, ny = gy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      out[i * 3] = nx;
      out[i * 3 + 1] = ny;
      out[i * 3 + 2] = nz;
    }
  return out;
}

// The shape only changes when the picture under the light does: keep the last few.
const cache: { key: string; n: Float32Array }[] = [];
function cachedNormals(acc: Float32Array, W: number, H: number, bulge: number): Float32Array {
  let h = 2166136261;
  for (let i = 0; i < acc.length; i++) h = Math.imul(h ^ Math.round(acc[i] * 255), 16777619);
  const key = `${W}x${H}:${bulge}:${h >>> 0}`;
  const hit = cache.find((c) => c.key === key);
  if (hit) return hit.n;
  const n = lightNormals(acc, W, H, bulge);
  cache.unshift({ key, n });
  if (cache.length > 6) cache.pop();
  return n;
}

/**
 * Shines the light on a premultiplied RGBA buffer (0..1) in place, mixed in by `opacity`.
 * `normals` may be passed in when already known for this picture.
 * Sunlight: a part facing the viewer keeps its colour, parts turned to the light get brighter and
 * take on the light colour, parts turned away get darker and cooler. Lamp: lit near the lamp,
 * fading to the shadow brightness at its reach.
 */
export function applyLight(acc: Float32Array, W: number, H: number, p: LightParams, opacity: number, normals?: Float32Array): void {
  const nrm = normals ?? cachedNormals(acc, W, H, p.bulge);
  const rad = (v: number) => (v * Math.PI) / 180;
  const ca = Math.cos(rad(p.angle)), sa = Math.sin(rad(p.angle));
  const ch = Math.cos(rad(p.height)), sh = Math.sin(rad(p.height));
  const lr = ((p.color >> 16) & 255) / 255, lg = ((p.color >> 8) & 255) / 255, lb = (p.color & 255) / 255;
  const power = p.power / 100, shade = p.shadow / 100, warm = p.warmth / 100;
  const k = p.steps >= 2 ? p.steps - 1 : 0;
  const q = (u: number) => (k ? Math.round(u * k) / k : u);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, o = i * 4;
      const a = acc[o + 3];
      if (a <= 0) continue;
      const r = acc[o] / a, g = acc[o + 1] / a, b = acc[o + 2] / a;
      if (p.keepOutline && 0.299 * r + 0.587 * g + 0.114 * b < 0.13) continue;
      const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
      // u: -1 fully away from the light .. 0 unchanged .. +1 fully lit
      let u: number;
      if (p.kind === 'point') {
        // like sunlight from the lamp's side, plus brighter near the lamp and darker far away
        const dx = p.x - (x + 0.5), dy = y + 0.5 - p.y;
        const up = Math.tan(rad(Math.min(85, p.height))) * Math.max(4, p.radius * 0.3);
        const l = Math.hypot(dx, dy, up) || 1;
        const lz = up / l;
        const t = (nx * dx + ny * dy + nz * up) / l - lz;
        const side = t >= 0 ? t / Math.max(0.15, 1 - lz) : t / Math.max(0.15, lz);
        const f = Math.max(0, 1 - Math.hypot(dx, dy) / p.radius);
        const fade = f * f * (3 - 2 * f);
        u = q(Math.max(-1, Math.min(1, side * 0.6 + (fade * 2 - 1) * 0.75)));
      } else {
        const lx = ca * ch, ly = sa * ch, lz = sh;
        const t = nx * lx + ny * ly + nz * lz - lz;
        u = q(Math.max(-1, Math.min(1, t >= 0 ? t / Math.max(0.15, 1 - lz) : t / Math.max(0.15, lz))));
      }
      let tr: number, tg: number, tb: number;
      if (u >= 0) {
        // brighter, toward the light colour
        const m = 1 + u * 0.45 * power, w = u * (0.35 + 0.45 * warm);
        tr = m * (1 + (lr - 1) * w);
        tg = m * (1 + (lg - 1) * w);
        tb = m * (1 + (lb - 1) * w);
      } else {
        // darker, a little cooler
        const m = 1 + u * (1 - shade), c = -u * warm * 0.5;
        tr = m * (1 - 0.22 * c);
        tg = m * (1 - 0.1 * c);
        tb = m * (1 + 0.08 * c);
      }
      const nr = Math.min(1, r * tr), ng = Math.min(1, g * tg), nb = Math.min(1, b * tb);
      acc[o] += (nr * a - acc[o]) * opacity;
      acc[o + 1] += (ng * a - acc[o + 1]) * opacity;
      acc[o + 2] += (nb * a - acc[o + 2]) * opacity;
    }
}
