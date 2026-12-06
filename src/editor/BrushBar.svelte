<script lang="ts">
  // Aseprite-style brush bar at the start of the options bar:
  // brush presets (basic shapes + slots, Alt+1..9), ink, and stabiliser/pen dynamics.
  import { t } from '../i18n';
  import Icon from '../ui/Icon.svelte';
  import Seg from '../ui/Seg.svelte';
  import Slider from '../ui/Slider.svelte';
  import NumberField from '../ui/NumberField.svelte';
  import TextField from '../ui/TextField.svelte';
  import Check from '../ui/Check.svelte';
  import { editor as ed } from './state.svelte';
  import { settings, type Sensor } from './settings.svelte';
  import { footprint, INKS, stamps, type Brush, type Ink } from '../tools/painter';

  let open = $state<'slots' | 'ink' | 'dyn' | null>(null);
  let slotMenu = $state<number | null>(null);
  let renaming = $state<number | null>(null);

  const tool = $derived(ed.leftTool);
  const brushTool = $derived(tool === 'brush' || tool === 'eraser');
  const inkTool = $derived(tool === 'brush' || tool === 'shape' || tool === 'bucket');
  const brush = $derived(ed.brushFor('left'));
  const ink = $derived(ed.inkFor(tool));
  const dyn = $derived(settings.v.dynamics);
  const slots = $derived(settings.v.brushSlots);
  const dynOn = $derived(dyn.size !== 'none' || dyn.opacity !== 'none' || dyn.gradient !== 'none' || ed.smoothing > 0);

  /** Small picture of a brush shape. */
  function thumb(cv: HTMLCanvasElement, arg: { b: Brush; color: number[] | null }) {
    const draw = ({ b, color }: { b: Brush; color: number[] | null }) => {
      const S = 22;
      cv.width = cv.height = S;
      const ctx = cv.getContext('2d')!;
      ctx.clearRect(0, 0, S, S);
      const fp = footprint({ ...b, size: Math.min(b.size, 20) });
      const k = Math.max(1, Math.floor(18 / Math.max(1, ...fp.map((p) => Math.max(Math.abs(p.dx), Math.abs(p.dy)) * 2 + 1))));
      const col = getComputedStyle(cv).color || '#ddd';
      for (const p of fp) {
        ctx.globalAlpha = p.cov;
        ctx.fillStyle = b.keepColors && p.c ? `rgb(${p.c[0]},${p.c[1]},${p.c[2]})` : color ? `rgb(${color[0]},${color[1]},${color[2]})` : col;
        ctx.fillRect(S / 2 + p.dx * k - k / 2, S / 2 + p.dy * k - k / 2, k, k);
      }
      ctx.globalAlpha = 1;
    };
    draw(arg);
    return { update: draw };
  }

  function pickShape(shape: 'circle' | 'square') {
    ed.setBrush('left', { shape });
    open = null;
  }

  function firstEmpty(): number {
    const i = slots.findIndex((s) => !s);
    return i < 0 ? slots.length : i;
  }

  const sensors: Sensor[] = ['pressure', 'velocity'];

  // pressure test pad: shows what the pen sends (line thickness follows the pressure)
  let pad: HTMLCanvasElement | undefined = $state();
  let padLast: { x: number; y: number } | null = null;
  let padInfo = $state<{ kind: string; p: number }>({ kind: '', p: 0 });
  function padDown(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const c = pad?.getContext('2d');
    if (c && pad) c.clearRect(0, 0, pad.width, pad.height);
    padLast = { x: e.offsetX, y: e.offsetY };
    padMove(e);
  }
  function padMove(e: PointerEvent) {
    padInfo = { kind: e.pointerType, p: e.pointerType === 'pen' ? e.pressure : 0 };
    if (!padLast || !pad) return;
    const c = pad.getContext('2d')!;
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) {
      const pr = ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 1;
      c.strokeStyle = '#ff7a45';
      c.lineCap = 'round';
      c.lineWidth = 1 + pr * 14;
      c.beginPath();
      c.moveTo(padLast.x, padLast.y);
      c.lineTo(ev.offsetX, ev.offsetY);
      c.stroke();
      padLast = { x: ev.offsetX, y: ev.offsetY };
    }
  }
  function setSensor(row: 'size' | 'opacity' | 'gradient', s: Sensor) {
    settings.set({ dynamics: { ...dyn, [row]: dyn[row] === s ? 'none' : s } });
  }
  const setDyn = (patch: Partial<typeof dyn>) => settings.set({ dynamics: { ...dyn, ...patch } });

  void stamps;
</script>

<svelte:window
  onpointerdown={(e) => {
    if (!(e.target as HTMLElement).closest?.('.bb')) {
      open = null;
      slotMenu = null;
    }
  }} />

