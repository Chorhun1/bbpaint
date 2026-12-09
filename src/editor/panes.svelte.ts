// Canvas panes (After Effects viewers): the work area can hold several canvases. Each pane shows
// one open picture with its own zoom and position; the same picture may be in two panes. The pane
// clicked last is the active one: the layers, colours, tool options and the one live canvas follow
// it, and choosing a tab changes what it shows. A locked pane keeps its picture: choosing a tab then
// goes to the last unlocked pane, or a new pane when every pane is locked. Drawing works in any pane.
import { untrack } from 'svelte';
import { layout } from './layout.svelte';
import { editor as ed, type DocTab } from './state.svelte';

export type PaneView = { zoom: number; panX: number; panY: number };
export type PaneInfo = { tab: DocTab | null; view: PaneView | null };

class PanesStore {
  /** What each pane shows, by its stack id (not saved: tabs are opened again each time). */
  info = $state<Record<string, PaneInfo>>({});
  /** Pane ids, last clicked first. */
  private recent: string[] = [];
  /** True while this store itself switches the tab (the tab watcher then leaves things alone). */
  private switching = false;

  get active(): string {
    return layout.canvasStack?.id ?? '';
  }
  get many(): boolean {
    return layout.canvasPanes.length > 1;
  }
  of(id: string): PaneInfo {
    return this.info[id] ?? { tab: null, view: null };
  }
  /** Index of a tab among the open ones (-1 when it was closed). */
  private indexOf(tab: DocTab | null): number {
    return tab ? ed.tabs.indexOf(tab) : -1;
  }
  private touch(id: string) {
    this.recent = [id, ...this.recent.filter((x) => x !== id)];
  }

  /** Makes a pane the one being drawn in; its picture and view come with it. */
  activate(id: string): void {
    if (!layout.canvasPanes.some((s) => s.id === id)) return;
    const cur = this.active;
    this.touch(id);
    if (id === cur && this.info[id]) return;
    const p = this.info[id] ?? { tab: null, view: null };
    const tab = this.indexOf(p.tab) >= 0 ? p.tab : ed.tabs.length ? ed.tab : null;
    const i = this.indexOf(tab);
    // switch while the old pane is still the active one, so it keeps its own view
    if (i >= 0 && i !== ed.active) this.switchTo(i);
    else if (this.info[cur] && cur !== id) this.info[cur].view = { ...ed.view };
    layout.activePane = id;
    this.info[id] = { tab, view: p.view };
    if (p.view) ed.setView(p.view);
    else if (tab && p.tab !== tab) this.fitSoon();
  }

  private switchTo(i: number) {
    this.switching = true;
    try {
      ed.switchTab(i);
    } finally {
      this.switching = false;
    }
  }

  /** A new pane (split off `target`) showing `tab`, made active. */
  open(tab: DocTab, target: { nodeId: string; side: 'left' | 'right' | 'top' | 'bottom' }): void {
    const id = layout.addCanvasPane(target);
    this.info[id] = { tab, view: null };
    this.activate(id);
    this.fitSoon();
  }

  /** Shows `tab` in pane `id` (dropping a tab on a pane); false when the pane is locked. */
  show(id: string, tab: DocTab): boolean {
    const p = this.of(id);
    if (layout.isPaneLocked(id) && p.tab && p.tab !== tab) return false;
    if (p.tab === tab) return void this.activate(id), true;
    if (id !== this.active) {
      this.info[id] = { tab, view: null };
      this.activate(id);
      this.fitSoon();
      return true;
    }
    const i = this.indexOf(tab);
    if (i >= 0 && i !== ed.active) this.switchTo(i);
    this.info[id] = { tab, view: null };
    return true;
  }

  close(id: string): void {
    if (!this.many) return;
    const wasActive = id === this.active;
    layout.removeCanvasPane(id);
    delete this.info[id];
    this.recent = this.recent.filter((x) => x !== id);
    if (wasActive) this.activate(this.recent.find((x) => layout.canvasPanes.some((s) => s.id === x)) ?? layout.canvasPanes[0].id);
  }

  /** Splits the active pane; the new pane shows a picture no pane shows yet (A/B), else the same one. */
  split(side: 'right' | 'bottom' = 'right'): void {
    if (!ed.tabs.length) return;
    const shown = new Set(Object.values(this.info).map((p) => p.tab));
    const other = [...ed.tabs].reverse().find((t) => !shown.has(t));
    this.open(other ?? ed.tab, { nodeId: this.active, side });
  }

