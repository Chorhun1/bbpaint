<script lang="ts">
  // Navigator (SPEC 4.10): the whole picture fills the panel; the box shows what the main canvas
  // shows. Drag to move the view, wheel to zoom, buttons for fit and actual size.
  import { onMount } from 'svelte';
  import { t } from '../../i18n';
  import { editor as ed } from '../state.svelte';

  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let w = $state(200), h = $state(150);
  let last = 0;
  let timer = 0;

  function fitBox() {
    const d = ed.doc;
    const k = Math.min((w - 8) / d.width, (h - 8) / d.height);
    const bw = d.width * k, bh = d.height * k;
    return { k, x: (w - bw) / 2, y: (h - bh) / 2, bw, bh };
  }

  function draw() {
    last = performance.now();
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const d = ed.doc;
    const px = ed.readComposite();
    const b = fitBox();
    // checker background
    ctx.fillStyle = '#cfcdd6';
    ctx.fillRect(b.x, b.y, b.bw, b.bh);
    if (px) {
      const img = new ImageData(new Uint8ClampedArray(px), d.width, d.height);
      const tmp = new OffscreenCanvas(d.width, d.height);
      tmp.getContext('2d')!.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = b.k < 1;
      ctx.save();
      if (ed.flipView) {
        ctx.translate(b.x * 2 + b.bw, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(tmp, b.x, b.y, b.bw, b.bh);
      ctx.restore();
    }
    // the visible part of the main canvas
    const v = ed.view;
    const z = v.zoom;
    const vx = (-v.panX / z) * b.k + b.x, vy = (-v.panY / z) * b.k + b.y;
    const vw = (ed.stageSize.w / z) * b.k, vh = (ed.stageSize.h / z) * b.k;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeRect(vx, vy, vw, vh);
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim() || '#ff5c39';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx, vy, vw, vh);
  }

  function schedule() {
    const since = performance.now() - last;
    clearTimeout(timer);
    if (since > 120) draw();
    else timer = window.setTimeout(draw, 120 - since);
  }

  onMount(() => {
    const off = ed.onFrame(schedule);
    schedule();
    return () => {
      off();
      clearTimeout(timer);
    };
  });

  $effect(() => {
    void w;
    void h;
    void ed.view;
    schedule();
  });

  function centreOn(e: PointerEvent) {
    const r = host.getBoundingClientRect();
    const b = fitBox();
    const dx = (e.clientX - r.left - b.x) / b.k, dy = (e.clientY - r.top - b.y) / b.k;
    const z = ed.view.zoom;
    ed.view = { zoom: z, panX: Math.round(ed.stageSize.w / 2 - dx * z), panY: Math.round(ed.stageSize.h / 2 - dy * z) };
    ed.overlayRev++;
    ed.requestRender();
  }

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    host.setPointerCapture(e.pointerId);
    centreOn(e);
    host.onpointermove = centreOn;
    host.onpointerup = host.onpointercancel = () => (host.onpointermove = null);
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    ed.zoomStep(e.deltaY < 0 ? 1 : -1);
  }
  $effect(() => {
    host.addEventListener('wheel', wheel, { passive: false });
    return () => host.removeEventListener('wheel', wheel);
  });
</script>

<div class="nav">
  <div class="area" bind:this={host} bind:clientWidth={w} bind:clientHeight={h} role="application" aria-label={t('panels.navigator')} onpointerdown={down}>
    <canvas bind:this={canvas} style:width="{w}px" style:height="{h}px"></canvas>
  </div>
  <div class="btns">
    <button onclick={() => ed.fit()}>{t('view.fit')}</button>
    <button onclick={() => ed.zoomTo(1)}>{t('view.actualSize')}</button>
    <span class="z">{Math.round(ed.view.zoom * 100)}%</span>
  </div>
</div>

<style>
  .nav {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 120px;
  }
  .area {
    flex: 1;
    min-height: 0;
    position: relative;
    overflow: hidden;
    cursor: move;
    touch-action: none;
  }
  canvas {
    position: absolute;
    inset: 0;
  }
  .btns {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px;
    border-top: 1px solid var(--ui-border);
  }
  .btns button {
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .z {
    margin-left: auto;
    color: var(--ui-text-dim);
  }
</style>
