// The jelly hop of the bbpaint logo while an update downloads and installs: it hops in place with
// squash and stretch, like a pudding. The setup program uses the same motion
// (installer/src/jelly.rs), so the app and the install window look like one continuous screen.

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
