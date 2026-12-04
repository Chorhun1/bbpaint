// A cel's pixels, split into 64x64 tiles (ARCHITECTURE 3). Empty tiles are not stored.
import type { RGBA } from './color';

export const TILE = 64;
export const tileKey = (tx: number, ty: number): string => `${tx},${ty}`;

export type Rect = { x: number; y: number; w: number; h: number };

export class TileGrid {
  readonly tiles = new Map<string, Uint8ClampedArray>();
  constructor(
    public width: number,
    public height: number
  ) {}

  get tilesX(): number {
    return Math.ceil(this.width / TILE);
  }
  get tilesY(): number {
    return Math.ceil(this.height / TILE);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Index of pixel (x, y) inside its tile array. */
  static offset(x: number, y: number): number {
    return (((y % TILE) * TILE + (x % TILE)) << 2) >>> 0;
  }

  getTile(tx: number, ty: number): Uint8ClampedArray | undefined {
    return this.tiles.get(tileKey(tx, ty));
  }

  ensureTile(tx: number, ty: number): Uint8ClampedArray {
    const k = tileKey(tx, ty);
    let t = this.tiles.get(k);
    if (!t) {
      t = new Uint8ClampedArray(TILE * TILE * 4);
      this.tiles.set(k, t);
    }
    return t;
  }

  /** Writes the pixel into `out` (transparent when outside or unset). */
  read<T extends number[] | Uint8ClampedArray = RGBA>(x: number, y: number, out: T = [0, 0, 0, 0] as unknown as T): T {
    if (!this.inBounds(x, y)) {
      out[0] = out[1] = out[2] = out[3] = 0;
      return out;
    }
    const t = this.tiles.get(tileKey((x / TILE) | 0, (y / TILE) | 0));
    if (!t) {
      out[0] = out[1] = out[2] = out[3] = 0;
      return out;
    }
    const i = TileGrid.offset(x, y);
    out[0] = t[i];
    out[1] = t[i + 1];
    out[2] = t[i + 2];
    out[3] = t[i + 3];
    return out;
  }

  write(x: number, y: number, c: ArrayLike<number>): void {
    if (!this.inBounds(x, y)) return;
    const t = this.ensureTile((x / TILE) | 0, (y / TILE) | 0);
    const i = TileGrid.offset(x, y);
    t[i] = c[0];
    t[i + 1] = c[1];
    t[i + 2] = c[2];
    t[i + 3] = c[3];
  }

  /** Copies a rectangle into a contiguous RGBA buffer (for GPU upload and export). */
  readRect(r: Rect, out = new Uint8ClampedArray(r.w * r.h * 4)): Uint8ClampedArray {
    out.fill(0);
    const tx0 = (r.x / TILE) | 0, ty0 = (r.y / TILE) | 0;
    const tx1 = ((r.x + r.w - 1) / TILE) | 0, ty1 = ((r.y + r.h - 1) / TILE) | 0;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = this.getTile(tx, ty);
        if (!t) continue;
        const x0 = Math.max(r.x, tx * TILE), x1 = Math.min(r.x + r.w, (tx + 1) * TILE);
        const y0 = Math.max(r.y, ty * TILE), y1 = Math.min(r.y + r.h, (ty + 1) * TILE);
        const len = (x1 - x0) * 4;
        for (let y = y0; y < y1; y++) {
          const src = TileGrid.offset(x0, y);
          const dst = ((y - r.y) * r.w + (x0 - r.x)) * 4;
          out.set(t.subarray(src, src + len), dst);
        }
      }
    }
    return out;
  }

  clone(): TileGrid {
    const g = new TileGrid(this.width, this.height);
    for (const [k, t] of this.tiles) g.tiles.set(k, t.slice());
    return g;
  }

  /** True when no stored tile has a visible pixel. */
  isBlank(): boolean {
    for (const t of this.tiles.values()) for (let i = 3; i < t.length; i += 4) if (t[i]) return false;
    return true;
  }

  /** Bytes held by stored tiles. */
  byteSize(): number {
    return this.tiles.size * TILE * TILE * 4;
  }
}

export function unionRect(a: Rect | null, b: Rect): Rect {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export function clipRect(r: Rect, width: number, height: number): Rect | null {
  const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
  const x1 = Math.min(width, r.x + r.w), y1 = Math.min(height, r.y + r.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
