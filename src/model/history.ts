// Undo/redo (ARCHITECTURE 6). One entry = changed tiles (before/after) and/or a structural change.
import { TILE, TileGrid, type Rect } from './tiles';
import { cloneStructure, type Doc, type DocMode, type Frame, type GroupNode, type Tag } from './doc';
import type { Selection } from './selection';

type TilePatch = { grid: TileGrid; key: string; before: Uint8ClampedArray | null; after: Uint8ClampedArray | null };
type Structure = { root: GroupNode; activeLayerId: string; width: number; height: number; frames: Frame[]; activeFrame: number; tags: Tag[]; mode: DocMode; colorMode?: 'rgb' | 'indexed'; indexedPalette?: number[] };
type SelPair = { before: Selection | null; after: Selection | null };

export type Entry = {
  id: number;
  label: string; // i18n key shown in the history panel
  patches: TilePatch[];
  structure?: { before: Structure; after: Structure };
  sel?: SelPair;
  bytes: number;
};

export type DirtyFn = (grid: TileGrid, rect: Rect) => void;

/** A running change. Tools call touch() before writing to a tile, then commit() once. */
export class Transaction {
  private touched = new Map<TileGrid, Map<string, Uint8ClampedArray | null>>();
  constructor(public label: string) {}

  /** Remembers a tile's content before its first change in this transaction. */
  touch(grid: TileGrid, tx: number, ty: number): void {
    let m = this.touched.get(grid);
    if (!m) {
      m = new Map();
      this.touched.set(grid, m);
    }
    const key = `${tx},${ty}`;
    if (!m.has(key)) {
      const t = grid.tiles.get(key);
      m.set(key, t ? t.slice() : null);
    }
  }

  touchPixel(grid: TileGrid, x: number, y: number): void {
    this.touch(grid, (x / TILE) | 0, (y / TILE) | 0);
  }

  /** The tile as it was before this transaction (for strokes that recompute from the original). */
  beforeTile(grid: TileGrid, key: string): Uint8ClampedArray | null | undefined {
    return this.touched.get(grid)?.get(key);
  }

  /** Puts every touched tile back as it was; used by tools that redraw a preview on each move. */
  revert(onDirty?: DirtyFn): void {
    for (const [grid, m] of this.touched) {
      for (const [key, before] of m) {
        if (before) grid.tiles.set(key, before.slice());
        else grid.tiles.delete(key);
        onDirty?.(grid, tileRect(key));
      }
    }
    this.touched.clear();
  }

  /**
   * Takes over the tiles another transaction changed (a piece drawn separately, like a straight
   * part of a stroke): a tile this one had not touched yet keeps the other's "before".
   */
  absorb(other: Transaction): void {
    for (const [grid, m] of other.touched) {
      let mine = this.touched.get(grid);
      if (!mine) {
        mine = new Map();
        this.touched.set(grid, mine);
      }
      for (const [key, before] of m) if (!mine.has(key)) mine.set(key, before);
    }
    other.touched.clear();
  }

  /** Every tile changed in this transaction. */
  forEachTile(fn: (grid: TileGrid, key: string) => void): void {
    for (const [grid, m] of this.touched) for (const key of m.keys()) fn(grid, key);
  }

  isEmpty(): boolean {
    return this.touched.size === 0;
  }

  toPatches(): TilePatch[] {
    const out: TilePatch[] = [];
    for (const [grid, m] of this.touched) {
      for (const [key, before] of m) {
        const now = grid.tiles.get(key);
        const after = now && now.some((v) => v !== 0) ? now.slice() : null;
        if (!after && now) grid.tiles.delete(key); // keep empty tiles out of memory
        if (!sameTile(before, after)) out.push({ grid, key, before, after });
      }
    }
    return out;
  }
}

