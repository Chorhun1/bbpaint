<script lang="ts">
  // Options of the tool on one mouse button (left = blue head, right = orange head).
  // Every tool keeps separate settings for each button.
  import { t } from '../../i18n';
  import NumberField from '../../ui/NumberField.svelte';
  import Seg from '../../ui/Seg.svelte';
  import Check from '../../ui/Check.svelte';
  import Icon from '../../ui/Icon.svelte';
  import { editor as ed, toolDef, type ReplaceScope, type ShapeFill, type ShapeKind, type Side } from '../state.svelte';
  import type { BrushShape } from '../../tools/painter';
  import type { SelMode } from '../../model/selection';
  import { toolIcon } from '../toolIcons';

  let { side }: { side: Side } = $props();

  const tool = $derived(ed.toolFor(side));
  const def = $derived(toolDef(tool));
  const o = $derived(ed.opts(side));
  const brush = $derived(ed.brushFor(side));
  const set = (p: Parameters<typeof ed.setOpts>[1]) => ed.setOpts(side, p);
  const LW = 58;

  const shapeKinds: { value: ShapeKind; label: string; icon: string }[] = [
    { value: 'line', label: t('shape.line'), icon: 'tool-shape-line' },
    { value: 'rect', label: t('shape.rect'), icon: 'tool-shape-rect' },
    { value: 'ellipse', label: t('shape.ellipse'), icon: 'tool-shape-ellipse' },
    { value: 'polygon', label: t('shape.polygon'), icon: 'tool-shape-polygon' },
    { value: 'star', label: t('shape.star'), icon: 'tool-shape-star' }
  ];
  const fills: { value: ShapeFill; label: string }[] = [
    { value: 'outline', label: t('shape.outline') },
    { value: 'fill', label: t('shape.fill') },
    { value: 'both', label: t('shape.both') }
  ];
  const brushShapes: { value: BrushShape; label: string }[] = [
    { value: 'square', label: t('brush.square') },
    { value: 'circle', label: t('brush.circle') }
  ];
  const selModes: { value: SelMode; label: string }[] = [
    { value: 'replace', label: t('select.modeReplace') },
    { value: 'add', label: t('select.modeAdd') },
    { value: 'subtract', label: t('select.modeSubtract') },
    { value: 'intersect', label: t('select.modeIntersect') }
  ];
  const scopes: { value: ReplaceScope; label: string }[] = [
    { value: 'layer', label: t('bucket.scopeLayer') },
    { value: 'selected', label: t('bucket.scopeSelected') },
    { value: 'all', label: t('bucket.scopeAll') }
  ];
</script>

