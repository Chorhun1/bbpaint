// Panel layout, like After Effects: the work area is one tree. A split lays its children out in a
// row or a column; a stack holds panels as tabs. The canvas is a stack of its own (the 'canvas'
// pseudo panel), so panels can go on any side of it, in as many rows and columns as wanted.
// Dropping a panel on the edge of any stack (or of the whole area) splits it there; dropping it in
// the middle adds it as a tab. Layouts from the old fixed docks (version 1) are converted.
import { newId } from '../model/doc';
import { settings } from './settings.svelte';

export const PANEL_IDS = ['tools', 'color', 'palette', 'brushes', 'layers', 'navigator', 'history', 'colorShading'] as const;
export type PanelId = (typeof PANEL_IDS)[number];
/** Panels plus the canvas, which lives in the tree too. */
export type SlotId = PanelId | 'canvas';
export type ToolbarPos = 'left' | 'right' | 'top' | 'bottom';
export type Side = 'left' | 'right' | 'top' | 'bottom';

/**
 * `sized`: the user gave it a height, so tool options no longer just fit their content.
 * `locked`: a canvas pane that keeps showing its picture when another tab is chosen (After Effects).
 */
export type Stack = { kind: 'stack'; id: string; tabs: SlotId[]; active: number; collapsed: boolean; size: number; sized?: boolean; locked?: boolean };
export type Split = { kind: 'split'; id: string; dir: 'row' | 'col'; children: LNode[]; size: number };
export type LNode = Stack | Split;
/** A panel moved out into its own window (can sit on another monitor). Logical pixels. */
export type PanelWindow = { panel: PanelId; x: number; y: number; w: number; h: number };
export type Layout = { version: 2; root: LNode; toolbar: ToolbarPos; locked: boolean; windows: PanelWindow[]; lockedPanels?: PanelId[] };

const stack = (tabs: SlotId[], size = 1): Stack => ({ kind: 'stack', id: newId('stack'), tabs, active: 0, collapsed: false, size });
const split = (dir: 'row' | 'col', children: LNode[], size = 1): Split => ({ kind: 'split', id: newId('split'), dir, children, size });

/** The default 'Picture' layout: canvas with the layers under it, tool options, colour and palette on the right. */
export function defaultLayout(): Layout {
  return {
    version: 2,
    toolbar: 'left',
    locked: false,
    windows: [],
    root: split('row', [
      split('col', [stack(['canvas'], 600), stack(['layers'], 196)], 1100),
      split('col', [stack(['tools'], 0.55), stack(['color'], 1.55), stack(['palette', 'brushes', 'navigator', 'history'], 0.8)], 392)
    ])
  };
}

// ---------- the old layout (fixed docks) ----------
type OldStack = { tabs: string[]; active: number; collapsed: boolean; weight: number };
type OldSlot = { stacks: OldStack[]; weight: number };
type OldDock = { slots: OldSlot[]; size: number };
type OldLayout = { version: 1; docks: Record<string, OldDock | undefined>; toolbar: ToolbarPos; locked: boolean; windows?: PanelWindow[]; lockedPanels?: PanelId[] };

function fromV1(o: OldLayout): Layout {
  const conv = (d: OldDock | undefined, dir: 'row' | 'col', size: number): LNode | null => {
    if (!d?.slots?.length) return null;
    const across = dir === 'col' ? 'row' : 'col';
    const slots = d.slots.map((s) => {
      const sts = s.stacks.map((st) => ({ ...stack(st.tabs as SlotId[], st.weight || 1), active: st.active, collapsed: st.collapsed }));
      return sts.length === 1 ? { ...sts[0], size: s.weight || 1 } : split(across, sts, s.weight || 1);
    });
    return split(dir, slots, size);
  };
  const D = o.docks;
  const center: LNode[] = [];
  const top = conv(D.top, 'row', D.top?.size ?? 160);
  if (top) center.push(top);
  center.push(stack(['canvas'], 600));
  const bottom = conv(D.bottom, 'row', D.bottom?.size ?? 196);
  if (bottom) center.push(bottom);
  const row: LNode[] = [];
  for (const [k, n] of [['leftOuter', conv(D.leftOuter, 'col', D.leftOuter?.size ?? 240)], ['left', conv(D.left, 'col', D.left?.size ?? 220)]] as const) if (n) row.push(n), void k;
  row.push(split('col', center, 1100));
  for (const n of [conv(D.right, 'col', D.right?.size ?? 392), conv(D.rightOuter, 'col', D.rightOuter?.size ?? 260)]) if (n) row.push(n);
  return { version: 2, root: split('row', row), toolbar: o.toolbar, locked: o.locked, windows: o.windows ?? [], lockedPanels: o.lockedPanels };
}

