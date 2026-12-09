import { describe, expect, it } from 'vitest';
import { celOf, createDoc, newGroup, newLightLayer, newPixelLayer, type LightLayer, type PixelLayer } from './doc';
import { flatten } from './blend';
import { LIGHT_DEFAULTS, ROLE_DEFAULTS, cleanLight, type LightParams } from './light';

const key = (o: object): LightParams => ({ ...LIGHT_DEFAULTS, lights: [{ ...ROLE_DEFAULTS.key, ...o }] });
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
    doc.root.children = [ball(doc, 'b', 16, 16, 12), newLightLayer('light', key({ angle: 135, height: 35 }))];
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
    const light = newLightLayer('light', key({ angle: 180, height: 30 }));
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
    const p = key({ kind: 'point', x: 3, y: 4, radius: 9, color: 0xffaa00 });
    p.lights.push({ ...ROLE_DEFAULTS.rim, spread: 2 });
    doc.root.children.push(newLightLayer('L', { ...p, steps: 4, fx: 4, fy: 5, fr: 6, shadowColor: 0x112233 }));
    const back = readBbp(writeBbp(doc)).doc.root.children[1] as LightLayer;
    expect(back.kind).toBe('light');
    const k = back.light.lights[0];
    expect([k.kind, k.x, k.y, k.radius, k.color, back.light.steps]).toEqual(['point', 3, 4, 9, 0xffaa00, 4]);
    expect([back.light.lights[1].role, back.light.lights[1].spread, back.light.fr, back.light.shadowColor]).toEqual(['rim', 2, 6, 0x112233]);
  });

  it('reads a 1.1.0 layer (one light, flat fields) as a one-light rig', () => {
    const p = cleanLight({ kind: 'point', angle: 45, height: 30, x: 5, y: 6, radius: 20, power: 120, shadow: 70, color: 0xff0000, steps: 4, bulge: 30, warmth: 50, keepOutline: false });
    expect(p.lights.length).toBe(1);
    expect([p.lights[0].role, p.lights[0].kind, p.lights[0].angle, p.lights[0].x, p.lights[0].power, p.lights[0].color]).toEqual(['key', 'point', 45, 5, 120, 0xff0000]);
    expect([p.depth, p.steps, p.bulge, p.keepOutline, p.fr]).toEqual([30, 4, 30, false, 0]);
  });

  it('a fill light only lifts shadows; a rim light brightens the edge facing it', () => {
    const doc = createDoc('t', 32, 32, 'bg');
    const b = ball(doc, 'b', 16, 16, 12);
    const light = newLightLayer('light', { ...key({ angle: 180, height: 30 }), steps: 0 });
    doc.root.children = [b, light];
    const one = flatten(doc);
    light.light = { ...light.light, lights: [...light.light.lights, { ...ROLE_DEFAULTS.fill, angle: 0 }, { ...ROLE_DEFAULTS.rim, angle: 0, power: 150 }] };
    const rig = flatten(doc);
    // shadow side (right) gets lighter with fill, the very right edge gets the rim
    expect(lum(rig, 32, 22, 16)).toBeGreaterThan(lum(one, 32, 22, 16));
    expect(lum(rig, 32, 27, 16)).toBeGreaterThan(lum(one, 32, 27, 16) + 20);
  });

  it('the area limits the light', () => {
    const doc = createDoc('t', 32, 32, 'bg');
    const light = newLightLayer('light', { ...key({ angle: 180, height: 30 }), fx: 8, fy: 16, fr: 3, feather: 0 });
    doc.root.children = [ball(doc, 'a', 8, 16, 6), ball(doc, 'b', 24, 16, 6), light];
    const img = flatten(doc);
    for (let x = 19; x <= 29; x++) expect(lum(img, 32, x, 16)).toBe(128);
  });
});
