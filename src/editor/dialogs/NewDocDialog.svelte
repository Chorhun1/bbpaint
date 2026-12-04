<script lang="ts">
  // New canvas (SPEC 4.0, 4.1): size presets, picture/animation (animation comes later), background.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import TextField from '../../ui/TextField.svelte';
  import Seg from '../../ui/Seg.svelte';
  import { editor as ed } from '../state.svelte';
  import type { RGBA } from '../../model/color';

  let { onclose, preset = 32 }: { onclose: () => void; preset?: number } = $props();

  let name = $state(t('doc.untitled'));
  // svelte-ignore state_referenced_locally
  let width = $state(preset);
  // svelte-ignore state_referenced_locally
  let height = $state(preset);
  let bg = $state<'transparent' | 'white' | 'right'>('transparent');
  const PRESETS = [16, 32, 64, 128, 256];
  let nameField: { settle: () => Promise<void> } | undefined = $state();

  async function create() {
    await nameField?.settle();
    const fill: RGBA | null = bg === 'white' ? [255, 255, 255, 255] : bg === 'right' ? ed.rightColor : null;
    ed.newDocument(width, height, name, fill);
    onclose();
  }
</script>

<Dialog title={t('newDoc.title')} {onclose} onapply={create} applyLabel={t('newDoc.create')} width={460}>
  <div class="row">
    <span class="lbl">{t('newDoc.name')}</span>
    <TextField bind:this={nameField} width={240} bind:value={name} label={t('newDoc.name')} />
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
      <NumberField label={t('fields.width')} unit={t('units.px')} min={1} max={4096} width={76} bind:value={width} />
      <NumberField label={t('fields.height')} unit={t('units.px')} min={1} max={4096} width={76} bind:value={height} />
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
</Dialog>

<style>
  .presets {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  .presets button {
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .presets button.on {
    border-color: var(--ui-accent);
    background: var(--ui-selection);
  }
</style>
