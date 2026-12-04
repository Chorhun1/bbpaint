// What happens between pointer down and pointer up for each tool.
import { Transaction } from '../model/history';
import { celOf } from '../model/doc';
import type { RGBA } from '../model/color';
import { Painter, type Brush } from '../tools/painter';
import { Stroke } from '../tools/stroke';
import { anyMirror } from '../tools/mirror';
import { floodFill, replaceExact } from '../tools/fill';
import { pickComposite, pickLayer } from '../tools/pick';
import {
  dragBox,
  ellipseOutline,
  fillRows,
  line,
  polygonFill,
  polygonOutline,
  rectFill,
  rectOutline,
  shapeVertices,
  type Pt
} from '../tools/raster';
import type { Editor, Side } from './editor.svelte';

export type Mods = { shift: boolean; ctrl: boolean; alt: boolean };

export interface Session {
  move(p: Pt, mods: Mods, screen: { x: number; y: number }): void;
  up(p: Pt, mods: Mods): void;
  wheel?(deltaY: number): boolean;
  cancel(): void;
}

/** Last point drawn by brush/eraser, for Shift+click straight lines. */
let lastStrokeEnd: { layerId: string; p: Pt } | null = null;

function other(side: Side): Side {
  return side === 'left' ? 'right' : 'left';
}

export function brushSession(ed: Editor, side: Side, erase: boolean, p: Pt, mods: Mods): Session | null {
  const layer = ed.drawableLayer();
  if (!layer) return null;
  const grid = celOf(ed.doc, layer).grid;
  const brush: Brush = { ...ed.brushFor(side) };
  const color = ed.colorFor(side);
  const mirror = anyMirror(ed.mirror) ? { ...ed.mirror } : null;
  const tx = new Transaction(erase ? 'history.eraser' : 'history.brush');
  const newPainter = () => new Painter(grid, tx, color, erase ? 'erase' : 'paint', ed.alphaLock, mirror);
  let painter = newPainter();
  const flush = () => {
    const d = painter.takeDirty();
    if (d) ed.markDirty(grid, d);
  };

  // Shift at press: straight line from the last stroke end (or this point) to the cursor.
  const lineMode = mods.shift;
  const anchor = lineMode && lastStrokeEnd?.layerId === layer.id ? lastStrokeEnd.p : p;
  let stroke = new Stroke(painter, brush, ed.pixelPerfect);
  let end = p;
  if (lineMode) stroke.lineTo(anchor, p);
  else stroke.start(p);
  flush();

  return {
    move(q) {
      end = q;
      if (lineMode) {
        tx.revert(ed.markDirty);
        painter = newPainter();
        stroke = new Stroke(painter, brush, ed.pixelPerfect);
        stroke.lineTo(anchor, q);
      } else stroke.to(q);
      flush();
    },
    up() {
      flush();
      ed.commit(tx);
      lastStrokeEnd = { layerId: layer.id, p: end };
    },
    cancel() {
      tx.revert(ed.markDirty);
    }
  };
}

export function bucketSession(ed: Editor, side: Side, p: Pt, mods: Mods): Session | null {
  const layer = ed.drawableLayer();
  if (!layer) return null;
  const grid = celOf(ed.doc, layer).grid;
  const tx = new Transaction(mods.ctrl ? 'history.replaceColor' : 'history.fill');
  const color = ed.colorFor(side);
  const rect = mods.ctrl ? replaceExact(grid, tx, p.x, p.y, color) : floodFill(grid, tx, p.x, p.y, color, ed.fillTolerance);
  if (rect) ed.markDirty(grid, rect);
  ed.commit(tx);
  return null;
}

export function eyedropperSession(ed: Editor, side: Side, p: Pt): Session {
  const pick = (q: Pt) => {
    if (q.x < 0 || q.y < 0 || q.x >= ed.doc.width || q.y >= ed.doc.height) return;
    const n = ed.activeNode;
    const c: RGBA =
      ed.eyedropperSource === 'layer' && n?.kind === 'pixel' ? pickLayer(ed.doc, n, q.x, q.y) : pickComposite(ed.doc, q.x, q.y);
    ed.setColor(side, c); // only the colour of the pressed button; the picker target stays as it is
  };
  pick(p);
  return { move: pick, up() {}, cancel() {} };
}

