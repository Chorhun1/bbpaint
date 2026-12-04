<script lang="ts">
  // New canvas (SPEC 4.0, 4.1): size presets, picture/animation (animation comes later), background.
  import { t } from '../i18n';
  import NumberField from '../ui/NumberField.svelte';
  import TextField from '../ui/TextField.svelte';
  import Seg from '../ui/Seg.svelte';
  import { editor as ed } from './editor.svelte';
  import type { RGBA } from '../model/color';

  let { onclose }: { onclose: () => void } = $props();

  let name = $state(t('doc.untitled'));
  let width = $state(32);
  let height = $state(32);
  let bg = $state<'transparent' | 'white' | 'right'>('transparent');
  const PRESETS = [16, 32, 64, 128, 256];
  let nameField: { flush: () => void } | undefined = $state();

  function create() {
    nameField?.flush();
    requestAnimationFrame(() => {
      const fill: RGBA | null = bg === 'white' ? [255, 255, 255, 255] : bg === 'right' ? ed.rightColor : null;
      ed.newDocument(width, height, name, fill);
      onclose();
    });
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape' && !e.isComposing) onclose();
  }} />

<div class="ov" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && onclose()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label={t('newDoc.title')}>
    <h2>{t('newDoc.title')}</h2>
    <div class="body">
      <div class="row">
        <span class="lbl">{t('newDoc.name')}</span>
        <TextField bind:this={nameField} width={220} bind:value={name} label={t('newDoc.name')} />
      </div>
      <div class="row">
        <span class="lbl">{t('newDoc.kind')}</span>
        <Seg
          label={t('newDoc.kind')}
          options={[
            { value: 'image', label: t('newDoc.image') },
            { value: 'animation', label: t('newDoc.animationLater') }
          ]}
          value="image"
          onchange={(v) => {
            if (v === 'animation') ed.toast('newDoc.animationNotReady');
          }} />
      </div>
      <div class="row">
        <span class="lbl">{t('newDoc.presets')}</span>
        <div class="presets">
          {#each PRESETS as p (p)}
            <button
              class:on={width === p && height === p}
              onclick={() => {
                width = p;
                height = p;
              }}>{p} × {p}</button>
          {/each}
        </div>
      </div>
      <div class="row">
        <span class="lbl">{t('newDoc.size')}</span>
        {#key width + 'x' + height}
          <NumberField label={t('fields.width')} unit={t('units.px')} min={1} max={2048} width={70} bind:value={width} />
          <NumberField label={t('fields.height')} unit={t('units.px')} min={1} max={2048} width={70} bind:value={height} />
        {/key}
      </div>
      <div class="row">
        <span class="lbl">{t('newDoc.background')}</span>
        <Seg
          label={t('newDoc.background')}
          options={[
            { value: 'transparent', label: t('newDoc.bgTransparent') },
            { value: 'white', label: t('newDoc.bgWhite') },
            { value: 'right', label: t('newDoc.bgRight') }
          ]}
          value={bg}
          onchange={(v) => (bg = v)} />
      </div>
    </div>
    <div class="foot">
      <button onclick={onclose}>{t('common.cancel')}</button>
      <button class="pri" onclick={create}>{t('newDoc.create')}</button>
    </div>
  </div>
</div>

<style>
  .ov {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.45);
  }
  .dlg {
    width: 460px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
  }
  h2 {
    margin: 0;
    padding: 0 14px;
    height: 36px;
    display: flex;
    align-items: center;
    font-size: 1.05em;
    border-bottom: 1px solid var(--ui-border);
    background: var(--ui-panel-head);
    border-radius: 6px 6px 0 0;
  }
  .body {
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: var(--ui-control-h);
  }
  .lbl {
    width: 64px;
    color: var(--ui-text-dim);
    flex: none;
  }
  .presets {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  .presets button,
  .foot button {
    height: var(--ui-control-h);
    padding: 0 10px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .presets button.on {
    border-color: var(--ui-accent);
    background: var(--ui-selection);
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    padding: 10px 14px;
    border-top: 1px solid var(--ui-border);
  }
  .foot button {
    height: 28px;
    padding: 0 16px;
  }
  .foot .pri {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
    color: #fff;
    font-weight: 600;
  }
</style>
