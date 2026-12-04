// Blend modes and the CPU compositor. The GPU shader uses the same formulas, so export, merge,
// thumbnails and the eyedropper always match what is on screen.
import { TileGrid, TILE } from './tiles';
import { celOf, type Doc, type GroupNode, type LayerNode } from './doc';

export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'add', 'subtract', 'lighten', 'darken'] as const;
export type Blend = (typeof BLEND_MODES)[number];
export const blendIndex = (b: Blend): number => BLEND_MODES.indexOf(b);

/** Blend of one channel, both 0..1. */
export function blendChannel(mode: Blend, cb: number, cs: number): number {
  switch (mode) {
    case 'multiply':
      return cb * cs;
    case 'screen':
      return cb + cs - cb * cs;
    case 'overlay':
      return cb <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'add':
      return Math.min(1, cb + cs);
    case 'subtract':
      return Math.max(0, cb - cs);
    case 'lighten':
      return Math.max(cb, cs);
    case 'darken':
      return Math.min(cb, cs);
    default:
      return cs;
  }
}

/**
 * Composites a straight-alpha source pixel onto a premultiplied destination (in place).
 * dst: [r,g,b,a] premultiplied 0..1.  src: straight 0..255.
 */
export function compositePixel(dst: Float32Array, di: number, sr: number, sg: number, sb: number, sa255: number, opacity: number, mode: Blend): void {
  const as = (sa255 / 255) * opacity;
  if (as <= 0) return;
  const ab = dst[di + 3];
  const cs = [sr / 255, sg / 255, sb / 255];
  for (let k = 0; k < 3; k++) {
    const cb = ab > 0 ? dst[di + k] / ab : 0;
    const mixed = (1 - ab) * cs[k] + ab * blendChannel(mode, cb, cs[k]);
    dst[di + k] = mixed * as + dst[di + k] * (1 - as);
  }
  dst[di + 3] = as + ab * (1 - as);
}

/** Renders a group (and its children, groups isolated) into a premultiplied float buffer. */
function renderGroup(doc: Doc, g: GroupNode, W: number, H: number): Float32Array {
  const acc = new Float32Array(W * H * 4);
  for (const child of g.children) {
    if (!child.visible) continue;
    if (child.kind === 'group') {
      const inner = renderGroup(doc, child, W, H);
      for (let i = 0; i < W * H; i++) {
        const a = inner[i * 4 + 3];
        if (a <= 0) continue;
        compositePixel(acc, i * 4, (inner[i * 4] / a) * 255, (inner[i * 4 + 1] / a) * 255, (inner[i * 4 + 2] / a) * 255, a * 255, child.opacity, child.blendMode as Blend);
      }
    } else {
      const grid = celOf(doc, child).grid;
      for (const [key, tile] of grid.tiles) {
        const [tx, ty] = key.split(',').map(Number);
        const x0 = tx * TILE, y0 = ty * TILE;
        const x1 = Math.min(W, x0 + TILE), y1 = Math.min(H, y0 + TILE);
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const o = TileGrid.offset(x, y);
            const a = tile[o + 3];
            if (!a) continue;
            compositePixel(acc, (y * W + x) * 4, tile[o], tile[o + 1], tile[o + 2], a, child.opacity, child.blendMode as Blend);
          }
        }
      }
    }
  }
  return acc;
}

/** Straight-alpha RGBA of the whole visible image (export, merge visible, thumbnails). */
export function flatten(doc: Doc, root: GroupNode = doc.root): Uint8ClampedArray {
  const W = doc.width, H = doc.height;
  const acc = renderGroup(doc, root, W, H);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const a = acc[i * 4 + 3];
    if (a <= 0) continue;
    out[i * 4] = Math.round((acc[i * 4] / a) * 255);
    out[i * 4 + 1] = Math.round((acc[i * 4 + 1] / a) * 255);
    out[i * 4 + 2] = Math.round((acc[i * 4 + 2] / a) * 255);
    out[i * 4 + 3] = Math.round(a * 255);
  }
  return out;
}

/** Flattens a set of nodes as if they were alone in a group. */
export function flattenNodes(doc: Doc, nodes: LayerNode[]): Uint8ClampedArray {
  const tmp: GroupNode = { ...doc.root, children: nodes };
  return flatten(doc, tmp);
}

export function bufferToGrid(buf: Uint8ClampedArray, W: number, H: number): TileGrid {
  const g = new TileGrid(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (buf[i + 3]) g.write(x, y, [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]);
    }
  }
  return g;
}

/** The composite colour of one pixel, same rules as flatten() (eyedropper). */
export function compositeAt(doc: Doc, x: number, y: number): [number, number, number, number] {
  const px = [0, 0, 0, 0];
  const visit = (g: GroupNode): Float32Array => {
    const acc = new Float32Array(4);
    for (const child of g.children) {
      if (!child.visible) continue;
      if (child.kind === 'group') {
        const inner = visit(child);
        const a = inner[3];
        if (a > 0) compositePixel(acc, 0, (inner[0] / a) * 255, (inner[1] / a) * 255, (inner[2] / a) * 255, a * 255, child.opacity, child.blendMode as Blend);
      } else {
        celOf(doc, child).grid.read(x, y, px);
        if (px[3]) compositePixel(acc, 0, px[0], px[1], px[2], px[3], child.opacity, child.blendMode as Blend);
      }
    }
    return acc;
  };
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return [0, 0, 0, 0];
  const acc = visit(doc.root);
  const a = acc[3];
  if (a <= 0) return [0, 0, 0, 0];
  return [Math.round((acc[0] / a) * 255), Math.round((acc[1] / a) * 255), Math.round((acc[2] / a) * 255), Math.round(a * 255)];
}
