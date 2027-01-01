<script lang="ts">
  // Covers the window while the new version downloads: the hopping pudding, the versions and a bar.
  // At 100% the setup program opens its own window with the same pudding and finishes the install.
  import { t } from '../../i18n';
  import Pudding from '../../ui/Pudding.svelte';
  import { updates } from '../updates.svelte';

  const p = $derived(updates.progress ?? 0);
  const pct = $derived(Math.floor(p * 100));
  const u = $derived(updates.found);
</script>

<div class="ov" role="alertdialog" aria-modal="true" aria-label={t('update.title')}>
  <div class="card">
    <Pudding px={7} />
    <h2>{p >= 1 ? t('update.handoff') : t('update.fetching')}</h2>
    {#if u}<p class="ver">{u.current} <span aria-hidden="true">→</span> <b>{u.version}</b></p>{/if}
    <div class="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div style:width="{p * 100}%"></div>
    </div>
    <p class="hint">{p >= 1 ? t('update.handoffHint') : t('update.downloading', { p: pct })}</p>
  </div>
</div>

<style>
  .ov {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--ui-bg, #000) 78%, transparent);
    backdrop-filter: blur(3px);
    animation: fade 0.18s ease-out;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 340px;
    padding: 22px 28px 24px;
    border-radius: 14px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45);
    animation: pop 0.32s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  h2 {
    margin: 6px 0 2px;
    font-size: 15px;
    font-weight: 700;
    color: var(--ui-text);
  }
  .ver {
    margin: 0 0 14px;
    font-size: 12.5px;
    color: var(--ui-text-dim);
  }
  .ver b {
    color: var(--ui-accent);
  }
  .bar {
    width: 100%;
    height: 10px;
    border-radius: 5px;
    background: var(--ui-border);
    overflow: hidden;
  }
  .bar div {
    height: 100%;
    border-radius: 5px;
    background: linear-gradient(90deg, #e6aa40, #ffd666);
    transition: width 0.2s ease-out;
  }
  .hint {
    margin: 8px 0 0;
    text-align: center;
    font-size: 12px;
    color: var(--ui-text-dim);
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @keyframes pop {
    from {
      transform: scale(0.9, 0.82);
      opacity: 0;
    }
  }
</style>
