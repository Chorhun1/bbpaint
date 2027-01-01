// Editor state shared by every panel. Document pixels are mutated in place; `rev` is bumped
// whenever the layer tree or document changes so panels re-read it.
import { t } from '../i18n';
import { History, Transaction } from '../model/history';
import {
  activeLayer,
  allPixelLayers,
  ancestors,
  celOf,
  createDoc,
  displayOrder,
  findNode,
  isEffectivelyLocked,
  isEffectivelyVisible,
  newAdjustLayer,
  newLightLayer,
  newGroup,
  newId,
  newPixelLayer,
  subtree,
  walk,
  type Cel,
  type Doc,
  type DocMode,
  type Tag,
  type GroupNode,
  type LayerNode,
  type PixelLayer,
  type LightLayer,
  type LayerMask
} from '../model/doc';
import { TileGrid, TILE, type Rect } from '../model/tiles';
const tileRectOf = (key: string): Rect => {
  const [tx, ty] = key.split(',').map(Number);
  return { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE };
};
import { makeSnapper, toHex, type RGBA } from '../model/color';
import { INKS, stamps, type Brush, type Ink } from '../tools/painter';
import { anyMirror, mirrorDefaults, mirrorMask, mirrorPointsIn, type MirrorState } from '../tools/mirror';
import type { Background } from '../render/renderer';
import { Selection, combine, selectAll as selAllShape, wandShape, type SelMode } from '../model/selection';
import { compositeAt, flatten, flattenNodes, bufferToGrid, hasLight, type Blend } from '../model/blend';
import { clearArea, cropImage, extract, flipImage, gridToImage, imageToGrid, resizeCanvasGrid, rotateImage, stamp } from '../model/pixels';
import { resample, type ResampleMethod } from '../model/resample';
import { opaqueBounds } from '../model/pixels';

const opaqueBoundsOf = (g: TileGrid) => opaqueBounds(gridToImage(g));
import type { Image } from '../io/png';
import { docFromFrames } from '../io/bbp';
import type { EffectId } from '../model/effects';
import { ADJUST_DEFAULTS, type AdjustParams, type AdjustType } from '../model/adjust';
import { LIGHT_DEFAULTS, copyLight, fitArea, freezeLightShape, guessShape, handFor, maskAt, normalAt, encodeNormal, setLightView, type HandEdits, type LightParams, type LightView, type Shape } from '../model/light';
import type { Dither } from '../tools/gradient';
import { BRUSH_PRESETS, b64ToBytes, rowsToB64 } from '../tools/brushPresets';
import { Painter } from '../tools/painter';
import { settings, hexToRgb } from './settings.svelte';
import { Floating, maskImage, selectionFrom } from './floating';

export type ToolId =
  | 'pointer'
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
  { id: 'pointer', key: 'V', ready: true, drawing: false },
  { id: 'brush', key: 'P', ready: true, drawing: true },
  { id: 'eraser', key: 'E', ready: true, drawing: true },
  { id: 'bucket', key: 'B', ready: true, drawing: true },
  { id: 'shape', key: 'S', ready: true, drawing: true },
  { id: 'shading', key: 'U', ready: true, drawing: true },
  { id: 'gradient', key: '', ready: true, drawing: true },
  { id: 'eyedropper', key: 'O', ready: true, drawing: false },
  { id: 'wand', key: 'Q', ready: true, drawing: false },
  { id: 'select', key: 'R', ready: true, drawing: false },
  { id: 'lasso', key: 'F', ready: true, drawing: false },
  { id: 'move', key: 'M', ready: true, drawing: false },
  { id: 'hand', key: 'H', ready: true, drawing: false },
  { id: 'text', key: 'T', ready: true, drawing: false }
];

export const toolDef = (id: ToolId): ToolDef => TOOLS.find((x) => x.id === id)!;

export type ShapeKind = 'line' | 'rect' | 'ellipse' | 'polygon' | 'star';
export type ShapeFill = 'outline' | 'fill' | 'both';
export type Side = 'left' | 'right';
export type ReplaceScope = 'layer' | 'selected' | 'all';

/** Options kept separately for the left and the right button (like Pixelorama). */
export type ToolOpts = {
  shapeKind: ShapeKind;
  shapeFill: ShapeFill;
  polygonSides: number;
  starPoints: number;
  starInner: number; // %
  fillTolerance: number;
  fillContiguous: boolean;
  /** holding and dragging the bucket: fill every area passed over, or only areas of the colour first pressed on */
  fillDrag: 'any' | 'same';
  replaceScope: ReplaceScope;
  eyedropperSource: 'composite' | 'layer';
  selectShape: 'rect' | 'ellipse';
  selMode: SelMode;
  wandTolerance: number;
  wandContiguous: boolean;
  wandSource: 'layer' | 'composite';
  lassoMode: 'free' | 'polygon';
  shadeDir: 'next' | 'prev'; // along the palette order (next = darker for any colour)
  shadeMode: 'auto' | 'palette' | 'light';
  shadeStep: number; // lightness percent per step
  shadeHue: number; // hue turn per step, degrees
  gradType: 'linear' | 'radial';
  gradSteps: number; // 0 = smooth
  gradDither: Dither;
};

export type TextOpts = {
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  lineHeight: number; // %
  spacing: number; // px between letters
  render: 'pixel' | 'smooth';
};

const defaultOpts = (): ToolOpts => ({
  shapeKind: 'rect',
  shapeFill: 'outline',
  polygonSides: 3,
  starPoints: 5,
  starInner: 45,
  fillTolerance: 0,
  fillContiguous: true,
  fillDrag: 'any',
  replaceScope: 'layer',
  eyedropperSource: 'composite',
  selectShape: 'rect',
  selMode: 'replace',
  wandTolerance: 0,
  wandContiguous: true,
  wandSource: 'layer',
  lassoMode: 'free',
  shadeDir: 'next',
  shadeMode: 'auto',
  shadeStep: 8,
  shadeHue: 8,
  gradType: 'linear',
  gradSteps: 0,
  gradDither: 'bayer4'
});

export const ZOOM_STEPS = [0.25, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128];

/** Marker colour of a layer (0 = none, 1..16 = the user's marker colours). */
export function labelColor(i: number): string {
  return i > 0 ? (settings.v.labelColors[i - 1] ?? '') : '';
}

export type ExportFormat = 'png' | 'gif' | 'apng' | 'sheet' | 'frames' | 'video';
/** Spritesheet layout: fill rows (a set number of rows) or columns, or one row / column per tag. */
export type SheetOrient = 'rows' | 'cols' | 'tagRows' | 'tagCols';
export type ExportCfg = {
  path: string;
  /** size factor (1 = 100%) */
  scale: number;
  /** old projects: crop to the content box */
  trim: boolean;
  /** 'png' (one file per frame when there are several), 'gif', 'apng', 'video' or 'sheet' */
  format?: ExportFormat;
  /** 'all', 'current', 'range' (frames picked in the timeline) or a tag id */
  range?: string;
  /** which layers make the picture */
  layers?: 'visible' | 'selected';
  /** one export per layer, the layer name added to the file name */
  splitLayers?: boolean;
  direction?: 'forward' | 'backward' | 'pingpong';
  /** GIF / APNG: how many times it plays, 0 = forever */
  plays?: number;
  interp?: 'nearest' | 'bilinear' | 'cleanEdge' | 'omniScale';
  crop?: 'none' | 'content' | 'selection';
  eraseOutside?: boolean;
  json?: boolean;
  separator?: string;
  tagInName?: boolean;
  folderPerTag?: boolean;
  sheetOrient?: SheetOrient;
  /** number of rows ('rows') or columns ('cols') */
  sheetLines?: number;
  sheetPad?: number;
  // older names, still read
  sheetLayout?: 'row' | 'column' | 'grid';
  sheetCols?: number;
  sheetJson?: boolean;
  loop?: boolean;
};

/** One open document: its pixels, undo history, file path and view. */
export class DocTab {
  history = new History();
  path: string | null = null;
  savedId = 0;
  exportCfg: ExportCfg | null = null;
  view = { zoom: 8, panX: 0, panY: 0 };
  /** The preview panel's own view of this picture (zoom null = fit). */
  preview: { zoom: number | null; cx: number; cy: number } = { zoom: null, cx: 0, cy: 0 };
  lastSelection: Selection | null = null;
  recoveredFrom: string | null = null;
  constructor(public doc: Doc) {}
  get dirty(): boolean {
    return this.history.topId !== this.savedId;
  }
}

/** Copied pixels. `mask` (width x height, 1 = selected) keeps the whole copied area, so a paste
 * selects the same area as was copied, painted or not. */
export type Clip = { img: Image; x: number; y: number; mask?: Uint8Array };

export type DialogKind =
  | 'new'
  | 'canvasSize'
  | 'imageSize'
  | 'props'
  | 'export'
  | 'settings'
  | 'shortcuts'
  | 'about'
  | 'isoBox'
  | 'grow'
  | 'shrink'
  | 'border'
  | 'saveLayout'
  | 'labels'
  | 'effect'
  | 'sheetImport'
  | 'adjust'
  | 'brushEditor';

export class Editor {
  tabs = $state.raw<DocTab[]>([]);
  active = $state(0);
  rev = $state(0); // layer tree / document changed
  histRev = $state(0);
  selRev = $state(0);
  view = $state({ zoom: 8, panX: 0, panY: 0 });
  stageSize = { w: 800, h: 600 };

  leftTool = $state<ToolId>('brush');
  rightTool = $state<ToolId>('eraser');
  leftColor = $state<RGBA>([0, 0, 0, 255]);
  rightColor = $state<RGBA>([0, 0, 0, 255]);
  pickerTarget = $state<Side>('left');
  leftBrush = $state<Brush>({ shape: 'square', size: 1, hardness: 1 });
  rightBrush = $state<Brush>({ shape: 'square', size: 1, hardness: 1 });
  leftOpts = $state<ToolOpts>(defaultOpts());
  rightOpts = $state<ToolOpts>({ ...defaultOpts(), shadeDir: 'prev' });
  textOpts = $state<TextOpts>({ font: 'Galmuri11', size: 12, bold: false, italic: false, align: 'left', lineHeight: 120, spacing: 0, render: 'pixel' });
  /** Text being typed on the canvas (text tool). */
  textEdit = $state<{ x: number; y: number; side: Side; value: string } | null>(null);
  /** Latest pen sample from the canvas (pressure 0..1; a mouse counts as full pressure). */
  pen = { pressure: 1, time: 0 };
  /** Set by the canvas: turns text being typed into pixels. */
  textCommitHook: (() => void) | null = null;
  /** Finishes text being typed before anything that would leave it behind. */
  finishText(): void {
    if (this.textEdit) this.textCommitHook?.();
    this.settleFloating();
  }

  // ---------- floating pixels (pasted or lifted, not placed yet) ----------
  /** Pixels hovering above the layer; see floating.ts. */
  floating = $state.raw<Floating | null>(null);

  /** The floating pixels of this document, lifting the selected pixels first when there are none. */
  liftSelection(): Floating | null {
    const fl = this.floating;
    if (fl && fl.owner === this.doc) return fl;
    this.settleFloating();
    const sel = this.doc.selection;
    const mask = sel ? maskImage(sel) : null;
    if (!sel || !mask) return null;
    const layers = this.editableSelectedLayers();
    if (!layers.length) {
      this.toast('layers.lockedCannotDraw');
      return null;
    }
    const grids = layers.map((l) => celOf(this.doc, l).grid);
    const next = new Floating('history.move', grids, grids.map((g) => extract(g, sel)), mask, sel, sel, new Transaction('history.move'), this.doc);
    this.floating = next;
    return next;
  }

  /** Redraws the floating pixels after their box, turn or flips changed. */
  updateFloating(final = false): void {
    const fl = this.floating;
    if (!fl) return;
    const sel = fl.apply(this.markDirty, this.doc.width, this.doc.height, final);
    this.doc.selection = sel.isEmpty() ? null : sel;
    this.overlayRev++;
    this.selRev++;
  }

  /** Puts the floating pixels down for good (one undo step). */
  settleFloating(): void {
    const fl = this.floating;
    if (!fl) return;
    this.floating = null;
    if (fl.owner !== this.doc) {
      // its tab is no longer the active one: put it down there without touching this one
      const tab = this.tabs.find((x) => x.doc === fl.owner);
      if (tab) {
        fl.apply(this.markDirty, tab.doc.width, tab.doc.height, true);
        tab.history.commitPixels(fl.tx, { before: fl.before, after: tab.doc.selection });
      }
      return;
    }
    if (fl.unchanged) {
      fl.tx.revert(this.markDirty);
      return;
    }
    if (fl.angle) this.updateFloating(true);
    this.commit(fl.tx, { before: fl.before, after: this.doc.selection });
    this.overlayRev++;
  }

  /** Esc: drops the floating pixels (a paste disappears, moved pixels go back). */
  cancelFloating(): boolean {
    const fl = this.floating;
    if (!fl) return false;
    this.floating = null;
    fl.tx.revert(this.markDirty);
    if (fl.owner === this.doc) this.doc.selection = fl.before;
    this.overlayRev++;
    this.selRev++;
    return true;
  }

  pixelPerfect = $state(true);
  /** Strokes that leave one edge come back on the other (handy with tile mode). */
  wrapStrokes = $state(false);
  /** Stroke stabiliser 0 (off) .. 10: the brush trails the pointer on a short string. */
  smoothing = $state(0);
  alphaLock = $state(false);
  mirror = $state<MirrorState>(mirrorDefaults(32, 32));