{#if brushTool || inkTool}
  <div class="bb">
    {#if brushTool}
      <div class="wrap">
        <button class="drop" title={t('slots.title')} aria-label={t('slots.title')} aria-expanded={open === 'slots'} onclick={() => ((open = open === 'slots' ? null : 'slots'), (slotMenu = null))}>
          <canvas class="th" use:thumb={{ b: brush, color: null }}></canvas>
          <span class="sz">{brush.size}</span>
          <Icon id="mirror-menu" size={14} />
        </button>
        {#if open === 'slots'}
          <div class="pop slots" role="dialog" aria-label={t('slots.title')}>
            <div class="shapes">
              <button class:on={brush.shape === 'circle'} title={t('brush.circle')} aria-label={t('brush.circle')} onclick={() => pickShape('circle')}><span class="dot"></span></button>
              <button class:on={brush.shape === 'square'} title={t('brush.square')} aria-label={t('brush.square')} onclick={() => pickShape('square')}><span class="sq"></span></button>
              <span class="hint">{t('slots.hint')}</span>
            </div>
            <div class="list">
              {#each slots as s, i (i)}
                <div class="slot" class:empty={!s}>
                  <button
                    class="main"
                    disabled={!s}
                    onclick={() => {
                      ed.loadBrushSlot(i);
                      open = null;
                    }}>
                    {#if s}
                      <canvas class="th" use:thumb={{ b: s.brush, color: s.color }}></canvas>
                      {#if renaming === i}
                        <TextField width={0} autofocus value={s.name} label={t('slots.rename')} oncommit={(v) => { ed.editBrushSlot(i, { name: v.trim() || s.name }); renaming = null; }} oncancel={() => (renaming = null)} />
                      {:else}
                        <span class="nm">{s.name}</span>
                        <span class="meta">{s.brush.size}px {t(`ink.${s.ink}`)}{s.color ? ` ${t('slots.withColor')}` : ''}</span>
                      {/if}
                    {:else}
                      <span class="nm dim">{t('slots.emptyName')}</span>
                    {/if}
                  </button>
                  <span class="key">{i < 9 ? `Alt+${i + 1}` : ''}</span>
                  <button class="more" aria-label={t('slots.menu')} title={t('slots.menu')} onclick={() => (slotMenu = slotMenu === i ? null : i)}><Icon id="mirror-menu" size={14} /></button>
                  {#if slotMenu === i}
                    <div class="smenu" role="menu">
                      <button role="menuitem" onclick={() => { ed.saveBrushSlot(i, false); slotMenu = null; }}>{t('slots.saveHere')}</button>
                      <button role="menuitem" onclick={() => { ed.saveBrushSlot(i, true); slotMenu = null; }}>{t('slots.saveHereColor')}</button>
                      {#if s}
                        <button role="menuitem" onclick={() => { renaming = i; slotMenu = null; }}>{t('slots.rename')}</button>
                        <button role="menuitem" class="danger" onclick={() => { ed.editBrushSlot(i, null); slotMenu = null; }}>{t('slots.clear')}</button>
                      {/if}
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
            <button class="save" onclick={() => ed.saveBrushSlot(firstEmpty(), false)}>{t('slots.saveNew')}</button>
          </div>
        {/if}
      </div>
    {/if}

    {#if inkTool}
      <div class="wrap">
        <button class="drop" title={t('ink.title')} aria-label={t('ink.title')} aria-expanded={open === 'ink'} onclick={() => (open = open === 'ink' ? null : 'ink')}>
          <span class="inklbl">{t(`ink.${ink}`)}</span>
          <Icon id="mirror-menu" size={14} />
        </button>
        {#if open === 'ink'}
          <div class="pop ink" role="menu" aria-label={t('ink.title')}>
            {#each INKS as k (k)}
              <button role="menuitemradio" aria-checked={ink === k} class:on={ink === k} onclick={() => { ed.setInk(tool, k as Ink); open = null; }}>
                <b>{t(`ink.${k}`)}</b><small>{t(`ink.${k}Tip`)}</small>
              </button>
            {/each}
            <div class="sep"></div>
            <div class="pad"><Check label={t('ink.sameAll')} checked={settings.v.inkShared} onchange={(v) => settings.set({ inkShared: v, ...(v ? { inkAll: ink } : {}) })} /></div>
          </div>
        {/if}
      </div>
    {/if}

    {#if brushTool}
      <div class="wrap">
        <button class="drop icon" class:on={dynOn} title={t('dyn.title')} aria-label={t('dyn.title')} aria-expanded={open === 'dyn'} onclick={() => (open = open === 'dyn' ? null : 'dyn')}>
          <Icon id="pressure" size={18} />
          <Icon id="mirror-menu" size={14} />
        </button>
        {#if open === 'dyn'}
          <div class="pop dyn" role="dialog" aria-label={t('dyn.title')}>
            <div class="r">
              <Check label={t('dyn.stabilizer')} checked={ed.smoothing > 0} onchange={(v) => (ed.smoothing = v ? Math.max(3, ed.smoothing) : 0)} />
            </div>
            <div class="r">
              <Seg
                label={t('dyn.stabMode')}
                options={[
                  { value: 'string', label: t('dyn.stabString') },
                  { value: 'average', label: t('dyn.stabAverage') }
                ]}
                value={settings.v.stabilizer.mode}
                onchange={(v) => settings.set({ stabilizer: { ...settings.v.stabilizer, mode: v as 'string' | 'average' } })} />
            </div>
            <div class="r">
              <Slider label={t('dyn.stabStrength')} min={0} max={10} value={ed.smoothing} reset={0} onchange={(v) => (ed.smoothing = v)} />
              <NumberField min={0} max={10} width={54} value={ed.smoothing} onchange={(v) => (ed.smoothing = v)} />
            </div>
            <p class="hint">{t(settings.v.stabilizer.mode === 'string' ? 'dyn.stabStringHint' : 'dyn.stabAverageHint', { px: ed.smoothing * 6 })}</p>
            <div class="r">
              <Check label={t('dyn.stabCatchUp')} checked={settings.v.stabilizer.catchUp} onchange={(v) => settings.set({ stabilizer: { ...settings.v.stabilizer, catchUp: v } })} />
            </div>
            <table>
              <thead><tr><th></th>{#each sensors as s (s)}<th>{t(`dyn.${s}`)}</th>{/each}</tr></thead>
              <tbody>
                {#each ['size', 'opacity', 'gradient'] as const as row (row)}
                  <tr>
                    <th>{t(`dyn.${row}`)}</th>
                    {#each sensors as s (s)}
                      <td><button class="cell" class:on={dyn[row] === s} aria-pressed={dyn[row] === s} aria-label="{t(`dyn.${row}`)} {t(`dyn.${s}`)}" title={t('dyn.pick')} onclick={() => setSensor(row, s)}><span class="box">{dyn[row] === s ? '✓' : ''}</span></button></td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
            <div class="h">{t('dyn.test')}</div>
            <canvas
              class="pad"
              width="300"
              height="70"
              bind:this={pad}
              onpointerdown={padDown}
              onpointermove={padMove}
              onpointerup={() => (padLast = null)}
              onpointerleave={() => (padLast = null)}></canvas>
            <p class="testline" class:ok={padInfo.kind === 'pen' && padInfo.p > 0}>
              {#if padInfo.kind === 'pen'}{padInfo.p > 0 ? t('dyn.testPen', { p: Math.round(padInfo.p * 100) }) : t('dyn.testNoPressure')}{:else if padInfo.kind === 'mouse'}{t('dyn.testMouse')}{:else if padInfo.kind === 'touch'}{t('dyn.testTouch')}{:else}{t('dyn.testHint')}{/if}
            </p>
            <div class="h">{t('dyn.range')}</div>
            <div class="r"><span class="l">{t('dyn.minSize')}</span><Slider label={t('dyn.minSize')} min={1} max={64} value={dyn.minSize} reset={1} onchange={(v) => setDyn({ minSize: v })} /><NumberField min={1} max={64} width={54} unit={t('units.px')} value={dyn.minSize} onchange={(v) => setDyn({ minSize: v })} /></div>
            <div class="r"><span class="l">{t('dyn.minOpacity')}</span><Slider label={t('dyn.minOpacity')} min={0} max={100} value={dyn.minOpacity} reset={20} onchange={(v) => setDyn({ minOpacity: v })} /><NumberField min={0} max={100} width={54} unit="%" value={dyn.minOpacity} onchange={(v) => setDyn({ minOpacity: v })} /></div>
            <div class="h">{t('dyn.sensor')}</div>
            <div class="r"><span class="l">{t('dyn.pLow')}</span><Slider label={t('dyn.pLow')} min={0} max={95} value={dyn.pLow} reset={5} onchange={(v) => setDyn({ pLow: Math.min(v, dyn.pHigh - 5) })} /><NumberField min={0} max={95} width={54} unit="%" value={dyn.pLow} onchange={(v) => setDyn({ pLow: Math.min(v, dyn.pHigh - 5) })} /></div>
            <div class="r"><span class="l">{t('dyn.pHigh')}</span><Slider label={t('dyn.pHigh')} min={5} max={100} value={dyn.pHigh} reset={95} onchange={(v) => setDyn({ pHigh: Math.max(v, dyn.pLow + 5) })} /><NumberField min={5} max={100} width={54} unit="%" value={dyn.pHigh} onchange={(v) => setDyn({ pHigh: Math.max(v, dyn.pLow + 5) })} /></div>
            <div class="r"><span class="l">{t('dyn.velMax')}</span><Slider label={t('dyn.velMax')} min={5} max={200} value={dyn.velMax} reset={60} onchange={(v) => setDyn({ velMax: v })} /><NumberField min={5} max={200} width={54} value={dyn.velMax} onchange={(v) => setDyn({ velMax: v })} /></div>
            <p class="note">{t('dyn.note')}</p>
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .bb {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .wrap {
    position: relative;
  }
  .drop {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 4px 0 6px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    cursor: pointer;
  }
  .drop:hover,
  .drop[aria-expanded='true'] {
    border-color: var(--ui-text-dim);
  }
  .drop.on {
    border-color: var(--ui-accent);
    color: var(--ui-accent);
  }
  .th {
    width: 22px;
    height: 22px;
    color: var(--ui-text);
    image-rendering: pixelated;
  }
  .sz {
    min-width: 22px;
    font-variant-numeric: tabular-nums;
  }
  .inklbl {
    min-width: 64px;
    text-align: left;
  }
  .pop {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 70;
    padding: 6px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    white-space: normal;
  }
  .slots {
    width: 320px;
  }
  .shapes {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-bottom: 6px;
    border-bottom: 1px dashed var(--ui-border);
    margin-bottom: 6px;
  }
  .shapes button {
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .shapes button.on {
    border-color: var(--ui-accent);
    background: color-mix(in srgb, var(--ui-accent) 20%, var(--ui-input-bg));
  }
  .dot,
  .sq {
    width: 16px;
    height: 16px;
    background: var(--ui-text);
  }
  .dot {
    border-radius: 50%;
  }
  .hint {
    flex: 1;
    color: var(--ui-text-dim);
    font-size: 11px;
    padding-left: 4px;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 360px;
    overflow-y: auto;
  }
  .slot {
    position: relative;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 6px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    text-align: left;
    cursor: pointer;
  }
  .main:disabled {
    cursor: default;
    opacity: 0.7;
  }
  .main:not(:disabled):hover {
    border-color: var(--ui-accent);
  }
  .nm {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    color: var(--ui-text-dim);
    font-size: 11px;
    white-space: nowrap;
  }
  .dim {
    color: var(--ui-text-dim);
  }
  .key {
    width: 40px;
    color: var(--ui-text-dim);
    font-size: 11px;
    text-align: center;
  }
  .more {
    width: 24px;
    height: 30px;
    display: grid;
    place-items: center;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    cursor: pointer;
  }
  .smenu {
    position: absolute;
    right: 0;
    top: 32px;
    z-index: 80;
    min-width: 170px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.4);
  }
  .smenu button,
  .ink > button {
    display: block;
    width: 100%;
    padding: 5px 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text);
    text-align: left;
    cursor: pointer;
  }
  .smenu button:hover,
  .ink > button:hover {
    background: var(--ui-selection);
  }
  .smenu .danger {
    color: var(--ui-danger, #ff6b6b);
  }
  .save {
    width: 100%;
    margin-top: 6px;
    height: 28px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    cursor: pointer;
  }
  .ink {
    width: 280px;
  }
  .ink > button.on {
    background: color-mix(in srgb, var(--ui-accent) 18%, transparent);
  }
  .ink small {
    display: block;
    color: var(--ui-text-dim);
    font-size: 11px;
    line-height: 1.35;
  }
  .sep {
    border-top: 1px dashed var(--ui-border);
    margin: 4px 2px;
  }
  .pad {
    padding: 2px 6px;
  }
  .dyn {
    width: 330px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .r {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .l {
    width: 86px;
    flex: none;
    color: var(--ui-text-dim);
  }
  .h {
    margin-top: 4px;
    color: var(--ui-accent);
    font-size: 11px;
  }
  table {
    border-collapse: separate;
    border-spacing: 3px;
    margin: 4px 0;
  }
  th {
    font-weight: 500;
    color: var(--ui-text-dim);
    text-align: left;
    padding-right: 6px;
  }
  thead th {
    text-align: center;
  }
  .cell {
    width: 84px;
    height: 26px;
    display: grid;
    place-items: center;
    border: 0;
    background: none;
    color: var(--ui-text);
    cursor: pointer;
  }
  .cell .box {
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--ui-text-dim);
    border-radius: 4px;
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
  }
  .cell:hover .box {
    border-color: var(--ui-text);
  }
  .cell.on .box {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: #fff;
  }
  .pad {
    width: 100%;
    height: 70px;
    border: 1px dashed var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    touch-action: none;
    cursor: crosshair;
  }
  .testline {
    margin: 3px 0 6px;
    font-size: 11.5px;
    color: var(--ui-text-dim);
  }
  .testline.ok {
    color: #4ade80;
  }
  .note {
    margin: 4px 0 0;
    color: var(--ui-text-dim);
    font-size: 11px;
    line-height: 1.4;
  }
</style>
