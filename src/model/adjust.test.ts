import { describe, expect, it } from 'vitest';
import { createDoc, celOf, newAdjustLayer, newPixelLayer, type PixelLayer } from './doc';
import { compositeAt, flatten } from './blend';
import { adjustColor, ADJUST_DEFAULTS } from './adjust';

function doc2() {
  const doc = createDoc('t', 4, 1, 'base');
  const base = doc.root.children[0] as PixelLayer;
  celOf(doc, base).grid.write(0, 0, [255, 0, 0, 255]);
  celOf(doc, base).grid.write(1, 0, [255, 0, 0, 255]);
  const top = newPixelLayer('top', doc.frames, 4, 1);
  for (let x = 0; x < 4; x++) celOf(doc, top).grid.write(x, 0, [0, 0, 255, 255]);
  doc.root.children.push(top);
  return { doc, base, top };
}

describe('clipping and adjustment layers', () => {
  it('clipped layer only shows over the base', () => {
    const { doc, top } = doc2();
    top.clip = true;
    const out = flatten(doc);
    expect([...out.slice(0, 4)]).toEqual([0, 0, 255, 255]);
    expect(out[2 * 4 + 3]).toBe(0); // no base there
    expect(compositeAt(doc, 2, 0)[3]).toBe(0);
    expect(compositeAt(doc, 1, 0)).toEqual([0, 0, 255, 255]);
  });
  it('hidden base hides the clipped layer', () => {
    const { doc, base, top } = doc2();
    top.clip = true;
    base.visible = false;
    expect(flatten(doc).every((v) => v === 0)).toBe(true);
  });
  it('invert adjustment changes everything below', () => {
    const { doc, top } = doc2();
    top.visible = false;
    doc.root.children.push(newAdjustLayer('inv', ADJUST_DEFAULTS.invert));
    const out = flatten(doc);
    expect([...out.slice(0, 4)]).toEqual([0, 255, 255, 255]);
    expect(compositeAt(doc, 0, 0)).toEqual([0, 255, 255, 255]);
    expect(out[2 * 4 + 3]).toBe(0);
  });
  it('half-opacity adjustment mixes', () => {
    const { doc, top } = doc2();
    top.visible = false;
    const adj = newAdjustLayer('inv', ADJUST_DEFAULTS.invert);
    adj.opacity = 0.5;
    doc.root.children.push(adj);
    expect(flatten(doc)[0]).toBe(128);
  });
  it('hue shift of 120 turns red into green', () => {
    const [r, g, b] = adjustColor({ type: 'hsv', a: 120, b: 0, c: 0 }, 1, 0, 0);
    expect([r, g, b].map((v) => Math.round(v * 255))).toEqual([0, 255, 0]);
  });
});
