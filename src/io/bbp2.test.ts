import { describe, expect, it } from 'vitest';
import { readBbp, writeBbp } from './bbp';
import { celOf, createDoc, newAdjustLayer, newId, newPixelLayer, type AdjustLayer, type PixelLayer } from '../model/doc';
import { TileGrid } from '../model/tiles';

describe('project file keeps stage 2 and 3 data', () => {
  it('frames, tags, linked cels, adjustment layers, clipping, indexed mode', () => {
    const doc = createDoc('t', 8, 8, 'base');
    doc.mode = 'animation';
    const f2 = { id: newId('frame'), durationMs: 70 };
    doc.frames.push(f2);
    const base = doc.root.children[0] as PixelLayer;
    celOf(doc, base).grid.write(1, 1, [9, 8, 7, 255]);
    base.cels.set(f2.id, base.cels.get(doc.frames[0].id)!); // linked
    const top = newPixelLayer('top', doc.frames, 8, 8);
    top.clip = true;
    top.cels.set(f2.id, { id: newId('cel'), grid: new TileGrid(8, 8) });
    doc.root.children.push(top);
    doc.root.children.push(newAdjustLayer('adj', { type: 'posterize', a: 5, b: 0, c: 0 }));
    doc.tags = [{ id: 'x', name: '달리기', color: '#ff0000', from: 0, to: 1 }];
    doc.colorMode = 'indexed';
    doc.indexedPalette = [0x090807ff, 0xffffffff];
    const back = readBbp(writeBbp(doc)).doc;
    expect(back.frames.map((f) => f.durationMs)).toEqual([100, 70]);
    expect(back.tags.map((t) => [t.name, t.from, t.to])).toEqual([['달리기', 0, 1]]);
    const b = back.root.children[0] as PixelLayer;
    expect(b.cels.get(back.frames[0].id)).toBe(b.cels.get(back.frames[1].id));
    expect((back.root.children[1] as PixelLayer).clip).toBe(true);
    const adj = back.root.children[2] as AdjustLayer;
    expect([adj.kind, adj.adjust.type, adj.adjust.a]).toEqual(['adjust', 'posterize', 5]);
    expect([back.colorMode, back.indexedPalette]).toEqual(['indexed', [0x090807ff, 0xffffffff]]);
  });
});
