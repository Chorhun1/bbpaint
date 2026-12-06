<script lang="ts">
  // Palette (SPEC 4.6): palettes from the local database, swatches you can reorder by dragging.
  // Click = left colour, right-click = right colour, Shift+click = replace the swatch, Ctrl+click = remove it.
  import { t } from '../../i18n';
  import { editor as ed } from '../state.svelte';
  import { palettes } from '../palette.svelte';
  import { settings } from '../settings.svelte';
  import { toHex, type RGBA } from '../../model/color';
  import { colorsFromImage, parsePalette, rgbaToU32, serializePalette } from '../../io/paletteFiles';
  import { decodeImage } from '../../io/png';
  import { dirOf, pickFile, pickSavePath, stripExt, writeFile } from '../../lib/ipc';
  import { ui } from '../ui.svelte';
  import Icon from '../../ui/Icon.svelte';
  import TextField from '../../ui/TextField.svelte';
  import Select from '../../ui/Select.svelte';

  let menu = $state(false);

  /** Deleting a palette asks first: it cannot be undone. */
  async function askDelete() {
    if (!cur) return;
    const r = await ui.question(t('palette.deleteTitle'), t('palette.deleteAsk', { name: cur.name }), [
      { id: 'cancel', label: t('common.cancel'), kind: 'plain' },
      { id: 'delete', label: t('palette.delete'), kind: 'danger' }
    ]);
    if (r === 'delete') await palettes.remove();
  }
  let naming = $state<null | 'new' | 'rename' | 'saveAs'>(null);
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);

  const colors = $derived.by(() => {
    void palettes.list;
    void palettes.currentId;
    return palettes.colors();
  });
  const cur = $derived(palettes.current);

  function swatchDown(e: PointerEvent, i: number) {
    if (e.button !== 0) return;
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) {
        moved = true;
        dragFrom = i;
      }
      if (moved) {
        const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-sw]');
        dragOver = el ? Number(el.dataset.sw) : null;
      }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) {
        // Alt+drag: the colour of the first swatch becomes the colour of the second one in the picture
        if (ev.altKey && dragOver !== null && dragFrom !== null && dragOver !== dragFrom) ed.replaceColorEverywhere(colors[dragFrom], colors[dragOver]);
        else if (dragOver !== null && dragFrom !== null) void palettes.move(dragFrom, dragOver);
      } else click(ev, i);
      dragFrom = dragOver = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function click(e: PointerEvent, i: number) {
    const c = colors[i];
    if (e.ctrlKey || e.metaKey) void palettes.removeAt(i);
    else if (e.shiftKey) void palettes.replaceAt(i, ed.colorFor(ed.pickerTarget));
    else ed.setColor('left', c);
  }

  async function addCurrent() {
    const ok = await palettes.addColor(ed.colorFor(ed.pickerTarget));
    if (!ok) ed.toast('palette.alreadyThere');
  }

  async function importFile() {
    menu = false;
    const f = await pickFile(t('palette.importTitle'), [{ name: t('palette.fileTypes'), extensions: ['gpl', 'pal', 'hex', 'txt', 'png'] }]);
    if (!f) return;
    try {
      let colors: RGBA[];
      let name = stripExt(f.name);
      if (f.name.toLowerCase().endsWith('.png')) colors = colorsFromImage(await decodeImage(f.bytes, f.name));
      else {
        const p = parsePalette(new TextDecoder().decode(f.bytes), f.name);
        colors = p.colors;
        name = p.name || name;
      }
      if (!colors.length) return ed.toast('palette.noColorsInFile');
      await palettes.create(name, colors.map(rgbaToU32));
      ed.toast('palette.imported', { name, n: colors.length });
    } catch (e) {
      console.error(e);
      ed.toast('palette.importFailed');
    }
  }

  async function exportFile(format: 'gpl' | 'pal' | 'hex') {
    menu = false;
    if (!cur) return;
    const path = await pickSavePath(t('palette.exportTitle'), `${cur.name}.${format}`, [{ name: format.toUpperCase(), extensions: [format] }], settings.v.lastFolder);
    if (!path) return;
    try {
      await writeFile(path, new TextEncoder().encode(serializePalette({ name: cur.name, colors }, format)));
      settings.set({ lastFolder: dirOf(path) });
      ed.toast('palette.exported');
    } catch (e) {
      console.error(e);
      ed.toast('files.writeFailed');
    }
  }

  function fromImage() {
    menu = false;
    const c = colorsFromImage(ed.composite());
    if (!c.length) return ed.toast('palette.noColorsInFile');
    void palettes.create(t('palette.fromImageName', { name: ed.doc.name }), c.map(rgbaToU32));
  }
</script>

<svelte:window onpointerdown={(e) => { if (menu && !(e.target as HTMLElement).closest?.('.pmenu-wrap')) menu = false; }} />

