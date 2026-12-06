// Floating pixels, like Pixelorama: pasted pixels, or selected pixels once they are moved, turned,
// stretched or flipped, hover above the layer until they are placed (Enter, another selection,
// another tool, any other edit) or dropped (Esc). Every change redraws from the original pixels,
// so the picture underneath is never cut into while they are moved around, and repeated turns
// or stretches do not wear the pixels down.
import type { TileGrid, Rect } from '../model/tiles';
import type { Transaction } from '../model/history';
import { Selection } from '../model/selection';
import { clearArea, flipImage, stamp } from '../model/pixels';
import { rotateImageAt, rotationCentre, rotspriteSource } from '../model/effects';
import type { Image } from '../io/png';

export type Placed = Image & { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

/** Nearest-neighbour stretch (keeps pixel art crisp). */
export function stretch(img: Image, w: number, h: number): Image {
  if (img.width === w && img.height === h) return img;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / w));
      const si = (sy * img.width + sx) * 4;
      out.set(img.data.subarray(si, si + 4), (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data: out };
}

/** The selected area as a picture: opaque where selected (cropped to the selection's box). */
export function maskImage(sel: Selection): Placed | null {
  const b = sel.bounds;
  if (!b) return null;
  const data = new Uint8ClampedArray(b.w * b.h * 4);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (sel.mask[(b.y + y) * sel.width + b.x + x]) data[(y * b.w + x) * 4 + 3] = 255;
  return { x: b.x, y: b.y, width: b.w, height: b.h, data };
}

/** A selection from a placed mask picture (parts off the canvas are dropped). */
export function selectionFrom(m: Placed, W: number, H: number): Selection {
  const s = new Selection(W, H);
  for (let y = 0; y < m.height; y++) {
    const Y = m.y + y;
    if (Y < 0 || Y >= H) continue;
    for (let x = 0; x < m.width; x++) {
      const X = m.x + x;
      if (X >= 0 && X < W && m.data[(y * m.width + x) * 4 + 3]) s.mask[Y * W + X] = 1;
    }
  }
  return s.recomputeBounds();
}

/** Pictures up to this many pixels always turn with the smooth pixel-art rotation; bigger ones
 * preview with plain pixels and get the smooth one when placed. */
const SMOOTH_LIMIT = 160 * 160;

export class Floating {
  box: Box;
  angle = 0;
  flipH = false;
  flipV = false;
  private sources = new Map<string, Image>();

  constructor(
    readonly label: string,
    readonly grids: TileGrid[],
    private imgs: (Placed | null)[],
    private mask: Placed,
    /** area cleared under the pixels when they were lifted (null for a paste) */
    readonly lift: Selection | null,
    /** selection before, for undo */
    readonly before: Selection | null,
    readonly tx: Transaction,
    readonly owner: object
  ) {
    this.box = { x: mask.x, y: mask.y, w: mask.width, h: mask.height };
  }

  /** Nothing to keep: lifted but never moved, turned, stretched or flipped. */
  get unchanged(): boolean {
    const m = this.mask;
    return !!this.lift && !this.angle && !this.flipH && !this.flipV && this.box.x === m.x && this.box.y === m.y && this.box.w === m.width && this.box.h === m.height;
  }

  private transform(img: Placed, key: string | null, smooth: boolean): Placed {
    let im: Image = img;
    if (this.flipH) im = flipImage(im, 'h');
    if (this.flipV) im = flipImage(im, 'v');
    im = stretch(im, this.box.w, this.box.h);
    let out: Placed = { ...im, x: this.box.x, y: this.box.y };
    if (this.angle) {
      const [cx, cy] = rotationCentre(this.box);
      if (smooth && key !== null) {
        const k = `${key}|${this.flipH}|${this.flipV}|${this.box.w}x${this.box.h}`;
        let src = this.sources.get(k);
        if (!src) {
          src = rotspriteSource(out);
          this.sources.set(k, src);
        }
        out = rotateImageAt(out, this.angle, cx, cy, src, 8);
      } else out = rotateImageAt(out, this.angle, cx, cy);
    }
    return out;
  }

  /** Redraws the layers and returns the selection that now goes around the pixels. */
  apply(markDirty: (g: TileGrid, r: Rect) => void, W: number, H: number, final = false): Selection {
    this.tx.revert(markDirty);
    const smooth = final || this.box.w * this.box.h <= SMOOTH_LIMIT;
    const full = { x: 0, y: 0, w: W, h: H };
    this.grids.forEach((g, i) => {
      if (this.lift) clearArea(g, this.tx, this.lift);
      const img = this.imgs[i];
      if (img) {
        const r = this.transform(img, String(i), smooth);
        stamp(g, this.tx, r, r.x, r.y);
      }
      markDirty(g, full);
    });
    return selectionFrom(this.transform(this.mask, null, false), W, H);
  }

  /** Makes the current turn and flips part of the pixels (so the box handles fit them again). */
  bake(): void {
    if (!this.angle && !this.flipH && !this.flipV) return;
    this.imgs = this.imgs.map((im, i) => (im ? this.transform(im, String(i), true) : null));
    this.mask = this.transform(this.mask, null, false);
    this.angle = 0;
    this.flipH = this.flipV = false;
    this.box = { x: this.mask.x, y: this.mask.y, w: this.mask.width, h: this.mask.height };
    this.sources.clear();
  }
}
