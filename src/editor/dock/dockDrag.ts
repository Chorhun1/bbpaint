// Dragging a panel tab to another place (SPEC 4.11). Drop zones are found from the element under
// the pointer: stacks carry data-drop-stack / data-drop-slot / data-drop-dock attributes.
import { horizontalDock, layout, type DockId, type DropTarget, type PanelId } from '../layout.svelte';
import { settings } from '../settings.svelte';

function targetAt(x: number, y: number): DropTarget | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!el) return null;
  const dockEnd = el.closest<HTMLElement>('[data-drop-dock]');
  if (dockEnd) return { kind: 'dock', dock: dockEnd.dataset.dropDock as DockId, after: dockEnd.dataset.after === '1' };
  const st = el.closest<HTMLElement>('[data-drop-stack]');
  if (!st) return null;
  const r = st.getBoundingClientRect();
  const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
  const dock = st.dataset.dock as DockId;
  const vertical = !horizontalDock(dock); // slots run top to bottom in side docks
  const along = vertical ? fy : fx; // position along the dock
  const across = vertical ? fx : fy; // position across the dock
  const slotId = st.dataset.dropSlot!;
  const stackId = st.dataset.dropStack!;
  if (along < 0.22) return { kind: 'slot', slotId, after: false };
  if (along > 0.78) return { kind: 'slot', slotId, after: true };
  if (across < 0.25) return { kind: 'beside', stackId, after: false };
  if (across > 0.75) return { kind: 'beside', stackId, after: true };
  return { kind: 'tab', stackId };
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
