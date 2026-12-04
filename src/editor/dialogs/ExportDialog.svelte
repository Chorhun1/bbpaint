<script lang="ts">
  // Export (SPEC 4.12): PNG, GIF, APNG, sprite sheet + JSON, numbered PNGs, video (FFmpeg).
  // Scale x1..x20, trim empty edges. Ctrl+E repeats it afterwards.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Check from '../../ui/Check.svelte';
  import Select from '../../ui/Select.svelte';
  import Seg from '../../ui/Seg.svelte';
  import { editor as ed, type ExportFormat } from '../state.svelte';
  import { doExport, exportAnim, exportFrames, exportImage, pickExportPath, FORMAT_EXT } from '../fileOps';
  import { fileName, dirOf, videoStatus, isTauri } from '../../lib/ipc';

  let { onclose }: { onclose: () => void } = $props();
  const prev = ed.tab.exportCfg;
  const anim = ed.doc.mode === 'animation';
  let format = $state<ExportFormat>(prev?.format ?? (anim ? 'gif' : 'png'));
  let path = $state(prev?.path ?? '');
  let scale = $state(prev?.scale ?? 1);
  let trim = $state(prev?.trim ?? false);
  let range = $state(prev?.range ?? 'all');
  let sheetLayout = $state(prev?.sheetLayout ?? 'row');
  let sheetCols = $state(prev?.sheetCols ?? 4);
  let sheetPad = $state(prev?.sheetPad ?? 0);
  let sheetJson = $state(prev?.sheetJson ?? true);
  let loop = $state(prev?.loop ?? true);
  let ffmpeg = $state<string | null>(null);
  void videoStatus().then((p) => (ffmpeg = p));

  const isAnimFormat = $derived(format !== 'png');
  const cfg = $derived({ path, scale, trim, format, range, sheetLayout, sheetCols, sheetPad, sheetJson, loop });
  const count = $derived(isAnimFormat ? exportFrames(range).length : 1);
  const size = $derived.by(() => {
    if (!isAnimFormat) {
      const img = exportImage({ scale: 1, trim });
      return { w: img.width * scale, h: img.height * scale };
    }
    const f = exportAnim({ ...cfg, scale: 1 })[0]?.img;
    if (!f) return { w: 0, h: 0 };
    const w = f.width * scale, h = f.height * scale;
    if (format !== 'sheet') return { w, h };
    const cols = sheetLayout === 'column' ? 1 : sheetLayout === 'grid' ? Math.min(count, sheetCols) : count;
    const rows = Math.ceil(count / cols);
    return { w: cols * w + (cols - 1) * sheetPad, h: rows * h + (rows - 1) * sheetPad };
  });

  const formats = [
    { value: 'png', label: t('export.f_png') },
    { value: 'gif', label: t('export.f_gif') },
    { value: 'apng', label: t('export.f_apng') },
    { value: 'sheet', label: t('export.f_sheet') },
    { value: 'frames', label: t('export.f_frames') },
    ...(isTauri() ? [{ value: 'video', label: t('export.f_video') }] : [])
  ];
  const ranges = [
    { value: 'all', label: t('export.r_all') },
    { value: 'current', label: t('export.r_current') },
    ...(ed.frameRange ? [{ value: 'range', label: t('export.r_range') }] : []),
    ...ed.doc.tags.map((tg) => ({ value: tg.id, label: t('export.r_tag', { name: tg.name }) }))
  ];

  function setFormat(f: ExportFormat) {
    format = f;
    // keep the file name, change the extension
    if (path) {
      const want = f === 'video' ? 'mp4' : FORMAT_EXT[f];
      path = path.replace(/\.[^./\\]+$/, '') + '.' + want;
    }
  }

  async function browse() {
    const p = await pickExportPath(path, format);
    if (p) path = p;
  }

  async function apply() {
    let p = path;
    if (!p) {
      const picked = await pickExportPath('', format);
      if (!picked) return;
      p = picked;
    }
    if (await doExport({ ...cfg, path: p })) onclose();
  }
</script>

<Dialog title={t('export.title')} {onclose} onapply={apply} applyLabel={t('export.run')} width={500}>
  <div class="row">
    <span class="lbl">{t('export.format')}</span>
    <Select label={t('export.format')} options={formats} value={format} onchange={(v) => setFormat(v as ExportFormat)} />
  </div>
  <div class="row">
    <span class="lbl">{t('export.file')}</span>
    <span class="path" title={path}>{path ? fileName(path) : t('export.noFile')}</span>
    <button class="btn" onclick={browse}>{t('export.browse')}</button>
  </div>
  {#if path}<div class="row"><span class="lbl"></span><span class="dir" title={dirOf(path)}>{dirOf(path)}</span></div>{/if}
  {#if isAnimFormat && anim}
    <div class="row">
      <span class="lbl">{t('export.frames')}</span>
      <Select label={t('export.frames')} options={ranges} value={range} onchange={(v) => (range = v)} />
      <span class="dimtxt">{t('export.frameCount', { n: count })}</span>
    </div>
  {/if}
  {#if format === 'gif' || format === 'apng'}
    <div class="row"><span class="lbl"></span><Check label={t('export.loop')} checked={loop} onchange={(v) => (loop = v)} /></div>
  {/if}
  {#if format === 'sheet'}
    <div class="row">
      <span class="lbl">{t('export.layout')}</span>
      <Seg
        label={t('export.layout')}
        options={[
          { value: 'row', label: t('export.l_row') },
          { value: 'column', label: t('export.l_column') },
          { value: 'grid', label: t('export.l_grid') }
        ]}
        value={sheetLayout}
        onchange={(v) => (sheetLayout = v as 'row' | 'column' | 'grid')} />
      {#if sheetLayout === 'grid'}<NumberField label={t('export.cols')} min={1} max={256} width={58} value={sheetCols} onchange={(v) => (sheetCols = v)} />{/if}
    </div>
    <div class="row">
      <span class="lbl">{t('export.pad')}</span>
      <NumberField unit={t('units.px')} min={0} max={64} width={64} value={sheetPad} onchange={(v) => (sheetPad = v)} />
      <Check label={t('export.json')} checked={sheetJson} onchange={(v) => (sheetJson = v)} />
    </div>
  {/if}
  {#if format === 'frames'}
    <p class="note">{t('export.framesNote', { name: path ? fileName(path).replace(/\.png$/i, '') : 'name' })}</p>
  {/if}
  {#if format === 'video'}
    <p class="note">{ffmpeg ? t('export.videoFound', { path: ffmpeg }) : t('video.missing')}</p>
  {/if}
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
  .dimtxt {
    color: var(--ui-text-dim);
    margin-left: 8px;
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
