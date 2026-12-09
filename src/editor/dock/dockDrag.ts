// Dragging a panel tab to another place (SPEC 4.11). Drop places are found from the element under
// the pointer: panel stacks and the canvas carry data-drop-stack, the work area .dockroot.
import { layout, type DropTarget, type PanelId, type Side } from '../layout.svelte';
import { settings } from '../settings.svelte';
import { panes } from '../panes.svelte';
import { editor as ed } from '../state.svelte';

/**
 * Where a dragged panel would go (After Effects style): near an edge of the whole work area, a new
 * row or column along that edge; on a panel (or the canvas), the side the pointer is nearest to
 * splits it there; the middle of a panel adds a tab. The canvas only splits.
 */
function targetAt(x: number, y: number): DropTarget | null {
  const root = document.querySelector<HTMLElement>('.dockroot');
  if (!root) return null;
  const rr = root.getBoundingClientRect();
  if (x < rr.left || y < rr.top || x > rr.right || y > rr.bottom) return null;
  const EDGE = 16;
  const rootId = root.dataset.node!;
  if (x - rr.left < EDGE) return { kind: 'side', nodeId: rootId, side: 'left' };
  if (rr.right - x < EDGE) return { kind: 'side', nodeId: rootId, side: 'right' };
  if (y - rr.top < EDGE) return { kind: 'side', nodeId: rootId, side: 'top' };
  if (rr.bottom - y < EDGE) return { kind: 'side', nodeId: rootId, side: 'bottom' };
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  const st = el?.closest<HTMLElement>('[data-drop-stack]');
  if (!st) return null;
  const r = st.getBoundingClientRect();
  const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
  const near = ([['left', fx], ['right', 1 - fx], ['top', fy], ['bottom', 1 - fy]] as [Side, number][]).sort((a, b) => a[1] - b[1])[0];
  const id = st.dataset.dropStack!;
  if (near[1] < 0.3 || st.dataset.canvas === '1') return { kind: 'side', nodeId: id, side: near[0] };
  return { kind: 'tab', stackId: id };
}

/** Starts listening after a tab press; becomes a drag once the pointer has moved a few pixels. */
export function pressTab(e: PointerEvent, panel: PanelId, fromStack: string): void {
  if (layout.isPanelLocked(panel) || e.button !== 0) return;
  const sx = e.clientX, sy = e.clientY;
  let dragging = false;
  let ghost: HTMLElement | null = null;
  let frame = 0, lastX = 0, lastY = 0;
  const section = (e.currentTarget as HTMLElement | null)?.closest<HTMLElement>('section.stack') ?? null;
  const move = (ev: PointerEvent) => {
    if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) {
      dragging = true;
      layout.drag = { panel, fromStack };
      if (settings.v.panelDragPreview && section) ghost = makeGhost(section);
    }
    if (dragging) {
      // the picture sits right by the pointer and moves with it at once
      if (ghost) ghost.style.transform = `translate3d(${ev.clientX + 14}px, ${ev.clientY + 14}px, 0)`;
      // finding the drop place is slower, so at most once per frame
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          layout.hoverTarget = targetAt(lastX, lastY);
        });
    }
  };
  const up = () => {
    ghost?.remove();
    if (frame) cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('keydown', key);
    if (dragging && layout.hoverTarget) layout.drop(panel, layout.hoverTarget);
    layout.drag = null;
    layout.hoverTarget = null;
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      layout.hoverTarget = null;
      up();
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('keydown', key);
}

/**
 * A see-through copy of the panel that follows the pointer while it is dragged (it does not take
 * pointer events, so the drop place underneath is still found).
 */
function makeGhost(section: HTMLElement): HTMLElement {
  const r = section.getBoundingClientRect();
  const g = section.cloneNode(true) as HTMLElement;
  // canvases come over empty: copy what they show
  const src = section.querySelectorAll('canvas');
  g.querySelectorAll('canvas').forEach((c, i) => {
    const o = src[i];
    if (!o || !o.width || !o.height) return;
    c.width = o.width;
    c.height = o.height;
    try {
      c.getContext('2d')?.drawImage(o, 0, 0);
    } catch {
      /* a WebGL canvas may not copy */
    }
  });
  g.removeAttribute('data-drop-stack');
  g.removeAttribute('data-drop-slot');
  g.removeAttribute('data-panels');
  // a small copy of the panel, shrunk to fit a fixed box
  const k = Math.min(1, 260 / r.width, 190 / r.height);
  Object.assign(g.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    margin: '0',
    width: `${r.width}px`,
    height: `${r.height}px`,
    transform: `scale(${k})`,
    transformOrigin: '0 0',
    transition: 'none'
  });
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: `${Math.round(r.width * k)}px`,
    height: `${Math.round(r.height * k)}px`,
    overflow: 'hidden',
    opacity: '0.85',
    pointerEvents: 'none',
    zIndex: '1000',
    borderRadius: '6px',
    outline: '2px solid var(--ui-accent)',
    boxShadow: '0 14px 40px rgba(0,0,0,0.45)',
    willChange: 'transform',
    transform: 'translate3d(-9999px, 0, 0)'
  });
  box.appendChild(g);
  document.body.appendChild(box);
  return box;
}

