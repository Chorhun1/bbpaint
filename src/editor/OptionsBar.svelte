<script lang="ts">
  // Options for the left-button tool, plus the shared drawing toggles on the right end.
  import { t } from '../i18n';
  import NumberField from '../ui/NumberField.svelte';
  import Seg from '../ui/Seg.svelte';
  import Toggle from '../ui/Toggle.svelte';
  import Icon from '../ui/Icon.svelte';
  import { editor as ed, toolDef, type ShapeFill, type ShapeKind } from './editor.svelte';
  import type { BrushShape } from '../tools/painter';
  import { anyMirror, centerAxes } from '../tools/mirror';

  const tool = $derived(ed.leftTool);
  const def = $derived(toolDef(tool));
  let mirrorMenu = $state(false);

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

  function toggleMirror(key: 'vertical' | 'horizontal' | 'diagDown' | 'diagUp') {
    ed.mirror = { ...ed.mirror, [key]: !ed.mirror[key] };
  }
  function axesToCanvas() {
    const m = { ...ed.mirror };
    centerAxes(m, ed.doc.width, ed.doc.height);
    ed.mirror = m;
    mirrorMenu = false;
  }
  function axesToView() {
    const d = ed.toDoc(ed.stageSize.w / 2, ed.stageSize.h / 2);
    ed.mirror = {
      ...ed.mirror,
      ax2: Math.max(0, Math.min(ed.doc.width * 2, Math.round(d.fx * 2))),
      ay2: Math.max(0, Math.min(ed.doc.height * 2, Math.round(d.fy * 2)))
    };
    mirrorMenu = false;
  }
</script>

<svelte:window onpointerdown={(e) => { if (!(e.target as HTMLElement).closest?.('.mirror-menu-wrap')) mirrorMenu = false; }} />

