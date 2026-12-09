// Writes an Aseprite (.aseprite) file: RGBA, layers and groups, frames with durations, linked
// cels and tags. Things Aseprite has no place for are baked in: a layer mask is applied to the
// layer's pixels, adjustment layers are left out and clipping is dropped (`lost` lists them).
import { zlibSync } from 'fflate';
import type { Cel, Doc, LayerNode } from '../model/doc';
import type { Blend } from '../model/blend';
import { TILE } from '../model/tiles';

const BLEND_CODE: Record<Blend, number> = { normal: 0, multiply: 1, screen: 2, overlay: 3, darken: 4, lighten: 5, add: 16, subtract: 17 };

class Out {
  buf = new Uint8Array(1 << 16);
  n = 0;
  private grow(k: number) {
    if (this.n + k <= this.buf.length) return;
    let s = this.buf.length * 2;
    while (s < this.n + k) s *= 2;
    const b = new Uint8Array(s);
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }
  u8(v: number) {
    this.grow(1);
    this.buf[this.n++] = v & 255;
  }
  u16(v: number) {
    this.u8(v);
    this.u8(v >> 8);
  }
  u32(v: number) {
    this.u16(v & 0xffff);
    this.u16((v >>> 16) & 0xffff);
  }
  zeros(k: number) {
    for (let i = 0; i < k; i++) this.u8(0);
  }
  bytes(b: Uint8Array) {
    this.grow(b.length);
    this.buf.set(b, this.n);
    this.n += b.length;
  }
  str(s: string) {
    const b = new TextEncoder().encode(s);
    this.u16(b.length);
    this.bytes(b);
  }
  at32(pos: number, v: number) {
    this.buf[pos] = v & 255;
    this.buf[pos + 1] = (v >> 8) & 255;
    this.buf[pos + 2] = (v >> 16) & 255;
    this.buf[pos + 3] = (v >>> 24) & 255;
  }
  done() {
    return this.buf.slice(0, this.n);
  }
}

export type AseLost = { adjust: number; clip: number; masks: number };

