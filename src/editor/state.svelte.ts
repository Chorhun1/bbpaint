// Editor state shared by every panel. Document pixels are mutated in place; `rev` is bumped
// whenever the layer tree or document changes so panels re-read it.
import { t } from '../i18n';
import { History, Transaction } from '../model/history';
import {
  activeLayer,
  celOf,
  createDoc,
  findNode,
  isEffectivelyLocked,
  isEffectivelyVisible,
  newPixelLayer,
  type Doc,
  type LayerNode,
  type PixelLayer
} from '../model/doc';
import type { Rect, TileGrid } from '../model/tiles';
import type { RGBA } from '../model/color';
import type { Brush } from '../tools/painter';
import { mirrorDefaults, type MirrorState } from '../tools/mirror';
import type { Background } from '../render/renderer';

export type ToolId =
  | 'brush'
  | 'eraser'
  | 'bucket'
  | 'shape'
  | 'shading'
  | 'gradient'
  | 'eyedropper'
  | 'wand'
  | 'select'
  | 'lasso'
  | 'move'
  | 'hand'
  | 'text';

export type ToolDef = { id: ToolId; key: string; ready: boolean; drawing: boolean };

export const TOOLS: ToolDef[] = [
  { id: 'brush', key: 'B', ready: true, drawing: true },
  { id: 'eraser', key: 'E', ready: true, drawing: true },
  { id: 'bucket', key: 'G', ready: true, drawing: true },
  { id: 'shape', key: 'S', ready: true, drawing: true },
  { id: 'shading', key: 'U', ready: false, drawing: true },
  { id: 'gradient', key: '', ready: false, drawing: true },
  { id: 'eyedropper', key: 'O', ready: true, drawing: false },
  { id: 'wand', key: 'Q', ready: false, drawing: false },
  { id: 'select', key: 'R', ready: false, drawing: false },
  { id: 'lasso', key: 'F', ready: false, drawing: false },
  { id: 'move', key: 'M', ready: false, drawing: false },
  { id: 'hand', key: 'H', ready: true, drawing: false },
  { id: 'text', key: 'T', ready: false, drawing: false }
];

export const toolDef = (id: ToolId): ToolDef => TOOLS.find((x) => x.id === id)!;

export type ShapeKind = 'line' | 'rect' | 'ellipse' | 'polygon' | 'star';
export type ShapeFill = 'outline' | 'fill' | 'both';
export type Side = 'left' | 'right';

export const ZOOM_STEPS = [0.25, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128];

const DEFAULT_PALETTE = [
  '#000000', '#1d1b24', '#3a3546', '#5f5a6e', '#8e889c', '#c2bdcc', '#ece9f2', '#ffffff',
  '#4a1f2b', '#8a2a3a', '#d8384a', '#ff7a6e', '#ffc2a6', '#7a3e1f', '#c06a2b', '#f0a03c',
  '#ffd84a', '#fff3a6', '#2f5a2a', '#4f8f3a', '#8cc84b', '#c8f07a', '#1f4a5a', '#2f7f8f',
  '#4fc0c0', '#a6f0e8', '#1f2f6a', '#3058c8', '#5aa0ff', '#a6d0ff', '#4a2a7a', '#8a50d0'
];

export class Editor {
  doc: Doc;
  history = new History();
  rev = $state(0); // layer tree / document changed
  histRev = $state(0);
  view = $state({ zoom: 8, panX: 0, panY: 0 });
  stageSize = { w: 800, h: 600 };

  leftTool = $state<ToolId>('brush');
  rightTool = $state<ToolId>('eraser');
  leftColor = $state<RGBA>([216, 56, 74, 255]);
  rightColor = $state<RGBA>([29, 27, 36, 255]);
  pickerTarget = $state<Side>('left');
  leftBrush = $state<Brush>({ shape: 'square', size: 1, hardness: 1 });
  rightBrush = $state<Brush>({ shape: 'square', size: 1, hardness: 1 });

  shapeKind = $state<ShapeKind>('rect');
  shapeFill = $state<ShapeFill>('outline');
  polygonSides = $state(3);
  starPoints = $state(5);
  starInner = $state(45); // %
  fillTolerance = $state(0);
  eyedropperSource = $state<'composite' | 'layer'>('composite');

  pixelPerfect = $state(true);
  alphaLock = $state(false);
  mirror = $state<MirrorState>(mirrorDefaults(32, 32));

  showPixelGrid = $state(true);
  pixelGridMinZoom = 8;
  background = $state<Background>({
    mode: 'checker',
    color: [255, 255, 255],
    checkerA: [236, 235, 240],
    checkerB: [204, 202, 210],
    checkerSize: 8
  });

  palette = $state<string[]>([...DEFAULT_PALETTE]);
  toastText = $state('');
  hover = $state<{ x: number; y: number } | null>(null);
  brushAdjust = $state<{ side: Side; x: number; y: number } | null>(null);
  overlayRev = $state(0); // overlay needs redraw (cursor, axes, brush size)

