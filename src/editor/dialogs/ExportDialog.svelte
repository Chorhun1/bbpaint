<script lang="ts">
  // Export (SPEC 4.12): PNG, scale x1..x20, trim empty edges. Ctrl+E repeats it afterwards.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Check from '../../ui/Check.svelte';
  import { editor as ed } from '../state.svelte';
  import { doExport, exportImage, pickExportPath } from '../fileOps';
  import { fileName, dirOf } from '../../lib/ipc';

  let { onclose }: { onclose: () => void } = $props();
  const prev = ed.tab.exportCfg;
  let path = $state(prev?.path ?? '');
  let scale = $state(prev?.scale ?? 1);
  let trim = $state(prev?.trim ?? false);
  const size = $derived.by(() => {
    const img = exportImage({ scale: 1, trim });
    return { w: img.width * scale, h: img.height * scale };
  });

  async function browse() {
    const p = await pickExportPath(path);
    if (p) path = p;
  }

  async function apply() {
    let p = path;
    if (!p) {
      const picked = await pickExportPath('');
      if (!picked) return;
      p = picked;
    }
    if (await doExport({ path: p, scale, trim })) onclose();
  }
</script>

<Dialog title={t('export.title')} {onclose} onapply={apply} applyLabel={t('export.run')} width={480}>
  <div class="row">
    <span class="lbl">{t('export.format')}</span>
    <span>PNG</span>
    <span class="note inline">{t('export.moreLater')}</span>
  </div>
  <div class="row">
    <span class="lbl">{t('export.file')}</span>
    <span class="path" title={path}>{path ? fileName(path) : t('export.noFile')}</span>
    <button class="btn" onclick={browse}>{t('export.browse')}</button>
  </div>
  {#if path}<div class="row"><span class="lbl"></span><span class="dir" title={dirOf(path)}>{dirOf(path)}</span></div>{/if}
  <div class="row">
    <span class="lbl">{t('export.scale')}</span>
    <NumberField unit="×" min={1} max={20} width={64} value={scale} onchange={(v) => (scale = v)} />
    <div class="quick">
      {#each [1, 2, 4, 8, 10] as k (k)}
        <button class:on={scale === k} onclick={() => (scale = k)}>×{k}</button>
      {/each}
    </div>
  </div>
  <div class="row">
    <span class="lbl"></span>
    <Check label={t('export.trim')} checked={trim} onchange={(v) => (trim = v)} />
  </div>
  <div class="row">
    <span class="lbl"></span>
    <Check label={t('export.visibleOnly')} checked={true} disabled onchange={() => {}} />
  </div>
  <p class="note">{t('export.result', { w: size.w, h: size.h })}</p>
</Dialog>

<style>
  .path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dir {
    color: var(--ui-text-dim);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    font-size: 0.92em;
  }
  .inline {
    margin: 0 0 0 8px;
  }
  .quick {
    display: flex;
    gap: 3px;
  }
  .quick button {
    height: 24px;
    min-width: 34px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .quick button.on {
    border-color: var(--ui-accent);
    background: var(--ui-selection);
  }
</style>
