import { describe, expect, it } from 'vitest';
import { TileGrid } from '../model/tiles';
import { Transaction, History } from '../model/history';
import { createDoc, celOf, findNode, newPixelLayer, type PixelLayer } from '../model/doc';
import type { RGBA } from '../model/color';
import { Painter, footprint } from './painter';
import { Stroke } from './stroke';
import { mirrorDefaults, mirrorPixels, mirrorMask, mirrorPointsIn } from './mirror';
import { dragBox, ellipseOutline, polygonFill, shapeVertices } from './raster';
import { floodFill, replaceExact } from './fill';
import { pickComposite } from './pick';

const RED: RGBA = [255, 0, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const set = (pts: [number, number][]) => new Set(pts.map((p) => p.join(',')));
const painted = (g: TileGrid) => {
  const out: string[] = [];
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if (g.read(x, y)[3]) out.push(`${x},${y}`);
  return out;
};

describe('brush footprint', () => {
  it('has the expected pixel shapes', () => {
    expect(footprint({ shape: 'square', size: 1, hardness: 1 }).length).toBe(1);
    expect(footprint({ shape: 'square', size: 3, hardness: 1 }).length).toBe(9);
    expect(footprint({ shape: 'circle', size: 3, hardness: 1 }).length).toBe(5); // plus sign
    expect(footprint({ shape: 'circle', size: 2, hardness: 1 }).length).toBe(4);
    const big = footprint({ shape: 'circle', size: 7, hardness: 1 });
    expect(big.every((p) => p.cov === 1)).toBe(true);
    expect(big.some((p) => p.dx === -3 && p.dy === 0)).toBe(true);
    expect(big.some((p) => p.dx === -3 && p.dy === -3)).toBe(false);
  });
  it('softens the edge when hardness is below 100%', () => {
    const soft = footprint({ shape: 'circle', size: 9, hardness: 0.3 });
    expect(Math.min(...soft.map((p) => p.cov))).toBeLessThan(1);
    expect(soft.find((p) => p.dx === 0 && p.dy === 0)!.cov).toBe(1);
  });
});

describe('mirror', () => {
  it('mirrors exactly on even and odd canvases', () => {
    const even = { ...mirrorDefaults(16, 16), vertical: true };
    expect(mirrorPixels(even, 0, 3)).toEqual([[0, 3], [15, 3]]);
    const odd = { ...mirrorDefaults(15, 15), vertical: true };
    expect(set(mirrorPixels(odd, 7, 3))).toEqual(set([[7, 3]]));
    expect(set(mirrorPixels(odd, 6, 3))).toEqual(set([[6, 3], [8, 3]]));
  });
  it('makes 8 copies with all four axes', () => {
    const m = { ...mirrorDefaults(16, 16), vertical: true, horizontal: true, diagDown: true, diagUp: true };
    const pts = mirrorPixels(m, 2, 5);
    expect(pts.length).toBe(8);
    expect(set(pts)).toEqual(set([[2, 5], [13, 5], [2, 10], [13, 10], [5, 2], [10, 2], [5, 13], [10, 13]]));
  });
  it('reflects across the diagonals', () => {
    const down = { ...mirrorDefaults(16, 16), diagDown: true };
    expect(set(mirrorPixels(down, 3, 0))).toEqual(set([[3, 0], [0, 3]]));
    const up = { ...mirrorDefaults(16, 16), diagUp: true };
    expect(set(mirrorPixels(up, 0, 0))).toEqual(set([[0, 0], [15, 15]]));
  });
});

describe('painter and stroke', () => {
  it('draws a mirrored stroke and records it for undo', () => {
    const doc = createDoc('t', 16, 16, 'L');
    const layer = findNode(doc, doc.activeLayerId)!.node as PixelLayer;
    const grid = celOf(doc, layer).grid;
    const tx = new Transaction('history.brush');
    const p = new Painter(grid, tx, RED, 'paint', false, { ...mirrorDefaults(16, 16), vertical: true });
    const s = new Stroke(p, { shape: 'square', size: 1, hardness: 1 }, false);
    s.start({ x: 1, y: 1 });
    s.to({ x: 3, y: 1 });
    expect(painted(grid).sort()).toEqual(['1,1', '12,1', '13,1', '14,1', '2,1', '3,1'].sort());
    const h = new History();
    h.commitPixels(tx);
    h.undo(doc, () => {});
    expect(painted(grid)).toEqual([]);
  });

  it('removes L-shaped corners with pixel perfect', () => {
    const grid = new TileGrid(10, 10);
    const tx = new Transaction('x');
    const p = new Painter(grid, tx, RED, 'paint', false, null);
    const s = new Stroke(p, { shape: 'square', size: 1, hardness: 1 }, true);
    s.start({ x: 0, y: 0 });
    s.to({ x: 1, y: 0 });
    s.to({ x: 1, y: 1 }); // makes an L: (1,0) should disappear
    expect(painted(grid).sort()).toEqual(['0,0', '1,1']);
  });

  it('keeps corners without pixel perfect', () => {
    const grid = new TileGrid(10, 10);
    const p = new Painter(grid, new Transaction('x'), RED, 'paint', false, null);
    const s = new Stroke(p, { shape: 'square', size: 1, hardness: 1 }, false);
    s.start({ x: 0, y: 0 });
    s.to({ x: 1, y: 0 });
    s.to({ x: 1, y: 1 });
    expect(painted(grid).length).toBe(3);
  });

  it('does not build up alpha when a soft stroke crosses itself', () => {
    const grid = new TileGrid(10, 10);
    const p = new Painter(grid, new Transaction('x'), [255, 0, 0, 128], 'paint', false, null);
    p.plot(5, 5);
    p.plot(5, 5);
    expect(grid.read(5, 5)[3]).toBe(128);
  });

  it('erases and respects alpha lock', () => {
    const grid = new TileGrid(4, 1);
    grid.write(0, 0, BLUE);
    const tx = new Transaction('x');
    new Painter(grid, tx, RED, 'paint', true, null).plot(0, 0);
    new Painter(grid, tx, RED, 'paint', true, null).plot(1, 0);
    expect([...grid.read(0, 0)]).toEqual(RED);
    expect(grid.read(1, 0)[3]).toBe(0);
    new Painter(grid, new Transaction('y'), RED, 'erase', false, null).plot(0, 0);
    expect(grid.read(0, 0)[3]).toBe(0);
  });
});

describe('shapes', () => {
  it('keeps a 1:1 box with Shift and draws from the centre with Ctrl', () => {
    const r = dragBox({ x: 5, y: 5 }, { x: 8, y: 6 }, { shift: true, ctrl: false });
    expect(r.box).toEqual({ x0: 5, y0: 5, x1: 8, y1: 8 });
    const c = dragBox({ x: 5, y: 5 }, { x: 7, y: 6 }, { shift: false, ctrl: true });
    expect(c.box).toEqual({ x0: 3, y0: 4, x1: 7, y1: 6 });
    const l = dragBox({ x: 0, y: 0 }, { x: 10, y: 2 }, { shift: true, ctrl: false }, true);
    expect(l.b).toEqual({ x: 10, y: 0 });
  });
  it('draws a symmetric ellipse', () => {
    const pts: [number, number][] = [];
    ellipseOutline(0, 0, 8, 8, (x, y) => pts.push([x, y]));
    const s = set(pts);
    for (const [x, y] of pts) expect(s.has(`${8 - x},${y}`)).toBe(true);
    expect(s.has('4,0') && s.has('0,4') && s.has('8,4') && s.has('4,8')).toBe(true);
  });
  it('fills a 5-point star', () => {
    const v = shapeVertices({ x0: 0, y0: 0, x1: 20, y1: 20 }, 'star', 5);
    expect(v.length).toBe(10);
    const pts: [number, number][] = [];
    polygonFill(v, (x, y) => pts.push([x, y]));
    const s = set(pts);
    expect(s.has('10,10')).toBe(true); // centre
    expect(s.has('10,0')).toBe(true); // top point
    expect(s.has('0,0')).toBe(false); // outside corner
  });
});

describe('bucket', () => {
  it('fills only the connected area', () => {
    const g = new TileGrid(5, 3);
    for (let y = 0; y < 3; y++) g.write(2, y, BLUE); // wall
    floodFill(g, new Transaction('x'), 0, 0, RED);
    expect([...g.read(1, 2)]).toEqual(RED);
    expect(g.read(3, 0)[3]).toBe(0);
  });
  it('treats different alpha as a different colour', () => {
    const g = new TileGrid(3, 1);
    g.write(0, 0, [255, 0, 0, 255]);
    g.write(1, 0, [255, 0, 0, 128]);
    g.write(2, 0, [255, 0, 0, 255]);
    floodFill(g, new Transaction('x'), 0, 0, BLUE);
    expect([...g.read(1, 0)]).toEqual([255, 0, 0, 128]);
  });
  it('replaces every exact match with Ctrl+click', () => {
    const g = new TileGrid(130, 3);
    g.write(0, 0, RED);
    g.write(129, 2, RED);
    g.write(5, 1, [255, 0, 0, 254]);
    replaceExact(g, new Transaction('x'), 0, 0, BLUE);
    expect([...g.read(129, 2)]).toEqual(BLUE);
    expect([...g.read(5, 1)]).toEqual([255, 0, 0, 254]);
  });
  it('fills transparent areas across empty tiles', () => {
    const g = new TileGrid(100, 100);
    floodFill(g, new Transaction('x'), 50, 50, RED);
    expect([...g.read(99, 99)]).toEqual(RED);
  });
});

describe('eyedropper', () => {
  it('combines visible layers', () => {
    const doc = createDoc('t', 4, 4, 'base');
    const base = findNode(doc, doc.activeLayerId)!.node as PixelLayer;
    celOf(doc, base).grid.write(1, 1, BLUE);
    const top = newPixelLayer('top', doc.frames, 4, 4);
    top.opacity = 0.5;
    celOf(doc, top).grid.write(1, 1, RED);
    doc.root.children.push(top);
    const c = pickComposite(doc, 1, 1);
    expect(c[3]).toBe(255);
    expect(c[0]).toBe(128);
    expect(c[2]).toBe(128);
  });
});

describe('mirror for bucket and selections', () => {
  it('mirrors a mask and drops points off the canvas', () => {
    const m = { ...mirrorDefaults(8, 4), vertical: true };
    const mask = new Uint8Array(32);
    mask[1 * 8 + 1] = 1;
    const out = mirrorMask(m, mask, 8, 4);
    expect(out[1 * 8 + 1]).toBe(1);
    expect(out[1 * 8 + 6]).toBe(1);
    expect(out.reduce((a, b) => a + b, 0)).toBe(2);
    const off = { ...m, ax2: 2 }; // axis at x = 1: the image of x = 1 is x = 0
    expect(mirrorPointsIn(off, 3, 0, 8, 4)).toEqual([[3, 0]]);
  });
});
