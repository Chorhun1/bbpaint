// What happens between pointer down and pointer up for each tool.
import { Transaction } from '../model/history';
import { allPixelLayers, celOf, isEffectivelyLocked, type PixelLayer } from '../model/doc';
import type { RGBA } from '../model/color';
import { Painter, shadingMap, type Brush, type ShadeOpts } from '../tools/painter';
import { palettes } from './palette.svelte';
import { Stroke } from '../tools/stroke';
import { anyMirror, mirrorPointsIn } from '../tools/mirror';
import { floodFill, replaceColor } from '../tools/fill';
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
  type Box,
  type Pt
} from '../tools/raster';
import { ellipseShape, polygonShape, rectShape, wandShape, Selection, type SelMode } from '../model/selection';
import { rotateImageAt, rotationCentre, rotspriteSource } from '../model/effects';
import { clearArea, extract, stamp } from '../model/pixels';
import { unionRect, type Rect } from '../model/tiles';
import type { Editor, Side } from './state.svelte';
import { gradColor, type GradientSpec } from '../tools/gradient';
import { settings } from './settings.svelte';

export type Mods = { shift: boolean; ctrl: boolean; alt: boolean };

export interface Session {
  move(p: Pt, mods: Mods, screen: { x: number; y: number }): void;
  up(p: Pt, mods: Mods): void;
  wheel?(deltaY: number): boolean;
  cancel(): void;
  /** true = wants every coalesced pointer sample (freehand); otherwise only the latest. */
  allPoints?: boolean;
  /** Stabiliser picture: brush point and pointer (document), circle radius (screen pixels, 0 = none). */
  guide?: () => { bx: number; by: number; px: number; py: number; radius: number };
}

/** What the overlay shows while a selection is being drawn. */
export type SelPreview = { kind: 'rect' | 'ellipse'; box: Box } | { kind: 'poly'; pts: Pt[]; open: boolean } | null;
let preview: SelPreview = null;
export const selPreview = (): SelPreview => preview;

/** Last point drawn by brush/eraser, for Shift+click straight lines. */
let lastStrokeEnd: { layerId: string; p: Pt } | null = null;

const other = (side: Side): Side => (side === 'left' ? 'right' : 'left');

