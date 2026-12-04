import { describe, expect, it } from 'vitest';
import { combine, ellipseShape, polygonShape, rectShape, selectAll, Selection, wandShape } from './selection';
import { blendChannel, compositeAt, flatten } from './blend';
import { celOf, createDoc, newGroup, newPixelLayer, type PixelLayer } from './doc';
import { TileGrid } from './tiles';
import { History, Transaction } from './history';
import { clearArea, extract, flipImage, resizeCanvasGrid, rotateImage, stamp, opaqueBounds } from './pixels';
import { resample, scaleInt } from './resample';
import { decodePng, encodePng } from '../io/png';
import { readBbp, writeBbp, docFromImage } from '../io/bbp';
import { parsePalette, serializePalette, colorsFromImage } from '../io/paletteFiles';
import { Painter } from '../tools/painter';
import { floodFill } from '../tools/fill';

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

describe('selection', () => {
  it('rect, add, subtract, intersect', () => {
    const a = rectShape(10, 10, box(0, 0, 4, 4));
    const b = rectShape(10, 10, box(3, 3, 6, 6));
    expect(a.bounds).toEqual({ x: 0, y: 0, w: 5, h: 5 });
    const add = combine(a, b, 'add')!;
    expect(add.bounds).toEqual({ x: 0, y: 0, w: 7, h: 7 });
    const sub = combine(a, b, 'subtract')!;
    expect(sub.has(4, 4)).toBe(false);
    expect(sub.has(0, 0)).toBe(true);
    const inter = combine(a, b, 'intersect')!;
    expect(inter.bounds).toEqual({ x: 3, y: 3, w: 2, h: 2 });
    expect(combine(a, rectShape(10, 10, box(8, 8, 9, 9)), 'intersect')).toBeNull();
    expect(combine(null, b, 'subtract')).toBeNull();
  });

  it('ellipse and polygon stay inside their box', () => {
    const e = ellipseShape(20, 20, box(2, 2, 12, 8));
    expect(e.bounds).toEqual({ x: 2, y: 2, w: 11, h: 7 });
    expect(e.has(2, 2)).toBe(false);
    const p = polygonShape(20, 20, [
      { x: 0, y: 0 },
      { x: 9, y: 0 },
      { x: 0, y: 9 }
    ]);
    expect(p.has(1, 1)).toBe(true);
    expect(p.has(9, 9)).toBe(false);
  });

  it('wand: contiguous vs global, transparent counts as one colour', () => {
    const g = new TileGrid(6, 1);
    g.write(0, 0, [255, 0, 0, 255]);
    g.write(1, 0, [255, 0, 0, 255]);
    g.write(4, 0, [255, 0, 0, 255]);
    expect(wandShape(g, 0, 0, 0, true).bounds).toEqual({ x: 0, y: 0, w: 2, h: 1 });
    expect(wandShape(g, 0, 0, 0, false).bounds).toEqual({ x: 0, y: 0, w: 5, h: 1 });
    expect(wandShape(g, 2, 0, 0, true).bounds).toEqual({ x: 2, y: 0, w: 2, h: 1 });
  });

  it('outline, translate, invert', () => {
    const s = rectShape(8, 8, box(1, 1, 2, 2));
    expect(s.outline().length).toBe(4);
    const t = s.translated(10, 0);
    expect(t.isEmpty()).toBe(true);
    expect(selectAll(4, 4).inverted().isEmpty()).toBe(true);
  });

  it('painter and fill respect the selection', () => {
    const g = new TileGrid(8, 8);
    const sel = rectShape(8, 8, box(0, 0, 3, 7));
    const tx = new Transaction('t');
    const p = new Painter(g, tx, [0, 0, 255, 255], 'paint', false, null, sel);
    for (let x = 0; x < 8; x++) p.plot(x, 0);
    expect(g.read(3, 0)[3]).toBe(255);
    expect(g.read(4, 0)[3]).toBe(0);
    floodFill(g, tx, 0, 4, [9, 9, 9, 255], 0, sel);
    expect(g.read(3, 7)[0]).toBe(9);
    expect(g.read(4, 7)[3]).toBe(0);
  });
});

