<script lang="ts">
  // A stack of panels shown as tabs. Tabs can be dragged to another place; the header has
  // collapse and close buttons. The left/right tool option panels get blue/orange headers.
  import { t } from '../../i18n';
  import Icon from '../../ui/Icon.svelte';
  import { layout, type PanelId, type Stack } from '../layout.svelte';
  import { pressTab } from './dockDrag';
  import { openPanelWindow } from '../remote';
  import PanelBody from './PanelBody.svelte';

  let { stack, vertical = true }: { stack: Stack; vertical?: boolean } = $props();

  // the canvas never shows up here (it has a stack of its own), so the tabs are panels
  const tabs = $derived(stack.tabs as PanelId[]);
  const activeId = $derived<PanelId>(tabs[Math.min(stack.active, tabs.length - 1)]);
  const tone = '';
  const locked = $derived(layout.l.locked);
  /** the panel shown in this stack is locked on its own */
  const panelLocked = $derived(!!layout.l.lockedPanels?.includes(activeId));
</script>

<section class="stack {vertical ? 'v' : 'h'}" class:collapsed={stack.collapsed} data-drop-stack={stack.id} data-panels={tabs.join(' ')}>
  <header class="head {tone}">
    <div class="tabs" role="tablist">
      {#each tabs as p, i (p)}
        <button
          role="tab"
          class="tab"
          class:on={i === stack.active}
          class:dragging={layout.drag?.panel === p}
          class:pinned={layout.isPanelLocked(p)}
          aria-selected={i === stack.active}
          title={layout.isPanelLocked(p) ? t('panels.lockedTip', { name: t(`panels.${p}`) }) : t('panels.dragTip', { name: t(`panels.${p}`) })}
          onpointerdown={(e) => pressTab(e, p, stack.id)}
          onclick={() => layout.setActive(stack.id, i)}>
          {t(`panels.${p}`)}
        </button>
      {/each}
    </div>
    <button
      class="hb"
      title={t(stack.collapsed ? 'panels.expand' : 'panels.collapse')}
      aria-label={t(stack.collapsed ? 'panels.expand' : 'panels.collapse')}
      onclick={() => layout.toggleCollapsed(stack.id)}>
      <Icon id={stack.collapsed ? 'panel-expand' : 'panel-collapse'} size={14} />
    </button>
    {#if !locked}
      <button
        class="hb"
        class:lockon={panelLocked}
        title={t(panelLocked ? 'panels.unlockPanel' : 'panels.lockPanel')}
        aria-label={t(panelLocked ? 'panels.unlockPanel' : 'panels.lockPanel')}
        aria-pressed={panelLocked}
        onclick={() => layout.togglePanelLock(activeId)}>
        <Icon id={panelLocked ? 'layer-lock' : 'layer-unlock'} size={14} />
      </button>
    {/if}
    {#if !locked && !panelLocked}
      <button class="hb" title={t('workspace.detachTip')} aria-label={t('workspace.detachTip')} onclick={() => void openPanelWindow(activeId)}>
        <Icon id="panel-float" size={14} />
      </button>
      <button class="hb" title={t('panels.close')} aria-label={t('panels.close')} onclick={() => layout.hide(activeId)}>
        <Icon id="panel-close" size={14} />
      </button>
    {/if}
  </header>
  {#if !stack.collapsed}
    <div class="body">
      {#key activeId}<PanelBody id={activeId} />{/key}
    </div>
  {/if}
</section>

<style>
  .stack {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--ui-panel);
  }
  .stack.collapsed {
    flex: 0 0 auto;
  }
  .head {
    flex: none;
    display: flex;
    align-items: stretch;
    height: var(--ui-panel-head-h);
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
    padding-right: 2px;
  }
  .head.left {
    background: color-mix(in srgb, var(--ui-tool-left) 26%, var(--ui-panel-head));
    box-shadow: inset 0 2px 0 var(--ui-tool-left);
  }
  .head.right {
    background: color-mix(in srgb, var(--ui-tool-right) 26%, var(--ui-panel-head));
    box-shadow: inset 0 2px 0 var(--ui-tool-right);
  }
  .tabs {
    flex: 1;
    display: flex;
    min-width: 0;
    overflow: hidden;
  }
  .tab {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 0 9px;
    border: 0;
    background: none;
    color: var(--ui-text-dim);
    white-space: nowrap;
    cursor: pointer;
    font-weight: 600;
  }
  .tab.on {
    color: var(--ui-text);
    background: color-mix(in srgb, var(--ui-panel) 55%, transparent);
  }
  .tab.dragging {
    opacity: 0.4;
  }
  .tab.pinned {
    cursor: default;
  }
  .hb.lockon {
    color: var(--ui-accent);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 2px;
  }
  .dot.l {
    background: var(--ui-tool-left);
  }
  .dot.r {
    background: var(--ui-tool-right);
  }
  .hb {
    width: 20px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    border-radius: 3px;
    margin: 3px 0;
  }
  .hb:hover {
    color: var(--ui-text);
    background: var(--ui-selection);
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
  }
</style>
