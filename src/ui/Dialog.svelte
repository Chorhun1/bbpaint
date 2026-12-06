<script lang="ts">
  // Modal window used by every dialog: title, body, buttons at the bottom right.
  // Escape closes (not while a Korean syllable is being composed); Enter runs the main button.
  import type { Snippet } from 'svelte';
  import { t } from '../i18n';

  let {
    title,
    width = 440,
    height,
    onclose,
    onapply,
    applyLabel,
    applyDisabled = false,
    closeLabel,
    children,
    extra
  }: {
    title: string;
    width?: number;
    /** fixed height (the body scrolls); content changes then never resize the window */
    height?: number;
    onclose: () => void;
    onapply?: () => void;
    applyLabel?: string;
    applyDisabled?: boolean;
    closeLabel?: string;
    children: Snippet;
    extra?: Snippet;
  } = $props();

  let box: HTMLDivElement;
  $effect(() => {
    // focus the first field so typing works at once
    const el = box.querySelector<HTMLElement>('input, select, button.primary');
    el?.focus();
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      onclose();
    } else if (e.key === 'Enter' && onapply && !applyDisabled && (e.target as HTMLElement)?.tagName !== 'BUTTON') {
      // let the field commit first, then apply
      setTimeout(() => onapply?.(), 0);
    }
  }} />

<div class="ov" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && onclose()}>
  <div class="dlg" bind:this={box} role="dialog" aria-modal="true" aria-label={title} style:width="{width}px" style:height={height ? `${height}px` : undefined}>
    <h2>{title}</h2>
    <div class="body">{@render children()}</div>
    <footer>
      {#if extra}<div class="extra">{@render extra()}</div>{/if}
      <button class="btn" onclick={onclose}>{closeLabel ?? t(onapply ? 'common.cancel' : 'common.close')}</button>
      {#if onapply}<button class="btn primary" disabled={applyDisabled} onclick={() => onapply?.()}>{applyLabel ?? t('common.apply')}</button>{/if}
    </footer>
  </div>
</div>

<style>
  .ov {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.45);
  }
  .dlg {
    max-width: calc(100vw - 40px);
    max-height: calc(100vh - 40px);
    display: flex;
    flex-direction: column;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    box-shadow: 0 18px 60px rgba(0, 0, 0, 0.5);
  }
  h2 {
    margin: 0;
    padding: 0 14px;
    height: 36px;
    display: flex;
    align-items: center;
    font-size: 1.05em;
    font-weight: 600;
    border-bottom: 1px solid var(--ui-border);
    background: var(--ui-panel-head);
    border-radius: 6px 6px 0 0;
    flex: none;
  }
  .body {
    flex: 1;
    padding: 14px;
    overflow: auto;
    min-height: 0;
  }
  footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 14px;
    border-top: 1px solid var(--ui-border);
    flex: none;
  }
  .extra {
    margin-right: auto;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  :global(.dlg .btn) {
    height: 28px;
    padding: 0 14px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  :global(.dlg .btn:hover:not(:disabled)) {
    border-color: var(--ui-text-dim);
  }
  :global(.dlg .btn.primary) {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
    color: #fff;
    font-weight: 600;
  }
  :global(.dlg .btn:disabled) {
    opacity: 0.5;
    cursor: default;
  }
  :global(.dlg .row) {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 30px;
  }
  :global(.dlg .lbl) {
    width: 92px;
    flex: none;
    color: var(--ui-text-dim);
  }
  :global(.dlg .note) {
    color: var(--ui-text-dim);
    line-height: 1.45;
    margin: 6px 0 0;
  }
</style>