  // view menu
  showPixelGrid = $state(false);
  showGrid = $state(false);
  showRulers = $state(false);
  showGuides = $state(true);
  mouseGuide = $state(false);
  tileMode = $state<'off' | 'x' | 'y' | 'both'>('off');
  grayView = $state(false);
  flipView = $state(false);
  snapGrid = $state(false);
  snapGuides = $state(true);

  selectedLayers = $state.raw<Set<string>>(new Set());
  /** Where the last click was: Delete removes layers when the layer list has focus. */
  focusArea: 'canvas' | 'layers' | 'timeline' = 'canvas';
  clip: Clip | null = null;
  clipFresh = false;

  toastText = $state('');
  hover = $state<{ x: number; y: number } | null>(null);
  brushAdjust = $state<{ side: Side; x: number; y: number } | null>(null);
  overlayRev = $state(0); // overlay needs redraw (cursor, axes, brush size)
  dialog = $state<DialogKind | null>(null);
  /** Brush being drawn in the brush editor (id set when changing a saved brush). */
  brushEdit: { id: string | null; name: string; w: number; h: number; data: Uint8ClampedArray } | null = null;
  /** Picture waiting in the sprite sheet import dialog. */
  sheetImport: { name: string; img: Image } | null = null;
  effectId = $state<EffectId>('outline');
  screen = $state<'home' | 'editor'>('home');

  /** Set by the canvas: the composite as the GPU has it (navigator). */
  readComposite: () => Uint8ClampedArray | null = () => null;
  private frameListeners = new Set<() => void>();
  onFrame(fn: () => void): () => void {
    this.frameListeners.add(fn);
    return () => this.frameListeners.delete(fn);
  }
  afterFrame(): void {
    for (const fn of this.frameListeners) fn();
  }

  private renderHook: (() => void) | null = null;
  private invalidateHook: (() => void) | null = null;
  private dirtyHook: ((grid: TileGrid, rect: Rect) => void) | null = null;
  private resetHook: (() => void) | null = null;
  private toastTimer = 0;

  /** The document shown when no file is open yet (never visible: the start home covers it). */
  private placeholder = new DocTab(createDoc('', 32, 32, ''));

  get tab(): DocTab {
    return this.tabs[this.active] ?? this.placeholder;
  }
  get doc(): Doc {
    return this.tab.doc;
  }
  get history(): History {
    return this.tab.history;
  }

  attachRenderer(render: () => void, dirty: (g: TileGrid, r: Rect) => void, reset: () => void, invalidate: () => void = () => {}): void {
    this.invalidateHook = invalidate;
    this.renderHook = render;
    this.dirtyHook = dirty;
    this.resetHook = reset;
  }

  requestRender(): void {
    this.renderHook?.();
  }

  markDirty = (grid: TileGrid, rect: Rect): void => {
    this.gridVer.set(grid, (this.gridVer.get(grid) ?? 0) + 1);
    this.dirtyHook?.(grid, rect);
    this.renderHook?.();
  };