describe('blend', () => {
  it('formulas', () => {
    expect(blendChannel('multiply', 0.5, 0.5)).toBeCloseTo(0.25);
    expect(blendChannel('screen', 0.5, 0.5)).toBeCloseTo(0.75);
    expect(blendChannel('add', 0.8, 0.5)).toBe(1);
    expect(blendChannel('subtract', 0.3, 0.5)).toBe(0);
    expect(blendChannel('darken', 0.3, 0.5)).toBe(0.3);
  });

  it('multiply over white, groups isolated with opacity', () => {
    const doc = createDoc('t', 2, 1, 'base');
    const base = doc.root.children[0] as PixelLayer;
    celOf(doc, base).grid.write(0, 0, [255, 255, 255, 255]);
    const top = newPixelLayer('top', doc.frames, 2, 1);
    top.blendMode = 'multiply';
    celOf(doc, top).grid.write(0, 0, [128, 0, 255, 255]);
    celOf(doc, top).grid.write(1, 0, [128, 0, 255, 255]);
    doc.root.children.push(top);
    const out = flatten(doc);
    expect([...out.slice(0, 4)]).toEqual([128, 0, 255, 255]);
    // over transparent, multiply shows the colour itself
    expect([...out.slice(4, 8)]).toEqual([128, 0, 255, 255]);
    expect(compositeAt(doc, 0, 0)).toEqual([128, 0, 255, 255]);
    const g = newGroup('g', [doc.root.children.pop()!]);
    g.opacity = 0.5;
    doc.root.children.push(g);
    const half = compositeAt(doc, 1, 0);
    expect(half[3]).toBe(128);
  });
});

describe('pixels and resample', () => {
  const img = { width: 3, height: 2, data: new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255]) };
  it('flip and rotate', () => {
    expect(flipImage(img, 'h').data[0]).toBe(3);
    expect(flipImage(img, 'v').data[0]).toBe(4);
    const r = rotateImage(img, 'cw');
    expect([r.width, r.height]).toEqual([2, 3]);
    expect(r.data[0]).toBe(4);
    expect(rotateImage(rotateImage(img, 'cw'), 'ccw').data).toEqual(img.data);
  });
  it('nearest x2 and integer scale keep pixels', () => {
    const big = scaleInt(img, 2);
    expect([big.width, big.height]).toEqual([6, 4]);
    expect(big.data[(1 * 6 + 1) * 4]).toBe(1);
    expect(resample(img, 6, 4, 'scale3x').width).toBe(6);
    const s = resample(img, 9, 6, 'lanczos');
    expect(s.width).toBe(9);
  });
  it('extract, clear, stamp, canvas resize', () => {
    const g = new TileGrid(4, 4);
    g.write(1, 1, [9, 9, 9, 255]);
    const tx = new Transaction('t');
    const sel = rectShape(4, 4, box(1, 1, 1, 1));
    const e = extract(g, sel)!;
    clearArea(g, tx, sel);
    expect(g.read(1, 1)[3]).toBe(0);
    stamp(g, tx, e, 3, 3);
    expect(g.read(3, 3)[0]).toBe(9);
    const r = resizeCanvasGrid(g, 6, 6, 2, 2);
    expect(r.read(5, 5)[0]).toBe(9);
    expect(opaqueBounds({ width: 6, height: 6, data: r.readRect({ x: 0, y: 0, w: 6, h: 6 }) })).toEqual({ x: 5, y: 5, w: 1, h: 1 });
  });
});

