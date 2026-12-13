<script lang="ts">
  import { themeRgb } from '../../ui/theme';
  // One canvas pane in the panel tree. The active pane is an empty slot that the editor lays the one
  // live canvas over; the others draw their picture themselves (with their own zoom and position)
  // and become the active pane when clicked. With more than one pane each has a small header:
  // the picture's name, a lock that keeps the pane on its picture, and a close button.
  import { flushSync, onMount } from 'svelte';
  import { t } from '../../i18n';
  import { flatten } from '../../model/blend';
  import { layout, type Stack } from '../layout.svelte';
  import { panes } from '../panes.svelte';
  import { editor as ed } from '../state.svelte';
  import Icon from '../../ui/Icon.svelte';

  let { stack }: { stack: Stack } = $props();

  const isActive = $derived(layout.canvasStack?.id === stack.id);
  const info = $derived(panes.of(stack.id));
  const locked = $derived(!!stack.locked);
  const name = $derived(info.tab ? info.tab.doc.name : t('panes.empty'));

  let cv: HTMLCanvasElement | undefined = $state();
  let w = $state(0), h = $state(0);
  let raf = 0;
  /** Flattened pictures of tabs not being drawn in (they do not change meanwhile). */
  let cache: { doc: unknown; rev: number; img: ImageBitmap | HTMLCanvasElement } | null = null;
  let live: { data: Uint8ClampedArray; c: HTMLCanvasElement } | null = null;
  let lastPic: HTMLCanvasElement | null = null;
  let lastKey = '';

  function stageRgb(): string {
    const [r, g, b] = themeRgb('--ui-bg', [22, 21, 26]);
    return `rgb(${Math.round(r * 0.8)},${Math.round(g * 0.8)},${Math.round(b * 0.8)})`;
  }

  function picture(): HTMLCanvasElement | null {
    const tab = info.tab;
    if (!tab) return null;
    const d = tab.doc;
    let data: Uint8ClampedArray | null = null;
    // the picture being drawn in elsewhere: the live copy; another picture: flattened once
    if (tab === ed.tab) {
      data = ed.compositeImage()?.data ?? null;
      // the live copy only changes when the picture does (and waits while a stroke is going on)
      if (data && live && live.data === data) return live.c;
    } else if (cache && cache.doc === d && cache.rev === tab.history.topId) return cache.img as HTMLCanvasElement;
    if (!data) data = flatten(d);
    const c = document.createElement('canvas');
    c.width = d.width;
    c.height = d.height;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), d.width, d.height), 0, 0);
    if (tab !== ed.tab) cache = { doc: d, rev: tab.history.topId, img: c };
    else if (data) live = { data, c };
    return c;
  }

  function draw() {
    raf = 0;
    if (isActive || !cv) return;
    const dpr = window.devicePixelRatio || 1;
    // nothing this pane shows changed (the usual case while drawing in another pane): keep it
    const shown = picture();
    const tab0 = info.tab;
    const v0 = info.view ?? tab0?.view;
    const bg0 = ed.background;
    const key = [w, h, dpr, tab0?.doc.id, v0?.zoom, v0?.panX, v0?.panY, bg0.mode, bg0.color.join(','), bg0.checkerSize, bg0.checkerA.join(','), bg0.checkerB.join(','), ed.flipView, stageRgb()].join('|');
    if (shown === lastPic && key === lastKey) return;
    lastPic = shown;
    lastKey = key;
    if (cv.width !== Math.max(1, Math.round(w * dpr))) cv.width = Math.max(1, Math.round(w * dpr));
    if (cv.height !== Math.max(1, Math.round(h * dpr))) cv.height = Math.max(1, Math.round(h * dpr));
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = stageRgb();
    g.fillRect(0, 0, w, h);
    const tab = info.tab;
    if (!tab) return;
    const v = info.view ?? tab.view;
    const d = tab.doc;
    const x = v.panX, y = v.panY, dw = d.width * v.zoom, dh = d.height * v.zoom;
    // background under the picture: the canvas colour, or a checkerboard
    const bg = ed.background;
    if (bg.mode === 'solid') {
      g.fillStyle = `rgb(${bg.color.join(',')})`;
      g.fillRect(x, y, dw, dh);
    } else {
      const s = Math.max(4, bg.checkerSize * v.zoom);
      g.save();
      g.beginPath();
      g.rect(x, y, dw, dh);
      g.clip();
      g.fillStyle = `rgb(${bg.checkerA.join(',')})`;
      g.fillRect(x, y, dw, dh);
      g.fillStyle = `rgb(${bg.checkerB.join(',')})`;
      for (let yy = 0; yy * s < dh; yy++) for (let xx = (yy & 1) ? 0 : 1; xx * s < dw; xx += 2) g.fillRect(x + xx * s, y + yy * s, s, s);
      g.restore();
    }
    const pic = picture();
    if (pic) {
      g.imageSmoothingEnabled = v.zoom < 1;
      g.drawImage(pic, x, y, dw, dh);
    }
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(draw);
  }

  onMount(() => {
    // the same picture drawn in another pane: follow it as it changes
    const off = ed.onFrame(() => {
      if (!isActive && info.tab === ed.tab) schedule();
    });
    return () => {
      off();
      if (raf) cancelAnimationFrame(raf);
    };
  });
  $effect(() => {
    void w;
    void h;
    void isActive;
    void info.tab;
    void info.view;
    void ed.rev;
    void ed.background;
    schedule();
  });

  /** Makes this pane active and puts the live canvas here at once. */
  function take() {
    panes.activate(stack.id);
    flushSync();
    panes.placeNow?.();
    flushSync();
  }
  function pick(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    take();
  }
  /** A press on a pane that is not active: it becomes active and the same press draws, moves or pans. */
  function pressBody(e: PointerEvent) {
    if (!info.tab) return void take();
    e.preventDefault();
    e.stopPropagation();
    take();
    document.elementFromPoint(e.clientX, e.clientY)?.dispatchEvent(new PointerEvent('pointerdown', e));
  }
  function wheelBody(e: WheelEvent) {
    e.preventDefault();
    take();
    document.elementFromPoint(e.clientX, e.clientY)?.dispatchEvent(new WheelEvent('wheel', e));
  }
