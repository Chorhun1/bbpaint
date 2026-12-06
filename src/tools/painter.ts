// Writes pixels for one stroke or one shape. Every pixel is recomputed from its value before
// the stroke, so overlapping dabs of a soft brush do not build up (coverage keeps the maximum).
import { TILE, TileGrid, type Rect } from '../model/tiles';
import type { Transaction } from '../model/history';
import { oklchToRgb, rgbToOklch, type RGBA } from '../model/color';
import { mirrorPixels, type MirrorState } from './mirror';
import type { Selection } from '../model/selection';

export type PaintMode = 'paint' | 'erase';

/** How a colour is put on the pixels (like Aseprite's inks).
 *  simple: opaque colours replace, a transparent colour erases, others blend over;
 *  alpha: always blends over; copy: writes the colour and its alpha as they are;
 *  lockAlpha: only recolours existing pixels and keeps their alpha;
 *  behind: paints only under existing pixels; shading: steps along the palette. */
export type Ink = 'simple' | 'alpha' | 'copy' | 'lockAlpha' | 'behind' | 'shading';
export const INKS: Ink[] = ['simple', 'alpha', 'copy', 'lockAlpha', 'behind', 'shading'];

/** Shading ink and tool: each pixel moves one step along the palette (dir +1 or -1). */
export type ShadeOpts = {
  /** 'palette': step along the palette; 'light': any colour gets lighter / darker;
   *  'auto': the palette when the colour is in it, otherwise lighter / darker */
  mode: 'auto' | 'palette' | 'light';
  /** lightness change per step, percent */
  step: number;
  /** hue turn per step in degrees: darker goes toward blue, lighter toward yellow */
  hue: number;
};
export const DEFAULT_SHADE: ShadeOpts = { mode: 'auto', step: 8, hue: 8 };

/** Turns `h` by up to `deg` degrees toward `target` (the short way round). */
function turnHue(h: number, target: number, deg: number): number {
  const d = ((target - h + 540) % 360) - 180;
  return (h + Math.sign(d) * Math.min(Math.abs(d), deg) + 360) % 360;
}

/** One shading step for any colour: darker (dir > 0) or lighter, with a small hue shift. */
export function shadeColor(o: ArrayLike<number>, dir: number, opts: ShadeOpts = DEFAULT_SHADE): [number, number, number] {
  const lch = rgbToOklch(o[0], o[1], o[2]);
  const darker = dir > 0;
  const L = Math.max(0, Math.min(1, lch.L + (darker ? -1 : 1) * (opts.step / 100)));
  let h = lch.h, C = lch.C;
  if (C > 0.01 && opts.hue) h = turnHue(h, darker ? 265 : 85, opts.hue);
  // the ends lose colour, so near black and white stay clean
  if (L > 0.92 || L < 0.12) C *= 0.7;
  return oklchToRgb({ L, C, h });
}

/** Pixel map for shading: a palette step, or a lightness step for any colour. */
export function shadingMap(palette: RGBA[], dir: number, opts: ShadeOpts = DEFAULT_SHADE): (orig: number[], out: number[]) => boolean {
  const keys = palette.map((c) => c.join(','));
  return (o, out) => {
    if (!o[3]) return false;
    if (opts.mode !== 'light') {
      const i = keys.indexOf(`${o[0]},${o[1]},${o[2]},${o[3]}`);
      const c = i >= 0 ? palette[i + dir] : undefined;
      if (c) {
        out[0] = c[0];
        out[1] = c[1];
        out[2] = c[2];
        out[3] = c[3];
        return true;
      }
      if (opts.mode === 'palette') return false;
    }
    const [r, g, b] = shadeColor(o, dir, opts);
    if (r === o[0] && g === o[1] && b === o[2]) return false;
    out[0] = r;
    out[1] = g;
    out[2] = b;
    out[3] = o[3];
    return true;
  };
}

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
  ink: Ink = 'simple';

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

  /** Changes the colour for the next dabs (pen dynamics). */
  setColor(c: RGBA): void {
    this.color = c;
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
    const lock = this.alphaLock || (this.mode === 'paint' && this.ink === 'lockAlpha');
    if (lock && o[3] === 0) return;
    if (this.mode === 'paint' && this.ink === 'behind' && o[3] === 255) return;
    this.cov.set(idx, coverage);
    const r = this.res;
    const c0 = this.color;
    if (this.map) {
      if (!this.map(o, r)) return;
    } else if (this.mode === 'erase' || (this.ink === 'simple' && c0[3] === 0)) {
      r[0] = o[0];
      r[1] = o[1];
      r[2] = o[2];
      r[3] = Math.round(o[3] * (1 - coverage));
    } else if (this.ink === 'copy') {
      // the colour's own alpha is written; soft brush edges fade from the old pixel to it
      for (let k = 0; k < 4; k++) r[k] = Math.round(o[k] + (c0[k] - o[k]) * coverage);
    } else if (this.ink === 'behind') {
      // the old pixel stays on top of the new colour
      const sa = o[3] / 255, da = (c0[3] / 255) * coverage;
      const oa = sa + da * (1 - sa);
      for (let k = 0; k < 3; k++) r[k] = oa > 0 ? Math.round((o[k] * sa + c0[k] * da * (1 - sa)) / oa) : 0;
      r[3] = Math.round(oa * 255);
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
      if (lock) r[3] = o[3];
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
    // custom brushes with their own colours use alpha blending so the stamp looks like itself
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
