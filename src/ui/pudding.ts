// The pudding slime shown while an update downloads and installs: a pixel sprite that hops in
// place with squash and stretch. The setup program draws the same sprite and motion
// (installer/src/pudding.rs), so the app and the install window look like one continuous screen.

export const PUDDING = [
  '.....OOOOOO.....',
  '...OOccCCCCOO...',
  '..OcCCCCCCCCCO..',
  '.OcCCCCCCCCCCCO.',
  '.OCCCCCCCCCCCCO.',
  'OBCCBCCCBBCCBCBO',
  'OHBBBBCBBBBCBBBO',
  'OHBBBBBBBBBBBBbO',
  'OBBBEEBBBBEEBBbO',
  'OBBBEEBBBBEEBBbO',
  'OBBPPBBOOBBPPBbO',
  'OBBBBBBBBBBBBbbO',
  '.ObbBBBBBBBBbbO.',
  '..OObbbbbbbbOO..',
  '....OOOOOOOO....'
];
export const PUDDING_W = 16;
export const PUDDING_H = PUDDING.length;

export const PUDDING_COLORS: Record<string, string> = {
  O: '#4a2616',
  C: '#964e20',
  c: '#c4763a',
  B: '#ffd666',
  b: '#e6aa40',
  H: '#fff6c8',
  E: '#3a1e10',
  P: '#ff968c'
};

/** One hop, in ms. */
export const HOP_MS = 1000;

// (time, width scale, height scale) through one hop: wind up, launch, float, fall, splat, jiggle
const KEYS: [number, number, number][] = [
  [0.0, 1.16, 0.84],
  [0.1, 0.88, 1.14],
  [0.34, 1.0, 1.0],
  [0.42, 1.0, 1.0],
  [0.62, 0.9, 1.12],
  [0.68, 1.26, 0.76],
  [0.78, 0.94, 1.07],
  [0.86, 1.06, 0.95],
  [0.93, 1.0, 1.0],
  [1.0, 1.16, 0.84]
];
const LIFT_FROM = 0.08;
const LIFT_TO = 0.66;

export type Pose = { sx: number; sy: number; lift: number; blink: boolean };

/** Shape at `ms` since the start: squash/stretch and how high (0 on the floor, 1 at the top). */
export function poseAt(ms: number): Pose {
  const hop = Math.floor(ms / HOP_MS);
  const t = (ms % HOP_MS) / HOP_MS;
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
  const [t0, sx0, sy0] = KEYS[i];
  const [t1, sx1, sy1] = KEYS[i + 1];
  const u = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
  const e = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, u)));
  let lift = 0;
  if (t > LIFT_FROM && t < LIFT_TO) {
    const k = (t - LIFT_FROM) / (LIFT_TO - LIFT_FROM);
    lift = 4 * k * (1 - k);
  }
  return { sx: sx0 + (sx1 - sx0) * e, sy: sy0 + (sy1 - sy0) * e, lift, blink: hop % 4 === 3 && t > 0.36 && t < 0.46 };
}

/**
 * Draws the pudding standing on `floorY`, centred on `cx`, one sprite pixel = `px` screen pixels
 * before squash. Pixel edges are rounded so the squashed sprite stays crisp with no gaps.
 */
export function drawPudding(ctx: CanvasRenderingContext2D, cx: number, floorY: number, px: number, pose: Pose): void {
  const jump = PUDDING_H * px * 0.55;
  // shadow: smaller and lighter the higher it is
  const sw = PUDDING_W * px * (0.95 - 0.4 * pose.lift) * pose.sx;
  ctx.fillStyle = `rgba(0, 0, 0, ${0.22 - 0.12 * pose.lift})`;
  ctx.beginPath();
  ctx.ellipse(cx, floorY, sw / 2, Math.max(1, px * 1.1 * (1 - 0.4 * pose.lift)), 0, 0, Math.PI * 2);
  ctx.fill();

  const w = PUDDING_W * px * pose.sx;
  const h = PUDDING_H * px * pose.sy;
  const left = cx - w / 2;
  const top = floorY - px * 0.6 - h - pose.lift * jump;
  const pw = w / PUDDING_W;
  const ph = h / PUDDING_H;
  for (let y = 0; y < PUDDING_H; y++) {
    const y0 = Math.round(top + y * ph);
    const y1 = Math.round(top + (y + 1) * ph);
    const row = PUDDING[y];
    for (let x = 0; x < PUDDING_W; x++) {
      let ch = row[x];
      if (ch === '.') continue;
      if (pose.blink && ch === 'E' && y === 8) ch = 'B';
      const x0 = Math.round(left + x * pw);
      const x1 = Math.round(left + (x + 1) * pw);
      ctx.fillStyle = PUDDING_COLORS[ch];
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
}
