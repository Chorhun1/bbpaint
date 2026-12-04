// Writes pixels for one stroke or one shape. Every pixel is recomputed from its value before
// the stroke, so overlapping dabs of a soft brush do not build up (coverage keeps the maximum).
import { TILE, TileGrid, type Rect } from '../model/tiles';
import type { Transaction } from '../model/history';
import type { RGBA } from '../model/color';
import { mirrorPixels, type MirrorState } from './mirror';
import type { Selection } from '../model/selection';

export type PaintMode = 'paint' | 'erase';

export type BrushShape = 'square' | 'circle' | 'custom';
/** hardness 0..1. A custom brush is a small picture (customId) used as the stamp. */
export type Brush = { shape: BrushShape; size: number; hardness: number; customId?: string; keepColors?: boolean };

/** Custom brush pictures by id (RGBA straight alpha). Filled from settings. */
export type Stamp = { id: string; name: string; w: number; h: number; data: Uint8ClampedArray };
export const stamps = new Map<string, Stamp>();

export type Footprint = { dx: number; dy: number; cov: number; c?: [number, number, number, number] }[];

const footprintCache = new Map<string, Footprint>();

/** Pixels covered by a brush centred on a point. Odd sizes centre exactly; even sizes lean up-left. */
export function footprint(b: Brush): Footprint {
  if (b.shape === 'custom') {
    const st = b.customId ? stamps.get(b.customId) : undefined;
    if (st) {
      const key = `custom:${st.id}:${st.w}x${st.h}`;
      const hit = footprintCache.get(key);
      if (hit) return hit;
      const out: Footprint = [];
      const ox = Math.floor((st.w - 1) / 2), oy = Math.floor((st.h - 1) / 2);
      for (let y = 0; y < st.h; y++)
        for (let x = 0; x < st.w; x++) {
          const i = (y * st.w + x) * 4;
          const a = st.data[i + 3];
          if (a) out.push({ dx: x - ox, dy: y - oy, cov: a / 255, c: [st.data[i], st.data[i + 1], st.data[i + 2], 255] });
        }
      footprintCache.set(key, out);
      return out;
    }
    b = { ...b, shape: 'square' };
  }
  const key = `${b.shape}:${b.size}:${b.hardness}`;
  const hit = footprintCache.get(key);
  if (hit) return hit;
  const s = Math.max(1, Math.round(b.size));
  const off = Math.floor((s - 1) / 2);
  const c = (s - 1) / 2;
  const out: Footprint = [];
  const r = s / 2;
  for (let j = 0; j < s; j++) {
    for (let i = 0; i < s; i++) {
      let d: number;
      if (b.shape === 'circle') {
        const dx = i - c, dy = j - c;
        const lim = s <= 2 ? r : r - 0.25;
        if (dx * dx + dy * dy > lim * lim) continue;
        d = Math.sqrt(dx * dx + dy * dy) / Math.max(r, 0.5);
      } else {
        d = Math.max(Math.abs(i - c), Math.abs(j - c)) / Math.max(r, 0.5);
      }
      let cov = 1;
      if (b.hardness < 1 && s > 2) {
        const core = b.hardness;
        cov = d <= core ? 1 : Math.max(0.05, 1 - (d - core) / Math.max(1e-6, 1 - core));
      }
      out.push({ dx: i - off, dy: j - off, cov });
    }
  }
  footprintCache.set(key, out);
  return out;
}

export class Painter {
  private cov = new Map<number, number>();
  dirty: Rect | null = null;

  constructor(
    private grid: TileGrid,
    private tx: Transaction,
    private color: RGBA,
    private mode: PaintMode,
    private alphaLock: boolean,
    private mirror: MirrorState | null,
    private clip: Selection | null = null,
    private wrap = false
  ) {}

  private original(x: number, y: number, out: number[]): void {
    const key = `${(x / TILE) | 0},${(y / TILE) | 0}`;
    const before = this.tx.beforeTile(this.grid, key);
    const src = before === undefined ? this.grid.tiles.get(key) : before;
    if (!src) {
      out[0] = out[1] = out[2] = out[3] = 0;
      return;
    }
    const i = TileGrid.offset(x, y);
    out[0] = src[i];
    out[1] = src[i + 1];
    out[2] = src[i + 2];
    out[3] = src[i + 3];
  }

