<script lang="ts">
  // Animation timeline (shown under the layer list in animation mode): playback controls,
  // onion skin, tag band and one cell per frame. Click picks a frame, Shift+click picks a range,
  // dragging a cell moves the frame, right-click opens the frame menu.
  import { t } from '../../i18n';
  import { editor as ed, labelColor } from '../state.svelte';
  import { settings } from '../settings.svelte';
  import Icon from '../../ui/Icon.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Select from '../../ui/Select.svelte';
  import TextField from '../../ui/TextField.svelte';

  const info = $derived.by(() => {
    void ed.rev;
    void ed.histRev;
    const d = ed.doc;
    return {
      frames: d.frames.map((f, i) => ({ id: f.id, ms: f.durationMs, cel: ed.celState(i) })),
      active: d.activeFrame,
      tags: d.tags.map((tg) => ({ ...tg })),
      total: d.frames.reduce((a, f) => a + f.durationMs, 0)
    };
  });

  const CELL = 52;
  const inRange = (i: number) => {
    const r = ed.frameRange;
    return !!r && i >= Math.min(r[0], r[1]) && i <= Math.max(r[0], r[1]);
  };

  let dragFrom = $state<number | null>(null);
  let dropAt = $state<number | null>(null);
  let menu = $state<{ x: number; y: number; frame?: number; tag?: string } | null>(null);
  let tagEdit = $state<string | null>(null);

  function cellDown(e: PointerEvent, i: number) {
    if (e.button === 2) return;
    if (e.shiftKey) {
      ed.frameRange = [ed.frameRange?.[0] ?? info.active, i];
      ed.setFrame(i);
      return;
    }
    ed.frameRange = null;
    ed.setFrame(i);
    const sx = e.clientX;
    let moving = false;
    const move = (ev: PointerEvent) => {
      if (!moving && Math.abs(ev.clientX - sx) > 6) {
        moving = true;
        dragFrom = i;
      }
      if (!moving) return;
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-frame]');
      dropAt = el ? Number(el.dataset.frame) : null;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moving && dropAt !== null && dragFrom !== null) ed.moveFrame(dragFrom, dropAt);
      dragFrom = dropAt = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function thumb(canvas: HTMLCanvasElement, arg: { i: number; rev: number }) {
    const draw = ({ i }: { i: number; rev: number }) => {
      const ctx = canvas.getContext('2d');
      const S = canvas.width;
      const src = ed.frameThumb(i, S);
      if (!ctx) return;
      const img = ctx.createImageData(S, S);
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const k = (y * S + x) * 4;
          const light = ((x >> 2) + (y >> 2)) % 2 === 0;
          const a = src ? src.data[k + 3] / 255 : 0;
          const bg = light ? 236 : 200;
          img.data[k] = (src?.data[k] ?? 0) * a + bg * (1 - a);
          img.data[k + 1] = (src?.data[k + 1] ?? 0) * a + bg * (1 - a);
          img.data[k + 2] = (src?.data[k + 2] ?? 0) * a + (light ? 240 : 206) * (1 - a);
          img.data[k + 3] = 255;
        }
      ctx.putImageData(img, 0, 0);
    };
    draw(arg);
    return { update: draw };
  }

  function fit(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth - 4) el.style.left = `${Math.max(4, window.innerWidth - r.width - 4)}px`;
    if (r.bottom > window.innerHeight - 4) el.style.top = `${Math.max(4, window.innerHeight - r.height - 4)}px`;
  }

  function act(fn: () => void) {
    menu = null;
    fn();
  }

  function newTag() {
    const n = ed.doc.tags.length;
    ed.addTag(t('timeline.tagName', { n: n + 1 }), labelColor((n % 16) + 1) ?? '#4a9cf0');
  }

  const loopOptions = (['loop', 'pingpong', 'once'] as const).map((v) => ({ value: v, label: t(`timeline.loop_${v}`) }));
  const fps = $derived(Math.round(1000 / Math.max(10, info.frames[info.active]?.ms ?? 100)));
</script>

