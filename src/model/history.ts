// Undo/redo (ARCHITECTURE 6). One entry = changed tiles (before/after) and/or a structural change.
import { TILE, TileGrid, type Rect } from './tiles';
import { cloneStructure, type Doc, type GroupNode } from './doc';

type TilePatch = { grid: TileGrid; key: string; before: Uint8ClampedArray | null; after: Uint8ClampedArray | null };
type Structure = { root: GroupNode; activeLayerId: string };

export type Entry = {
  label: string; // i18n key shown in the history panel
  patches: TilePatch[];
  structure?: { before: Structure; after: Structure };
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

const snapshot = (doc: Doc): Structure => ({ root: cloneStructure(doc.root), activeLayerId: doc.activeLayerId });

export class History {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private bytes = 0;
  constructor(public limitBytes = 512 * 1024 * 1024) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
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
  commitPixels(tx: Transaction): boolean {
    const patches = tx.toPatches();
    if (!patches.length) return false;
    this.push({ label: tx.label, patches, bytes: patches.length * TILE * TILE * 8 });
    return true;
  }

  /** Runs a structural change (add, delete, move, rename...) and records it. */
  structural(doc: Doc, label: string, change: () => void): void {
    const before = snapshot(doc);
    change();
    const after = snapshot(doc);
    this.push({ label, patches: [], structure: { before, after }, bytes: 1024 });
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
    }
    for (const p of e.patches) {
      const data = p[side];
      if (data) p.grid.tiles.set(p.key, data.slice());
      else p.grid.tiles.delete(p.key);
      onDirty(p.grid, tileRect(p.key));
    }
  }

  private push(e: Entry) {
    this.undoStack.push(e);
    this.redoStack = [];
    this.bytes += e.bytes;
    while (this.bytes > this.limitBytes && this.undoStack.length > 1) {
      const old = this.undoStack.shift()!;
      this.bytes -= old.bytes;
    }
  }
}
