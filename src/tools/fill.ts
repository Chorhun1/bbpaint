// Paint bucket (SPEC 4.3): click fills the connected area of the same colour (alpha included);
// Ctrl+click replaces every pixel with exactly the same RGBA on the layer.
import { TILE, TileGrid, type Rect } from '../model/tiles';
import type { Transaction } from '../model/history';
import type { RGBA } from '../model/color';
import type { Selection } from '../model/selection';

function matches(a: ArrayLike<number>, b: ArrayLike<number>, tol: number): boolean {
  if (a[3] === 0 && b[3] === 0) return true; // every fully transparent pixel counts as the same
  return (
    Math.abs(a[0] - b[0]) <= tol &&
    Math.abs(a[1] - b[1]) <= tol &&
    Math.abs(a[2] - b[2]) <= tol &&
    Math.abs(a[3] - b[3]) <= tol
  );
}

function sameAsFill(a: ArrayLike<number>, c: RGBA): boolean {
  return a[0] === c[0] && a[1] === c[1] && a[2] === c[2] && a[3] === c[3];
}

export function floodFill(grid: TileGrid, tx: Transaction, x: number, y: number, color: RGBA, tolerance = 0, clip: Selection | null = null): Rect | null {
  if (!grid.inBounds(x, y)) return null;
  if (clip && !clip.has(x, y)) return null;
  const target = grid.read(x, y, [0, 0, 0, 0]) as RGBA;
  if (sameAsFill(target, color) && tolerance === 0) return null;
  const W = grid.width, H = grid.height;
  const seen = new Uint8Array(W * H);
  const px = [0, 0, 0, 0] as RGBA;
  const stack: number[] = [x, y];
  let minX = x, minY = y, maxX = x, maxY = y;
  const ok = (cx: number, cy: number) => {
    if (seen[cy * W + cx]) return false;
    if (clip && !clip.mask[cy * W + cx]) return false;
    grid.read(cx, cy, px);
    return matches(px, target, tolerance);
  };
  while (stack.length) {
    const sy = stack.pop()!, sx = stack.pop()!;
    if (!ok(sx, sy)) continue;
    // scan left and right on this row
    let l = sx, r = sx;
    while (l > 0 && ok(l - 1, sy)) l--;
    while (r < W - 1 && ok(r + 1, sy)) r++;
    for (let cx = l; cx <= r; cx++) {
      seen[sy * W + cx] = 1;
      tx.touchPixel(grid, cx, sy);
      grid.write(cx, sy, color);
      if (sy > 0 && !seen[(sy - 1) * W + cx]) stack.push(cx, sy - 1);
      if (sy < H - 1 && !seen[(sy + 1) * W + cx]) stack.push(cx, sy + 1);
    }
    minX = Math.min(minX, l);
    maxX = Math.max(maxX, r);
    minY = Math.min(minY, sy);
    maxY = Math.max(maxY, sy);
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Ctrl+click: every pixel with exactly the clicked RGBA becomes the new colour. */
export function replaceExact(grid: TileGrid, tx: Transaction, x: number, y: number, color: RGBA, clip: Selection | null = null): Rect | null {
  if (!grid.inBounds(x, y)) return null;
  return replaceColor(grid, tx, grid.read(x, y, [0, 0, 0, 0]) as RGBA, color, clip);
}

/** Every pixel with exactly `target` becomes `color` (used for one layer or many). */
export function replaceColor(grid: TileGrid, tx: Transaction, target: RGBA, color: RGBA, clip: Selection | null = null): Rect | null {
  if (sameAsFill(target, color)) return null;
  const transparentTarget = target[3] === 0;
  let dirty: Rect | null = null;
  const touch = (r: Rect) => {
    if (!dirty) dirty = { ...r };
    else {
      const x0 = Math.min(dirty.x, r.x), y0 = Math.min(dirty.y, r.y);
      dirty = { x: x0, y: y0, w: Math.max(dirty.x + dirty.w, r.x + r.w) - x0, h: Math.max(dirty.y + dirty.h, r.y + r.h) - y0 };
    }
  };
  for (let ty = 0; ty < grid.tilesY; ty++) {
    for (let tx2 = 0; tx2 < grid.tilesX; tx2++) {
      const tile = grid.getTile(tx2, ty);
      if (!tile && !transparentTarget) continue;
      const x0 = tx2 * TILE, y0 = ty * TILE;
      const x1 = Math.min(grid.width, x0 + TILE), y1 = Math.min(grid.height, y0 + TILE);
      let changed = false;
      for (let py = y0; py < y1; py++) {
        for (let px2 = x0; px2 < x1; px2++) {
          const i = TileGrid.offset(px2, py);
          const a = tile ? tile[i + 3] : 0;
          const hit = transparentTarget
            ? a === 0
            : tile![i] === target[0] && tile![i + 1] === target[1] && tile![i + 2] === target[2] && a === target[3];
          if (!hit) continue;
          if (clip && !clip.mask[py * grid.width + px2]) continue;
          if (!changed) {
            tx.touch(grid, tx2, ty);
            changed = true;
          }
          grid.write(px2, py, color);
        }
      }
      if (changed) touch({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  }
  return dirty;
}
