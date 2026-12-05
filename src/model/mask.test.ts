import { describe, expect, it } from 'vitest';
import { createDoc, celOf, newGroup, newPixelLayer, type PixelLayer } from './doc';
import { compositeAt, flatten } from './blend';
import { TileGrid } from './tiles';
import { readBbp, writeBbp } from '../io/bbp';

function setup() {
  const doc = createDoc('t', 4, 1, 'base');
  const base = doc.root.children[0] as PixelLayer;
  for (let x = 0; x < 4; x++) celOf(doc, base).grid.write(x, 0, [255, 0, 0, 255]);
  const top = newPixelLayer('top', doc.frames, 4, 1);
  for (let x = 0; x < 4; x++) celOf(doc, top).grid.write(x, 0, [0, 0, 255, 255]);
  doc.root.children.push(top);
  const mask = new TileGrid(4, 1);
  mask.write(1, 0, [0, 0, 0, 255]); // hide
  mask.write(2, 0, [0, 0, 0, 128]); // half
  top.mask = { grid: mask, enabled: true };
  return { doc, base, top };
}

describe('layer masks', () => {
  it('hide, half-hide and show, without changing the pixels', () => {
    const { doc, top } = setup();
    const out = flatten(doc);
    expect([...out.slice(0, 4)]).toEqual([0, 0, 255, 255]);
    expect([...out.slice(4, 8)]).toEqual([255, 0, 0, 255]);
    expect(out[8]).toBeGreaterThan(100);
    expect(out[10]).toBeGreaterThan(100);
    expect(compositeAt(doc, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(celOf(doc, top).grid.read(1, 0, [0, 0, 0, 0])).toEqual([0, 0, 255, 255]);
  });
  it('a disabled mask hides nothing', () => {
    const { doc, top } = setup();
    top.mask!.enabled = false;
    expect([...flatten(doc).slice(4, 8)]).toEqual([0, 0, 255, 255]);
  });
  it('a group mask hides its whole content', () => {
    const { doc, top } = setup();
    const m = top.mask!;
    top.mask = undefined;
    const g = newGroup('g');
    doc.root.children.pop();
    g.children.push(top);
    g.mask = m;
    doc.root.children.push(g);
    expect([...flatten(doc).slice(4, 8)]).toEqual([255, 0, 0, 255]);
    expect(compositeAt(doc, 0, 0)).toEqual([0, 0, 255, 255]);
  });
  it('a masked base limits the layer clipped to it', () => {
    const { doc, top } = setup();
    const clipper = newPixelLayer('c', doc.frames, 4, 1);
    for (let x = 0; x < 4; x++) celOf(doc, clipper).grid.write(x, 0, [0, 255, 0, 255]);
    clipper.clip = true;
    doc.root.children.push(clipper);
    // the base of the clipper is "top" (masked at x=1), so green does not show there
    expect([...flatten(doc).slice(4, 8)]).toEqual([255, 0, 0, 255]);
    expect(compositeAt(doc, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(compositeAt(doc, 0, 0)).toEqual([0, 255, 0, 255]);
    void top;
  });
  it('is kept in the project file', () => {
    const { doc } = setup();
    const back = readBbp(writeBbp(doc)).doc;
    const t = back.root.children[1];
    expect(t.mask?.enabled).toBe(true);
    expect(t.mask?.grid.read(1, 0, [0, 0, 0, 0])[3]).toBe(255);
    expect(t.mask?.grid.read(2, 0, [0, 0, 0, 0])[3]).toBe(128);
    expect([...flatten(back)]).toEqual([...flatten(doc)]);
  });
});