export function shapeSession(ed: Editor, side: Side, p: Pt): Session | null {
  const layer = ed.drawableLayer();
  if (!layer) return null;
  const grid = celOf(ed.doc, layer).grid;
  const kind = ed.shapeKind;
  const brush: Brush = { ...ed.brushFor(side), hardness: 1 };
  const strokeColor = ed.colorFor(side);
  const fillColor = ed.shapeFill === 'both' ? ed.colorFor(other(side)) : strokeColor;
  const mirror = anyMirror(ed.mirror) ? { ...ed.mirror } : null;
  const tx = new Transaction('history.shape');
  let start = p;
  let last = p;
  let lastMods: Mods = { shift: false, ctrl: false, alt: false };

  const draw = () => {
    tx.revert(ed.markDirty);
    const { a, b, box } = dragBox(start, last, lastMods, kind === 'line');
    const outline: Pt[] = [];
    const push = (x: number, y: number) => outline.push({ x, y });
    let fillFn: ((plot: (x: number, y: number) => void) => void) | null = null;
    if (kind === 'line') line(a.x, a.y, b.x, b.y, push);
    else if (kind === 'rect') {
      rectOutline(box, push);
      fillFn = (plot) => rectFill(box, plot);
    } else if (kind === 'ellipse') {
      ellipseOutline(box.x0, box.y0, box.x1, box.y1, push);
      fillFn = (plot) => fillRows(outline, plot);
    } else {
      const v = shapeVertices(box, kind, kind === 'star' ? ed.starPoints : ed.polygonSides, ed.starInner / 100);
      polygonOutline(v, push);
      fillFn = (plot) => polygonFill(v, plot);
    }
    const mode = kind === 'line' ? 'outline' : ed.shapeFill;
    if (mode !== 'outline' && fillFn) {
      const fp = new Painter(grid, tx, fillColor, 'paint', ed.alphaLock, mirror);
      fillFn((x, y) => fp.plot(x, y));
      const d = fp.takeDirty();
      if (d) ed.markDirty(grid, d);
    }
    if (mode !== 'fill') {
      const op = new Painter(grid, tx, strokeColor, 'paint', ed.alphaLock, mirror);
      for (const q of outline) op.dab(q.x, q.y, brush);
      const d = op.takeDirty();
      if (d) ed.markDirty(grid, d);
    }
  };
  draw();

  return {
    move(q, mods) {
      if (mods.alt) {
        // Alt: move the whole shape instead of resizing it
        start = { x: start.x + (q.x - last.x), y: start.y + (q.y - last.y) };
      }
      last = q;
      lastMods = mods;
      draw();
    },
    up(q, mods) {
      if (!mods.alt) {
        last = q;
        lastMods = mods;
        draw();
      }
      ed.commit(tx);
    },
    wheel(deltaY) {
      if (kind === 'polygon') ed.polygonSides = Math.max(3, Math.min(12, ed.polygonSides + (deltaY < 0 ? 1 : -1)));
      else if (kind === 'star') ed.starPoints = Math.max(4, Math.min(12, ed.starPoints + (deltaY < 0 ? 1 : -1)));
      else return false;
      draw();
      return true;
    },
    cancel() {
      tx.revert(ed.markDirty);
    }
  };
}

export function panSession(ed: Editor, screen: { x: number; y: number }): Session {
  let last = screen;
  return {
    move(_p, _m, s) {
      ed.pan(s.x - last.x, s.y - last.y);
      last = s;
    },
    up() {},
    cancel() {}
  };
}

/** Alt + right drag: left/right = size, up/down = hardness. Shift adjusts the right-button brush. */
export function brushAdjustSession(ed: Editor, screen: { x: number; y: number }, side: Side): Session {
  const start = { ...ed.brushFor(side) };
  return {
    move(_p, _m, s) {
      const dx = s.x - screen.x, dy = s.y - screen.y;
      ed.setBrush(side, { size: start.size + dx / 6, hardness: start.hardness - dy / 200 });
      ed.brushAdjust = { side, x: screen.x, y: screen.y };
    },
    up() {
      ed.brushAdjust = null;
    },
    cancel() {
      ed.brushAdjust = null;
    }
  };
}