/** The cel's pixels with the layer mask applied, cut to the painted area (null when empty). */
function celImage(doc: Doc, node: LayerNode, cel: Cel): { x: number; y: number; w: number; h: number; data: Uint8Array } | null {
  const g = cel.grid;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (const [key, tile] of g.tiles) {
    const [tx, ty] = key.split(',').map(Number);
    for (let i = 3; i < tile.length; i += 4) {
      if (!tile[i]) continue;
      const p = (i - 3) / 4, x = tx * TILE + (p % TILE), y = ty * TILE + ((p / TILE) | 0);
      if (x >= doc.width || y >= doc.height) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(g.readRect({ x: x0, y: y0, w, h }).buffer);
  const m = node.mask?.enabled ? node.mask.grid : null;
  if (m) {
    const px = [0, 0, 0, 0];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (!data[o + 3]) continue;
        data[o + 3] = Math.round(data[o + 3] * (1 - m.read(x0 + x, y0 + y, px)[3] / 255));
      }
  }
  for (let o = 0; o < data.length; o += 4) if (!data[o + 3]) data[o] = data[o + 1] = data[o + 2] = 0;
  return { x: x0, y: y0, w, h, data };
}

export function writeAseprite(doc: Doc, palette: number[][] = []): { bytes: Uint8Array; lost: AseLost } {
  const lost: AseLost = { adjust: 0, clip: 0, masks: 0 };
  // layers in Aseprite order: bottom to top, each group just before its children
  const layers: { node: LayerNode; level: number }[] = [];
  const walk = (nodes: LayerNode[], level: number) => {
    for (const n of nodes) {
      if (n.kind === 'adjust' || n.kind === 'light') {
        lost.adjust++;
        continue;
      }
      if (n.clip) lost.clip++;
      if (n.mask) lost.masks++;
      layers.push({ node: n, level });
      if (n.kind === 'group') walk(n.children, level + 1);
    }
  };
  walk(doc.root.children, 0);

  const o = new Out();
  // header (128 bytes)
  o.u32(0); // file size, set at the end
  o.u16(0xa5e0);
  o.u16(doc.frames.length);
  o.u16(doc.width);
  o.u16(doc.height);
  o.u16(32);
  o.u32(1); // layer opacity is valid
  o.u16(100);
  o.u32(0);
  o.u32(0);
  o.u8(0); // transparent index
  o.zeros(3);
  o.u16(Math.max(1, palette.length));
  o.u8(1); // pixel width / height
  o.u8(1);
  o.u16(0); // grid
  o.u16(0);
  o.u16(16);
  o.u16(16);
  o.zeros(84);

  const chunk = (type: number, body: () => void) => {
    const start = o.n;
    o.u32(0);
    o.u16(type);
    body();
    o.at32(start, o.n - start);
  };

  doc.frames.forEach((frame, fi) => {
    const start = o.n;
    o.u32(0);
    o.u16(0xf1fa);
    o.u16(0); // old chunk count, set below
    o.u16(Math.max(1, Math.min(65535, Math.round(frame.durationMs))));
    o.zeros(2);
    o.u32(0); // chunk count, set below
    let chunks = 0;
    if (fi === 0) {
      // colour profile: sRGB
      chunk(0x2007, () => {
        o.u16(1);
        o.u16(0);
        o.u32(0);
        o.zeros(8);
      });
      chunks++;
      const pal = palette.length ? palette : [[0, 0, 0, 255]];
      chunk(0x2019, () => {
        o.u32(pal.length);
        o.u32(0);
        o.u32(pal.length - 1);
        o.zeros(8);
        for (const c of pal) {
          o.u16(0);
          o.u8(c[0]);
          o.u8(c[1]);
          o.u8(c[2]);
          o.u8(c[3] ?? 255);
        }
      });
      chunks++;
      for (const { node, level } of layers) {
        chunk(0x2004, () => {
          let flags = (node.visible ? 1 : 0) | (node.locked ? 0 : 2);
          if (node.kind === 'group' && node.collapsed) flags |= 32;
          o.u16(flags);
          o.u16(node.kind === 'group' ? 1 : 0);
          o.u16(level);
          o.u16(0);
          o.u16(0);
          o.u16(BLEND_CODE[node.blendMode as Blend] ?? 0);
          o.u8(Math.round(node.opacity * 255));
          o.zeros(3);
          o.str(node.name);
        });
        chunks++;
      }
      if (doc.tags.length) {
        chunk(0x2018, () => {
          o.u16(doc.tags.length);
          o.zeros(8);
          for (const tg of doc.tags) {
            o.u16(tg.from);
            o.u16(tg.to);
            o.u8(0); // forward
            o.u16(0);
            o.zeros(6);
            const hex = /^#?([0-9a-f]{6})$/i.exec(tg.color)?.[1] ?? '000000';
            o.u8(parseInt(hex.slice(0, 2), 16));
            o.u8(parseInt(hex.slice(2, 4), 16));
            o.u8(parseInt(hex.slice(4, 6), 16));
            o.u8(0);
            o.str(tg.name);
          }
        });
        chunks++;
      }
    }
    layers.forEach(({ node }, li) => {
      if (node.kind !== 'pixel') return;
      const cel = node.cels.get(frame.id);
      if (!cel) return;
      // the same cel in an earlier frame: link to it
      const first = doc.frames.findIndex((f) => node.cels.get(f.id) === cel);
      if (first >= 0 && first < fi) {
        if (!celImage(doc, node, cel)) return;
        chunk(0x2005, () => {
          o.u16(li);
          o.u16(0);
          o.u16(0);
          o.u8(255);
          o.u16(1);
          o.u16(0);
          o.zeros(5);
          o.u16(first);
        });
        chunks++;
        return;
      }
      const img = celImage(doc, node, cel);
      if (!img) return;
      chunk(0x2005, () => {
        o.u16(li);
        o.u16(img.x);
        o.u16(img.y);
        o.u8(255);
        o.u16(2);
        o.u16(0);
        o.zeros(5);
        o.u16(img.w);
        o.u16(img.h);
        o.bytes(zlibSync(img.data));
      });
      chunks++;
    });
    o.at32(start, o.n - start);
    o.buf[start + 6] = Math.min(0xffff, chunks) & 255;
    o.buf[start + 7] = (Math.min(0xffff, chunks) >> 8) & 255;
    o.at32(start + 12, chunks);
  });
  o.at32(0, o.n);
  return { bytes: o.done(), lost };
}