  private renderHook: (() => void) | null = null;
  private dirtyHook: ((grid: TileGrid, rect: Rect) => void) | null = null;
  private resetHook: (() => void) | null = null;
  private toastTimer = 0;

  constructor() {
    this.doc = createDoc(t('doc.untitled'), 32, 32, t('layers.defaultName', { n: 1 }));
  }

  attachRenderer(render: () => void, dirty: (g: TileGrid, r: Rect) => void, reset: () => void): void {
    this.renderHook = render;
    this.dirtyHook = dirty;
    this.resetHook = reset;
  }

  requestRender(): void {
    this.renderHook?.();
  }

  markDirty = (grid: TileGrid, rect: Rect): void => {
    this.dirtyHook?.(grid, rect);
    this.renderHook?.();
  };

  toast(key: string, params?: Record<string, string | number>): void {
    this.toastText = t(key, params);
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toastText = ''), 2200);
  }

  // ---------- document ----------
  newDocument(width: number, height: number, name: string, fill: RGBA | null): void {
    this.doc = createDoc(name || t('doc.untitled'), width, height, t('layers.defaultName', { n: 1 }));
    if (fill) {
      const grid = celOf(this.doc, activeLayer(this.doc) as PixelLayer).grid;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) grid.write(x, y, fill);
    }
    this.history.clear();
    this.mirror = { ...mirrorDefaults(width, height), showAxes: this.mirror.showAxes };
    this.resetHook?.();
    this.fit();
    this.bump();
  }

  bump(): void {
    this.rev++;
    this.histRev++;
    this.requestRender();
  }

  // ---------- view ----------
  fit(): void {
    const { w, h } = this.stageSize;
    const m = Math.min((w - 48) / this.doc.width, (h - 48) / this.doc.height);
    let z = ZOOM_STEPS[0];
    for (const s of ZOOM_STEPS) if (s <= m) z = s;
    this.view = { zoom: z, panX: Math.round((w - this.doc.width * z) / 2), panY: Math.round((h - this.doc.height * z) / 2) };
    this.overlayRev++;
    this.requestRender();
  }

  center(): void {
    const { w, h } = this.stageSize;
    const z = this.view.zoom;
    this.view = { zoom: z, panX: Math.round((w - this.doc.width * z) / 2), panY: Math.round((h - this.doc.height * z) / 2) };
    this.overlayRev++;
    this.requestRender();
  }

  zoomTo(z: number, sx = this.stageSize.w / 2, sy = this.stageSize.h / 2): void {
    const v = this.view;
    const dx = (sx - v.panX) / v.zoom, dy = (sy - v.panY) / v.zoom;
    this.view = { zoom: z, panX: Math.round(sx - dx * z), panY: Math.round(sy - dy * z) };
    this.overlayRev++;
    this.requestRender();
  }

  zoomStep(dir: 1 | -1, sx?: number, sy?: number): void {
    const z = this.view.zoom;
    let next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 1e-6) : [...ZOOM_STEPS].reverse().find((s) => s < z - 1e-6);
    if (next === undefined) next = z;
    this.zoomTo(next, sx, sy);
  }

  pan(dx: number, dy: number): void {
    this.view = { ...this.view, panX: this.view.panX + dx, panY: this.view.panY + dy };
    this.overlayRev++;
    this.requestRender();
  }

  toDoc(sx: number, sy: number): { x: number; y: number; fx: number; fy: number } {
    const v = this.view;
    const fx = (sx - v.panX) / v.zoom, fy = (sy - v.panY) / v.zoom;
    return { x: Math.floor(fx), y: Math.floor(fy), fx, fy };
  }

  // ---------- tools and colours ----------
  toolFor(side: Side): ToolId {
    return side === 'left' ? this.leftTool : this.rightTool;
  }

  setTool(id: ToolId, side: Side = 'left'): void {
    if (!toolDef(id).ready) {
      this.toast('tools.notReady', { name: t(`tools.${id}`) });
      return;
    }
    if (side === 'left') this.leftTool = id;
    else this.rightTool = id;
    this.overlayRev++;
  }

  colorFor(side: Side): RGBA {
    return side === 'left' ? this.leftColor : this.rightColor;
  }

  setColor(side: Side, c: RGBA): void {
    if (side === 'left') this.leftColor = [...c] as RGBA;
    else this.rightColor = [...c] as RGBA;
    this.overlayRev++;
  }

  swapColors(): void {
    const l = this.leftColor;
    this.leftColor = this.rightColor;
    this.rightColor = l;
    this.overlayRev++;
  }

  brushFor(side: Side): Brush {
    return side === 'left' ? this.leftBrush : this.rightBrush;
  }

  setBrush(side: Side, patch: Partial<Brush>): void {
    const b = { ...this.brushFor(side), ...patch };
    b.size = Math.max(1, Math.min(64, Math.round(b.size)));
    b.hardness = Math.max(0, Math.min(1, b.hardness));
    if (side === 'left') this.leftBrush = b;
    else this.rightBrush = b;
    this.overlayRev++;
  }

  // ---------- layers ----------
  get activeNode(): LayerNode | null {
    return activeLayer(this.doc);
  }

  /** The active pixel layer if it can be drawn on; otherwise shows why and returns null. */
  drawableLayer(): PixelLayer | null {
    const n = this.activeNode;
    if (!n || n.kind !== 'pixel') {
      this.toast('layers.noPixelLayer');
      return null;
    }
    if (!isEffectivelyVisible(this.doc, n)) {
      this.toast('layers.hiddenCannotDraw');
      return null;
    }
    if (isEffectivelyLocked(this.doc, n)) {
      this.toast('layers.lockedCannotDraw');
      return null;
    }
    return n;
  }

  commit(tx: Transaction): void {
    if (this.history.commitPixels(tx)) this.histRev++;
  }

  undo(): void {
    const label = this.history.undo(this.doc, this.markDirty);
    if (!label) return;
    this.afterHistory();
    this.toast('history.undone', { name: t(label) });
  }

  redo(): void {
    const label = this.history.redo(this.doc, this.markDirty);
    if (!label) return;
    this.afterHistory();
    this.toast('history.redone', { name: t(label) });
  }

  private afterHistory() {
    this.resetHook?.(); // tree may have changed: rebuild textures lazily
    this.bump();
  }

  private structural(label: string, change: () => void) {
    this.history.structural(this.doc, label, change);
    this.bump();
  }

  private countLayers(): number {
    let n = 0;
    const visit = (nodes: LayerNode[]) => nodes.forEach((c) => (c.kind === 'group' ? visit(c.children) : n++));
    visit(this.doc.root.children);
    return n;
  }

  addLayer(): void {
    const layer = newPixelLayer(t('layers.defaultName', { n: this.countLayers() + 1 }), this.doc.frames, this.doc.width, this.doc.height);
    this.structural('history.newLayer', () => {
      const found = findNode(this.doc, this.doc.activeLayerId);
      const parent = found?.parent ?? this.doc.root;
      parent.children.splice(found ? found.index + 1 : parent.children.length, 0, layer);
      this.doc.activeLayerId = layer.id;
    });
  }

  duplicateLayer(): void {
    const found = findNode(this.doc, this.doc.activeLayerId);
    if (!found || found.node.kind !== 'pixel') return;
    const src = found.node;
    const copy = newPixelLayer(t('layers.copyName', { name: src.name }), this.doc.frames, this.doc.width, this.doc.height);
    for (const [frameId, cel] of src.cels) copy.cels.set(frameId, { id: cel.id + '_c', grid: cel.grid.clone() });
    copy.opacity = src.opacity;
    this.structural('history.duplicateLayer', () => {
      found.parent.children.splice(found.index + 1, 0, copy);
      this.doc.activeLayerId = copy.id;
    });
  }

  deleteLayer(): void {
    if (this.countLayers() <= 1) {
      this.toast('layers.keepOne');
      return;
    }
    const found = findNode(this.doc, this.doc.activeLayerId);
    if (!found) return;
    this.structural('history.deleteLayer', () => {
      found.parent.children.splice(found.index, 1);
      const sib = found.parent.children[Math.min(found.index, found.parent.children.length - 1)];
      this.doc.activeLayerId = (sib ?? this.doc.root.children[0]).id;
    });
  }

  moveLayer(dir: 1 | -1): void {
    const found = findNode(this.doc, this.doc.activeLayerId);
    if (!found) return;
    const to = found.index + dir;
    if (to < 0 || to >= found.parent.children.length) return;
    this.structural(dir > 0 ? 'history.moveLayerUp' : 'history.moveLayerDown', () => {
      const [n] = found.parent.children.splice(found.index, 1);
      found.parent.children.splice(to, 0, n);
    });
  }

  selectLayer(id: string): void {
    this.doc.activeLayerId = id;
    this.rev++;
  }

  toggleVisible(id: string): void {
    const n = findNode(this.doc, id)?.node;
    if (!n) return;
    this.structural(n.visible ? 'history.hideLayer' : 'history.showLayer', () => (n.visible = !n.visible));
  }

  toggleLock(id: string): void {
    const n = findNode(this.doc, id)?.node;
    if (!n) return;
    this.structural(n.locked ? 'history.unlockLayer' : 'history.lockLayer', () => (n.locked = !n.locked));
  }

  renameLayer(id: string, name: string): void {
    const n = findNode(this.doc, id)?.node;
    const clean = name.trim().slice(0, 60);
    if (!n || !clean || clean === n.name) return;
    this.structural('history.renameLayer', () => (n.name = clean));
  }

  setLayerOpacity(id: string, opacity: number): void {
    const n = findNode(this.doc, id)?.node;
    if (!n || Math.abs(n.opacity - opacity) < 1e-6) return;
    this.structural('history.layerOpacity', () => (n.opacity = opacity));
  }
}

export const editor = new Editor();