<div class="opts">
  <span class="name">{t(`tools.${tool}`)}</span>

  {#if !def.ready}
    <span class="hint">{t('tools.notReadyHint')}</span>
  {:else if tool === 'brush' || tool === 'eraser'}
    <Seg label={t('brush.preset')} options={brushShapes} value={ed.leftBrush.shape} onchange={(v) => ed.setBrush('left', { shape: v })} />
    <NumberField label={t('brush.size')} unit={t('units.px')} min={1} max={64} width={58} value={ed.leftBrush.size} onchange={(v) => ed.setBrush('left', { size: v })} />
    <NumberField label={t('brush.hardness')} unit={t('units.percent')} min={0} max={100} width={62} value={Math.round(ed.leftBrush.hardness * 100)} onchange={(v) => ed.setBrush('left', { hardness: v / 100 })} />
    <span class="hint">{t('brush.hint')}</span>
  {:else if tool === 'bucket'}
    <NumberField label={t('bucket.tolerance')} min={0} max={255} width={56} bind:value={ed.fillTolerance} />
    <span class="hint">{t('bucket.hint')}</span>
  {:else if tool === 'shape'}
    <Seg label={t('shape.kind')} options={shapeKinds} value={ed.shapeKind} onchange={(v) => (ed.shapeKind = v)} />
    {#if ed.shapeKind !== 'line'}
      <Seg label={t('shape.fillMode')} options={fills} value={ed.shapeFill} onchange={(v) => (ed.shapeFill = v)} />
    {/if}
    {#if ed.shapeKind === 'polygon'}
      <NumberField label={t('shape.sides')} min={3} max={12} width={48} bind:value={ed.polygonSides} />
    {:else if ed.shapeKind === 'star'}
      <NumberField label={t('shape.points')} min={4} max={12} width={48} bind:value={ed.starPoints} />
      <NumberField label={t('shape.inner')} unit={t('units.percent')} min={10} max={90} width={58} bind:value={ed.starInner} />
    {/if}
    <NumberField label={t('shape.thickness')} unit={t('units.px')} min={1} max={64} width={58} value={ed.leftBrush.size} onchange={(v) => ed.setBrush('left', { size: v })} />
    <span class="hint">{t('shape.hint')}</span>
  {:else if tool === 'eyedropper'}
    <Seg
      label={t('eyedropper.source')}
      options={[
        { value: 'composite', label: t('eyedropper.composite') },
        { value: 'layer', label: t('eyedropper.layer') }
      ]}
      value={ed.eyedropperSource}
      onchange={(v) => (ed.eyedropperSource = v as 'composite' | 'layer')} />
    <span class="hint">{t('eyedropper.hint')}</span>
  {:else if tool === 'hand'}
    <span class="hint">{t('hand.hint')}</span>
  {/if}

  <span class="spacer"></span>

  <div class="shared" role="group" aria-label={t('shared.label')}>
    <Toggle icon="mirror-vertical" label={t('shared.mirrorVertical')} on={ed.mirror.vertical} onclick={() => toggleMirror('vertical')} />
    <Toggle icon="mirror-horizontal" label={t('shared.mirrorHorizontal')} on={ed.mirror.horizontal} onclick={() => toggleMirror('horizontal')} />
    <Toggle icon="mirror-diagonal-down" label={t('shared.mirrorDiagDown')} on={ed.mirror.diagDown} onclick={() => toggleMirror('diagDown')} />
    <Toggle icon="mirror-diagonal-up" label={t('shared.mirrorDiagUp')} on={ed.mirror.diagUp} onclick={() => toggleMirror('diagUp')} />
    <div class="mirror-menu-wrap">
      <button class="menu-btn" title={t('shared.mirrorMenu')} aria-label={t('shared.mirrorMenu')} aria-expanded={mirrorMenu} onclick={() => (mirrorMenu = !mirrorMenu)}>
        <Icon id="mirror-menu" size={14} />
      </button>
      {#if mirrorMenu}
        <div class="menu" role="menu">
          <button role="menuitem" onclick={axesToCanvas}>{t('shared.axesToCanvas')}</button>
          <button role="menuitem" onclick={axesToView}>{t('shared.axesToView')}</button>
          <button role="menuitem" class="dis" disabled>{t('shared.axesToSelection')}</button>
          <button
            role="menuitemcheckbox"
            aria-checked={ed.mirror.showAxes}
            onclick={() => {
              ed.mirror = { ...ed.mirror, showAxes: !ed.mirror.showAxes };
              mirrorMenu = false;
            }}><span class="ck" class:y={ed.mirror.showAxes}></span>{t('shared.showAxes')}</button>
          <div class="note">{anyMirror(ed.mirror) ? t('shared.axesHint') : t('shared.mirrorOffHint')}</div>
        </div>
      {/if}
    </div>
    <span class="vsep"></span>
    <Toggle icon="pixel-perfect" label={t('shared.pixelPerfect')} on={ed.pixelPerfect} onclick={() => (ed.pixelPerfect = !ed.pixelPerfect)} />
    <Toggle icon="alpha-lock" label={t('shared.alphaLock')} on={ed.alphaLock} onclick={() => (ed.alphaLock = !ed.alphaLock)} />
  </div>
</div>

<style>
  .opts {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 34px;
    padding: 0 8px 0 10px;
    background: var(--ui-panel);
    border-bottom: 1px solid var(--ui-border);
    white-space: nowrap;
    overflow: visible;
    min-width: 0;
  }
  .name {
    font-weight: 600;
    flex: none;
  }
  .hint {
    color: var(--ui-text-dim);
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .spacer {
    flex: 1;
  }
  .shared {
    display: flex;
    align-items: center;
    gap: 1px;
    flex: none;
  }
  .vsep {
    width: 1px;
    height: 18px;
    margin: 0 5px;
    background: var(--ui-border);
  }
  .mirror-menu-wrap {
    position: relative;
  }
  .menu-btn {
    width: 18px;
    height: 28px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .menu-btn:hover {
    background: var(--ui-panel-head);
    color: var(--ui-text);
  }
  .menu {
    position: absolute;
    right: 0;
    top: 32px;
    z-index: 30;
    min-width: 220px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .menu button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .menu button:hover:not(:disabled) {
    background: var(--ui-selection);
  }
  .menu button.dis {
    color: var(--ui-text-dim);
    cursor: default;
  }
  .ck {
    width: 12px;
    height: 12px;
    border: 1px solid var(--ui-text-dim);
    border-radius: 2px;
    flex: none;
  }
  .ck.y {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
  }
  .note {
    padding: 6px 8px 4px;
    color: var(--ui-text-dim);
    white-space: normal;
    line-height: 1.4;
  }
</style>