function upgrade(raw: unknown): Layout | null {
  const x = raw as { version?: number };
  if (!x || typeof x !== 'object') return null;
  if (x.version === 2 && (raw as Layout).root) return raw as Layout;
  if (x.version === 1 && (raw as OldLayout).docks) return fromV1(raw as OldLayout);
  return null;
}

// ---------- tree helpers ----------
export function* stacks(n: LNode): Generator<Stack> {
  if (n.kind === 'stack') yield n;
  else for (const c of n.children) yield* stacks(c);
}
function findWithParent(root: LNode, id: string, parent: Split | null = null): { node: LNode; parent: Split | null } | null {
  if (root.id === id) return { node: root, parent };
  if (root.kind === 'split')
    for (const c of root.children) {
      const f = findWithParent(c, id, root);
      if (f) return f;
    }
  return null;
}
/** A split holding nothing but canvas panes. */
function canvasOnly(n: LNode): boolean {
  return [...stacks(n)].every((st) => st.tabs.includes('canvas'));
}
/** Drops empty stacks, splits with one child, and splits inside a split of the same direction. */
function tidy(n: LNode): LNode | null {
  if (n.kind === 'stack') return n.tabs.length ? n : null;
  const kids: LNode[] = [];
  for (const c of n.children) {
    const t = tidy(c);
    if (!t) continue;
    // a split of canvas panes only stays its own split, so its splitters never take room from panels
    if (t.kind === 'split' && t.dir === n.dir && !canvasOnly(t)) {
      // a row inside a row: its children join the outer row, keeping their share
      const sum = t.children.reduce((a, b) => a + b.size, 0) || 1;
      for (const g of t.children) kids.push({ ...g, size: (g.size / sum) * t.size });
    } else kids.push(t);
  }
  if (!kids.length) return null;
  if (kids.length === 1) return { ...kids[0], size: n.size };
  return { ...n, children: kids };
}

/** Drop position while dragging a panel tab. */
export type DropTarget = { kind: 'tab'; stackId: string } | { kind: 'side'; nodeId: string; side: Side };

class LayoutStore {
  l = $state<Layout>(defaultLayout());
  drag = $state<{ panel: PanelId; fromStack: string } | null>(null);
  hoverTarget = $state<DropTarget | null>(null);
  /** ` key (like After Effects): a panel stack (its id) or the canvas fills the work area. */
  maximized = $state<string | null>(null);
  /** Set by the panes store: makes a canvas pane the active one. */
  onPanePicked: ((id: string) => void) | null = null;
  /** A document tab being dragged to a canvas pane or a new one. */
  docDrag = $state<{ name: string } | null>(null);
  private pointer = { x: -1, y: -1 };
  trackPointer(x: number, y: number): void {
    this.pointer = { x, y };
  }
  /** Fills the work area with the panel under the pointer (or the canvas); again to go back. */
  toggleMaximize(): void {
    if (this.maximized) {
      this.maximized = null;
      return;
    }
    const el = document.elementFromPoint(this.pointer.x, this.pointer.y) as HTMLElement | null;
    const id = el?.closest<HTMLElement>('[data-drop-stack]')?.dataset.dropStack;
    const st = id ? [...stacks(this.l.root)].find((s) => s.id === id) : null;
    this.maximized = st && !st.tabs.includes('canvas') ? st.id : 'canvas';
    if (st?.tabs.includes('canvas') && st.id !== this.activePane) this.onPanePicked?.(st.id);
  }

  load(): void {
    try {
      const raw = settings.v.layout ? upgrade(JSON.parse(settings.v.layout)) : null;
      if (raw) {
        // multi-canvas is off when the program starts: one canvas pane
        this.l = this.repair(raw);
        const [first, ...rest] = this.canvasPanes;
        if (first?.locked) delete first.locked;
        for (const st of rest) this.removeCanvasPane(st.id);
        return;
      }
    } catch {
      /* broken layout: start from the default */
    }
    this.l = defaultLayout();
  }

