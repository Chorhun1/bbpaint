// .bbp project file (ARCHITECTURE 7): a zip with manifest.json, one PNG per non-empty cel and a
// thumbnail. Reading never trusts the file: sizes are checked and unknown fields are ignored.
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { decodePng, encodePng, type Image } from './png';
import { BLEND_MODES, flatten, type Blend } from '../model/blend';
import { newId, type AdjustLayer, type LightLayer, type LayerMask, type Cel, type Doc, type Frame, type GroupNode, type LayerNode, type PixelLayer } from '../model/doc';
import { ADJUST_DEFAULTS, ADJUST_TYPES, type AdjustParams } from '../model/adjust';
import { cleanLight, type HandEdits, type LightParams } from '../model/light';
import { gridToImage, imageToGrid } from '../model/pixels';
import { nearest } from '../model/resample';
import { TileGrid } from '../model/tiles';

export const BBP_FORMAT = 'bbpaint';
export const BBP_VERSION = 1;
export const MAX_SIDE = 8192;

type NodeJson = {
  id: string;
  kind: 'pixel' | 'group' | 'adjust' | 'light';
  name: string;
  visible: boolean;
  locked: boolean;
  colorLabel: number;
  opacity: number;
  blendMode: string;
  collapsed?: boolean;
  solo?: boolean;
  /** 1.2.2 before its fix wrote marks as `pinned`: read as solo */
  pinned?: boolean;
  children?: NodeJson[];
  cels?: Record<string, string | null>; // frame id -> file name (null = empty)
  clip?: boolean;
  adjust?: AdjustParams;
  light?: LightParams;
  /** lighting layer: directions and light mask corrected by hand (PNG files, see HandEdits) */
  hand?: { normal?: string; mask?: string };
  mask?: { file: string; enabled: boolean };
};

type Manifest = {
  format: string;
  version: number;
  app: string;
  name: string;
  width: number;
  height: number;
  mode: 'image' | 'animation';
  frames: Frame[];
  activeFrame: number;
  activeLayerId: string;
  guides: Doc['guides'];
  tags?: Doc['tags'];
  colorMode?: 'rgb' | 'indexed';
  indexedPalette?: number[];
  root: NodeJson[];
  extra?: Record<string, unknown>;
};

function isEmpty(grid: TileGrid): boolean {
  for (const t of grid.tiles.values()) for (let i = 3; i < t.length; i += 4) if (t[i]) return false;
  return true;
}

export function thumbnail(doc: Doc, max = 96): Image {
  const full = { width: doc.width, height: doc.height, data: flatten(doc) };
  const k = Math.min(1, max / Math.max(doc.width, doc.height));
  if (k >= 1) {
    const up = Math.max(1, Math.floor(max / Math.max(doc.width, doc.height)));
    return nearest(full, doc.width * up, doc.height * up);
  }
  return nearest(full, Math.max(1, Math.round(doc.width * k)), Math.max(1, Math.round(doc.height * k)));
}

export function writeBbp(doc: Doc, extra: Record<string, unknown> = {}): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const written = new Map<Cel, string>(); // linked cels (shared between frames) are stored once
  const saveMask = (id: string, grid: TileGrid, enabled: boolean) => {
    const file = `masks/${id}.png`;
    files[file] = encodePng(gridToImage(grid));
    return { file, enabled };
  };
  const nodeJson = (n: LayerNode): NodeJson => {
    const base = {
      id: n.id,
      kind: n.kind,
      name: n.name,
      visible: n.visible,
      locked: n.locked,
      colorLabel: n.colorLabel,
      opacity: n.opacity,
      blendMode: n.blendMode,
      ...(n.clip ? { clip: true } : {}),
      ...(n.solo ? { solo: true } : {}),
      ...(n.mask ? { mask: saveMask(n.id, n.mask.grid, n.mask.enabled) } : {})
    };
    if (n.kind === 'group') return { ...base, collapsed: n.collapsed, children: n.children.map(nodeJson) };
    if (n.kind === 'adjust') return { ...base, adjust: { ...n.adjust } };
    if (n.kind === 'light') {
      const h = n.hand && n.hand.w === doc.width && n.hand.h === doc.height ? n.hand : null;
      const hand: NodeJson['hand'] = {};
      if (h?.normal) {
        hand.normal = `light/${n.id}_normal.png`;
        files[hand.normal] = encodePng({ width: h.w, height: h.h, data: new Uint8ClampedArray(h.normal) });
      }
      if (h?.mask) {
        hand.mask = `light/${n.id}_mask.png`;
        const data = new Uint8ClampedArray(h.w * h.h * 4);
        for (let i = 0; i < h.w * h.h; i++) {
          data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = h.mask[i * 2];
          data[i * 4 + 3] = h.mask[i * 2 + 1] ? 255 : 0;
        }
        files[hand.mask] = encodePng({ width: h.w, height: h.h, data });
      }
      return { ...base, light: { ...n.light }, ...(hand.normal || hand.mask ? { hand } : {}) };
    }
    const cels: Record<string, string | null> = {};
    for (const f of doc.frames) {
      const cel = n.cels.get(f.id);
      if (!cel || isEmpty(cel.grid)) {
        cels[f.id] = null;
        continue;
      }
      const known = written.get(cel);
      if (known) {
        cels[f.id] = known;
        continue;
      }
      const file = `cels/${n.id}_${f.id}.png`;
      files[file] = encodePng(gridToImage(cel.grid));
      written.set(cel, file);
      cels[f.id] = file;
    }
    return { ...base, cels };
  };
  const manifest: Manifest = {
    format: BBP_FORMAT,
    version: BBP_VERSION,
    app: 'bbpaint',
    name: doc.name,
    width: doc.width,
    height: doc.height,
    mode: doc.mode,
    frames: doc.frames.map((f) => ({ ...f })),
    activeFrame: doc.activeFrame,
    activeLayerId: doc.activeLayerId,
    guides: doc.guides.map((g) => ({ ...g })),
    tags: doc.tags.map((t) => ({ ...t })),
    ...(doc.colorMode === 'indexed' && doc.indexedPalette ? { colorMode: 'indexed' as const, indexedPalette: [...doc.indexedPalette] } : {}),
    root: doc.root.children.map(nodeJson),
    extra
  };
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 1));
  files['thumb.png'] = encodePng(thumbnail(doc));
  // PNGs are already compressed; store them as-is.
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const [k, v] of Object.entries(files)) entries[k] = [v, { level: k.endsWith('.png') ? 0 : 6 }];
  return zipSync(entries);
}

