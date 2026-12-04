// A freehand stroke: fills gaps between pointer samples with lines and removes
// L-shaped corner pixels when "선 다듬기" (pixel perfect) is on and the brush is 1px.
import { line, type Pt } from './raster';
import type { Brush, Painter } from './painter';

export class Stroke {
  private last: Pt | null = null;
  private placed: Pt[] = []; // recent single pixels, for pixel-perfect

  constructor(
    private painter: Painter,
    private brush: Brush,
    private pixelPerfect: boolean
  ) {}

  private get pp(): boolean {
    return this.pixelPerfect && Math.round(this.brush.size) === 1;
  }

  start(p: Pt): void {
    this.last = p;
    this.place(p);
  }

  /** Continues the stroke to p (the start point of each segment is not drawn again). */
  to(p: Pt): void {
    if (!this.last) return this.start(p);
    let first = true;
    line(this.last.x, this.last.y, p.x, p.y, (x, y) => {
      if (first) {
        first = false;
        return;
      }
      this.place({ x, y });
    });
    this.last = p;
  }

  /** Straight line from a to b (Shift). */
  lineTo(a: Pt, b: Pt): void {
    line(a.x, a.y, b.x, b.y, (x, y) => this.painter.dab(x, y, this.brush));
    this.last = b;
  }

  private place(p: Pt): void {
    if (!this.pp) {
      this.painter.dab(p.x, p.y, this.brush);
      return;
    }
    const pl = this.placed;
    const prev = pl[pl.length - 1];
    if (prev && prev.x === p.x && prev.y === p.y) return;
    this.painter.dab(p.x, p.y, this.brush);
    pl.push(p);
    if (pl.length >= 3) {
      const a = pl[pl.length - 3], b = pl[pl.length - 2], c = pl[pl.length - 1];
      const corner =
        (a.x === b.x || a.y === b.y) &&
        (c.x === b.x || c.y === b.y) &&
        Math.abs(a.x - c.x) === 1 &&
        Math.abs(a.y - c.y) === 1;
      if (corner) {
        this.painter.restore(b.x, b.y);
        pl.splice(pl.length - 2, 1);
      }
    }
    if (pl.length > 8) pl.splice(0, pl.length - 8);
  }
}
