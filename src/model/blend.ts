// Blend modes and the CPU compositor. The GPU shader uses the same formulas, so export, merge,
// thumbnails and the eyedropper always match what is on screen.
import { TileGrid, TILE } from './tiles';
import { celOf, maskHideAt, soloShown, type Doc, type GroupNode, type LayerNode } from './doc';
import { adjustColor, type AdjustParams } from './adjust';
import { applyLight } from './light';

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

/** Applies an adjustment to a premultiplied buffer, mixed in by `opacity`. */
function adjustBuffer(acc: Float32Array, p: AdjustParams, opacity: number): void {
  for (let i = 0; i < acc.length; i += 4) {
    const a = acc[i + 3];
    if (a <= 0) continue;
    const [r, g, b] = adjustColor(p, acc[i] / a, acc[i + 1] / a, acc[i + 2] / a);
    acc[i] += (r * a - acc[i]) * opacity;
    acc[i + 1] += (g * a - acc[i + 1]) * opacity;
    acc[i + 2] += (b * a - acc[i + 2]) * opacity;
  }
}

/** A layer's own picture as premultiplied floats (for clipping bases). */
function layerAlpha(doc: Doc, n: LayerNode, W: number, H: number, inner: Float32Array | null): Float32Array {
  const out = new Float32Array(W * H);
  if (inner) {
    for (let i = 0; i < W * H; i++) out[i] = inner[i * 4 + 3] * (1 - maskHideAt(n, i % W, (i / W) | 0));
    return out;
  }
  if (n.kind !== 'pixel') return out;
  const grid = celOf(doc, n).grid;
  for (const [key, tile] of grid.tiles) {
    const [tx, ty] = key.split(',').map(Number);
    const x0 = tx * TILE, y0 = ty * TILE;
    for (let y = y0; y < Math.min(H, y0 + TILE); y++)
      for (let x = x0; x < Math.min(W, x0 + TILE); x++) out[y * W + x] = (tile[TileGrid.offset(x, y) + 3] / 255) * (1 - maskHideAt(n, x, y));
  }
  return out;
}