  private markDirty(x: number, y: number) {
    const d = this.dirty;
    if (!d) this.dirty = { x, y, w: 1, h: 1 };
    else {
      const x0 = Math.min(d.x, x), y0 = Math.min(d.y, y);
      const x1 = Math.max(d.x + d.w, x + 1), y1 = Math.max(d.y + d.h, y + 1);
      this.dirty = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
  }

  /** Colour mapping instead of painting (shading): return false to leave the pixel alone. */
  map: ((orig: number[], out: number[]) => boolean) | null = null;

  /** Paints one pixel with its own colour (custom brushes that keep their colours). */
  plotColor(x: number, y: number, c: RGBA, coverage = 1): void {
    const keep = this.color;
    this.color = c;
    this.plot(x, y, coverage);
    this.color = keep;
  }

  /** Paints one pixel (and its mirror images) with the given coverage 0..1. */
  plot(x: number, y: number, coverage = 1): void {
    const pts = this.mirror ? mirrorPixels(this.mirror, x, y) : [[x, y] as [number, number]];
    for (const [px, py] of pts) this.plotOne(px, py, coverage);
  }

  private readonly o = [0, 0, 0, 0];
  private readonly res = [0, 0, 0, 0];

  private plotOne(x: number, y: number, coverage: number): void {
    const g = this.grid;
    if (this.wrap) {
      x = ((x % g.width) + g.width) % g.width;
      y = ((y % g.height) + g.height) % g.height;
    }
    if (!g.inBounds(x, y)) return;
    const idx = y * g.width + x;
    if (this.clip && !this.clip.mask[idx]) return;
    const prev = this.cov.get(idx) ?? 0;
    if (coverage <= prev) return;
    this.tx.touchPixel(g, x, y);
    const o = this.o;
    this.original(x, y, o);
    if (this.alphaLock && o[3] === 0) return;
    this.cov.set(idx, coverage);
    const r = this.res;
    if (this.map) {
      if (!this.map(o, r)) return;
    } else if (this.mode === 'erase') {
      r[0] = o[0];
      r[1] = o[1];
      r[2] = o[2];
      r[3] = Math.round(o[3] * (1 - coverage));
    } else {
      const c = this.color;
      const sa = (c[3] / 255) * coverage;
      if (sa >= 1 || o[3] === 0) {
        r[0] = c[0];
        r[1] = c[1];
        r[2] = c[2];
        r[3] = Math.round(sa * 255);
      } else {
        const da = o[3] / 255;
        const oa = sa + da * (1 - sa);
        for (let k = 0; k < 3; k++) r[k] = Math.round((c[k] * sa + o[k] * da * (1 - sa)) / oa);
        r[3] = Math.round(oa * 255);
      }
      if (this.alphaLock) r[3] = o[3];
    }
    if (r[3] === 0) r[0] = r[1] = r[2] = 0;
    g.write(x, y, r);
    this.markDirty(x, y);
  }

  /** Puts a pixel (and its mirror images) back to its value before the stroke. */
  restore(x: number, y: number): void {
    const pts = this.mirror ? mirrorPixels(this.mirror, x, y) : [[x, y] as [number, number]];
    for (const [px, py] of pts) {
      if (!this.grid.inBounds(px, py)) continue;
      this.cov.delete(py * this.grid.width + px);
      this.original(px, py, this.o);
      this.grid.write(px, py, this.o);
      this.markDirty(px, py);
    }
  }

  dab(x: number, y: number, brush: Brush): void {
    const keep = brush.shape === 'custom' && brush.keepColors && this.mode === 'paint' && !this.map;
    for (const p of footprint(brush)) {
      if (keep && p.c) this.plotColor(x + p.dx, y + p.dy, p.c, p.cov);
      else this.plot(x + p.dx, y + p.dy, p.cov);
    }
  }

  takeDirty(): Rect | null {
    const d = this.dirty;
    this.dirty = null;
    return d;
  }
}
