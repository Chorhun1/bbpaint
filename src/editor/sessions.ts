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
import { ellipseShape, polygonShape, rectShape, wandShape, type SelMode } from '../model/selection';
import { rotationCentre } from '../model/effects';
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
  /** Width and height of what is being dragged out (shapes), shown next to the pointer. */
  size?: () => { w: number; h: number } | null;
}

/** What the overlay shows while a selection is being drawn. */
export type SelPreview = { kind: 'rect' | 'ellipse'; box: Box } | { kind: 'poly'; pts: Pt[]; open: boolean } | null;
let preview: SelPreview = null;
export const selPreview = (): SelPreview => preview;

/** Last point drawn by brush/eraser, for Shift+click straight lines. */
let lastStrokeEnd: { layerId: string; p: Pt } | null = null;
/** Where a Shift+click line would start on this layer (null when nothing was drawn there yet). */
export const strokeAnchor = (layerId: string): Pt | null => (lastStrokeEnd?.layerId === layerId ? lastStrokeEnd.p : null);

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
  const newPainter = (t: Transaction = tx) => {
    const pt = new Painter(grid, t, color, erase ? 'erase' : 'paint', ed.alphaLock, mirror, clip, ed.wrapStrokes);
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

  // Shift, two ways (Tool options):
  //  live (default): pressing Shift while drawing turns the stroke into a straight line from that
  //    point to the cursor; letting go of Shift goes on drawing freely from the line's end.
  //    Shift held at the press: a straight line from the press point.
  //  last point: Shift at the press draws a straight line from the last stroke end to the cursor.
  const live = settings.v.shiftLineLive;
  const lineMode = !live && mods.shift;
  const anchor = lineMode && lastStrokeEnd?.layerId === layer.id ? lastStrokeEnd.p : p;
  // live straight piece: drawn in its own transaction so it can be redrawn without the rest
  let seg: { from: Pt; tx: Transaction } | null = null;
  const endSeg = () => {
    if (!seg) return;
    tx.absorb(seg.tx);
    seg = null;
    painter = newPainter();
    stroke = new Stroke(painter, brush, ed.pixelPerfect);
    stroke.start(end);
    flush();
  };
  let stroke = new Stroke(painter, brush, ed.pixelPerfect);
  let end = p;
  applyDynamics();
  if (lineMode) stroke.lineTo(anchor, p);
  else stroke.start(p);
  flush();
  if (live && mods.shift) seg = { from: p, tx: new Transaction('seg') };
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
    move(q, m, sc) {
      if (live) {
        if (m.shift && !seg) seg = { from: end, tx: new Transaction('seg') };
        else if (!m.shift && seg) endSeg();
        if (seg) {
          // redraw only the straight piece, from where Shift was pressed to the pointer
          end = q;
          seg.tx.revert(ed.markDirty);
          painter = newPainter(seg.tx);
          stroke = new Stroke(painter, brush, ed.pixelPerfect);
          stroke.lineTo(seg.from, q);
          flush();
          return;
        }
      }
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
      if (seg) {
        tx.absorb(seg.tx);
        seg = null;
      } else if (strength > 0 && stab.catchUp) {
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
      seg?.tx.revert(ed.markDirty);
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
    const order = o.replaceScope === 'layer' ? layers : [...allPixelLayers(ed.doc)].reverse().filter((l) => layers.includes(l));
    const colourAt = (x: number, y: number): RGBA => {
      for (const l of order) {
        const c = celOf(ed.doc, l).grid.read(x, y, [0, 0, 0, 0]) as RGBA;
        if (c[3] || o.replaceScope === 'layer') return c;
      }
      return [0, 0, 0, 0];
    };
    // holding Ctrl and dragging keeps going: each colour passed over is replaced too (one undo step)
    const tx = new Transaction('history.replaceColor');
    const W = ed.doc.width, H = ed.doc.height;
    const sameOnly = o.fillDrag === 'same';
    let replaced = 0;
    const replaceAt = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H || (sameOnly && replaced)) return;
      const target = colourAt(x, y);
      if (target[0] === color[0] && target[1] === color[1] && target[2] === color[2] && target[3] === color[3]) return;
      replaced++;
      for (const l of layers) {
        const g = celOf(ed.doc, l).grid;
        const r = replaceColor(g, tx, target, color, clip);
        if (r) ed.markDirty(g, r);
      }
    };
    replaceAt(p.x, p.y);
    let last = p;
    return {
      allPoints: true,
      move(q) {
        if (q.x === last.x && q.y === last.y) return;
        line(last.x, last.y, q.x, q.y, replaceAt);
        last = q;
      },
      up() {
        ed.commit(tx);
        ed.rememberColor(color);
      },
      cancel() {
        tx.revert(ed.markDirty);
      }
    };
  }
  const target = ed.paintTarget();
  if (!target) return null;
  const grid = target.grid;
  // holding the button and dragging keeps filling every area the pointer passes over, whatever its
  // colour (or, with "same colour only", only areas of the colour first pressed on), all as one
  // undo step
  const tx = new Transaction('history.fill');
  const ink = target.mask ? 'copy' : ed.inkFor('bucket');
  if (target.mask) color = ed.maskColor(color);
  const W = ed.doc.width, H = ed.doc.height;
  const done = new Uint8Array(W * H); // pixels already filled by this press
  const fillAt = (px: number, py: number) => {
    if (px < 0 || py < 0 || px >= W || py >= H || done[py * W + px]) return;
    // with the mirror following the bucket, every mirror point of the click is filled too
    const pts = ed.mirrorFillSelect ? mirrorPointsIn(ed.mirror, px, py, W, H) : [[px, py] as [number, number]];
    let rect: Rect | null = null;
    if (ink === 'simple' && o.fillContiguous) {
      const before = pts.map(([x, y]) => grid.read(x, y, [0, 0, 0, 0]) as RGBA);
      pts.forEach(([x, y], i) => {
        // a mirror point already reached by an earlier fill is left alone (tolerance would grow the area)
        const now = grid.read(x, y, [0, 0, 0, 0]);
        if (i > 0 && now.some((v, k) => v !== before[i][k])) return;
        if (now[0] === color[0] && now[1] === color[1] && now[2] === color[2] && now[3] === color[3]) return;
        const r = floodFill(grid, tx, x, y, color, o.fillTolerance, clip);
        if (r) {
          rect = unionRect(rect, r);
          // what the fill reached now has the colour: mark it so the drag does not refill it
          for (let yy = r.y; yy < r.y + r.h; yy++)
            for (let xx = r.x; xx < r.x + r.w; xx++) {
              const c = grid.read(xx, yy, [0, 0, 0, 0]);
              if (c[0] === color[0] && c[1] === color[1] && c[2] === color[2] && c[3] === color[3]) done[yy * W + xx] = 1;
            }
        }
      });
      done[py * W + px] = 1;
    } else {
      // the area to fill, then each pixel goes through the ink (once per press)
      const mask = wandShape(grid, px, py, o.fillTolerance, o.fillContiguous);
      for (const [x, y] of pts.slice(1)) {
        const sh = wandShape(grid, x, y, o.fillTolerance, o.fillContiguous);
        for (let i = 0; i < sh.mask.length; i++) if (sh.mask[i]) mask.mask[i] = 1;
      }
      if (pts.length > 1) mask.recomputeBounds();
      const b = mask.bounds;
      const pt = new Painter(grid, tx, color, 'paint', ed.alphaLock, null, clip, false);
      pt.ink = ink;
      if (ink === 'shading') pt.map = shadingMap(palettes.colors(), side === 'left' ? 1 : -1, shadeOpts(ed, side));
      if (b)
        for (let y = b.y; y < b.y + b.h; y++)
          for (let x = b.x; x < b.x + b.w; x++) {
            const i = y * mask.width + x;
            if (!mask.mask[i] || done[i]) continue;
            done[i] = 1;
            pt.plot(x, y);
          }
      done[py * W + px] = 1;
      rect = pt.takeDirty();
    }
    if (rect) ed.markDirty(grid, rect);
  };
  let last = p;
  const start = grid.read(p.x, p.y, [0, 0, 0, 0]) as RGBA;
  const sameOnly = o.fillDrag === 'same';
  const px: number[] = [0, 0, 0, 0];
  fillAt(p.x, p.y);
  return {
    allPoints: true,
    move(q) {
      if (q.x === last.x && q.y === last.y) return;
      line(last.x, last.y, q.x, q.y, (x, y) => {
        if (x < 0 || y < 0 || x >= W || y >= H || done[y * W + x]) return;
        if (sameOnly) {
          grid.read(x, y, px);
          if (px[0] !== start[0] || px[1] !== start[1] || px[2] !== start[2] || px[3] !== start[3]) return;
        }
        fillAt(x, y);
      });
      last = q;
    },
    up() {
      ed.commit(tx);
      if (!target.mask) ed.rememberColor(color);
    },
    cancel() {
      tx.revert(ed.markDirty);
    }
  };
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
    size() {
      const { a, b, box } = dragBox(start, last, lastMods, kind === 'line');
      if (kind === 'line') return { w: Math.abs(b.x - a.x) + 1, h: Math.abs(b.y - a.y) + 1 };
      return { w: box.x1 - box.x0 + 1, h: box.y1 - box.y0 + 1 };
    },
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

