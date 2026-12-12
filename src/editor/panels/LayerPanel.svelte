<script lang="ts">
  // Layers (SPEC 4.7), laid out like Pixelorama's timeline: a tool row on top, one row per layer
  // (eye, lock, colour label, thumbnail, name, opacity). Groups nest and fold. Rows can be
  // multi-selected (Ctrl / Shift) and dragged above, below or into groups.
  import { t } from '../../i18n';
  import { editor as ed, labelColor, satellitePanel } from '../state.svelte';
  import { layout } from '../layout.svelte';
  import { settings } from '../settings.svelte';
  import type { LayerNode } from '../../model/doc';
  import { BLEND_MODES, type Blend } from '../../model/blend';
  import Icon from '../../ui/Icon.svelte';
  import TextField from '../../ui/TextField.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Select from '../../ui/Select.svelte';
  import Timeline from './Timeline.svelte';

  let { wide = true }: { wide?: boolean } = $props();
  const vertical = $derived(!wide);
  /** tall panel: move it under the canvas; wide panel: beside the canvas */
  function flipOrientation() {
    layout.dockBesideCanvas('layers', vertical ? 'bottom' : 'right');
  }

  type Row = { node: LayerNode; depth: number; hidden: boolean; locked: boolean; path?: boolean };
  /** whether a group holds a marked layer somewhere inside */
  const holdsPinned = (n: LayerNode): boolean => n.kind === 'group' && n.children.some((c) => c.pinned || holdsPinned(c));
  const pinCount = $derived.by(() => {
    void ed.rev;
    let k = 0;
    const count = (ch: LayerNode[]) => ch.forEach((c) => ((k += c.pinned ? 1 : 0), c.kind === 'group' && count(c.children)));
    count(ed.doc.root.children);
    return k;
  });
  const rows = $derived.by(() => {
    void ed.rev;
    const only = ed.pinFilter;
    const out: Row[] = [];
    // marked only: marked layers with everything in them, plus the groups that lead to them
    const visit = (children: LayerNode[], depth: number, hidden: boolean, locked: boolean, all: boolean) => {
      for (let i = children.length - 1; i >= 0; i--) {
        const n = children[i];
        const lead = only && !all && !n.pinned && holdsPinned(n);
        if (only && !all && !n.pinned && !lead) continue;
        out.push({ node: n, depth, hidden, locked, path: lead });
        if (n.kind === 'group' && (lead || !n.collapsed)) visit(n.children, depth + 1, hidden || !n.visible, locked || n.locked, all || !!n.pinned);
      }
    };
    visit(ed.doc.root.children, 0, false, false, false);
    return out;
  });
  const active = $derived.by(() => {
    void ed.rev;
    return ed.activeNode;
  });
  const isAnim = $derived.by(() => {
    void ed.rev;
    return ed.doc.mode === 'animation';
  });

  let listEl = $state<HTMLElement>();
  let gridEl = $state<HTMLElement>();
  let renaming = $state<string | null>(null);
  let ctx = $state<{ x: number; y: number; id: string } | null>(null);
  let drag = $state<{ ids: string[]; target: string | null; where: 'above' | 'below' | 'into' } | null>(null);

  function rowDown(e: PointerEvent, node: LayerNode) {
    if (e.button !== 0 || renaming === node.id) return;
    const mode = e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'one';
    if (mode !== 'one' || !ed.selectedLayers.has(node.id)) ed.selectLayer(node.id, mode);
    else {
      ed.setActiveLayer(node.id);
    }
    const sx = e.clientX, sy = e.clientY;
    let moving = false;
    const move = (ev: PointerEvent) => {
      if (!moving && Math.abs(ev.clientY - sy) + Math.abs(ev.clientX - sx) > 5) {
        moving = true;
        drag = { ids: [...ed.selectedLayers], target: null, where: 'above' };
      }
      if (!moving || !drag) return;
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-row]');
      if (!el) {
        drag = { ...drag, target: null };
        return;
      }
      const r = el.getBoundingClientRect();
      const f = (ev.clientY - r.top) / r.height;
      const isGroup = el.dataset.group === '1';
      const where = isGroup ? (f < 0.28 ? 'above' : f > 0.72 ? 'below' : 'into') : f < 0.5 ? 'above' : 'below';
      drag = { ...drag, target: el.dataset.row!, where };
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moving && drag?.target) ed.dropLayers(drag.ids, drag.target, drag.where);
      else if (!moving && mode === 'one' && ed.selectedLayers.size > 1) ed.selectLayer(node.id, 'one');
      drag = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** Small preview of a layer, redrawn after each change. */
  function thumb(canvas: HTMLCanvasElement, arg: { node: LayerNode; rev: number }) {
    const draw = ({ node }: { node: LayerNode; rev: number }) => {
      const ctx2 = canvas.getContext('2d');
      const S = canvas.width;
      const src = ed.layerThumb(node, S);
      if (!ctx2 || !src) return;
      const img = ctx2.createImageData(S, S);
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const i = (y * S + x) * 4;
          const light = ((x >> 2) + (y >> 2)) % 2 === 0;
          const a = src.data[i + 3] / 255;
          const bg = light ? 236 : 200;
          img.data[i] = src.data[i] * a + bg * (1 - a);
          img.data[i + 1] = src.data[i + 1] * a + bg * (1 - a);
          img.data[i + 2] = src.data[i + 2] * a + (light ? 240 : 206) * (1 - a);
          img.data[i + 3] = 255;
        }
      ctx2.putImageData(img, 0, 0);
    };
    draw(arg);
    return { update: draw };
  }

  /** Small preview of a layer's mask. */
  function mthumb(canvas: HTMLCanvasElement, arg: { node: LayerNode; rev: number }) {
    const draw = ({ node }: { node: LayerNode; rev: number }) => {
      const ctx2 = canvas.getContext('2d');
      const S = canvas.width;
      const src = ed.maskThumb(node, S);
      if (!ctx2) return;
      if (!src) return ctx2.fillRect(0, 0, S, S);
      ctx2.putImageData(new ImageData(new Uint8ClampedArray(src.data), S, S), 0, 0);
    };
    draw(arg);
    return { update: draw };
  }

  const blendOptions = BLEND_MODES.map((m) => ({ value: m, label: t(`blend.${m}`) }));

  /** Keeps a pop-up menu inside the window. */
  function fit(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth - 4) el.style.left = `${Math.max(4, window.innerWidth - r.width - 4)}px`;
    if (r.bottom > window.innerHeight - 4) el.style.top = `${Math.max(4, window.innerHeight - r.height - 4)}px`;
  }

  function menuAction(fn: () => void) {
    ctx = null;
    fn();
  }