export function brushSession(ed: Editor, side: Side, erase: boolean, p: Pt, mods: Mods): Session | null {
  const target = ed.paintTarget();
  if (!target) return null;
  const layer = { id: target.id };
  const grid = target.grid;
  const brush: Brush = { ...ed.brushFor(side) };
  // on a mask the brightness of the colour decides how much is hidden
  const color = target.mask ? ed.maskColor(ed.colorFor(side)) : ed.colorFor(side);
  const mirror = anyMirror(ed.mirror) ? { ...ed.mirror } : null;
  const clip = ed.doc.selection;
  const tx = new Transaction(erase ? 'history.eraser' : 'history.brush');
  const ink = erase ? 'simple' : target.mask ? 'copy' : ed.inkFor('brush');
  const pal = ink === 'shading' ? palettes.colors() : [];
  if (ink === 'shading' && !pal.length && ed.opts(side).shadeMode === 'palette') {
    ed.toast('shading.noPalette');
    return null;
  }
  const newPainter = () => {
    const pt = new Painter(grid, tx, color, erase ? 'erase' : 'paint', ed.alphaLock, mirror, clip, ed.wrapStrokes);
    pt.ink = ink;
    // shading ink: left button steps forward along the palette, right button back
    if (ink === 'shading') pt.map = shadingMap(pal, side === 'left' ? 1 : -1, shadeOpts(ed, side));
    return pt;
  };
  let painter = newPainter();
  const flush = () => {
    const d = painter.takeDirty();
    if (d) ed.markDirty(grid, d);
  };

  // pen dynamics: pressure or speed can change size, opacity, or mix towards the other colour
  const dyn = settings.v.dynamics;
  const usesDyn = !mods.shift && (dyn.size !== 'none' || dyn.opacity !== 'none' || dyn.gradient !== 'none');
  const otherColor = target.mask ? ed.maskColor(ed.colorFor(other(side))) : ed.colorFor(other(side));
  let speed = 0, lastT = ed.pen.time, lastSx = 0, lastSy = 0, firstMove = true;
  const sensor = (kind: string): number => {
    if (kind === 'pressure') {
      const lo = dyn.pLow / 100, hi = Math.max(lo + 0.01, dyn.pHigh / 100);
      return Math.max(0, Math.min(1, (ed.pen.pressure - lo) / (hi - lo)));
    }
    if (kind === 'velocity') return Math.max(0, Math.min(1, speed / Math.max(1, dyn.velMax)));
    return 1;
  };
  const applyDynamics = () => {
    if (!usesDyn) return;
    if (dyn.size !== 'none') {
      const f = sensor(dyn.size);
      const min = Math.min(brush.size, Math.max(1, dyn.minSize));
      stroke.brush = { ...brush, size: Math.max(1, Math.round(min + (brush.size - min) * f)) };
    }
    if (!erase && (dyn.opacity !== 'none' || dyn.gradient !== 'none')) {
      let c: RGBA = [...color] as RGBA;
      if (dyn.gradient !== 'none') {
        const f = sensor(dyn.gradient);
        c = c.map((v, k) => Math.round(otherColor[k] + (v - otherColor[k]) * f)) as RGBA;
      }
      if (dyn.opacity !== 'none') {
        const f = sensor(dyn.opacity), m = dyn.minOpacity / 100;
        c[3] = Math.round(c[3] * (m + (1 - m) * f));
      }
      painter.setColor(c);
    }
  };

  // Shift at press: straight line from the last stroke end (or this point) to the cursor.
  const lineMode = mods.shift;
  const anchor = lineMode && lastStrokeEnd?.layerId === layer.id ? lastStrokeEnd.p : p;
  let stroke = new Stroke(painter, brush, ed.pixelPerfect);
  let end = p;
  applyDynamics();
  if (lineMode) stroke.lineTo(anchor, p);
  else stroke.start(p);
  flush();
  // stabiliser (not for the eraser). Strength 1..10.
  //  string (Aseprite): circle of radius 6 * strength screen pixels around the pointer; the brush
  //    stays put while the pointer moves inside it and is dragged along its edge when pulled out.
  //  average: the brush moves a part of the way to the pointer on every sample (shakes cancel out).
  const strength = erase || lineMode ? 0 : ed.smoothing;
  const stab = settings.v.stabilizer;
  const radius = strength * 6;
  const follow = 1 / (1 + strength * 0.9);
  let bx = p.x + 0.5, by = p.y + 0.5; // brush point (document, sub-pixel)
  let px = bx, py = by; // pointer
  const brushPoint = (): Pt => ({ x: Math.floor(bx), y: Math.floor(by) });

  return {
    allPoints: !lineMode,
    move(q, _m, sc) {
      if (usesDyn) {
        // speed in screen pixels per 10 ms, smoothed
        const dt = Math.max(1, ed.pen.time - lastT);
        if (!firstMove) speed = speed * 0.7 + ((Math.hypot(sc.x - lastSx, sc.y - lastSy) / dt) * 10) * 0.3;
        firstMove = false;
        lastT = ed.pen.time;
        lastSx = sc.x;
        lastSy = sc.y;
        applyDynamics();
      }
      if (strength > 0) {
        const f = ed.toDoc(sc.x, sc.y);
        px = f.fx;
        py = f.fy;
        const dx = px - bx, dy = py - by;
        if (stab.mode === 'string') {
          const d = Math.hypot(dx, dy) * ed.view.zoom;
          if (d <= radius) return;
          const k = (d - radius) / d;
          bx += dx * k;
          by += dy * k;
        } else {
          bx += dx * follow;
          by += dy * follow;
        }
        q = brushPoint();
        if (q.x === end.x && q.y === end.y) return;
      }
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
      if (strength > 0 && stab.catchUp) {
        // finish the line at the pointer
        const q = { x: Math.floor(px), y: Math.floor(py) };
        if (q.x !== end.x || q.y !== end.y) {
          stroke.to(q);
          end = q;
        }
      }
      flush();
      ed.commit(tx);
      if (!erase && !target.mask) ed.rememberColor(color);
      lastStrokeEnd = { layerId: layer.id, p: end };
    },
    cancel() {
      tx.revert(ed.markDirty);
    },
    guide: strength > 0 ? () => ({ bx, by, px, py, radius: stab.mode === 'string' ? radius : 0 }) : undefined
  };
}

/** Shading settings of a side's tool options. */
function shadeOpts(ed: Editor, side: Side): ShadeOpts {
  const o = ed.opts(side);
  return { mode: o.shadeMode ?? 'auto', step: o.shadeStep ?? 8, hue: o.shadeHue ?? 8 };
}

