import { describe, expect, it } from 'vitest';
import { celOf, createDoc, newGroup, newPixelLayer, newId, type PixelLayer } from '../model/doc';
import { flatten } from '../model/blend';
import { TileGrid } from '../model/tiles';
import { readAseprite } from './importers';
import { writeAseprite } from './asepriteWrite';

describe('Aseprite writer', () => {
  it('comes back the same through the reader', () => {
    const doc = createDoc('t', 20, 12, '바탕');
    const base = doc.root.children[0] as PixelLayer;
    celOf(doc, base).grid.write(3, 4, [10, 20, 30, 255]);
    doc.frames.push({ id: newId('frame'), durationMs: 250 });
    const f1 = doc.frames[1];
    base.cels.set(f1.id, base.cels.get(doc.frames[0].id)!); // linked
    const g = newGroup('그룹');
    const top = newPixelLayer('위', doc.frames, 20, 12);
    top.opacity = 0.5;
    top.blendMode = 'multiply';
    const g1 = new TileGrid(20, 12);
    g1.write(10, 10, [200, 0, 0, 255]);
    g1.write(11, 10, [200, 0, 0, 255]);
    top.cels.set(f1.id, { id: newId('cel'), grid: g1 });
    const mask = new TileGrid(20, 12);
    mask.write(11, 10, [0, 0, 0, 255]);
    top.mask = { grid: mask, enabled: true };
    g.children.push(top);
    doc.root.children.push(g);
    doc.tags.push({ id: newId('tag'), name: '걷기', color: '#3a8ee6', from: 0, to: 1 });

    const { bytes, lost } = writeAseprite(doc, [[0, 0, 0, 255], [255, 255, 255, 255]]);
    expect(lost.masks).toBe(1);
    const back = readAseprite(bytes, 't');
    expect([back.width, back.height, back.frames.length]).toEqual([20, 12, 2]);
    expect(back.frames[1].durationMs).toBe(250);
    expect(back.tags[0]).toMatchObject({ name: '걷기', color: '#3a8ee6', from: 0, to: 1 });
    const [b0, gg] = back.root.children;
    expect(b0.name).toBe('바탕');
    expect(gg.kind).toBe('group');
    const t2 = (gg as typeof g).children[0] as PixelLayer;
    expect([t2.name, t2.blendMode, Math.round(t2.opacity * 100)]).toEqual(['위', 'multiply', 50]);
    const bl = b0 as PixelLayer;
    expect(bl.cels.get(back.frames[0].id)).toBe(bl.cels.get(back.frames[1].id));
    expect(bl.cels.get(back.frames[0].id)!.grid.read(3, 4, [0, 0, 0, 0])).toEqual([10, 20, 30, 255]);
    const tc = t2.cels.get(back.frames[1].id)!.grid;
    expect(tc.read(10, 10, [0, 0, 0, 0])[3]).toBe(255);
    expect(tc.read(11, 10, [0, 0, 0, 0])[3]).toBe(0);
    void flatten;
    // structure: file size, frame sizes and chunk sizes add up exactly
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(0, true)).toBe(bytes.length);
    let p = 128;
    for (let f = 0; f < 2; f++) {
      const size = dv.getUint32(p, true), n = dv.getUint32(p + 12, true);
      expect(dv.getUint16(p + 4, true)).toBe(0xf1fa);
      expect(dv.getUint16(p + 6, true)).toBe(n);
      let q = p + 16;
      for (let c = 0; c < n; c++) q += dv.getUint32(q, true);
      expect(q).toBe(p + size);
      p += size;
    }
    expect(p).toBe(bytes.length);
  });
});
