// Mirror drawing (SPEC 4.4-1). Axes are stored in half-pixel units (ax2 = 2 * x), so both
// even and odd canvas sizes mirror exactly around the centre.
export type MirrorState = {
  vertical: boolean; // left-right mirror across the vertical axis x = ax2/2
  horizontal: boolean; // top-bottom mirror across the horizontal axis y = ay2/2
  diagDown: boolean; // across the ↘ diagonal through the axis centre
  diagUp: boolean; // across the ↗ diagonal through the axis centre
  ax2: number;
  ay2: number;
  showAxes: boolean;
  fillSelect: boolean; // the paint bucket and the selection tools follow the mirror too
};

export const mirrorDefaults = (width: number, height: number): MirrorState => ({
  vertical: false,
  horizontal: false,
  diagDown: false,
  diagUp: false,
  ax2: width,
  ay2: height,
  showAxes: true,
  fillSelect: false
});

export const anyMirror = (m: MirrorState): boolean => m.vertical || m.horizontal || m.diagDown || m.diagUp;

type Reflect = (x: number, y: number) => [number, number];

function reflections(m: MirrorState): Reflect[] {
  const out: Reflect[] = [];
  if (m.vertical) out.push((x, y) => [m.ax2 - x - 1, y]);
  if (m.horizontal) out.push((x, y) => [x, m.ay2 - y - 1]);
  // Pixel centres: (x + .5, y + .5). Across y - b = x - a: x' = y - b + a, y' = x - a + b.
  const d = Math.floor((m.ax2 - m.ay2) / 2);
  if (m.diagDown) out.push((x, y) => [y + d, x - d]);
  // Across x - a = -(y - b): x' = a + b - y - 1, y' = a + b - x - 1.
  const s = Math.floor((m.ax2 + m.ay2) / 2);
  if (m.diagUp) out.push((x, y) => [s - y - 1, s - x - 1]);
  return out;
}

/** All mirror images of a pixel (the pixel itself first), without duplicates. Up to 8. */
export function mirrorPixels(m: MirrorState, x: number, y: number): [number, number][] {
  const refl = reflections(m);
  const out: [number, number][] = [[x, y]];
  if (!refl.length) return out;
  const seen = new Set([`${x},${y}`]);
  for (let i = 0; i < out.length && out.length < 16; i++) {
    for (const r of refl) {
      const p = r(out[i][0], out[i][1]);
      const k = `${p[0]},${p[1]}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(p);
      }
    }
  }
  return out;
}

/** Mirror points of (x, y) that are on a canvas of the given size, the point itself first. */
export function mirrorPointsIn(m: MirrorState, x: number, y: number, width: number, height: number): [number, number][] {
  return mirrorPixels(m, x, y).filter(([px, py]) => px >= 0 && py >= 0 && px < width && py < height);
}

/** A 0/1 mask together with all its mirror images (pixels landing off the canvas are dropped). */
export function mirrorMask(m: MirrorState, mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = mask.slice();
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      for (const [px, py] of mirrorPixels(m, x, y)) if (px >= 0 && py >= 0 && px < width && py < height) out[py * width + px] = 1;
    }
  return out;
}

export function centerAxes(m: MirrorState, width: number, height: number): void {
  m.ax2 = width;
  m.ay2 = height;
}
