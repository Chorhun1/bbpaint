// Opening other editors' project files: Aseprite (.aseprite / .ase) and Pixelorama 1.0+ (.pxo).
// Layers, groups, visibility, opacity, blend modes, frames, durations, linked cels and tags are kept.
import { strFromU8, unzipSync, unzlibSync } from 'fflate';
import { newId, type Cel, type Doc, type Frame, type GroupNode, type LayerNode, type PixelLayer, type Tag } from '../model/doc';
import type { Blend } from '../model/blend';
import { TileGrid } from '../model/tiles';

export class ImportError extends Error {}

const MAX_SIDE = 8192;

function group(name: string): GroupNode {
  return { kind: 'group', id: newId('group'), name, visible: true, locked: false, colorLabel: 0, opacity: 1, blendMode: 'normal', collapsed: false, children: [] };
}
function pixel(name: string): PixelLayer {
  return { kind: 'pixel', id: newId('layer'), name, visible: true, locked: false, colorLabel: 0, opacity: 1, blendMode: 'normal', cels: new Map() };
}

function finish(name: string, W: number, H: number, frames: Frame[], root: GroupNode, tags: Tag[]): Doc {
  // every pixel layer gets a cel in every frame
  const fill = (g: GroupNode) =>
    g.children.forEach((n) => {
      if (n.kind === 'group') fill(n);
      else if (n.kind === 'pixel') for (const f of frames) if (!n.cels.has(f.id)) n.cels.set(f.id, { id: newId('cel'), grid: new TileGrid(W, H) });
    });
  fill(root);
  const top = (g: GroupNode): string | null => {
    for (let i = g.children.length - 1; i >= 0; i--) {
      const n = g.children[i];
      if (n.kind === 'pixel') return n.id;
      if (n.kind === 'group') {
        const inner = top(n);
        if (inner) return inner;
      }
    }
    return null;
  };
  return {
    id: newId('doc'),
    name,
    width: W,
    height: H,
    mode: frames.length > 1 ? 'animation' : 'image',
    frames,
    activeFrame: 0,
    root,
    activeLayerId: top(root) ?? '',
    selection: null,
    guides: [],
    tags
  };
}

// ---------- Aseprite ----------
const ASE_BLEND: Record<number, Blend> = { 0: 'normal', 1: 'multiply', 2: 'screen', 3: 'overlay', 4: 'darken', 5: 'lighten', 16: 'add', 17: 'subtract' };

export function isAseprite(b: Uint8Array): boolean {
  return b.length >= 128 && b[4] === 0xe0 && b[5] === 0xa5;
}

