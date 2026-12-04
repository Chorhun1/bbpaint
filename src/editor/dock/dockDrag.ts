// Dragging a panel tab to another place (SPEC 4.11). Drop zones are found from the element under
// the pointer: stacks carry data-drop-stack / data-drop-slot / data-drop-dock attributes.
import { layout, type DockId, type DropTarget, type PanelId } from '../layout.svelte';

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
  const vertical = dock !== 'bottom'; // slots run top to bottom in side docks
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
  if (layout.l.locked || e.button !== 0) return;
  const sx = e.clientX, sy = e.clientY;
  let dragging = false;
  const move = (ev: PointerEvent) => {
    if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) {
      dragging = true;
      layout.drag = { panel, fromStack };
    }
    if (dragging) layout.hoverTarget = targetAt(ev.clientX, ev.clientY);
  };
  const up = () => {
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