/** Shading: each pixel the brush passes moves one step along the palette (once per stroke). */
export function shadingSession(ed: Editor, side: Side, p: Pt, palette: RGBA[]): Session | null {
  const layer = ed.drawableLayer();
  if (!layer) return null;
  const so = shadeOpts(ed, side);
  if (!palette.length && so.mode === 'palette') {
    ed.toast('shading.noPalette');
    return null;
  }
  const grid = celOf(ed.doc, layer).grid;
  const dir = ed.opts(side).shadeDir === 'next' ? 1 : -1;
  const brush: Brush = { ...ed.brushFor(side), hardness: 1 };
  const tx = new Transaction('history.shading');
  const mirror = anyMirror(ed.mirror) ? { ...ed.mirror } : null;
  const painter = new Painter(grid, tx, [0, 0, 0, 0], 'paint', false, mirror, ed.doc.selection, ed.wrapStrokes);
  painter.map = shadingMap(palette, dir, so);
  const stroke = new Stroke(painter, brush, false);
  const flush = () => {
    const d = painter.takeDirty();
    if (d) ed.markDirty(grid, d);
  };
  stroke.start(p);
  flush();
  return {
    allPoints: true,
    move(q) {
      stroke.to(q);
      flush();
    },
    up() {
      flush();
      ed.commit(tx);
    },
    cancel() {
      tx.revert(ed.markDirty);
    }
  };
}

/** Gradient: drag from the start to the end; fills the selection (or the layer). Shift snaps to 45 degrees. */
export function gradientSession(ed: Editor, side: Side, p: Pt): Session | null {
  const target = ed.paintTarget();
  if (!target) return null;
  const grid = target.grid;
  const o = ed.opts(side);
  const mc = (c: RGBA) => (target.mask ? ed.maskColor(c) : c);
  const c0 = mc(ed.colorFor(side)), c1 = mc(ed.colorFor(other(side)));
  const sel = ed.doc.selection;
  const area = sel?.bounds ?? { x: 0, y: 0, w: grid.width, h: grid.height };
  const tx = new Transaction('history.gradient');
  const col = [0, 0, 0, 0], cur = [0, 0, 0, 0], res = [0, 0, 0, 0];
  let end = p;
  const draw = (mods?: Mods) => {
    tx.revert(ed.markDirty);
    const b = mods?.shift ? dragBox(p, end, { shift: true, ctrl: false }, true).b : end;
    const spec: GradientSpec = { a: p, b, type: o.gradType, steps: o.gradSteps, dither: o.gradDither, c0, c1 };
    for (let y = area.y; y < area.y + area.h; y++)
      for (let x = area.x; x < area.x + area.w; x++) {
        if (sel && !sel.mask[y * grid.width + x]) continue;
        tx.touchPixel(grid, x, y);
        grid.read(x, y, cur);
        if (ed.alphaLock && !cur[3] && !target.mask) continue;
        gradColor(spec, x, y, col);
        if (target.mask) {
          // a mask takes the gradient as it is (how much to hide), not blended over
          grid.write(x, y, col);
          continue;
        }
        const sa = col[3] / 255, da = cur[3] / 255;
        const oa = sa + da * (1 - sa);
        if (oa <= 0) continue;
        for (let k = 0; k < 3; k++) res[k] = Math.round((col[k] * sa + cur[k] * da * (1 - sa)) / oa);
        res[3] = ed.alphaLock ? cur[3] : Math.round(oa * 255);
        grid.write(x, y, res);
      }
    ed.markDirty(grid, area);
  };
  draw();
  return {
    move(q, mods) {
      end = q;
      draw(mods);
    },
    up(q, mods) {
      end = q;
      draw(mods);
      ed.commit(tx);
      ed.rememberColor(c0);
    },
    cancel() {
      tx.revert(ed.markDirty);
    }
  };
}

