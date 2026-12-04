import { describe, expect, it } from 'vitest';
import { TileGrid, TILE } from './tiles';
import { History, Transaction } from './history';
import { createDoc, celOf, findNode, newGroup, newPixelLayer, renderList, isEffectivelyLocked, type PixelLayer } from './doc';
import { parseHex, toHex, rgbToHsv, hsvToRgb } from './color';

const RED = [255, 0, 0, 255];

describe('TileGrid', () => {
  it('stores only touched tiles and reads back pixels', () => {
    const g = new TileGrid(200, 100);
    expect(g.tiles.size).toBe(0);
    g.write(130, 70, RED);
    expect(g.tiles.size).toBe(1);
    expect([...g.read(130, 70)]).toEqual(RED);
    expect([...g.read(0, 0)]).toEqual([0, 0, 0, 0]);
    expect([...g.read(-1, 5)]).toEqual([0, 0, 0, 0]);
  });
  it('copies rectangles across tile borders', () => {
    const g = new TileGrid(130, 130);
    g.write(63, 63, RED);
    g.write(64, 64, RED);
    const r = g.readRect({ x: 62, y: 62, w: 4, h: 4 });
    expect([...r.slice((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4)]).toEqual(RED);
    expect([...r.slice((2 * 4 + 2) * 4, (2 * 4 + 2) * 4 + 4)]).toEqual(RED);
    expect(r[0 + 3]).toBe(0);
  });
});

describe('History', () => {
  it('undoes and redoes pixel changes exactly', () => {
    const doc = createDoc('t', 100, 100, 'L1');
    const layer = findNode(doc, doc.activeLayerId)!.node as PixelLayer;
    const grid = celOf(doc, layer).grid;
    const h = new History();
    const noop = () => {};

    const tx = new Transaction('history.brush');
    for (let x = 0; x < 80; x++) {
      tx.touchPixel(grid, x, 10);
      grid.write(x, 10, RED);
    }
    expect(h.commitPixels(tx)).toBe(true);
    expect(grid.tiles.size).toBe(2);

    expect(h.undo(doc, noop)).toBe('history.brush');
    expect(grid.tiles.size).toBe(0);
    expect(h.redo(doc, noop)).toBe('history.brush');
    expect([...grid.read(79, 10)]).toEqual(RED);
  });

  it('ignores transactions that change nothing', () => {
    const doc = createDoc('t', 10, 10, 'L1');
    const grid = celOf(doc, findNode(doc, doc.activeLayerId)!.node as PixelLayer).grid;
    const tx = new Transaction('x');
    tx.touchPixel(grid, 1, 1);
    expect(new History().commitPixels(tx)).toBe(false);
  });

  it('reverts a preview transaction', () => {
    const grid = new TileGrid(10, 10);
    grid.write(1, 1, RED);
    const tx = new Transaction('shape');
    tx.touchPixel(grid, 1, 1);
    grid.write(1, 1, [0, 255, 0, 255]);
    tx.revert();
    expect([...grid.read(1, 1)]).toEqual(RED);
  });

  it('undoes structural changes and keeps pixels of a deleted layer', () => {
    const doc = createDoc('t', 10, 10, 'L1');
    const h = new History();
    const second = newPixelLayer('L2', doc.frames, 10, 10);
    celOf(doc, second).grid.write(2, 2, RED);
    h.structural(doc, 'history.newLayer', () => {
      doc.root.children.push(second);
      doc.activeLayerId = second.id;
    });
    h.structural(doc, 'history.deleteLayer', () => {
      doc.root.children.pop();
    });
    expect(doc.root.children.length).toBe(1);
    h.undo(doc, () => {});
    const back = findNode(doc, second.id)!.node as PixelLayer;
    expect([...celOf(doc, back).grid.read(2, 2)]).toEqual(RED);
    expect(doc.activeLayerId).toBe(second.id);
  });

  it('drops the oldest entries over the memory limit', () => {
    const grid = new TileGrid(TILE * 4, TILE);
    const h = new History(TILE * TILE * 8 * 2);
    for (let i = 0; i < 4; i++) {
      const tx = new Transaction('x');
      tx.touchPixel(grid, i * TILE, 0);
      grid.write(i * TILE, 0, RED);
      h.commitPixels(tx);
    }
    expect(h.size).toBe(2);
  });
});

describe('tree', () => {
  it('multiplies group opacity, skips hidden groups and inherits locks', () => {
    const doc = createDoc('t', 4, 4, 'base');
    const a = newPixelLayer('a', doc.frames, 4, 4);
    const b = newPixelLayer('b', doc.frames, 4, 4);
    const g = newGroup('g', [a]);
    g.opacity = 0.5;
    const hidden = newGroup('h', [b]);
    hidden.visible = false;
    doc.root.children.push(g, hidden);
    const list = renderList(doc);
    expect(list.map((x) => x.layer.name)).toEqual(['base', 'a']);
    expect(list[1].opacity).toBe(0.5);
    g.locked = true;
    expect(isEffectivelyLocked(doc, a)).toBe(true);
  });
});

describe('color', () => {
  it('parses and prints hex', () => {
    expect(parseHex('#e2364a')).toEqual([226, 54, 74, 255]);
    expect(parseHex('f00')).toEqual([255, 0, 0, 255]);
    expect(parseHex('#11223344')).toEqual([17, 34, 51, 68]);
    expect(parseHex('nope')).toBeNull();
    expect(toHex([226, 54, 74, 255])).toBe('#e2364a');
  });
  it('round-trips HSV', () => {
    const hsv = rgbToHsv(226, 54, 74);
    expect(hsvToRgb(hsv)).toEqual([226, 54, 74]);
  });
});
