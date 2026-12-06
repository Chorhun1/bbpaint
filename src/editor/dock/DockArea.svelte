<script lang="ts">
  // One dock (left, right or bottom): slots along the dock, stacks side by side inside a slot.
  import { t } from '../../i18n';
  import { horizontalDock, layout, type DockId } from '../layout.svelte';
  import PanelStack from './PanelStack.svelte';
  import { splitterDrag } from './dockDrag';

  let { dock }: { dock: DockId } = $props();

  const d = $derived(layout.l.docks[dock]);
  let winW = $state(1600), winH = $state(900);
  /** Docks never take more than their share of the window, whatever the monitor size. */
  const shown = $derived.by(() => {
    if (!d.slots.length) return 34;
    const max = horizontalDock(dock) ? winH * 0.5 : winW * 0.32;
    return Math.round(Math.max(horizontalDock(dock) ? 80 : 150, Math.min(d.size, max)));
  });
  const vertical = $derived(!horizontalDock(dock));
  const locked = $derived(layout.l.locked);
  const dragging = $derived(!!layout.drag);
  const slotEls: HTMLElement[] = [];
  const stackEls: Record<string, HTMLElement[]> = {};
  function stackRef(el: HTMLElement, key: { slot: string; i: number }) {
    (stackEls[key.slot] ??= [])[key.i] = el;
  }

  /** Slots that only hold collapsed stacks or the tool options take just the height they need. */
  const allCollapsed = (i: number) => d.slots[i].stacks.every((s) => s.collapsed || (vertical && s.tabs[s.active] === 'tools'));

  function resizeDock(e: PointerEvent) {
    if (locked) return;
    const start = d.size;
    splitterDrag(
      e,
      vertical ? 'x' : 'y',
      (dx) => layout.setDockSize(dock, dock === 'left' || dock === 'leftOuter' || dock === 'top' ? start + dx : start - dx),
      () => layout.save()
    );
  }

  function resizeSlots(e: PointerEvent, i: number) {
    if (locked) return;
    const a = slotEls[i], b = slotEls[i + 1];
    if (!a || !b) return;
    const pa = vertical ? a.offsetHeight : a.offsetWidth, pb = vertical ? b.offsetHeight : b.offsetWidth;
    const wa = d.slots[i].weight, wb = d.slots[i + 1].weight;
    splitterDrag(
      e,
      vertical ? 'y' : 'x',
      (dd) => {
        const na = Math.max(40, Math.min(pa + pb - 40, pa + dd));
        const weights = d.slots.map((s) => s.weight);
        weights[i] = ((wa + wb) * na) / (pa + pb);
        weights[i + 1] = ((wa + wb) * (pa + pb - na)) / (pa + pb);
        layout.setWeights(dock, weights);
      },
      () => layout.save()
    );
  }

  function resizeStacks(e: PointerEvent, slotIdx: number, i: number) {
    if (locked) return;
    const s = d.slots[slotIdx];
    const els = stackEls[s.id] ?? [];
    const a = els[i], b = els[i + 1];
    if (!a || !b) return;
    const pa = vertical ? a.offsetWidth : a.offsetHeight, pb = vertical ? b.offsetWidth : b.offsetHeight;
    const wa = s.stacks[i].weight, wb = s.stacks[i + 1].weight;
    splitterDrag(
      e,
      vertical ? 'x' : 'y',
      (dd) => {
        const na = Math.max(60, Math.min(pa + pb - 60, pa + dd));
        const weights = s.stacks.map((x) => x.weight);
        weights[i] = ((wa + wb) * na) / (pa + pb);
        weights[i + 1] = ((wa + wb) * (pa + pb - na)) / (pa + pb);
        layout.setWeights(dock, null, s.id, weights);
      },
      () => layout.save()
    );
  }

  const hovered = (after: boolean) => layout.hoverTarget?.kind === 'dock' && layout.hoverTarget.dock === dock && layout.hoverTarget.after === after;
</script>

<svelte:window bind:innerWidth={winW} bind:innerHeight={winH} />