export function bucketSession(ed: Editor, side: Side, p: Pt, mods: Mods): Session | null {
  const o = ed.opts(side);
  let color = ed.colorFor(side);
  const clip = ed.doc.selection;
  if (mods.ctrl) {
    // Ctrl+click: every pixel with exactly the clicked colour, in the chosen scope
    const active = ed.activeNode;
    let layers: PixelLayer[];
    if (o.replaceScope === 'layer') layers = active?.kind === 'pixel' ? [active] : [];
    else if (o.replaceScope === 'selected') layers = ed.editableSelectedLayers();
    else layers = allPixelLayers(ed.doc);
    layers = layers.filter((l) => !isEffectivelyLocked(ed.doc, l));
    if (!layers.length) {
      ed.toast('layers.lockedCannotDraw');
      return null;
    }
    // the colour under the cursor: the active layer's, or the first layer from the top that has one
    let target: RGBA = [0, 0, 0, 0];
    const order = o.replaceScope === 'layer' ? layers : [...allPixelLayers(ed.doc)].reverse().filter((l) => layers.includes(l));
    for (const l of order) {
      const c = celOf(ed.doc, l).grid.read(p.x, p.y, [0, 0, 0, 0]) as RGBA;
      if (c[3] || o.replaceScope === 'layer') {
        target = c;
        break;
      }
    }
    const tx = new Transaction('history.replaceColor');
    for (const l of layers) {
      const g = celOf(ed.doc, l).grid;
      const r = replaceColor(g, tx, target, color, clip);
      if (r) ed.markDirty(g, r);
    }
    ed.commit(tx);
    ed.rememberColor(color);
    return null;
  }
  const target = ed.paintTarget();
  if (!target) return null;
  const grid = target.grid;
  const tx = new Transaction('history.fill');
  let rect: Rect | null;
  const ink = target.mask ? 'copy' : ed.inkFor('bucket');
  if (target.mask) color = ed.maskColor(color);
  // with the mirror following the bucket, every mirror point of the click is filled too
  const pts = ed.mirrorFillSelect ? mirrorPointsIn(ed.mirror, p.x, p.y, ed.doc.width, ed.doc.height) : [[p.x, p.y] as [number, number]];
  if (ink === 'simple' && o.fillContiguous) {
    rect = null;
    const before = pts.map(([x, y]) => grid.read(x, y, [0, 0, 0, 0]) as RGBA);
    pts.forEach(([x, y], i) => {
      // a mirror point already reached by an earlier fill is left alone (tolerance would grow the area)
      const now = grid.read(x, y, [0, 0, 0, 0]);
      if (i > 0 && now.some((v, k) => v !== before[i][k])) return;
      const r = floodFill(grid, tx, x, y, color, o.fillTolerance, clip);
      if (r) rect = unionRect(rect, r);
    });
  } else {
    // the area to fill, then each pixel goes through the ink
    const mask = wandShape(grid, p.x, p.y, o.fillTolerance, o.fillContiguous);
    for (const [x, y] of pts.slice(1)) {
      const s = wandShape(grid, x, y, o.fillTolerance, o.fillContiguous);
      for (let i = 0; i < s.mask.length; i++) if (s.mask[i]) mask.mask[i] = 1;
    }
    if (pts.length > 1) mask.recomputeBounds();
    const b = mask.bounds;
    const pt = new Painter(grid, tx, color, 'paint', ed.alphaLock, null, clip, false);
    pt.ink = ink;
    if (ink === 'shading') pt.map = shadingMap(palettes.colors(), side === 'left' ? 1 : -1, shadeOpts(ed, side));
    if (b) for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (mask.mask[y * mask.width + x]) pt.plot(x, y);
    rect = pt.takeDirty();
  }
  if (rect) ed.markDirty(grid, rect);
  ed.commit(tx);
  if (!target.mask) ed.rememberColor(color);
  return null;
}

export function eyedropperSession(ed: Editor, side: Side, p: Pt, source = ed.opts(side).eyedropperSource): Session {
  const pick = (q: Pt) => {
    if (q.x < 0 || q.y < 0 || q.x >= ed.doc.width || q.y >= ed.doc.height) return;
    const n = ed.activeNode;
    const c: RGBA = source === 'layer' && n?.kind === 'pixel' ? pickLayer(ed.doc, n, q.x, q.y) : pickComposite(ed.doc, q.x, q.y);
    ed.setColor(side, c); // only the colour of the pressed button; the picker target stays as it is
  };
  pick(p);
  return { move: pick, up() {}, cancel() {} };
}

