<script lang="ts">
  // A stack of panels shown as tabs. Tabs can be dragged to another place; the header has
  // collapse and close buttons. The left/right tool option panels get blue/orange headers.
  import { t } from '../../i18n';
  import Icon from '../../ui/Icon.svelte';
  import { horizontalDock, layout, type DockId, type PanelId, type Stack } from '../layout.svelte';
  import { pressTab } from './dockDrag';
  import { openPanelWindow } from '../remote';
  import PanelBody from './PanelBody.svelte';

  let { stack, dock, slotId }: { stack: Stack; dock: DockId; slotId: string } = $props();

  const activeId = $derived<PanelId>(stack.tabs[Math.min(stack.active, stack.tabs.length - 1)]);
  const tone = '';
  const locked = $derived(layout.l.locked);
  /** the panel shown in this stack is locked on its own */
  const panelLocked = $derived(!!layout.l.lockedPanels?.includes(activeId));
  const ht = $derived(layout.hoverTarget);
  const zone = $derived.by(() => {
    if (!ht) return '';
    if (ht.kind === 'tab' && ht.stackId === stack.id) return 'center';
    if (ht.kind === 'beside' && ht.stackId === stack.id) return ht.after ? 'across-after' : 'across-before';
    if (ht.kind === 'slot' && ht.slotId === slotId) return ht.after ? 'along-after' : 'along-before';
    return '';
  });
</script>

<section
  class="stack {horizontalDock(dock) ? 'h' : 'v'}"
  class:collapsed={stack.collapsed}
  data-drop-stack={stack.id}
  data-drop-slot={slotId}
  data-panels={stack.tabs.join(' ')}
  data-dock={dock}>
  <header class="head {tone}">
    <div class="tabs" role="tablist">
      {#each stack.tabs as p, i (p)}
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
      {#key activeId}<PanelBody id={activeId} {dock} />{/key}
    </div>
  {/if}
  {#if zone}<div class="zone {zone}"></div>{/if}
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
  .zone {
    position: absolute;
    pointer-events: none;
    background: color-mix(in srgb, var(--ui-accent) 28%, transparent);
    border: 2px solid var(--ui-accent);
    z-index: 10;
  }
  .zone.center {
    inset: 0;
  }
  .v .zone.across-before,
  .h .zone.along-before {
    left: 0;
    top: 0;
    bottom: 0;
    width: 40%;
  }
  .v .zone.across-after,
  .h .zone.along-after {
    right: 0;
    top: 0;
    bottom: 0;
    width: 40%;
  }
  .v .zone.along-before,
  .h .zone.across-before {
    left: 0;
    right: 0;
    top: 0;
    height: 35%;
  }
  .v .zone.along-after,
  .h .zone.across-after {
    left: 0;
    right: 0;
    bottom: 0;
    height: 35%;
  }
</style>
