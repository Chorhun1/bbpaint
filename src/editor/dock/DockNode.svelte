<script lang="ts">
  // One node of the panel tree (see layout.svelte.ts): a split lays its children out in a row or
  // a column with splitters between them; a stack shows its panels as tabs. The canvas stack is an
  // empty slot here: the editor lays the one canvas over it, so the canvas is never rebuilt.
  import { t } from '../../i18n';
  import { layout, type LNode } from '../layout.svelte';
  import PanelStack from './PanelStack.svelte';
  import DockNode from './DockNode.svelte';
  import { splitterDrag } from './dockDrag';

  let { node, parentDir = null }: { node: LNode; parentDir?: 'row' | 'col' | null } = $props();

  const els: HTMLElement[] = $state([]);
  const locked = $derived(layout.l.locked);

  /** Collapsed panels (and the tool options) in a column take just the height they need. */
  function flexOf(c: LNode, dir: 'row' | 'col'): string {
    if (dir === 'col' && c.kind === 'stack' && (c.collapsed || (c.tabs[c.active] === 'tools' && !c.sized))) return '0 0 auto';
    return `${c.size} 1 0`;
  }

  function resize(e: PointerEvent, i: number) {
    if (locked || node.kind !== 'split') return;
    const n = node;
    const a = els[i], b = els[i + 1];
    if (!a || !b) return;
    const ca = n.children[i], cb = n.children[i + 1];
    // a folded panel has no height to give or take
    if ((ca.kind === 'stack' && ca.collapsed) || (cb.kind === 'stack' && cb.collapsed)) return;
    const row = n.dir === 'row';
    const along = (el: HTMLElement) => (row ? el.offsetWidth : el.offsetHeight);
    // shares in pixels first (a panel that fitted its content gets a real share), so the line
    // that moves is the one being dragged
    layout.freezeSizes(n.id, els.slice(0, n.children.length).map((el) => (el ? along(el) : 1)));
    const pa = along(a), pb = along(b);
    const sa = n.children[i].size, sb = n.children[i + 1].size;
    const min = row ? 120 : 48;
    splitterDrag(
      e,
      row ? 'x' : 'y',
      (d) => {
        const na = Math.max(min, Math.min(pa + pb - min, pa + d));
        const sizes = n.children.map((c) => c.size);
        sizes[i] = ((sa + sb) * na) / (pa + pb);
        sizes[i + 1] = ((sa + sb) * (pa + pb - na)) / (pa + pb);
        layout.setSizes(n.id, sizes);
      },
      () => layout.save()
    );
  }
</script>

{#if node.kind === 'split'}
  <div class="split {node.dir}">
    {#each node.children as c, i (c.id)}
      <div class="cell" class:maxed={layout.maximized === c.id} bind:this={els[i]} style:flex={flexOf(c, node.dir)} data-node={c.id}>
        <DockNode node={c} parentDir={node.dir} />
      </div>
      {#if i < node.children.length - 1}
        <div class="sp {node.dir}" class:locked role="separator" aria-label={t('panels.resize')} onpointerdown={(e) => resize(e, i)}></div>
      {/if}
    {/each}
  </div>
{:else if node.tabs.includes('canvas')}
  <div class="canvasslot" data-canvas-slot={node.id}></div>
{:else}
  <PanelStack stack={node} vertical={parentDir !== 'row'} />
{/if}

<style>
  .split {
    flex: 1;
    display: flex;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
  }
  .split.col {
    flex-direction: column;
  }
  .cell {
    display: flex;
    min-width: 0;
    min-height: 0;
  }
  .row > .cell {
    min-width: 120px;
  }
  .col > .cell {
    min-height: 0;
  }
  /* ` key: this stack fills the work area (see Editor) */
  .cell.maxed {
    position: fixed;
    left: var(--max-l);
    top: var(--max-t);
    width: var(--max-w);
    height: var(--max-h);
    z-index: 60;
    background: var(--ui-bg);
    box-shadow: 0 0 0 1px var(--ui-accent);
  }
  .canvasslot {
    flex: 1;
    min-width: 0;
    min-height: 0;
  }
  .sp {
    flex: none;
    background: var(--ui-border);
  }
  .sp.row {
    width: 3px;
    cursor: col-resize;
  }
  .sp.col {
    height: 3px;
    cursor: row-resize;
  }
  .sp.locked {
    cursor: default;
  }
</style>
