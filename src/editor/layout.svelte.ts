// Panel layout (SPEC 4.11): docks on the left, right and bottom; each dock holds slots along its
// length, each slot holds one or more panel stacks side by side, each stack holds panels as tabs.
import { newId } from '../model/doc';
import { settings } from './settings.svelte';

export const PANEL_IDS = ['tools', 'color', 'palette', 'layers', 'navigator', 'history'] as const;
export type PanelId = (typeof PANEL_IDS)[number];
export type DockId = 'left' | 'right' | 'bottom';
export type ToolbarPos = 'left' | 'right' | 'top' | 'bottom';

export type Stack = { id: string; tabs: PanelId[]; active: number; collapsed: boolean; weight: number };
export type Slot = { id: string; stacks: Stack[]; weight: number };
export type Dock = { slots: Slot[]; size: number };
export type Layout = { version: 1; docks: Record<DockId, Dock>; toolbar: ToolbarPos; locked: boolean };

const stack = (tabs: PanelId[], weight = 1): Stack => ({ id: newId('stack'), tabs, active: 0, collapsed: false, weight });
const slot = (stacks: Stack[], weight = 1): Slot => ({ id: newId('slot'), stacks, weight });

/** The default 'Picture' layout: tool options left/right on top, colour, palette; layers at the bottom. */
export function defaultLayout(): Layout {
  return {
    version: 1,
    toolbar: 'left',
    locked: false,
    docks: {
      left: { slots: [], size: 220 },
      right: {
        size: 392,
        slots: [slot([stack(['tools'])], 0.55), slot([stack(['color'])], 1.55), slot([stack(['palette', 'navigator', 'history'])], 0.8)]
      },
      bottom: { size: 196, slots: [slot([stack(['layers'])])] }
    }
  };
}

function valid(l: unknown): l is Layout {
  const x = l as Layout;
  return !!x && x.version === 1 && !!x.docks?.left && !!x.docks?.right && !!x.docks?.bottom;
}

/** Drop position while dragging a panel tab. */
export type DropTarget =
  | { kind: 'tab'; stackId: string }
  | { kind: 'beside'; stackId: string; after: boolean } // same slot, next to the stack
  | { kind: 'slot'; slotId: string; after: boolean } // new slot before/after
  | { kind: 'dock'; dock: DockId; after: boolean }; // new slot at a dock end

class LayoutStore {
  l = $state<Layout>(defaultLayout());
  drag = $state<{ panel: PanelId; fromStack: string } | null>(null);
  hoverTarget = $state<DropTarget | null>(null);

  load(): void {
    try {
      const raw = settings.v.layout ? JSON.parse(settings.v.layout) : null;
      if (valid(raw)) {
        this.l = this.repair(raw);
        return;
      }
    } catch {
      /* broken layout: start from the default */
    }
    this.l = defaultLayout();
  }

  /** Drops unknown panels and duplicates, keeps every panel id at most once. */
  private repair(l: Layout): Layout {
    const seen = new Set<string>();
    for (const d of Object.values(l.docks)) {
      for (const s of d.slots) {
        for (const st of s.stacks) {
          // the separate left/right tool panels became one 'tools' panel
          st.tabs = st.tabs.map((p) => ((p as string) === 'toolLeft' || (p as string) === 'toolRight' ? 'tools' : p));
          st.tabs = st.tabs.filter((p) => (PANEL_IDS as readonly string[]).includes(p) && !seen.has(p) && (seen.add(p), true));
          st.active = Math.min(st.active, Math.max(0, st.tabs.length - 1));
        }
        s.stacks = s.stacks.filter((st) => st.tabs.length);
      }
      d.slots = d.slots.filter((s) => s.stacks.length);
    }
    if (!['left', 'right', 'top', 'bottom'].includes(l.toolbar)) l.toolbar = 'left';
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
  }

  apply(l: Layout): void {
    if (!valid(l)) return;
    this.l = this.repair(JSON.parse(JSON.stringify(l)));
    this.save();
  }

  isShown(p: PanelId): boolean {
    return Object.values(this.l.docks).some((d) => d.slots.some((s) => s.stacks.some((st) => st.tabs.includes(p))));
  }

  /** Shows a hidden panel at the end of the right dock, or brings a shown panel to the front. */
  show(p: PanelId): void {
    this.commit((l) => {
      for (const d of Object.values(l.docks))
        for (const s of d.slots)
          for (const st of s.stacks) {
            const i = st.tabs.indexOf(p);
            if (i >= 0) {
              st.active = i;
              st.collapsed = false;
              return;
            }
          }
      l.docks.right.slots.push(slot([stack([p])]));
    });
  }

  hide(p: PanelId): void {
    this.commit((l) => {
      for (const d of Object.values(l.docks)) for (const s of d.slots) for (const st of s.stacks) st.tabs = st.tabs.filter((x) => x !== p);
    });
  }

  toggle(p: PanelId): void {
    if (this.isShown(p)) this.hide(p);
    else this.show(p);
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

  setLocked(v: boolean): void {
    this.commit((l) => (l.locked = v));
  }

  setToolbar(pos: ToolbarPos): void {
    this.commit((l) => (l.toolbar = pos));
  }

  setDockSize(dock: DockId, size: number): void {
    const min = dock === 'bottom' ? 80 : 160;
    this.l.docks[dock].size = Math.max(min, Math.min(900, Math.round(size)));
  }

  setWeights(dock: DockId, slotWeights: number[] | null, slotId?: string, stackWeights?: number[]): void {
    const d = this.l.docks[dock];
    if (slotWeights) d.slots.forEach((s, i) => (s.weight = Math.max(0.1, slotWeights[i] ?? s.weight)));
    if (slotId && stackWeights) {
      const s = d.slots.find((x) => x.id === slotId);
      s?.stacks.forEach((st, i) => (st.weight = Math.max(0.1, stackWeights[i] ?? st.weight)));
    }
  }

  private findStack(l: Layout, id: string): Stack | null {
    for (const d of Object.values(l.docks)) for (const s of d.slots) for (const st of s.stacks) if (st.id === id) return st;
    return null;
  }

  /** Moves a panel to a drop target. */
  drop(panel: PanelId, target: DropTarget): void {
    this.commit((l) => {
      // take the panel out first
      for (const d of Object.values(l.docks)) for (const s of d.slots) for (const st of s.stacks) st.tabs = st.tabs.filter((x) => x !== panel);
      const fresh = stack([panel]);
      if (target.kind === 'tab') {
        const st = this.findStack(l, target.stackId);
        if (st) {
          st.tabs.push(panel);
          st.active = st.tabs.length - 1;
          st.collapsed = false;
          return;
        }
      }
      if (target.kind === 'beside') {
        for (const d of Object.values(l.docks))
          for (const s of d.slots) {
            const i = s.stacks.findIndex((st) => st.id === target.stackId);
            if (i >= 0) {
              s.stacks.splice(target.after ? i + 1 : i, 0, fresh);
              return;
            }
          }
      }
      if (target.kind === 'slot') {
        for (const d of Object.values(l.docks)) {
          const i = d.slots.findIndex((s) => s.id === target.slotId);
          if (i >= 0) {
            d.slots.splice(target.after ? i + 1 : i, 0, slot([fresh]));
            return;
          }
        }
      }
      if (target.kind === 'dock') {
        const d = l.docks[target.dock];
        if (target.after) d.slots.push(slot([fresh]));
        else d.slots.unshift(slot([fresh]));
        return;
      }
      l.docks.right.slots.push(slot([fresh])); // the target vanished: put it somewhere visible
    });
  }
}

export const layout = new LayoutStore();