  /** Unknown panels and duplicates out, exactly one canvas, tidy tree. */
  private repair(l: Layout): Layout {
    l.version = 2;
    l.windows = Array.isArray(l.windows) ? l.windows : [];
    const seen = new Set<string>();
    for (const w of l.windows) seen.add(w.panel);
    let canvas = false;
    for (const st of stacks(l.root)) {
      st.tabs = st.tabs.map((p) => ((p as string) === 'toolLeft' || (p as string) === 'toolRight' ? 'tools' : p));
      st.tabs = st.tabs.filter((p) => {
        // any number of canvas panes, each a stack of its own
        if (p === 'canvas') return (canvas = true);
        return (PANEL_IDS as readonly string[]).includes(p) && !seen.has(p) && (seen.add(p), true);
      });
      // the canvas is never a tab among panels
      if (st.tabs.includes('canvas') && st.tabs.length > 1) st.tabs = ['canvas'];
      if (!st.tabs.includes('canvas')) delete st.locked;
      st.active = Math.min(st.active, Math.max(0, st.tabs.length - 1));
      st.size = st.size > 0 ? st.size : 1;
    }
    let root = tidy(l.root) ?? stack(['canvas']);
    if (!canvas) root = split('row', [stack(['canvas'], 3), { ...root, size: 1 }]);
    if (root.kind === 'stack') root = split('row', [root]);
    l.root = root;
    if (!['left', 'right', 'top', 'bottom'].includes(l.toolbar)) l.toolbar = 'left';
    l.lockedPanels = (Array.isArray(l.lockedPanels) ? l.lockedPanels : []).filter((p, i, a) => (PANEL_IDS as readonly string[]).includes(p) && a.indexOf(p) === i);
    l.windows = l.windows.filter((w, i, a) => (PANEL_IDS as readonly string[]).includes(w.panel) && a.findIndex((x) => x.panel === w.panel) === i);
    return l;
  }

  save(): void {
    settings.set({ layout: JSON.stringify(this.l) });
  }

  private commit(fn: (l: Layout) => void): void {
    const copy: Layout = JSON.parse(JSON.stringify(this.l));
    fn(copy);
    this.l = this.repair(copy);
    this.save();
  }

  reset(): void {
    const keepToolbar = this.l.toolbar;
    this.l = defaultLayout();
    this.l.toolbar = keepToolbar;
    this.save();
    settings.set({ activeLayout: '' });
  }

  /** Bumped when saved workspaces change, so menus list them again. */
  savedRev = $state(0);

  apply(raw: unknown): void {
    const l = upgrade(raw);
    if (!l) return;
    this.l = this.repair(JSON.parse(JSON.stringify(l)));
    this.save();
  }

  /** The canvas pane that is being drawn in (there is always at least one canvas pane). */
  activePane = $state('');
  get canvasStack(): Stack {
    const all = this.canvasPanes;
    return all.find((s) => s.id === this.activePane) ?? all[0];
  }
  /** Every canvas pane, in tree order. */
  get canvasPanes(): Stack[] {
    return [...stacks(this.l.root)].filter((s) => s.tabs.includes('canvas'));
  }

  /** A new canvas pane on one side of a node (another pane, a panel or the whole area); its id. */
  addCanvasPane(target: { nodeId: string; side: Side }): string {
    const fresh = stack(['canvas']);
    this.commit((l) => {
      const id = findWithParent(l.root, target.nodeId) ? target.nodeId : this.canvasIn(l).id;
      const f = findWithParent(l.root, id);
      const node = f?.node;
      if (!f || !node || node.kind !== 'stack' || !node.tabs.includes('canvas')) return this.insertSide(l, id, target.side, fresh, 1);
      // beside a canvas pane: the canvas room is split, the panels around keep their sizes exactly
      const dir = target.side === 'left' || target.side === 'right' ? 'row' : 'col';
      const before = target.side === 'left' || target.side === 'top';
      const p = f.parent;
      if (p && p.dir === dir && canvasOnly(p)) {
        const s = node.size;
        node.size = fresh.size = s / 2;
        p.children.splice(p.children.indexOf(node) + (before ? 0 : 1), 0, fresh);
        return;
      }
      const wrap = split(dir, [], node.size);
      node.size = 1;
      fresh.size = 1;
      wrap.children = before ? [fresh, node] : [node, fresh];
      if (!p) l.root = split('row', [wrap]);
      else p.children[p.children.indexOf(node)] = wrap;
    });
    return fresh.id;
  }
  /** Closes a canvas pane (never the last one). Its room goes to the canvas next to it, so the panels keep their sizes. */
  removeCanvasPane(id: string): void {
    if (this.canvasPanes.length < 2) return;
    this.commit((l) => {
      const f = findWithParent(l.root, id);
      const st = f?.node;
      if (!st || st.kind !== 'stack' || !st.tabs.includes('canvas')) return;
      // climb while the pane is the only thing in its split (that split goes away with it)
      let node: LNode = st;
      let parent = f.parent;
      while (parent && parent.children.length === 1) {
        node = parent;
        parent = findWithParent(l.root, parent.id)?.parent ?? null;
      }
      if (parent) {
        const kids = parent.children;
        const i = kids.indexOf(node);
        const hasCanvas = (n: LNode) => [...stacks(n)].some((x) => x.tabs.includes('canvas'));
        const order = [...kids.slice(0, i).reverse(), ...kids.slice(i + 1)];
        const heir = order.find((k) => hasCanvas(k));
        if (heir) heir.size += node.size;
      }
      st.tabs = [];
      l.root = tidy(l.root) ?? l.root;
    });
  }
  isPaneLocked(id: string): boolean {
    return !!this.canvasPanes.find((s) => s.id === id)?.locked;
  }
  setPaneLocked(id: string, on: boolean): void {
    this.commit((l) => {
      const st = this.findStack(l, id);
      if (st?.tabs.includes('canvas')) st.locked = on || undefined;
    });
  }

