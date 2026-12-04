<script lang="ts">
  // Canvas size (SPEC 4.8): new width/height, anchor on a 3x3 grid, offsets. New space is transparent.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import { editor as ed } from '../state.svelte';

  let { onclose }: { onclose: () => void } = $props();
  const W0 = ed.doc.width, H0 = ed.doc.height;
  let width = $state(W0);
  let height = $state(H0);
  let ax = $state(1); // 0 left, 1 centre, 2 right
  let ay = $state(1);
  let offX = $state(0);
  let offY = $state(0);
  let manual = $state(false);

  $effect(() => {
    if (manual) return;
    offX = Math.round(((width - W0) * ax) / 2);
    offY = Math.round(((height - H0) * ay) / 2);
  });

  function apply() {
    ed.canvasSize(width, height, offX, offY);
    onclose();
  }
</script>

<Dialog title={t('canvasSize.title')} {onclose} onapply={apply} width={420}>
  <p class="note top">{t('canvasSize.current', { w: W0, h: H0 })}</p>
  <div class="row">
    <span class="lbl">{t('newDoc.size')}</span>
    <NumberField label={t('fields.width')} unit={t('units.px')} min={1} max={8192} width={76} value={width} onchange={(v) => (width = v)} />
    <NumberField label={t('fields.height')} unit={t('units.px')} min={1} max={8192} width={76} value={height} onchange={(v) => (height = v)} />
  </div>
  <div class="row anchor-row">
    <span class="lbl">{t('canvasSize.anchor')}</span>
    <div class="grid" role="radiogroup" aria-label={t('canvasSize.anchor')}>
      {#each [0, 1, 2] as y (y)}
        {#each [0, 1, 2] as x (x)}
          <button
            role="radio"
            aria-checked={ax === x && ay === y}
            class:on={ax === x && ay === y}
            aria-label={t(`canvasSize.anchor${y}${x}`)}
            title={t(`canvasSize.anchor${y}${x}`)}
            onclick={() => {
              ax = x;
              ay = y;
              manual = false;
            }}></button>
        {/each}
      {/each}
    </div>
  </div>
  <div class="row">
    <span class="lbl">{t('canvasSize.offset')}</span>
    {#key offX + ':' + offY}
      <NumberField label="X" unit={t('units.px')} min={-8192} max={8192} width={70} value={offX} onchange={(v) => ((manual = true), (offX = v))} />
      <NumberField label="Y" unit={t('units.px')} min={-8192} max={8192} width={70} value={offY} onchange={(v) => ((manual = true), (offY = v))} />
    {/key}
  </div>
  <p class="note">{t('canvasSize.note')}</p>
</Dialog>

<style>
  .top {
    margin: 0 0 8px;
  }
  .anchor-row {
    align-items: flex-start;
    padding: 4px 0;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, 24px);
    gap: 3px;
  }
  .grid button {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .grid button.on {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
  }
</style>
