<script lang="ts">
  // Export (like Pixelorama): two tabs, picture(s) and spritesheet, with a live preview.
  // Frames, layers (or each layer apart), direction, plays, size in percent, full file path with a
  // browse button, and advanced options (resize method, name separator, JSON, tag in names, a folder per
  // tag, erase outside the selection, crop). The export button always asks where to save.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Check from '../../ui/Check.svelte';
  import Select from '../../ui/Select.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { editor as ed, type ExportCfg, type ExportFormat, type SheetOrient } from '../state.svelte';
  import { defaultExportPath, doExport, pickExportPath, FORMAT_EXT } from '../fileOps';
  import { buildSheet, exportFrames, exportSets, frameFileName, splitTargets } from '../exporter';
  import { videoStatus, isTauri, fileName } from '../../lib/ipc';

  let { onclose }: { onclose: () => void } = $props();
  const prev = ed.tab.exportCfg;
  const anim = ed.doc.mode === 'animation';
  const prevFormat: ExportFormat = prev?.format === 'frames' ? 'png' : (prev?.format ?? (anim ? 'gif' : 'png'));
  let tab = $state<'image' | 'sheet'>(prevFormat === 'sheet' ? 'sheet' : 'image');
  let imgFormat = $state<ExportFormat>(prevFormat === 'sheet' ? 'png' : prevFormat);
  const format = $derived<ExportFormat>(tab === 'sheet' ? 'sheet' : imgFormat);
  let path = $state(prev?.path ?? '');
  void defaultExportPath(prevFormat).then((p) => {
    if (!path) path = p;
  });
  let pct = $state(Math.round((prev?.scale ?? 1) * 100));
  let range = $state(prev?.range ?? 'all');
  let layers = $state<'visible' | 'selected'>(prev?.layers ?? 'visible');
  let splitLayers = $state(prev?.splitLayers ?? false);
  let direction = $state<'forward' | 'backward' | 'pingpong'>(prev?.direction ?? 'forward');
  let plays = $state(prev?.plays ?? (prev?.loop === false ? 1 : 0));
  let interp = $state<NonNullable<ExportCfg['interp']>>(prev?.interp ?? 'nearest');
  let separator = $state(prev?.separator ?? '_');
  let json = $state(prev?.json ?? prev?.sheetJson ?? false);
  let tagInName = $state(prev?.tagInName ?? false);
  let folderPerTag = $state(prev?.folderPerTag ?? false);
  let eraseOutside = $state(prev?.eraseOutside ?? false);
  let crop = $state<NonNullable<ExportCfg['crop']>>(prev?.crop ?? (prev?.trim ? 'content' : 'none'));
  let sheetOrient = $state<SheetOrient>(prev?.sheetOrient ?? (prev?.sheetLayout === 'column' ? 'cols' : 'rows'));
  let sheetLines = $state(prev?.sheetLines ?? 1);
  let sheetPad = $state(prev?.sheetPad ?? 0);
  let advanced = $state(false);
  let ffmpeg = $state<string | null>(null);
  void videoStatus().then((p) => (ffmpeg = p));

  const cfg = $derived<ExportCfg>({
    path,
    scale: Math.max(1, pct) / 100,
    trim: crop === 'content',
    format,
    range,
    layers,
    splitLayers,
    direction,
    plays,
    interp,
    separator,
    json,
    tagInName,
    folderPerTag,
    eraseOutside,
    crop,
    sheetOrient,
    sheetLines,
    sheetPad
  });

  // what will come out (first set only for the preview)
  const sets = $derived.by(() => {
    try {
      return exportSets({ ...cfg, splitLayers: false });
    } catch {
      return [];
    }
  });
  const frames = $derived(sets[0]?.frames ?? []);
  const sheet = $derived(tab === 'sheet' && frames.length ? buildSheet(cfg, sets[0], fileName(path || 'sheet.png')) : null);
  const outSize = $derived(sheet ? { w: sheet.img.width, h: sheet.img.height } : { w: frames[0]?.img.width ?? 0, h: frames[0]?.img.height ?? 0 });
  const fileCount = $derived.by(() => {
    const per = format === 'png' ? frames.length : 1;
    return per * (splitLayers ? Math.max(1, splitTargets().length) : 1);
  });
  const sampleNames = $derived.by(() => {
    if (format !== 'png' || !frames.length || !sets[0]) return [];
    return frames.slice(0, 2).map((f, i) => fileName(frameFileName(cfg, path || 'name.png', sets[0], f, i, frames.length)));
  });

  // animated preview
  let pv: HTMLCanvasElement | undefined = $state();
  let shown = $state(0);
  $effect(() => {
    const list = frames;
    if (sheet || list.length < 2) {
      shown = 0;
      return;
    }
    let i = 0;
    let timer = 0;
    const step = () => {
      i = (i + 1) % list.length;
      shown = i;
      timer = window.setTimeout(step, Math.max(20, list[i].delayMs));
    };
    timer = window.setTimeout(step, Math.max(20, list[0].delayMs));
    return () => clearTimeout(timer);
  });
  $effect(() => {
    const img = sheet ? sheet.img : frames[Math.min(shown, frames.length - 1)]?.img;
    const c = pv;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const W = c.clientWidth, H = c.clientHeight;
    c.width = W;
    c.height = H;
    ctx.clearRect(0, 0, W, H);
    if (!img || !img.width) return;
    const k = Math.min(W / img.width, H / img.height, 16);
    const w = img.width * k, h = img.height * k;
    const tmp = document.createElement('canvas');
    tmp.width = img.width;
    tmp.height = img.height;
    tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, (W - w) / 2, (H - h) / 2, w, h);
  });

  const imgFormats = [
    { value: 'png', label: t('export.f_png') },
    { value: 'gif', label: t('export.f_gif') },
    { value: 'apng', label: t('export.f_apng') },
    ...(isTauri() ? [{ value: 'video', label: t('export.f_video') }] : [])
  ];
  const ranges = [
    { value: 'all', label: t('export.r_all') },
    { value: 'current', label: t('export.r_current') },
    ...(ed.frameRange ? [{ value: 'range', label: t('export.r_range') }] : []),
    ...ed.doc.tags.map((tg) => ({ value: tg.id, label: t('export.r_tag', { name: tg.name }) }))
  ];

  /** The extension follows the format. */
  function fixExt(f: ExportFormat) {
    const want = FORMAT_EXT[f];
    if (path) path = path.replace(/\.[^./\\]+$/, '') + '.' + want;
  }
  $effect(() => fixExt(format));

  async function browse() {
    const p = await pickExportPath(path, format);
    if (p) path = p;
  }

  /** Export button: always confirm the place in the save window first. */
  async function run() {
    const p = isTauri() ? await pickExportPath(path, format) : path || (await defaultExportPath(format));
    if (!p) return;
    path = p;
    if (await doExport({ ...cfg, path: p })) onclose();
  }

  const LW = 96;
