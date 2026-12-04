// Whole-image pixel operations: copy out, clear, stamp, flip, rotate, canvas and image resize.
import { TILE, TileGrid, type Rect } from './tiles';
import type { Transaction } from './history';
import type { Selection } from './selection';
import type { Image } from '../io/png';

/** Copies the selected pixels (or the whole layer) into a tight buffer. */
export function extract(grid: TileGrid, sel: Selection | null): (Image & { x: number; y: number }) | null {
  const b: Rect = sel?.bounds ?? { x: 0, y: 0, w: grid.width, h: grid.height };
  const data = grid.readRect(b);
  if (sel) {
    for (let y = 0; y < b.h; y++)
      for (let x = 0; x < b.w; x++) if (!sel.mask[(b.y + y) * sel.width + b.x + x]) data.fill(0, (y * b.w + x) * 4, (y * b.w + x) * 4 + 4);
  }
  return { x: b.x, y: b.y, width: b.w, height: b.h, data };
}

/** Clears the selected pixels (or the whole layer). Returns the changed rectangle. */
export function clearArea(grid: TileGrid, tx: Transaction, sel: Selection | null): Rect | null {
  const b = sel?.bounds ?? { x: 0, y: 0, w: grid.width, h: grid.height };
  const zero = [0, 0, 0, 0];
  let any = false;
  for (let y = b.y; y < b.y + b.h; y++) {
    for (let x = b.x; x < b.x + b.w; x++) {
      if (sel && !sel.mask[y * grid.width + x]) continue;
      const t = grid.getTile((x / TILE) | 0, (y / TILE) | 0);
      if (!t || !t[TileGrid.offset(x, y) + 3]) continue;
      tx.touchPixel(grid, x, y);
      grid.write(x, y, zero);
      any = true;
    }
  }
  return any ? b : null;
}

/** Puts a buffer onto the grid at (dx, dy), blending over what is there. */
export function stamp(grid: TileGrid, tx: Transaction, img: Image, dx: number, dy: number): Rect | null {
  const px = [0, 0, 0, 0];
  const r = [0, 0, 0, 0];
  let any = false;
  for (let y = 0; y < img.height; y++) {
    const gy = y + dy;
    if (gy < 0 || gy >= grid.height) continue;
    for (let x = 0; x < img.width; x++) {
      const gx = x + dx;
      if (gx < 0 || gx >= grid.width) continue;
      const i = (y * img.width + x) * 4;
      const sa = img.data[i + 3];
      if (!sa) continue;
      tx.touchPixel(grid, gx, gy);
      if (sa === 255) {
        grid.write(gx, gy, img.data.subarray(i, i + 4));
      } else {
        grid.read(gx, gy, px);
        const a = sa / 255, da = px[3] / 255;
        const oa = a + da * (1 - a);
        for (let k = 0; k < 3; k++) r[k] = Math.round((img.data[i + k] * a + px[k] * da * (1 - a)) / oa);
        r[3] = Math.round(oa * 255);
        grid.write(gx, gy, r);
      }
      any = true;
    }
  }
  return any ? { x: dx, y: dy, w: img.width, h: img.height } : null;
}

export function flipImage(img: Image, axis: 'h' | 'v'): Image {
  const { width: W, height: H, data } = img;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sx = axis === 'h' ? W - 1 - x : x, sy = axis === 'v' ? H - 1 - y : y;
      out.set(data.subarray((sy * W + sx) * 4, (sy * W + sx) * 4 + 4), (y * W + x) * 4);
    }
  return { width: W, height: H, data: out };
}

/** Rotates by 90 degrees clockwise (cw) or counter-clockwise. */
export function rotateImage(img: Image, dir: 'cw' | 'ccw' | '180'): Image {
  const { width: W, height: H, data } = img;
  if (dir === '180') return flipImage(flipImage(img, 'h'), 'v');
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const nx = dir === 'cw' ? H - 1 - y : y;
      const ny = dir === 'cw' ? x : W - 1 - x;
      out.set(data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4), (ny * H + nx) * 4);
    }
  return { width: H, height: W, data: out };
}

export function gridToImage(grid: TileGrid): Image {
  return { width: grid.width, height: grid.height, data: grid.readRect({ x: 0, y: 0, w: grid.width, h: grid.height }) };
}

export function imageToGrid(img: Image): TileGrid {
  const g = new TileGrid(img.width, img.height);
  for (let ty = 0; ty < g.tilesY; ty++) {
    for (let tx = 0; tx < g.tilesX; tx++) {
      let tile: Uint8ClampedArray | null = null;
      const x0 = tx * TILE, y0 = ty * TILE;
      const x1 = Math.min(img.width, x0 + TILE), y1 = Math.min(img.height, y0 + TILE);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * img.width + x) * 4;
          if (!img.data[i + 3]) continue;
          tile ??= g.ensureTile(tx, ty);
          tile.set(img.data.subarray(i, i + 4), TileGrid.offset(x, y));
        }
      }
    }
  }
  return g;
}

/** Canvas size: the image keeps its pixels and moves by (offX, offY); new space is transparent. */
export function resizeCanvasGrid(grid: TileGrid, W: number, H: number, offX: number, offY: number): TileGrid {
  const src = gridToImage(grid);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < src.height; y++) {
    const ny = y + offY;
    if (ny < 0 || ny >= H) continue;
    for (let x = 0; x < src.width; x++) {
      const nx = x + offX;
      if (nx < 0 || nx >= W) continue;
      out.set(src.data.subarray((y * src.width + x) * 4, (y * src.width + x) * 4 + 4), (ny * W + nx) * 4);
    }
  }
  return imageToGrid({ width: W, height: H, data: out });
}

/** Box around every non-transparent pixel (for trimmed export). */
export function opaqueBounds(img: Image): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.data[(y * img.width + x) * 4 + 3]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function cropImage(img: Image, r: Rect): Image {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) out.set(img.data.subarray(((r.y + y) * img.width + r.x) * 4, ((r.y + y) * img.width + r.x + r.w) * 4), y * r.w * 4);
  return { width: r.w, height: r.h, data: out };
}
