<script lang="ts">
  import { themeRgb } from '../../ui/theme';
  // Preview panel (SPEC 4.10). Two modes:
  // - preview: its own zoom and pan, apart from the main canvas (Aseprite's Preview). Wheel zooms
  //   at the mouse, drag moves, double-click fits; right-drag still moves the main view there.
  // - nav: the whole picture fills the panel and the box is the main view; drag moves the view.
  import { onMount } from 'svelte';
  import { t } from '../../i18n';
  import { editor as ed, type DocTab } from '../state.svelte';
  import { settings } from '../settings.svelte';
  import Seg from '../../ui/Seg.svelte';

  /** The preview's own view of the shown picture (each tab keeps its own): zoom null = fit; centre in pixels. */
  const pv = $state<{ zoom: number | null; cx: number; cy: number }>({ zoom: null, cx: 0, cy: 0 });
  let pvTab: DocTab | null = null;
  /** Swaps in the view of the tab now shown. */
  function syncTab() {
    if (pvTab === ed.tab) return;
    if (pvTab) pvTab.preview = { zoom: pv.zoom, cx: pv.cx, cy: pv.cy };
    pvTab = ed.tab;
    Object.assign(pv, ed.tab.preview);
  }

  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let w = $state(200), h = $state(150);
  let last = 0;
  let timer = 0;

  const mode = $derived(settings.v.navMode ?? 'preview');

  const fitK = () => Math.min((w - 8) / ed.doc.width, (h - 8) / ed.doc.height);

  /** Where the picture sits in the panel: scale k and top-left corner. */
  function box() {
    const d = ed.doc;
    let k = fitK();
    let cx = d.width / 2, cy = d.height / 2;
    if (mode === 'preview' && pv.zoom !== null) {
      k = pv.zoom;
      cx = pv.cx;
      cy = pv.cy;
    }
    const x = w / 2 - cx * k, y = h / 2 - cy * k;
    return { k, x, y, bw: d.width * k, bh: d.height * k };
  }

  let picCache: { data: Uint8ClampedArray; tmp: OffscreenCanvas } | null = null;

  function draw() {
    last = performance.now();
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    // resizing a canvas reallocates it: only when the panel size changed
    if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
    if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    syncTab();
    const src = ed.compositeImage();
    const b = box();
    ctx.fillStyle = '#cfcdd6';
    ctx.fillRect(b.x, b.y, b.bw, b.bh);
    if (src) {
      // the picture is copied into a small canvas only when it changed
      if (!picCache || picCache.data !== src.data) {
        const tmp = new OffscreenCanvas(src.w, src.h);
        tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(src.data), src.w, src.h), 0, 0);
        picCache = { data: src.data, tmp };
      }
      const tmp = picCache.tmp;
      ctx.imageSmoothingEnabled = b.k < 1;
      ctx.save();
      if (ed.flipView) {
        ctx.translate(b.x * 2 + b.bw, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(tmp, b.x, b.y, b.bw, b.bh);
      ctx.restore();
    }
    if (mode === 'preview') return;
    // the visible part of the main canvas
    const v = ed.view;
    const z = v.zoom;
    const vx = (-v.panX / z) * b.k + b.x, vy = (-v.panY / z) * b.k + b.y;
    const vw = (ed.stageSize.w / z) * b.k, vh = (ed.stageSize.h / z) * b.k;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeRect(vx, vy, vw, vh);
    ctx.strokeStyle = `rgb(${themeRgb('--ui-accent', [255, 92, 57]).join(',')})`;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx, vy, vw, vh);
  }

  function schedule() {
    const since = performance.now() - last;
    clearTimeout(timer);
    // follows the drawing live (about 25 times a second); the picture comes from an async copy
    if (since > 40) draw();
    else timer = window.setTimeout(draw, 40 - since);
  }

  onMount(() => {
    const off = ed.onFrame(schedule);
    schedule();
    return () => {
      off();
      clearTimeout(timer);
      if (pvTab) pvTab.preview = { zoom: pv.zoom, cx: pv.cx, cy: pv.cy };
    };
  });

  $effect(() => {
    void w;
    void h;
    void ed.view;
    void ed.active;
    void mode;
    void pv.zoom;
    void pv.cx;
    void pv.cy;
    draw();
  });

  /** Panel point → picture pixel. */
  function docAt(e: { clientX: number; clientY: number }) {
    const r = host.getBoundingClientRect();
    const b = box();
    let dx = (e.clientX - r.left - b.x) / b.k;
    if (ed.flipView) dx = ed.doc.width - dx;
    return { dx, dy: (e.clientY - r.top - b.y) / b.k };
  }

  function centreMain(e: PointerEvent) {
    const { dx, dy } = docAt(e);
    const z = ed.view.zoom;
    const px = ed.flipView ? ed.doc.width - dx : dx;
    ed.setView({ zoom: z, panX: Math.round(ed.stageSize.w / 2 - px * z), panY: Math.round(ed.stageSize.h / 2 - dy * z) });
  }

  /** Freezes the fitted view into numbers so it can be moved and zoomed. */
  function own() {
    syncTab();
    if (pv.zoom === null) {
      pv.zoom = fitK();
      pv.cx = ed.doc.width / 2;
      pv.cy = ed.doc.height / 2;
    }
  }

  function down(e: PointerEvent) {
    const moveMain = mode === 'nav' ? e.button === 0 : e.button === 2 || (e.button === 0 && (e.ctrlKey || e.metaKey));
    if (moveMain) {
      e.preventDefault();
      host.setPointerCapture(e.pointerId);
      centreMain(e);
      host.onpointermove = centreMain;
      host.onpointerup = host.onpointercancel = () => (host.onpointermove = null);
      return;
    }
    if (mode !== 'preview' || (e.button !== 0 && e.button !== 1)) return;
    e.preventDefault();
    host.setPointerCapture(e.pointerId);
    own();
    let lx = e.clientX, ly = e.clientY;
    host.onpointermove = (m) => {
      const k = pv.zoom ?? fitK();
      pv.cx -= ((ed.flipView ? -1 : 1) * (m.clientX - lx)) / k;
      pv.cy -= (m.clientY - ly) / k;
      lx = m.clientX;
      ly = m.clientY;
    };
    host.onpointerup = host.onpointercancel = () => (host.onpointermove = null);
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    if (mode === 'nav') return ed.zoomStep(e.deltaY < 0 ? 1 : -1);
    own();
    const r = host.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const k = pv.zoom!;
    const f = fitK();
    // whole-number steps once a pixel is bigger than a screen pixel
    let nk = e.deltaY < 0 ? (k >= 1 ? Math.floor(k) + 1 : k * 1.25) : k > 1 ? Math.ceil(k) - 1 : k / 1.25;
    nk = Math.max(Math.min(f, 1) * 0.5, Math.min(64, nk));
    const sx = ed.flipView ? -1 : 1;
    // keep the pixel under the mouse in place
    const px = pv.cx + (sx * (mx - w / 2)) / k, py = pv.cy + (my - h / 2) / k;
    pv.zoom = nk;
    pv.cx = px - (sx * (mx - w / 2)) / nk;
    pv.cy = py - (my - h / 2) / nk;
  }
  $effect(() => {
    host.addEventListener('wheel', wheel, { passive: false });
    return () => host.removeEventListener('wheel', wheel);
  });

  const shownZoom = $derived(mode === 'preview' ? (pv.zoom ?? Math.min((w - 8) / ed.doc.width, (h - 8) / ed.doc.height)) : ed.view.zoom);
