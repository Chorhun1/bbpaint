import { describe, expect, it } from 'vitest';
import { celOf, createDoc, newGroup, newLightLayer, newPixelLayer, type LightLayer, type PixelLayer } from './doc';
import { flatten } from './blend';
import { LIGHT_DEFAULTS } from './light';
import { readBbp, writeBbp } from '../io/bbp';

/** A grey ball (filled circle) on its own layer. */
function ball(doc: ReturnType<typeof createDoc>, name: string, cx: number, cy: number, r: number): PixelLayer {
  const l = newPixelLayer(name, doc.frames, doc.width, doc.height);
  const g = celOf(doc, l).grid;
  for (let y = 0; y < doc.height; y++) for (let x = 0; x < doc.width; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) g.write(x, y, [128, 128, 128, 255]);
  return l;
}
const lum = (img: Uint8ClampedArray, w: number, x: number, y: number) => img[(y * w + x) * 4];

describe('lighting layer', () => {
  it('lights the side facing the light and shades the far side, keeps alpha', () => {
    const doc = createDoc('t', 32, 32, 'bg');
    doc.root.children = [ball(doc, 'b', 16, 16, 12), newLightLayer('light', { ...LIGHT_DEFAULTS, angle: 135, height: 35 })];
    const img = flatten(doc);
    // light from the top left: top-left part brighter than bottom-right part
    expect(lum(img, 32, 9, 9)).toBeGreaterThan(128);
    expect(lum(img, 32, 23, 23)).toBeLessThan(128);
    expect(img[(0 * 32 + 0) * 4 + 3]).toBe(0);
    expect(img[(16 * 32 + 16) * 4 + 3]).toBe(255);
  });

  it('only reaches layers under it in its group; hidden light = original', () => {
    const doc = createDoc('t', 32, 32, 'bg');
    const lit = ball(doc, 'lit', 8, 16, 6);
    const outside = ball(doc, 'outside', 24, 16, 6);
    const light = newLightLayer('light', { ...LIGHT_DEFAULTS, angle: 180, height: 30 });
    doc.root.children = [newGroup('g', [lit, light]), outside];
    const img = flatten(doc);
    expect(lum(img, 32, 3, 16)).toBeGreaterThan(128);
    // the ball outside the group keeps its colour everywhere
    for (let x = 19; x <= 29; x++) expect(lum(img, 32, x, 16)).toBe(128);
    light.visible = false;
    const off = flatten(doc);
    expect(lum(off, 32, 3, 16)).toBe(128);
  });

  it('is saved and loaded', () => {
    const doc = createDoc('t', 8, 8, 'bg');
    doc.root.children.push(newLightLayer('L', { ...LIGHT_DEFAULTS, kind: 'point', x: 3, y: 4, radius: 9, steps: 4, color: 0xffaa00 }));
    const back = readBbp(writeBbp(doc)).doc.root.children[1] as LightLayer;
    expect(back.kind).toBe('light');
    expect([back.light.kind, back.light.x, back.light.y, back.light.radius, back.light.steps, back.light.color]).toEqual(['point', 3, 4, 9, 4, 0xffaa00]);
  });
});