export function shapeSession(ed: Editor, side: Side, p: Pt): Session | null {
  const target = ed.paintTarget();
  if (!target) return null;
  const grid = target.grid;
  const o = () => ed.opts(side);
  const kind = o().shapeKind;
  const brush: Brush = { ...ed.brushFor(side), hardness: 1 };
  const mc = (c: RGBA) => (target.mask ? ed.maskColor(c) : c);
  const strokeColor = mc(ed.colorFor(side));
  const fillColor = o().shapeFill === 'both' ? mc(ed.colorFor(other(side))) : strokeColor;
  const shapeInk = target.mask ? 'copy' : ed.inkFor('shape');
  const mirror = anyMirror(ed.mirror) ? { ...ed.mirror } : null;
  const clip = ed.doc.selection;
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
      const v = shapeVertices(box, kind, kind === 'star' ? o().starPoints : o().polygonSides, o().starInner / 100);
      polygonOutline(v, push);
      fillFn = (plot) => polygonFill(v, plot);
    }
    const mode = kind === 'line' ? 'outline' : o().shapeFill;
    if (mode !== 'outline' && fillFn) {
      const fp = new Painter(grid, tx, fillColor, 'paint', ed.alphaLock, mirror, clip, ed.wrapStrokes);
      fp.ink = shapeInk;
      if (shapeInk === 'shading') fp.map = shadingMap(palettes.colors(), side === 'left' ? 1 : -1, shadeOpts(ed, side));
      fillFn((x, y) => fp.plot(x, y));
      const d = fp.takeDirty();
      if (d) ed.markDirty(grid, d);
    }
    if (mode !== 'fill') {
      const op = new Painter(grid, tx, strokeColor, 'paint', ed.alphaLock, mirror, clip, ed.wrapStrokes);
      op.ink = shapeInk;
      if (shapeInk === 'shading') op.map = shadingMap(palettes.colors(), side === 'left' ? 1 : -1, shadeOpts(ed, side));
      for (const q of outline) op.dab(q.x, q.y, brush);
      const d = op.takeDirty();
      if (d) ed.markDirty(grid, d);
    }
  };
  draw();

  return {
    move(q, mods) {
      if (mods.alt) start = { x: start.x + (q.x - last.x), y: start.y + (q.y - last.y) }; // Alt: move the shape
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
      ed.rememberColor(strokeColor);
    },
    wheel(deltaY) {
      const step = deltaY < 0 ? 1 : -1;
      if (kind === 'polygon') ed.setOpts(side, { polygonSides: Math.max(3, Math.min(12, o().polygonSides + step)) });
      else if (kind === 'star') ed.setOpts(side, { starPoints: Math.max(4, Math.min(12, o().starPoints + step)) });
      else return false;
      draw();
      return true;
    },
    cancel() {
      tx.revert(ed.markDirty);
    }
  };
}

/** Selection mode from the keys held when the press starts (SPEC 4.5). */
export function selModeFor(ed: Editor, side: Side, mods: Mods): SelMode {
  if (mods.shift && mods.ctrl) return 'intersect';
  if (mods.shift) return 'add';
  if (mods.ctrl) return 'subtract';
  return ed.opts(side).selMode;
}

/** Snaps a point to grid lines / guides when those options are on. `end` = the point is a box end. */
function snap(ed: Editor, p: Pt, end: boolean): Pt {
  let { x, y } = p;
  const s = ed.snapGrid ? { w: settings.v.gridW, h: settings.v.gridH } : null;
  if (s) {
    x = end ? Math.round((x + 1) / s.w) * s.w - 1 : Math.round(x / s.w) * s.w;
    y = end ? Math.round((y + 1) / s.h) * s.h - 1 : Math.round(y / s.h) * s.h;
  }
  if (ed.snapGuides && ed.showGuides) {
    const tol = Math.max(1, 6 / ed.view.zoom);
    for (const g of ed.doc.guides) {
      const edge = end ? (g.axis === 'x' ? x + 1 : y + 1) : g.axis === 'x' ? x : y;
      if (Math.abs(edge - g.pos) <= tol) {
        if (g.axis === 'x') x = end ? g.pos - 1 : g.pos;
        else y = end ? g.pos - 1 : g.pos;
      }
    }
  }
  return { x, y };
}

/**
 * Rectangle / ellipse selection. Keys held at the press pick the mode; keys pressed during the
 * drag shape it: Shift = 1:1, Ctrl = from the centre, Alt = move the box.
 */