</script>

<div class="nav">
  <div
    class="area"
    class:pv={mode === 'preview'}
    bind:this={host}
    bind:clientWidth={w}
    bind:clientHeight={h}
    role="application"
    aria-label={t('panels.navigator')}
    title={t(mode === 'preview' ? 'navigator.previewTip' : 'navigator.navTip')}
    onpointerdown={down}
    oncontextmenu={(e) => e.preventDefault()}
    ondblclick={() => {
      if (mode === 'preview') pv.zoom = null;
    }}>
    <canvas bind:this={canvas} style:width="{w}px" style:height="{h}px"></canvas>
  </div>
  <div class="btns">
    <Seg
      label={t('navigator.mode')}
      options={[
        { value: 'preview', label: t('navigator.modePreview') },
        { value: 'nav', label: t('navigator.modeNav') }
      ]}
      value={mode}
      onchange={(v) => settings.set({ navMode: v })} />
    {#if mode === 'preview'}
      <button onclick={() => (pv.zoom = null)}>{t('view.fit')}</button>
      <button
        onclick={() => {
          own();
          pv.zoom = 1;
        }}>1:1</button>
    {:else}
      <button onclick={() => ed.fit()}>{t('view.fit')}</button>
      <button onclick={() => ed.zoomTo(1)}>1:1</button>
    {/if}
    <span class="z">{Math.round(shownZoom * 100)}%</span>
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
  .area.pv {
    cursor: grab;
  }
  .area.pv:active {
    cursor: grabbing;
  }
  canvas {
    position: absolute;
    inset: 0;
  }
  .btns {
    flex: none;
    display: flex;
    flex-wrap: wrap;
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