export function readAseprite(bytes: Uint8Array, name: string): Doc {
  if (!isAseprite(bytes)) throw new ImportError('files.notAseprite');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u8 = (o: number) => bytes[o];
  const u16 = (o: number) => dv.getUint16(o, true);
  const i16 = (o: number) => dv.getInt16(o, true);
  const u32 = (o: number) => dv.getUint32(o, true);
  const str = (o: number): [string, number] => {
    const n = u16(o);
    return [new TextDecoder().decode(bytes.subarray(o + 2, o + 2 + n)), o + 2 + n];
  };
  const frameCount = u16(6), W = u16(8), H = u16(10), depth = u16(12);
  const layerOpacityValid = (u32(14) & 1) !== 0;
  const transparentIndex = u8(28);
  if (!W || !H || W > MAX_SIDE || H > MAX_SIDE) throw new ImportError('files.badSize');
  if (![32, 16, 8].includes(depth)) throw new ImportError('files.notAseprite');
  const bpp = depth / 8;
  const palette: number[][] = [];
  const root = group('root');
  const layers: { node: LayerNode; level: number }[] = [];
  const pixelOf: (PixelLayer | null)[] = []; // layer index -> pixel layer (null for groups)
  const frames: Frame[] = [];
  const tags: Tag[] = [];
  const parents: GroupNode[] = [root];

  const toRgba = (src: Uint8Array, w: number, h: number, opacity: number): Uint8ClampedArray => {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      if (bpp === 4) {
        r = src[i * 4];
        g = src[i * 4 + 1];
        b = src[i * 4 + 2];
        a = src[i * 4 + 3];
      } else if (bpp === 2) {
        r = g = b = src[i * 2];
        a = src[i * 2 + 1];
      } else {
        const idx = src[i];
        const c = palette[idx];
        if (idx !== transparentIndex && c) [r, g, b, a] = c;
      }
      out.set([r, g, b, Math.round((a * opacity) / 255)], i * 4);
    }
    return out;
  };

  let p = 128;
  for (let fi = 0; fi < frameCount && p < bytes.length; fi++) {
    const frameStart = p;
    const frameBytes = u32(p);
    if (u16(p + 4) !== 0xf1fa) throw new ImportError('files.notAseprite');
    const oldChunks = u16(p + 6);
    const duration = u16(p + 8) || 100;
    const newChunks = u32(p + 12);
    const chunks = newChunks || oldChunks;
    const frame: Frame = { id: newId('frame'), durationMs: duration };
    frames.push(frame);
    p += 16;
    for (let c = 0; c < chunks && p < frameStart + frameBytes; c++) {
      const size = u32(p), type = u16(p + 4);
      const d = p + 6;
      if (type === 0x2004) {
        // layer
        const flags = u16(d), ltype = u16(d + 2), level = u16(d + 4), blend = u16(d + 10), opacity = u8(d + 12);
        const [lname] = str(d + 16);
        const node: LayerNode = ltype === 1 ? group(lname) : pixel(lname);
        node.visible = (flags & 1) !== 0;
        node.locked = (flags & 2) === 0;
        node.opacity = layerOpacityValid ? opacity / 255 : 1;
        node.blendMode = ASE_BLEND[blend] ?? 'normal';
        if (ltype === 1) (node as GroupNode).collapsed = (flags & 32) !== 0;
        const parent = parents[Math.min(level, parents.length - 1)];
        parent.children.push(node);
        parents.length = level + 1;
        if (node.kind === 'group') parents.push(node);
        layers.push({ node, level });
        pixelOf.push(node.kind === 'pixel' ? node : null);
      } else if (type === 0x2005) {
        // cel
        const li = u16(d), x = i16(d + 2), y = i16(d + 4), op = u8(d + 6), ctype = u16(d + 7);
        const layer = pixelOf[li];
        if (layer) {
          if (ctype === 1) {
            const link = frames[u16(d + 16)];
            const shared = link && layer.cels.get(link.id);
            if (shared) layer.cels.set(frame.id, shared);
          } else if (ctype === 0 || ctype === 2) {
            const w = u16(d + 16), h = u16(d + 18);
            const raw = bytes.subarray(d + 20, p + size);
            let px: Uint8Array;
            try {
              px = ctype === 2 ? unzlibSync(raw) : raw;
            } catch {
              px = new Uint8Array(w * h * bpp);
            }
            const rgba = toRgba(px, w, h, op);
            const grid = new TileGrid(W, H);
            for (let yy = 0; yy < h; yy++)
              for (let xx = 0; xx < w; xx++) {
                const X = x + xx, Y = y + yy;
                if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
                const o = (yy * w + xx) * 4;
                if (rgba[o + 3]) grid.write(X, Y, rgba.subarray(o, o + 4));
              }
            layer.cels.set(frame.id, { id: newId('cel'), grid } as Cel);
          }
        }
      } else if (type === 0x2019) {
        // palette
        const first = u32(d + 4), last = u32(d + 8);
        let q = d + 20;
        for (let i = first; i <= last && q < p + size; i++) {
          const flags = u16(q);
          palette[i] = [u8(q + 2), u8(q + 3), u8(q + 4), u8(q + 5)];
          q += 6;
          if (flags & 1) q = str(q)[1];
        }
      } else if (type === 0x0004 || type === 0x0011) {
        // old palette
        const packets = u16(d);
        let q = d + 2, idx = 0;
        for (let k = 0; k < packets; k++) {
          idx += u8(q);
          const n = u8(q + 1) || 256;
          q += 2;
          for (let i = 0; i < n; i++, idx++, q += 3) {
            const s = type === 0x0011 ? 4 : 1; // 0x0011 stores 0..63
            if (!palette[idx]) palette[idx] = [Math.min(255, u8(q) * s), Math.min(255, u8(q + 1) * s), Math.min(255, u8(q + 2) * s), 255];
          }
        }
      } else if (type === 0x2018) {
        // tags
        const n = u16(d);
        let q = d + 10;
        for (let i = 0; i < n; i++) {
          const from = u16(q), to = u16(q + 2);
          const r = u8(q + 13), g = u8(q + 14), b = u8(q + 15);
          const [tname, next] = str(q + 17);
          tags.push({ id: newId('tag'), name: tname, color: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, from, to });
          q = next;
        }
      }
      p += size;
    }
    p = frameStart + frameBytes;
  }
  if (!frames.length) throw new ImportError('files.notAseprite');
  for (const tg of tags) {
    tg.from = Math.max(0, Math.min(frames.length - 1, tg.from));
    tg.to = Math.max(tg.from, Math.min(frames.length - 1, tg.to));
  }
  void layers;
  return finish(name, W, H, frames, root, tags);
}

