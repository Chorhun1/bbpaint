<script lang="ts">
  // The drawing surface: WebGL canvas for pixels, a 2D canvas on top for the pixel grid,
  // brush preview, mirror axes and handles. Routes pointer input to tool sessions.
  import { onMount } from 'svelte';
  import { editor as ed, toolDef, type Side } from './editor.svelte';
  import { Renderer } from '../render/renderer';
  import { footprint } from '../tools/painter';
  import { anyMirror, mirrorPixels } from '../tools/mirror';
  import { cssColor } from '../model/color';
  import {
    brushAdjustSession,
    brushSession,
    bucketSession,
    eyedropperSession,
    panSession,
    shapeSession,
    type Mods,
    type Session
  } from './sessions';
  import { t } from '../i18n';

  let { spaceDown = false, altDown = false }: { spaceDown?: boolean; altDown?: boolean } = $props();

  let host: HTMLDivElement;
  let glCanvas: HTMLCanvasElement;
  let overlay: HTMLCanvasElement;
  let renderer: Renderer | null = null;
  let glError = $state('');
  let dpr = 1;
  let raf = 0;
  let session: Session | null = null;
  let sessionKind = $state<'draw' | 'pan' | 'axis' | 'adjust' | null>(null);

  function cssVarRgb(name: string, fallback: [number, number, number]): [number, number, number] {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const m = v.match(/^#([0-9a-f]{6})$/i);
    if (!m) return fallback;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function frame() {
    raf = 0;
    if (renderer) {
      const stage = cssVarRgb('--ui-bg', [22, 21, 26]);
      const darker: [number, number, number] = [Math.round(stage[0] * 0.8), Math.round(stage[1] * 0.8), Math.round(stage[2] * 0.8)];
      renderer.render(ed.doc, ed.view, dpr, ed.background, darker);
    }
    drawOverlay();
  }
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  onMount(() => {
    try {
      renderer = new Renderer(glCanvas);
    } catch (e) {
      glError = String(e);
    }
    ed.attachRenderer(
      schedule,
      (g, r) => renderer?.markDirty(g, r),
      () => renderer?.reset()
    );
    const ro = new ResizeObserver(() => {
      dpr = window.devicePixelRatio || 1;
      const w = host.clientWidth, h = host.clientHeight;
      for (const c of [glCanvas, overlay]) {
        c.width = Math.max(1, Math.round(w * dpr));
        c.height = Math.max(1, Math.round(h * dpr));
      }
      const first = ed.stageSize.w === 800 && ed.stageSize.h === 600;
      ed.stageSize = { w, h };
      if (first) ed.fit();
      schedule();
    });
    ro.observe(host);
    // Svelte attaches wheel listeners as passive; zooming needs preventDefault.
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      host.removeEventListener('wheel', onWheel);
    };
  });

  $effect(() => {
    // redraw the overlay when anything it shows changes
    void ed.overlayRev;
    void ed.hover;
    void ed.mirror;
    void ed.showPixelGrid;
    void ed.brushAdjust;
    void ed.leftBrush;
    void ed.rightBrush;
    void ed.leftColor;
    void ed.leftTool;
    void ed.background;
    schedule();
  });

  // ---------- overlay ----------
  function drawOverlay() {
    const ctx = overlay?.getContext('2d');
    if (!ctx) return;
    const { zoom: z, panX, panY } = ed.view;
    const W = ed.doc.width, H = ed.doc.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, overlay.width / dpr, overlay.height / dpr);
    const vw = overlay.width / dpr, vh = overlay.height / dpr;

    // pixel grid (only the visible part)
    if (ed.showPixelGrid && z >= ed.pixelGridMinZoom) {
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
      ctx.strokeStyle = 'rgba(40, 38, 48, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // canvas border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.strokeRect(Math.round(panX) - 0.5, Math.round(panY) - 0.5, Math.round(W * z) + 1, Math.round(H * z) + 1);

    // mirror axes
    const m = ed.mirror;
    if (anyMirror(m) && m.showAxes) {
      const ax = panX + (m.ax2 / 2) * z, ay = panY + (m.ay2 / 2) * z;
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim() || '#ff5c39';
      ctx.save();
      ctx.strokeStyle = accent;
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
      if (m.diagDown) {
        ctx.moveTo(ax - L, ay - L);
        ctx.lineTo(ax + L, ay + L);
      }
      if (m.diagUp) {
        ctx.moveTo(ax - L, ay + L);
        ctx.lineTo(ax + L, ay - L);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = accent;
      ctx.fillRect(ax - 5, ay - 5, 10, 10);
      ctx.strokeStyle = '#000';
      ctx.strokeRect(ax - 5.5, ay - 5.5, 11, 11);
      ctx.restore();
    }

    // brush preview at the cursor (and its mirror images)
    const hv = ed.hover;
    const tool = altDown && toolDef(ed.leftTool).drawing ? 'eyedropper' : ed.leftTool;
    if (hv && !sessionKind?.match(/pan|axis/) && !spaceDown && (tool === 'brush' || tool === 'eraser' || tool === 'shape')) {
      const brush = tool === 'shape' ? { ...ed.leftBrush, hardness: 1 } : ed.leftBrush;
      const fp = footprint(brush);
      const centres = anyMirror(m) ? mirrorPixels(m, hv.x, hv.y) : [[hv.x, hv.y] as [number, number]];
      ctx.save();
      ctx.fillStyle = tool === 'eraser' ? 'rgba(255,255,255,0.35)' : cssColor([ed.leftColor[0], ed.leftColor[1], ed.leftColor[2], Math.min(200, ed.leftColor[3])]);
      for (const [cx, cy] of centres) {
        for (const p of fp) ctx.fillRect(panX + (cx + p.dx) * z, panY + (cy + p.dy) * z, z, z);
      }
      // outline of the main footprint box
      const off = Math.floor((brush.size - 1) / 2);
      const bx = panX + (hv.x - off) * z, by = panY + (hv.y - off) * z, bs = brush.size * z;
      ctx.strokeStyle = '#000';
      ctx.strokeRect(Math.round(bx) - 0.5, Math.round(by) - 0.5, Math.round(bs) + 1, Math.round(bs) + 1);
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.round(bs) - 1, Math.round(bs) - 1);
      ctx.restore();
    } else if (hv && tool === 'eyedropper' && !spaceDown) {
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(Math.round(panX + hv.x * z) + 0.5, Math.round(panY + hv.y * z) + 0.5, Math.max(1, z - 1), Math.max(1, z - 1));
    }

    // Alt + right drag readout
    const adj = ed.brushAdjust;
    if (adj) {
      const b = ed.brushFor(adj.side);
      const r = Math.max(3, (b.size * z) / 2);
      ctx.save();
      ctx.strokeStyle = '#fff';
      ctx.beginPath();
      ctx.arc(adj.x, adj.y, r, 0, Math.PI * 2);
      ctx.stroke();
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

  // ---------- input ----------
  function local(e: PointerEvent | WheelEvent) {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  const mods = (e: PointerEvent | WheelEvent | KeyboardEvent): Mods => ({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });

  function nearAxisHandle(s: { x: number; y: number }): boolean {
    const m = ed.mirror;
    if (!anyMirror(m) || !m.showAxes) return false;
    const ax = ed.view.panX + (m.ax2 / 2) * ed.view.zoom, ay = ed.view.panY + (m.ay2 / 2) * ed.view.zoom;
    return Math.abs(s.x - ax) <= 8 && Math.abs(s.y - ay) <= 8;
  }

  function onDown(e: PointerEvent) {
    if (session || e.button > 2) return;
    host.focus();
    const s = local(e);
    const d = ed.toDoc(s.x, s.y);
    const p = { x: d.x, y: d.y };
    const md = mods(e);
    host.setPointerCapture(e.pointerId);

    if (e.button === 1 || spaceDown || (e.button === 0 ? ed.leftTool : ed.rightTool) === 'hand') {
      e.preventDefault();
      session = panSession(ed, s);
      sessionKind = 'pan';
      return;
    }
    if (e.button === 2 && md.alt) {
      session = brushAdjustSession(ed, s, md.shift ? 'right' : 'left');
      sessionKind = 'adjust';
      return;
    }
    if (e.button === 0 && nearAxisHandle(s)) {
      const start = { ...ed.mirror };
      const s0 = s;
      session = {
        move(_q, _m, sc) {
          const z = ed.view.zoom;
          ed.mirror = {
            ...ed.mirror,
            ax2: Math.max(0, Math.min(ed.doc.width * 2, start.ax2 + Math.round(((sc.x - s0.x) / z) * 2))),
            ay2: Math.max(0, Math.min(ed.doc.height * 2, start.ay2 + Math.round(((sc.y - s0.y) / z) * 2)))
          };
        },
        up() {},
        cancel() {}
      };
      sessionKind = 'axis';
      return;
    }

    const side: Side = e.button === 2 ? 'right' : 'left';
    let tool = ed.toolFor(side);
    if (side === 'left' && md.alt && toolDef(tool).drawing) tool = 'eyedropper';
    let next: Session | null = null;
    switch (tool) {
      case 'brush':
      case 'eraser':
        next = brushSession(ed, side, tool === 'eraser', p, md);
        break;
      case 'bucket':
        next = bucketSession(ed, side, p, md);
        break;
      case 'shape':
        next = shapeSession(ed, side, p);
        break;
      case 'eyedropper':
        next = eyedropperSession(ed, side, p);
        break;
      default:
        ed.toast('tools.notReady', { name: t(`tools.${tool}`) });
    }
    session = next;
    sessionKind = next ? 'draw' : null;
  }

  function onMove(e: PointerEvent) {
    const s = local(e);
    const d = ed.toDoc(s.x, s.y);
    const inside = d.x >= 0 && d.y >= 0 && d.x < ed.doc.width && d.y < ed.doc.height;
    const prev = ed.hover;
    if (!prev || prev.x !== d.x || prev.y !== d.y || !inside) ed.hover = inside || session ? { x: d.x, y: d.y } : null;
    if (!session) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) {
      const sc = local(ev);
      const dd = ed.toDoc(sc.x, sc.y);
      session.move({ x: dd.x, y: dd.y }, mods(ev), sc);
    }
  }

  function onUp(e: PointerEvent) {
    if (!session) return;
    const s = local(e);
    const d = ed.toDoc(s.x, s.y);
    session.up({ x: d.x, y: d.y }, mods(e));
    session = null;
    sessionKind = null;
    ed.overlayRev++;
  }

  function onCancel() {
    session?.cancel();
    session = null;
    sessionKind = null;
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    if (session?.wheel?.(e.deltaY)) return;
    const s = local(e);
    ed.zoomStep(e.deltaY < 0 ? 1 : -1, s.x, s.y);
  }

  const cursor = $derived.by(() => {
    if (sessionKind === 'pan') return 'grabbing';
    if (spaceDown || ed.leftTool === 'hand') return 'grab';
    if (sessionKind === 'axis') return 'move';
    return 'crosshair';
  });
</script>

<div
  class="stage"
  bind:this={host}
  tabindex="-1"
  role="application"
  aria-label={t('canvas.label')}
  style:cursor
  onpointerdown={onDown}
  onpointermove={onMove}
  onpointerup={onUp}
  onpointercancel={onCancel}
  onpointerleave={() => {
    if (!session) ed.hover = null;
  }}
  oncontextmenu={(e) => e.preventDefault()}>
  <canvas bind:this={glCanvas}></canvas>
  <canvas bind:this={overlay} class="overlay"></canvas>
  {#if glError}
    <div class="glerr">{t('canvas.webglError', { message: glError })}</div>
  {/if}
</div>

<style>
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    outline: none;
    touch-action: none;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  .overlay {
    pointer-events: none;
  }
  .glerr {
    position: absolute;
    inset: 20px;
    color: var(--ui-danger);
  }
</style>
