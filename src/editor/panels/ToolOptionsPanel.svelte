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
  import { keysOf } from '../commands';
  import { settings } from '../settings.svelte';
  import { BRUSH_PRESETS } from '../../tools/brushPresets';
  import Select from '../../ui/Select.svelte';
  import TextOptions from './TextOptions.svelte';

  let { side }: { side: Side } = $props();

  const tool = $derived(ed.toolFor(side));
  const def = $derived(toolDef(tool));
  const o = $derived(ed.opts(side));
  const brush = $derived(ed.brushFor(side));
  const set = (p: Parameters<typeof ed.setOpts>[1]) => ed.setOpts(side, p);
  const LW = 46;
  /** The tool's usage notes, shown only as a tooltip on the header. */
  /** The tool's shortcut as set now (a key preset or the user's own keys), not the built-in default. */
  const toolKey = $derived(keysOf(`tool.${tool}`)[0] ?? '');
  const tip = $derived.by(() => {
    if (!def.ready) return t('tools.notReadyHint');
    if (tool === 'brush' || tool === 'eraser') return t(side === 'left' ? 'brush.hintLeft' : 'brush.hintRight');
    if (tool === 'select' || tool === 'wand') return t('select.hint');
    if (tool === 'lasso') return t(o.lassoMode === 'polygon' ? 'select.hintPolygon' : 'select.hint');
    const keys: Partial<Record<string, string>> = { shading: 'shading.hint', gradient: 'gradient.hint', text: 'text.hint', pointer: 'pointer.hint', bucket: 'bucket.hint', shape: 'shape.hint', eyedropper: 'eyedropper.hint', move: 'move.hint', hand: 'hand.hint' };
    return keys[tool] ? t(keys[tool]!) : '';
  });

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
  const brushShapes = $derived<{ value: BrushShape; label: string }[]>([
    { value: 'square', label: t('brush.square') },
    { value: 'circle', label: t('brush.circle') },
    ...(settings.v.customBrushes.length ? [{ value: 'custom' as BrushShape, label: t('brushes.custom') }] : [])
  ]);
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

