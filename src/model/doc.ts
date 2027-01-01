// Document model (ARCHITECTURE 3): layer tree x frames. A cel is one layer's pixels in one frame.
import { TILE, TileGrid } from './tiles';
import type { Blend } from './blend';
import type { Selection } from './selection';
import type { AdjustParams } from './adjust';
import type { HandEdits, LightParams } from './light';

let seq = 0;
export const newId = (prefix: string): string =>
  `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export type BlendMode = Blend;

export type Cel = { id: string; grid: TileGrid };
export type Frame = { id: string; durationMs: number };

type NodeBase = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  colorLabel: number; // 0 = none
  opacity: number; // 0..1
  blendMode: BlendMode;
  /** Clipping mask: only shows where the layer below (the base) has pixels. */
  clip?: boolean;
  /** Layer mask (like Photoshop): the mask picture's alpha is how much to hide (0 = visible). */
  mask?: LayerMask;
  /** Solo (After Effects): while any layer is solo, only solo layers are drawn on the canvas. */
  solo?: boolean;
};

export type LayerMask = { grid: TileGrid; enabled: boolean };

/** How much of a node is hidden at (x, y) by its mask, 0..1. */
export function maskHideAt(n: { mask?: LayerMask }, x: number, y: number): number {
  const m = n.mask;
  if (!m || !m.enabled) return 0;
  const t = m.grid.tiles.get(`${(x / TILE) | 0},${(y / TILE) | 0}`);
  return t ? t[TileGrid.offset(x, y) + 3] / 255 : 0;
}
export type PixelLayer = NodeBase & { kind: 'pixel'; cels: Map<string, Cel> };
export type GroupNode = NodeBase & { kind: 'group'; children: LayerNode[]; collapsed: boolean };
/** Changes the colours of everything below it in its group; holds no pixels. */
export type AdjustLayer = NodeBase & { kind: 'adjust'; adjust: AdjustParams };
/** `hand`: directions and light mask corrected by hand (see HandEdits). */
export type LightLayer = NodeBase & { kind: 'light'; light: LightParams; hand?: HandEdits };
export type LayerNode = PixelLayer | GroupNode | AdjustLayer | LightLayer;

export type DocMode = 'image' | 'animation';

export type Doc = {
  id: string;
  name: string;
  width: number;
  height: number;
  mode: DocMode;
  frames: Frame[];
  activeFrame: number;
  root: GroupNode;
  activeLayerId: string;
  /** null = nothing selected (tools work on the whole layer) */
  selection: Selection | null;
  guides: Guide[];
  /** Named frame ranges (animation), inclusive indexes. */
  tags: Tag[];
  /** 'indexed': every pixel uses a colour from indexedPalette (RGBA as 0xRRGGBBAA). */
  colorMode?: 'rgb' | 'indexed';
  indexedPalette?: number[];
};

export type Tag = { id: string; name: string; color: string; from: number; to: number };

export type Guide = { id: string; axis: 'x' | 'y'; pos: number };

export function newPixelLayer(name: string, frames: Frame[], width: number, height: number): PixelLayer {
  const cels = new Map<string, Cel>();
  for (const f of frames) cels.set(f.id, { id: newId('cel'), grid: new TileGrid(width, height) });
  return { kind: 'pixel', id: newId('layer'), name, visible: true, locked: false, colorLabel: 0, opacity: 1, blendMode: 'normal', cels };
}

export function newAdjustLayer(name: string, adjust: AdjustParams): AdjustLayer {
  return { kind: 'adjust', id: newId('adjust'), name, visible: true, locked: false, colorLabel: 0, opacity: 1, blendMode: 'normal', adjust: { ...adjust } };
}

export function newLightLayer(name: string, light: LightParams): LightLayer {
  return { kind: 'light', id: newId('light'), name, visible: true, locked: false, colorLabel: 0, opacity: 1, blendMode: 'normal', light: { ...light } };
}

export function newGroup(name: string, children: LayerNode[] = []): GroupNode {
  return { kind: 'group', id: newId('group'), name, visible: true, locked: false, colorLabel: 0, opacity: 1, blendMode: 'normal', children, collapsed: false };
}

export function createDoc(name: string, width: number, height: number, layerName: string): Doc {
  const frames: Frame[] = [{ id: newId('frame'), durationMs: 100 }];
  const layer = newPixelLayer(layerName, frames, width, height);
  const root = newGroup('root', [layer]);
  return { id: newId('doc'), name, width, height, mode: 'image', frames, activeFrame: 0, root, activeLayerId: layer.id, selection: null, guides: [], tags: [] };
}

export const currentFrame = (doc: Doc): Frame => doc.frames[doc.activeFrame];

export function celOf(doc: Doc, layer: PixelLayer): Cel {
  const f = currentFrame(doc);
  let c = layer.cels.get(f.id);
  if (!c) {
    c = { id: newId('cel'), grid: new TileGrid(doc.width, doc.height) };
    layer.cels.set(f.id, c);
  }
  return c;
}

/** Walks the tree; children are stored bottom-to-top (index 0 is drawn first). */
export function walk(node: GroupNode, fn: (n: LayerNode, parent: GroupNode, depth: number) => void, depth = 0): void {
  for (const child of node.children) {
    fn(child, node, depth);
    if (child.kind === 'group') walk(child, fn, depth + 1);
  }
}

/**
 * The layers drawn while some are solo: the solo layers with everything in them, and the groups
 * that lead to them. null when no layer is solo (everything shown follows its eye as usual).
 */
export function soloShown(root: GroupNode): Set<string> | null {
  const out = new Set<string>();
  const all = (n: LayerNode) => {
    out.add(n.id);
    if (n.kind === 'group') n.children.forEach(all);
  };
  const visit = (g: GroupNode): boolean => {
    let any = false;
    for (const c of g.children) {
      if (c.solo) {
        all(c);
        any = true;
      } else if (c.kind === 'group' && visit(c)) {
        out.add(c.id);
        any = true;
      }
    }
    return any;
  };
  return visit(root) ? out : null;
}

export function findNode(doc: Doc, id: string): { node: LayerNode; parent: GroupNode; index: number } | null {
  let found: { node: LayerNode; parent: GroupNode; index: number } | null = null;
  walk(doc.root, (n, parent) => {
    if (!found && n.id === id) found = { node: n, parent, index: parent.children.indexOf(n) };
  });
  return found;
}

export function ancestors(doc: Doc, id: string): GroupNode[] {
  const path: GroupNode[] = [];
  const search = (g: GroupNode): boolean => {
    for (const c of g.children) {
      if (c.id === id) return true;
      if (c.kind === 'group' && search(c)) {
        path.unshift(c);
        return true;
      }
    }
    return false;
  };
  search(doc.root);
  return path;
}

export function isEffectivelyVisible(doc: Doc, node: LayerNode): boolean {
  return node.visible && ancestors(doc, node.id).every((g) => g.visible);
}

export function isEffectivelyLocked(doc: Doc, node: LayerNode): boolean {
  return node.locked || ancestors(doc, node.id).some((g) => g.locked);
}

/** Visible pixel layers bottom-to-top with their effective opacity (groups multiply). Normal blending only. */
export function renderList(doc: Doc): { layer: PixelLayer; opacity: number }[] {
  const out: { layer: PixelLayer; opacity: number }[] = [];
  const visit = (g: GroupNode, opacity: number) => {
    for (const c of g.children) {
      if (!c.visible) continue;
      if (c.kind === 'group') visit(c, opacity * c.opacity);
      else if (c.kind === 'pixel') out.push({ layer: c, opacity: opacity * c.opacity });
    }
  };
  visit(doc.root, 1);
  return out;
}

export function activeLayer(doc: Doc): LayerNode | null {
  return findNode(doc, doc.activeLayerId)?.node ?? null;
}

export function allPixelLayers(doc: Doc): PixelLayer[] {
  const out: PixelLayer[] = [];
  walk(doc.root, (n) => {
    if (n.kind === 'pixel') out.push(n);
  });
  return out;
}

/** Shallow structural copy: nodes are copied, cels are shared by reference (pixels live in history patches). */
export function cloneStructure(g: GroupNode): GroupNode {
  return {
    ...g,
    children: g.children.map((c) => (c.kind === 'group' ? cloneStructure(c) : c.kind === 'adjust' ? { ...c, adjust: { ...c.adjust } } : c.kind === 'light' ? { ...c, light: { ...c.light } } : { ...c, cels: new Map(c.cels) }))
  };
}

/** Every node of a subtree (the node itself included). */
export function subtree(n: LayerNode): LayerNode[] {
  const out: LayerNode[] = [n];
  if (n.kind === 'group') for (const c of n.children) out.push(...subtree(c));
  return out;
}

/** Top-to-bottom order of nodes as shown in the layer panel (expanded or not). */
export function displayOrder(root: GroupNode): LayerNode[] {
  const out: LayerNode[] = [];
  const visit = (g: GroupNode) => {
    for (let i = g.children.length - 1; i >= 0; i--) {
      const c = g.children[i];
      out.push(c);
      if (c.kind === 'group') visit(c);
    }
  };
  visit(root);
  return out;
}

export function isAncestor(doc: Doc, maybeAncestorId: string, id: string): boolean {
  return ancestors(doc, id).some((g) => g.id === maybeAncestorId);
}