  /** View menu toggle: two panes (A/B), or back to one. */
  setMulti(on: boolean): void {
    if (on) {
      if (!this.many) this.split('right');
      return;
    }
    const keep = this.active;
    for (const s of layout.canvasPanes) if (s.id !== keep) {
      layout.removeCanvasPane(s.id);
      delete this.info[s.id];
    }
    this.recent = [keep];
  }

  /** Moves to the next canvas pane (A, B, ...). */
  next(): void {
    const ids = layout.canvasPanes.map((s) => s.id);
    if (ids.length < 2) return;
    this.activate(ids[(ids.indexOf(this.active) + 1) % ids.length]);
  }

  /** Set by the editor: puts the live canvas over the active pane right away. */
  placeNow: (() => void) | null = null;

  private fitSoon() {
    // once the live canvas has moved to its new place and knows its size
    requestAnimationFrame(() => requestAnimationFrame(() => ed.tabs.length && ed.fit()));
  }

  /** The tab changed some other way (tab bar, new or opened picture, a closed tab). */
  private tabChanged() {
    if (this.switching || !ed.tabs.length) return;
    const tab = ed.tab;
    const act = this.active;
    const cur = (this.info[act] ??= { tab: null, view: null });
    if (cur.tab === tab) return;
    const panes = layout.canvasPanes.map((s) => s.id);
    const order = [...this.recent.filter((x) => panes.includes(x)), ...panes.filter((x) => !this.recent.includes(x))];
    // already shown in another pane: go there rather than show it twice (A/B stays A/B)
    const showing = order.find((x) => x !== act && this.of(x).tab === tab);
    if (showing) return void this.activateKeepingTab(showing, tab);
    if (!layout.isPaneLocked(act) || this.indexOf(cur.tab) < 0) {
      cur.tab = tab;
      cur.view = null;
      return;
    }
    // the active pane is locked: the last unlocked pane, else a new one
    const free = order.find((x) => !layout.isPaneLocked(x));
    if (free) {
      this.info[free] = { tab, view: null };
      return void this.activateKeepingTab(free, tab);
    }
    const id = layout.addCanvasPane({ nodeId: act, side: 'right' });
    this.info[id] = { tab, view: null };
    this.activateKeepingTab(id, tab);
    this.fitSoon();
  }

  /** Moves the active pane without switching the tab again (it already is the one shown). */
  private activateKeepingTab(id: string, tab: DocTab) {
    this.touch(id);
    layout.activePane = id;
    const p = (this.info[id] ??= { tab, view: null });
    p.tab = tab;
    if (p.view) ed.setView(p.view);
  }

  /** Closed tabs leave their panes empty (an unlocked active pane takes the current tab). */
  private tabsChanged() {
    for (const [id, p] of Object.entries(this.info)) {
      if (p.tab && this.indexOf(p.tab) < 0) this.info[id] = { tab: null, view: null };
    }
    const act = this.info[this.active];
    if (ed.tabs.length && (!act || !act.tab)) this.info[this.active] = { tab: ed.tab, view: null };
  }

  /** Panes that left the tree are forgotten; the active one is always a real pane. */
  private treeChanged() {
    const ids = layout.canvasPanes.map((s) => s.id);
    for (const id of Object.keys(this.info)) if (!ids.includes(id)) delete this.info[id];
    if (!ids.includes(layout.activePane)) layout.activePane = ids[0] ?? '';
  }

  /** Starts watching the editor; once, from the editor. */
  start(): () => void {
    layout.onPanePicked = (id) => this.activate(id);
    ed.onViewLeave = (v) => {
      // the view of the active pane, kept when its picture is switched away from
      const p = this.info[this.active];
      if (p) p.view = v;
    };
    return $effect.root(() => {
      $effect(() => {
        void JSON.stringify(layout.canvasPanes.map((s) => s.id));
        untrack(() => this.treeChanged());
      });
      $effect(() => {
        void ed.tabs;
        untrack(() => this.tabsChanged());
      });
      $effect(() => {
        void ed.tab;
        untrack(() => this.tabChanged());
      });
    });
  }
}

export const panes = new PanesStore();