function sameTile(a: Uint8ClampedArray | null, b: Uint8ClampedArray | null): boolean {
  if (!a || !b) return a === b;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function tileRect(key: string): Rect {
  const [tx, ty] = key.split(',').map(Number);
  return { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE };
}

const snapshot = (doc: Doc): Structure => ({
  root: cloneStructure(doc.root),
  activeLayerId: doc.activeLayerId,
  width: doc.width,
  height: doc.height,
  frames: doc.frames.map((f) => ({ ...f })),
  activeFrame: doc.activeFrame,
  tags: doc.tags.map((t) => ({ ...t })),
  mode: doc.mode,
  colorMode: doc.colorMode,
  indexedPalette: doc.indexedPalette ? [...doc.indexedPalette] : undefined
});
const selBytes = (s: Selection | null) => (s ? s.mask.length : 0);

export class History {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private bytes = 0;
  private nextId = 1;
  constructor(public limitBytes = 512 * 1024 * 1024) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  /** Id of the newest applied entry (0 = none); compared with the saved id to know if a file changed. */
  get topId(): number {
    return this.undoStack.length ? this.undoStack[this.undoStack.length - 1].id : 0;
  }
  get size(): number {
    return this.undoStack.length;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.bytes = 0;
  }

  /** Records a pixel change. Returns false when nothing actually changed. */
  commitPixels(tx: Transaction, sel?: SelPair): boolean {
    const patches = tx.toPatches();
    const selChanged = !!sel && sel.before !== sel.after;
    if (!patches.length && !selChanged) return false;
    this.push({
      label: tx.label,
      patches,
      sel: selChanged ? sel : undefined,
      bytes: patches.length * TILE * TILE * 8 + (selChanged ? selBytes(sel!.before) + selBytes(sel!.after) : 0)
    });
    return true;
  }

  /** Records a selection-only change. */
  selection(label: string, before: Selection | null, after: Selection | null): void {
    if (before === after) return;
    this.push({ label, patches: [], sel: { before, after }, bytes: selBytes(before) + selBytes(after) });
  }

  /** Runs a structural change (add, delete, move, rename, resize...) and records it. */
  structural(doc: Doc, label: string, change: () => void, extraBytes = 0): void {
    const before = snapshot(doc);
    const selBefore = doc.selection;
    change();
    const after = snapshot(doc);
    const sel = selBefore !== doc.selection ? { before: selBefore, after: doc.selection } : undefined;
    this.push({ label, patches: [], structure: { before, after }, sel, bytes: 1024 + extraBytes });
  }

  /** Labels for the history panel, oldest first, and how many of them are applied. */
  list(): { labels: string[]; applied: number } {
    return {
      labels: [...this.undoStack.map((e) => e.label), ...[...this.redoStack].reverse().map((e) => e.label)],
      applied: this.undoStack.length
    };
  }

  /** Undoes or redoes until `applied` entries are applied (history panel click). */
  jumpTo(doc: Doc, applied: number, onDirty: DirtyFn): boolean {
    let moved = false;
    while (this.undoStack.length > applied && this.undo(doc, onDirty)) moved = true;
    while (this.undoStack.length < applied && this.redo(doc, onDirty)) moved = true;
    return moved;
  }

  undo(doc: Doc, onDirty: DirtyFn): string | null {
    const e = this.undoStack.pop();
    if (!e) return null;
    this.apply(doc, e, 'before', onDirty);
    this.redoStack.push(e);
    return e.label;
  }

  redo(doc: Doc, onDirty: DirtyFn): string | null {
    const e = this.redoStack.pop();
    if (!e) return null;
    this.apply(doc, e, 'after', onDirty);
    this.undoStack.push(e);
    return e.label;
  }

  private apply(doc: Doc, e: Entry, side: 'before' | 'after', onDirty: DirtyFn) {
    if (e.structure) {
      const s = e.structure[side];
      doc.root = cloneStructure(s.root);
      doc.activeLayerId = s.activeLayerId;
      doc.width = s.width;
      doc.height = s.height;
      doc.frames = s.frames.map((f) => ({ ...f }));
      doc.activeFrame = Math.min(s.activeFrame, doc.frames.length - 1);
      doc.tags = s.tags.map((t) => ({ ...t }));
      doc.mode = s.mode;
      doc.colorMode = s.colorMode;
      doc.indexedPalette = s.indexedPalette ? [...s.indexedPalette] : undefined;
    }
    if (e.sel) doc.selection = e.sel[side];
    for (const p of e.patches) {
      const data = p[side];
      if (data) p.grid.tiles.set(p.key, data.slice());
      else p.grid.tiles.delete(p.key);
      onDirty(p.grid, tileRect(p.key));
    }
  }

  private push(partial: Omit<Entry, 'id'>) {
    const e: Entry = { ...partial, id: this.nextId++ };
    this.undoStack.push(e);
    this.redoStack = [];
    this.bytes += e.bytes;
    while (this.bytes > this.limitBytes && this.undoStack.length > 1) {
      const old = this.undoStack.shift()!;
      this.bytes -= old.bytes;
    }
  }
}
