<script lang="ts">
  // Brushes (SPEC 4.4): square, circle, built-in patterns and the user's own brushes
  // (drawn in the brush editor or made from a selection with Ctrl+B). Click = left button,
  // right-click = right button. Drag to reorder your own. Presets can be saved to a file.
  import { t } from '../../i18n';
  import { editor as ed, syncStamps } from '../state.svelte';
  import { settings } from '../settings.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { BRUSH_PRESETS, rowsToB64, b64ToBytes } from '../../tools/brushPresets';
  import { newId } from '../../model/doc';
  import { pickFile, pickSavePath, writeFile } from '../../lib/ipc';

  const presets = BRUSH_PRESETS.map((p) => ({ ...p, ...rowsToB64(p.rows) }));

  /** Opens the brush editor: empty, a copy of a pattern, or one of your brushes. */
  function edit(src?: { id: string | null; name: string; w: number; h: number; b64: string }) {
    ed.brushEdit = src
      ? { id: src.id, name: src.name, w: src.w, h: src.h, data: b64ToBytes(src.b64) }
      : { id: null, name: '', w: 7, h: 7, data: new Uint8ClampedArray(7 * 7 * 4) };
    ed.dialog = 'brushEditor';
  }

  async function exportSet() {
    const path = await pickSavePath(t('brushes.exportTitle'), 'brushes.bbbrush', [{ name: t('brushes.fileType'), extensions: ['bbbrush'] }]);
    if (!path) return;
    const body = JSON.stringify({ app: 'bbpaint', kind: 'brushes', version: 1, brushes: list });
    await writeFile(path.endsWith('.bbbrush') ? path : `${path}.bbbrush`, new TextEncoder().encode(body));
    ed.toast('brushes.exported', { n: list.length });
  }

  async function importSet() {
    const f = await pickFile(t('brushes.importTitle'), [{ name: t('brushes.fileType'), extensions: ['bbbrush', 'json'] }]);
    if (!f) return;
    try {
      const j = JSON.parse(new TextDecoder().decode(f.bytes));
      const got = (Array.isArray(j?.brushes) ? j.brushes : [])
        .filter((b: { w?: number; h?: number; b64?: string }) => Number.isInteger(b.w) && Number.isInteger(b.h) && b.w! > 0 && b.h! > 0 && b.w! <= 64 && b.h! <= 64 && typeof b.b64 === 'string' && b64ToBytes(b.b64).length === b.w! * b.h! * 4)
        .map((b: { name?: string; w: number; h: number; b64: string }) => ({ id: newId('brush'), name: String(b.name ?? '').slice(0, 40) || t('brushes.defaultName', { n: 1 }), w: b.w, h: b.h, b64: b.b64 }));
      if (!got.length) return ed.toast('brushes.importNone');
      settings.set({ customBrushes: [...list, ...got] });
      syncStamps();
      ed.toast('brushes.imported', { n: got.length });
    } catch {
      ed.toast('brushes.importNone');
    }
  }

  let renaming = $state<string | null>(null);
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);

  const list = $derived(settings.v.customBrushes);
  const isOn = (side: 'left' | 'right', id: string) => {
    const b = ed.brushFor(side);
    return id === 'square' || id === 'circle' ? b.shape === id : b.shape === 'custom' && b.customId === id;
  };
  function pick(side: 'left' | 'right', id: string) {
    if (id === 'square' || id === 'circle') ed.setBrush(side, { shape: id });
    else ed.setBrush(side, { shape: 'custom', customId: id });
  }

  function thumb(canvas: HTMLCanvasElement, b: { w: number; h: number; b64: string }) {
    const draw = (x: { w: number; h: number; b64: string }) => {
      canvas.width = x.w;
      canvas.height = x.h;
      const data = Uint8ClampedArray.from(atob(x.b64), (c) => c.charCodeAt(0));
      // shape-only pixels (pure white) show dark so they stand out on the light checkerboard
      for (let i = 0; i < data.length; i += 4)
        if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) {
          data[i] = 34;
          data[i + 1] = 34;
          data[i + 2] = 42;
        }
      canvas.getContext('2d')!.putImageData(new ImageData(data, x.w, x.h), 0, 0);
    };
    draw(b);
    return { update: draw };
  }

  function down(e: PointerEvent, i: number, id: string) {
    if (e.button !== 0) return;
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) {
        moved = true;
        dragFrom = i;
      }
      if (moved) {
        const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-bi]');
        dragOver = el ? Number(el.dataset.bi) : null;
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved && dragFrom !== null && dragOver !== null && dragFrom !== dragOver) {
        const l = [...list];
        const [x] = l.splice(dragFrom, 1);
        l.splice(dragOver, 0, x);
        settings.set({ customBrushes: l });
      } else if (!moved) pick('left', id);
      dragFrom = dragOver = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function remove(id: string) {
    settings.set({ customBrushes: list.filter((b) => b.id !== id) });
    syncStamps();
    for (const side of ['left', 'right'] as const) if (ed.brushFor(side).customId === id) ed.setBrush(side, { shape: 'square', customId: undefined });
  }
</script>

