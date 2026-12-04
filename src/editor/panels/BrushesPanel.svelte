<script lang="ts">
  // Brushes (SPEC 4.4): square, circle and the user's own brushes made with Ctrl+B.
  // Click = left button, right-click = right button. Drag to reorder.
  import { t } from '../../i18n';
  import { editor as ed, syncStamps } from '../state.svelte';
  import { settings } from '../settings.svelte';
  import TextField from '../../ui/TextField.svelte';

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
    {#each list as b, i (b.id)}
      <div class="cell custom" class:l={isOn('left', b.id)} class:r={isOn('right', b.id)} class:from={dragFrom === i} class:over={dragOver === i && dragFrom !== i} data-bi={i} role="button" tabindex="-1" title={t('brushes.tip', { name: b.name, w: b.w, h: b.h })} onpointerdown={(e) => down(e, i, b.id)} oncontextmenu={(e) => (e.preventDefault(), pick('right', b.id))} ondblclick={() => (renaming = b.id)}>
        <canvas use:thumb={b}></canvas>
        {#if renaming === b.id}
          <TextField width={0} autofocus value={b.name} label={t('brushes.name')} oncommit={(v) => { settings.set({ customBrushes: list.map((x) => (x.id === b.id ? { ...x, name: v.trim() || x.name } : x)) }); renaming = null; }} oncancel={() => (renaming = null)} />
        {:else}
          <small>{b.name}</small>
        {/if}
        <button class="x" title={t('brushes.delete')} aria-label={t('brushes.delete')} onpointerdown={(e) => e.stopPropagation()} onclick={() => remove(b.id)}>×</button>
      </div>
    {/each}
  </div>
  <button class="make" onclick={() => ed.makeBrush()}>{t('brushes.make')}</button>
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
  .make {
    height: 26px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
</style>
