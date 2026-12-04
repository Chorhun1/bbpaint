<script lang="ts">
  // Sprite sheet import: cut a picture into a grid of frames and open it as an animation.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import { editor as ed } from '../state.svelte';
  import { sliceSheet } from '../fileOps';

  let { onclose }: { onclose: () => void } = $props();
  const src = ed.sheetImport!;
  const img = src.img;
  // guess: square cells as tall as the picture (one row strip), else 1x1
  const guess = img.width > img.height && img.width % img.height === 0 ? img.width / img.height : 1;
  let cols = $state(guess);
  let rows = $state(1);
  let count = $state(guess);
  let ms = $state(100);
  const cellW = $derived(Math.floor(img.width / Math.max(1, cols)));
  const cellH = $derived(Math.floor(img.height / Math.max(1, rows)));

  let preview: HTMLCanvasElement;
  $effect(() => {
    const ctx = preview?.getContext('2d');
    if (!ctx) return;
    const k = Math.min(1, 380 / img.width, 220 / img.height);
    const W = Math.max(1, Math.round(img.width * k)), H = Math.max(1, Math.round(img.height * k));
    preview.width = W;
    preview.height = H;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(c, 0, 0, W, H);
    ctx.strokeStyle = '#ff3b3b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < cols; i++) {
      const x = Math.round(i * cellW * k) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let i = 1; i < rows; i++) {
      const y = Math.round(i * cellH * k) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();
  });

  function apply() {
    if (cellW < 1 || cellH < 1) return;
    ed.openFrames(src.name, sliceSheet(img, cols, rows, Math.max(1, Math.min(cols * rows, count)), ms));
    ed.sheetImport = null;
    onclose();
  }
</script>

<Dialog title={t('sheet.title')} onclose={() => { ed.sheetImport = null; onclose(); }} onapply={apply} applyLabel={t('sheet.open')} width={460}>
  <div class="row"><canvas bind:this={preview} class="pv"></canvas></div>
  <div class="row">
    <span class="lbl">{t('sheet.grid')}</span>
    <NumberField label={t('sheet.cols')} min={1} max={256} width={60} value={cols} onchange={(v) => { cols = v; count = cols * rows; }} />
    <span>×</span>
    <NumberField label={t('sheet.rows')} min={1} max={256} width={60} value={rows} onchange={(v) => { rows = v; count = cols * rows; }} />
  </div>
  <div class="row">
    <span class="lbl">{t('sheet.count')}</span>
    {#key cols * 1000 + rows}<NumberField min={1} max={cols * rows} width={64} value={count} onchange={(v) => (count = v)} />{/key}
  </div>
  <div class="row">
    <span class="lbl">{t('timeline.duration')}</span>
    <NumberField unit={t('units.ms')} min={10} max={60000} width={80} value={ms} onchange={(v) => (ms = v)} />
  </div>
  <p class="note">{t('sheet.cell', { w: cellW, h: cellH })}</p>
</Dialog>

<style>
  .pv {
    max-width: 100%;
    image-rendering: pixelated;
    background: repeating-conic-gradient(#ccc 0 25%, #eee 0 50%) 0 0 / 12px 12px;
  }
</style>
