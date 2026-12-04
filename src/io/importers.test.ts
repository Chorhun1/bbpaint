import { describe, expect, it } from 'vitest';
import { zlibSync, zipSync, strToU8 } from 'fflate';
import { readAseprite, readPxo } from './importers';
import { celOf, type GroupNode, type PixelLayer } from '../model/doc';

/** Tiny .aseprite writer for the test: RGBA, one group with one layer, 2 frames, linked cel, a tag. */
function makeAse(): Uint8Array {
  const out: number[] = [];
  const u8 = (v: number) => out.push(v & 255);
  const u16 = (v: number) => (u8(v), u8(v >> 8));
  const u32 = (v: number) => (u16(v), u16(v >>> 16));
  const str = (s: string) => {
    const b = new TextEncoder().encode(s);
    u16(b.length);
    b.forEach(u8);
  };
  const chunk = (type: number, body: () => void) => {
    const start = out.length;
    u32(0);
    u16(type);
    body();
    const size = out.length - start;
    out[start] = size & 255;
    out[start + 1] = (size >> 8) & 255;
    out[start + 2] = (size >> 16) & 255;
    out[start + 3] = size >>> 24;
  };
  const frame = (dur: number, chunks: (() => void)[]) => {
    const start = out.length;
    u32(0);
    u16(0xf1fa);
    u16(chunks.length);
    u16(dur);
    u16(0);
    u32(chunks.length);
    chunks.forEach((c) => c());
    const size = out.length - start;
    for (let k = 0; k < 4; k++) out[start + k] = (size >>> (k * 8)) & 255;
  };
  // header
  u32(0);
  u16(0xa5e0);
  u16(2);
  u16(4);
  u16(3);
  u16(32);
  u32(1);
  u16(100);
  u32(0);
  u32(0);
  u8(0);
  u8(0);
  u8(0);
  u8(0);
  u16(0);
  u8(1);
  u8(1);
  while (out.length < 128) u8(0);
  const layer = (flags: number, type: number, level: number, opacity: number, name: string) => () =>
    chunk(0x2004, () => {
      u16(flags);
      u16(type);
      u16(level);
      u16(0);
      u16(0);
      u16(1); // multiply
      u8(opacity);
      u8(0);
      u8(0);
      u8(0);
      str(name);
    });
  const cel = () =>
    chunk(0x2005, () => {
      u16(1);
      u16(1);
      u16(1);
      u8(255);
      u16(2);
      u16(0);
      for (let k = 0; k < 5; k++) u8(0);
      u16(2);
      u16(1);
      zlibSync(Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 128])).forEach(u8);
    });
  const linked = () =>
    chunk(0x2005, () => {
      u16(1);
      u16(0);
      u16(0);
      u8(255);
      u16(1);
      u16(0);
      for (let k = 0; k < 5; k++) u8(0);
      u16(0);
    });
  const tag = () =>
    chunk(0x2018, () => {
      u16(1);
      for (let k = 0; k < 8; k++) u8(0);
      u16(0);
      u16(1);
      u8(0);
      u16(0);
      for (let k = 0; k < 6; k++) u8(0);
      u8(0x11);
      u8(0x22);
      u8(0x33);
      u8(0);
      str('걷기');
    });
  frame(120, [layer(1 | 2, 1, 0, 255, 'G'), layer(1 | 2, 0, 1, 128, 'L'), cel, tag]);
  frame(80, [linked]);
  const b = Uint8Array.from(out);
  new DataView(b.buffer).setUint32(0, b.length, true);
  return b;
}

describe('aseprite import', () => {
  it('reads layers, groups, cels, linked cels and tags', () => {
    const doc = readAseprite(makeAse(), 'a');
    expect([doc.width, doc.height, doc.frames.length, doc.mode]).toEqual([4, 3, 2, 'animation']);
    expect(doc.frames.map((f) => f.durationMs)).toEqual([120, 80]);
    const g = doc.root.children[0] as GroupNode;
    expect(g.kind).toBe('group');
    const l = g.children[0] as PixelLayer;
    expect([l.name, l.opacity.toFixed(2), l.blendMode]).toEqual(['L', '0.50', 'multiply']);
    const px = celOf(doc, l).grid.read(1, 1, [0, 0, 0, 0]);
    expect([...px]).toEqual([255, 0, 0, 255]);
    expect([...celOf(doc, l).grid.read(2, 1, [0, 0, 0, 0])]).toEqual([0, 255, 0, 128]);
    expect(l.cels.get(doc.frames[0].id)).toBe(l.cels.get(doc.frames[1].id));
    expect(doc.tags.map((t) => [t.name, t.from, t.to, t.color])).toEqual([['걷기', 0, 1, '#112233']]);
  });
});

describe('pixelorama import', () => {
  it('reads data.json and raw cel data', () => {
    const W = 2, H = 2;
    const raw = new Uint8Array(W * H * 4);
    raw.set([10, 20, 30, 255], 4);
    const data = {
      size_x: W,
      size_y: H,
      fps: 10,
      layers: [
        { name: 'grp', type: 1, parent: -1, visible: true, opacity: 1, blend_mode: 0 },
        { name: 'ink', type: 0, parent: 0, visible: true, opacity: 0.5, blend_mode: 2, clipping_mask: true }
      ],
      frames: [{ duration: 2, cels: [{ opacity: 1 }, { opacity: 1 }] }],
      tags: [{ name: 'idle', color: '#ff0000ff', from: 1, to: 1 }]
    };
    const zip = zipSync({ 'data.json': strToU8(JSON.stringify(data)), 'image_data/frames/1/layer_2': raw });
    const doc = readPxo(zip, 'p');
    const grp = doc.root.children[0] as GroupNode;
    const ink = grp.children[0] as PixelLayer;
    expect([ink.name, ink.opacity, ink.blendMode, ink.clip]).toEqual(['ink', 0.5, 'multiply', true]);
    expect(doc.frames[0].durationMs).toBe(200);
    expect([...celOf(doc, ink).grid.read(1, 0, [0, 0, 0, 0])]).toEqual([10, 20, 30, 255]);
    expect(doc.tags[0]).toMatchObject({ name: 'idle', from: 0, to: 0, color: '#ff0000' });
  });
});