<div class="pb">
  <div class="top">
    {#if naming}
      <TextField
        width={0}
        autofocus
        value={naming === 'rename' ? (cur?.name ?? '') : naming === 'saveAs' ? t('palette.copyName', { name: cur?.name ?? '' }) : ''}
        placeholder={t('palette.namePlaceholder')}
        label={t('palette.name')}
        oncommit={(v) => {
          if (naming === 'new') void palettes.create(v);
          else if (naming === 'saveAs') void palettes.create(v, [...(cur?.colors ?? [])]);
          else void palettes.rename(v);
          naming = null;
        }}
        oncancel={() => (naming = null)} />
    {:else}
      <Select
        label={t('palette.list')}
        options={palettes.list.map((p) => ({ value: p.id, label: (p.favorite ? '★ ' : '') + p.name }))}
        value={cur?.id ?? ''}
        onchange={(v) => palettes.select(v)} />
    {/if}
    <button class="ib" title={t('palette.addTip')} aria-label={t('palette.addTip')} onclick={addCurrent}><Icon id="color-add" size={16} /></button>
  </div>
  <div class="acts" role="toolbar" aria-label={t('palette.actions')}>
    <button class="ib" title={t('palette.new')} aria-label={t('palette.new')} onclick={() => (naming = 'new')}><Icon id="palette-new" size={16} /></button>
    <button class="ib" title={t('palette.saveAs')} aria-label={t('palette.saveAs')} onclick={() => (naming = 'saveAs')}><Icon id="palette-save" size={16} /></button>
    <button class="ib" title={t('palette.rename')} aria-label={t('palette.rename')} onclick={() => (naming = 'rename')}><Icon id="palette-rename" size={16} /></button>
    <button class="ib" class:on={cur?.favorite} title={t(cur?.favorite ? 'palette.unfavorite' : 'palette.favorite')} aria-label={t(cur?.favorite ? 'palette.unfavorite' : 'palette.favorite')} aria-pressed={!!cur?.favorite} onclick={() => palettes.toggleFavorite()}><Icon id={cur?.favorite ? 'star-filled' : 'star'} size={16} /></button>
    <span class="vsep"></span>
    <button class="ib" title={t('palette.import')} aria-label={t('palette.import')} onclick={importFile}><Icon id="file-import" size={16} /></button>
    <div class="pmenu-wrap">
      <button class="ib" title={t('palette.exportTip')} aria-label={t('palette.exportTip')} aria-expanded={menu} onclick={() => (menu = !menu)}><Icon id="file-export" size={16} /></button>
      {#if menu}
        <div class="menu" role="menu">
          <button role="menuitem" onclick={() => exportFile('gpl')}>{t('palette.exportAs', { ext: 'GPL' })}</button>
          <button role="menuitem" onclick={() => exportFile('pal')}>{t('palette.exportAs', { ext: 'PAL' })}</button>
          <button role="menuitem" onclick={() => exportFile('hex')}>{t('palette.exportAs', { ext: 'HEX' })}</button>
          <hr />
          <button role="menuitem" onclick={fromImage}>{t('palette.fromImage')}</button>
        </div>
      {/if}
    </div>
    <span class="grow"></span>
    <button class="ib del" title={t('palette.delete')} aria-label={t('palette.delete')} onclick={askDelete}><Icon id="layer-delete" size={16} /></button>
  </div>
  <div class="grid">
    {#each colors as c, i (i + ':' + c.join(','))}
      <button
        class="sw"
        class:from={dragFrom === i}
        class:over={dragOver === i && dragFrom !== i}
        data-sw={i}
        style:--c={toHex(c)}
        title={t('palette.swatchTip', { hex: toHex(c) })}
        aria-label={t('palette.swatchTip', { hex: toHex(c) })}
        onpointerdown={(e) => swatchDown(e, i)}
        oncontextmenu={(e) => {
          e.preventDefault();
          ed.setColor('right', c);
        }}></button>
    {/each}
    {#if !colors.length}<p class="empty">{t('palette.empty')}</p>{/if}
  </div>
</div>

<style>
  .pb {
    padding: 6px var(--ui-gap) var(--ui-gap);
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .top :global(select),
  .top :global(.tf) {
    flex: 1;
    min-width: 0;
  }
  .ib {
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    flex: none;
  }
  .ib:hover {
    color: var(--ui-text);
    background: var(--ui-panel-head);
  }
  .acts {
    display: flex;
    align-items: center;
    gap: 1px;
    padding: 0 var(--ui-gap) 4px;
  }
  .acts .grow {
    flex: 1;
  }
  .acts .vsep {
    width: 1px;
    height: 16px;
    margin: 0 4px;
    background: var(--ui-border);
  }
  .acts .on {
    color: #f5c542;
  }
  .acts .del:hover {
    color: #fff;
    background: var(--ui-danger, #c0392b);
  }
  .pmenu-wrap {
    position: relative;
  }
  .menu {
    position: absolute;
    right: 0;
    top: 26px;
    z-index: 40;
    min-width: 190px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .menu button {
    display: block;
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    text-align: left;
    cursor: pointer;
    white-space: nowrap;
  }
  .menu button:hover {
    background: var(--ui-selection);
  }
  hr {
    border: 0;
    border-top: 1px solid var(--ui-border);
    margin: 4px 2px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(18px, 1fr));
    gap: 2px;
  }
  .sw {
    aspect-ratio: 1;
    padding: 0;
    border: 1px solid rgba(0, 0, 0, 0.35);
    border-radius: 2px;
    background: linear-gradient(var(--c), var(--c)), repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 0 0 / 6px 6px;
    cursor: pointer;
    touch-action: none;
  }
  .sw:hover {
    outline: 1px solid var(--ui-text);
  }
  .sw.from {
    opacity: 0.35;
  }
  .sw.over {
    outline: 2px solid var(--ui-accent);
    outline-offset: 1px;
  }
  .empty {
    grid-column: 1 / -1;
    color: var(--ui-text-dim);
    margin: 4px 0;
  }
</style>
