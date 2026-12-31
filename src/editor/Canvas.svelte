<script lang="ts">
  // The drawing surface: WebGL canvas for pixels, a 2D canvas on top for grids, selection,
  // brush preview, mirror axes, guides and rulers. Routes pointer input to tool sessions.
  import { onMount } from 'svelte';
  import { editor as ed, toolDef, type Side, type ToolId } from './state.svelte';
  import { settings } from './settings.svelte';
  import { Renderer } from '../render/renderer';
  import { footprint } from '../tools/painter';
  import { line } from '../tools/raster';
  import { cssVar } from '../ui/theme';
  import { anyMirror, mirrorPixels } from '../tools/mirror';
  import { cssColor } from '../model/color';
  import type { Selection } from '../model/selection';
  import {
    brushAdjustSession,
    brushSession,
    bucketSession,
    eyedropperSession,
    gradientSession,
    shadingSession,
    lassoSession,
    moveSession,
    rotateSession,
    scaleSession,
    type Edge,
    panSession,
    PolygonLasso,
    selectSession,
    selModeFor,
    selPreview,
    shapeSession,
    wandClick,
    type Mods,
    type Session,
    strokeAnchor
  } from './sessions';
  import { toolCursor } from './cursors';
  import { palettes } from './palette.svelte';
  import { rasterText, fontCss, lineHeightPx } from '../tools/text';
  import { Transaction } from '../model/history';
  import { celOf } from '../model/doc';
  import { stamp } from '../model/pixels';
  import { t } from '../i18n';
  import { themeRgb } from '../ui/theme';
  import { FallbackRenderer } from '../render/fallback2d';
  import LightHandle from './LightHandle.svelte';
  import LightCard from './LightCard.svelte';

  let { spaceDown = false, altDown = false, shiftDown = false, ctrlDown = false }: { spaceDown?: boolean; altDown?: boolean; shiftDown?: boolean; ctrlDown?: boolean } = $props();

  const RULER = 18;
  let host: HTMLDivElement;
  let glCanvas: HTMLCanvasElement;
  let overlay: HTMLCanvasElement;
  let stageW = $state(0), stageH = $state(0);
  /** last pointer position on the picture during a press (pointercancel ends the stroke there) */
  let lastPt: { x: number; y: number } | null = null;
  /** the stroke being drawn (brush, eraser, colour shading): Alt can pause it to pick a colour */
  let stroke: { side: Side; tool: 'brush' | 'eraser' | 'shading' } | null = null;
  let altPicking = false;
  /** middle button pressed during a stroke or drag: moves the canvas, then the stroke goes on */
  let midLast: { x: number; y: number } | null = null;
  const noMods = { shift: false, ctrl: false, alt: false };

  /** Alt pressed while drawing: what was drawn so far stays, and the pointer picks colours. */
  function startAltPick() {
    if (!session || !stroke || altPicking || !lastPt) return;
    session.up(lastPt, noMods);
    session = eyedropperSession(ed, stroke.side, lastPt, 'composite');
    altPicking = true;
    schedule();
  }
  /** Alt let go with the button still held: a new stroke starts here with the picked colour. */
  function endAltPick() {
    if (!session || !stroke || !altPicking || !lastPt) return;
    session.up(lastPt, noMods);
    altPicking = false;
    const next =
      stroke.tool === 'shading' ? shadingSession(ed, stroke.side, lastPt, palettes.colors()) : brushSession(ed, stroke.side, stroke.tool === 'eraser', lastPt, noMods);
    if (next) session = next;
    else {
      session = null;
      sessionKind = null;
      stroke = null;
    }
    schedule();
  }
  $effect(() => {
    // react to the key itself, not only to the next mouse move
    if (altDown) startAltPick();
    else endAltPick();
  });
  let lightHandle = $state<{ aim: (e: PointerEvent) => boolean }>();
  let cursorCv: HTMLCanvasElement; // brush outline and size circle (can invert what is behind)
  let rulerX: HTMLCanvasElement | undefined = $state();
  let rulerY: HTMLCanvasElement | undefined = $state();
  let renderer: Renderer | FallbackRenderer | null = null;
  let glError = $state('');
  let dpr = 1;
  let raf = 0;
  let session: Session | null = null;
  let sessionKind = $state<'draw' | 'pan' | 'axis' | 'adjust' | 'guide' | 'rotate' | 'grab' | 'textmove' | 'scaleX' | 'scaleY' | 'scaleNWSE' | 'scaleNESW' | 'move' | null>(null);
  let antsPhase = 0;
  const poly = new PolygonLasso(ed);
  let nearGuide = $state<string | null>(null);
  /** Pointer is over the selected area (selection tools and V move it instead of selecting). */
  let overSel = $state(false);

  function inSelection(p: { x: number; y: number }): boolean {
    const sel = ed.doc.selection;
    if (!sel?.bounds) return false;
    const d = ed.doc;
    return p.x >= 0 && p.y >= 0 && p.x < d.width && p.y < d.height && !!sel.mask[p.y * d.width + p.x];
  }

  /** Selection tools: a plain press inside the selection drags the selected pixels. */
  function grabsSelection(tool: ToolId, side: Side, p: { x: number; y: number }, md: { shift: boolean; ctrl: boolean; alt: boolean }): boolean {
    if (tool === 'pointer') return inSelection(p);
    if (tool !== 'select' && tool !== 'lasso' && tool !== 'wand') return false;
    if (poly.active || md.shift || md.ctrl || md.alt) return false;
    return selModeFor(ed, side, md) === 'replace' && inSelection(p);
  }

  /** Moves the selected pixels; a click that does not move falls back to the tool's own click. */
  function grabSession(p: { x: number; y: number }, fallback: () => void): Session | null {
    const mv = moveSession(ed, p);
    if (!mv) return null;
    let moved = false;
    return {
      move(q, m, sc) {
        if (q.x !== p.x || q.y !== p.y) moved = true;
        mv.move(q, m, sc);
      },
      up(q, m) {
        mv.up(q, m);
        if (!moved) fallback();
      },
      cancel() {
        mv.cancel();
      }
    };
  }


  let lastFrameAt = 0;
  function frame() {
    raf = 0;
    // while drawing or dragging, at most about 60 pictures a second: a 144 Hz screen would otherwise
    // make the GPU redo the canvas 144 times a second for no visible gain in pixel art
    const now = performance.now();
    if (ed.interacting && now - lastFrameAt < 15) {
      raf = requestAnimationFrame(frame);
      return;
    }
    lastFrameAt = now;
    if (renderer && ed.tabs.length) {
      // the area around the picture is painted by WebGL in the theme's background colour
      const stage = themeRgb('--ui-bg', [22, 21, 26]);
      const darker: [number, number, number] = [Math.round(stage[0] * 0.8), Math.round(stage[1] * 0.8), Math.round(stage[2] * 0.8)];
      if (ed.hasLayers) renderer.render(ed.doc, ed.view, dpr, ed.background, darker, { tile: ed.tileMode, gray: ed.grayView, flipX: ed.flipView, mask: ed.maskView && ed.maskEdit ? ed.activeNode?.mask?.grid : null });
      else renderer.clearStage(darker);
    }
    drawOverlay();
    drawRulers();
    ed.afterFrame();
    if (renderer && ed.tabs.length) askPreview(now);
  }

  // previews (navigator, other canvas panes) get the picture through an async copy, so they follow
  // the drawing live without making the GPU wait (see Renderer.requestReadback)
  let lastAsk = 0;
  let pollRaf = 0;
  function askPreview(now: number) {
    if (!renderer || now - ed.previewWantedAt > 2000) return; // nobody is showing a preview
    const live = renderer.live;
    const fresh = live && live.doc === ed.doc.id && live.ver === renderer.compVersion;
    const every = ed.doc.width * ed.doc.height > 1_000_000 ? 120 : 50; // about 20 times a second
    if (!fresh && now - lastAsk >= every && !renderer.readbackPending) {
      lastAsk = now;
      renderer.requestReadback(ed.doc);
    }
    if (renderer.readbackPending && !pollRaf) pollRaf = requestAnimationFrame(poll);
    else if (!fresh && !renderer.readbackPending && !pollRaf) pollRaf = requestAnimationFrame(poll);
  }
  function poll() {
    pollRaf = 0;
    if (!renderer) return;
    if (renderer.pollReadback()) ed.afterFrame();
    askPreview(performance.now());
  }
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  onMount(() => {
    try {
      renderer = new Renderer(glCanvas);
    } catch (e) {
      // no WebGL2 (old integrated graphics, blocked driver, remote desktop): draw on the CPU instead
      console.warn('WebGL2 unavailable, using the CPU canvas', e);
      try {
        renderer = new FallbackRenderer(glCanvas);
        setTimeout(() => ed.toast('canvas.cpuFallback'), 1500);
      } catch (e2) {
        glError = String(e2);
      }
    }
    ed.attachRenderer(
      schedule,
      (g, r) => renderer?.markDirty(g, r),
      () => renderer?.reset(),
      () => {
        renderer?.invalidate();
      }
    );
    ed.readComposite = () => (renderer && ed.tabs.length ? renderer.readComposite(ed.doc) : null);
    ed.compVersion = () => renderer?.compVersion ?? 0;
    ed.compositeLive = () => renderer?.live ?? null;
    const ro = new ResizeObserver(() => {
      dpr = window.devicePixelRatio || 1;
      const w = host.clientWidth, h = host.clientHeight;
      for (const c of [glCanvas, overlay, cursorCv]) {
        c.width = Math.max(1, Math.round(w * dpr));
        c.height = Math.max(1, Math.round(h * dpr));
      }
      const first = ed.stageSize.w === 800 && ed.stageSize.h === 600;
      const old = ed.stageSize;
      ed.stageSize = { w, h };
      if (first && ed.tabs.length) ed.fit();
      else if (ed.tabs.length && (old.w !== w || old.h !== h)) {
        // keep the picture where it was relative to the middle (maximising the window keeps it centred)
        ed.view = { ...ed.view, panX: Math.round(ed.view.panX + (w - old.w) / 2), panY: Math.round(ed.view.panY + (h - old.h) / 2) };
      }
      // a canvas that changes size is wiped (black until drawn again): draw it now, before the
      // browser shows it, instead of on the next frame, or panel resizing flickers
      if (raf) cancelAnimationFrame(raf);
      frame();
    });
    ro.observe(host);
    host.addEventListener('wheel', onWheel, { passive: false }); // Svelte's wheel listeners are passive
    const ants = window.setInterval(() => {
      if (ed.tabs.length && (ed.doc.selection || selPreview())) {
        antsPhase = (antsPhase + 1) % 8;
        // the marching ants live on the overlay: redraw only that, not the GPU canvas
        if (!raf) drawOverlay();
      }
    }, 120);
    // a GPU driver reset (more common on integrated graphics, or after sleep) loses the WebGL
    // canvas: keep the page alive and rebuild the renderer when the browser gives it back
    const lost = (e: Event) => {
      e.preventDefault();
      renderer = null;
    };
    const restored = () => {
      try {
        renderer = new Renderer(glCanvas);
        renderer.reset();
        glError = '';
      } catch (err) {
        glError = String(err);
      }
      schedule();
    };
    glCanvas.addEventListener('webglcontextlost', lost);
    glCanvas.addEventListener('webglcontextrestored', restored);
    return () => {
      ro.disconnect();
      host.removeEventListener('wheel', onWheel);
      clearInterval(ants);
      glCanvas.removeEventListener('webglcontextlost', lost);
      glCanvas.removeEventListener('webglcontextrestored', restored);
      cancelAnimationFrame(pollRaf);
    };
  });

  $effect(() => {
    // redraw when anything shown changes
    void ed.overlayRev;
    void ed.hover;
    void ed.mirror;
    void ed.showPixelGrid;
    void ed.showGrid;
    void ed.showRulers;
    void ed.showGuides;
    void ed.mouseGuide;
    void ed.tileMode;
    void ed.grayView;
    void ed.maskView;
    void ed.maskEdit;
    void ed.flipView;
    void ed.brushAdjust;
    void shiftDown;
    void sizeHud;
    void ed.leftBrush;
    void ed.rightBrush;
    void ed.leftColor;
    void ed.leftTool;
    void ed.selRev;
    void ed.active;
    void ed.textEdit;
    void ed.textOpts;
    void ed.onion;
    void ed.playing;
    void ed.rev;
    void ed.histRev;
    void settings.v;
    schedule();
  });

  // ---------- overlay ----------
  const outlineCache = new WeakMap<Selection, [number, number, number, number][]>();
  function outlineOf(s: Selection) {
    let o = outlineCache.get(s);
    if (!o) {
      o = s.outline();
      outlineCache.set(s, o);
    }
    return o;
  }

  const css = (c: [number, number, number]) => `rgb(${c[0]},${c[1]},${c[2]})`;
  function accent(): string {
    return css(themeRgb('--ui-accent', [255, 92, 57]));
  }

  /** Screen rectangle of a document rectangle (handles the flipped view). */
  function rectOf(x: number, y: number, w: number, h: number): [number, number, number, number] {
    const a = ed.docX(x), b = ed.docX(x + w);
    return [Math.min(a, b), ed.docY(y), Math.abs(b - a), h * ed.view.zoom];
  }

  const onionCache = new WeakMap<Uint8ClampedArray, HTMLCanvasElement>();
  /** A frame's picture as a tinted canvas for onion skinning. */
  function onionCanvas(img: Uint8ClampedArray, W: number, H: number, tint: [number, number, number]): HTMLCanvasElement {
    let c = onionCache.get(img);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const id = new ImageData(W, H);
    for (let i = 0; i < W * H * 4; i += 4) {
      if (!img[i + 3]) continue;
      id.data[i] = (img[i] + tint[0] * 3) >> 2;
      id.data[i + 1] = (img[i + 1] + tint[1] * 3) >> 2;
      id.data[i + 2] = (img[i + 2] + tint[2] * 3) >> 2;
      id.data[i + 3] = img[i + 3];
    }
    c.getContext('2d')!.putImageData(id, 0, 0);
    onionCache.set(img, c);
    return c;
  }

  function drawOverlay() {
    const ctx = overlay?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const vw = overlay.width / dpr, vh = overlay.height / dpr;
    ctx.clearRect(0, 0, vw, vh);
    const cctx = cursorCv.getContext('2d')!;
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cctx.clearRect(0, 0, vw, vh);
    const cursorColor = settings.v.brushCursorInvert ? '#ffffff' : settings.v.brushCursorColor;
    if (!ed.tabs.length || !ed.hasLayers) return;
    const { zoom: z, panX, panY } = ed.view;
    const W = ed.doc.width, H = ed.doc.height;
    const s = settings.v;

    // onion skin: earlier frames tinted red, later ones blue
    if (ed.doc.mode === 'animation' && ed.onion.on && !ed.playing && ed.doc.frames.length > 1) {
      const [rx, ry, rw, rh] = rectOf(0, 0, W, H);
      for (const [dir, n, tint] of [[-1, ed.onion.before, [255, 60, 60]], [1, ed.onion.after, [60, 120, 255]]] as const) {
        for (let k = n; k >= 1; k--) {
          const fi = ed.doc.activeFrame + dir * k;
          const img = fi >= 0 && fi < ed.doc.frames.length ? ed.frameImage(fi) : null;
          if (!img) continue;
          const c = onionCanvas(img, W, H, tint as unknown as [number, number, number]);
          ctx.save();
          ctx.globalAlpha = (ed.onion.opacity / 100) * (1 - (k - 1) / (n + 1));
          ctx.imageSmoothingEnabled = false;
          if (ed.flipView) {
            ctx.translate(rx + rw, ry);
            ctx.scale(-1, 1);
            ctx.drawImage(c, 0, 0, rw, rh);
          } else ctx.drawImage(c, rx, ry, rw, rh);
          ctx.restore();
        }
      }
    }

    // pixel grid (only the visible part)
    if (ed.showPixelGrid && z >= s.pixelGridMinZoom) {
      const x0 = Math.max(0, Math.floor(-panX / z)), x1 = Math.min(W, Math.ceil((vw - panX) / z));
      const y0 = Math.max(0, Math.floor(-panY / z)), y1 = Math.min(H, Math.ceil((vh - panY) / z));
      ctx.beginPath();
      for (let x = Math.max(1, x0); x <= Math.min(W - 1, x1); x++) {
        const X = Math.round(panX + x * z) + 0.5;
        ctx.moveTo(X, Math.max(panY, 0));
        ctx.lineTo(X, Math.min(panY + H * z, vh));
      }
      for (let y = Math.max(1, y0); y <= Math.min(H - 1, y1); y++) {
        const Y = Math.round(panY + y * z) + 0.5;
        ctx.moveTo(Math.max(panX, 0), Y);
        ctx.lineTo(Math.min(panX + W * z, vw), Y);
      }
      ctx.strokeStyle = s.pixelGridColor;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // grid (Ctrl+')
    if (ed.showGrid && s.gridW > 0 && s.gridH > 0) {
      ctx.beginPath();
      for (let x = s.gridW; x < W; x += s.gridW) {
        const X = Math.round(ed.docX(x)) + 0.5;
        ctx.moveTo(X, panY);
        ctx.lineTo(X, panY + H * z);
      }
      for (let y = s.gridH; y < H; y += s.gridH) {
        const Y = Math.round(panY + y * z) + 0.5;
        ctx.moveTo(panX, Y);
        ctx.lineTo(panX + W * z, Y);
      }
      ctx.strokeStyle = s.gridColor;
      ctx.globalAlpha = 0.75;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // canvas border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.strokeRect(Math.round(panX) - 0.5, Math.round(panY) - 0.5, Math.round(W * z) + 1, Math.round(H * z) + 1);

    // guides
    if (ed.showGuides) {
      for (const g of ed.doc.guides) {
        ctx.strokeStyle = g.id === draggingGuide && guideOut ? 'rgba(255,80,80,0.7)' : g.id === nearGuide || g.id === draggingGuide ? '#ffffff' : '#36c0ff';
        ctx.beginPath();
        if (g.axis === 'x') {
          const X = Math.round(ed.docX(g.pos)) + 0.5;
          ctx.moveTo(X, 0);
          ctx.lineTo(X, vh);
        } else {
          const Y = Math.round(ed.docY(g.pos)) + 0.5;
          ctx.moveTo(0, Y);
          ctx.lineTo(vw, Y);
        }
        ctx.stroke();
      }
    }

    // selection: marching ants
    const sel = ed.doc.selection;
    if (sel) {
      const segs = outlineOf(sel);
      ctx.save();
      ctx.lineWidth = 1;
      const path = new Path2D();
      for (const [ax, ay, bx, by] of segs) {
        path.moveTo(Math.round(ed.docX(ax)) + 0.5, Math.round(ed.docY(ay)) + 0.5);
        path.lineTo(Math.round(ed.docX(bx)) + 0.5, Math.round(ed.docY(by)) + 0.5);
      }
      ctx.strokeStyle = '#000';
      ctx.stroke(path);
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -antsPhase;
      ctx.strokeStyle = '#fff';
      ctx.stroke(path);
      ctx.restore();
      // corner handles for the move tools: drag just outside one to rotate
      const tl = effectiveTool('left');
      if (sel.bounds && (tl === 'move' || tl === 'pointer' || tl === 'select' || tl === 'lasso' || tl === 'wand') && !session) {
        const b = sel.bounds;
        ctx.save();
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#000';
        const mx = b.x + b.w / 2, my = b.y + b.h / 2;
        for (const [hx, hy] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h], [mx, b.y], [mx, b.y + b.h], [b.x, my], [b.x + b.w, my]]) {
          const X = Math.round(ed.docX(hx)), Y = Math.round(ed.docY(hy));
          ctx.fillRect(X - 3, Y - 3, 7, 7);
          ctx.strokeRect(X - 3.5, Y - 3.5, 8, 8);
        }
        ctx.restore();
      }
    }
    // selection being drawn
    const pv = selPreview();
    if (pv) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -antsPhase;
      ctx.strokeStyle = accent();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (pv.kind === 'poly') {
        pv.pts.forEach((p, i) => {
          const X = ed.docX(p.x + 0.5), Y = ed.docY(p.y + 0.5);
          if (i) ctx.lineTo(X, Y);
          else ctx.moveTo(X, Y);
        });
        if (!pv.open) ctx.closePath();
      } else {
        const [x, y, w, h] = rectOf(pv.box.x0, pv.box.y0, pv.box.x1 - pv.box.x0 + 1, pv.box.y1 - pv.box.y0 + 1);
        if (pv.kind === 'rect') ctx.rect(x, y, w, h);
        else ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.restore();
    }

    // mirror axes
    const m = ed.mirror;
    if (anyMirror(m) && m.showAxes) {
      const ax = ed.docX(m.ax2 / 2), ay = panY + (m.ay2 / 2) * z;
      ctx.save();
      ctx.strokeStyle = accent();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (m.vertical) {
        ctx.moveTo(ax, panY);
        ctx.lineTo(ax, panY + H * z);
      }
      if (m.horizontal) {
        ctx.moveTo(panX, ay);
        ctx.lineTo(panX + W * z, ay);
      }
      const L = Math.max(W, H) * z;
      const flip = ed.flipView ? -1 : 1;
      if (m.diagDown) {
        ctx.moveTo(ax - L * flip, ay - L);
        ctx.lineTo(ax + L * flip, ay + L);
      }
      if (m.diagUp) {
        ctx.moveTo(ax - L * flip, ay + L);
        ctx.lineTo(ax + L * flip, ay - L);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = accent();
      ctx.fillRect(ax - 5, ay - 5, 10, 10);
      ctx.strokeStyle = '#000';
      ctx.strokeRect(ax - 5.5, ay - 5.5, 11, 11);
      ctx.restore();
    }

    // brush preview at the cursor (and its mirror images)
    const hv = ed.hover;
    const tool = effectiveTool('left');
    if (hv && !sessionKind?.match(/pan|axis|guide/) && !spaceDown && ed.activeNode?.kind !== 'light' && (tool === 'brush' || tool === 'eraser' || tool === 'shape')) {
      const brush = tool === 'shape' ? { ...ed.leftBrush, hardness: 1 } : ed.leftBrush;
      const fp = footprint(brush);
      const centres = anyMirror(m) ? mirrorPixels(m, hv.x, hv.y) : [[hv.x, hv.y] as [number, number]];
      ctx.save();
      ctx.fillStyle = tool === 'eraser' ? 'rgba(255,255,255,0.35)' : cssColor([ed.leftColor[0], ed.leftColor[1], ed.leftColor[2], Math.min(200, ed.leftColor[3])]);
      for (const [cx, cy] of centres) for (const p of fp) ctx.fillRect(...rectOf(cx + p.dx, cy + p.dy, 1, 1));
      ctx.restore();
      // Shift held: only the last stroke end is marked; the straight line from there appears once
      // the button is pressed, follows the pointer while held and is drawn on release
      const anchor = !settings.v.shiftLineLive && shiftDown && !session && tool !== 'shape' && ed.paintTarget() ? strokeAnchor(ed.paintTarget()!.id) : null;
      if (anchor) {
        const cells = new Set<string>();
        const list: [number, number][] = [];
        const add = (x: number, y: number) => {
          const k = `${x},${y}`;
          if (!cells.has(k)) (cells.add(k), list.push([x, y]));
        };
        line(anchor.x, anchor.y, anchor.x, anchor.y, (x, y) => {
          for (const q of fp) {
            if (anyMirror(m)) for (const [mx, my] of mirrorPixels(m, x + q.dx, y + q.dy)) add(mx, my);
            else add(x + q.dx, y + q.dy);
          }
        });
        if (list.length <= 200000) {
          const has = (x: number, y: number) => cells.has(`${x},${y}`);
          const blue = css(themeRgb(cssVar('toolLeft'), [47, 155, 255]));
          ctx.save();
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = tool === 'eraser' ? 'rgba(255,255,255,0.5)' : cssColor([ed.leftColor[0], ed.leftColor[1], ed.leftColor[2], 255]);
          for (const [x, y] of list) ctx.fillRect(...rectOf(x, y, 1, 1));
          ctx.globalAlpha = 1;
          const leftDx = ed.flipView ? 1 : -1;
          for (const [lw, col] of [[3, 'rgba(0,0,0,0.55)'], [1.5, blue]] as const) {
            ctx.lineWidth = lw;
            ctx.strokeStyle = col;
            ctx.beginPath();
            for (const [x, y] of list) {
              const x0 = Math.round(ed.docX(x)), x1 = Math.round(ed.docX(x + 1));
              const y0 = Math.round(ed.docY(y)), y1 = Math.round(ed.docY(y + 1));
              const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
              if (!has(x, y - 1)) (ctx.moveTo(l, y0), ctx.lineTo(r, y0));
              if (!has(x, y + 1)) (ctx.moveTo(l, y1), ctx.lineTo(r, y1));
              if (!has(x + leftDx, y)) (ctx.moveTo(l, y0), ctx.lineTo(l, y1));
              if (!has(x - leftDx, y)) (ctx.moveTo(r, y0), ctx.lineTo(r, y1));
            }
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      const gd = session?.guide?.();
      // with the stabiliser the brush square sits where the brush is, not under the pointer
      const at = gd ? { x: Math.floor(gd.bx), y: Math.floor(gd.by) } : hv;
      // outline of the pixels the brush actually covers (a round brush shows its round shape)
      const fcells = new Set(fp.map((q) => `${q.dx},${q.dy}`));
      const fhas = (dx: number, dy: number) => fcells.has(`${dx},${dy}`);
      const fleft = ed.flipView ? 1 : -1;
      cctx.lineWidth = 2;
      cctx.strokeStyle = cursorColor;
      cctx.lineCap = 'square';
      cctx.beginPath();
      for (const q of fp) {
        const x0 = Math.round(ed.docX(at.x + q.dx)), x1 = Math.round(ed.docX(at.x + q.dx + 1));
        const y0 = Math.round(ed.docY(at.y + q.dy)), y1 = Math.round(ed.docY(at.y + q.dy + 1));
        const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
        if (!fhas(q.dx, q.dy - 1)) (cctx.moveTo(l, y0), cctx.lineTo(r, y0));
        if (!fhas(q.dx, q.dy + 1)) (cctx.moveTo(l, y1), cctx.lineTo(r, y1));
        if (!fhas(q.dx + fleft, q.dy)) (cctx.moveTo(l, y0), cctx.lineTo(l, y1));
        if (!fhas(q.dx - fleft, q.dy)) (cctx.moveTo(r, y0), cctx.lineTo(r, y1));
      }
      cctx.stroke();
      cctx.lineCap = 'butt';
      if (gd) {
        const sx = ed.docX(gd.px), sy = ed.docY(gd.py), qx = ed.docX(gd.bx), qy = ed.docY(gd.by);
        cctx.save();
        for (const [lw, col] of [[3, 'rgba(0,0,0,0.55)'], [1.2, '#fff']] as const) {
          cctx.lineWidth = lw;
          cctx.strokeStyle = col;
          if (gd.radius > 0) {
            cctx.beginPath();
            cctx.arc(sx, sy, gd.radius, 0, Math.PI * 2);
            cctx.stroke();
          }
          cctx.beginPath();
          cctx.moveTo(sx, sy);
          cctx.lineTo(qx, qy);
          cctx.stroke();
        }
        cctx.fillStyle = '#fff';
        cctx.beginPath();
        cctx.arc(qx, qy, 3, 0, Math.PI * 2);
        cctx.fill();
        cctx.restore();
      }
    } else if (hv && (tool === 'eyedropper' || tool === 'bucket' || tool === 'wand' || tool === 'select' || tool === 'lasso') && !spaceDown && !session && !overSel) {
      // the pixel the click lands on, with short ticks around it so it is easy to find at any zoom
      const [x, y, w, h] = rectOf(hv.x, hv.y, 1, 1);
      const X = Math.round(x), Y = Math.round(y), W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
      ctx.save();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#000';
      ctx.strokeRect(X - 1.5, Y - 1.5, W + 3, H + 3);
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(X - 0.5, Y - 0.5, W + 1, H + 1);
      const cx = X + W / 2, cy = Y + H / 2, g = Math.max(W, H) / 2 + 4, L = 7;
      for (const [lw, col] of [[3, '#000'], [1, '#fff']] as const) {
        ctx.lineWidth = lw;
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - g - L); ctx.lineTo(cx, cy - g);
        ctx.moveTo(cx, cy + g); ctx.lineTo(cx, cy + g + L);
        ctx.moveTo(cx - g - L, cy); ctx.lineTo(cx - g, cy);
        ctx.moveTo(cx + g, cy); ctx.lineTo(cx + g + L, cy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // text being typed: show it as it will become pixels
    const te = ed.textEdit;
    if (te) {
      const img = rasterText(te.value || ' ', ed.textOpts, ed.colorFor(te.side));
      if (img) {
        const tmp = document.createElement('canvas');
        tmp.width = img.width;
        tmp.height = img.height;
        tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        const [x, y, w, h] = rectOf(te.x + img.dx, te.y + img.dy, img.width, img.height);
        if (ed.flipView) {
          ctx.translate(x * 2 + w, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(tmp, x, y, w, h);
        ctx.restore();
      }
      textBox = { x: te.x + (img?.boxX ?? 0), y: te.y, w: Math.max(4, img?.boxW ?? ed.textOpts.size), h: Math.max(4, img?.boxH ?? lineHeightPx(ed.textOpts)) };
      const [bx, by, bw, bh] = rectOf(textBox.x, textBox.y, textBox.w, textBox.h);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = accent();
      ctx.strokeRect(Math.round(bx) - 0.5, Math.round(by) - 0.5, Math.round(bw) + 1, Math.round(bh) + 1);
      ctx.restore();
    }

    // mouse guide: lines through the pointer
    if (ed.mouseGuide && hv) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      const X = Math.round(ed.docX(hv.x + 0.5)) + 0.5, Y = Math.round(ed.docY(hv.y + 0.5)) + 0.5;
      ctx.moveTo(X, 0);
      ctx.lineTo(X, vh);
      ctx.moveTo(0, Y);
      ctx.lineTo(vw, Y);
      ctx.stroke();
      ctx.restore();
    }

    // key + wheel resizing: the exact area the brush covers, outlined at the pointer
    if (sizeHud && hv) {
      const fp = footprint(ed.leftBrush);
      const cells = new Set(fp.map((q) => `${q.dx},${q.dy}`));
      const has = (dx: number, dy: number) => cells.has(`${dx},${dy}`);
      cctx.save();
      for (const [lw, col] of [[4, 'rgba(0,0,0,0.6)'], [2, '#fff']] as const) {
        cctx.lineWidth = lw;
        cctx.strokeStyle = col;
        cctx.beginPath();
        for (const q of fp) {
          const x0 = ed.docX(hv.x + q.dx), x1 = ed.docX(hv.x + q.dx + 1);
          const y0 = ed.docY(hv.y + q.dy), y1 = ed.docY(hv.y + q.dy + 1);
          const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
          if (!has(q.dx, q.dy - 1)) (cctx.moveTo(l, y0), cctx.lineTo(r, y0));
          if (!has(q.dx, q.dy + 1)) (cctx.moveTo(l, y1), cctx.lineTo(r, y1));
          const leftDx = ed.flipView ? 1 : -1;
          if (!has(q.dx + leftDx, q.dy)) (cctx.moveTo(l, y0), cctx.lineTo(l, y1));
          if (!has(q.dx - leftDx, q.dy)) (cctx.moveTo(r, y0), cctx.lineTo(r, y1));
        }
        cctx.stroke();
      }
      cctx.restore();
    }

    // Alt + right drag readout
    const adj = ed.brushAdjust;
    if (adj) {
      const b = ed.brushFor(adj.side);
      const r = Math.max(3, (b.size * z) / 2);
      cctx.lineWidth = 2;
      cctx.strokeStyle = cursorColor;
      cctx.beginPath();
      cctx.arc(adj.x, adj.y, r, 0, Math.PI * 2);
      cctx.stroke();
      // the soft part of the brush (hardness) as a dashed inner circle
      if (b.hardness < 1) {
        cctx.setLineDash([3, 3]);
        cctx.beginPath();
        cctx.arc(adj.x, adj.y, Math.max(1, r * b.hardness), 0, Math.PI * 2);
        cctx.stroke();
        cctx.setLineDash([]);
      }
      ctx.save();
      const label = t('brush.adjustReadout', { size: b.size, hardness: Math.round(b.hardness * 100) });
      ctx.font = '12px sans-serif';
      const w = ctx.measureText(label).width + 12;
      ctx.fillStyle = 'rgba(20,20,24,0.9)';
      ctx.fillRect(adj.x - w / 2, adj.y + r + 8, w, 20);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(label, adj.x, adj.y + r + 22);
      ctx.restore();
    }
  }

  // ---------- rulers ----------
  function drawRulers() {
    if (!ed.showRulers || !ed.tabs.length) return;
    for (const [c, axis] of [
      [rulerX, 'x'],
      [rulerY, 'y']
    ] as const) {
      if (!c) continue;
      const w = c.clientWidth, h = c.clientHeight;
      // resizing a canvas reallocates it: only when its size changed (this runs every frame)
      if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr);
      if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
      const ctx = c.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = css(themeRgb('--ui-panel', [40, 38, 46]));
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = ctx.strokeStyle = css(themeRgb('--ui-text-dim', [150, 148, 160]));
      ctx.font = '9px sans-serif';
      const z = ed.view.zoom;
      const steps = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];
      const major = steps.find((s) => s * z >= 48) ?? 1024;
      const minor = steps.find((s) => s * z >= 6) ?? major;
      const len = axis === 'x' ? w : h;
      const a = axis === 'x' ? ed.toDoc(0, 0).fx : -ed.view.panY / z;
      const b = axis === 'x' ? ed.toDoc(len, 0).fx : (len - ed.view.panY) / z;
      const lo = Math.floor(Math.min(a, b) / minor) * minor, hi = Math.max(a, b);
      ctx.beginPath();
      for (let d = lo; d <= hi; d += minor) {
        const p = Math.round(axis === 'x' ? ed.docX(d) : ed.docY(d)) + 0.5;
        const isMajor = d % major === 0;
        const tick = isMajor ? RULER : RULER / 3;
        if (axis === 'x') {
          ctx.moveTo(p, RULER);
          ctx.lineTo(p, RULER - tick);
          if (isMajor) ctx.fillText(String(d), p + 2, 9);
        } else {
          ctx.moveTo(RULER, p);
          ctx.lineTo(RULER - tick, p);
          if (isMajor) {
            ctx.save();
            ctx.translate(9, p + 2);
            ctx.rotate(Math.PI / 2);
            ctx.fillText(String(d), 0, 0);
            ctx.restore();
          }
        }
      }
      ctx.stroke();
      // pointer position
      const hv = ed.hover;
      if (hv) {
        ctx.fillStyle = accent();
        if (axis === 'x') ctx.fillRect(Math.min(ed.docX(hv.x), ed.docX(hv.x + 1)), RULER - 4, Math.max(2, z), 4);
        else ctx.fillRect(RULER - 4, ed.docY(hv.y), 4, Math.max(2, z));
      }
    }
  }

  /** Dragging out of a ruler makes a guide; dropping it back on the ruler removes it. */
  function rulerDown(e: PointerEvent, axis: 'x' | 'y') {
    if (e.button !== 0 || !ed.tabs.length) return;
    e.preventDefault();
    ed.showGuides = true;
    ed.addGuide(axis, 0);
    const g = ed.doc.guides[ed.doc.guides.length - 1];
    dragGuide(g.id, axis, e);
  }

  /** Drags a guide. Letting go outside the picture (or on a ruler) removes it. */
  function dragGuide(id: string, axis: 'x' | 'y', e: PointerEvent) {
    sessionKind = 'guide';
    draggingGuide = id;
    let out = false;
    const move = (ev: PointerEvent) => {
      const r = host.getBoundingClientRect();
      const d = ed.toDoc(ev.clientX - r.left, ev.clientY - r.top);
      const pos = Math.round(axis === 'x' ? d.fx : d.fy);
      const max = axis === 'x' ? ed.doc.width : ed.doc.height;
      const outside = ev.clientX < r.left || ev.clientY < r.top || ev.clientX > r.right || ev.clientY > r.bottom;
      out = outside || pos < 0 || pos > max;
      guideOut = out;
      ed.moveGuide(id, Math.max(-1, Math.min(max + 1, pos)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      sessionKind = null;
      draggingGuide = null;
      guideOut = false;
      if (out) {
        ed.moveGuide(id, null);
        ed.toast('canvas.guideRemoved');
      }
    };
    move(e);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  let draggingGuide: string | null = null;
  let guideOut = $state(false);

  // ---------- input ----------
  function local(e: PointerEvent | WheelEvent | MouseEvent) {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  /** Pen pressure for brush dynamics; a mouse (or a pen without pressure) counts as full. */
  function readPen(e: PointerEvent) {
    const pr = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 1;
    ed.pen = { pressure: pr, time: e.timeStamp };
  }
  const mods = (e: PointerEvent | WheelEvent | KeyboardEvent): Mods => ({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });

  /** Tool a button would use right now (Alt turns the left drawing tools into the eyedropper). */
  function effectiveTool(side: Side): ToolId {
    const tool = ed.toolFor(side);
    if (side === 'left' && altDown && toolDef(tool).drawing) return 'eyedropper';
    return tool;
  }

  /**
   * Handles of the selection box (like Photoshop): a corner handle resizes both ways at once (Shift
   * keeps the shape), a side handle stretches that side, and just outside a corner turns it. Works
   * with the move tools and the selection tools (selection tools without Shift / Ctrl / Alt, which
   * add to or take from the selection).
   */
  function boxZone(s: { x: number; y: number }, mod = false): 'rotate' | Edge | null {
    const b = ed.doc.selection?.bounds;
    const tool = effectiveTool('left');
    const mover = tool === 'move' || tool === 'pointer';
    const selector = tool === 'select' || tool === 'lasso' || tool === 'wand';
    if (!b || spaceDown || poly.active || ed.textEdit || (!mover && !(selector && !mod))) return null;
    const x0 = ed.docX(b.x), y0 = ed.docY(b.y), x1 = ed.docX(b.x + b.w), y1 = ed.docY(b.y + b.h);
    const inside = s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1;
    const C = 9; // corner handle reach
    const corners: [number, number, Edge][] = [[x0, y0, 'nw'], [x1, y0, 'ne'], [x0, y1, 'sw'], [x1, y1, 'se']];
    for (const [cx, cy, c] of corners) if (Math.hypot(s.x - cx, s.y - cy) <= C) return c;
    for (const [cx, cy] of corners) if (!inside && Math.hypot(s.x - cx, s.y - cy) <= 32) return 'rotate';
    const E = 6; // side handle reach
    const alongX = s.x > x0 + C && s.x < x1 - C, alongY = s.y > y0 + C && s.y < y1 - C;
    if (alongX && Math.abs(s.y - y0) <= E) return 'n';
    if (alongX && Math.abs(s.y - y1) <= E) return 's';
    if (alongY && Math.abs(s.x - x0) <= E) return 'w';
    if (alongY && Math.abs(s.x - x1) <= E) return 'e';
    return null;
  }
  let boxSize = $state<{ w: number; h: number; x: number; y: number } | null>(null);
  /** While moving pixels: where the drag started (document) and how far it has gone. */
  let moveFrom: { x: number; y: number } | null = null;
  let moveOff = $state<{ dx: number; dy: number; x: number; y: number } | null>(null);
  let nearZone = $state<'rotate' | Edge | null>(null);
  let lastScreen = { x: 0, y: 0 };
  let rotAngle = $state<{ deg: number; x: number; y: number } | null>(null);

  function nearAxisHandle(s: { x: number; y: number }): boolean {
    const m = ed.mirror;
    if (!anyMirror(m) || !m.showAxes) return false;
    const ax = ed.docX(m.ax2 / 2), ay = ed.view.panY + (m.ay2 / 2) * ed.view.zoom;
    return Math.abs(s.x - ax) <= 8 && Math.abs(s.y - ay) <= 8;
  }

  function guideAt(s: { x: number; y: number }): string | null {
    if (!ed.showGuides) return null;
    for (const g of ed.doc.guides) {
      const d = g.axis === 'x' ? Math.abs(ed.docX(g.pos) - s.x) : Math.abs(ed.docY(g.pos) - s.y);
      if (d <= 4) return g.id;
    }
    return null;
  }

  function onDown(e: PointerEvent) {
    readPen(e);
    ed.focusArea = 'canvas';
    if (ed.playing) ed.stop();
    if (session || e.button > 2 || !ed.tabs.length) return;
    host.focus();
    const s = local(e);
    const d = ed.toDoc(s.x, s.y);
    const p = { x: d.x, y: d.y };
    const md = mods(e);
    lastPt = p;
    ed.setInteracting(true);

    if (e.button === 1 || spaceDown || effectiveTool(e.button === 2 ? 'right' : 'left') === 'hand') {
      e.preventDefault();
      host.setPointerCapture(e.pointerId);
      session = panSession(ed, s);
      sessionKind = 'pan';
      return;
    }
    if (e.button === 2 && md.alt) {
      host.setPointerCapture(e.pointerId);
      session = brushAdjustSession(ed, s, md.shift ? 'right' : 'left');
      sessionKind = 'adjust';
      return;
    }
    // a lighting layer can't be drawn on: a press aims its light instead
    if (e.button === 0 && ed.activeNode?.kind === 'light' && lightHandle?.aim(e)) return;
    if (e.button === 0 && nearAxisHandle(s)) {
      host.setPointerCapture(e.pointerId);
      const start = { ...ed.mirror };
      const s0 = s;
      const flip = ed.flipView ? -1 : 1;
      session = {
        move(_q, _m, sc) {
          const z = ed.view.zoom;
          ed.mirror = {
            ...ed.mirror,
            ax2: Math.max(0, Math.min(ed.doc.width * 2, start.ax2 + Math.round(((sc.x - s0.x) / z) * 2 * flip))),
            ay2: Math.max(0, Math.min(ed.doc.height * 2, start.ay2 + Math.round(((sc.y - s0.y) / z) * 2)))
          };
        },
        up() {},
        cancel() {}
      };
      sessionKind = 'axis';
      return;
    }
    const g = !spaceDown ? guideAt(s) : null;
    if (g && e.button === 0) {
      const guide = ed.doc.guides.find((x) => x.id === g)!;
      dragGuide(g, guide.axis, e);
      return;
    }
    if (g && e.button === 2) {
      ed.moveGuide(g, null);
      nearGuide = null;
      ed.toast('canvas.guideRemoved');
      return;
    }

    const zone = e.button === 0 ? boxZone(s, md.shift || md.ctrl || md.alt) : null;
    if (zone === 'rotate') {
      const rs = rotateSession(ed, s, (deg) => (rotAngle = deg === null ? null : { deg, x: lastScreen.x, y: lastScreen.y }));
      if (rs) {
        host.setPointerCapture(e.pointerId);
        session = rs;
        sessionKind = 'rotate';
        return;
      }
    } else if (zone) {
      const ss = scaleSession(ed, zone, (sz) => (boxSize = sz ? { ...sz, x: lastScreen.x, y: lastScreen.y } : null));
      if (ss) {
        host.setPointerCapture(e.pointerId);
        session = ss;
        sessionKind = zone === 'n' || zone === 's' ? 'scaleY' : zone === 'e' || zone === 'w' ? 'scaleX' : zone === 'nw' || zone === 'se' ? 'scaleNWSE' : 'scaleNESW';
        return;
      }
    }
    if (e.button === 0 && ed.textEdit && (md.ctrl || onTextEdge(s))) {
      e.preventDefault();
      const tm = textMoveSession(p);
      if (tm) {
        host.setPointerCapture(e.pointerId);
        session = tm;
        sessionKind = 'textmove';
        return;
      }
    }
    const side: Side = e.button === 2 ? 'right' : 'left';
    const tool = effectiveTool(side);
    const outside = p.x < 0 || p.y < 0 || p.x >= ed.doc.width || p.y >= ed.doc.height;
    if (outside && e.button === 0 && ed.doc.selection && !poly.active && tool !== 'select' && tool !== 'lasso') {
      ed.deselect();
      return;
    }
    // Ctrl+Shift+click picks the layer with a pixel under the pointer (Clip Studio). Rectangle and
    // freehand selection keep Ctrl+Shift+drag for "intersect": there only a click without a drag picks.
    const pick = e.button === 0 && md.ctrl && md.shift && !md.alt;
    const dragSelect = tool === 'select' || (tool === 'lasso' && ed.opts(side).lassoMode !== 'polygon');
    if (pick && !dragSelect && !poly.active) {
      ed.pickLayerAt(p.x, p.y);
      return;
    }
    host.setPointerCapture(e.pointerId);
    if (grabsSelection(tool, side, p, md)) {
      const polyLasso = tool === 'lasso' && ed.opts(side).lassoMode === 'polygon';
      const g = grabSession(p, () => {
        if (tool === 'wand') wandClick(ed, side, p, md);
        else if (polyLasso) poly.click(p, side, md, ed.view.zoom);
        else if (tool !== 'pointer') ed.deselect();
      });
      if (g) {
        session = g;
        sessionKind = 'grab';
        moveFrom = p;
        return;
      }
    }
    if (tool === 'lasso' && ed.opts(side).lassoMode === 'polygon') {
      poly.click(p, side, md, ed.view.zoom);
      return;
    }
    // painting tools put floating pixels down first, so the stroke goes on top of them
    if (tool !== 'select' && tool !== 'lasso' && tool !== 'wand' && tool !== 'move' && tool !== 'pointer' && tool !== 'eyedropper') ed.settleFloating();
    let next: Session | null = null;
    switch (tool) {
      case 'brush':
      case 'eraser':
        next = brushSession(ed, side, tool === 'eraser', p, md);
        if (next) stroke = { side, tool };
        break;
      case 'bucket':
        next = bucketSession(ed, side, p, md);
        break;
      case 'shading':
        next = shadingSession(ed, side, p, palettes.colors());
        if (next) stroke = { side, tool };
        break;
      case 'gradient':
        next = gradientSession(ed, side, p);
        break;
      case 'text':
        if (ed.textEdit) commitText();
        else if (ed.drawableLayer()) {
          ed.textEdit = { x: p.x, y: p.y, side, value: '' };
          requestAnimationFrame(() => textArea?.focus());
        }
        break;
      case 'shape':
        next = shapeSession(ed, side, p);
        break;
      case 'eyedropper':
        // Alt+left click picks into the left colour from what is visible
        next = eyedropperSession(ed, side, p, altDown && ed.toolFor(side) !== 'eyedropper' ? 'composite' : undefined);
        break;
      case 'select':
        next = selectSession(ed, side, p, md);
        break;
      case 'lasso':
        next = lassoSession(ed, side, p, md);
        break;
      case 'wand':
        wandClick(ed, side, p, md);
        break;
      case 'move':
        next = moveSession(ed, p);
        break;
      case 'pointer': {
        // plain arrow: pick the layer under the cursor; dragging moves it
        const hit = ed.layerAt(p.x, p.y);
        if (hit) {
          if (!ed.selectedLayers.has(hit.id)) ed.selectLayer(hit.id);
          next = moveSession(ed, p);
        }
        break;
      }
      default:
        ed.toast('tools.notReady', { name: t(`tools.${tool}`) });
    }
    if (pick && next) {
      const inner = next;
      let dragged = false;
      next = {
        ...inner,
        move(q, m, sc) {
          if (q.x !== p.x || q.y !== p.y) dragged = true;
          inner.move(q, m, sc);
        },
        up(q, m) {
          if (dragged) inner.up(q, m);
          else {
            inner.cancel();
            ed.pickLayerAt(p.x, p.y);
          }
        }
      };
    }
    session = next;
    sessionKind = next ? 'draw' : null;
    if (next && (tool === 'move' || tool === 'pointer')) moveFrom = p;
  }

  function onMove(e: PointerEvent) {
    if (!ed.tabs.length) return;
    const s = local(e);
    const d = ed.toDoc(s.x, s.y);
    const inside = d.x >= 0 && d.y >= 0 && d.x < ed.doc.width && d.y < ed.doc.height;
    const prev = ed.hover;
    if (!prev || prev.x !== d.x || prev.y !== d.y || !inside) ed.hover = inside || session ? { x: d.x, y: d.y } : null;
    if (poly.active) {
      poly.hover({ x: d.x, y: d.y });
      updateSelSize(s);
    } else if (!session && selSize) selSize = null;
    lastScreen = s;
    if (!session) {
      const nz = boxZone(s, e.shiftKey || e.ctrlKey || e.metaKey || e.altKey);
      if (nz !== nearZone) nearZone = nz;
      const os = inSelection(d);
      if (os !== overSel) overSel = os;
      const nt = onTextEdge(s) || (!!ed.textEdit && e.ctrlKey);
      if (nt !== nearText) nearText = nt;
      const g = guideAt(s);
      if (g !== nearGuide) {
        nearGuide = g;
        schedule();
      }
      return;
    }
    // wheel button held during a stroke or drag: move the canvas (the picture follows the pointer,
    // so the stroke goes on from the same spot once the button is let go)
    if (sessionKind !== 'pan' && e.buttons & 4) {
      if (midLast) ed.pan(s.x - midLast.x, s.y - midLast.y);
      midLast = s;
      return;
    }
    midLast = null;
    if (stroke) {
      if (e.altKey && !altPicking) startAltPick();
      else if (!e.altKey && altPicking) endAltPick();
      if (!session) return;
    }
    const all = session.allPoints && typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of all.length ? all : [e]) {
      readPen(ev);
      const sc = local(ev);
      const dd = ed.toDoc(sc.x, sc.y);
      session.move({ x: dd.x, y: dd.y }, mods(ev), sc);
      lastPt = { x: dd.x, y: dd.y };
      if (moveFrom) moveOff = { dx: dd.x - moveFrom.x, dy: dd.y - moveFrom.y, x: sc.x, y: sc.y };
    }
    if (sessionKind === 'draw') updateSelSize(s);
  }

  function onUp(e: PointerEvent) {
    ed.setInteracting(false);
    if (!session) return;
    const s = local(e);
    const d = ed.toDoc(s.x, s.y);
    session.up({ x: d.x, y: d.y }, mods(e));
    session = null;
    sessionKind = null;
    stroke = null;
    altPicking = false;
    midLast = null;
    moveFrom = null;
    moveOff = null;
    if (!poly.active) selSize = null;
    ed.overlayRev++;
  }

  /**
   * The system took the pointer away (a pen leaving the tablet, a Windows pen gesture...): keep what
   * was drawn up to there instead of throwing the stroke away.
   */
  function onCancel() {
    ed.setInteracting(false);
    if (session && lastPt) session.up(lastPt, { shift: false, ctrl: false, alt: false });
    else session?.cancel();
    stroke = null;
    altPicking = false;
    midLast = null;
    if (!poly.active) selSize = null;
    ed.overlayRev++;
    session = null;
    sessionKind = null;
    moveFrom = null;
    moveOff = null;
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    if (!ed.tabs.length) return;
    if (session?.wheel?.(e.deltaY)) return;
    const s = local(e);
    // brush size with the chosen key + wheel (tools that have a brush size)
    const sw = settings.v.sizeWheel;
    const held = sw === 'ctrl' ? e.ctrlKey || e.metaKey : sw === 'alt' ? e.altKey : sw === 'shift' ? e.shiftKey : false;
    const tool = ed.toolFor('left');
    if (held && SIZED_TOOLS.has(tool)) {
      const cur = ed.brushFor('left').size;
      const step = Math.max(1, Math.round(cur * 0.1));
      const next = Math.max(1, Math.min(256, cur + (e.deltaY < 0 ? step : -step)));
      ed.setBrush('left', { size: next });
      sizeHud = { size: ed.brushFor('left').size, x: s.x, y: s.y };
      clearTimeout(sizeHudTimer);
      sizeHudTimer = window.setTimeout(() => {
        sizeHud = null;
        ed.overlayRev++;
      }, 900);
      ed.overlayRev++;
      return;
    }
    const zoomWheel = settings.v.wheel === 'zoom' ? !e.ctrlKey : e.ctrlKey;
    if (zoomWheel) ed.zoomStep(e.deltaY < 0 ? 1 : -1, s.x, s.y);
    else if (e.shiftKey) ed.pan(-e.deltaY, 0);
    else ed.pan(-e.deltaX, -e.deltaY);
  }

  /** Tools whose brush size the key + wheel changes. */
  const SIZED_TOOLS = new Set<ToolId>(['brush', 'eraser', 'shading', 'shape']);
  let sizeHud = $state<{ size: number; x: number; y: number } | null>(null);
  /** Size of the selection being drawn, shown next to the pointer while dragging (like Pixelorama). */
  let selSize = $state<{ w: number; h: number; x: number; y: number } | null>(null);
  function updateSelSize(sc: { x: number; y: number }) {
    const pv = selPreview();
    let w = 0, h = 0;
    const own = session?.size?.();
    if (own) ({ w, h } = own);
    else if (pv?.kind === 'poly') {
      if (pv.pts.length > 1) {
        const xs = pv.pts.map((q) => q.x), ys = pv.pts.map((q) => q.y);
        w = Math.max(...xs) - Math.min(...xs) + 1;
        h = Math.max(...ys) - Math.min(...ys) + 1;
      }
    } else if (pv) {
      w = pv.box.x1 - pv.box.x0 + 1;
      h = pv.box.y1 - pv.box.y0 + 1;
    }
    const next = w && h ? { w, h, x: sc.x, y: sc.y } : null;
    if (next?.w !== selSize?.w || next?.h !== selSize?.h || next?.x !== selSize?.x || next?.y !== selSize?.y) selSize = next;
  }
  let sizeHudTimer = 0;

  let textArea: HTMLTextAreaElement | undefined = $state();
  /** The text being typed, in document pixels (for dragging it around). */
  let textBox: { x: number; y: number; w: number; h: number } | null = null;
  let nearText = $state(false);

  /** On the edge around the text being typed (screen pixels): dragging there moves the text. */
  function onTextEdge(s: { x: number; y: number }): boolean {
    const b = textBox;
    if (!ed.textEdit || !b) return false;
    const x0 = ed.docX(b.x), y0 = ed.docY(b.y), x1 = ed.docX(b.x + b.w), y1 = ed.docY(b.y + b.h);
    const M = 14;
    const inOuter = s.x >= x0 - M && s.x <= x1 + M && s.y >= y0 - M && s.y <= y1 + M;
    const inInner = s.x > x0 && s.x < x1 && s.y > y0 && s.y < y1;
    return inOuter && !inInner;
  }

  /** Drags the text being typed to a new place; it stays editable. */
  function textMoveSession(p: { x: number; y: number }): Session | null {
    const te0 = ed.textEdit;
    if (!te0) return null;
    const back = () => requestAnimationFrame(() => textArea?.focus());
    return {
      move(q) {
        const cur = ed.textEdit;
        if (!cur) return;
        ed.textEdit = { ...cur, x: te0.x + (q.x - p.x), y: te0.y + (q.y - p.y) };
      },
      up: back,
      cancel() {
        const cur = ed.textEdit;
        if (cur) ed.textEdit = { ...cur, x: te0.x, y: te0.y };
        back();
      }
    };
  }

  $effect(() => {
    ed.textCommitHook = commitText;
    return () => {
      if (ed.textCommitHook === commitText) ed.textCommitHook = null;
    };
  });

  /** Turns the typed text into pixels on the active layer (one undo step). */
  function commitText() {
    const te = ed.textEdit;
    ed.textEdit = null;
    if (!te || !te.value.trim()) return;
    const layer = ed.drawableLayer();
    if (!layer) return;
    const img = rasterText(te.value, ed.textOpts, ed.colorFor(te.side));
    if (!img) return;
    const grid = celOf(ed.doc, layer).grid;
    const tx = new Transaction('history.text');
    const r = stamp(grid, tx, img, te.x + img.dx, te.y + img.dy);
    if (r) ed.markDirty(grid, r);
    ed.commit(tx);
    ed.rememberColor(ed.colorFor(te.side));
  }

  function onTextKey(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      ed.textEdit = null;
    } else if (e.key === 'Enter' && !e.shiftKey) {
      // Enter finishes; Shift+Enter makes a new line. The last syllable is in the value already.
      e.preventDefault();
      requestAnimationFrame(commitText);
    }
  }

  /** Enter places floating pixels, Esc drops them (before any shortcut sees the key). */
  function onFloatKey(e: KeyboardEvent) {
    if (!ed.floating || (e.key !== 'Enter' && e.key !== 'Escape')) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable || el.closest?.('[role=dialog]'))) return;
    e.preventDefault();
    e.stopPropagation();
    if (session) onCancel();
    if (e.key === 'Escape') ed.cancelFloating();
    else ed.settleFloating();
  }

  function onKey(e: KeyboardEvent) {
    if (!poly.active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      poly.cancel();
      selSize = null;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      poly.close();
      selSize = null;
    }
  }

  const empty = $derived.by(() => {
    void ed.rev;
    return ed.tabs.length > 0 && !ed.hasLayers;
  });

  const cursor = $derived.by(() => {
    void ed.overlayRev;
    if (!ed.tabs.length || empty) return 'default';
    if (sessionKind === 'pan') return 'grabbing';
    if (sessionKind === 'guide' || nearGuide) {
      const g = ed.doc.guides.find((x) => x.id === (draggingGuide ?? nearGuide));
      return g?.axis === 'x' ? 'col-resize' : 'row-resize';
    }
    if (spaceDown) return 'grab';
    if (sessionKind === 'axis') return 'move';
    if (sessionKind === 'rotate' || (nearZone === 'rotate' && !session)) return toolCursor('rotate', [], 'alias');
    if (sessionKind === 'scaleY' || (!session && (nearZone === 'n' || nearZone === 's'))) return 'ns-resize';
    if (sessionKind === 'scaleX' || (!session && (nearZone === 'e' || nearZone === 'w'))) return 'ew-resize';
    if (sessionKind === 'scaleNWSE' || (!session && (nearZone === 'nw' || nearZone === 'se'))) return 'nwse-resize';
    if (sessionKind === 'scaleNESW' || (!session && (nearZone === 'ne' || nearZone === 'sw'))) return 'nesw-resize';
    if (sessionKind === 'textmove' || (nearText && !session && ed.textEdit)) return 'move';
    if (ed.activeNode?.kind === 'light' && ed.activeNode.visible) return 'crosshair';
    const tool = effectiveTool('left');
    const o = ed.opts('left');
    if (sessionKind === 'grab' || (!session && overSel && grabsSelection(tool, 'left', ed.hover ?? { x: -1, y: -1 }, { shift: shiftDown, ctrl: ctrlDown, alt: altDown })))
      return toolCursor('move', [], 'move');
    const badge = shiftDown && ctrlDown ? 'intersect' : shiftDown ? 'add' : ctrlDown ? 'subtract' : o.selMode === 'replace' ? '' : o.selMode;
    switch (tool) {
      case 'hand':
        return 'grab';
      case 'eyedropper':
        return toolCursor('eyedropper');
      case 'bucket':
        return toolCursor('bucket', ctrlDown ? ['add'] : []);
      case 'wand':
        return toolCursor('wand', badge ? [badge] : []);
      case 'select':
        return toolCursor('cross', [o.selectShape, ...(badge ? [badge] : [])]);
      case 'lasso':
        return toolCursor('lasso', badge ? [badge] : []);
      case 'move':
        return toolCursor('move', [], 'move');
      case 'pointer':
        return 'default';
      case 'text':
        return 'text';
      case 'brush':
      case 'shading':
        return toolCursor('pencil');
      case 'eraser':
        return toolCursor('eraser');
      case 'gradient':
        return toolCursor('cross');
      default:
        return toolCursor('cross');
    }
  });
</script>

<svelte:window onkeydown={onKey} onkeydowncapture={onFloatKey} />

<div class="wrap" class:rulers={ed.showRulers}>
  {#if ed.showRulers}
    <div class="corner"></div>
    <canvas class="ruler x" bind:this={rulerX} onpointerdown={(e) => rulerDown(e, 'y')} title={t('canvas.rulerTip')}></canvas>
    <canvas class="ruler y" bind:this={rulerY} onpointerdown={(e) => rulerDown(e, 'x')} title={t('canvas.rulerTip')}></canvas>
  {/if}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="stage"
    bind:this={host}
    bind:clientWidth={stageW}
    bind:clientHeight={stageH}
    tabindex="-1"
    role="application"
    aria-label={t('canvas.label')}
    style:cursor
    onpointerdown={onDown}
    onmousedown={(e) => {
      // the wheel button must not start the browser's auto-scroll (it pans the canvas instead)
      if (e.button === 1) e.preventDefault();
    }}
    onpointermove={onMove}
    onpointerup={onUp}
    onpointercancel={onCancel}
    ondblclick={() => {
      if (poly.active) poly.close();
    }}
    onpointerleave={() => {
      if (!session) ed.hover = null;
    }}
    oncontextmenu={(e) => e.preventDefault()}>
    <canvas bind:this={glCanvas}></canvas>
    <canvas bind:this={overlay} class="overlay"></canvas>
    <canvas bind:this={cursorCv} class="overlay" class:invert={settings.v.brushCursorInvert}></canvas>
    <LightHandle bind:this={lightHandle} w={stageW} h={stageH} />
    <LightCard />
    {#if rotAngle}
      <div class="rotlabel" style:left="{rotAngle.x + 18}px" style:top="{rotAngle.y + 18}px">{rotAngle.deg}°</div>
    {/if}
    {#if sizeHud}
      <div class="rotlabel" style:left="{sizeHud.x + 18}px" style:top="{sizeHud.y + 18}px">{t('brush.sizeHud', { size: sizeHud.size })}</div>
    {/if}
    {#if selSize}
      <div class="rotlabel" style:left="{selSize.x + 18}px" style:top="{selSize.y + 18}px">{t('select.sizeLive', { w: selSize.w, h: selSize.h })}</div>
    {/if}
    {#if boxSize}
      <div class="rotlabel" style:left="{boxSize.x + 18}px" style:top="{boxSize.y + 18}px">{boxSize.w} × {boxSize.h} px</div>
    {/if}
    {#if moveOff}
      <div class="rotlabel" style:left="{moveOff.x + 18}px" style:top="{moveOff.y + 18}px">X {moveOff.dx > 0 ? '+' : ''}{moveOff.dx}, Y {moveOff.dy > 0 ? '+' : ''}{moveOff.dy} px</div>
    {/if}
    {#if ed.textEdit}
      {@const te = ed.textEdit}
      <textarea
        bind:this={textArea}
        class="textin"
        style:left="{ed.docX(te.x)}px"
        style:top="{ed.docY(te.y)}px"
        style:font={fontCss(ed.textOpts)}
        style:line-height|important="{lineHeightPx(ed.textOpts)}px"
        style:letter-spacing="{ed.textOpts.spacing}px"
        style:text-align={ed.textOpts.align}
        style:transform="scale({ed.view.zoom}) translateX({ed.textOpts.align === 'center' ? '-50%' : ed.textOpts.align === 'right' ? '-100%' : '0'})"
        spellcheck="false"
        aria-label={t('text.input')}
        value={te.value}
        oninput={(e) => {
          ed.textEdit = { ...te, value: (e.currentTarget as HTMLTextAreaElement).value };
        }}
        onkeydown={onTextKey}
        onpointerdown={(e) => {
          // Ctrl+drag on the text moves it; otherwise the press places the caret
          if (e.ctrlKey || e.metaKey) e.preventDefault();
          else e.stopPropagation();
        }}></textarea>
    {/if}
    {#if empty}
      <div class="empty">
        <p>{t('layers.emptyCanvas')}</p>
        <button onpointerdown={(e) => e.stopPropagation()} onclick={() => ed.addLayer()}>{t('layers.createFirst')}</button>
      </div>
    {/if}
    {#if glError}
      <div class="glerr">{t('canvas.webglError', { message: glError })}</div>
    {/if}
  </div>
</div>

<style>
  .wrap {
    position: relative;
    width: 100%;
    height: 100%;
  }
  .stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
    outline: none;
    touch-action: none;
  }
  .rulers .stage {
    left: 18px;
    top: 18px;
  }
  .ruler,
  .corner {
    position: absolute;
    background: var(--ui-panel);
    z-index: 2;
  }
  .corner {
    left: 0;
    top: 0;
    width: 18px;
    height: 18px;
    border-right: 1px solid var(--ui-border);
    border-bottom: 1px solid var(--ui-border);
  }
  .ruler.x {
    left: 18px;
    right: 0;
    top: 0;
    height: 18px;
    width: calc(100% - 18px);
    border-bottom: 1px solid var(--ui-border);
    cursor: row-resize;
  }
  .ruler.y {
    left: 0;
    top: 18px;
    bottom: 0;
    width: 18px;
    height: calc(100% - 18px);
    border-right: 1px solid var(--ui-border);
    cursor: col-resize;
  }
  .stage canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  .overlay {
    pointer-events: none;
  }
  .overlay.invert {
    mix-blend-mode: difference;
  }
  .textin {
    position: absolute;
    transform-origin: 0 0;
    min-width: 40px;
    min-height: 1.2em;
    padding: 0;
    border: 0;
    outline: none;
    resize: none;
    background: transparent;
    color: transparent;
    caret-color: var(--ui-accent);
    white-space: pre;
    overflow: hidden;
    line-height: 1.2;
    field-sizing: content;
  }
  /* the pixels underneath show the text; a selection only tints it */
  .textin::selection {
    color: transparent;
    background: color-mix(in srgb, var(--ui-accent) 30%, transparent);
  }
  .empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--ui-text-dim);
  }
  .empty button {
    height: 32px;
    padding: 0 18px;
    border: 1px solid var(--ui-accent);
    border-radius: var(--ui-radius);
    background: var(--ui-accent);
    color: #fff;
    font-weight: 600;
    cursor: pointer;
  }
  .glerr {
    position: absolute;
    inset: 20px;
    color: var(--ui-danger);
  }
  .rotlabel {
    position: absolute;
    z-index: 5;
    padding: 2px 7px;
    border-radius: 4px;
    background: rgba(0, 0, 0, 0.75);
    color: #fff;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
</style>
