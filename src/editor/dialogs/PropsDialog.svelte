<script lang="ts">
  // Project properties (SPEC 4.8): name, kind, size (changed through canvas/image size).
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import TextField from '../../ui/TextField.svelte';
  import Seg from '../../ui/Seg.svelte';
  import { editor as ed } from '../state.svelte';
  import { fileName } from '../../lib/ipc';

  let { onclose }: { onclose: () => void } = $props();
  let name = $state(ed.doc.name);
  let field: { settle: () => Promise<void> } | undefined = $state();

  async function apply() {
    await field?.settle();
    ed.setProps(name, ed.doc.mode);
    onclose();
  }
</script>

<Dialog title={t('props.title')} {onclose} onapply={apply} width={440}>
  <div class="row">
    <span class="lbl">{t('newDoc.name')}</span>
    <TextField bind:this={field} width={240} bind:value={name} label={t('newDoc.name')} />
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
    <span class="lbl">{t('newDoc.size')}</span>
    <span>{ed.doc.width} × {ed.doc.height} {t('units.px')}</span>
    <button class="btn" onclick={() => (ed.dialog = 'canvasSize')}>{t('menu.canvasSize')}</button>
    <button class="btn" onclick={() => (ed.dialog = 'imageSize')}>{t('menu.imageSize')}</button>
  </div>
  <div class="row">
    <span class="lbl">{t('props.colorMode')}</span>
    <span>RGB</span>
  </div>
  <div class="row">
    <span class="lbl">{t('props.file')}</span>
    <span class="path" title={ed.tab.path ?? ''}>{ed.tab.path ? fileName(ed.tab.path) : t('props.notSaved')}</span>
  </div>
</Dialog>

<style>
  .path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
</style>