<div class="top {side}" title={tip}>
  <span class="side">{t(side === 'left' ? 'panels.toolLeft' : 'panels.toolRight')}</span>
  <span class="ic"><Icon id={toolIcon(tool, side)} size={18} /></span>
  <b>{t(`tools.${tool}`)}</b>
  {#if toolKey && (side === 'left' || !toolKey.includes('+'))}<span class="key">{side === 'right' ? t('tools.keyRight', { key: toolKey }) : toolKey}</span>{/if}
</div>

<div class="form">
  {#if !def.ready}
    <span class="dim">{t('tools.notReadySuffix')}</span>
  {:else if tool === 'shading'}
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('shading.dir')}</span>
      <Seg label={t('shading.dir')} options={[{ value: 'next', label: t('shading.next') }, { value: 'prev', label: t('shading.prev') }]} value={o.shadeDir} onchange={(v) => set({ shadeDir: v as 'next' | 'prev' })} />
    </div>
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('shading.mode')}</span>
      <Seg
        label={t('shading.mode')}
        options={[
          { value: 'auto', label: t('shading.m_auto') },
          { value: 'light', label: t('shading.m_light') },
          { value: 'palette', label: t('shading.m_palette') }
        ]}
        value={o.shadeMode ?? 'auto'}
        onchange={(v) => set({ shadeMode: v as 'auto' | 'palette' | 'light' })} />
    </div>
    {#if (o.shadeMode ?? 'auto') !== 'palette'}
      <div class="row"><NumberField label={t('shading.step')} labelWidth={LW} unit="%" min={1} max={40} width={0} value={o.shadeStep ?? 8} onchange={(v) => set({ shadeStep: v })} /></div>
      <div class="row"><NumberField label={t('shading.hue')} labelWidth={LW} unit="°" min={0} max={60} width={0} value={o.shadeHue ?? 8} onchange={(v) => set({ shadeHue: v })} /></div>
    {/if}
    <div class="row"><NumberField label={t('brush.size')} labelWidth={LW} unit={t('units.px')} min={1} max={64} width={0} value={brush.size} onchange={(v) => ed.setBrush(side, { size: v })} /></div>
  {:else if tool === 'gradient'}
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('gradient.type')}</span>
      <Seg label={t('gradient.type')} options={[{ value: 'linear', label: t('gradient.linear') }, { value: 'radial', label: t('gradient.radial') }]} value={o.gradType} onchange={(v) => set({ gradType: v as 'linear' | 'radial' })} />
    </div>
    <div class="row"><NumberField label={t('gradient.steps')} labelWidth={LW} min={0} max={32} width={0} value={o.gradSteps} onchange={(v) => set({ gradSteps: v })} /></div>
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('gradient.dither')}</span>
      <Select label={t('gradient.dither')} options={(['none', 'bayer2', 'bayer4', 'bayer8', 'checker', 'hlines', 'vlines', 'diag', 'cluster', 'noise'] as const).map((d) => ({ value: d, label: t(`gradient.d_${d}`) }))} value={o.gradDither} onchange={(v) => set({ gradDither: v })} />
    </div>
  {:else if tool === 'text'}
    <TextOptions />
  {:else if tool === 'brush' || tool === 'eraser'}
    <div class="row"><span class="lbl" style:width="{LW}px">{t('brush.shape')}</span><Seg label={t('brush.preset')} options={brushShapes} value={brush.shape} onchange={(v) => ed.setBrush(side, { shape: v, customId: v === 'custom' ? (brush.customId ?? settings.v.customBrushes[0]?.id) : brush.customId })} /></div>
    {#if brush.shape === 'custom'}
      <div class="row">
        <span class="lbl" style:width="{LW}px"></span>
        <Select label={t('brushes.title')} options={[...settings.v.customBrushes.map((b) => ({ value: b.id, label: b.name })), ...BRUSH_PRESETS.map((pr) => ({ value: pr.id, label: t(`brushes.p_${pr.key}`) }))]} value={brush.customId ?? ''} onchange={(v) => ed.setBrush(side, { customId: v })} />
      </div>
      {#if tool === 'brush'}<div class="row"><span class="lbl" style:width="{LW}px"></span><Check label={t('brushes.keepColors')} checked={!!brush.keepColors} onchange={(v) => ed.setBrush(side, { keepColors: v })} /></div>{/if}
    {/if}
    <div class="row">
      <NumberField label={t('brush.size')} labelWidth={LW} unit={t('units.px')} min={1} max={64} width={0} value={brush.size} onchange={(v) => ed.setBrush(side, { size: v })} />
      <button
        class="link"
        class:on={settings.v.linkBrushSize}
        aria-pressed={settings.v.linkBrushSize}
        title={t(settings.v.linkBrushSize ? 'brush.linkOn' : 'brush.linkOff')}
        aria-label={t('brush.link')}
        onclick={() => {
          const on = !settings.v.linkBrushSize;
          settings.set({ linkBrushSize: on });
          if (on) ed.setBrush(side, { size: brush.size });
        }}><Icon id={settings.v.linkBrushSize ? 'link-ratio' : 'link-ratio-off'} size={16} /></button>
    </div>
    <div class="row"><NumberField label={t('brush.hardness')} labelWidth={LW} unit={t('units.percent')} min={0} max={100} width={0} value={Math.round(brush.hardness * 100)} onchange={(v) => ed.setBrush(side, { hardness: v / 100 })} /></div>
    <div class="row" title={t('brush.shiftLiveTip')}>
      <span class="lbl" style:width="{LW}px">{t('brush.shiftLive')}</span>
      <Seg label={t('brush.shiftLive')} options={[{ value: 'on', label: t('common.enable') }, { value: 'off', label: t('common.disable') }]} value={settings.v.shiftLineLive ? 'on' : 'off'} onchange={(v) => settings.set({ shiftLineLive: v === 'on' })} />
    </div>
  {:else if tool === 'bucket'}
    <div class="row"><NumberField label={t('bucket.tolerance')} labelWidth={LW} min={0} max={255} width={0} value={o.fillTolerance} onchange={(v) => set({ fillTolerance: v })} /></div>
    <div class="row"><span class="lbl" style:width="{LW}px"></span><Check label={t('bucket.contiguous')} checked={o.fillContiguous} onchange={(v) => set({ fillContiguous: v })} /></div>
    <div class="row" title={t('bucket.dragTip')}>
      <span class="lbl" style:width="{LW}px">{t('bucket.drag')}</span>
      <Seg label={t('bucket.drag')} options={[{ value: 'any', label: t('bucket.dragAny') }, { value: 'same', label: t('bucket.dragSame') }]} value={o.fillDrag ?? 'any'} onchange={(v) => set({ fillDrag: v as 'any' | 'same' })} />
    </div>
    <div class="row"><span class="lbl" style:width="{LW}px">{t('bucket.scope')}</span><Seg label={t('bucket.scope')} options={scopes} value={o.replaceScope} onchange={(v) => set({ replaceScope: v })} /></div>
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
  {/if}
</div>

<style>
  .top {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 var(--ui-gap);
    border-bottom: 1px solid var(--ui-border);
    white-space: nowrap;
    overflow: hidden;
    cursor: help;
  }
  .top.left {
    background: color-mix(in srgb, var(--ui-tool-left) 22%, var(--ui-panel-head));
    box-shadow: inset 0 2px 0 var(--ui-tool-left);
  }
  .top.right {
    background: color-mix(in srgb, var(--ui-tool-right) 22%, var(--ui-panel-head));
    box-shadow: inset 0 2px 0 var(--ui-tool-right);
  }
  .side {
    color: var(--ui-text-dim);
    font-size: 0.92em;
  }
  .ic {
    display: grid;
    place-items: center;
  }
  b {
    overflow: hidden;
    text-overflow: ellipsis;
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
    padding: 6px var(--ui-gap) var(--ui-gap);
  }
  .link {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--ui-control-h);
    height: var(--ui-control-h);
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .link:hover {
    border-color: var(--ui-text-dim);
  }
  .link.on {
    border-color: var(--ui-accent);
    color: var(--ui-accent);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
  }
  .row > :global(*) {
    min-width: 0;
  }
  .form {
    min-width: 0;
    overflow: hidden;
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
  .dim {
    color: var(--ui-text-dim);
  }
  .lbl {
    flex: 0 1 auto;
    color: var(--ui-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
