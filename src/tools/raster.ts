// Pixel rasterisation for lines and shapes. All coordinates are integer pixels.
export type Pt = { x: number; y: number };
export type Plot = (x: number, y: number) => void;

export function line(x0: number, y0: number, x1: number, y1: number, plot: Plot): void {
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/** Ellipse inside the inclusive box (A. Zingl). */
export function ellipseOutline(x0: number, y0: number, x1: number, y1: number, plot: Plot): void {
  let a = Math.abs(x1 - x0), b = Math.abs(y1 - y0);
  let b1 = b & 1;
  let dx = 4 * (1 - a) * b * b, dy = 4 * (b1 + 1) * a * a;
  let err = dx + dy + b1 * a * a, e2;
  if (x0 > x1) {
    x0 = x1;
    x1 += a;
  }
  if (y0 > y1) y0 = y1;
  y0 += (b + 1) >> 1;
  y1 = y0 - b1;
  a *= 8 * a;
  b1 = 8 * b * b;
  do {
    plot(x1, y0);
    plot(x0, y0);
    plot(x0, y1);
    plot(x1, y1);
    e2 = 2 * err;
    if (e2 <= dy) {
      y0++;
      y1--;
      err += dy += a;
    }
    if (e2 >= dx || 2 * err > dy) {
      x0++;
      x1--;
      err += dx += b1;
    }
  } while (x0 <= x1);
  while (y0 - y1 <= b) {
    plot(x0 - 1, y0);
    plot(x1 + 1, y0++);
    plot(x0 - 1, y1);
    plot(x1 + 1, y1--);
  }
}

export type Box = { x0: number; y0: number; x1: number; y1: number }; // inclusive, x0<=x1, y0<=y1

export function rectOutline(b: Box, plot: Plot): void {
  for (let x = b.x0; x <= b.x1; x++) {
    plot(x, b.y0);
    if (b.y1 !== b.y0) plot(x, b.y1);
  }
  for (let y = b.y0 + 1; y < b.y1; y++) {
    plot(b.x0, y);
    if (b.x1 !== b.x0) plot(b.x1, y);
  }
}

export function rectFill(b: Box, plot: Plot): void {
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) plot(x, y);
}

/** Fills between the leftmost and rightmost outline pixel of every row (outline shapes are convex here). */
export function fillRows(outline: Pt[], plot: Plot): void {
  const rows = new Map<number, [number, number]>();
  for (const p of outline) {
    const r = rows.get(p.y);
    if (!r) rows.set(p.y, [p.x, p.x]);
    else {
      r[0] = Math.min(r[0], p.x);
      r[1] = Math.max(r[1], p.x);
    }
  }
  for (const [y, [a, b]] of rows) for (let x = a; x <= b; x++) plot(x, y);
}

/** Polygon or star vertices inscribed in the box, first vertex at the top. */
export function shapeVertices(b: Box, kind: 'polygon' | 'star', count: number, innerRatio = 0.45): Pt[] {
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const rx = (b.x1 - b.x0) / 2, ry = (b.y1 - b.y0) / 2;
  const n = kind === 'star' ? count * 2 : count;
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const r = kind === 'star' && i % 2 === 1 ? innerRatio : 1;
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    pts.push({ x: Math.round(cx + Math.cos(ang) * rx * r), y: Math.round(cy + Math.sin(ang) * ry * r) });
  }
  return pts;
}

export function polygonOutline(v: Pt[], plot: Plot): void {
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    line(a.x, a.y, b.x, b.y, plot);
  }
}

/** Even-odd scanline fill at pixel centres, plus the outline so edges are covered. */
export function polygonFill(v: Pt[], plot: Plot): void {
  if (v.length < 3) return;
  const ys = v.map((p) => p.y);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  for (let y = yMin; y <= yMax; y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length];
      const ay = a.y + 0.5, by = b.y + 0.5;
      if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) {
        xs.push(a.x + 0.5 + ((cy - ay) / (by - ay)) * (b.x - a.x));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.ceil(xs[i] - 0.5); x <= Math.floor(xs[i + 1] - 0.5); x++) plot(x, y);
    }
  }
  polygonOutline(v, plot);
}

export type DragMods = { shift: boolean; ctrl: boolean };

/**
 * Box from a drag (SPEC 4.3.1, 4.5): Shift keeps the ratio 1:1, Ctrl draws from the centre.
 * For lines Shift snaps to 0, 45 or 90 degrees; the returned box keeps start/end order in that case.
 */
export function dragBox(start: Pt, end: Pt, mods: DragMods, forLine = false): { a: Pt; b: Pt; box: Box } {
  let dx = end.x - start.x, dy = end.y - start.y;
  if (mods.shift) {
    if (forLine) {
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if (ax > 2 * ay) dy = 0;
      else if (ay > 2 * ax) dx = 0;
      else {
        const d = Math.max(ax, ay);
        dx = Math.sign(dx || 1) * d;
        dy = Math.sign(dy || 1) * d;
      }
    } else {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * d;
      dy = Math.sign(dy || 1) * d;
    }
  }
  let a: Pt = { ...start };
  const b: Pt = { x: start.x + dx, y: start.y + dy };
  if (mods.ctrl && !forLine) a = { x: start.x - dx, y: start.y - dy };
  return {
    a,
    b,
    box: { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }
  };
}