/** Move tool: drags the selected pixels (they float until placed), or whole layers when nothing is
 * selected. Shift keeps one axis. */
export function moveSession(ed: Editor, p: Pt): Session | null {
  if (ed.doc.selection?.bounds) return floatMoveSession(ed, p);
  const layers = ed.editableSelectedLayers();
  if (!layers.length) {
    ed.toast('layers.lockedCannotDraw');
    return null;
  }
  const doc = ed.doc;
  const grids = layers.map((l) => celOf(doc, l).grid);
  const imgs = grids.map((g) => extract(g, null));
  const tx = new Transaction('history.move');
  let dx = 0, dy = 0;
  const full = { x: 0, y: 0, w: doc.width, h: doc.height };
  const apply = () => {
    tx.revert(ed.markDirty);
    grids.forEach((g, i) => {
      const img = imgs[i];
      if (!img) return;
      clearArea(g, tx, null);
      stamp(g, tx, img, img.x + dx, img.y + dy);
      ed.markDirty(g, full);
    });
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
      ed.commit(tx);
    },
    cancel() {
      tx.revert(ed.markDirty);
      ed.overlayRev++;
    }
  };
}

/** Drags floating pixels (lifting the selected ones first). Nothing underneath is touched until they are placed. */
function floatMoveSession(ed: Editor, p: Pt): Session | null {
  const fl = ed.liftSelection();
  if (!fl) return null;
  const start = { ...fl.box };
  let dx = 0, dy = 0;
  const place = () => {
    fl.box = { ...start, x: start.x + dx, y: start.y + dy };
    ed.updateFloating();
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
      place();
    },
    up() {},
    cancel() {
      dx = dy = 0;
      place();
    }
  };
}