{#if d.slots.length || dragging}
  <div class="dock {dock}" class:vertical style:--size="{shown}px">
    {#if d.slots.length && !locked}
      <div class="edge" role="separator" aria-label={t('panels.resizeDock')} onpointerdown={resizeDock}></div>
    {/if}
    <div class="slots">
      {#if dragging}
        <div class="end" class:on={hovered(false)} data-drop-dock={dock} data-after="0">{d.slots.length ? '' : t('panels.dropHere')}</div>
      {/if}
      {#each d.slots as s, i (s.id)}
        <div class="slot" bind:this={slotEls[i]} style:flex={allCollapsed(i) ? '0 0 auto' : `${s.weight} 1 0`}>
          {#each s.stacks as st, j (st.id)}
            <div class="stackwrap" class:maxed={layout.maximized === st.id} use:stackRef={{ slot: s.id, i: j }} style:flex="{st.weight} 1 0">
              <PanelStack stack={st} {dock} slotId={s.id} />
            </div>
            {#if j < s.stacks.length - 1}
              <div class="split across" class:locked role="separator" aria-label={t('panels.resize')} onpointerdown={(e) => resizeStacks(e, i, j)}></div>
            {/if}
          {/each}
        </div>
        {#if i < d.slots.length - 1}
          <div class="split along" class:locked role="separator" aria-label={t('panels.resize')} onpointerdown={(e) => resizeSlots(e, i)}></div>
        {/if}
      {/each}
      {#if dragging && d.slots.length}
        <div class="end" class:on={hovered(true)} data-drop-dock={dock} data-after="1"></div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .dock {
    position: relative;
    display: flex;
    background: var(--ui-bg);
    min-width: 0;
    min-height: 0;
    flex: none;
  }
  .dock.vertical {
    width: var(--size);
    height: 100%;
  }
  .dock.bottom,
  .dock.top {
    height: var(--size);
    width: 100%;
  }
  .dock.left,
  .dock.leftOuter {
    border-right: 1px solid var(--ui-border);
  }
  .dock.right,
  .dock.rightOuter {
    border-left: 1px solid var(--ui-border);
  }
  .dock.bottom {
    border-top: 1px solid var(--ui-border);
  }
  .dock.top {
    border-bottom: 1px solid var(--ui-border);
  }
  .slots {
    flex: 1;
    display: flex;
    min-width: 0;
    min-height: 0;
  }
  .vertical .slots {
    flex-direction: column;
  }
  .slot {
    display: flex;
    min-width: 0;
    min-height: 0;
  }
  .bottom .slot,
  .top .slot {
    flex-direction: column;
  }
  .stackwrap {
    display: flex;
    min-width: 0;
    min-height: 0;
  }
  /* ` key: this stack fills the work area (see Editor) */
  .stackwrap.maxed {
    position: fixed;
    left: var(--max-l);
    top: var(--max-t);
    width: var(--max-w);
    height: var(--max-h);
    z-index: 60;
    background: var(--ui-bg);
    box-shadow: 0 0 0 1px var(--ui-accent);
  }
  .split {
    flex: none;
    background: var(--ui-border);
  }
  .vertical .split.along,
  .bottom .split.across,
  .top .split.across {
    height: 3px;
    cursor: row-resize;
  }
  .vertical .split.across,
  .bottom .split.along,
  .top .split.along {
    width: 3px;
    cursor: col-resize;
  }
  .split.locked {
    cursor: default;
  }
  .edge {
    position: absolute;
    z-index: 4;
  }
  .right .edge,
  .rightOuter .edge {
    left: -3px;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: col-resize;
  }
  .left .edge,
  .leftOuter .edge {
    right: -3px;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: col-resize;
  }
  .top .edge {
    bottom: -3px;
    left: 0;
    right: 0;
    height: 6px;
    cursor: row-resize;
  }
  .bottom .edge {
    top: -3px;
    left: 0;
    right: 0;
    height: 6px;
    cursor: row-resize;
  }
  .end {
    flex: 0 0 22px;
    display: grid;
    place-items: center;
    color: var(--ui-text-dim);
    border: 1px dashed var(--ui-border);
    margin: 3px;
    border-radius: 3px;
    font-size: 0.9em;
  }
  .dock:not(:has(.slot)) .end {
    flex: 1;
  }
  .end.on {
    background: color-mix(in srgb, var(--ui-accent) 30%, transparent);
    border-color: var(--ui-accent);
  }
</style>