export function selectSession(ed: Editor, side: Side, p: Pt, mods: Mods): Session {
  const mode = selModeFor(ed, side, mods);
  const kind = ed.opts(side).selectShape;
  const held = { shift: mods.shift, ctrl: mods.ctrl, alt: mods.alt };
  let start = snap(ed, p, false);
  let last = p;
  let moved = false;
  let shapeMods = { shift: false, ctrl: false };
  const box = () => {
    const end = snap(ed, last, true);
    return dragBox(start, end, shapeMods).box;
  };
  preview = { kind, box: box() };
  return {
    move(q, m) {
      if (!m.shift) held.shift = false;
      if (!m.ctrl) held.ctrl = false;
      if (!m.alt) held.alt = false;
      if (m.alt && !held.alt) start = { x: start.x + (q.x - last.x), y: start.y + (q.y - last.y) };
      if (q.x !== p.x || q.y !== p.y) moved = true;
      last = q;
      shapeMods = { shift: m.shift && !held.shift, ctrl: m.ctrl && !held.ctrl };
      preview = { kind, box: box() };
      ed.overlayRev++;
    },
    up() {
      preview = null;
      ed.overlayRev++;
      if (!moved) {
        if (mode === 'replace') ed.deselect();
        return;
      }
      const b = box();
      const shape = kind === 'ellipse' ? ellipseShape(ed.doc.width, ed.doc.height, b) : rectShape(ed.doc.width, ed.doc.height, b);
      ed.combineSelection(shape, mode);
    },
    cancel() {
      preview = null;
      ed.overlayRev++;
    }
  };
}

/** Freehand lasso: the path closes itself on release. */
export function lassoSession(ed: Editor, side: Side, p: Pt, mods: Mods): Session {
  const mode = selModeFor(ed, side, mods);
  const pts: Pt[] = [p];
  preview = { kind: 'poly', pts, open: true };
  return {
    allPoints: true,
    move(q) {
      const l = pts[pts.length - 1];
      if (l.x !== q.x || l.y !== q.y) pts.push(q);
      ed.overlayRev++;
    },
    up() {
      preview = null;
      ed.overlayRev++;
      if (pts.length < 3) {
        if (mode === 'replace') ed.deselect();
        return;
      }
      ed.combineSelection(polygonShape(ed.doc.width, ed.doc.height, pts), mode);
    },
    cancel() {
      preview = null;
      ed.overlayRev++;
    }
  };
}

/** Polygon lasso: each click adds a corner; double-click, Enter or clicking the first corner closes it. */
export class PolygonLasso {
  pts: Pt[] = [];
  mode: SelMode = 'replace';
  constructor(private ed: Editor) {}
  get active(): boolean {
    return this.pts.length > 0;
  }
  click(p: Pt, side: Side, mods: Mods, zoom: number): void {
    if (!this.active) {
      this.mode = selModeFor(this.ed, side, mods);
      this.pts = [p];
    } else {
      const f = this.pts[0];
      if (this.pts.length >= 3 && Math.abs(f.x - p.x) * zoom <= 8 && Math.abs(f.y - p.y) * zoom <= 8) return this.close();
      this.pts.push(p);
    }
    this.hover(p);
  }
  hover(p: Pt | null): void {
    if (!this.active) return;
    preview = { kind: 'poly', pts: p ? [...this.pts, p] : this.pts, open: true };
    this.ed.overlayRev++;
  }
  close(): void {
    const pts = this.pts;
    this.pts = [];
    preview = null;
    this.ed.overlayRev++;
    if (pts.length >= 3) this.ed.combineSelection(polygonShape(this.ed.doc.width, this.ed.doc.height, pts), this.mode);
  }
  cancel(): void {
    this.pts = [];
    preview = null;
    this.ed.overlayRev++;
  }
}

export function wandClick(ed: Editor, side: Side, p: Pt, mods: Mods): void {
  if (p.x < 0 || p.y < 0 || p.x >= ed.doc.width || p.y >= ed.doc.height) {
    if (selModeFor(ed, side, mods) === 'replace') ed.deselect();
    return;
  }
  ed.wandSelect(side, p.x, p.y, selModeFor(ed, side, mods));
}

