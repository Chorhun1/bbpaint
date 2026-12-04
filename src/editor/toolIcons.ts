// Tool bar icons. Tools with sub-modes show the icon of the current mode (SPEC 4.15).
import { editor as ed, type Side, type ToolId } from './state.svelte';

const ICON: Record<ToolId, string> = {
  pointer: 'tool-pointer',
  brush: 'tool-brush',
  eraser: 'tool-eraser',
  bucket: 'tool-bucket',
  shape: 'tool-shape-rect',
  shading: 'tool-shading',
  gradient: 'tool-gradient',
  eyedropper: 'tool-eyedropper',
  wand: 'tool-wand-contiguous',
  select: 'tool-select-rect',
  lasso: 'tool-lasso',
  move: 'tool-move',
  hand: 'tool-hand',
  text: 'tool-text'
};

/** Icon for a tool as configured on one button (the left button decides for the tool bar). */
export function toolIcon(id: ToolId, side: Side = 'left'): string {
  const o = ed.opts(side);
  if (id === 'shape') return `tool-shape-${o.shapeKind}`;
  if (id === 'select') return o.selectShape === 'ellipse' ? 'tool-select-ellipse' : 'tool-select-rect';
  if (id === 'wand') return o.wandContiguous ? 'tool-wand-contiguous' : 'tool-wand-global';
  return ICON[id];
}

/** Which button's options the tool bar shows for a tool: the button the tool is on (left first). */
export function iconSide(id: ToolId): Side {
  return ed.leftTool === id ? 'left' : ed.rightTool === id ? 'right' : 'left';
}