</script>

<svelte:window onpointerdown={(e) => { if (ctx && !(e.target as HTMLElement).closest?.('.lctx')) ctx = null; }} />

<div class="lp" class:vertical role="presentation" onpointerdown={(e) => (ed.focusArea = (e.target as HTMLElement).closest?.('.tl') ? 'timeline' : 'layers')}>
  <div class="bar">
    <button class="ib" title={t('layers.new')} aria-label={t('layers.new')} onclick={() => ed.addLayer()}><Icon id="layer-new" size={18} /></button>
    <button class="ib" title={t('layers.newGroup')} aria-label={t('layers.newGroup')} onclick={() => ed.addGroup()}><Icon id="layer-new-group" size={18} /></button>
    <button class="ib" title={t('light.newTip')} aria-label={t('light.new')} onclick={() => ed.addLightLayer()}><Icon id="layer-light" size={18} /></button>
    <button class="ib" title={t('layers.duplicate')} aria-label={t('layers.duplicate')} onclick={() => ed.duplicateLayer()}><Icon id="layer-duplicate" size={18} /></button>
    <button class="ib" title={t('layers.mergeDown')} aria-label={t('layers.mergeDown')} onclick={() => ed.mergeDown()}><Icon id="layer-merge" size={18} /></button>
    <button class="ib" title={t('mask.addTip')} aria-label={t('mask.add')} onclick={() => (active?.mask ? (ed.maskEdit = !ed.maskEdit) : ed.addMask())}><Icon id="layer-mask" size={18} /></button>
    <button class="ib" title={t('layers.delete')} aria-label={t('layers.delete')} onclick={() => ed.deleteLayer()}><Icon id="layer-delete" size={18} /></button>
    <span class="vsep"></span>
    <button class="ib txt" title={t('layers.up')} aria-label={t('layers.up')} onclick={() => ed.moveLayer(1)}>{t('layers.upShort')}</button>
    <button class="ib txt" title={t('layers.down')} aria-label={t('layers.down')} onclick={() => ed.moveLayer(-1)}>{t('layers.downShort')}</button>
    <span class="vsep"></span>
    {#if active}
      <span class="lbl">{t('layers.blend')}</span>
      <Select label={t('layers.blend')} options={blendOptions} value={active.blendMode as Blend} onchange={(v) => ed.setBlend(v)} />
      {#key active.id + ':' + ed.rev}
        <NumberField label={t('layers.opacity')} unit={t('units.percent')} min={0} max={100} width={58} value={Math.round(active.opacity * 100)} onchange={(v) => ed.setLayerOpacity(active.id, v / 100)} />
      {/key}
    {/if}
    <button
      class="ib pinf"
      class:on={ed.pinFilter}
      title={t('layers.pinFilterTip')}
      aria-label={t('layers.pinFilter')}
      aria-pressed={ed.pinFilter}
      disabled={!pinCount && !ed.pinFilter}
      onclick={() => (ed.pinFilter = !ed.pinFilter)}>
      <Icon id="layer-pin-filter" size={16} />{t('layers.pinFilterShort', { n: pinCount })}
    </button>
    {#if ed.selectedLayers.size > 1}<span class="count">{t('layers.selectedCount', { n: ed.selectedLayers.size })}</span>{/if}
    <span class="sp"></span>
    {#if !layout.l.locked && !satellitePanel}
      <button class="ib txt" title={t(vertical ? 'layers.toHorizontalTip' : 'layers.toVerticalTip')} onclick={flipOrientation}>{t(vertical ? 'layers.toHorizontal' : 'layers.toVertical')}</button>
    {/if}
  </div>

  {#if isAnim && !vertical}
    <Timeline part="bar" />
  {/if}
  <div class="body" class:anim={isAnim} class:grid={isAnim && !vertical}>
  <div class="list" role="tree" aria-label={t('layers.title')} aria-multiselectable="true" bind:this={listEl} onscroll={() => { if (gridEl && listEl && gridEl.scrollTop !== listEl.scrollTop) gridEl.scrollTop = listEl.scrollTop; }}>
    {#if isAnim && !vertical}<div class="lhead">{t('timeline.layersHead')}</div>{/if}
    {#if ed.pinFilter && !rows.length}<p class="empty">{t('layers.pinEmpty')}</p>{/if}
    {#each rows as { node, depth, hidden, locked, path } (node.id)}
      {@const sel = ed.selectedLayers.has(node.id)}
      <div
        class="row"
        class:on={node.id === ed.doc.activeLayerId}
        class:sel
        class:dim={hidden || !node.visible}
        class:drop-above={drag?.target === node.id && drag.where === 'above'}
        class:drop-below={drag?.target === node.id && drag.where === 'below'}
        class:drop-into={drag?.target === node.id && drag.where === 'into'}
        data-row={node.id}
        data-group={node.kind === 'group' ? '1' : '0'}
        role="treeitem"
        tabindex="-1"
        aria-selected={sel}
        aria-expanded={node.kind === 'group' ? !node.collapsed : undefined}
        class:labelled={node.colorLabel > 0}
        class:path
        style:--lc={labelColor(node.colorLabel) || 'transparent'}
        onpointerdown={(e) => rowDown(e, node)}
        ondblclick={() => {
          if (node.kind === 'adjust') ed.dialog = 'adjust';
          else if (node.kind === 'light') ed.lightCardOpen = true;
          else renaming = node.id;
        }}
        oncontextmenu={(e) => {
          e.preventDefault();
          if (!ed.selectedLayers.has(node.id)) ed.selectLayer(node.id);
          ctx = { x: e.clientX, y: e.clientY, id: node.id };
        }}>
        <span class="label"></span>
        <button
          class="ib"
          class:inherited={hidden}
          title={t(node.visible ? 'layers.hide' : 'layers.show') + ' ' + t('layers.soloTip')}
          aria-label={t(node.visible ? 'layers.hide' : 'layers.show')}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={(e) => ed.toggleVisible(node.id, e.altKey)}>
          <Icon id={node.visible ? 'layer-visible' : 'layer-hidden'} size={16} />
        </button>
        <button
          class="ib pin"
          class:off={!node.pinned}
          title={t(node.pinned ? 'layers.unpin' : 'layers.pin')}
          aria-label={t(node.pinned ? 'layers.unpin' : 'layers.pin')}
          aria-pressed={!!node.pinned}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => ed.togglePinned(node.id)}>
          <Icon id={node.pinned ? 'layer-pinned' : 'layer-pin'} size={15} />
        </button>
        <button
          class="ib"
          class:off={!node.locked && !locked}
          class:inherited={locked && !node.locked}
          title={t(node.locked ? 'layers.unlock' : locked ? 'layers.lockedByGroup' : 'layers.lock')}
          aria-label={t(node.locked ? 'layers.unlock' : 'layers.lock')}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => ed.toggleLock(node.id)}>
          <Icon id={node.locked || locked ? 'layer-lock' : 'layer-unlock'} size={16} />
        </button>
        <span class="indent" style:width="{depth * 14}px"></span>
        {#if node.clip}<span class="clipmark" title={t('layers.clipped')}><Icon id="layer-clip" size={14} /></span>{/if}
        {#if node.kind === 'adjust'}
          <button class="ib adj" title={t('adjust.edit')} aria-label={t('adjust.edit')} onpointerdown={(e) => e.stopPropagation()} onclick={() => { ed.setActiveLayer(node.id); ed.dialog = 'adjust'; }}>
            <Icon id="layer-adjust" size={18} />
          </button>
        {:else if node.kind === 'light'}
          <button class="ib adj" title={t('light.edit')} aria-label={t('light.edit')} onpointerdown={(e) => e.stopPropagation()} onclick={() => { ed.setActiveLayer(node.id); ed.lightCardOpen = true; }}>
            <Icon id="layer-light" size={18} />
          </button>
        {:else if node.kind === 'group'}
          <button class="ib" title={t(node.collapsed ? 'layers.expand' : 'layers.collapse')} aria-label={t(node.collapsed ? 'layers.expand' : 'layers.collapse')} onpointerdown={(e) => e.stopPropagation()} onclick={() => ed.toggleCollapsed(node.id)}>
            <Icon id={node.collapsed ? 'layer-group-closed' : 'layer-group-open'} size={16} />
          </button>
        {:else}
          <canvas
            class="thumb"
            class:editing={node.mask && node.id === ed.doc.activeLayerId && !ed.maskEdit}
            width="40"
            height="40"
            title={t('layers.thumbTip')}
            use:thumb={{ node, rev: ed.histRev }}
            onpointerdown={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.stopPropagation();
                ed.selectLayerPixels(node.id);
              } else if (node.mask) {
                ed.setActiveLayer(node.id);
                ed.maskEdit = ed.maskView = false;
              }
            }}></canvas>
        {/if}
        {#if node.mask}
          <canvas
            class="thumb mthumb"
            class:editing={node.id === ed.doc.activeLayerId && ed.maskEdit}
            class:off={!node.mask.enabled}
            width="40"
            height="40"
            title={t('mask.thumbTip')}
            use:mthumb={{ node, rev: ed.histRev }}
            onpointerdown={(e) => {
              e.stopPropagation();
              if (e.button !== 0) return;
              ed.setActiveLayer(node.id);
              if (e.shiftKey) ed.toggleMask();
              else if (e.altKey) {
                ed.maskEdit = true;
                ed.maskView = !ed.maskView;
                ed.requestRender();
              } else ed.maskEdit = true;
            }}></canvas>
        {/if}
        {#if renaming === node.id}
          <TextField
            width={0}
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
        {#if node.blendMode !== 'normal'}<span class="tag">{t(`blend.${node.blendMode}`)}</span>{/if}
        <span class="op" class:full={node.opacity >= 1}>{Math.round(node.opacity * 100)}%</span>
      </div>
    {/each}
  </div>
  {#if isAnim && !vertical}
    <Timeline part="grid" rows={rows.map((r) => r.node)} bind:gridEl onvscroll={(top) => { if (listEl && listEl.scrollTop !== top) listEl.scrollTop = top; }} />
  {:else if isAnim}
    <Timeline />
  {/if}
  </div>
</div>

{#if ctx}
  {@const n = rows.find((r) => r.node.id === ctx?.id)?.node}
  <div class="lctx" role="menu" use:fit style:left="{ctx.x}px" style:top="{ctx.y}px">
    <button role="menuitem" onclick={() => menuAction(() => (renaming = ctx!.id))}>{t('layers.renameMenu')}</button>
    <button role="menuitem" onclick={() => menuAction(() => ed.duplicateLayer())}>{t('layers.duplicate')}</button>
    <button role="menuitem" onclick={() => menuAction(() => ed.groupSelected())}>{t('layers.groupSelected')}</button>
    {#if n?.kind === 'group'}<button role="menuitem" onclick={() => menuAction(() => ed.ungroup())}>{t('layers.ungroup')}</button>{/if}
    {#if n?.kind === 'adjust'}<button role="menuitem" onclick={() => menuAction(() => (ed.dialog = 'adjust'))}>{t('adjust.edit')}</button>{/if}
    {#if n?.kind === 'light'}<button role="menuitem" onclick={() => menuAction(() => (ed.lightCardOpen = true))}>{t('light.edit')}</button>{/if}
    {#if n?.kind !== 'light'}<button role="menuitem" onclick={() => menuAction(() => ed.toggleClip())}>{t(n?.clip ? 'layers.unclip' : 'layers.clip')}</button>{/if}
    <hr />
    {#if n?.mask}
      <button role="menuitem" onclick={() => menuAction(() => (ed.maskEdit = !ed.maskEdit))}>{t(ed.maskEdit ? 'mask.editPixels' : 'mask.edit')}</button>
      <button role="menuitem" onclick={() => menuAction(() => ed.toggleMask())}>{t(n.mask.enabled ? 'mask.disable' : 'mask.enable')}</button>
      <button role="menuitem" onclick={() => menuAction(() => ed.invertMask())}>{t('mask.invert')}</button>
      {#if n.kind === 'pixel'}<button role="menuitem" onclick={() => menuAction(() => ed.applyMask())}>{t('mask.apply')}</button>{/if}
      <button role="menuitem" onclick={() => menuAction(() => ed.deleteMask())}>{t('mask.delete')}</button>
    {:else}
      <button role="menuitem" onclick={() => menuAction(() => ed.addMask('reveal'))}>{t('mask.addReveal')}</button>
      <button role="menuitem" onclick={() => menuAction(() => ed.addMask('hide'))}>{t('mask.addHide')}</button>
      {#if ed.doc.selection}<button role="menuitem" onclick={() => menuAction(() => ed.addMask('selection'))}>{t('mask.addSelection')}</button>{/if}
    {/if}
    <hr />
    <button role="menuitem" onclick={() => menuAction(() => ed.mergeDown())}>{t('layers.mergeDown')}</button>
    <button role="menuitem" onclick={() => { const id = ctx!.id; menuAction(() => ed.selectLayerPixels(id)); }}>{t('layers.selectPixels')}</button>
    <div class="labels">
      <span>{t('layers.colorLabel')}</span>
      <div class="lgrid">
        <button class="lc none" title={t('labels.none')} aria-label={t('labels.none')} onclick={() => { const id = ctx!.id; menuAction(() => ed.setColorLabel(id, 0)); }}></button>
        {#each settings.v.labelColors as c, i (i)}
          <button class="lc" style:--c={c} title={t('labels.n', { n: i + 1 })} aria-label={t('labels.n', { n: i + 1 })} onclick={() => { const id = ctx!.id; menuAction(() => ed.setColorLabel(id, i + 1)); }}></button>
        {/each}
      </div>
      <button class="editlabels" onclick={() => menuAction(() => (ed.dialog = 'labels'))}>{t('labels.edit')}</button>
    </div>
    <hr />
    <button role="menuitem" class="danger" onclick={() => menuAction(() => ed.deleteLayer())}>{t('layers.delete')}</button>
  </div>
{/if}

<style>
  .lp {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
  }
  .bar {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px 6px;
    border-bottom: 1px solid var(--ui-border);
    flex-wrap: wrap;
  }
  .vsep {
    width: 1px;
    height: 18px;
    margin: 0 5px;
    background: var(--ui-border);
  }
  .lbl {
    color: var(--ui-text-dim);
    margin: 0 4px 0 2px;
  }
  .bar :global(.nf) {
    margin-left: 10px;
  }
  .count {
    margin-left: 10px;
    color: var(--ui-text-dim);
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .list {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
    padding: 2px 0 8px;
  }
  /* animation, panel along the bottom: layers on the left, frames on the right */
  .lp:not(.vertical) .body.anim {
    flex-direction: row;
  }
  .lp:not(.vertical) .body.anim .list {
    flex: 0 0 auto;
    width: clamp(220px, 32%, 420px);
    border-right: 1px solid var(--ui-border);
    padding-top: 0;
    scrollbar-width: none;
  }
  .lp:not(.vertical) .body.anim .list::-webkit-scrollbar {
    display: none;
  }
  .body.grid {
    --tl-head: 38px;
  }
  .lhead {
    position: sticky;
    top: 0;
    z-index: 2;
    height: var(--tl-head);
    margin-bottom: 2px;
    display: flex;
    align-items: flex-end;
    padding: 0 10px 4px;
    font-size: 11px;
    color: var(--ui-text-dim);
    background: var(--ui-panel);
    border-bottom: 1px solid var(--ui-border);
  }
  .lp:not(.vertical) .body.anim :global(.tl) {
    flex: 1;
    min-width: 0;
    border-top: 0;
  }
  .lp.vertical .body.anim .list {
    min-height: 96px;
  }
  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    height: calc(var(--ui-row-h) + 4px);
    padding: 0 8px 0 6px;
    cursor: pointer;
  }
  .row.labelled {
    background: color-mix(in srgb, var(--lc) 24%, transparent);
  }
  .row:hover {
    background: color-mix(in srgb, var(--ui-text) 6%, transparent);
  }
  .row.labelled:hover {
    background: color-mix(in srgb, var(--lc) 32%, transparent);
  }
  /* every selected row is marked, not only the active one */
  .row.sel {
    background: color-mix(in srgb, var(--ui-accent) 18%, transparent);
    box-shadow: inset 3px 0 0 color-mix(in srgb, var(--ui-accent) 70%, transparent);
  }
  .row.sel:hover {
    background: color-mix(in srgb, var(--ui-accent) 24%, transparent);
  }
  .row.sel.labelled {
    background: color-mix(in srgb, var(--lc) 24%, color-mix(in srgb, var(--ui-accent) 22%, transparent));
  }
  .row.on {
    box-shadow: inset 3px 0 0 var(--ui-accent);
    outline: 1px solid color-mix(in srgb, var(--ui-text) 22%, transparent);
    outline-offset: -1px;
  }
  .row.on:not(.labelled) {
    background: color-mix(in srgb, var(--ui-text) 9%, transparent);
  }
  .row.on.sel:not(.labelled) {
    background: color-mix(in srgb, var(--ui-accent) 28%, transparent);
  }
  .row.dim .name,
  .row.dim .thumb {
    opacity: 0.45;
  }
  .row.drop-above::before,
  .row.drop-below::after {
    content: '';
    position: absolute;
    left: 6px;
    right: 6px;
    height: 2px;
    background: var(--ui-accent);
    z-index: 2;
  }
  .row.drop-above::before {
    top: -1px;
  }
  .row.drop-below::after {
    bottom: -1px;
  }
  .row.drop-into {
    outline: 2px solid var(--ui-accent);
    outline-offset: -2px;
  }
  .label {
    width: 3px;
    align-self: stretch;
    margin: 3px 3px 3px 0;
    border-radius: 2px;
    background: var(--lc);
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
  .ib.off {
    opacity: 0.35;
  }
  .ib.pin:not(.off) {
    color: var(--ui-accent);
  }
  .ib.pinf {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 6px;
    width: auto;
    font-size: 12px;
  }
  .ib.pinf.on {
    color: var(--ui-accent);
    background: color-mix(in srgb, var(--ui-accent) 18%, transparent);
  }
  .ib.pinf:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .row.path {
    opacity: 0.6;
  }
  .empty {
    margin: 10px 12px;
    color: var(--ui-text-dim);
    font-size: 12px;
  }
  .ib.inherited {
    color: var(--ui-text-dim);
  }
  .ib.txt {
    padding: 0 6px;
  }
  .indent {
    flex: none;
  }
  .thumb {
    width: 20px;
    height: 20px;
    flex: none;
    margin: 0 4px 0 1px;
    border: 1px solid var(--ui-border);
    image-rendering: pixelated;
  }
  .thumb.editing {
    outline: 2px solid var(--ui-accent);
    outline-offset: 0;
  }
  .mthumb {
    margin-left: 0;
  }
  .mthumb.off {
    opacity: 0.45;
    background: repeating-linear-gradient(45deg, transparent 0 3px, #c33 3px 4px);
  }
  .clipmark {
    display: grid;
    place-items: center;
    width: 14px;
    color: var(--ui-text-dim);
    flex: none;
  }
  .ib.adj {
    width: 40px;
    height: 28px;
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-left: 2px;
  }
  .row :global(.tf) {
    flex: 1;
  }
  .tag {
    flex: none;
    font-size: 0.86em;
    color: var(--ui-text-dim);
    padding: 0 4px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
  }
  .op {
    flex: none;
    width: 38px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--ui-text);
  }
  .op.full {
    color: var(--ui-text-dim);
  }
  .lctx {
    position: fixed;
    z-index: 60;
    min-width: 200px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
  }
  .lctx > button {
    display: block;
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .lctx > button:hover {
    background: var(--ui-selection);
  }
  .lctx .danger {
    color: var(--ui-danger);
  }
  .labels {
    padding: 4px 8px;
  }
  .labels span {
    color: var(--ui-text-dim);
    display: block;
    margin-bottom: 4px;
  }
  .lgrid {
    display: grid;
    grid-template-columns: repeat(9, 18px);
    gap: 3px;
  }
  .editlabels {
    margin-top: 6px;
    height: 24px;
    width: 100%;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .sp {
    flex: 1;
  }
  .lc {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--c);
    cursor: pointer;
  }
  .lc.none {
    background: linear-gradient(135deg, transparent 45%, var(--ui-danger) 45% 55%, transparent 55%);
  }
  hr {
    border: 0;
    border-top: 1px solid var(--ui-border);
    margin: 4px 2px;
  }
</style>
