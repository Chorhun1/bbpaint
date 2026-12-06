import { describe, expect, it } from 'vitest';
import { TileGrid } from '../model/tiles';
import { Transaction } from '../model/history';
import { Selection } from '../model/selection';
import { extract } from '../model/pixels';
import { Floating, maskImage, selectionFrom } from './floating';

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const at = (g: TileGrid, x: number, y: number) => Array.from(g.read(x, y, [0, 0, 0, 0]));
const noop = () => {};

function grid(): TileGrid {
  const g = new TileGrid(16, 16);
  for (let y = 4; y < 8; y++) for (let x = 4; x < 8; x++) g.write(x, y, BLUE); // something underneath
  return g;
}

describe('floating pixels', () => {
  it('a paste moved across other pixels leaves them whole, and Esc puts everything back', () => {
    const g = grid();
    const img = { x: 0, y: 0, width: 2, height: 2, data: new Uint8ClampedArray(16) };
    for (let i = 0; i < 4; i++) img.data.set(RED, i * 4);
    const mask = { ...img, data: new Uint8ClampedArray(16).fill(255) };
    const fl = new Floating('history.paste', [g], [img], mask, null, null, new Transaction('t'), {});
    fl.apply(noop, 16, 16);
    expect(at(g, 0, 0)).toEqual(RED);
    // over the blue square, then past it
    fl.box = { ...fl.box, x: 5, y: 5 };
    fl.apply(noop, 16, 16);
    expect(at(g, 5, 5)).toEqual(RED);
    expect(at(g, 0, 0)).toEqual([0, 0, 0, 0]);
    fl.box = { ...fl.box, x: 10, y: 10 };
    fl.apply(noop, 16, 16);
    expect(at(g, 5, 5)).toEqual(BLUE); // no hole where it passed
    expect(at(g, 10, 10)).toEqual(RED);
    fl.tx.revert(noop);
    expect(at(g, 10, 10)).toEqual([0, 0, 0, 0]);
    expect(at(g, 5, 5)).toEqual(BLUE);
  });

  it('lifted pixels leave their spot empty and keep the selection shape through flips', () => {
    const g = grid();
    const sel = new Selection(16, 16);
    for (let y = 4; y < 8; y++) for (let x = 4; x < 6; x++) sel.mask[y * 16 + x] = 1;
    sel.recomputeBounds();
    const fl = new Floating('history.move', [g], [extract(g, sel)], maskImage(sel)!, sel, sel, new Transaction('t'), {});
    expect(fl.unchanged).toBe(true);
    fl.box = { ...fl.box, x: 10 };
    fl.flipH = true;
    const out = fl.apply(noop, 16, 16);
    expect(fl.unchanged).toBe(false);
    expect(at(g, 4, 4)).toEqual([0, 0, 0, 0]); // lifted
    expect(at(g, 6, 4)).toEqual(BLUE); // not selected: stays
    expect(at(g, 10, 4)).toEqual(BLUE);
    expect(out.bounds).toEqual({ x: 10, y: 4, w: 2, h: 4 });
  });

  it('a selection from a mask picture drops what is off the canvas', () => {
    const m = { x: -1, y: 0, width: 3, height: 1, data: new Uint8ClampedArray(12).fill(255) };
    expect(selectionFrom(m, 4, 4).bounds).toEqual({ x: 0, y: 0, w: 2, h: 1 });
  });
});