<div class="bp">
  <div class="grid">
    {#each ['square', 'circle'] as id (id)}
      <button class="cell" class:l={isOn('left', id)} class:r={isOn('right', id)} title={t(`brush.${id}`)} onclick={() => pick('left', id)} oncontextmenu={(e) => (e.preventDefault(), pick('right', id))}>
        <span class="shape {id}"></span>
        <small>{t(`brush.${id}`)}</small>
      </button>
    {/each}
  </div>
  <div class="sec">{t('brushes.patterns')}</div>
  <div class="grid">
    {#each presets as pr (pr.id)}
      <div class="cell custom" class:l={isOn('left', pr.id)} class:r={isOn('right', pr.id)} role="button" tabindex="-1" title={t(`brushes.p_${pr.key}`)} onclick={() => pick('left', pr.id)} onkeydown={() => {}} oncontextmenu={(e) => (e.preventDefault(), pick('right', pr.id))}>
        <canvas use:thumb={pr}></canvas>
        <small>{t(`brushes.p_${pr.key}`)}</small>
        <button class="x" title={t('brushes.copyEdit')} aria-label={t('brushes.copyEdit')} onpointerdown={(e) => e.stopPropagation()} onclick={(e) => (e.stopPropagation(), edit({ id: null, name: t(`brushes.p_${pr.key}`), w: pr.w, h: pr.h, b64: pr.b64 }))}>✎</button>
      </div>
    {/each}
  </div>
  <div class="sec">{t('brushes.mine')}</div>
  <div class="grid">
    {#each list as b, i (b.id)}
      <div class="cell custom" class:l={isOn('left', b.id)} class:r={isOn('right', b.id)} class:from={dragFrom === i} class:over={dragOver === i && dragFrom !== i} data-bi={i} role="button" tabindex="-1" title={t('brushes.tip', { name: b.name, w: b.w, h: b.h })} onpointerdown={(e) => down(e, i, b.id)} oncontextmenu={(e) => (e.preventDefault(), pick('right', b.id))} ondblclick={() => (renaming = b.id)}>
        <canvas use:thumb={b}></canvas>
        {#if renaming === b.id}
          <TextField width={0} autofocus value={b.name} label={t('brushes.name')} oncommit={(v) => { settings.set({ customBrushes: list.map((x) => (x.id === b.id ? { ...x, name: v.trim() || x.name } : x)) }); renaming = null; }} oncancel={() => (renaming = null)} />
        {:else}
          <small>{b.name}</small>
        {/if}
        <button class="x" title={t('brushes.delete')} aria-label={t('brushes.delete')} onpointerdown={(e) => e.stopPropagation()} onclick={() => remove(b.id)}>×</button>
        <button class="x e" title={t('brushes.edit')} aria-label={t('brushes.edit')} onpointerdown={(e) => e.stopPropagation()} onclick={() => edit(b)}>✎</button>
      </div>
    {/each}
    {#if !list.length}<p class="empty">{t('brushes.noneYet')}</p>{/if}
  </div>
  <div class="btns">
    <button class="make" onclick={() => edit()}>{t('brushes.draw')}</button>
    <button class="make" onclick={() => ed.makeBrush()}>{t('brushes.make')}</button>
  </div>
  <div class="btns">
    <button class="make" onclick={importSet}>{t('brushes.import')}</button>
    <button class="make" disabled={!list.length} onclick={exportSet}>{t('brushes.export')}</button>
  </div>
</div>

<style>
  .bp {
    padding: 6px var(--ui-gap) var(--ui-gap);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(62px, 1fr));
    gap: 4px;
  }
  .cell {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 6px 2px 4px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    cursor: pointer;
    min-width: 0;
  }
  .cell.l {
    box-shadow: inset 3px 0 0 var(--ui-tool-left);
  }
  .cell.r {
    box-shadow: inset -3px 0 0 var(--ui-tool-right);
  }
  .cell.l.r {
    box-shadow: inset 3px 0 0 var(--ui-tool-left), inset -3px 0 0 var(--ui-tool-right);
  }
  .cell.from {
    opacity: 0.4;
  }
  .cell.over {
    outline: 2px solid var(--ui-accent);
  }
  .shape {
    width: 22px;
    height: 22px;
    background: var(--ui-text);
  }
  .shape.circle {
    border-radius: 50%;
  }
  canvas {
    width: 28px;
    height: 28px;
    object-fit: contain;
    image-rendering: pixelated;
    background: repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 0 0 / 6px 6px;
  }
  small {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ui-text-dim);
  }
  .x {
    position: absolute;
    top: 1px;
    right: 1px;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    opacity: 0;
  }
  .cell:hover .x {
    opacity: 1;
  }
  .x.e {
    right: 18px;
  }
  .sec {
    margin-top: 2px;
    color: var(--ui-text-dim);
    font-size: 11px;
  }
  .empty {
    grid-column: 1 / -1;
    margin: 2px 0;
    color: var(--ui-text-dim);
    font-size: 11px;
  }
  .btns {
    display: flex;
    gap: 4px;
  }
  .btns .make {
    flex: 1;
  }
  .make {
    height: 26px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
</style>