/** Drag on a splitter between two elements; reports the pixel delta along `axis`. */
export function splitterDrag(e: PointerEvent, axis: 'x' | 'y', onDelta: (d: number) => void, onEnd: () => void): void {
  if (e.button !== 0) return;
  e.preventDefault();
  const start = axis === 'x' ? e.clientX : e.clientY;
  const move = (ev: PointerEvent) => onDelta((axis === 'x' ? ev.clientX : ev.clientY) - start);
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    document.body.style.cursor = '';
    onEnd();
  };
  document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize';
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

/**
 * A document tab dragged into the work area (After Effects): the middle of a canvas pane shows the
 * picture there; an edge of a pane, of a panel or of the whole area opens a new canvas pane there.
 */
function docTargetAt(x: number, y: number): DropTarget | null {
  const t = targetAt(x, y);
  if (!t || t.kind === 'side') {
    if (t?.kind === 'side') {
      const el = document.querySelector<HTMLElement>(`[data-drop-stack="${t.nodeId}"]`);
      // the middle part of a canvas pane: show it there
      if (el?.dataset.canvas === '1') {
        const r = el.getBoundingClientRect();
        const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
        if (Math.min(fx, 1 - fx, fy, 1 - fy) > 0.22) return { kind: 'tab', stackId: t.nodeId };
      }
    }
    return t;
  }
  // a panel's middle: beside it, on the nearest side
  const el = document.querySelector<HTMLElement>(`[data-drop-stack="${t.stackId}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
  const near = ([['left', fx], ['right', 1 - fx], ['top', fy], ['bottom', 1 - fy]] as [Side, number][]).sort((a, b) => a[1] - b[1])[0];
  return { kind: 'side', nodeId: t.stackId, side: near[0] };
}

/** A press on a document tab: a click picks the tab, a drag puts it in a canvas pane. */
export function pressDocTab(e: PointerEvent, index: number): void {
  if (e.button !== 0) return;
  const tab = ed.tabs[index];
  if (!tab) return;
  const sx = e.clientX, sy = e.clientY;
  let dragging = false;
  let chip: HTMLElement | null = null;
  let frame = 0, lastX = 0, lastY = 0;
  const move = (ev: PointerEvent) => {
    if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) {
      dragging = true;
      layout.docDrag = { name: tab.doc.name };
      chip = document.createElement('div');
      chip.textContent = tab.doc.name;
      Object.assign(chip.style, {
        position: 'fixed', left: '0', top: '0', zIndex: '5000', pointerEvents: 'none', padding: '4px 10px',
        border: '1px solid var(--ui-accent)', borderRadius: '4px', background: 'var(--ui-panel-head)', color: 'var(--ui-text)',
        font: 'var(--ui-font-size) var(--ui-font, sans-serif)', boxShadow: '0 6px 18px rgba(0,0,0,0.35)', whiteSpace: 'nowrap'
      });
      document.body.append(chip);
    }
    if (!dragging) return;
    if (chip) chip.style.transform = `translate3d(${ev.clientX + 14}px, ${ev.clientY + 12}px, 0)`;
    lastX = ev.clientX;
    lastY = ev.clientY;
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        const tg = docTargetAt(lastX, lastY);
        // multi-canvas off: only a side of the canvas takes the tab (that turns multi-canvas on)
        layout.hoverTarget = panes.many || (tg?.kind === 'side' && layout.canvasPanes.some((s) => s.id === tg.nodeId)) ? tg : null;
      });
  };
  const up = () => {
    chip?.remove();
    if (frame) cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('keydown', key);
    const target = layout.hoverTarget;
    layout.docDrag = null;
    layout.hoverTarget = null;
    if (!dragging) {
      const i = ed.tabs.indexOf(tab);
      if (i >= 0) ed.switchTab(i);
      return;
    }
    if (!target) return;
    if (target.kind === 'tab') {
      if (!panes.show(target.stackId, tab)) ed.toast('panes.lockedToast');
    } else panes.open(tab, target);
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      layout.hoverTarget = null;
      dragging = true;
      up();
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('keydown', key);
}