/** Renders a group (and its children, groups isolated) into a premultiplied float buffer. */
function renderGroup(doc: Doc, g: GroupNode, W: number, H: number, solo: Set<string> | null = null): Float32Array {
  const acc = new Float32Array(W * H * 4);
  // clipping: alpha of the nearest non-clipping layer below; null = no base (or a hidden one)
  let base: Float32Array | null = null;
  let baseShown = true;
  for (let ci = 0; ci < g.children.length; ci++) {
    const child = g.children[ci];
    const clipping = !!child.clip && ci > 0 && child.kind !== 'light';
    const nextClips = !!g.children[ci + 1]?.clip;
    if (!clipping) {
      base = null;
      baseShown = child.visible && (!solo || solo.has(child.id));
    }
    if (!child.visible || (solo && !solo.has(child.id)) || (clipping && !baseShown)) continue;
    if (child.kind === 'adjust' || child.kind === 'light') {
      const masked = !!child.mask?.enabled;
      const run = () => (child.kind === 'adjust' ? adjustBuffer(acc, child.adjust, child.opacity) : applyLight(acc, W, H, child.light, child.opacity, undefined, undefined, child.hand));
      if (!clipping && !masked) run();
      else if (!clipping || base) {
        // adjust only where the base has pixels and the mask shows it
        const before = acc.slice();
        run();
        for (let i = 0; i < W * H; i++) {
          const k = (clipping && base ? base[i] : 1) * (1 - maskHideAt(child, i % W, (i / W) | 0));
          for (let c = 0; c < 3; c++) acc[i * 4 + c] = before[i * 4 + c] + (acc[i * 4 + c] - before[i * 4 + c]) * k;
        }
      }
      continue;
    }
    if (child.kind === 'group') {
      const inner = renderGroup(doc, child, W, H, solo);
      if (!clipping && nextClips) base = layerAlpha(doc, child, W, H, inner);
      for (let i = 0; i < W * H; i++) {
        let a = inner[i * 4 + 3] * (1 - maskHideAt(child, i % W, (i / W) | 0));
        if (clipping && base) a = Math.min(a, a * base[i]);
        if (a <= 0) continue;
        const ia = inner[i * 4 + 3];
        compositePixel(acc, i * 4, (inner[i * 4] / ia) * 255, (inner[i * 4 + 1] / ia) * 255, (inner[i * 4 + 2] / ia) * 255, a * 255, child.opacity, child.blendMode as Blend);
      }
    } else {
      if (!clipping && nextClips) base = layerAlpha(doc, child, W, H, null);
      const grid = celOf(doc, child).grid;
      for (const [key, tile] of grid.tiles) {
        const [tx, ty] = key.split(',').map(Number);
        const x0 = tx * TILE, y0 = ty * TILE;
        const x1 = Math.min(W, x0 + TILE), y1 = Math.min(H, y0 + TILE);
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const o = TileGrid.offset(x, y);
            let a = tile[o + 3];
            if (!a) continue;
            if (child.mask?.enabled) a *= 1 - maskHideAt(child, x, y);
            if (clipping && base) a *= base[y * W + x];
            if (a <= 0) continue;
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
  // solo layers only apply to the whole picture (not to a group or a set of layers on its own)
  const acc = renderGroup(doc, root, W, H, root === doc.root ? soloShown(doc.root) : null);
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
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return [0, 0, 0, 0];
  // a light looks at the pixels around each pixel: take it from the whole picture
  const solo = soloShown(doc.root);
  if (hasLight(doc.root, solo)) {
    const img = flatten(doc);
    const i = (y * doc.width + x) * 4;
    return [img[i], img[i + 1], img[i + 2], img[i + 3]];
  }
  const px = [0, 0, 0, 0];
  const ownAlpha = (n: LayerNode, inner: Float32Array | null): number => {
    if (inner) return inner[3];
    if (n.kind !== 'pixel') return 0;
    return celOf(doc, n).grid.read(x, y, px)[3] / 255;
  };
  const visit = (g: GroupNode): Float32Array => {
    const acc = new Float32Array(4);
    let base = -1;
    let baseShown = true;
    g.children.forEach((child, ci) => {
      const clipping = !!child.clip && ci > 0;
      if (!clipping) {
        base = -1;
        baseShown = child.visible && (!solo || solo.has(child.id));
      }
      if (!child.visible || (solo && !solo.has(child.id)) || (clipping && !baseShown)) return;
      if (child.kind === 'light') return;
      const k = (clipping && base >= 0 ? base : 1) * (1 - maskHideAt(child, x, y));
      if (child.kind === 'adjust') {
        const a = acc[3];
        if (a > 0) {
          const [r, gg, b] = adjustColor(child.adjust, acc[0] / a, acc[1] / a, acc[2] / a);
          const m = child.opacity * k;
          acc[0] += (r * a - acc[0]) * m;
          acc[1] += (gg * a - acc[1]) * m;
          acc[2] += (b * a - acc[2]) * m;
        }
        return;
      }
      if (child.kind === 'group') {
        const inner = visit(child);
        if (!clipping) base = ownAlpha(child, inner) * (1 - maskHideAt(child, x, y));
        const a = inner[3];
        if (a > 0) compositePixel(acc, 0, (inner[0] / a) * 255, (inner[1] / a) * 255, (inner[2] / a) * 255, a * 255 * k, child.opacity, child.blendMode as Blend);
      } else {
        celOf(doc, child).grid.read(x, y, px);
        if (!clipping) base = (px[3] / 255) * (1 - maskHideAt(child, x, y));
        if (px[3]) compositePixel(acc, 0, px[0], px[1], px[2], px[3] * k, child.opacity, child.blendMode as Blend);
      }
    });
    return acc;
  };
  const acc = visit(doc.root);
  const a = acc[3];
  if (a <= 0) return [0, 0, 0, 0];
  return [Math.round((acc[0] / a) * 255), Math.round((acc[1] / a) * 255), Math.round((acc[2] / a) * 255), Math.round(a * 255)];
}

/** Whether a shown light layer is anywhere in the group. */
export function hasLight(g: GroupNode, solo: Set<string> | null = null): boolean {
  return g.children.some((c) => c.visible && (!solo || solo.has(c.id)) && (c.kind === 'light' || (c.kind === 'group' && hasLight(c, solo))));
}
