// Export pipeline (like Pixelorama's export dialog): which frames and layers, in what order, cropped
// and scaled how, and the files that come out (names, tag folders, spritesheet layout, JSON).
import { flatten } from '../model/blend';
import type { GroupNode, LayerNode } from '../model/doc';
import { cropImage, opaqueBounds } from '../model/pixels';
import { resample, scaleInt } from '../model/resample';
import type { Image } from '../io/png';
import type { AnimFrame } from '../io/gif';
import { editor as ed, type ExportCfg, type SheetOrient } from './state.svelte';

export type OutFrame = AnimFrame & { index: number };
/** One picture set: all of it, or one layer when layers are exported separately. */
export type FrameSet = { layer: string | null; frames: OutFrame[] };

/** Frame indexes an export covers, in export order (direction applied). */
export function exportFrames(range = 'all', direction: ExportCfg['direction'] = 'forward'): number[] {
  const d = ed.doc;
  const all = d.frames.map((_, i) => i);
  let list: number[];
  if (d.mode !== 'animation' || range === 'current') list = [d.activeFrame];
  else if (range === 'range' && ed.frameRange) {
    const [a, b] = ed.frameRange;
    list = all.slice(Math.min(a, b), Math.max(a, b) + 1);
  } else {
    const tag = d.tags.find((tg) => tg.id === range);
    list = tag ? all.slice(tag.from, tag.to + 1) : all;
  }
  if (direction === 'backward') list = [...list].reverse();
  else if (direction === 'pingpong' && list.length > 2) list = [...list, ...list.slice(1, -1).reverse()];
  return list;
}

/** The layers to show: everything, only the selected layers (and what is inside them), or one layer. */
function layerTree(cfg: ExportCfg, only: LayerNode | null): GroupNode {
  const d = ed.doc;
  if (only) return { ...d.root, children: [only] };
  if ((cfg.layers ?? 'visible') === 'visible') return d.root;
  const keep = ed.selectedLayers;
  const filter = (nodes: LayerNode[]): LayerNode[] =>
    nodes.flatMap((n) => {
      if (keep.has(n.id)) return [n];
      if (n.kind === 'group') {
        const kids = filter(n.children);
        return kids.length ? [{ ...n, children: kids } as LayerNode] : [];
      }
      return [];
    });
  return { ...d.root, children: filter(d.root.children) };
}

/** Layers exported one by one ("split layers"): the visible picture layers, bottom to top. */
export function splitTargets(): LayerNode[] {
  const out: LayerNode[] = [];
  const walk = (ns: LayerNode[]) =>
    ns.forEach((n) => {
      if (!n.visible) return;
      if (n.kind === 'group') walk(n.children);
      else if (n.kind === 'pixel') out.push(n);
    });
  walk(ed.doc.root.children);
  return out;
}

function frameImage(i: number, root: GroupNode): Image {
  const d = ed.doc;
  if (root === d.root) return { width: d.width, height: d.height, data: ed.frameImage(i)! };
  const keep = d.activeFrame;
  d.activeFrame = i;
  try {
    return { width: d.width, height: d.height, data: flatten(d, root) };
  } finally {
    d.activeFrame = keep;
  }
}

/** Resize with the chosen method; whole-number enlargements stay crisp. */
export function scaleImage(img: Image, k: number, interp: ExportCfg['interp'] = 'nearest'): Image {
  if (k === 1) return img;
  if (interp === 'nearest' && Number.isInteger(k) && k > 1) return scaleInt(img, k);
  const W = Math.max(1, Math.round(img.width * k)), H = Math.max(1, Math.round(img.height * k));
  return resample(img, W, H, interp ?? 'nearest');
}