  isShown(p: PanelId): boolean {
    return this.inWindow(p) || [...stacks(this.l.root)].some((st) => st.tabs.includes(p));
  }

  /** Shows a hidden panel under the last panel column, or brings a shown panel to the front. */
  show(p: PanelId): void {
    this.commit((l) => {
      for (const st of stacks(l.root)) {
        const i = st.tabs.indexOf(p);
        if (i >= 0) {
          st.active = i;
          st.collapsed = false;
          return;
        }
      }
      const all = [...stacks(l.root)].filter((s) => !s.tabs.includes('canvas'));
      const last = all[all.length - 1];
      const fresh = stack([p]);
      if (last) this.insertSide(l, last.id, 'bottom', fresh);
      else this.insertSide(l, this.canvasIn(l).id, 'right', fresh);
      // as much room as an average neighbour, not half of the last one
      const f = findWithParent(l.root, fresh.id);
      const sibs = f?.parent?.children.filter((c) => c !== fresh && !(c.kind === 'stack' && c.collapsed)) ?? [];
      if (sibs.length) fresh.size = sibs.reduce((x, c) => x + c.size, 0) / sibs.length;
    });
  }

  private canvasIn(l: Layout): Stack {
    return [...stacks(l.root)].find((s) => s.tabs.includes('canvas'))!;
  }

  inWindow(p: PanelId): boolean {
    return this.l.windows.some((w) => w.panel === p);
  }

  private takeOut(l: Layout, p: PanelId): void {
    for (const st of stacks(l.root)) st.tabs = st.tabs.filter((x) => x !== p);
  }

  /** Takes a panel out of the tree into its own window entry. */
  detach(p: PanelId, at: Omit<PanelWindow, 'panel'>): void {
    this.commit((l) => {
      this.takeOut(l, p);
      l.windows = [...l.windows.filter((w) => w.panel !== p), { panel: p, ...at }];
    });
  }

  /** The window was closed or the panel is docked again. */
  reattach(p: PanelId, show = true): void {
    this.commit((l) => {
      l.windows = l.windows.filter((w) => w.panel !== p);
    });
    if (show && !this.isShown(p)) this.show(p);
  }

  setWindowRect(p: PanelId, r: Omit<PanelWindow, 'panel'>): void {
    const w = this.l.windows.find((x) => x.panel === p);
    if (!w) return;
    Object.assign(w, r);
    this.save();
  }

  hide(p: PanelId): void {
    this.commit((l) => {
      l.windows = l.windows.filter((w) => w.panel !== p);
      this.takeOut(l, p);
    });
  }

  toggle(p: PanelId): void {
    if (this.isShown(p)) this.hide(p);
    else this.show(p);
  }

  private findStack(l: Layout, id: string): Stack | null {
    for (const st of stacks(l.root)) if (st.id === id) return st;
    return null;
  }

  setActive(stackId: string, i: number): void {
    this.commit((l) => {
      const st = this.findStack(l, stackId);
      if (st) {
        st.active = i;
        st.collapsed = false;
      }
    });
  }

  toggleCollapsed(stackId: string): void {
    this.commit((l) => {
      const st = this.findStack(l, stackId);
      if (st) st.collapsed = !st.collapsed;
    });
  }

  /** A locked panel stays where it is: it cannot be dragged away, closed or taken out. */
  isPanelLocked(p: PanelId): boolean {
    return this.l.locked || !!this.l.lockedPanels?.includes(p);
  }

  togglePanelLock(p: PanelId): void {
    this.commit((l) => {
      const set = new Set(l.lockedPanels ?? []);
      if (set.has(p)) set.delete(p);
      else set.add(p);
      l.lockedPanels = [...set];
    });
  }

