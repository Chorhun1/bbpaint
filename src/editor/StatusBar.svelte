<script lang="ts">
  import { t } from '../i18n';
  import { editor as ed } from './state.svelte';
  import { settings } from './settings.svelte';

  const size = $derived.by(() => {
    void ed.rev;
    return `${ed.doc.width} × ${ed.doc.height}`;
  });
</script>

<footer class="status">
  <span>{t('status.position')} <b>{ed.hover ? `${ed.hover.x}, ${ed.hover.y}` : '-'}</b></span>
  <span>{t('status.canvas')} <b>{size}</b></span>
  <span>{t('status.left')} <b class="l">{t(`tools.${ed.leftTool}`)}</b></span>
  <span>{t('status.right')} <b class="r">{t(`tools.${ed.rightTool}`)}</b></span>
  {#if ed.maskEdit && ed.activeNode?.mask}<span class="maskchip">{t('mask.editing')}</span>{/if}
  <span class="hint">{t('status.hint')}</span>
  <span class="zoom">
    <button title={t('view.zoomOut')} aria-label={t('view.zoomOut')} onclick={() => ed.zoomStep(-1)}>−</button>
    <b>{Math.round(ed.view.zoom * 100)}%</b>
    <button title={t('view.zoomIn')} aria-label={t('view.zoomIn')} onclick={() => ed.zoomStep(1)}>+</button>
    <select class="step" title={t('settings.zoomStep')} aria-label={t('settings.zoomStep')} value={String(settings.v.zoomStepPct)} onchange={(e) => settings.set({ zoomStepPct: Number((e.currentTarget as HTMLSelectElement).value) })}>
      {#each [0, 25, 50, 100] as p (p)}<option value={String(p)}>{p ? `±${p}%` : t('settings.zoomStepList')}</option>{/each}
    </select>
    <button class="txt" onclick={() => ed.fit()}>{t('view.fit')}</button>
  </span>
</footer>

<style>
  .step {
    height: 20px;
    padding: 0 2px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    font-size: 11px;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 16px;
    height: 26px;
    padding: 0 8px;
    background: var(--ui-panel-head);
    border-top: 1px solid var(--ui-border);
    color: var(--ui-text-dim);
    white-space: nowrap;
    overflow: hidden;
  }
  b {
    color: var(--ui-text);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  b.l {
    color: var(--ui-tool-left);
  }
  b.r {
    color: var(--ui-tool-right);
  }
  .hint {
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .zoom {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .zoom b {
    min-width: 52px;
    text-align: center;
  }
  button {
    height: 20px;
    min-width: 22px;
    padding: 0 6px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-panel);
    cursor: pointer;
    line-height: 1;
  }
  .maskchip {
    padding: 0 7px;
    border-radius: 3px;
    background: var(--ui-accent);
    color: #fff;
    flex: none;
  }
</style>