/** The pictures to export: per set (all, or one per layer), per frame, cropped and scaled. */
export function exportSets(cfg: ExportCfg): FrameSet[] {
  const d = ed.doc;
  const list = exportFrames(cfg.range, cfg.direction);
  const targets: (LayerNode | null)[] = cfg.splitLayers ? splitTargets() : [null];
  const crop = cfg.crop ?? (cfg.trim ? 'content' : 'none');
  const sel = d.selection;
  return targets.map((only) => {
    const root = layerTree(cfg, only);
    let imgs = list.map((i) => frameImage(i, root));
    if (cfg.eraseOutside && sel) {
      imgs = imgs.map((img) => {
        const data = new Uint8ClampedArray(img.data);
        for (let p = 0; p < d.width * d.height; p++) if (!sel.mask[p]) data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = data[p * 4 + 3] = 0;
        return { ...img, data };
      });
    }
    // one box for every frame, so the animation does not jump
    let box: { x: number; y: number; w: number; h: number } | null = null;
    if (crop === 'selection' && sel?.bounds) box = sel.bounds;
    else if (crop === 'content') {
      let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      for (const img of imgs) {
        const b = opaqueBounds(img);
        if (!b) continue;
        x0 = Math.min(x0, b.x);
        y0 = Math.min(y0, b.y);
        x1 = Math.max(x1, b.x + b.w);
        y1 = Math.max(y1, b.y + b.h);
      }
      if (x1 >= 0) box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    const k = Math.max(0.01, Math.min(20, cfg.scale || 1));
    return {
      layer: only ? only.name : null,
      frames: imgs.map((img, n) => ({ img: scaleImage(box ? cropImage(img, box) : img, k, cfg.interp), delayMs: d.frames[list[n]].durationMs, index: list[n] }))
    };
  });
}

/** Tag a frame belongs to (the first one), for file names and folders. */
export function tagOf(index: number): string | null {
  return ed.doc.tags.find((tg) => index >= tg.from && index <= tg.to)?.name ?? null;
}

const clean = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_');

/** Splits "C:\\a\\b.png" into folder, name without extension and extension. */
export function pathParts(path: string): { dir: string; stem: string; ext: string } {
  const cut = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  const dir = cut >= 0 ? path.slice(0, cut) : '';
  const name = path.slice(cut + 1);
  const dot = name.lastIndexOf('.');
  return { dir, stem: dot > 0 ? name.slice(0, dot) : name, ext: dot > 0 ? name.slice(dot + 1) : '' };
}

export const joinPath = (dir: string, name: string) => (dir ? `${dir}${dir.includes('/') && !dir.includes('\\') ? '/' : '\\'}${name}` : name);

/** File name of one exported frame: name[_layer][_tag]_001.png, or in a folder per tag. */
export function frameFileName(cfg: ExportCfg, base: string, set: FrameSet, f: OutFrame, n: number, count: number): string {
  const { dir, stem, ext } = pathParts(base);
  const sep = cfg.separator ?? '_';
  const tag = tagOf(f.index);
  const parts = [stem];
  if (set.layer) parts.push(clean(set.layer));
  if (cfg.tagInName && tag) parts.push(clean(tag));
  if (count > 1) parts.push(String(n + 1).padStart(Math.max(3, String(count).length), '0'));
  const folder = cfg.folderPerTag && tag ? joinPath(dir, clean(tag)) : dir;
  return joinPath(folder, `${parts.join(sep)}.${ext || 'png'}`);
}

/** File for one whole set (GIF, APNG, spritesheet): name[_layer].ext */
export function setFileName(cfg: ExportCfg, base: string, set: FrameSet): string {
  if (!set.layer) return base;
  const { dir, stem, ext } = pathParts(base);
  return joinPath(dir, `${stem}${cfg.separator ?? '_'}${clean(set.layer)}.${ext}`);
}

/** Where each frame goes in a spritesheet: column and row per frame, and the grid size. */
export function sheetCells(n: number, orient: SheetOrient, lines: number, frameIdx: number[]): { cells: [number, number][]; cols: number; rows: number } {
  const L = Math.max(1, Math.min(n, Math.round(lines) || 1));
  const cells: [number, number][] = [];
  if (orient === 'rows' || orient === 'cols') {
    const per = Math.ceil(n / L); // frames per line
    for (let i = 0; i < n; i++) {
      const a = i % per, b = Math.floor(i / per);
      cells.push(orient === 'rows' ? [a, b] : [b, a]);
    }
    return orient === 'rows' ? { cells, cols: per, rows: Math.ceil(n / per) } : { cells, cols: Math.ceil(n / per), rows: per };
  }
  // one line per tag (frames outside every tag share a last line)
  const lineOf = new Map<string, number>();
  const pos: number[] = [];
  let longest = 0;
  for (let i = 0; i < n; i++) {
    const key = tagOf(frameIdx[i]) ?? '\u0000';
    if (!lineOf.has(key)) lineOf.set(key, lineOf.size);
    const line = lineOf.get(key)!;
    pos[line] = (pos[line] ?? 0) + 1;
    longest = Math.max(longest, pos[line]);
    const k = pos[line] - 1;
    cells.push(orient === 'tagRows' ? [k, line] : [line, k]);
  }
  const lines2 = lineOf.size;
  return orient === 'tagRows' ? { cells, cols: longest, rows: lines2 } : { cells, cols: lines2, rows: longest };
}

/** Packs frames into one picture, plus Aseprite-style JSON describing it. */
export function buildSheet(cfg: ExportCfg, set: FrameSet, imageName: string): { img: Image; json: string } {
  const frames = set.frames;
  const n = frames.length;
  const fw = frames[0].img.width, fh = frames[0].img.height;
  const pad = Math.max(0, Math.min(64, cfg.sheetPad ?? 0));
  const orient = cfg.sheetOrient ?? (cfg.sheetLayout === 'column' ? 'cols' : 'rows');
  const lines = cfg.sheetLines ?? (cfg.sheetLayout === 'grid' ? Math.ceil(n / (cfg.sheetCols ?? n)) : 1);
  const { cells, cols, rows } = sheetCells(n, orient, lines, frames.map((f) => f.index));
  const W = cols * fw + (cols - 1) * pad, H = rows * fh + (rows - 1) * pad;
  const data = new Uint8ClampedArray(Math.max(1, W * H) * 4);
  const meta: unknown[] = [];
  frames.forEach((f, i) => {
    const [cx, cy] = cells[i];
    const x = cx * (fw + pad), y = cy * (fh + pad);
    for (let r = 0; r < fh; r++) data.set(f.img.data.subarray(r * fw * 4, (r + 1) * fw * 4), ((y + r) * W + x) * 4);
    meta.push(frameMeta(`${pathParts(imageName).stem} ${f.index + 1}`, f, { x, y, w: fw, h: fh }));
  });
  return { img: { width: W, height: H, data }, json: jsonDoc(cfg, frames, imageName, { w: W, h: H }, meta) };
}

function frameMeta(filename: string, f: OutFrame, frame: { x: number; y: number; w: number; h: number }) {
  return {
    filename,
    frame,
    rotated: false,
    trimmed: false,
    spriteSourceSize: { x: 0, y: 0, w: frame.w, h: frame.h },
    sourceSize: { w: frame.w, h: frame.h },
    duration: f.delayMs
  };
}

/** Aseprite-style JSON (array form) with frame tags in export order. */
function jsonDoc(cfg: ExportCfg, frames: OutFrame[], image: string, size: { w: number; h: number }, meta: unknown[]): string {
  const tags: { name: string; from: number; to: number; direction: string; color: string }[] = [];
  for (const tg of ed.doc.tags) {
    const at = frames.map((f, i) => (f.index >= tg.from && f.index <= tg.to ? i : -1)).filter((i) => i >= 0);
    if (at.length) tags.push({ name: tg.name, from: at[0], to: at[at.length - 1], direction: cfg.direction ?? 'forward', color: tg.color });
  }
  return JSON.stringify(
    { frames: meta, meta: { app: 'bbpaint', image, format: 'RGBA8888', size, scale: String(cfg.scale), frameTags: tags } },
    null,
    2
  );
}

/** JSON for exports that are not a sheet: one entry per written file. */
export function framesJson(cfg: ExportCfg, set: FrameSet, files: string[]): string {
  const meta = set.frames.map((f, i) => frameMeta(pathParts(files[i] ?? files[0]).stem + '.' + (pathParts(files[i] ?? files[0]).ext || 'png'), f, { x: 0, y: 0, w: f.img.width, h: f.img.height }));
  const f0 = set.frames[0];
  return jsonDoc(cfg, set.frames, files.length === 1 ? files[0].split(/[\\/]/).pop()! : '', { w: f0.img.width, h: f0.img.height }, meta);
}

