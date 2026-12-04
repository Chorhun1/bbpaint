<script lang="ts">
  // Layers (simple version; groups, colour labels, multi-select and drag come in M5).
  import { t } from '../i18n';
  import { editor as ed } from './editor.svelte';
  import type { LayerNode } from '../model/doc';
  import Icon from '../ui/Icon.svelte';
  import TextField from '../ui/TextField.svelte';
  import NumberField from '../ui/NumberField.svelte';

  type Row = { node: LayerNode; depth: number };
  const rows = $derived.by(() => {
    void ed.rev;
    const out: Row[] = [];
    const visit = (children: LayerNode[], depth: number) => {
      for (let i = children.length - 1; i >= 0; i--) {
        const n = children[i];
        out.push({ node: n, depth });
        if (n.kind === 'group' && !n.collapsed) visit(n.children, depth + 1);
      }
    };
    visit(ed.doc.root.children, 0);
    return out;
  });
  const active = $derived.by(() => {
    void ed.rev;
    return ed.activeNode;
  });
  let renaming = $state<string | null>(null);
</script>

<section class="panel">
  <h2 class="ph">{t('layers.title')}</h2>
  <div class="top">
    {#if active}
      {#key active.id + ':' + ed.rev}
        <NumberField
          label={t('layers.opacity')}
          unit={t('units.percent')}
          min={0}
          max={100}
          width={60}
          value={Math.round(active.opacity * 100)}
          onchange={(v) => ed.setLayerOpacity(active.id, v / 100)} />
      {/key}
    {/if}
  </div>
  <ul class="list" role="listbox" aria-label={t('layers.title')}>
    {#each rows as { node, depth } (node.id)}
      <li
        class="row"
        class:on={node.id === ed.doc.activeLayerId}
        role="option"
        aria-selected={node.id === ed.doc.activeLayerId}
        onpointerdown={() => ed.selectLayer(node.id)}
        ondblclick={() => (renaming = node.id)}>
        <button
          class="ib"
          title={t(node.visible ? 'layers.hide' : 'layers.show')}
          aria-label={t(node.visible ? 'layers.hide' : 'layers.show')}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => ed.toggleVisible(node.id)}>
          <Icon id={node.visible ? 'layer-visible' : 'layer-hidden'} size={14} />
        </button>
        <button
          class="ib"
          class:dim={!node.locked}
          title={t(node.locked ? 'layers.unlock' : 'layers.lock')}
          aria-label={t(node.locked ? 'layers.unlock' : 'layers.lock')}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => ed.toggleLock(node.id)}>
          <Icon id={node.locked ? 'layer-lock' : 'layer-unlock'} size={14} />
        </button>
        <span class="indent" style:width="{depth * 12}px"></span>
        {#if renaming === node.id}
          <TextField
            width={140}
            autofocus
            value={node.name}
            label={t('layers.rename')}
            oncommit={(v) => {
              ed.renameLayer(node.id, v);
              renaming = null;
            }}
            oncancel={() => (renaming = null)} />
        {:else}
          <span class="name" title={t('layers.renameTip')}>{node.name}</span>
        {/if}
      </li>
    {/each}
  </ul>
  <div class="foot">
    <button class="ib" title={t('layers.new')} aria-label={t('layers.new')} onclick={() => ed.addLayer()}><Icon id="layer-new" size={14} /></button>
    <button class="ib" title={t('layers.duplicate')} aria-label={t('layers.duplicate')} onclick={() => ed.duplicateLayer()}><Icon id="layer-duplicate" size={14} /></button>
    <button class="ib txt" title={t('layers.up')} aria-label={t('layers.up')} onclick={() => ed.moveLayer(1)}>{t('layers.upShort')}</button>
    <button class="ib txt" title={t('layers.down')} aria-label={t('layers.down')} onclick={() => ed.moveLayer(-1)}>{t('layers.downShort')}</button>
    <span class="sp"></span>
    <button class="ib" title={t('layers.delete')} aria-label={t('layers.delete')} onclick={() => ed.deleteLayer()}><Icon id="layer-delete" size={14} /></button>
  </div>
</section>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
  }
  .ph {
    margin: 0;
    height: var(--ui-panel-head-h);
    display: flex;
    align-items: center;
    padding: 0 var(--ui-gap);
    font-size: 1em;
    font-weight: 600;
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
    flex: none;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px var(--ui-gap);
    border-bottom: 1px solid var(--ui-border);
    flex: none;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 2px 0;
    overflow-y: auto;
    flex: 1;
    min-height: 60px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 2px;
    height: var(--ui-row-h);
    padding: 0 6px 0 4px;
    cursor: pointer;
  }
  .row:hover {
    background: var(--ui-panel-head);
  }
  .row.on {
    background: var(--ui-selection);
    box-shadow: inset 2px 0 0 var(--ui-accent);
  }
  .name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-left: 4px;
  }
  .indent {
    flex: none;
  }
  .ib {
    flex: none;
    min-width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text);
    cursor: pointer;
  }
  .ib:hover {
    background: var(--ui-panel-head);
  }
  .ib.dim {
    color: var(--ui-text-dim);
    opacity: 0.5;
  }
  .ib.txt {
    padding: 0 6px;
  }
  .foot {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px 6px;
    border-top: 1px solid var(--ui-border);
    flex: none;
  }
  .sp {
    flex: 1;
  }
</style>