</script>

<Dialog title={t('export.title')} {onclose} onapply={run} applyLabel={t('export.run')} width={560}>
  <div class="tabs" role="tablist">
    <button role="tab" aria-selected={tab === 'image'} class:on={tab === 'image'} onclick={() => (tab = 'image')}>{t('export.tabImage')}</button>
    <button role="tab" aria-selected={tab === 'sheet'} class:on={tab === 'sheet'} onclick={() => (tab = 'sheet')}>{t('export.tabSheet')}</button>
  </div>
  <div class="preview">
    <canvas bind:this={pv}></canvas>
    <span class="size">{outSize.w} × {outSize.h}{#if !sheet && frames.length > 1}, {t('export.frameCount', { n: frames.length })}{/if}</span>
  </div>

  {#if tab === 'image'}
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('export.format')}</span>
      <Select label={t('export.format')} options={imgFormats} value={imgFormat} onchange={(v) => (imgFormat = v as ExportFormat)} />
    </div>
  {:else}
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('export.orient')}</span>
      <Select
        label={t('export.orient')}
        options={[
          { value: 'rows', label: t('export.o_rows') },
          { value: 'cols', label: t('export.o_cols') },
          { value: 'tagRows', label: t('export.o_tagRows') },
          { value: 'tagCols', label: t('export.o_tagCols') }
        ]}
        value={sheetOrient}
        onchange={(v) => (sheetOrient = v as SheetOrient)} />
    </div>
    {#if sheetOrient === 'rows' || sheetOrient === 'cols'}
      <div class="row">
        <span class="lbl" style:width="{LW}px">{t(sheetOrient === 'rows' ? 'export.lineRows' : 'export.lineCols')}</span>
        <NumberField min={1} max={Math.max(1, frames.length)} width={70} value={sheetLines} onchange={(v) => (sheetLines = v)} />
        <span class="dim gap">{t('export.pad')}</span>
        <NumberField unit={t('units.px')} min={0} max={64} width={72} value={sheetPad} onchange={(v) => (sheetPad = v)} />
      </div>
    {/if}
  {/if}

  {#if anim}
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('export.frames')}</span>
      <Select label={t('export.frames')} options={ranges} value={range} onchange={(v) => (range = v)} />
      <span class="dim">{t('export.frameCount', { n: exportFrames(range).length })}</span>
    </div>
  {/if}
  <div class="row">
    <span class="lbl" style:width="{LW}px">{t('export.layers')}</span>
    <Select
      label={t('export.layers')}
      options={[
        { value: 'visible', label: t('export.layersVisible') },
        { value: 'selected', label: t('export.layersSelected') }
      ]}
      value={layers}
      onchange={(v) => (layers = v as 'visible' | 'selected')} />
    <Check label={t('export.split')} checked={splitLayers} onchange={(v) => (splitLayers = v)} />
  </div>
  {#if anim}
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('export.direction')}</span>
      <Select
        label={t('export.direction')}
        options={[
          { value: 'forward', label: t('export.d_forward') },
          { value: 'backward', label: t('export.d_backward') },
          { value: 'pingpong', label: t('export.d_pingpong') }
        ]}
        value={direction}
        onchange={(v) => (direction = v as 'forward' | 'backward' | 'pingpong')} />
    </div>
    {#if format === 'gif' || format === 'apng'}
      <div class="row">
        <span class="lbl" style:width="{LW}px">{t('export.plays')}</span>
        <NumberField min={0} max={999} width={70} value={plays} onchange={(v) => (plays = v)} />
        <span class="dim">{plays === 0 ? t('export.playsForever') : t('export.playsN', { n: plays })}</span>
      </div>
    {/if}
  {/if}
  <div class="row">
    <span class="lbl" style:width="{LW}px">{t('export.scale')}</span>
    <NumberField unit="%" min={1} max={2000} width={84} value={pct} onchange={(v) => (pct = v)} />
    <div class="quick">
      {#each [50, 100, 200, 400, 800] as k (k)}
        <button class:on={pct === k} onclick={() => (pct = k)}>{k}%</button>
      {/each}
    </div>
  </div>

  <div class="row">
    <span class="lbl" style:width="{LW}px">{t('export.path')}</span>
    <TextField width={0} label={t('export.path')} value={path} oncommit={(v) => (path = v.trim())} />
    <button class="btn" onclick={browse}>{t('export.browse')}</button>
  </div>
  <p class="note">
    {#if format === 'png' && fileCount > 1}
      {t('export.manyFiles', { n: fileCount, a: sampleNames[0] ?? '', b: sampleNames[1] ?? '' })}
    {:else if splitLayers}
      {t('export.perLayer', { n: fileCount })}
    {/if}
    {#if format === 'video'}{ffmpeg ? t('export.videoFound', { path: ffmpeg }) : t('video.missing')}{/if}
  </p>

  <button class="adv" aria-expanded={advanced} onclick={() => (advanced = !advanced)}>{advanced ? '▾' : '▸'} {t('export.advanced')}</button>
  {#if advanced}
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('export.interp')}</span>
      <Select
        label={t('export.interp')}
        options={[
          { value: 'nearest', label: t('resample.nearest') },
          { value: 'bilinear', label: t('resample.bilinear') },
          { value: 'cleanEdge', label: t('resample.cleanEdge') },
          { value: 'omniScale', label: t('resample.omniScale') }
        ]}
        value={interp}
        onchange={(v) => (interp = v as NonNullable<ExportCfg['interp']>)} />
    </div>
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('export.separator')}</span>
      <TextField width={60} label={t('export.separator')} value={separator} oncommit={(v) => (separator = v.replace(/[\\/:*?"<>|]/g, ''))} />
    </div>
    <div class="grid2">
      <Check label={t('export.json')} checked={json} onchange={(v) => (json = v)} />
      <Check label={t('export.tagInName')} checked={tagInName} onchange={(v) => (tagInName = v)} />
      <Check label={t('export.folderPerTag')} checked={folderPerTag} onchange={(v) => (folderPerTag = v)} />
      <Check label={t('export.eraseOutside')} checked={eraseOutside} onchange={(v) => (eraseOutside = v)} />
    </div>
    <div class="row">
      <span class="lbl" style:width="{LW}px">{t('export.crop')}</span>
      <Select
        label={t('export.crop')}
        options={[
          { value: 'none', label: t('export.c_none') },
          { value: 'content', label: t('export.c_content') },
          ...(ed.doc.selection ? [{ value: 'selection', label: t('export.c_selection') }] : [])
        ]}
        value={crop}
        onchange={(v) => (crop = v as NonNullable<ExportCfg['crop']>)} />
    </div>
  {/if}
</Dialog>

<style>
  .tabs {
    display: flex;
    gap: 2px;
    margin-bottom: 8px;
    border-bottom: 1px solid var(--ui-border);
  }
  .tabs button {
    padding: 6px 14px;
    border: 0;
    border-top: 2px solid transparent;
    background: transparent;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .tabs button.on {
    border-top-color: var(--ui-accent);
    background: var(--ui-input-bg);
    color: var(--ui-text);
  }
  .preview {
    position: relative;
    height: 200px;
    margin-bottom: 10px;
    border-radius: 4px;
    background: repeating-conic-gradient(#3a3a3a 0 25%, #2e2e2e 0 50%) 0 0 / 16px 16px;
  }
  .preview canvas {
    width: 100%;
    height: 100%;
    display: block;
  }
  .size {
    position: absolute;
    right: 6px;
    bottom: 4px;
    padding: 1px 6px;
    border-radius: 3px;
    background: rgba(0, 0, 0, 0.6);
    color: #fff;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .dim {
    color: var(--ui-text-dim);
    margin-left: 6px;
  }
  .dim.gap {
    margin: 0 6px 0 14px;
  }
  .quick {
    display: flex;
    gap: 3px;
  }
  .quick button {
    height: 24px;
    min-width: 44px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .quick button.on {
    border-color: var(--ui-accent);
    background: var(--ui-selection);
  }
  .adv {
    width: 100%;
    text-align: left;
    padding: 5px 8px;
    margin: 6px 0;
    border: 0;
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .grid2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 12px;
    margin: 4px 0 8px;
  }
</style>