/** Move tool: drags the selected pixels, or whole layers when nothing is selected. Shift keeps one axis. */
export function moveSession(ed: Editor, p: Pt): Session | null {
  const layers = ed.editableSelectedLayers();
  if (!layers.length) {
    ed.toast('layers.lockedCannotDraw');
    return null;
  }
  const doc = ed.doc;
  const sel: Selection | null = doc.selection;
  const grids = layers.map((l) => celOf(doc, l).grid);
  const imgs = grids.map((g) => extract(g, sel));
  const tx = new Transaction('history.move');
  let dx = 0, dy = 0;
  const full = { x: 0, y: 0, w: doc.width, h: doc.height };
  const apply = () => {
    tx.revert(ed.markDirty);
    grids.forEach((g, i) => {
      const img = imgs[i];
      if (!img) return;
      clearArea(g, tx, sel);
      stamp(g, tx, img, img.x + dx, img.y + dy);
      ed.markDirty(g, full);
    });
    if (sel) doc.selection = dx || dy ? sel.translated(dx, dy) : sel;
    ed.overlayRev++;
  };
  return {
    move(q, m) {
      let nx = q.x - p.x, ny = q.y - p.y;
      if (m.shift) {
        if (Math.abs(nx) > Math.abs(ny)) ny = 0;
        else nx = 0;
      }
      if (nx === dx && ny === dy) return;
      dx = nx;
      dy = ny;
      apply();
    },
    up() {
      if (!dx && !dy) {
        tx.revert(ed.markDirty);
        return;
      }
      const after = doc.selection;
      ed.commit(tx, sel ? { before: sel, after: after && !after.isEmpty() ? after : null } : undefined);
      if (after?.isEmpty()) doc.selection = null;
    },
    cancel() {
      tx.revert(ed.markDirty);
      doc.selection = sel;
      ed.overlayRev++;
    }
  };
}

/**
 * Turns the selected pixels (and the selection) around the selection's centre, like Photoshop when
 * dragging just outside a corner. Shift snaps to 15 degrees. Big selections preview with plain
 * pixels and get the smooth pixel-art rotation when released.
 */
export function rotateSession(ed: Editor, screen: { x: number; y: number }, onAngle?: (deg: number | null) => void): Session | null {
  const doc = ed.doc;
  const sel = doc.selection;
  if (!sel?.bounds) return null;
  const layers = ed.editableSelectedLayers();
  if (!layers.length) {
    ed.toast('layers.lockedCannotDraw');
    return null;
  }
  const b = sel.bounds;
  const [cx, cy] = rotationCentre(b);
  const centre = { x: ed.docX(cx), y: ed.docY(cy) };
  const a0 = Math.atan2(screen.y - centre.y, screen.x - centre.x);
  const grids = layers.map((l) => celOf(doc, l).grid);
  const imgs = grids.map((g) => extract(g, sel));
  const smooth = b.w * b.h <= 160 * 160;
  const srcs = imgs.map((im) => (im && smooth ? rotspriteSource(im) : null));
  // the selection itself as a picture (opaque where selected)
  const selImg = { x: b.x, y: b.y, width: b.w, height: b.h, data: new Uint8ClampedArray(b.w * b.h * 4) };
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) if (sel.mask[(b.y + y) * doc.width + b.x + x]) selImg.data[(y * b.w + x) * 4 + 3] = 255;
  const tx = new Transaction('history.rotate');
  const full = { x: 0, y: 0, w: doc.width, h: doc.height };
  let angle = 0;
  const apply = (final: boolean) => {
    tx.revert(ed.markDirty);
    grids.forEach((g, i) => {
      const img = imgs[i];
      if (!img) return;
      clearArea(g, tx, sel);
      const src = srcs[i];
      const r = src && (final || smooth) ? rotateImageAt(img, angle, cx, cy, src, 8) : rotateImageAt(img, angle, cx, cy);
      stamp(g, tx, r, r.x, r.y);
      ed.markDirty(g, full);
    });
    const rm = rotateImageAt(selImg, angle, cx, cy);
    const ns = new Selection(doc.width, doc.height);
    for (let y = 0; y < rm.height; y++)
      for (let x = 0; x < rm.width; x++) {
        const X = rm.x + x, Y = rm.y + y;
        if (X >= 0 && Y >= 0 && X < doc.width && Y < doc.height && rm.data[(y * rm.width + x) * 4 + 3]) ns.mask[Y * doc.width + X] = 1;
      }
    ns.recomputeBounds();
    doc.selection = ns.isEmpty() ? sel : ns;
    ed.overlayRev++;
  };
  return {
    move(_q, m, sc) {
      if (!sc) return;
      let deg = ((Math.atan2(sc.y - centre.y, sc.x - centre.x) - a0) * 180) / Math.PI;
      deg = ((deg % 360) + 540) % 360 - 180;
      if (m.shift) deg = Math.round(deg / 15) * 15;
      else deg = Math.round(deg);
      onAngle?.(deg);
      if (deg === angle) return;
      angle = deg;
      apply(false);
    },
    up() {
      onAngle?.(null);
      if (!angle) {
        tx.revert(ed.markDirty);
        doc.selection = sel;
        ed.overlayRev++;
        return;
      }
      apply(true);
      const after = doc.selection;
      ed.commit(tx, { before: sel, after });
    },
    cancel() {
      onAngle?.(null);
      tx.revert(ed.markDirty);
      doc.selection = sel;
      ed.overlayRev++;
    }
  };
}