  setLocked(v: boolean): void {
    this.commit((l) => (l.locked = v));
  }

  setToolbar(pos: ToolbarPos): void {
    this.commit((l) => (l.toolbar = pos));
  }

  /** Splitter drag: new shares for the children of a split (not saved until the drag ends). */
  setSizes(splitId: string, sizes: number[]): void {
    const f = findWithParent(this.l.root, splitId);
    if (f?.node.kind !== 'split') return;
    f.node.children.forEach((c, i) => (c.size = Math.max(0.0001, sizes[i] ?? c.size)));
  }

  /**
   * Before a splitter moves: every child's share becomes its current size in pixels, and panels
   * that fitted their content get a real share. Otherwise dragging next to such a panel would move
   * a different line than the one dragged.
   */
  freezeSizes(splitId: string, px: number[]): void {
    const f = findWithParent(this.l.root, splitId);
    if (f?.node.kind !== 'split') return;
    f.node.children.forEach((c, i) => {
      if (c.kind === 'stack' && c.collapsed) return;
      c.size = Math.max(1, px[i] ?? c.size);
      if (c.kind === 'stack') c.sized = true;
    });
  }

  /** Sets a node's share directly (e.g. to give a panel more room). */
  setNodeSize(id: string, size: number): void {
    const f = findWithParent(this.l.root, id);
    if (f) f.node.size = size;
  }

  /** Puts `fresh` on one side of node `id`: into its row/column, or a new one around it. */
  private insertSide(l: Layout, id: string, side: Side, fresh: Stack, even = 0): void {
    const f = findWithParent(l.root, id);
    if (!f) {
      (l.root as Split).children.push(fresh);
      return;
    }
    const dir = side === 'left' || side === 'right' ? 'row' : 'col';
    const before = side === 'left' || side === 'top';
    const node = f.node;
    // next to the canvas a panel starts narrow; next to another panel it shares the room evenly
    const share = even || (node.kind === 'stack' && node.tabs.includes('canvas') ? 0.3 : 1);
    if (!f.parent && node.kind === 'split' && node.dir === dir) {
      // an edge of the whole work area: a new row or column along that edge
      const sum = node.children.reduce((x, c) => x + c.size, 0) || 1;
      fresh.size = sum * 0.22;
      if (before) node.children.unshift(fresh);
      else node.children.push(fresh);
      return;
    }
    if (f.parent && f.parent.dir === dir) {
      const kids = f.parent.children;
      const i = kids.indexOf(node);
      const s = node.size;
      fresh.size = (s * share) / (1 + share);
      node.size = s / (1 + share);
      kids.splice(before ? i : i + 1, 0, fresh);
      return;
    }
    const wrap: Split = split(dir, [], node.size);
    node.size = 1;
    fresh.size = share;
    wrap.children = before ? [fresh, node] : [node, fresh];
    if (!f.parent) l.root = wrap;
    else f.parent.children[f.parent.children.indexOf(node)] = wrap;
  }

  /** Moves a panel to a drop target. */
  drop(panel: PanelId, target: DropTarget): void {
    // dropping the only tab of a stack onto that same stack changes nothing
    const from = [...stacks(this.l.root)].find((s) => s.tabs.includes(panel));
    const targetId = target.kind === 'tab' ? target.stackId : target.nodeId;
    if (from && from.tabs.length === 1 && from.id === targetId) return;
    this.commit((l) => {
      l.windows = l.windows.filter((w) => w.panel !== panel);
      this.takeOut(l, panel);
      if (target.kind === 'tab') {
        const st = this.findStack(l, target.stackId);
        if (st && !st.tabs.includes('canvas')) {
          st.tabs.push(panel);
          st.active = st.tabs.length - 1;
          st.collapsed = false;
          return;
        }
      }
      const side = target.kind === 'side' ? target.side : 'right';
      // the panel's old stack may now be empty: tidy first so the target is still where it looks
      l.root = tidy(l.root) ?? l.root;
      const id = findWithParent(l.root, targetId) ? targetId : target.kind === 'side' && target.nodeId === this.l.root.id ? l.root.id : this.canvasIn(l).id;
      this.insertSide(l, id, side, stack([panel]));
    });
  }

  /** Puts a panel on one side of the canvas (layers panel: switch between beside and under). */
  dockBesideCanvas(panel: PanelId, side: Side): void {
    this.drop(panel, { kind: 'side', nodeId: this.canvasStack.id, side });
  }
}

export const layout = new LayoutStore();
