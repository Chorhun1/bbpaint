<script lang="ts">
  // Image size (SPEC 4.8): pixels or percent, ratio lock, x2..x8 buttons (nearest keeps the
  // pixels sharp), interpolation and a live preview.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Select from '../../ui/Select.svelte';
  import Icon from '../../ui/Icon.svelte';
  import { editor as ed } from '../state.svelte';
  import { RESAMPLE_LATER, RESAMPLE_METHODS, resample, type ResampleMethod } from '../../model/resample';

  let { onclose }: { onclose: () => void } = $props();
  const W0 = ed.doc.width, H0 = ed.doc.height;
  let width = $state(W0);
  let height = $state(H0);
  let lock = $state(true);
  let method = $state<ResampleMethod>('nearest');
  let preview: HTMLCanvasElement;
  const src = ed.composite();

  function setW(v: number) {
    width = v;
    if (lock) height = Math.max(1, Math.round((v * H0) / W0));
  }
  function setH(v: number) {
    height = v;
    if (lock) width = Math.max(1, Math.round((v * W0) / H0));
  }
  function times(k: number) {
    method = 'nearest';
    width = W0 * k;
    height = H0 * k;
  }

  $effect(() => {
    // preview of the whole picture at most 220px
    const k = Math.min(1, 220 / Math.max(width, height));
    const pw = Math.max(1, Math.round(width * k)), ph = Math.max(1, Math.round(height * k));
    const big = width * height > 1_500_000;
    const img = big ? resample(src, pw, ph, 'nearest') : resample(src, width, height, method);
    const c = preview;
    if (!c) return;
    c.width = img.width;
    c.height = img.height;
    c.style.width = `${pw}px`;
    c.style.height = `${ph}px`;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  });

  function apply() {
    ed.imageSize(width, height, method);
    onclose();
  }
  const options = RESAMPLE_METHODS.map((m) => ({ value: m, label: t(`resample.${m}`) + (RESAMPLE_LATER.has(m) ? ' ' + t('resample.laterSuffix') : ''), disabled: RESAMPLE_LATER.has(m) }));
</script>

<Dialog title={t('imageSize.title')} {onclose} onapply={apply} width={520}>
  <div class="cols">
    <div class="left">
      <p class="note top">{t('canvasSize.current', { w: W0, h: H0 })}</p>
      {#key width + ':' + height}
        <div class="row">
          <span class="lbl">{t('imageSize.pixels')}</span>
          <NumberField label={t('fields.width')} unit={t('units.px')} min={1} max={8192} width={70} value={width} onchange={setW} />
        </div>
        <div class="row">
          <span class="lbl"></span>
          <NumberField label={t('fields.height')} unit={t('units.px')} min={1} max={8192} width={70} value={height} onchange={setH} />
        </div>
        <div class="row">
          <span class="lbl">{t('imageSize.percent')}</span>
          <NumberField label={t('fields.width')} unit={t('units.percent')} min={1} max={10000} decimals={1} width={70} value={+((width / W0) * 100).toFixed(1)} onchange={(v) => setW(Math.max(1, Math.round((W0 * v) / 100)))} />
        </div>
        <div class="row">
          <span class="lbl"></span>
          <NumberField label={t('fields.height')} unit={t('units.percent')} min={1} max={10000} decimals={1} width={70} value={+((height / H0) * 100).toFixed(1)} onchange={(v) => setH(Math.max(1, Math.round((H0 * v) / 100)))} />
        </div>
      {/key}
      <div class="row">
        <span class="lbl">{t('imageSize.ratio')}</span>
        <button class="chain" class:on={lock} aria-pressed={lock} title={t(lock ? 'imageSize.unlockRatio' : 'imageSize.lockRatio')} onclick={() => (lock = !lock)}>
          <Icon id={lock ? 'link-ratio' : 'link-ratio-off'} size={16} />
        </button>
      </div>
      <div class="row">
        <span class="lbl">{t('imageSize.times')}</span>
        <div class="times">
          {#each [2, 3, 4, 6, 8] as k (k)}
            <button class:on={width === W0 * k && height === H0 * k} onclick={() => times(k)}>×{k}</button>
          {/each}
        </div>
      </div>
      <div class="row">
        <span class="lbl">{t('imageSize.method')}</span>
        <Select label={t('imageSize.method')} {options} value={method} onchange={(v) => (method = v)} />
      </div>
      <p class="note">{t(`resample.${method}Tip`)}</p>
    </div>
    <div class="pv">
      <canvas bind:this={preview}></canvas>
      <span class="note">{t('imageSize.result', { w: width, h: height })}</span>
    </div>
  </div>
</Dialog>

<style>
  .cols {
    display: flex;
    gap: 14px;
  }
  .left {
    flex: 1;
    min-width: 0;
  }
  .top {
    margin: 0 0 6px;
  }
  .pv {
    width: 230px;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    background: repeating-conic-gradient(#3a3846 0 25%, #2c2a35 0 50%) 0 0 / 12px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    padding: 6px;
  }
  .pv canvas {
    image-rendering: pixelated;
  }
  .chain {
    width: 28px;
    height: 24px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .chain.on {
    color: var(--ui-accent);
    border-color: var(--ui-accent);
  }
  .times {
    display: flex;
    gap: 3px;
  }
  .times button {
    height: 24px;
    min-width: 34px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .times button.on {
    border-color: var(--ui-accent);
    background: var(--ui-selection);
  }
</style>