export class BbpError extends Error {}

export function readBbp(bytes: Uint8Array): { doc: Doc; extra: Record<string, unknown> } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new BbpError('files.notBbp');
  }
  const mf = files['manifest.json'];
  if (!mf) throw new BbpError('files.notBbp');
  let m: Manifest;
  try {
    m = JSON.parse(strFromU8(mf));
  } catch {
    throw new BbpError('files.brokenManifest');
  }
  if (m.format !== BBP_FORMAT) throw new BbpError('files.notBbp');
  if (m.version > BBP_VERSION) throw new BbpError('files.newerVersion');
  const W = m.width | 0, H = m.height | 0;
  if (W < 1 || H < 1 || W > MAX_SIDE || H > MAX_SIDE) throw new BbpError('files.badSize');
  const frames: Frame[] = Array.isArray(m.frames) && m.frames.length ? m.frames.map((f) => ({ id: String(f.id), durationMs: Number(f.durationMs) || 100 })) : [{ id: newId('frame'), durationMs: 100 }];

  const loadedCels = new Map<string, Cel>();
  const loadMask = (m: NodeJson['mask']): { mask?: LayerMask } => {
    if (!m || typeof m.file !== 'string' || !files[m.file]) return {};
    const img = decodePng(files[m.file]);
    if (!img || img.width !== W || img.height !== H) return {};
    return { mask: { grid: imageToGrid(img), enabled: m.enabled !== false } };
  };
  const node = (j: NodeJson): LayerNode => {
    const base = {
      id: String(j.id || newId('layer')),
      name: String(j.name ?? ''),
      visible: j.visible !== false,
      locked: !!j.locked,
      colorLabel: Math.max(0, Math.min(16, j.colorLabel | 0)),
      opacity: Math.max(0, Math.min(1, Number.isFinite(j.opacity) ? j.opacity : 1)),
      blendMode: (BLEND_MODES as readonly string[]).includes(j.blendMode) ? (j.blendMode as Blend) : ('normal' as Blend),
      ...(j.clip ? { clip: true } : {}),
      ...(j.solo || j.pinned ? { solo: true } : {}),
      ...loadMask(j.mask)
    };
    if (j.kind === 'adjust') {
      const a = j.adjust;
      const type = a && (ADJUST_TYPES as readonly string[]).includes(a.type) ? a.type : 'hsv';
      const num = (v: unknown, d: number) => (Number.isFinite(v) ? Number(v) : d);
      const def = ADJUST_DEFAULTS[type];
      return { ...base, kind: 'adjust', adjust: { type, a: num(a?.a, def.a), b: num(a?.b, def.b), c: num(a?.c, def.c) } } as AdjustLayer;
    }
    if (j.kind === 'light') {
      const img = (f: unknown) => (typeof f === 'string' && files[f] ? decodePng(files[f]) : null);
      const ni = img(j.hand?.normal), mi = img(j.hand?.mask);
      let hand: HandEdits | undefined;
      const fits = (i: Image | null): i is Image => !!i && i.width === W && i.height === H;
      if (fits(ni) || fits(mi)) {
        let mask: Uint8Array | null = null;
        if (fits(mi)) {
          mask = new Uint8Array(W * H * 2);
          for (let i = 0; i < W * H; i++) {
            mask[i * 2] = mi.data[i * 4];
            mask[i * 2 + 1] = mi.data[i * 4 + 3] ? 1 : 0;
          }
        }
        hand = { w: W, h: H, ver: 1, normal: fits(ni) ? new Uint8Array(ni.data) : null, mask };
      }
      return { ...base, kind: 'light', light: cleanLight(j.light), ...(hand ? { hand } : {}) } as LightLayer;
    }
    if (j.kind === 'group') return { ...base, kind: 'group', collapsed: !!j.collapsed, children: (j.children ?? []).map(node) };
    const cels = new Map<string, Cel>();
    for (const f of frames) {
      const file = j.cels?.[f.id];
      const shared = file ? loadedCels.get(file) : undefined;
      if (shared) {
        cels.set(f.id, shared);
        continue;
      }
      let grid = new TileGrid(W, H);
      if (file && files[file]) {
        const img = decodePng(files[file]);
        if (img && img.width === W && img.height === H) grid = imageToGrid(img);
      }
      const cel = { id: newId('cel'), grid };
      if (file) loadedCels.set(file, cel);
      cels.set(f.id, cel);
    }
    return { ...base, kind: 'pixel', cels } as PixelLayer;
  };
  const children = (m.root ?? []).map(node);
  const root: GroupNode = { kind: 'group', id: newId('group'), name: 'root', visible: true, locked: false, colorLabel: 0, opacity: 1, blendMode: 'normal', collapsed: false, children };
  const ids = new Set<string>();
  const collect = (ns: LayerNode[]): void => ns.forEach((n) => (ids.add(n.id), n.kind === 'group' && collect(n.children)));
  collect(children);
  const firstPixel = (ns: LayerNode[]): string | null => {
    for (let i = ns.length - 1; i >= 0; i--) {
      const n = ns[i];
      if (n.kind === 'pixel') return n.id;
      if (n.kind !== 'group') continue;
      const inner = firstPixel(n.children);
      if (inner) return inner;
    }
    return null;
  };
  const doc: Doc = {
    id: newId('doc'),
    name: String(m.name || ''),
    width: W,
    height: H,
    mode: m.mode === 'animation' ? 'animation' : 'image',
    frames,
    activeFrame: Math.max(0, Math.min(frames.length - 1, m.activeFrame | 0)),
    root,
    activeLayerId: ids.has(m.activeLayerId) ? m.activeLayerId : (firstPixel(children) ?? children[0]?.id ?? ''),
    selection: null,
    ...(m.colorMode === 'indexed' && Array.isArray(m.indexedPalette) && m.indexedPalette.length
      ? { colorMode: 'indexed' as const, indexedPalette: m.indexedPalette.filter((v) => Number.isFinite(v)).map((v) => v >>> 0).slice(0, 256) }
      : {}),
    tags: Array.isArray(m.tags) ? m.tags.filter((t) => t && Number.isFinite(t.from) && Number.isFinite(t.to)).map((t) => ({ id: newId('tag'), name: String(t.name ?? ''), color: String(t.color ?? '#4a9cf0'), from: Math.max(0, t.from | 0), to: Math.min(frames.length - 1, t.to | 0) })) : [],
    guides: Array.isArray(m.guides) ? m.guides.filter((g) => g && (g.axis === 'x' || g.axis === 'y')).map((g) => ({ id: newId('guide'), axis: g.axis, pos: Number(g.pos) || 0 })) : []
  };
  return { doc, extra: m.extra ?? {} };
}

