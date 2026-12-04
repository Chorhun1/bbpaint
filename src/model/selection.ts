// Pixel selection (SPEC 4.5): a 0/1 mask the size of the canvas plus its bounding box.
import { TileGrid, type Rect } from './tiles';
import { ellipseOutline, fillRows, polygonFill, type Box, type Pt } from '../tools/raster';

export type SelMode = 'replace' | 'add' | 'subtract' | 'intersect';

export class Selection {
  constructor(
    public width: number,
    public height: number,
    public mask: Uint8Array = new Uint8Array(width * height),
    public bounds: Rect | null = null
  ) {}

  has(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height && this.mask[y * this.width + x] === 1;
  }

  clone(): Selection {
    return new Selection(this.width, this.height, this.mask.slice(), this.bounds ? { ...this.bounds } : null);
  }

  isEmpty(): boolean {
    return !this.bounds;
  }

  recomputeBounds(): this {
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    const W = this.width;
    for (let y = 0; y < this.height; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        if (this.mask[row + x]) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          y1 = y;
        }
      }
    }
    this.bounds = x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    return this;
  }

  /** Mask moved by (dx, dy); pixels pushed off the canvas are dropped. */
  translated(dx: number, dy: number): Selection {
    const s = new Selection(this.width, this.height);
    const b = this.bounds;
    if (!b) return s;
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        if (!this.mask[y * this.width + x]) continue;
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < this.width && ny < this.height) s.mask[ny * this.width + nx] = 1;
      }
    }
    return s.recomputeBounds();
  }

  inverted(): Selection {
    const s = new Selection(this.width, this.height);
    for (let i = 0; i < s.mask.length; i++) s.mask[i] = this.mask[i] ? 0 : 1;
    return s.recomputeBounds();
  }

  /** Border edges for the marching-ants outline, merged into long runs. Doc pixel units. */
  outline(): [number, number, number, number][] {
    const out: [number, number, number, number][] = [];
    const b = this.bounds;
    if (!b) return out;
    const W = this.width, H = this.height, m = this.mask;
    const at = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && m[y * W + x] === 1;
    // horizontal edges (between row y-1 and y)
    for (let y = b.y; y <= b.y + b.h; y++) {
      let run = -1;
      for (let x = b.x; x <= b.x + b.w; x++) {
        const edge = x < b.x + b.w && at(x, y) !== at(x, y - 1);
        if (edge && run < 0) run = x;
        if (!edge && run >= 0) {
          out.push([run, y, x, y]);
          run = -1;
        }
      }
    }
    // vertical edges (between column x-1 and x)
    for (let x = b.x; x <= b.x + b.w; x++) {
      let run = -1;
      for (let y = b.y; y <= b.y + b.h; y++) {
        const edge = y < b.y + b.h && at(x, y) !== at(x - 1, y);
        if (edge && run < 0) run = y;
        if (!edge && run >= 0) {
          out.push([x, run, x, y]);
          run = -1;
        }
      }
    }
    return out;
  }
}

export function selectAll(width: number, height: number): Selection {
  const s = new Selection(width, height);
  s.mask.fill(1);
  s.bounds = { x: 0, y: 0, w: width, h: height };
  return s;
}

function plotter(s: Selection) {
  return (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < s.width && y < s.height) s.mask[y * s.width + x] = 1;
  };
}

export function rectShape(width: number, height: number, b: Box): Selection {
  const s = new Selection(width, height);
  const plot = plotter(s);
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) plot(x, y);
  return s.recomputeBounds();
}

export function ellipseShape(width: number, height: number, b: Box): Selection {
  const s = new Selection(width, height);
  const ring: Pt[] = [];
  ellipseOutline(b.x0, b.y0, b.x1, b.y1, (x, y) => ring.push({ x, y }));
  fillRows(ring, plotter(s));
  return s.recomputeBounds();
}

export function polygonShape(width: number, height: number, pts: Pt[]): Selection {
  const s = new Selection(width, height);
  if (pts.length >= 3) polygonFill(pts, plotter(s));
  else for (const p of pts) plotter(s)(p.x, p.y);
  return s.recomputeBounds();
}

/** Magic wand: same colour (alpha included) within the tolerance, connected or everywhere. */
export function wandShape(grid: TileGrid, x: number, y: number, tolerance: number, contiguous: boolean): Selection {
  const W = grid.width, H = grid.height;
  const s = new Selection(W, H);
  if (!grid.inBounds(x, y)) return s;
  const t = grid.read(x, y, [0, 0, 0, 0]);
  const px = [0, 0, 0, 0];
  const match = (cx: number, cy: number) => {
    grid.read(cx, cy, px);
    if (px[3] === 0 && t[3] === 0) return true;
    return (
      Math.abs(px[0] - t[0]) <= tolerance &&
      Math.abs(px[1] - t[1]) <= tolerance &&
      Math.abs(px[2] - t[2]) <= tolerance &&
      Math.abs(px[3] - t[3]) <= tolerance
    );
  };
  if (!contiguous) {
    for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) if (match(cx, cy)) s.mask[cy * W + cx] = 1;
    return s.recomputeBounds();
  }
  const stack = [x, y];
  while (stack.length) {
    const cy = stack.pop()!, cx = stack.pop()!;
    if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
    const i = cy * W + cx;
    if (s.mask[i] || !match(cx, cy)) continue;
    s.mask[i] = 1;
    stack.push(cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1);
  }
  return s.recomputeBounds();
}

/** Combines a new shape with the current selection. Returns null when nothing is selected. */
export function combine(base: Selection | null, shape: Selection, mode: SelMode): Selection | null {
  let out: Selection;
  if (mode === 'replace' || !base) {
    if (mode === 'subtract' || mode === 'intersect') return base ? base.clone() : null;
    out = shape.clone();
  } else {
    out = base.clone();
    const a = out.mask, b = shape.mask;
    for (let i = 0; i < a.length; i++) {
      if (mode === 'add') a[i] = a[i] | b[i];
      else if (mode === 'subtract') a[i] = a[i] & (b[i] ^ 1);
      else a[i] = a[i] & b[i];
    }
    out.recomputeBounds();
  }
  return out.isEmpty() ? null : out;
}
