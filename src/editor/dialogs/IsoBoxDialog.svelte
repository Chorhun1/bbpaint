<script lang="ts" module>
  // the last settings, kept for the next box
  type RGB = [number, number, number];
  const keep = $state({
    left: 6,
    right: 6,
    height: 8,
    corner: 2 as 2 | 3,
    top: [182, 196, 214] as RGB,
    leftFace: [118, 132, 158] as RGB,
    rightFace: [78, 88, 118] as RGB,
    stroke: [32, 30, 46] as RGB,
    highlight: [232, 240, 248] as RGB,
    useStroke: true,
    useHighlight: true,
    newLayer: true
  });
</script>

<script lang="ts">
  // Isometric box (like IsoBox for Aseprite). Left and right sizes count 2-pixel steps, height
  // counts pixels. The box goes in floating, so it can be dragged into place; Enter puts it down.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Seg from '../../ui/Seg.svelte';
  import Check from '../../ui/Check.svelte';
  import ColorField from '../../ui/ColorField.svelte';
  import { editor as ed } from '../state.svelte';
  import { isoBox, isoBoxSize } from '../../model/isoBox';
  import { shadingRows } from '../../model/colorShading';

  let { onclose }: { onclose: () => void } = $props();

  const toHex = (c: RGB) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  const toRgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

  /** Face, outline and highlight colours as shades of the left colour. */
  function fromLeftColour() {
    const base: RGB = [ed.leftColor[0], ed.leftColor[1], ed.leftColor[2]];
    const r = shadingRows(base);
    keep.top = r.light[5];
    keep.leftFace = base;
    keep.rightFace = r.shade[1];
    keep.stroke = r.shade[0];
    keep.highlight = r.light[6];
  }

  const opts = $derived({
    left: keep.left,
    right: keep.right,
    height: keep.height,
    corner: keep.corner,
    top: keep.top,
    leftFace: keep.leftFace,
    rightFace: keep.rightFace,
    stroke: keep.useStroke ? keep.stroke : null,
    highlight: keep.useHighlight ? keep.highlight : null
  });
  const size = $derived(isoBoxSize(opts));
  let cv: HTMLCanvasElement | undefined = $state();
  $effect(() => {
    const c = cv;
    if (!c) return;
    const img = isoBox(opts);
    const ctx = c.getContext('2d')!;
    const W = c.width, H = c.height;
    // as big as fits, whole pixels only
    const k = Math.max(1, Math.floor(Math.min((W - 16) / img.width, (H - 16) / img.height)));
    ctx.clearRect(0, 0, W, H);
    const tmp = new OffscreenCanvas(img.width, img.height);
    tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, Math.floor((W - img.width * k) / 2), Math.floor((H - img.height * k) / 2), img.width * k, img.height * k);
  });

  function make() {
    ed.insertImage(isoBox(opts), keep.newLayer ? t('isoBox.layerName') : null);
    onclose();
  }
  const COLORS = [
    ['top', 'isoBox.top'],
    ['leftFace', 'isoBox.leftFace'],
    ['rightFace', 'isoBox.rightFace']
  ] as const;
</script>

<Dialog title={t('isoBox.title')} {onclose} onapply={make} applyLabel={t('isoBox.make')} width={720}>
  <div class="wrap">
    <div class="pv">
      <canvas bind:this={cv} width="300" height="300" aria-label={t('isoBox.preview')}></canvas>
      <span class="sz">{size.w} × {size.h} px</span>
    </div>
    <div class="opts">
      <div class="row"><span class="lbl">{t('isoBox.left')}</span><NumberField min={1} max={64} width={80} value={keep.left} onchange={(v) => (keep.left = v)} /></div>
      <div class="row"><span class="lbl">{t('isoBox.right')}</span><NumberField min={1} max={64} width={80} value={keep.right} onchange={(v) => (keep.right = v)} /></div>
      <div class="row"><span class="lbl">{t('isoBox.height')}</span><NumberField min={0} max={128} unit="px" width={80} value={keep.height} onchange={(v) => (keep.height = v)} /></div>
      <div class="row">
        <span class="lbl">{t('isoBox.corner')}</span>
        <Seg options={[{ value: '2', label: '2px' }, { value: '3', label: '3px' }]} value={String(keep.corner)} onchange={(v) => (keep.corner = v === '3' ? 3 : 2)} />
      </div>
      <p class="note">{t('isoBox.sizeNote')}</p>
      <hr />
      {#each COLORS as [k, label] (k)}
        <div class="row"><span class="lbl">{t(label)}</span><ColorField label={t(label)} value={toHex(keep[k])} onchange={(h) => (keep[k] = toRgb(h))} /></div>
      {/each}
      <div class="row">
        <span class="lbl"><Check checked={keep.useStroke} label={t('isoBox.stroke')} onchange={(v) => (keep.useStroke = v)} /></span>
        <ColorField label={t('isoBox.stroke')} disabled={!keep.useStroke} value={toHex(keep.stroke)} onchange={(h) => (keep.stroke = toRgb(h))} />
      </div>
      <div class="row">
        <span class="lbl"><Check checked={keep.useHighlight} label={t('isoBox.highlight')} onchange={(v) => (keep.useHighlight = v)} /></span>
        <ColorField label={t('isoBox.highlight')} disabled={!keep.useHighlight} value={toHex(keep.highlight)} onchange={(h) => (keep.highlight = toRgb(h))} />
      </div>
      <button class="btn" onclick={fromLeftColour}>{t('isoBox.fromColor')}</button>
      <hr />
      <div class="row">
        <span class="lbl">{t('isoBox.where')}</span>
        <Seg options={[{ value: 'new', label: t('isoBox.newLayer') }, { value: 'cur', label: t('isoBox.curLayer') }]} value={keep.newLayer ? 'new' : 'cur'} onchange={(v) => (keep.newLayer = v === 'new')} />
      </div>
      <p class="note">{t('isoBox.placeNote')}</p>
    </div>
  </div>
</Dialog>

<style>
  .wrap {
    display: flex;
    gap: 16px;
  }
  .pv {
    position: relative;
    flex: none;
    width: 300px;
    height: 300px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: repeating-conic-gradient(#c9c7d0 0 25%, #e9e8ee 0 50%) 0 0 / 16px 16px;
  }
  .pv canvas {
    width: 100%;
    height: 100%;
  }
  .sz {
    position: absolute;
    right: 6px;
    bottom: 6px;
    padding: 1px 6px;
    border-radius: 3px;
    background: rgba(20, 20, 24, 0.8);
    color: #fff;
    font-size: 11px;
  }
  .opts {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
  }
  .lbl {
    flex: 0 0 110px;
    color: var(--ui-text-dim);
  }
  .note {
    margin: 0;
    font-size: 0.9em;
    color: var(--ui-text-dim);
    line-height: 1.45;
  }
  hr {
    width: 100%;
    margin: 4px 0;
    border: 0;
    border-top: 1px solid var(--ui-border);
  }
  .opts > .btn {
    align-self: flex-start;
  }
</style>