// ---------- Pixelorama ----------
const PXO_BLEND: Record<number, Blend> = { 0: 'normal', 1: 'darken', 2: 'multiply', 5: 'lighten', 6: 'screen', 8: 'add', 9: 'overlay', 14: 'subtract' };

type PxoLayer = { name?: string; visible?: boolean; locked?: boolean; opacity?: number; blend_mode?: number; type?: number; parent?: number; clipping_mask?: boolean };
type PxoData = {
  size_x?: number;
  size_y?: number;
  fps?: number;
  layers?: PxoLayer[];
  frames?: { duration?: number; cels?: { opacity?: number }[] }[];
  tags?: { name?: string; color?: string; from?: number; to?: number }[];
};

export function isZip(b: Uint8Array): boolean {
  return b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;
}

export function readPxo(bytes: Uint8Array, name: string): Doc {
  if (!isZip(bytes)) throw new ImportError('files.oldPxo');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new ImportError('files.oldPxo');
  }
  if (!files['data.json']) throw new ImportError('files.oldPxo');
  const data = JSON.parse(strFromU8(files['data.json'])) as PxoData;
  const W = data.size_x ?? 0, H = data.size_y ?? 0;
  if (!W || !H || W > MAX_SIDE || H > MAX_SIDE) throw new ImportError('files.badSize');
  const fps = data.fps && data.fps > 0 ? data.fps : 6;
  const frames: Frame[] = (data.frames ?? []).map((f) => ({ id: newId('frame'), durationMs: Math.max(10, Math.round(((f.duration ?? 1) * 1000) / fps)) }));
  if (!frames.length) frames.push({ id: newId('frame'), durationMs: 100 });
  const root = group('root');
  const nodes: LayerNode[] = (data.layers ?? []).map((l) => {
    const n: LayerNode = l.type === 1 ? group(l.name ?? '') : pixel(l.name ?? '');
    n.visible = l.visible !== false;
    n.locked = !!l.locked;
    n.opacity = Math.max(0, Math.min(1, l.opacity ?? 1));
    n.blendMode = PXO_BLEND[l.blend_mode ?? 0] ?? 'normal';
    if (l.clipping_mask) n.clip = true;
    return n;
  });
  // layers are listed bottom to top; "parent" is the index of the group holding them
  (data.layers ?? []).forEach((l, i) => {
    const parent = l.parent !== undefined && l.parent >= 0 ? nodes[l.parent] : null;
    (parent?.kind === 'group' ? parent : root).children.push(nodes[i]);
  });
  const entry = (fi: number, li: number) => files[`image_data/frames/${fi + 1}/layer_${li + 1}`];
  frames.forEach((f, fi) => {
    nodes.forEach((n, li) => {
      if (n.kind !== 'pixel') return;
      const raw = entry(fi, li);
      const grid = new TileGrid(W, H);
      if (raw && raw.length >= W * H * 4) {
        const op = data.frames?.[fi]?.cels?.[li]?.opacity ?? 1;
        const px = [0, 0, 0, 0];
        for (let i = 0; i < W * H; i++) {
          const a = raw[i * 4 + 3];
          if (!a) continue;
          px[0] = raw[i * 4];
          px[1] = raw[i * 4 + 1];
          px[2] = raw[i * 4 + 2];
          px[3] = Math.round(a * op);
          grid.write(i % W, Math.floor(i / W), px);
        }
      }
      n.cels.set(f.id, { id: newId('cel'), grid });
    });
  });
  const tags: Tag[] = (data.tags ?? []).map((tg) => {
    const from = Math.max(0, Math.min(frames.length - 1, (tg.from ?? 1) - 1));
    const color = typeof tg.color === 'string' && /^#?[0-9a-f]{6}/i.test(tg.color) ? `#${tg.color.replace('#', '').slice(0, 6)}` : '#4a9cf0';
    return { id: newId('tag'), name: tg.name ?? '', color, from, to: Math.max(from, Math.min(frames.length - 1, (tg.to ?? 1) - 1)) };
  });
  return finish(name, W, H, frames, root, tags);
}