/**
 * Turns the selected pixels (and the selection) around the box centre, like Photoshop when
 * dragging just outside a corner. Shift snaps to 15 degrees. The pixels float until placed.
 */
export function rotateSession(ed: Editor, screen: { x: number; y: number }, onAngle?: (deg: number | null) => void): Session | null {
  if (!ed.doc.selection?.bounds) return null;
  const fl = ed.liftSelection();
  if (!fl) return null;
  const [cx, cy] = rotationCentre(fl.box);
  const centre = { x: ed.docX(cx), y: ed.docY(cy) };
  const a0 = Math.atan2(screen.y - centre.y, screen.x - centre.x);
  const angle0 = fl.angle;
  let delta = 0;
  return {
    move(_q, m, sc) {
      if (!sc) return;
      let deg = ((Math.atan2(sc.y - centre.y, sc.x - centre.x) - a0) * 180) / Math.PI;
      let total = angle0 + deg;
      total = ((total % 360) + 540) % 360 - 180;
      total = m.shift ? Math.round(total / 15) * 15 : Math.round(total);
      deg = total - angle0;
      onAngle?.(total);
      if (deg === delta) return;
      delta = deg;
      fl.angle = total;
      ed.updateFloating();
    },
    up() {
      onAngle?.(null);
    },
    cancel() {
      onAngle?.(null);
      fl.angle = angle0;
      ed.updateFloating();
    }
  };
}

export type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * Stretches the selected pixels (and the selection) by dragging a side of the selection box (one
 * direction) or a corner (both at once; Shift keeps the shape); the opposite side or corner stays
 * put. Plain pixel copying keeps pixel art crisp. The pixels float until placed.
 */
export function scaleSession(ed: Editor, edge: Edge, onSize?: (s: { w: number; h: number } | null) => void): Session | null {
  if (!ed.doc.selection?.bounds) return null;
  const fl = ed.liftSelection();
  if (!fl) return null;
  if (fl.angle) {
    // a turned box: its pixels become the new upright box first, so the handles fit
    fl.bake();
    ed.updateFloating();
  }
  const b = { ...fl.box };
  const E = edge.includes('e'), W = edge.includes('w'), S = edge.includes('s'), N = edge.includes('n');
  const corner = (E || W) && (S || N);
  return {
    move(q, m) {
      const next = { ...b };
      if (E) next.w = Math.max(1, q.x + 1 - b.x);
      if (W) next.w = Math.max(1, b.x + b.w - q.x);
      if (S) next.h = Math.max(1, q.y + 1 - b.y);
      if (N) next.h = Math.max(1, b.y + b.h - q.y);
      if (corner && m.shift) {
        // keep the shape: follow the side that moved further
        const k = Math.max(next.w / b.w, next.h / b.h);
        next.w = Math.max(1, Math.round(b.w * k));
        next.h = Math.max(1, Math.round(b.h * k));
      }
      if (W) next.x = b.x + b.w - next.w;
      if (N) next.y = b.y + b.h - next.h;
      const cur = fl.box;
      if (next.x === cur.x && next.y === cur.y && next.w === cur.w && next.h === cur.h) return;
      fl.box = next;
      onSize?.({ w: next.w, h: next.h });
      ed.updateFloating();
    },
    up() {
      onSize?.(null);
    },
    cancel() {
      onSize?.(null);
      fl.box = b;
      ed.updateFloating();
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