  toast(key: string, params?: Record<string, string | number>, action?: { label: string; run: () => void }): void {
    this.toastText = t(key, params);
    this.toastAction = action ?? null;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastText = '';
      this.toastAction = null;
    }, action ? 7000 : 2400);
  }
  /** A button shown in the toast (e.g. open the folder a file went to). */
  toastAction = $state.raw<{ label: string; run: () => void } | null>(null);

  get background(): Background {
    const s = settings.v;
    return {
      mode: s.canvasBg,
      color: hexToRgb(s.canvasBgColor),
      checkerA: hexToRgb(s.checkerA),
      checkerB: hexToRgb(s.checkerB),
      checkerSize: s.checkerSize
    };
  }

  // ---------- tabs ----------
  openTab(doc: Doc, path: string | null = null): DocTab {
    this.finishText();
    const tab = new DocTab(doc);
    tab.path = path;
    this.saveView();
    this.tabs = [...this.tabs, tab];
    this.active = this.tabs.length - 1;
    this.afterTabChange(true);
    return tab;
  }

  switchTab(i: number): void {
    this.finishText();
    if (i === this.active || !this.tabs[i]) return;
    this.saveView();
    this.active = i;
    this.afterTabChange(false);
  }

  /** Removes the tab without asking (the caller has already asked). */
  dropTab(i: number): void {
    // floating pixels of a tab that is closed without saving are dropped with it
    if (this.floating && this.floating.owner === this.tabs[i]?.doc) this.floating = null;
    const tabs = [...this.tabs];
    tabs.splice(i, 1);
    this.saveView();
    this.tabs = tabs;
    if (this.active >= tabs.length) this.active = Math.max(0, tabs.length - 1);
    else if (i < this.active) this.active--;
    if (!tabs.length) this.screen = 'home';
    this.afterTabChange(false);
  }

  private saveView() {
    if (this.tabs[this.active]) this.tabs[this.active].view = { ...this.view };
    this.onViewLeave?.({ ...this.view });
  }
  /** Told the view of the picture being left (the canvas panes keep one view each). */
  onViewLeave: ((v: { zoom: number; panX: number; panY: number }) => void) | null = null;

  private afterTabChange(fresh: boolean) {
    this.resetHook?.();
    const d = this.doc;
    this.selectedLayers = new Set([d.activeLayerId]);
    this.mirror = { ...mirrorDefaults(d.width, d.height), vertical: this.mirror.vertical, horizontal: this.mirror.horizontal, diagDown: this.mirror.diagDown, diagUp: this.mirror.diagUp, showAxes: this.mirror.showAxes, fillSelect: this.mirror.fillSelect };
    if (this.tabs.length) this.screen = 'editor';
    if (fresh) this.fit();
    else {
      this.view = { ...this.tab.view };
      this.overlayRev++;
    }
    this.bump();
  }

  newDocument(width: number, height: number, name: string, fill: RGBA | null, mode: DocMode = 'image'): void {
    const doc = createDoc(name || t('doc.untitled'), width, height, t('layers.defaultName', { n: 1 }));
    doc.mode = mode;
    if (fill) {
      const grid = celOf(doc, activeLayer(doc) as PixelLayer).grid;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) grid.write(x, y, fill);
    }
    this.openTab(doc);
  }

  /** Opens pictures as a new animation tab. */
  openFrames(name: string, list: { img: Image; delayMs: number }[], path: string | null = null): void {
    const doc = docFromFrames(list, name, t('layers.defaultName', { n: 1 }));
    this.openTab(doc, path);
  }

  bump(): void {
    this.invalidateHook?.(); // layers added, removed, hidden, re-ordered: blend again
    this.rev++;
    this.histRev++;
    this.selRev++;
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
    const pct = settings.v.zoomStepPct;
    if (pct > 0) {
      // fixed step: 25, 50 or 100 percent each time, snapped to that grid
      const k = pct / 100;
      const snapped = dir > 0 ? Math.floor(z / k + 1e-6) * k + k : Math.ceil(z / k - 1e-6) * k - k;
      if (snapped >= k - 1e-6 || dir > 0) return this.zoomTo(Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1], Math.max(ZOOM_STEPS[0], snapped)), sx, sy);
    }
    let next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 1e-6) : [...ZOOM_STEPS].reverse().find((s) => s < z - 1e-6);
    if (next === undefined) next = z;
    this.zoomTo(next, sx, sy);
  }

  pan(dx: number, dy: number): void {
    this.view = { ...this.view, panX: this.view.panX + dx, panY: this.view.panY + dy };
    this.overlayRev++;
    this.requestRender();
  }

  /** Screen (CSS px inside the canvas area) to document coordinates. Honours the flipped view. */
  toDoc(sx: number, sy: number): { x: number; y: number; fx: number; fy: number } {
    const v = this.view;
    let fx = (sx - v.panX) / v.zoom;
    const fy = (sy - v.panY) / v.zoom;
    if (this.flipView) fx = this.doc.width - fx;
    return { x: Math.floor(fx), y: Math.floor(fy), fx, fy };
  }

  /** Document x (pixel edge) to screen x. */
  docX(x: number): number {
    const fx = this.flipView ? this.doc.width - x : x;
    return this.view.panX + fx * this.view.zoom;
  }
  docY(y: number): number {
    return this.view.panY + y * this.view.zoom;
  }

  // ---------- tools and colours ----------
  toolFor(side: Side): ToolId {
    return side === 'left' ? this.leftTool : this.rightTool;
  }

  setTool(id: ToolId, side: Side = 'left'): void {
    this.finishText();
    if (!toolDef(id).ready) {
      this.toast('tools.notReady', { name: t(`tools.${id}`) });
      return;
    }
    if (side === 'left') this.leftTool = id;
    else this.rightTool = id;
    this.overlayRev++;
  }

  /** Saves the left button's brush (shape, size, ink, options, and the colour if asked) in slot i. */
  saveBrushSlot(i: number, withColor = false, name?: string): void {
    const tool = this.leftTool === 'eraser' ? 'eraser' : 'brush';
    const b = this.brushFor('left');
    const slots = [...settings.v.brushSlots];
    while (slots.length <= i) slots.push(null);
    const old = slots[i];
    slots[i] = {
      name: name ?? old?.name ?? t('slots.defaultName', { n: i + 1 }),
      tool,
      brush: { shape: b.shape, size: b.size, hardness: b.hardness, customId: b.customId, keepColors: b.keepColors },
      ink: this.inkFor('brush'),
      pixelPerfect: this.pixelPerfect,
      smoothing: this.smoothing,
      dynamics: { ...settings.v.dynamics },
      color: withColor ? ([...this.leftColor] as RGBA) : null
    };
    settings.set({ brushSlots: slots });
    this.toast('slots.saved', { n: i + 1 });
  }

  /** Alt+1..9: takes the brush (and its tool, options and colour if saved) from slot i. */
  loadBrushSlot(i: number): void {
    const s = settings.v.brushSlots[i];
    if (!s) return this.toast('slots.empty', { n: i + 1 });
    this.finishText();
    this.setTool(s.tool, 'left');
    this.setBrush('left', { ...s.brush });
    if ((INKS as string[]).includes(s.ink)) this.setInk('brush', s.ink as Ink);
    this.pixelPerfect = s.pixelPerfect;
    this.smoothing = s.smoothing;
    if (s.dynamics) settings.set({ dynamics: { ...s.dynamics } });
    if (s.color) this.setColor('left', [...s.color] as RGBA);
  }

  editBrushSlot(i: number, patch: { name?: string } | null): void {
    const slots = [...settings.v.brushSlots];
    if (!slots[i]) return;
    slots[i] = patch ? { ...slots[i]!, ...patch } : null;
    settings.set({ brushSlots: slots });
  }

  /** Ink used by a painting tool (brush, shape, bucket). */
  inkFor(tool: ToolId): Ink {
    const v = settings.v.inkShared ? settings.v.inkAll : (settings.v.inkPerTool[tool] ?? 'simple');
    return (INKS as string[]).includes(v) ? (v as Ink) : 'simple';
  }

  setInk(tool: ToolId, ink: Ink): void {
    if (settings.v.inkShared) settings.set({ inkAll: ink });
    else settings.set({ inkPerTool: { ...settings.v.inkPerTool, [tool]: ink } });
  }

  opts(side: Side): ToolOpts {
    return side === 'left' ? this.leftOpts : this.rightOpts;
  }

  setOpts(side: Side, patch: Partial<ToolOpts>): void {
    if (side === 'left') this.leftOpts = { ...this.leftOpts, ...patch };
    else this.rightOpts = { ...this.rightOpts, ...patch };
    this.overlayRev++;
  }

  colorFor(side: Side): RGBA {
    return side === 'left' ? this.leftColor : this.rightColor;
  }

  setColor(side: Side, c: RGBA): void {
    const d = this.tabs.length ? this.doc : null;
    if (d?.colorMode === 'indexed' && d.indexedPalette?.length && c[3] > 0) {
      const out = [0, 0, 0, 0];
      makeSnapper(d.indexedPalette)(c[0], c[1], c[2], 255, out);
      c = out as RGBA;
    }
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

  /** Colours used for drawing go to the recent list (16 at most). */
  rememberColor(c: RGBA): void {
    const hex = toHex(c);
    const list = [hex, ...settings.v.recentColors.filter((h) => h !== hex)].slice(0, 16);
    if (list.join() !== settings.v.recentColors.join()) settings.set({ recentColors: list });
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
    // linked sizes: the other button's brush (eraser by default) follows
    if (patch.size !== undefined && settings.v.linkBrushSize) {
      const o = side === 'left' ? 'right' : 'left';
      if (this.brushFor(o).size !== b.size) {
        if (o === 'left') this.leftBrush = { ...this.leftBrush, size: b.size };
        else this.rightBrush = { ...this.rightBrush, size: b.size };
      }
    }
    this.overlayRev++;
  }

  // ---------- history ----------
  get activeNode(): LayerNode | null {
    return activeLayer(this.doc);
  }

  get hasLayers(): boolean {
    return this.doc.root.children.length > 0;
  }

  /** The active pixel layer if it can be drawn on; otherwise shows why and returns null. */
  drawableLayer(): PixelLayer | null {
    const n = this.activeNode;
    if (!this.hasLayers) {
      this.toast('layers.noLayers');
      return null;
    }
    if (!n || n.kind !== 'pixel') {
      this.toast(n?.kind === 'adjust' || n?.kind === 'light' ? 'layers.adjustCannotDraw' : 'layers.noPixelLayer');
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

  /** The tutorial is showing. */
  tourOpen = $state(false);
  /** patch notes window: the versions to show (null = closed) */
  notesOpen = $state<string[] | null>(null);

  /** Opens the tutorial (with a small practice picture when nothing is open, so there is a canvas). */
  startTour(): void {
    this.dialog = null;
    if (!this.tabs.length || this.screen === 'home') this.newDocument(64, 64, t('tour.docName'), null, 'image');
    this.tourOpen = true;
  }

  /** Painting goes to the active layer's mask instead of its pixels. */
  maskEdit = $state(false);
  /** Shows the active layer's mask on the canvas (Alt+click on the mask picture). */
  maskView = $state(false);

  /** Where painting tools draw: the active layer's mask (mask editing) or its pixels. */
  paintTarget(): { grid: TileGrid; id: string; mask: boolean } | null {
    const n = this.activeNode;
    if (this.maskEdit && n?.mask) {
      if (!isEffectivelyVisible(this.doc, n)) return this.toast('layers.hiddenCannotDraw'), null;
      if (isEffectivelyLocked(this.doc, n)) return this.toast('layers.lockedCannotDraw'), null;
      return { grid: n.mask.grid, id: n.id, mask: true };
    }
    const l = this.drawableLayer();
    return l ? { grid: celOf(this.doc, l).grid, id: l.id, mask: false } : null;
  }

  /** On a mask, a colour's brightness says how much to show: black hides, white shows. */
  maskColor(c: RGBA): RGBA {
    const l = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
    return [0, 0, 0, 255 - l];
  }

  /** Adds a mask to the active layer: showing everything, hiding everything, or showing the selection. */
  addMask(kind: 'reveal' | 'hide' | 'selection' = this.doc.selection ? 'selection' : 'reveal'): void {
    const d = this.doc;
    const n = this.activeNode;
    if (!n) return;
    if (n.mask) return this.toast('mask.already');
    const grid = new TileGrid(d.width, d.height);
    const sel = d.selection;
    if (kind !== 'reveal')
      for (let y = 0; y < d.height; y++)
        for (let x = 0; x < d.width; x++) if (kind === 'hide' || !sel?.mask[y * d.width + x]) grid.write(x, y, [0, 0, 0, 255]);
    this.structural('history.maskAdd', () => {
      const f = findNode(d, n.id);
      if (f) f.node.mask = { grid, enabled: true };
    });
    this.maskEdit = true;
  }

  private replaceMask(label: string, fn: (m: LayerMask) => LayerMask | undefined): void {
    const n = this.activeNode;
    if (!n?.mask) return;
    const next = fn(n.mask);
    this.structural(label, () => {
      const f = findNode(this.doc, n.id);
      if (f) f.node.mask = next;
    });
    if (!next) this.maskEdit = this.maskView = false;
  }

  deleteMask(): void {
    this.replaceMask('history.maskDelete', () => undefined);
  }

  toggleMask(): void {
    this.replaceMask('history.maskToggle', (m) => ({ grid: m.grid, enabled: !m.enabled }));
  }

  invertMask(): void {
    const d = this.doc;
    this.replaceMask('history.maskInvert', (m) => {
      const g = new TileGrid(d.width, d.height);
      const px = [0, 0, 0, 0];
      for (let y = 0; y < d.height; y++)
        for (let x = 0; x < d.width; x++) {
          const a = 255 - m.grid.read(x, y, px)[3];
          if (a) g.write(x, y, [0, 0, 0, a]);
        }
      return { grid: g, enabled: m.enabled };
    });
  }

  /** Makes the mask permanent: hidden pixels of every frame are removed, then the mask goes. */
  applyMask(): void {
    const d = this.doc;
    const n = this.activeNode;
    if (!n?.mask) return;
    if (n.kind !== 'pixel') return this.toast('mask.applyPixelOnly');
    const m = n.mask;
    const cels = new Map<string, Cel>();
    const done = new Map<Cel, Cel>();
    const px = [0, 0, 0, 0];
    for (const [fid, cel] of n.cels) {
      let c = done.get(cel);
      if (!c) {
        const g = cel.grid.clone();
        for (const [key, tile] of g.tiles) {
          const [tx, ty] = key.split(',').map(Number);
          for (let i = 0; i < tile.length; i += 4) {
            if (!tile[i + 3]) continue;
            const p = i / 4, x = tx * TILE + (p % TILE), y = ty * TILE + ((p / TILE) | 0);
            if (x >= d.width || y >= d.height) continue;
            const hide = m.enabled ? m.grid.read(x, y, px)[3] / 255 : 0;
            tile[i + 3] = Math.round(tile[i + 3] * (1 - hide));
            if (!tile[i + 3]) tile[i] = tile[i + 1] = tile[i + 2] = 0;
          }
        }
        c = { id: newId('cel'), grid: g };
        done.set(cel, c);
      }
      cels.set(fid, c);
    }
    this.structural('history.maskApply', () => {
      const f = findNode(d, n.id);
      if (f?.node.kind === 'pixel') {
        f.node.cels = cels;
        f.node.mask = undefined;
      }
    });
    this.maskEdit = this.maskView = false;
  }

  /** Selected pixel layers that can be changed (the active one first). */
  editableSelectedLayers(): PixelLayer[] {
    const out: PixelLayer[] = [];
    const ids = this.selectedLayers.size ? this.selectedLayers : new Set([this.doc.activeLayerId]);
    for (const id of ids) {
      const f = findNode(this.doc, id);
      if (!f) continue;
      for (const n of subtree(f.node)) if (n.kind === 'pixel' && !isEffectivelyLocked(this.doc, n) && !out.includes(n)) out.push(n);
    }
    return out;
  }

  commit(tx: Transaction, sel?: { before: Selection | null; after: Selection | null }): void {
    if (this.floating && this.floating.tx !== tx) this.settleFloating();
    this.snapToPalette(tx);
    if (this.history.commitPixels(tx, sel)) {
      this.histRev++;
      if (sel) this.selRev++;
    }
  }

  /** Indexed colour mode: pixels changed by an edit take the nearest palette colour. */
  private snapToPalette(tx: Transaction): void {
    const d = this.doc;
    if (d.colorMode !== 'indexed' || !d.indexedPalette?.length) return;
    const snap = makeSnapper(d.indexedPalette);
    const out = [0, 0, 0, 0];
    tx.forEachTile((grid, key) => {
      const tile = grid.tiles.get(key);
      if (!tile) return;
      for (let i = 0; i < tile.length; i += 4) {
        if (!tile[i + 3]) continue;
        snap(tile[i], tile[i + 1], tile[i + 2], tile[i + 3], out);
        tile[i] = out[0];
        tile[i + 1] = out[1];
        tile[i + 2] = out[2];
        tile[i + 3] = out[3];
      }
      this.markDirty(grid, tileRectOf(key));
    });
  }

  /** Layer > Colour mode. Going to indexed snaps every pixel of every frame to `palette`. */
  setColorMode(mode: 'rgb' | 'indexed', palette: RGBA[] = []): void {
    const d = this.doc;
    if (mode === 'rgb') {
      if (d.colorMode !== 'indexed') return;
      this.structural('history.colorMode', () => {
        d.colorMode = 'rgb';
        d.indexedPalette = undefined;
      });
      return;
    }
    const pal = palette.filter((c) => c[3] > 0).slice(0, 256).map((c) => (((c[0] << 24) | (c[1] << 16) | (c[2] << 8) | 255) >>> 0));
    if (!pal.length) return this.toast('colorMode.emptyPalette');
    const snap = makeSnapper(pal);
    const out = [0, 0, 0, 0];
    const conv = new Map<Cel, Cel>();
    const replacements = new Map<PixelLayer, Map<string, Cel>>();
    for (const l of allPixelLayers(d)) {
      const cels = new Map<string, Cel>();
      for (const [fid, cel] of l.cels) {
        let c = conv.get(cel);
        if (!c) {
          const g = cel.grid.clone();
          for (const tile of g.tiles.values())
            for (let i = 0; i < tile.length; i += 4) {
              if (!tile[i + 3]) continue;
              snap(tile[i], tile[i + 1], tile[i + 2], tile[i + 3], out);
              tile.set(out, i);
            }
          c = { id: newId('cel'), grid: g };
          conv.set(cel, c);
        }
        cels.set(fid, c);
      }
      replacements.set(l, cels);
    }
    this.structural(
      'history.colorMode',
      () => {
        for (const [l, cels] of replacements) l.cels = cels;
        d.colorMode = 'indexed';
        d.indexedPalette = pal;
      },
      d.width * d.height * 4 * replacements.size
    );
    this.setColor('left', this.leftColor);
    this.setColor('right', this.rightColor);
    this.toast('colorMode.done', { n: pal.length });
  }

  undo(): void {
    this.flushLight();
    this.settleFloating();
    const label = this.history.undo(this.doc, this.markDirty);
    if (!label) return;
    this.afterHistory();
    this.toast('history.undone', { name: t(label) });
  }

  redo(): void {
    this.flushLight();
    this.settleFloating();
    const label = this.history.redo(this.doc, this.markDirty);
    if (!label) return;
    this.afterHistory();
    this.toast('history.redone', { name: t(label) });
  }

  historyJump(applied: number): void {
    this.settleFloating();
    if (this.history.jumpTo(this.doc, applied, this.markDirty)) this.afterHistory();
  }

  private afterHistory() {
    this.resetHook?.(); // tree may have changed: rebuild textures lazily
    const d = this.doc;
    if (!findNode(d, d.activeLayerId)) d.activeLayerId = allPixelLayers(d)[0]?.id ?? d.root.children[0]?.id ?? '';
    this.selectedLayers = new Set([...this.selectedLayers].filter((id) => findNode(d, id)));
    if (!this.selectedLayers.size && d.activeLayerId) this.selectedLayers = new Set([d.activeLayerId]);
    this.bump();
  }

  structural(label: string, change: () => void, extraBytes = 0) {
    if (this.lightEdit && label !== 'history.light') this.flushLight();
    this.settleFloating();
    this.history.structural(this.doc, label, change, extraBytes);
    this.bump();
  }

  // ---------- layers ----------
  private countPixelLayers(): number {
    return allPixelLayers(this.doc).length;
  }

  private insertPoint(): { parent: GroupNode; index: number } {
    const found = findNode(this.doc, this.doc.activeLayerId);
    if (found?.node.kind === 'group' && !found.node.collapsed) return { parent: found.node, index: found.node.children.length };
    return found ? { parent: found.parent, index: found.index + 1 } : { parent: this.doc.root, index: this.doc.root.children.length };
  }

  addLayer(): void {
    this.finishText();
    const layer = newPixelLayer(t('layers.defaultName', { n: this.countPixelLayers() + 1 }), this.doc.frames, this.doc.width, this.doc.height);
    this.structural('history.newLayer', () => {
      const { parent, index } = this.insertPoint();
      parent.children.splice(index, 0, layer);
      this.doc.activeLayerId = layer.id;
    });
    this.selectedLayers = new Set([layer.id]);
  }

  /**
   * Puts a made picture (the isometric box) in, floating so it can be dragged into place first:
   * at the selection's corner, or in the middle of the view. Optionally on a new layer.
   */
  insertImage(img: Image, layerName: string | null): void {
    this.finishText();
    const d = this.doc;
    const b = d.selection?.bounds;
    let x: number, y: number;
    if (b) {
      x = b.x;
      y = b.y;
    } else {
      const c = this.toDoc(this.stageSize.w / 2, this.stageSize.h / 2);
      x = Math.round(Math.max(0, Math.min(d.width - img.width, c.x - img.width / 2)));
      y = Math.round(Math.max(0, Math.min(d.height - img.height, c.y - img.height / 2)));
    }
    if (layerName !== null) {
      const layer = newPixelLayer(layerName, d.frames, d.width, d.height);
      this.structural('history.newLayer', () => {
        const { parent, index } = this.insertPoint();
        parent.children.splice(index, 0, layer);
        d.activeLayerId = layer.id;
      });
      this.selectedLayers = new Set([layer.id]);
    }
    // the selection hugs the picture's own shape
    const mask = new Uint8Array(img.width * img.height);
    for (let i = 0; i < mask.length; i++) mask[i] = img.data[i * 4 + 3] ? 1 : 0;
    this.paste({ img, x, y, mask }, false, true);
  }

  /** New adjustment layer above the active layer; opens its settings. */
  addAdjustLayer(type: AdjustType): void {
    const n = newAdjustLayer(t(`adjust.${type}`), ADJUST_DEFAULTS[type]);
    this.structural('history.newAdjust', () => {
      const { parent, index } = this.insertPoint();
      parent.children.splice(index, 0, n);
      this.doc.activeLayerId = n.id;
    });
    this.selectedLayers = new Set([n.id]);
    this.dialog = 'adjust';
  }

  /** Live change of an adjustment layer (no undo step); `commitAdjust` records it. */
  previewAdjust(id: string, p: AdjustParams): void {
    const f = findNode(this.doc, id);
    if (f?.node.kind !== 'adjust') return;
    f.node.adjust = { ...p };
    this.invalidateHook?.();
    this.rev++;
    this.requestRender();
  }

  commitAdjust(id: string, before: AdjustParams, after: AdjustParams): void {
    const f = findNode(this.doc, id);
    if (f?.node.kind !== 'adjust') return;
    f.node.adjust = { ...before };
    if (JSON.stringify(before) === JSON.stringify(after)) return this.bump();
    this.structural('history.adjust', () => {
      const g = findNode(this.doc, id);
      if (g?.node.kind === 'adjust') g.node.adjust = { ...after };
    });
  }

  /** New lighting layer above the active layer (at the top of an open group): it lights what is under it. */
  addLightLayer(): void {
    this.finishText();
    let n = 0;
    walk(this.doc.root, (c) => {
      if (c.kind === 'light') n++;
    });
    const { parent, index } = this.insertPoint();
    // the light's area starts around what it lights (the layers under it in its group)
    const area = this.lightArea(parent.children.slice(0, index));
    const lamp = { x: Math.round(area.fx - area.fr * 0.6), y: Math.round(area.fy - area.fr * 0.6), radius: Math.round(area.fr * 1.6) };
    const l = newLightLayer(t('light.layerName', { n: n + 1 }), { ...copyLight(LIGHT_DEFAULTS), ...area, lights: [{ ...LIGHT_DEFAULTS.lights[0], ...lamp }] });
    this.structural('history.newLight', () => {
      const at = this.insertPoint();
      at.parent.children.splice(at.index, 0, l);
      this.doc.activeLayerId = l.id;
    });
    this.selectedLayers = new Set([l.id]);
    this.lightCardOpen = true;
    this.lightSel = 0;
  }

  private lightArea(nodes: LayerNode[]): { fx: number; fy: number; fr: number } {
    const W = this.doc.width, H = this.doc.height;
    const buf = flattenNodes(this.doc, nodes.filter((c) => c.kind !== 'light'));
    const acc = new Float32Array(W * H * 4);
    for (let i = 0; i < W * H; i++) acc[i * 4 + 3] = buf[i * 4 + 3];
    return fitArea(acc, W, H);
  }

  /** Puts a lighting layer's area back around what it lights. */
  fitLight(id: string): void {
    const f = findNode(this.doc, id);
    if (f?.node.kind !== 'light') return;
    this.setLight(id, this.lightArea(f.parent.children.slice(0, f.index)));
  }

  /** Which light of the active lighting layer the card and the canvas press edit. */
  lightSel = $state(0);

  /** What the canvas shows for lighting layers: the lit picture, the normal map or the light mask. */
  lightView = $state<LightView>('final');
  setLightView(v: LightView): void {
    this.lightView = v;
    setLightView(v);
    this.invalidateHook?.();
    this.rev++;
    this.requestRender();
  }

  /** What a lighting layer falls on (premultiplied 0..1) and the shape guessed from it. */
  lightInput(id: string): { acc: Float32Array; shape: Shape; node: LightLayer } | null {
    const f = findNode(this.doc, id);
    if (f?.node.kind !== 'light') return null;
    const W = this.doc.width, H = this.doc.height;
    const buf = flattenNodes(this.doc, f.parent.children.slice(0, f.index));
    const acc = new Float32Array(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const a = buf[i * 4 + 3] / 255;
      acc[i * 4 + 3] = a;
      for (let c = 0; c < 3; c++) acc[i * 4 + c] = (buf[i * 4 + c] / 255) * a;
    }
    return { acc, shape: guessShape(acc, W, H, f.node.light), node: f.node };
  }

  private setHand(id: string, make: (hand: HandEdits, shape: Shape, sel: Uint8Array) => HandEdits | null): void {
    const sel = this.selection;
    if (!sel || sel.isEmpty()) return void this.toast('light.hand.needSelection');
    const inp = this.lightInput(id);
    if (!inp) return;
    const W = this.doc.width, H = this.doc.height;
    const cur = handFor(inp.node.hand, W, H) ?? { w: W, h: H, ver: 0, normal: null, mask: null };
    const next = make(cur, inp.shape, sel.mask);
    if (!next) return;
    const hand = { ...next, ver: (inp.node.hand?.ver ?? 0) + 1 };
    this.structural('history.lightHand', () => {
      const g = findNode(this.doc, id);
      if (g?.node.kind === 'light') g.node.hand = hand;
    });
    this.invalidateHook?.();
    this.requestRender();
  }

  /**
   * Corrects the direction of the selected pixels: 'set' to `dir` (x, y, z with y up), 'average'
   * to the average of what they face now (one flat face), 'clear' back to the guessed shape.
   */
  lightHandNormal(id: string, mode: 'set' | 'average' | 'clear', dir: [number, number, number] = [0, 0, 1]): void {
    this.setHand(id, (hand, shape, sel) => {
      const N = hand.w * hand.h;
      const out = hand.normal ? hand.normal.slice() : new Uint8Array(N * 4);
      let d = dir;
      if (mode === 'average') {
        const v = [0, 0, 0], sum = [0, 0, 0];
        for (let i = 0; i < N; i++) {
          if (!sel[i]) continue;
          normalAt(shape, hand, i, v);
          sum[0] += v[0];
          sum[1] += v[1];
          sum[2] += v[2];
        }
        const l = Math.hypot(sum[0], sum[1], sum[2]) || 1;
        d = [sum[0] / l, sum[1] / l, sum[2] / l];
      }
      const e = encodeNormal(d[0], d[1], d[2]);
      let any = false;
      for (let i = 0; i < N; i++) {
        if (!sel[i]) continue;
        any = true;
        if (mode === 'clear') out[i * 4 + 3] = 0;
        else {
          out[i * 4] = e[0];
          out[i * 4 + 1] = e[1];
          out[i * 4 + 2] = e[2];
          out[i * 4 + 3] = 255;
        }
      }
      if (!any) return null;
      let used = false;
      for (let i = 3; i < out.length; i += 4) if (out[i]) { used = true; break; }
      return { ...hand, normal: used ? out : null };
    });
  }

  /**
   * Corrects how much direct light the selected pixels take: 'fixed' to `v` (0..100 %), 'relative'
   * by `v` (-100..100 % of full light) from what they take now, 'clear' back to the guessed mask.
   */
  lightHandMask(id: string, mode: 'fixed' | 'relative' | 'clear', v = 100): void {
    this.setHand(id, (hand, shape, sel) => {
      const N = hand.w * hand.h;
      const out = hand.mask ? hand.mask.slice() : new Uint8Array(N * 2);
      let any = false;
      for (let i = 0; i < N; i++) {
        if (!sel[i]) continue;
        any = true;
        if (mode === 'clear') {
          out[i * 2 + 1] = 0;
          continue;
        }
        const now = maskAt(shape, hand, i);
        const m = mode === 'fixed' ? v / 100 : now + v / 100;
        out[i * 2] = Math.round(Math.max(0, Math.min(1, m)) * 255);
        out[i * 2 + 1] = 1;
      }
      if (!any) return null;
      let used = false;
      for (let i = 1; i < out.length; i += 2) if (out[i]) { used = true; break; }
      return { ...hand, mask: used ? out : null };
    });
  }

  /** How many pixels of a lighting layer are corrected by hand (directions, light mask). */
  lightHandCount(node: LightLayer): { normal: number; mask: number } {
    const h = handFor(node.hand, this.doc.width, this.doc.height);
    let normal = 0, mask = 0;
    if (h?.normal) for (let i = 3; i < h.normal.length; i += 4) if (h.normal[i]) normal++;
    if (h?.mask) for (let i = 1; i < h.mask.length; i += 2) if (h.mask[i]) mask++;
    return { normal, mask };
  }

  /** The light settings card over the canvas (shown while a lighting layer is active). */
  lightCardOpen = $state(true);
  private lightEdit: { id: string; before: LightParams; timer: number } | null = null;

  /** Live change of a lighting layer; a pause (or any other edit) records it as one undo step. */
  setLight(id: string, patch: Partial<LightParams>): void {
    const f = findNode(this.doc, id);
    if (f?.node.kind !== 'light') return;
    if (this.lightEdit && this.lightEdit.id !== id) this.flushLight();
    if (!this.lightEdit) this.lightEdit = { id, before: copyLight(f.node.light), timer: 0 };
    f.node.light = { ...f.node.light, ...patch };
    this.invalidateHook?.();
    this.rev++;
    this.requestRender();
    clearTimeout(this.lightEdit.timer);
    this.lightEdit.timer = window.setTimeout(() => this.flushLight(), 600);
  }

  flushLight(): void {
    const e = this.lightEdit;
    if (!e) return;
    this.lightEdit = null;
    clearTimeout(e.timer);
    const f = findNode(this.doc, e.id);
    if (f?.node.kind !== 'light') return;
    const after = { ...f.node.light };
    f.node.light = { ...e.before };
    if (JSON.stringify(after) === JSON.stringify(e.before)) return;
    this.structural('history.light', () => {
      const g = findNode(this.doc, e.id);
      if (g?.node.kind === 'light') g.node.light = after;
    });
  }

  /** Ctrl+Alt+G: the selected layers clip to the layer under them (or stop clipping). */
  toggleClip(): void {
    const nodes = this.selectionRoots().filter((n) => n.kind !== 'light');
    if (!nodes.length) return;
    const on = !nodes.every((n) => n.clip);
    // a clipping layer needs a layer under it in the same group to clip to
    if (on && nodes.some((n) => findNode(this.doc, n.id)?.index === 0)) this.toast('layers.clipNeedsBase');
    this.structural('history.clip', () => {
      for (const n of nodes) {
        const f = findNode(this.doc, n.id);
        if (f) f.node.clip = on;
      }
    });
  }

  addGroup(): void {
    const g = newGroup(t('layers.groupName', { n: this.countGroups() + 1 }));
    this.structural('history.newGroup', () => {
      const { parent, index } = this.insertPoint();
      parent.children.splice(index, 0, g);
      this.doc.activeLayerId = g.id;
    });
    this.selectedLayers = new Set([g.id]);
  }

  private countGroups(): number {
    let n = 0;
    walk(this.doc.root, (c) => {
      if (c.kind === 'group') n++;
    });
    return n;
  }

  /** Top-level members of the layer selection (a node whose group is also selected is skipped). */
  private selectionRoots(): LayerNode[] {
    const ids = this.selectedLayers.size ? this.selectedLayers : new Set([this.doc.activeLayerId]);
    const nodes: LayerNode[] = [];
    if (!this.doc.root.children.length) return nodes;
    for (const n of displayOrder(this.doc.root)) {
      if (!ids.has(n.id)) continue;
      if (ancestors(this.doc, n.id).some((g) => ids.has(g.id))) continue;
      nodes.push(n);
    }
    return nodes; // top to bottom
  }

  /** Ctrl+G: the selected layers go into a new group placed where the topmost one was. */
  groupSelected(): void {
    const roots = this.selectionRoots();
    if (!roots.length) return;
    const g = newGroup(t('layers.groupName', { n: this.countGroups() + 1 }));
    this.structural('history.group', () => {
      const top = findNode(this.doc, roots[0].id)!;
      const parent = top.parent;
      let index = top.index;
      for (const n of roots) {
        const f = findNode(this.doc, n.id)!;
        if (f.parent === parent && f.index < top.index) index--;
        f.parent.children.splice(f.index, 1);
      }
      g.children = [...roots].reverse(); // stored bottom first
      parent.children.splice(index, 0, g);
      this.doc.activeLayerId = g.id;
    });
    this.selectedLayers = new Set([g.id]);
  }

  /** Ctrl+Shift+G: the active group's layers move up one level; the group goes away. */
  ungroup(): void {
    const f = findNode(this.doc, this.doc.activeLayerId);
    if (!f || f.node.kind !== 'group') {
      this.toast('layers.notGroup');
      return;
    }
    const g = f.node;
    this.structural('history.ungroup', () => {
      const kids = g.children.map((c) => (g.opacity < 1 ? { ...c, opacity: c.opacity * g.opacity } : c)) as LayerNode[];
      f.parent.children.splice(f.index, 1, ...kids);
      this.doc.activeLayerId = kids[kids.length - 1]?.id ?? this.doc.root.children[0]?.id ?? '';
    });
    this.selectedLayers = new Set([this.doc.activeLayerId]);
  }

  private cloneNode(n: LayerNode, rename: boolean): LayerNode {
    if (n.kind === 'group') {
      return { ...n, id: newId('group'), name: rename ? t('layers.copyName', { name: n.name }) : n.name, children: n.children.map((c) => this.cloneNode(c, false)) };
    }
    if (n.kind === 'adjust') return { ...n, id: newId('adjust'), name: rename ? t('layers.copyName', { name: n.name }) : n.name, adjust: { ...n.adjust } };
    if (n.kind === 'light') return { ...n, id: newId('light'), name: rename ? t('layers.copyName', { name: n.name }) : n.name, light: copyLight(n.light) };
    const cels = new Map<string, Cel>();
    for (const [frameId, cel] of n.cels) cels.set(frameId, { id: newId('cel'), grid: cel.grid.clone() });
    return { ...n, id: newId('layer'), name: rename ? t('layers.copyName', { name: n.name }) : n.name, cels };
  }

  duplicateLayer(): void {
    const roots = this.selectionRoots();
    if (!roots.length) return;
    const copies: LayerNode[] = [];
    this.structural('history.duplicateLayer', () => {
      for (const n of roots) {
        const f = findNode(this.doc, n.id)!;
        const c = this.cloneNode(n, true);
        f.parent.children.splice(f.index + 1, 0, c);
        copies.push(c);
      }
      this.doc.activeLayerId = copies[0].id;
    });
    this.selectedLayers = new Set(copies.map((c) => c.id));
  }

  deleteLayer(): void {
    const roots = this.selectionRoots();
    if (!roots.length) return;
    this.structural('history.deleteLayer', () => {
      let landing: string | null = null;
      for (const n of roots) {
        const f = findNode(this.doc, n.id);
        if (!f) continue;
        f.parent.children.splice(f.index, 1);
        const sib = f.parent.children[Math.min(f.index, f.parent.children.length - 1)] ?? (f.parent !== this.doc.root ? f.parent : null);
        if (sib) landing = sib.id;
      }
      // the last layer may go too: the canvas then waits for a new layer
      this.doc.activeLayerId = landing && findNode(this.doc, landing) ? landing : (allPixelLayers(this.doc)[0]?.id ?? this.doc.root.children[0]?.id ?? '');
    });
    this.selectedLayers = this.doc.activeLayerId ? new Set([this.doc.activeLayerId]) : new Set();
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

  /**
   * Drag and drop in the layer panel. `targetId` is the row dropped on; `where` says above it,
   * below it, or inside it (groups only). Every selected root moves together.
   */
  dropLayers(ids: string[], targetId: string, where: 'above' | 'below' | 'into'): void {
    const doc = this.doc;
    const moving = this.selectionRootsOf(ids);
    if (!moving.length) return;
    if (moving.some((n) => n.id === targetId || ancestors(doc, targetId).some((g) => g.id === n.id))) return;
    const target = findNode(doc, targetId);
    if (!target) return;
    this.structural('history.moveLayer', () => {
      for (const n of moving) {
        const f = findNode(doc, n.id)!;
        f.parent.children.splice(f.index, 1);
      }
      const tf = findNode(doc, targetId)!;
      const bottomFirst = [...moving].reverse();
      if (where === 'into' && tf.node.kind === 'group') {
        tf.node.children.push(...bottomFirst);
        tf.node.collapsed = false;
      } else {
        const index = where === 'above' ? tf.index + 1 : tf.index;
        tf.parent.children.splice(index, 0, ...bottomFirst);
      }
    });
  }

  private selectionRootsOf(ids: string[]): LayerNode[] {
    const set = new Set(ids);
    return displayOrder(this.doc.root).filter((n) => set.has(n.id) && !ancestors(this.doc, n.id).some((g) => set.has(g.id)));
  }

  /** Layer row click: plain = one, Ctrl = toggle, Shift = range (panel order). */
  selectLayer(id: string, mode: 'one' | 'toggle' | 'range' = 'one'): void {
    this.finishText();
    const d = this.doc;
    if (id !== d.activeLayerId) this.maskEdit = this.maskView = false;
    if (mode === 'one') {
      this.selectedLayers = new Set([id]);
      d.activeLayerId = id;
    } else if (mode === 'toggle') {
      const s = new Set(this.selectedLayers);
      if (s.has(id) && s.size > 1) {
        s.delete(id);
        if (d.activeLayerId === id) d.activeLayerId = [...s][0];
      } else {
        s.add(id);
        d.activeLayerId = id;
      }
      this.selectedLayers = s;
    } else {
      const order = displayOrder(d.root).map((n) => n.id);
      const a = order.indexOf(d.activeLayerId), b = order.indexOf(id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      this.selectedLayers = new Set(order.slice(lo, hi + 1));
    }
    this.rev++;
  }

  toggleVisible(id: string, solo = false): void {
    const n = findNode(this.doc, id)?.node;
    if (!n) return;
    if (solo) {
      // Alt+click on the eye: show only this one (again: show everything)
      const others = displayOrder(this.doc.root).filter((o) => o.id !== id && !ancestors(this.doc, id).some((g) => g.id === o.id) && !subtree(n).includes(o));
      const alreadySolo = others.every((o) => !o.visible);
      this.structural('history.soloLayer', () => {
        n.visible = true;
        for (const o of others) o.visible = alreadySolo;
      });
      return;
    }
    this.structural(n.visible ? 'history.hideLayer' : 'history.showLayer', () => (n.visible = !n.visible));
  }

  toggleLock(id: string): void {
    const n = findNode(this.doc, id)?.node;
    if (!n) return;
    this.structural(n.locked ? 'history.unlockLayer' : 'history.lockLayer', () => (n.locked = !n.locked));
  }

  /**
   * Solo (After Effects): turns solo on or off for the layer (all selected layers when it is one of
   * them). While any layer is solo, only solo layers are drawn on the canvas; eyes stay as they are.
   */
  toggleSolo(id: string, only = false): void {
    const n = findNode(this.doc, id)?.node;
    if (!n) return;
    const on = only || !n.solo;
    const ids = new Set(this.selectedLayers.has(id) && !only ? [...this.selectedLayers] : [id]);
    this.structural(on ? 'history.soloOn' : 'history.soloOff', () => {
      walk(this.doc.root, (c) => {
        if (ids.has(c.id)) c.solo = on || undefined;
        else if (only) c.solo = undefined;
      });
    });
  }

  /** Turns every solo off: the canvas shows layers by their eyes again. */
  clearSolo(): void {
    let any = false;
    walk(this.doc.root, (c) => {
      if (c.solo) any = true;
    });
    if (!any) return;
    this.structural('history.soloOff', () => walk(this.doc.root, (c) => void (c.solo = undefined)));
  }

  toggleCollapsed(id: string): void {
    const n = findNode(this.doc, id)?.node;
    if (n?.kind !== 'group') return;
    n.collapsed = !n.collapsed;
    this.rev++;
  }

  renameLayer(id: string, name: string): void {
    const n = findNode(this.doc, id)?.node;
    const clean = name.trim().slice(0, 60);
    if (!n || !clean || clean === n.name) return;
    this.structural('history.renameLayer', () => (n.name = clean));
  }

  private targetsFor(id?: string): LayerNode[] {
    if (id && !this.selectedLayers.has(id)) return [findNode(this.doc, id)?.node].filter(Boolean) as LayerNode[];
    return [...this.selectedLayers].map((x) => findNode(this.doc, x)?.node).filter(Boolean) as LayerNode[];
  }

  setLayerOpacity(id: string, opacity: number): void {
    const nodes = this.targetsFor(id).filter((n) => Math.abs(n.opacity - opacity) > 1e-6);
    if (!nodes.length) return;
    this.structural('history.layerOpacity', () => nodes.forEach((n) => (n.opacity = opacity)));
  }

  setBlend(mode: Blend): void {
    const nodes = this.targetsFor().filter((n) => n.blendMode !== mode);
    if (!nodes.length) return;
    this.structural('history.blendMode', () => nodes.forEach((n) => (n.blendMode = mode)));
  }

  setColorLabel(id: string, label: number): void {
    const nodes = this.targetsFor(id);
    this.structural('history.colorLabel', () => nodes.forEach((n) => (n.colorLabel = label)));
  }

  /** Runs `fn` once per frame with doc.activeFrame set, so cel-level work covers every frame. */
  private eachFrame(fn: () => void) {
    const d = this.doc;
    const keep = d.activeFrame;
    for (let i = 0; i < d.frames.length; i++) {
      d.activeFrame = i;
      fn();
    }
    d.activeFrame = keep;
  }

  /** Ctrl+Alt+E: with several layers selected, merges them; otherwise merges the active layer into the one below. */
  mergeDown(): void {
    const d = this.doc;
    const roots = this.selectionRoots();
    let parts: LayerNode[];
    if (roots.length > 1) {
      const parent = findNode(d, roots[0].id)!.parent;
      if (roots.some((n) => findNode(d, n.id)!.parent !== parent)) {
        this.toast('layers.mergeSameParent');
        return;
      }
      parts = [...roots].reverse();
    } else {
      const f = findNode(d, d.activeLayerId);
      if (!f || f.index === 0) {
        this.toast('layers.nothingBelow');
        return;
      }
      parts = [f.parent.children[f.index - 1], f.node];
    }
    if (parts.some((n) => subtree(n).some((s) => isEffectivelyLocked(d, s)))) {
      this.toast('layers.lockedCannotMerge');
      return;
    }
    const bottom = parts[0];
    const result = newPixelLayer(bottom.name, d.frames, d.width, d.height);
    result.blendMode = bottom.blendMode;
    result.colorLabel = bottom.colorLabel;
    this.eachFrame(() => {
      const buf = flattenNodes(d, parts.map((p, i) => (i === 0 ? { ...p, blendMode: 'normal' as Blend } : p)));
      result.cels.set(d.frames[d.activeFrame].id, { id: newId('cel'), grid: bufferToGrid(buf, d.width, d.height) });
    });
    this.structural(
      'history.mergeDown',
      () => {
        const f = findNode(d, bottom.id)!;
        const parent = f.parent;
        for (const p of parts.slice(1)) {
          const pf = findNode(d, p.id)!;
          pf.parent.children.splice(pf.index, 1);
        }
        parent.children.splice(parent.children.indexOf(bottom), 1, result);
        d.activeLayerId = result.id;
      },
      d.width * d.height * 4 * d.frames.length
    );
    this.selectedLayers = new Set([result.id]);
  }

  /** Ctrl+Shift+Alt+E: every visible layer becomes one; hidden layers stay as they are. */
  mergeVisible(): void {
    const d = this.doc;
    const visibleTop = d.root.children.filter((n) => n.visible);
    if (visibleTop.length < 2 && !(visibleTop[0]?.kind === 'group')) {
      this.toast('layers.nothingToMerge');
      return;
    }
    const result = newPixelLayer(t('layers.mergedName'), d.frames, d.width, d.height);
    this.eachFrame(() => {
      result.cels.set(d.frames[d.activeFrame].id, { id: newId('cel'), grid: bufferToGrid(flatten(d), d.width, d.height) });
    });
    this.structural(
      'history.mergeVisible',
      () => {
        const keep = d.root.children.filter((n) => !n.visible);
        d.root.children = [...keep, result];
        d.activeLayerId = result.id;
      },
      d.width * d.height * 4
    );
    this.selectedLayers = new Set([result.id]);
  }

  // ---------- selection ----------
  get selection(): Selection | null {
    return this.doc.selection;
  }

  setSelection(sel: Selection | null, label = 'history.select'): void {
    this.settleFloating();
    const before = this.doc.selection;
    if (before === sel) return;
    if (before) this.tab.lastSelection = before;
    this.doc.selection = sel;
    this.history.selection(label, before, sel);
    this.histRev++;
    this.selRev++;
    this.overlayRev++;
  }

  /** True when the mirror buttons also apply to the paint bucket and the selection tools. */
  get mirrorFillSelect(): boolean {
    return this.mirror.fillSelect && anyMirror(this.mirror);
  }

  /** Selection tools end here. With the mirror following selections, the shape gets its mirror images. */
  combineSelection(shape: Selection, mode: SelMode, mirrored = true): void {
    if (mirrored && this.mirrorFillSelect) shape = new Selection(shape.width, shape.height, mirrorMask(this.mirror, shape.mask, shape.width, shape.height)).recomputeBounds();
    this.setSelection(combine(this.doc.selection, shape, mode));
  }

  selectAll(): void {
    this.setSelection(selAllShape(this.doc.width, this.doc.height), 'history.selectAll');
  }
  deselect(): void {
    if (this.doc.selection) this.setSelection(null, 'history.deselect');
  }
  reselect(): void {
    const last = this.tab.lastSelection;
    if (last && last.width === this.doc.width && last.height === this.doc.height) this.setSelection(last, 'history.reselect');
  }
  invertSelection(): void {
    const s = this.doc.selection ?? new Selection(this.doc.width, this.doc.height);
    const inv = s.inverted();
    this.setSelection(inv.isEmpty() ? null : inv, 'history.invertSelection');
  }

  /** Selects the non-transparent pixels of a layer (Ctrl+click on a layer thumbnail). */
  selectLayerPixels(id: string): void {
    const n = findNode(this.doc, id)?.node;
    if (!n) return;
    const s = new Selection(this.doc.width, this.doc.height);
    for (const p of subtree(n)) {
      if (p.kind !== 'pixel') continue;
      const g = celOf(this.doc, p).grid;
      const px = [0, 0, 0, 0];
      for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if ((g.read(x, y, px), px[3])) s.mask[y * g.width + x] = 1;
    }
    s.recomputeBounds();
    this.setSelection(s.isEmpty() ? null : s, 'history.select');
  }

  /** Same colour everywhere on the active layer (Select menu). */
  selectSameColor(side: Side = 'left'): void {
    const n = this.activeNode;
    if (n?.kind !== 'pixel') return;
    const c = this.colorFor(side);
    const g = celOf(this.doc, n).grid;
    const s = new Selection(g.width, g.height);
    const px = [0, 0, 0, 0];
    for (let y = 0; y < g.height; y++)
      for (let x = 0; x < g.width; x++) {
        g.read(x, y, px);
        if (px[0] === c[0] && px[1] === c[1] && px[2] === c[2] && px[3] === c[3]) s.mask[y * g.width + x] = 1;
      }
    s.recomputeBounds();
    this.setSelection(s.isEmpty() ? null : s, 'history.select');
    if (s.isEmpty()) this.toast('select.noSameColor');
  }

  /** Grows (n > 0) or shrinks (n < 0) the selection by n pixels (square neighbourhood). */
  growSelection(n: number): void {
    const s = this.doc.selection;
    if (!s || !n) return;
    const W = s.width, H = s.height;
    const r = Math.abs(n);
    const out = new Selection(W, H);
    const grow = n > 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let hit = !grow;
        for (let dy = -r; dy <= r && hit !== grow; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const v = s.has(x + dx, y + dy);
            if (grow && v) {
              hit = true;
              break;
            }
            if (!grow && !v) {
              hit = false;
              break;
            }
          }
        if (hit) out.mask[y * W + x] = 1;
      }
    out.recomputeBounds();
    this.setSelection(out.isEmpty() ? null : out, grow ? 'history.growSelection' : 'history.shrinkSelection');
  }

  /** Keeps only a band of `n` pixels inside the selection edge. */
  borderSelection(n: number): void {
    const s = this.doc.selection;
    if (!s || n < 1) return;
    const W = s.width, H = s.height;
    const out = new Selection(W, H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!s.mask[y * W + x]) continue;
        let edge = false;
        for (let dy = -n; dy <= n && !edge; dy++) for (let dx = -n; dx <= n; dx++) if (!s.has(x + dx, y + dy)) edge = true;
        if (edge) out.mask[y * W + x] = 1;
      }
    out.recomputeBounds();
    this.setSelection(out.isEmpty() ? null : out, 'history.borderSelection');
  }

  wandSelect(side: Side, x: number, y: number, mode: SelMode): void {
    const o = this.opts(side);
    let grid: TileGrid;
    const n = this.activeNode;
    if (n?.kind === 'light') {
      // a lighting layer picks from the picture without the light (its steps would cut areas up)
      const noLights = (c: LayerNode[]): LayerNode[] => c.filter((x) => x.kind !== 'light').map((x) => (x.kind === 'group' ? { ...x, children: noLights(x.children) } : x));
      grid = bufferToGrid(flattenNodes(this.doc, noLights(this.doc.root.children)), this.doc.width, this.doc.height);
    } else if (o.wandSource === 'composite' || n?.kind === 'adjust') grid = bufferToGrid(flatten(this.doc), this.doc.width, this.doc.height);
    else {
      if (n?.kind !== 'pixel') return;
      grid = celOf(this.doc, n).grid;
    }
    // with the mirror on, the wand also picks at each mirror point (same colour rule there)
    const pts = this.mirrorFillSelect ? mirrorPointsIn(this.mirror, x, y, this.doc.width, this.doc.height) : [[x, y] as [number, number]];
    let shape = wandShape(grid, x, y, o.wandTolerance, o.wandContiguous);
    for (const [px, py] of pts.slice(1)) {
      const s = wandShape(grid, px, py, o.wandTolerance, o.wandContiguous);
      for (let i = 0; i < s.mask.length; i++) if (s.mask[i]) shape.mask[i] = 1;
    }
    if (pts.length > 1) shape = shape.recomputeBounds();
    this.combineSelection(shape, mode, false);
  }

  // ---------- pixel edits on the selection ----------
  private pixelEdit(label: string, layers: PixelLayer[], fn: (grid: TileGrid, tx: Transaction) => Rect | null, sel?: { before: Selection | null; after: Selection | null }) {
    const tx = new Transaction(label);
    for (const l of layers) {
      const g = celOf(this.doc, l).grid;
      const r = fn(g, tx);
      if (r) this.markDirty(g, r);
    }
    if (sel) this.doc.selection = sel.after;
    this.commit(tx, sel);
    this.overlayRev++;
  }

  clearSelectionPixels(): void {
    const layers = this.editableSelectedLayers();
    if (!layers.length) return this.toast('layers.lockedCannotDraw');
    this.pixelEdit('history.clear', layers, (g, tx) => clearArea(g, tx, this.doc.selection));
  }

  fillSelection(side: Side = 'left'): void {
    const layer = this.drawableLayer();
    if (!layer) return;
    const c = this.colorFor(side);
    const sel = this.doc.selection;
    this.pixelEdit('history.fill', [layer], (g, tx) => {
      const p = new Painter(g, tx, c, 'paint', this.alphaLock, null, sel);
      const b = sel?.bounds ?? { x: 0, y: 0, w: g.width, h: g.height };
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) p.plot(x, y);
      return p.takeDirty();
    });
    this.rememberColor(c);
  }

  /** Draws a 1px line along the inside edge of the selection. */
  strokeSelection(side: Side = 'left'): void {
    const layer = this.drawableLayer();
    const sel = this.doc.selection;
    if (!layer || !sel) return;
    const c = this.colorFor(side);
    this.pixelEdit('history.strokeSelection', [layer], (g, tx) => {
      const p = new Painter(g, tx, c, 'paint', this.alphaLock, null, null);
      const b = sel.bounds!;
      for (let y = b.y; y < b.y + b.h; y++)
        for (let x = b.x; x < b.x + b.w; x++)
          if (sel.has(x, y) && (!sel.has(x - 1, y) || !sel.has(x + 1, y) || !sel.has(x, y - 1) || !sel.has(x, y + 1))) p.plot(x, y);
      return p.takeDirty();
    });
    this.rememberColor(c);
  }

  copy(cut = false): boolean {
    const n = this.activeNode;
    if (n?.kind !== 'pixel') {
      this.toast('layers.noPixelLayer');
      return false;
    }
    const sel = this.doc.selection;
    const img = extract(celOf(this.doc, n).grid, sel);
    if (!img) return false;
    const mask = new Uint8Array(img.width * img.height).fill(1);
    if (sel) for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) mask[y * img.width + x] = sel.mask[(img.y + y) * sel.width + img.x + x];
    this.clip = { img, x: img.x, y: img.y, mask };
    this.clipFresh = true;
    if (cut) {
      if (isEffectivelyLocked(this.doc, n)) this.toast('layers.lockedCannotDraw');
      else this.pixelEdit('history.cut', [n], (g, tx) => clearArea(g, tx, this.doc.selection));
    }
    this.toast(cut ? 'edit.cutDone' : 'edit.copyDone');
    return true;
  }

  /** Pastes into the active layer (asNewLayer = into a new layer above). The pasted area becomes the selection. */
  /** Ctrl+V: in the middle of what is on screen. Ctrl+Alt+V (inPlace): where it was copied from. */
  paste(clip: Clip | null = this.clip, asNewLayer = false, inPlace = false): void {
    if (!clip) {
      this.toast('edit.nothingToPaste');
      return;
    }
    const d = this.doc;
    let { x, y } = clip;
    const off = x < 0 || y < 0 || x + clip.img.width > d.width || y + clip.img.height > d.height;
    if (!inPlace || off) {
      const c = this.toDoc(this.stageSize.w / 2, this.stageSize.h / 2);
      x = Math.round(Math.max(0, Math.min(d.width - clip.img.width, c.x - clip.img.width / 2)));
      y = Math.round(Math.max(0, Math.min(d.height - clip.img.height, c.y - clip.img.height / 2)));
      if (clip.img.width > d.width) x = 0;
      if (clip.img.height > d.height) y = 0;
    }
    // the selection is the whole copied area (painted or not), placed where the paste goes
    const W = clip.img.width, H = clip.img.height;
    const maskImg = { x, y, width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
    for (let i = 0; i < W * H; i++) if (clip.mask ? clip.mask[i] : 1) maskImg.data[i * 4 + 3] = 255;
    const placed = { ...clip.img, x, y };
    if (asNewLayer) {
      const sel = selectionFrom(maskImg, d.width, d.height);
      const after = sel.isEmpty() ? null : sel;
      const layer = newPixelLayer(t('layers.pastedName'), d.frames, d.width, d.height);
      const tx = new Transaction('history.pasteNewLayer');
      stamp(celOf(d, layer).grid, tx, clip.img, x, y);
      this.structural('history.pasteNewLayer', () => {
        const { parent, index } = this.insertPoint();
        parent.children.splice(index, 0, layer);
        d.activeLayerId = layer.id;
        d.selection = after;
      });
      this.selectedLayers = new Set([layer.id]);
      return;
    }
    const layer = this.drawableLayer();
    if (!layer) return;
    // floats above the layer until it is placed (Enter, another tool, another selection) or dropped (Esc)
    this.settleFloating();
    const grid = celOf(d, layer).grid;
    this.floating = new Floating('history.paste', [grid], [placed], maskImg, null, d.selection, new Transaction('history.paste'), d);
    this.updateFloating();
    this.histRev++;
  }

  /** Moves the selected pixels (or whole layers) by (dx, dy): arrow keys. */
  nudge(dx: number, dy: number): void {
    if (this.doc.selection) {
      const fl = this.liftSelection();
      if (!fl) return;
      fl.box = { ...fl.box, x: fl.box.x + dx, y: fl.box.y + dy };
      this.updateFloating();
      return;
    }
    const layers = this.editableSelectedLayers();
    if (!layers.length) return;
    this.pixelEdit('history.move', layers, (g, tx) => {
      const img = extract(g, null);
      if (!img) return null;
      clearArea(g, tx, null);
      stamp(g, tx, img, img.x + dx, img.y + dy);
      return { x: 0, y: 0, w: g.width, h: g.height };
    });
  }

  // ---------- frames (animation mode) ----------
  playing = $state(false);
  loopMode = $state<'loop' | 'pingpong' | 'once'>('loop');
  onion = $state({ on: false, before: 1, after: 1, opacity: 45 });
  /** Frames picked in the timeline (Shift+click), for tags and deleting several at once. */
  frameRange = $state<[number, number] | null>(null);
  private playTimer = 0;
  private playDir = 1;

  get frameCount(): number {
    return this.doc.frames.length;
  }

  setFrame(i: number): void {
    this.finishText();
    const d = this.doc;
    const n = Math.max(0, Math.min(d.frames.length - 1, i));
    if (n === d.activeFrame) return;
    d.activeFrame = n;
    this.invalidateHook?.();
    this.rev++;
    this.requestRender();
  }

  /** Adds an empty frame after the current one (or a copy of it). */
  addFrame(copy = false): void {
    const d = this.doc;
    const f = { id: newId('frame'), durationMs: d.frames[d.activeFrame]?.durationMs ?? 100 };
    const src = d.frames[d.activeFrame];
    this.structural(copy ? 'history.duplicateFrame' : 'history.newFrame', () => {
      for (const l of allPixelLayers(d)) {
        const c = l.cels.get(src.id);
        l.cels = new Map(l.cels);
        l.cels.set(f.id, { id: newId('cel'), grid: copy && c ? c.grid.clone() : new TileGrid(d.width, d.height) });
      }
      d.frames.splice(d.activeFrame + 1, 0, f);
      d.activeFrame++;
      d.tags = d.tags.map((t) => ({ ...t, to: t.to >= d.activeFrame - 1 && t.from < d.activeFrame ? t.to + 1 : t.to >= d.activeFrame ? t.to + 1 : t.to, from: t.from >= d.activeFrame ? t.from + 1 : t.from }));
    });
  }

  deleteFrames(): void {
    const d = this.doc;
    const [a, b] = this.frameRange ?? [d.activeFrame, d.activeFrame];
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (hi - lo + 1 >= d.frames.length) return this.toast('frames.keepOne');
    this.structural('history.deleteFrame', () => {
      const gone = d.frames.splice(lo, hi - lo + 1);
      for (const l of allPixelLayers(d)) {
        l.cels = new Map(l.cels);
        for (const f of gone) l.cels.delete(f.id);
      }
      const n = hi - lo + 1;
      d.tags = d.tags
        .map((t) => ({ ...t, from: t.from > hi ? t.from - n : Math.min(t.from, lo), to: t.to > hi ? t.to - n : t.to >= lo ? Math.max(lo - 1, t.from > hi ? t.from - n : Math.min(t.from, lo)) : t.to }))
        .filter((t) => t.to >= t.from && t.from < d.frames.length);
      d.activeFrame = Math.min(lo, d.frames.length - 1);
    });
    this.frameRange = null;
  }

  moveFrame(from: number, to: number): void {
    const d = this.doc;
    if (from === to || to < 0 || to >= d.frames.length) return;
    this.structural('history.moveFrame', () => {
      const [f] = d.frames.splice(from, 1);
      d.frames.splice(to, 0, f);
      d.activeFrame = to;
    });
  }

  setFrameDuration(ms: number, all = false): void {
    const d = this.doc;
    const v = Math.max(10, Math.min(60000, Math.round(ms)));
    const [a, b] = all ? [0, d.frames.length - 1] : (this.frameRange ?? [d.activeFrame, d.activeFrame]);
    this.structural('history.frameDuration', () => {
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) d.frames[i].durationMs = v;
    });
  }

  /** Makes the picked frames share the active layer's picture (linked cels). */
  linkCels(): void {
    const d = this.doc;
    const l = this.activeNode;
    if (l?.kind !== 'pixel' || !this.frameRange) return;
    const [a, b] = this.frameRange;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const base = l.cels.get(d.frames[lo].id);
    if (!base) return;
    this.structural('history.linkCels', () => {
      l.cels = new Map(l.cels);
      for (let i = lo + 1; i <= hi; i++) l.cels.set(d.frames[i].id, base);
    });
  }

  unlinkCel(): void {
    const d = this.doc;
    const l = this.activeNode;
    if (l?.kind !== 'pixel') return;
    const f = d.frames[d.activeFrame];
    const c = l.cels.get(f.id);
    if (!c) return;
    this.structural('history.unlinkCel', () => {
      l.cels = new Map(l.cels);
      l.cels.set(f.id, { id: newId('cel'), grid: c.grid.clone() });
    });
  }

  /** Timeline row of a layer: per frame 0 no cel, 1 empty, 2 pixels, and whether it is the same cel as the next frame. */
  celRow(n: LayerNode): { s: 0 | 1 | 2; link: boolean }[] | null {
    if (n.kind !== 'pixel') return null;
    const fr = this.doc.frames;
    return fr.map((f, i) => {
      const c = n.cels.get(f.id);
      const next = i + 1 < fr.length ? n.cels.get(fr[i + 1].id) : undefined;
      return { s: !c ? 0 : c.grid.isBlank() ? 1 : 2, link: !!c && c === next };
    });
  }

  /**
   * What the link button does now: 'linked' when the picked frames (or the current frame) already
   * share one picture, so pressing it again unlinks; 'can' when several frames are picked to link;
   * 'none' when there is nothing to do.
   */
  linkState(): 'linked' | 'can' | 'none' {
    void this.histRev;
    const d = this.doc;
    const l = this.activeNode;
    if (l?.kind !== 'pixel' || d.mode !== 'animation') return 'none';
    const r = this.frameRange;
    if (r && r[0] !== r[1]) {
      const lo = Math.min(r[0], r[1]), hi = Math.max(r[0], r[1]);
      const first = l.cels.get(d.frames[lo]?.id);
      let all = !!first;
      for (let i = lo + 1; i <= hi && all; i++) if (l.cels.get(d.frames[i].id) !== first) all = false;
      return all ? 'linked' : 'can';
    }
    return this.isLinked(l, d.activeFrame) ? 'linked' : 'none';
  }

  /** The link button: links the picked frames, or unlinks them when they are linked already. */
  toggleLink(): void {
    const st = this.linkState();
    if (st === 'can') return this.linkCels();
    if (st !== 'linked') return;
    const d = this.doc;
    const l = this.activeNode;
    if (l?.kind !== 'pixel') return;
    const r = this.frameRange;
    const [lo, hi] = r && r[0] !== r[1] ? [Math.min(r[0], r[1]), Math.max(r[0], r[1])] : [d.activeFrame, d.activeFrame];
    this.structural('history.unlinkCel', () => {
      l.cels = new Map(l.cels);
      // every picked frame gets its own copy (the first keeps the shared one when the whole link is picked)
      const seen = new Set<Cel>();
      for (let i = lo; i <= hi; i++) {
        const id = d.frames[i].id;
        const c = l.cels.get(id);
        if (!c) continue;
        const sharedOutside = d.frames.some((f, j) => (j < lo || j > hi) && l.cels.get(f.id) === c);
        if (!seen.has(c) && !sharedOutside) {
          seen.add(c);
          continue;
        }
        l.cels.set(id, { id: newId('cel'), grid: c.grid.clone() });
      }
    });
  }

  isLinked(l: PixelLayer, frameIndex: number): boolean {
    const d = this.doc;
    const c = l.cels.get(d.frames[frameIndex]?.id);
    if (!c) return false;
    return d.frames.some((f, i) => i !== frameIndex && l.cels.get(f.id) === c);
  }

  addTag(name: string, color: string): void {
    const d = this.doc;
    const [a, b] = this.frameRange ?? [d.activeFrame, d.activeFrame];
    this.structural('history.tag', () => d.tags.push({ id: newId('tag'), name, color, from: Math.min(a, b), to: Math.max(a, b) }));
  }

  editTag(id: string, patch: Partial<Tag> | null): void {
    const d = this.doc;
    this.structural('history.tag', () => {
      d.tags = patch ? d.tags.map((t) => (t.id === id ? { ...t, ...patch } : t)) : d.tags.filter((t) => t.id !== id);
    });
  }

  setMode(mode: DocMode): void {
    if (mode === this.doc.mode) return;
    this.stop();
    this.structural('history.props', () => (this.doc.mode = mode));
  }

  /** Enter: play or stop. Plays the tag the current frame is in, or every frame. */
  togglePlay(): void {
    if (this.playing) this.stop();
    else this.play();
  }

  play(): void {
    if (this.doc.frames.length < 2) return;
    this.playing = true;
    this.playDir = 1;
    const tick = () => {
      if (!this.playing) return;
      const d = this.doc;
      const tag = d.tags.find((t) => d.activeFrame >= t.from && d.activeFrame <= t.to);
      const lo = tag ? tag.from : 0, hi = tag ? tag.to : d.frames.length - 1;
      let next = d.activeFrame + this.playDir;
      if (next > hi || next < lo) {
        if (this.loopMode === 'once') return this.stop();
        if (this.loopMode === 'pingpong') {
          this.playDir = -this.playDir;
          next = d.activeFrame + this.playDir;
          if (next > hi || next < lo) next = lo;
        } else next = lo;
      }
      this.setFrame(next);
      this.playTimer = window.setTimeout(tick, d.frames[d.activeFrame].durationMs);
    };
    this.playTimer = window.setTimeout(tick, this.doc.frames[this.doc.activeFrame].durationMs);
  }

  stop(): void {
    this.playing = false;
    clearTimeout(this.playTimer);
  }

  /** how many times each picture grid was changed (frame previews redo only frames that changed) */
  private gridVer = new WeakMap<TileGrid, number>();
  private gridIds = new WeakMap<TileGrid, number>();
  private nextGridId = 1;
  /** What frame i is made of right now: its cels and how often each was changed. */
  private frameStamp(i: number): string {
    const d = this.doc;
    const f = d.frames[i];
    const parts: (string | number)[] = [this.rev];
    const id = (g: TileGrid) => {
      let k = this.gridIds.get(g);
      if (!k) this.gridIds.set(g, (k = this.nextGridId++));
      return k;
    };
    walk(d.root, (n) => {
      if (n.mask) parts.push('m', id(n.mask.grid), this.gridVer.get(n.mask.grid) ?? 0);
      if (n.kind !== 'pixel') return;
      const c = n.cels.get(f.id);
      if (c) parts.push(id(c.grid), this.gridVer.get(c.grid) ?? 0);
    });
    return parts.join(',');
  }
  private frameCache = new Map<string, { rev: string; data: Uint8ClampedArray }>();
  /** Flattened picture of frame `i` (CPU), cached until the next change. */
  frameImage(i: number): Uint8ClampedArray | null {
    const d = this.doc;
    const f = d.frames[i];
    if (!f) return null;
    const key = `${d.id}:${f.id}`;
    const stamp = this.frameStamp(i);
    const hit = this.frameCache.get(key);
    if (hit && hit.rev === stamp) return hit.data;
    const keep = d.activeFrame;
    d.activeFrame = i;
    let data: Uint8ClampedArray;
    try {
      data = flatten(d);
    } finally {
      d.activeFrame = keep;
    }
    if (this.frameCache.size > 64) this.frameCache.clear();
    this.frameCache.set(key, { rev: stamp, data });
    return data;
  }

  /** What the active layer holds in frame `i`: nothing, a picture, or a picture shared with other frames. */
  celState(i: number): 'none' | 'empty' | 'filled' | 'linked' {
    const l = this.activeNode;
    if (l?.kind !== 'pixel') return 'none';
    const c = l.cels.get(this.doc.frames[i]?.id);
    if (!c) return 'empty';
    if (this.isLinked(l, i)) return 'linked';
    return c.grid.isBlank() ? 'empty' : 'filled';
  }

  /** Small preview of one frame for the timeline. */
  frameThumb(i: number, S: number): { data: Uint8ClampedArray; w: number; h: number } | null {
    const d = this.doc;
    const src = this.frameImage(i);
    if (!src) return null;
    const k = Math.max(d.width, d.height) / S;
    const out = new Uint8ClampedArray(S * S * 4);
    const w = Math.max(1, Math.round(d.width / k)), h = Math.max(1, Math.round(d.height / k));
    const ox = Math.floor((S - w) / 2), oy = Math.floor((S - h) / 2);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = Math.min(d.width - 1, Math.floor((x + 0.5) * k)), sy = Math.min(d.height - 1, Math.floor((y + 0.5) * k));
        const si = (sy * d.width + sx) * 4;
        out.set(src.subarray(si, si + 4), ((y + oy) * S + x + ox) * 4);
      }
    return { data: out, w: S, h: S };
  }

  /** Every pixel of colour `a` becomes `b`, on all unlocked layers of the current frame (palette Alt+drag). */
  replaceColorEverywhere(a: RGBA, b: RGBA): void {
    const tx = new Transaction('history.replaceColor');
    const ka = a.join(',');
    for (const l of allPixelLayers(this.doc)) {
      if (isEffectivelyLocked(this.doc, l)) continue;
      const g = celOf(this.doc, l).grid;
      const px = [0, 0, 0, 0];
      let any = false;
      for (let y = 0; y < g.height; y++)
        for (let x = 0; x < g.width; x++) {
          g.read(x, y, px);
          if (!px[3] || px.join(',') !== ka) continue;
          tx.touchPixel(g, x, y);
          g.write(x, y, b);
          any = true;
        }
      if (any) this.markDirty(g, { x: 0, y: 0, w: g.width, h: g.height });
    }
    this.commit(tx);
    this.toast('palette.replaced');
  }

  /** Live recolour: the selected pixels follow the picker while it moves (one undo step when done). */
  private recolor: { tx: Transaction; timer: number } | null = null;
  liveRecolor(c: RGBA): void {
    const sel = this.doc.selection;
    const n = this.activeNode;
    if (!sel?.bounds || n?.kind !== 'pixel' || isEffectivelyLocked(this.doc, n)) return;
    const g = celOf(this.doc, n).grid;
    if (!this.recolor) this.recolor = { tx: new Transaction('history.recolor'), timer: 0 };
    const r = this.recolor;
    clearTimeout(r.timer);
    r.tx.revert(this.markDirty);
    const b = sel.bounds;
    const px = [0, 0, 0, 0];
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++) {
        if (!sel.mask[y * g.width + x]) continue;
        g.read(x, y, px);
        if (!px[3]) continue;
        r.tx.touchPixel(g, x, y);
        g.write(x, y, [c[0], c[1], c[2], px[3]]);
      }
    this.markDirty(g, b);
    r.timer = window.setTimeout(() => this.finishRecolor(), 500);
  }
  finishRecolor(): void {
    const r = this.recolor;
    if (!r) return;
    clearTimeout(r.timer);
    this.recolor = null;
    this.commit(r.tx);
  }

  /** Ctrl+B: the selected pixels (or the layer's drawing) become a brush (at most 64 x 64). */
  makeBrush(): void {
    const n = this.activeNode;
    if (n?.kind !== 'pixel') return this.toast('layers.noPixelLayer');
    const grid = celOf(this.doc, n).grid;
    const sel = this.doc.selection;
    let img = extract(grid, sel);
    if (img && !sel) {
      const b = opaqueBounds(img);
      img = b ? { ...cropImage(img, b), x: b.x, y: b.y } : null;
    }
    if (!img || !opaqueBounds(img)) return this.toast('brushes.empty');
    const b = opaqueBounds(img)!;
    const tight = cropImage(img, b);
    if (tight.width > 64 || tight.height > 64) return this.toast('brushes.tooBig');
    const id = newId('brush');
    const list = settings.v.customBrushes;
    const name = t('brushes.defaultName', { n: list.length + 1 });
    let s = '';
    for (let i = 0; i < tight.data.length; i += 0x8000) s += String.fromCharCode(...tight.data.subarray(i, i + 0x8000));
    settings.set({ customBrushes: [...list, { id, name, w: tight.width, h: tight.height, b64: btoa(s) }] });
    syncStamps();
    this.setBrush('left', { shape: 'custom', customId: id });
    this.toast('brushes.made', { name });
  }

  /** Moves the selected pixels (or the whole layer content) to the middle of the canvas. */
  centerSelection(): void {
    const n = this.activeNode;
    if (n?.kind !== 'pixel') return;
    const b = this.doc.selection?.bounds ?? opaqueBoundsOf(celOf(this.doc, n).grid);
    if (!b) return;
    const dx = Math.round((this.doc.width - b.w) / 2 - b.x), dy = Math.round((this.doc.height - b.h) / 2 - b.y);
    if (dx || dy) this.nudge(dx, dy);
  }

  /** Shift+H / Shift+V: flips the selected pixels, or the active layers when nothing is selected. */
  flip(axis: 'h' | 'v'): void {
    if (this.doc.selection?.bounds) {
      const fl = this.liftSelection();
      if (!fl) return;
      if (fl.angle) fl.bake();
      if (axis === 'h') fl.flipH = !fl.flipH;
      else fl.flipV = !fl.flipV;
      this.updateFloating();
      return;
    }
    const layers = this.editableSelectedLayers();
    if (!layers.length) return;
    const sel = this.doc.selection;
    let after: Selection | null = sel;
    if (sel?.bounds) {
      const b = sel.bounds;
      const m = new Selection(sel.width, sel.height);
      for (let y = b.y; y < b.y + b.h; y++)
        for (let x = b.x; x < b.x + b.w; x++)
          if (sel.mask[y * sel.width + x]) {
            const nx = axis === 'h' ? b.x + b.w - 1 - (x - b.x) : x;
            const ny = axis === 'v' ? b.y + b.h - 1 - (y - b.y) : y;
            m.mask[ny * sel.width + nx] = 1;
          }
      after = m.recomputeBounds();
    }
    this.pixelEdit(
      axis === 'h' ? 'history.flipH' : 'history.flipV',
      layers,
      (g, tx) => {
        const img = extract(g, sel);
        if (!img) return null;
        clearArea(g, tx, sel);
        stamp(g, tx, flipImage(img, axis), img.x, img.y);
        return { x: img.x, y: img.y, w: img.width, h: img.height };
      },
      sel ? { before: sel, after } : undefined
    );
  }

  // ---------- whole image ----------
  /** Replaces every cel of every layer (canvas size, image size, rotate). */
  private transformAll(label: string, W: number, H: number, fn: (g: TileGrid) => TileGrid, keepSelection = false): void {
    const d = this.doc;
    const replacements = new Map<PixelLayer, Map<string, Cel>>();
    for (const l of allPixelLayers(d)) {
      const cels = new Map<string, Cel>();
      for (const [fid, cel] of l.cels) cels.set(fid, { id: newId('cel'), grid: fn(cel.grid) });
      replacements.set(l, cels);
    }
    // masks move and resize with the picture
    const masks = new Map<LayerNode, LayerMask>();
    walk(d.root, (n) => {
      if (n.mask) masks.set(n, { grid: fn(n.mask.grid), enabled: n.mask.enabled });
    });
    this.structural(
      label,
      () => {
        for (const [l, cels] of replacements) l.cels = cels;
        for (const [n, m] of masks) n.mask = m;
        d.width = W;
        d.height = H;
        if (!keepSelection) d.selection = null;
        d.guides = d.guides.filter((g) => g.pos <= (g.axis === 'x' ? W : H));
      },
      W * H * 4 * replacements.size
    );
    this.resetHook?.();
    this.mirror = { ...this.mirror, ...{ ax2: Math.min(this.mirror.ax2, W * 2), ay2: Math.min(this.mirror.ay2, H * 2) } };
    this.fit();
  }

  canvasSize(W: number, H: number, offX: number, offY: number): void {
    if (W === this.doc.width && H === this.doc.height && !offX && !offY) return;
    this.transformAll('history.canvasSize', W, H, (g) => resizeCanvasGrid(g, W, H, offX, offY));
  }

  imageSize(W: number, H: number, method: ResampleMethod): void {
    if (W === this.doc.width && H === this.doc.height) return;
    this.transformAll('history.imageSize', W, H, (g) => imageToGrid(resample(gridToImage(g), W, H, method)));
  }

  rotateCanvas(dir: 'cw' | 'ccw' | '180'): void {
    const d = this.doc;
    const W = dir === '180' ? d.width : d.height, H = dir === '180' ? d.height : d.width;
    this.transformAll(dir === 'cw' ? 'history.rotateCw' : dir === 'ccw' ? 'history.rotateCcw' : 'history.rotate180', W, H, (g) => imageToGrid(rotateImage(gridToImage(g), dir)));
  }

  flipCanvas(axis: 'h' | 'v'): void {
    const d = this.doc;
    this.transformAll(axis === 'h' ? 'history.flipCanvasH' : 'history.flipCanvasV', d.width, d.height, (g) => imageToGrid(flipImage(gridToImage(g), axis)));
  }

  cropToSelection(): void {
    const b = this.doc.selection?.bounds;
    if (!b) return;
    this.transformAll('history.crop', b.w, b.h, (g) => imageToGrid(cropImage(gridToImage(g), b)));
  }

  setProps(name: string, mode: DocMode): void {
    const d = this.doc;
    const clean = name.trim().slice(0, 80) || d.name;
    if (clean === d.name && mode === d.mode) return;
    this.structural('history.props', () => {
      d.name = clean;
      d.mode = mode;
    });
  }

  addGuide(axis: 'x' | 'y', pos: number): void {
    this.doc.guides = [...this.doc.guides, { id: newId('guide'), axis, pos }];
    this.overlayRev++;
    this.histRev++; // marks the file as changed only through history; guides are view helpers
  }
  moveGuide(id: string, pos: number | null): void {
    this.doc.guides = pos === null ? this.doc.guides.filter((g) => g.id !== id) : this.doc.guides.map((g) => (g.id === id ? { ...g, pos } : g));
    this.overlayRev++;
  }

  /** The composite image (export, clipboard, thumbnails). */
  composite(): Image {
    return { width: this.doc.width, height: this.doc.height, data: flatten(this.doc) };
  }

  /** Topmost visible, unlocked pixel layer with a pixel at (x, y) (arrow tool). */
  layerAt(x: number, y: number): PixelLayer | null {
    const layers = allPixelLayers(this.doc).reverse();
    for (const l of layers) {
      if (!isEffectivelyVisible(this.doc, l)) continue;
      if (celOf(this.doc, l).grid.read(x, y)[3]) return l;
    }
    return null;
  }

  /** Ctrl+Shift+click (like Clip Studio): makes the top visible layer with a pixel there the active one. */
  pickLayerAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.doc.width || y >= this.doc.height) return false;
    const hit = this.layerAt(x, y);
    if (!hit) {
      this.toast('layers.pickNone');
      return false;
    }
    if (hit.id !== this.doc.activeLayerId || this.selectedLayers.size !== 1) this.selectLayer(hit.id);
    this.toast('layers.picked', { name: hit.name });
    return true;
  }

  setActiveLayer(id: string): void {
    this.finishText();
    if (id !== this.doc.activeLayerId) this.maskEdit = this.maskView = false;
    this.doc.activeLayerId = id;
    this.rev++;
  }

  setView(v: { zoom: number; panX: number; panY: number }): void {
    this.view = { ...v };
    this.overlayRev++;
    this.requestRender();
  }

  /** Small RGBA preview of a pixel layer (layer list); panel windows get them from the main window. */
  /** Changes whenever what a layer's preview shows changes (its picture in this frame, its mask). */
  thumbKey(node: LayerNode): string {
    const g = node.kind === 'pixel' ? node.cels.get(this.doc.frames[this.doc.activeFrame]?.id)?.grid : null;
    const m = node.mask?.grid;
    const id = (x: TileGrid | null | undefined) => {
      if (!x) return 0;
      let k = this.gridIds.get(x);
      if (!k) this.gridIds.set(x, (k = this.nextGridId++));
      return `${k}.${this.gridVer.get(x) ?? 0}`;
    };
    return `${this.doc.id}:${this.doc.width}x${this.doc.height}:${id(g)}:${id(m)}`;
  }

  layerThumb(node: LayerNode, S: number): { data: Uint8ClampedArray; w: number; h: number } | null {
    if (node.kind !== 'pixel') return null;
    const d = this.doc;
    const grid = celOf(d, node).grid;
    const k = Math.max(d.width, d.height) / S;
    const out = new Uint8ClampedArray(S * S * 4);
    const w = Math.max(1, Math.round(d.width / k)), h = Math.max(1, Math.round(d.height / k));
    const ox = Math.floor((S - w) / 2), oy = Math.floor((S - h) / 2);
    const px = [0, 0, 0, 0];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        grid.read(Math.min(d.width - 1, Math.floor((x + 0.5) * k)), Math.min(d.height - 1, Math.floor((y + 0.5) * k)), px);
        out.set(px, ((y + oy) * S + x + ox) * 4);
      }
    return { data: out, w: S, h: S };
  }

  /** Small grey preview of a layer's mask: white shows, black hides. */
  maskThumb(node: LayerNode, S: number): { data: Uint8ClampedArray; w: number; h: number } | null {
    if (!node.mask) return null;
    const d = this.doc;
    const grid = node.mask.grid;
    const k = Math.max(d.width, d.height) / S;
    const out = new Uint8ClampedArray(S * S * 4);
    const w = Math.max(1, Math.round(d.width / k)), h = Math.max(1, Math.round(d.height / k));
    const ox = Math.floor((S - w) / 2), oy = Math.floor((S - h) / 2);
    const px = [0, 0, 0, 0];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        grid.read(Math.min(d.width - 1, Math.floor((x + 0.5) * k)), Math.min(d.height - 1, Math.floor((y + 0.5) * k)), px);
        const v = 255 - px[3];
        out.set([v, v, v, 255], ((y + oy) * S + x + ox) * 4);
      }
    return { data: out, w: S, h: S };
  }

  /**
   * The composite for the navigator and other previews: in the main window the newest copy the GPU
   * sent back without waiting (it follows the drawing live, at most a frame or two behind); a sent
   * copy in panel windows. Only when there is no copy yet is it read back directly, once.
   */
  compositeImage(): { data: Uint8ClampedArray; w: number; h: number } | null {
    this.previewWantedAt = performance.now();
    const live = this.compositeLive();
    if (live && live.doc === this.doc.id && live.w === this.doc.width && live.h === this.doc.height) {
      if (live.ver !== this.compVersion()) this.requestRender(); // a newer copy is asked for on the next frame
      return live;
    }
    const px = this.readComposite();
    return px ? { data: px, w: this.doc.width, h: this.doc.height } : null;
  }
  /** Set by the canvas: how many composites the GPU has made (tells whether the picture changed). */
  compVersion: () => number = () => 0;
  /** Set by the canvas: the newest picture copied back from the GPU. */
  compositeLive: () => { data: Uint8ClampedArray; w: number; h: number; ver: number; doc: string } | null = () => null;
  /** when a preview last asked for the picture (copies are made only while someone shows one) */
  previewWantedAt = 0;

  /** A stroke or drag on the canvas is going on (previews wait, a light keeps its shape). */
  interacting = false;
  setInteracting(on: boolean): void {
    if (this.interacting === on) return;
    this.interacting = on;
    freezeLightShape(on);
    if (!on) {
      // redo the light's shape with the finished stroke, and let the previews catch up
      if (hasLight(this.doc.root)) this.invalidateHook?.();
      this.requestRender();
    }
  }

  /** Colour of one pixel of the whole picture, computed on the CPU (tests compare it with the screen). */
  compositeAt(x: number, y: number): RGBA {
    return compositeAt(this.doc, x, y) as RGBA;
  }

  /** Colour of one pixel of the active layer (status bar, tests). */
  pixelAt(x: number, y: number): RGBA {
    const n = this.activeNode;
    if (n?.kind !== 'pixel') return [0, 0, 0, 0];
    return celOf(this.doc, n).grid.read(x, y, [0, 0, 0, 0]) as RGBA;
  }
}