export type Edge = 'n' | 's' | 'e' | 'w';

/**
 * Stretches the selected pixels (and the selection) by dragging one side of the selection box;
 * the opposite side stays put. Plain pixel copying keeps pixel art crisp.
 */
export function scaleSession(ed: Editor, edge: Edge, onSize?: (s: { w: number; h: number } | null) => void): Session | null {
  const doc = ed.doc;
  const sel = doc.selection;
  if (!sel?.bounds) return null;
  const layers = ed.editableSelectedLayers();
  if (!layers.length) {
    ed.toast('layers.lockedCannotDraw');
    return null;
  }
  const b = { ...sel.bounds };
  const grids = layers.map((l) => celOf(doc, l).grid);
  const imgs = grids.map((g) => extract(g, sel));
  const selImg = { x: b.x, y: b.y, width: b.w, height: b.h, data: new Uint8ClampedArray(b.w * b.h * 4) };
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) if (sel.mask[(b.y + y) * doc.width + b.x + x]) selImg.data[(y * b.w + x) * 4 + 3] = 255;
  const tx = new Transaction('history.scale');
  const full = { x: 0, y: 0, w: doc.width, h: doc.height };
  let box = { ...b };
  /** nearest-neighbour stretch of a picture to w x h */
  const stretch = (img: { width: number; height: number; data: Uint8ClampedArray }, w: number, h: number) => {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / h));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / w));
        const si = (sy * img.width + sx) * 4;
        out.set(img.data.subarray(si, si + 4), (y * w + x) * 4);
      }
    }
    return { width: w, height: h, data: out };
  };
  const apply = () => {
    tx.revert(ed.markDirty);
    grids.forEach((g, i) => {
      const img = imgs[i];
      if (!img) return;
      clearArea(g, tx, sel);
      stamp(g, tx, stretch(img, box.w, box.h), box.x, box.y);
      ed.markDirty(g, full);
    });
    const m = stretch(selImg, box.w, box.h);
    const ns = new Selection(doc.width, doc.height);
    for (let y = 0; y < box.h; y++)
      for (let x = 0; x < box.w; x++) {
        const X = box.x + x, Y = box.y + y;
        if (X >= 0 && Y >= 0 && X < doc.width && Y < doc.height && m.data[(y * box.w + x) * 4 + 3]) ns.mask[Y * doc.width + X] = 1;
      }
    ns.recomputeBounds();
    doc.selection = ns.isEmpty() ? sel : ns;
    ed.overlayRev++;
  };
  return {
    move(q) {
      const next = { ...b };
      if (edge === 'e') next.w = Math.max(1, q.x + 1 - b.x);
      if (edge === 'w') {
        const x = Math.min(q.x, b.x + b.w - 1);
        next.x = x;
        next.w = b.x + b.w - x;
      }
      if (edge === 's') next.h = Math.max(1, q.y + 1 - b.y);
      if (edge === 'n') {
        const y = Math.min(q.y, b.y + b.h - 1);
        next.y = y;
        next.h = b.y + b.h - y;
      }
      if (next.x === box.x && next.y === box.y && next.w === box.w && next.h === box.h) return;
      box = next;
      onSize?.({ w: box.w, h: box.h });
      apply();
    },
    up() {
      onSize?.(null);
      if (box.w === b.w && box.h === b.h && box.x === b.x && box.y === b.y) {
        tx.revert(ed.markDirty);
        doc.selection = sel;
        ed.overlayRev++;
        return;
      }
      ed.commit(tx, { before: sel, after: doc.selection });
    },
    cancel() {
      onSize?.(null);
      tx.revert(ed.markDirty);
      doc.selection = sel;
      ed.overlayRev++;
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

/** Alt + right drag: left/right = size only (hardness is changed by typing it). Shift = right-button brush. */
export function brushAdjustSession(ed: Editor, screen: { x: number; y: number }, side: Side): Session {
  const start = { ...ed.brushFor(side) };
  return {
    move(_p, _m, s) {
      const dx = s.x - screen.x, dy = s.y - screen.y;
      void dy;
      ed.setBrush(side, { size: start.size + dx / 6 });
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
