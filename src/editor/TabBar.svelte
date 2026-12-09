<script lang="ts">
  // Open documents as tabs. A dot marks unsaved changes; the cross closes (asking first if needed).
  import { t } from '../i18n';
  import { editor as ed } from './state.svelte';
  import { closeTab } from './fileOps';
  import { pressDocTab } from './dock/dockDrag';

  const tabs = $derived.by(() => {
    void ed.histRev;
    void ed.rev;
    return ed.tabs.map((tab) => ({ name: tab.doc.name, dirty: tab.dirty, path: tab.path }));
  });
</script>

<div class="tabbar" role="tablist" aria-label={t('tabs.label')}>
  <button class="home" title={t('menu.home')} aria-label={t('menu.home')} onclick={() => (ed.screen = 'home')}>
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 7.5L8 2.5l6 5M4 6.5V13.5h8V6.5" /></svg>
  </button>
  {#each tabs as tab, i (i)}
    <div class="tab" class:on={i === ed.active} role="tab" tabindex="-1" aria-selected={i === ed.active} title={tab.path ?? tab.name} onpointerdown={(e) => pressDocTab(e, i)} onauxclick={(e) => e.button === 1 && void closeTab(i)}>
      {#if tab.dirty}<span class="dot" title={t('tabs.unsaved')}></span>{/if}
      <span class="name">{tab.name}</span>
      <button class="x" title={t('menu.close')} aria-label={t('menu.close')} onpointerdown={(e) => e.stopPropagation()} onclick={() => void closeTab(i)}>×</button>
    </div>
  {/each}
  <button class="new" title={t('menu.new')} aria-label={t('menu.new')} onclick={() => (ed.dialog = 'new')}>+</button>
</div>

<style>
  .tabbar {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 30px;
    padding: 0 6px;
    background: var(--ui-bg);
    border-bottom: 1px solid var(--ui-border);
    overflow-x: auto;
    overflow-y: hidden;
  }
  .home,
  .new {
    align-self: center;
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    flex: none;
    font-size: 16px;
  }
  .home:hover,
  .new:hover {
    background: var(--ui-panel-head);
    color: var(--ui-text);
  }
  .tab {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    max-width: 220px;
    padding: 0 4px 0 10px;
    border: 1px solid var(--ui-border);
    border-bottom: 0;
    border-radius: 4px 4px 0 0;
    background: var(--ui-panel-head);
    color: var(--ui-text-dim);
    cursor: pointer;
    flex: none;
  }
  .tab.on {
    background: var(--ui-panel);
    color: var(--ui-text);
    box-shadow: inset 0 2px 0 var(--ui-accent);
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ui-accent);
    flex: none;
  }
  .x {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    line-height: 1;
  }
  .x:hover {
    background: var(--ui-selection);
    color: var(--ui-text);
  }
</style>