/** Keeps the custom brush pictures in sync with settings. */
export function syncStamps(): void {
  stamps.clear();
  for (const pr of BRUSH_PRESETS) {
    const b = rowsToB64(pr.rows);
    stamps.set(pr.id, { id: pr.id, name: t(`brushes.p_${pr.key}`), w: b.w, h: b.h, data: b64ToBytes(b.b64) });
  }
  for (const b of settings.v.customBrushes) {
    try {
      stamps.set(b.id, { id: b.id, name: b.name, w: b.w, h: b.h, data: Uint8ClampedArray.from(atob(b.b64), (c) => c.charCodeAt(0)) });
    } catch {
      /* a broken entry is skipped */
    }
  }
}

// ---------- panel windows ----------
// A panel moved to its own window runs this same code with ?satellite=<panel>. Its editor only
// mirrors the main window: actions are sent to the main window, which owns the document.
export const satellitePanel: string | null = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('satellite') : null;

const FORWARD = new Set([
  'setTool', 'setOpts', 'setColor', 'swapColors', 'setBrush', 'rememberColor', 'selectLayer', 'setActiveLayer', 'toggleVisible', 'toggleLock',
  'toggleCollapsed', 'renameLayer', 'setLayerOpacity', 'setBlend', 'setColorLabel', 'addLayer', 'addGroup', 'groupSelected', 'ungroup',
  'duplicateLayer', 'deleteLayer', 'moveLayer', 'dropLayers', 'mergeDown', 'mergeVisible', 'selectLayerPixels', 'historyJump', 'undo',
  'redo', 'fit', 'zoomTo', 'zoomStep', 'pan', 'center', 'setView', 'deselect', 'selectAll', 'makeBrush', 'setFrame', 'addFrame', 'deleteFrames',
  'moveFrame', 'setFrameDuration', 'addAdjustLayer', 'previewAdjust', 'commitAdjust', 'addLightLayer', 'setLight', 'fitLight', 'toggleSolo', 'clearSolo', 'toggleClip', 'setColorMode', 'saveBrushSlot', 'loadBrushSlot', 'editBrushSlot', 'addMask', 'deleteMask', 'toggleMask', 'invertMask', 'applyMask', 'linkCels', 'unlinkCel', 'toggleLink', 'addTag', 'editTag', 'togglePlay', 'play', 'stop'
]);
const SYNCED = new Set(['pickerTarget', 'dialog', 'lightCardOpen', 'lightSel', 'smoothing', 'pixelPerfect', 'alphaLock', 'loopMode', 'onion', 'frameRange', 'maskEdit', 'maskView']);

export type RemoteMsg = { method?: string; args?: unknown[]; key?: string; value?: unknown };
let remoteSend: ((m: RemoteMsg) => void) | null = null;
export function setRemoteSend(fn: (m: RemoteMsg) => void): void {
  remoteSend = fn;
}

function makeEditor(): Editor {
  const e = new Editor();
  if (!satellitePanel) return e;
  return new Proxy(e, {
    get(target, key, _r) {
      if (key === '__raw') return target;
      const v = Reflect.get(target, key, target);
      if (typeof v === 'function') {
        if (typeof key === 'string' && FORWARD.has(key)) return (...args: unknown[]) => remoteSend?.({ method: key, args: JSON.parse(JSON.stringify(args)) });
        return v.bind(target);
      }
      return v;
    },
    set(target, key, value) {
      Reflect.set(target, key, value, target);
      if (typeof key === 'string' && SYNCED.has(key)) remoteSend?.({ key, value: JSON.parse(JSON.stringify(value)) });
      return true;
    }
  });
}

export const editor = makeEditor();
/** The editor without the panel-window forwarding (used to apply what the main window sends). */
export const rawEditor = (editor as unknown as { __raw?: Editor }).__raw ?? editor;