/** A new document from a flat image (PNG/JPG/WebP open). */
/** A new animation from a list of pictures (GIF, video, sprite sheet, numbered PNGs). */
export function docFromFrames(list: { img: Image; delayMs: number }[], name: string, layerName: string): Doc {
  const doc = docFromImage(list[0].img, name, layerName);
  const layer = doc.root.children[0] as PixelLayer;
  doc.mode = 'animation';
  doc.frames = [];
  layer.cels = new Map();
  for (const f of list) {
    if (f.img.width !== doc.width || f.img.height !== doc.height) continue;
    const fr: Frame = { id: newId('frame'), durationMs: Math.max(10, Math.min(60000, Math.round(f.delayMs))) };
    doc.frames.push(fr);
    layer.cels.set(fr.id, { id: newId('cel'), grid: imageToGrid(f.img) });
  }
  return doc;
}

export function docFromImage(img: Image, name: string, layerName: string): Doc {
  if (img.width > MAX_SIDE || img.height > MAX_SIDE) throw new BbpError('files.badSize');
  const frame: Frame = { id: newId('frame'), durationMs: 100 };
  const layer: PixelLayer = {
    kind: 'pixel',
    id: newId('layer'),
    name: layerName,
    visible: true,
    locked: false,
    colorLabel: 0,
    opacity: 1,
    blendMode: 'normal',
    cels: new Map([[frame.id, { id: newId('cel'), grid: imageToGrid(img) }]])
  };
  return {
    id: newId('doc'),
    name,
    width: img.width,
    height: img.height,
    mode: 'image',
    frames: [frame],
    activeFrame: 0,
    root: { kind: 'group', id: newId('group'), name: 'root', visible: true, locked: false, colorLabel: 0, opacity: 1, blendMode: 'normal', collapsed: false, children: [layer] },
    activeLayerId: layer.id,
    selection: null,
    guides: [],
    tags: []
  };
}