</script>

<div class="pane" class:on={isActive && panes.many} class:many={panes.many}>
  {#if panes.many}
    <div class="head" role="presentation" onpointerdown={pick}>
      <span class="name" title={info.tab?.path ?? name}>{name}</span>
      <button
        class="ib"
        class:lit={locked}
        aria-pressed={locked}
        title={t(locked ? 'panes.unlock' : 'panes.lock')}
        aria-label={t(locked ? 'panes.unlock' : 'panes.lock')}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={() => layout.setPaneLocked(stack.id, !locked)}><Icon id={locked ? 'layer-lock' : 'layer-unlock'} size={14} /></button>
      <button class="ib" title={t('panes.close')} aria-label={t('panes.close')} onpointerdown={(e) => e.stopPropagation()} onclick={() => panes.close(stack.id)}><Icon id="panel-close" size={13} /></button>
    </div>
  {/if}
  <div class="slot" data-canvas-slot={stack.id} data-drop-stack={stack.id} data-canvas="1" bind:clientWidth={w} bind:clientHeight={h}>
    {#if !isActive}
      <canvas bind:this={cv} style:width="{w}px" style:height="{h}px" onpointerdown={pressBody} onwheel={wheelBody} oncontextmenu={(e) => e.preventDefault()}></canvas>
      {#if !info.tab}
        <div class="hint">{t('panes.emptyHint')}</div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .pane {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .pane.many {
    box-shadow: inset 0 0 0 1px var(--ui-border);
  }
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 4px 0 8px;
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
    color: var(--ui-text-dim);
    cursor: default;
  }
  .pane.on .head {
    color: var(--ui-text);
    box-shadow: inset 0 2px 0 var(--ui-accent);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ib {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .ib:hover {
    background: var(--ui-input-bg);
  }
  .ib.lit {
    color: var(--ui-accent);
  }
  .slot {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  canvas {
    position: absolute;
    inset: 0;
  }
  .hint {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 12px;
    color: var(--ui-text-dim);
    text-align: center;
    pointer-events: none;
  }
</style>