describe('files', () => {
  it('PNG round trip keeps half-transparent pixels exactly', () => {
    const data = new Uint8ClampedArray(5 * 3 * 4);
    for (let i = 0; i < data.length; i++) data[i] = (i * 37) % 256;
    const back = decodePng(encodePng({ width: 5, height: 3, data }))!;
    expect(back.width).toBe(5);
    expect([...back.data]).toEqual([...data]);
  });

  it('.bbp round trip keeps tree, names, blend, guides and pixels', () => {
    const doc = createDoc('물약', 20, 10, '바탕');
    const base = doc.root.children[0] as PixelLayer;
    celOf(doc, base).grid.write(19, 9, [10, 20, 30, 128]);
    const inner = newPixelLayer('안쪽', doc.frames, 20, 10);
    inner.blendMode = 'screen';
    inner.locked = true;
    const g = newGroup('그룹', [inner]);
    g.colorLabel = 3;
    g.opacity = 0.5;
    doc.root.children.push(g);
    doc.guides = [{ id: 'x', axis: 'x', pos: 8 }];
    const { doc: back } = readBbp(writeBbp(doc));
    expect(back.name).toBe('물약');
    expect(back.width).toBe(20);
    const bg = back.root.children[1];
    expect(bg.kind).toBe('group');
    expect(bg.name).toBe('그룹');
    expect(bg.colorLabel).toBe(3);
    expect(bg.opacity).toBe(0.5);
    if (bg.kind === 'group') {
      expect(bg.children[0].blendMode).toBe('screen');
      expect(bg.children[0].locked).toBe(true);
    }
    expect(celOf(back, back.root.children[0] as PixelLayer).grid.read(19, 9)).toEqual([10, 20, 30, 128]);
    expect(back.guides[0].pos).toBe(8);
  });

  it('rejects files that are not projects', () => {
    expect(() => readBbp(new Uint8Array([1, 2, 3]))).toThrow();
  });

  it('image becomes a one-layer document', () => {
    const d = docFromImage({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) }, 'a', 'L');
    expect(flatten(d)[3]).toBe(255);
  });

  it('palette formats', () => {
    const gpl = 'GIMP Palette\nName: 숲\nColumns: 4\n#\n255   0   0\tff0000\n  0 128 255\n';
    const p = parsePalette(gpl, 'x.gpl');
    expect(p.name).toBe('숲');
    expect(p.colors).toEqual([
      [255, 0, 0, 255],
      [0, 128, 255, 255]
    ]);
    for (const f of ['gpl', 'pal', 'hex'] as const) {
      const back = parsePalette(serializePalette(p, f), 'x.' + f);
      expect(back.colors).toEqual(p.colors);
    }
    expect(parsePalette('#ff000080\n00ff00', 'a.hex').colors[0]).toEqual([255, 0, 0, 128]);
    expect(colorsFromImage({ width: 2, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255, 1, 2, 3, 255]) }).length).toBe(1);
  });
});

describe('history', () => {
  it('jumps and tracks the saved point', () => {
    const doc = createDoc('t', 4, 4, 'L');
    const grid = celOf(doc, doc.root.children[0] as PixelLayer).grid;
    const h = new History();
    const dirty = () => {};
    for (let i = 0; i < 3; i++) {
      const tx = new Transaction('history.brush');
      tx.touchPixel(grid, i, 0);
      grid.write(i, 0, [1, 1, 1, 255]);
      h.commitPixels(tx);
    }
    const saved = h.topId;
    h.jumpTo(doc, 1, dirty);
    expect(grid.read(1, 0)[3]).toBe(0);
    expect(h.topId).not.toBe(saved);
    h.jumpTo(doc, 3, dirty);
    expect(h.topId).toBe(saved);
    expect(h.list().labels.length).toBe(3);
  });

  it('selection changes are undoable', () => {
    const doc = createDoc('t', 4, 4, 'L');
    const h = new History();
    const s = new Selection(4, 4);
    s.mask[0] = 1;
    s.recomputeBounds();
    h.selection('history.select', null, s);
    doc.selection = s;
    h.undo(doc, () => {});
    expect(doc.selection).toBeNull();
    h.redo(doc, () => {});
    expect(doc.selection).toBe(s);
  });

  it('structural snapshot restores the canvas size', () => {
    const doc = createDoc('t', 4, 4, 'L');
    const h = new History();
    h.structural(doc, 'history.canvasSize', () => {
      doc.width = 8;
      doc.height = 2;
    });
    h.undo(doc, () => {});
    expect([doc.width, doc.height]).toEqual([4, 4]);
  });
});