<div class="top">
  <span class="ic {side}"><Icon id={toolIcon(tool, side)} size={18} /></span>
  <b>{t(`tools.${tool}`)}</b>
  {#if def.key}<span class="key">{side === 'right' ? t('tools.keyRight', { key: def.key }) : def.key}</span>{/if}
</div>

<div class="form">
  {#if !def.ready}
    <p class="hint">{t('tools.notReadyHint')}</p>
  {:else if tool === 'brush' || tool === 'eraser'}
    <div class="row"><span class="lbl" style:width="{LW}px">{t('brush.shape')}</span><Seg label={t('brush.preset')} options={brushShapes} value={brush.shape} onchange={(v) => ed.setBrush(side, { shape: v })} /></div>
    <div class="row"><NumberField label={t('brush.size')} labelWidth={LW} unit={t('units.px')} min={1} max={64} width={0} value={brush.size} onchange={(v) => ed.setBrush(side, { size: v })} /></div>
    <div class="row"><NumberField label={t('brush.hardness')} labelWidth={LW} unit={t('units.percent')} min={0} max={100} width={0} value={Math.round(brush.hardness * 100)} onchange={(v) => ed.setBrush(side, { hardness: v / 100 })} /></div>
    <p class="hint">{t(side === 'left' ? 'brush.hintLeft' : 'brush.hintRight')}</p>
  {:else if tool === 'bucket'}
    <div class="row"><NumberField label={t('bucket.tolerance')} labelWidth={LW} min={0} max={255} width={0} value={o.fillTolerance} onchange={(v) => set({ fillTolerance: v })} /></div>
    <div class="row"><span class="lbl" style:width="{LW}px"></span><Check label={t('bucket.contiguous')} checked={o.fillContiguous} onchange={(v) => set({ fillContiguous: v })} /></div>
    <div class="row"><span class="lbl" style:width="{LW}px">{t('bucket.scope')}</span><Seg label={t('bucket.scope')} options={scopes} value={o.replaceScope} onchange={(v) => set({ replaceScope: v })} /></div>
    <p class="hint">{t('bucket.hint')}</p>
  {:else if tool === 'shape'}
    <div class="row"><span class="lbl" style:width="{LW}px">{t('shape.kind')}</span><Seg label={t('shape.kind')} options={shapeKinds} value={o.shapeKind} onchange={(v) => set({ shapeKind: v })} /></div>
    {#if o.shapeKind !== 'line'}
      <div class="row"><span class="lbl" style:width="{LW}px">{t('shape.fillMode')}</span><Seg label={t('shape.fillMode')} options={fills} value={o.shapeFill} onchange={(v) => set({ shapeFill: v })} /></div>
    {/if}
    {#if o.shapeKind === 'polygon'}
      <div class="row"><NumberField label={t('shape.sides')} labelWidth={LW} min={3} max={12} width={0} value={o.polygonSides} onchange={(v) => set({ polygonSides: v })} /></div>
    {:else if o.shapeKind === 'star'}
      <div class="row"><NumberField label={t('shape.points')} labelWidth={LW} min={4} max={12} width={0} value={o.starPoints} onchange={(v) => set({ starPoints: v })} /></div>
      <div class="row"><NumberField label={t('shape.inner')} labelWidth={LW} unit={t('units.percent')} min={10} max={90} width={0} value={o.starInner} onchange={(v) => set({ starInner: v })} /></div>
    {/if}
    <div class="row"><NumberField label={t('shape.thickness')} labelWidth={LW} unit={t('units.px')} min={1} max={64} width={0} value={brush.size} onchange={(v) => ed.setBrush(side, { size: v })} /></div>
    <p class="hint">{t('shape.hint')}</p>
  {:else if tool === 'eyedropper'}
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('eyedropper.source')}</span>
      <Seg
        label={t('eyedropper.source')}
        options={[
          { value: 'composite', label: t('eyedropper.composite') },
          { value: 'layer', label: t('eyedropper.layer') }
        ]}
        value={o.eyedropperSource}
        onchange={(v) => set({ eyedropperSource: v as 'composite' | 'layer' })} />
    </div>
    <p class="hint">{t('eyedropper.hint')}</p>
  {:else if tool === 'select' || tool === 'lasso' || tool === 'wand'}
    {#if tool === 'select'}
      <div class="row">
        <span class="lbl" style:width="{LW}px">{t('select.shape')}</span>
        <Seg
          label={t('select.shape')}
          options={[
            { value: 'rect', label: t('select.rect'), icon: 'tool-select-rect' },
            { value: 'ellipse', label: t('select.ellipse'), icon: 'tool-select-ellipse' }
          ]}
          value={o.selectShape}
          onchange={(v) => set({ selectShape: v as 'rect' | 'ellipse' })} />
      </div>
    {:else if tool === 'lasso'}
      <div class="row">
        <span class="lbl" style:width="{LW}px">{t('select.lassoMode')}</span>
        <Seg
          label={t('select.lassoMode')}
          options={[
            { value: 'free', label: t('select.lassoFree') },
            { value: 'polygon', label: t('select.lassoPolygon') }
          ]}
          value={o.lassoMode}
          onchange={(v) => set({ lassoMode: v as 'free' | 'polygon' })} />
      </div>
    {:else}
      <div class="row"><NumberField label={t('bucket.tolerance')} labelWidth={LW} min={0} max={255} width={0} value={o.wandTolerance} onchange={(v) => set({ wandTolerance: v })} /></div>
      <div class="row">
        <span class="lbl" style:width="{LW}px">{t('select.range')}</span>
        <Seg
          label={t('select.range')}
          options={[
            { value: 'c', label: t('select.contiguous'), icon: 'tool-wand-contiguous' },
            { value: 'g', label: t('select.global'), icon: 'tool-wand-global' }
          ]}
          value={o.wandContiguous ? 'c' : 'g'}
          onchange={(v) => set({ wandContiguous: v === 'c' })} />
      </div>
      <div class="row">
        <span class="lbl" style:width="{LW}px">{t('eyedropper.source')}</span>
        <Seg
          label={t('eyedropper.source')}
          options={[
            { value: 'layer', label: t('eyedropper.layer') },
            { value: 'composite', label: t('eyedropper.composite') }
          ]}
          value={o.wandSource}
          onchange={(v) => set({ wandSource: v as 'layer' | 'composite' })} />
      </div>
    {/if}
    <div class="row"><span class="lbl">{t('select.mode')}</span></div>
    <div class="full"><Seg label={t('select.mode')} options={selModes} value={o.selMode} onchange={(v) => set({ selMode: v })} /></div>
    <p class="hint">{t(tool === 'lasso' && o.lassoMode === 'polygon' ? 'select.hintPolygon' : 'select.hint')}</p>
  {:else if tool === 'move'}
    <p class="hint">{t('move.hint')}</p>
  {:else if tool === 'hand'}
    <p class="hint">{t('hand.hint')}</p>
  {/if}
</div>

<style>
  .top {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px var(--ui-gap) 4px;
  }
  .ic {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 4px;
    background: var(--ui-input-bg);
  }
  .ic.left {
    box-shadow: inset 3px 0 0 var(--ui-tool-left);
  }
  .ic.right {
    box-shadow: inset -3px 0 0 var(--ui-tool-right);
  }
  .key {
    margin-left: auto;
    color: var(--ui-text-dim);
    font-size: 0.92em;
    padding: 0 5px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 2px var(--ui-gap) var(--ui-gap);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .full :global(.seg) {
    display: flex;
    width: 100%;
  }
  .full :global(.seg button) {
    flex: 1;
    padding: 0 2px;
  }
  .row :global(.nf) {
    flex: 1;
    min-width: 0;
  }
  .lbl {
    flex: none;
    color: var(--ui-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hint {
    margin: 4px 0 0;
    color: var(--ui-text-dim);
    line-height: 1.45;
    white-space: pre-line;
  }
</style>