<svelte:window onpointerdown={(e) => { if (menu && !(e.target as HTMLElement).closest?.('.tctx')) menu = null; }} />

<div class="tl">
  <div class="bar">
    <button class="ib" title={t('timeline.first')} aria-label={t('timeline.first')} onclick={() => ed.setFrame(0)}><Icon id="anim-first" size={18} /></button>
    <button class="ib" title={t('timeline.prev')} aria-label={t('timeline.prev')} onclick={() => ed.setFrame(info.active - 1)}><Icon id="anim-prev" size={18} /></button>
    <button class="ib play" class:on={ed.playing} title={t(ed.playing ? 'timeline.stop' : 'timeline.play')} aria-label={t(ed.playing ? 'timeline.stop' : 'timeline.play')} onclick={() => ed.togglePlay()}>
      <Icon id={ed.playing ? 'anim-stop' : 'anim-play'} size={18} />
    </button>
    <button class="ib" title={t('timeline.next')} aria-label={t('timeline.next')} onclick={() => ed.setFrame(info.active + 1)}><Icon id="anim-next" size={18} /></button>
    <button class="ib" title={t('timeline.last')} aria-label={t('timeline.last')} onclick={() => ed.setFrame(info.frames.length - 1)}><Icon id="anim-last" size={18} /></button>
    <Select label={t('timeline.loop')} options={loopOptions} value={ed.loopMode} onchange={(v) => (ed.loopMode = v)} />
    <span class="vsep"></span>
    <span class="pos">{t('timeline.position', { n: info.active + 1, total: info.frames.length })}</span>
    {#key info.active + ':' + info.frames[info.active]?.ms}
      <NumberField label={t('timeline.duration')} unit={t('units.ms')} min={10} max={60000} width={72} value={info.frames[info.active]?.ms ?? 100} onchange={(v) => ed.setFrameDuration(v)} />
    {/key}
    <span class="dim">{t('timeline.fps', { n: fps })}</span>
    <span class="dim">{t('timeline.total', { s: (info.total / 1000).toFixed(2) })}</span>
    <span class="vsep"></span>
    <button class="ib" title={t('timeline.newFrame')} aria-label={t('timeline.newFrame')} onclick={() => ed.addFrame(false)}><Icon id="frame-new" size={18} /></button>
    <button class="ib" title={t('timeline.duplicateFrame')} aria-label={t('timeline.duplicateFrame')} onclick={() => ed.addFrame(true)}><Icon id="frame-duplicate" size={18} /></button>
    <button class="ib" title={t('timeline.deleteFrame')} aria-label={t('timeline.deleteFrame')} onclick={() => ed.deleteFrames()}><Icon id="frame-delete" size={18} /></button>
    <button class="ib" title={t('timeline.addTag')} aria-label={t('timeline.addTag')} onclick={newTag}><Icon id="tag" size={18} /></button>
    <button class="ib" title={t('timeline.link')} aria-label={t('timeline.link')} disabled={!ed.frameRange} onclick={() => ed.linkCels()}><Icon id="cel-link" size={18} /></button>
    <span class="vsep"></span>
    <button class="ib" class:on={ed.onion.on} title={t('timeline.onion')} aria-label={t('timeline.onion')} aria-pressed={ed.onion.on} onclick={() => (ed.onion = { ...ed.onion, on: !ed.onion.on })}><Icon id="onion" size={18} /></button>
    {#if ed.onion.on}
      <NumberField label={t('timeline.onionBefore')} min={0} max={8} width={46} value={ed.onion.before} onchange={(v) => (ed.onion = { ...ed.onion, before: v })} />
      <NumberField label={t('timeline.onionAfter')} min={0} max={8} width={46} value={ed.onion.after} onchange={(v) => (ed.onion = { ...ed.onion, after: v })} />
      <NumberField label={t('timeline.onionOpacity')} unit={t('units.percent')} min={5} max={100} width={58} value={ed.onion.opacity} onchange={(v) => (ed.onion = { ...ed.onion, opacity: v })} />
    {/if}
  </div>

  <div class="strip">
    <div class="inner" style:width="{info.frames.length * CELL + 8}px">
      {#if info.tags.length}
        <div class="tags">
          {#each info.tags as tg (tg.id)}
            <button
              class="tagbar"
              style:left="{tg.from * CELL + 4}px"
              style:width="{(tg.to - tg.from + 1) * CELL - 2}px"
              style:--tc={tg.color}
              title={tg.name}
              onclick={() => { ed.frameRange = [tg.from, tg.to]; ed.setFrame(tg.from); }}
              ondblclick={() => (tagEdit = tg.id)}
              oncontextmenu={(e) => { e.preventDefault(); menu = { x: e.clientX, y: e.clientY, tag: tg.id }; }}>
              {#if tagEdit === tg.id}
                <TextField value={tg.name} width={Math.max(60, (tg.to - tg.from + 1) * CELL - 12)} autofocus label={t('timeline.tagRename')} oncommit={(v) => { tagEdit = null; if (v.trim()) ed.editTag(tg.id, { name: v.trim() }); }} oncancel={() => (tagEdit = null)} />
              {:else}
                {tg.name}
              {/if}
            </button>
          {/each}
        </div>
      {/if}
      <div class="cells">
        {#each info.frames as f, i (f.id)}
          <div
            class="cell"
            class:on={i === info.active}
            class:range={inRange(i)}
            class:drop={dropAt === i && dragFrom !== null && dragFrom !== i}
            data-frame={i}
            role="button"
            tabindex="-1"
            aria-label={t('timeline.frameN', { n: i + 1 })}
            onpointerdown={(e) => cellDown(e, i)}
            oncontextmenu={(e) => { e.preventDefault(); if (!inRange(i)) { ed.frameRange = null; ed.setFrame(i); } menu = { x: e.clientX, y: e.clientY, frame: i }; }}>
            <span class="no">{i + 1}</span>
            <canvas width="40" height="40" use:thumb={{ i, rev: ed.rev + ed.histRev * 100000 }}></canvas>
            <span class="ms">{f.ms}</span>
            <i class="cel {f.cel}" title={t(`timeline.cel_${f.cel}`)}></i>
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>

{#if menu}
  <div class="tctx" role="menu" use:fit style:left="{menu.x}px" style:top="{menu.y}px">
    {#if menu.tag}
      {@const id = menu.tag}
      <button role="menuitem" onclick={() => act(() => (tagEdit = id))}>{t('timeline.tagRename')}</button>
      <button role="menuitem" onclick={() => act(() => { const r = ed.frameRange ?? [info.active, info.active]; ed.editTag(id, { from: Math.min(r[0], r[1]), to: Math.max(r[0], r[1]) }); })}>{t('timeline.tagToRange')}</button>
      <div class="colors">
        {#each settings.v.labelColors as c, i (i)}
          <button class="lc" style:--c={c} aria-label={t('labels.n', { n: i + 1 })} onclick={() => act(() => ed.editTag(id, { color: c }))}></button>
        {/each}
      </div>
      <hr />
      <button role="menuitem" class="danger" onclick={() => act(() => ed.editTag(id, null))}>{t('timeline.tagDelete')}</button>
    {:else}
      <button role="menuitem" onclick={() => act(() => ed.addFrame(false))}>{t('timeline.newFrame')}</button>
      <button role="menuitem" onclick={() => act(() => ed.addFrame(true))}>{t('timeline.duplicateFrame')}</button>
      <button role="menuitem" onclick={() => act(() => ed.moveFrame(info.active, info.active - 1))}>{t('timeline.moveLeft')}</button>
      <button role="menuitem" onclick={() => act(() => ed.moveFrame(info.active, info.active + 1))}>{t('timeline.moveRight')}</button>
      <button role="menuitem" onclick={() => act(newTag)}>{t('timeline.addTag')}</button>
      {#if ed.frameRange}<button role="menuitem" onclick={() => act(() => ed.linkCels())}>{t('timeline.link')}</button>{/if}
      {#if info.frames[info.active]?.cel === 'linked'}<button role="menuitem" onclick={() => act(() => ed.unlinkCel())}>{t('timeline.unlink')}</button>{/if}
      <button role="menuitem" onclick={() => act(() => ed.setFrameDuration(info.frames[info.active]?.ms ?? 100, true))}>{t('timeline.durationAll')}</button>
      <hr />
      <button role="menuitem" class="danger" onclick={() => act(() => ed.deleteFrames())}>{t('timeline.deleteFrame')}</button>
    {/if}
  </div>
{/if}

<style>
  .tl {
    flex: none;
    min-height: 0;
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--ui-border);
    min-height: 0;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px 6px;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--ui-border);
  }
  .bar :global(.nf) {
    margin-left: 6px;
  }
  .ib {
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 3px;
    background: none;
    color: var(--ui-text);
    cursor: pointer;
  }
  .ib:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ui-text) 10%, transparent);
  }
  .ib.on {
    background: color-mix(in srgb, var(--ui-accent) 28%, transparent);
    border-color: var(--ui-accent);
  }
  .ib:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .vsep {
    width: 1px;
    height: 18px;
    margin: 0 5px;
    background: var(--ui-border);
  }
  .pos {
    min-width: 54px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .dim {
    color: var(--ui-text-dim);
    margin-left: 6px;
    font-variant-numeric: tabular-nums;
  }
  .strip {
    flex: 1;
    min-height: 0;
    overflow-x: auto;
    overflow-y: auto;
    padding: 4px 0 6px;
  }
  .inner {
    position: relative;
  }
  .tags {
    position: relative;
    height: 20px;
    margin-bottom: 3px;
  }
  .tagbar {
    position: absolute;
    top: 0;
    height: 18px;
    padding: 0 6px;
    border: 0;
    border-radius: 3px;
    background: color-mix(in srgb, var(--tc) 70%, transparent);
    color: #fff;
    text-shadow: 0 1px 1px rgba(0, 0, 0, 0.6);
    font-size: 11px;
    text-align: left;
    overflow: hidden;
    white-space: nowrap;
    cursor: pointer;
  }
  .cells {
    display: flex;
    padding: 0 4px;
  }
  .cell {
    position: relative;
    flex: none;
    width: 50px;
    margin-right: 2px;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 2px 0 3px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    cursor: pointer;
    user-select: none;
  }
  .cell:hover {
    background: color-mix(in srgb, var(--ui-text) 6%, transparent);
  }
  .cell.range {
    background: color-mix(in srgb, var(--ui-accent) 16%, transparent);
  }
  .cell.on {
    border-color: var(--ui-accent);
    box-shadow: inset 0 0 0 1px var(--ui-accent);
  }
  .cell.drop {
    box-shadow: inset 3px 0 0 var(--ui-accent);
  }
  .no {
    font-size: 11px;
    line-height: 14px;
    font-variant-numeric: tabular-nums;
  }
  .ms {
    font-size: 10px;
    line-height: 12px;
    color: var(--ui-text-dim);
    font-variant-numeric: tabular-nums;
  }
  canvas {
    width: 40px;
    height: 40px;
    image-rendering: pixelated;
    border-radius: 2px;
  }
  .cel {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
  }
  .cel.filled {
    background: var(--ui-text);
  }
  .cel.empty {
    border: 1px solid var(--ui-text-dim);
  }
  .cel.linked {
    background: var(--ui-accent);
    border-radius: 1px;
  }
  .tctx {
    position: fixed;
    z-index: 60;
    min-width: 190px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
  }
  .tctx > button {
    display: block;
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .tctx > button:hover {
    background: var(--ui-selection);
  }
  .tctx .danger {
    color: var(--ui-danger, #ff6b6b);
  }
  .tctx hr {
    border: 0;
    border-top: 1px solid var(--ui-border);
    margin: 4px 2px;
  }
  .colors {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 3px;
    padding: 4px 6px;
  }
  .lc {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 1px solid rgba(0, 0, 0, 0.35);
    border-radius: 3px;
    background: var(--c);
    cursor: pointer;
  }
</style>
