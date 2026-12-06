<script lang="ts">
  // Gradient bar with colour stops, used by the gradient, gradient map and outline effects.
  // Click the bar to add a stop, drag a stop to move it, drag it down off the bar (or right-click)
  // to remove it. The picked stop's position and opacity are edited below the bar, and its colour
  // right there in the colour picker (no extra click, like Photoshop's gradient editor).
  import { untrack } from 'svelte';
  import { t } from '../i18n';
  import NumberField from './NumberField.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import Select from './Select.svelte';
  import { stopColor, sortStops, type Stop } from '../model/effects';
  import type { RGBA } from '../model/color';

  let { stops, onchange, left, right }: { stops: Stop[]; onchange: (s: Stop[]) => void; left?: RGBA; right?: RGBA } = $props();

  let picked = $state(0);
  /** colour of the picked stop when it was picked (the picker's 'old' swatch) */
  let pickedFrom = $state<[number, number, number] | null>(null);
  $effect(() => {
    const i = picked;
    // only when another stop is picked, not on every colour change
    untrack(() => {
      const st = stops[Math.min(i, stops.length - 1)];
      pickedFrom = st ? [st.color[0], st.color[1], st.color[2]] : null;
    });
  });
  let bar: HTMLDivElement;
  const sorted = $derived(stops);

  const css = $derived.by(() => {
    const s = sortStops(stops);
    return `linear-gradient(90deg, ${s.map((x) => `rgba(${x.color[0]},${x.color[1]},${x.color[2]},${x.color[3] / 255}) ${(x.pos * 100).toFixed(1)}%`).join(', ')})`;
  });

  const PRESETS: Record<string, Stop[]> = {
    bw: [
      { pos: 0, color: [0, 0, 0, 255] },
      { pos: 1, color: [255, 255, 255, 255] }
    ],
    sunset: [
      { pos: 0, color: [44, 20, 74, 255] },
      { pos: 0.45, color: [214, 64, 92, 255] },
      { pos: 1, color: [255, 205, 112, 255] }
    ],
    fire: [
      { pos: 0, color: [40, 8, 8, 255] },
      { pos: 0.35, color: [190, 30, 20, 255] },
      { pos: 0.7, color: [255, 150, 30, 255] },
      { pos: 1, color: [255, 250, 200, 255] }
    ],
    sea: [
      { pos: 0, color: [10, 20, 60, 255] },
      { pos: 0.5, color: [30, 110, 170, 255] },
      { pos: 1, color: [170, 240, 240, 255] }
    ],
    forest: [
      { pos: 0, color: [16, 32, 24, 255] },
      { pos: 0.5, color: [60, 120, 50, 255] },
      { pos: 1, color: [210, 230, 120, 255] }
    ],
    metal: [
      { pos: 0, color: [40, 44, 56, 255] },
      { pos: 0.4, color: [140, 150, 170, 255] },
      { pos: 0.55, color: [240, 244, 250, 255] },
      { pos: 1, color: [90, 96, 112, 255] }
    ],
    rainbow: [
      { pos: 0, color: [230, 50, 60, 255] },
      { pos: 0.2, color: [250, 160, 40, 255] },
      { pos: 0.4, color: [240, 230, 60, 255] },
      { pos: 0.6, color: [60, 200, 90, 255] },
      { pos: 0.8, color: [50, 120, 230, 255] },
      { pos: 1, color: [150, 60, 200, 255] }
    ],
    fade: [
      { pos: 0, color: [255, 255, 255, 255] },
      { pos: 1, color: [255, 255, 255, 0] }
    ]
  };

  function emit(next: Stop[]) {
    onchange(next.map((s) => ({ pos: Math.max(0, Math.min(1, s.pos)), color: [...s.color] as RGBA })));
  }

  function posOf(e: PointerEvent): number {
    const r = bar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  }

  function barDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const pos = posOf(e);
    const c = [0, 0, 0, 0];
    stopColor(sortStops(stops), pos, c);
    const next = [...stops, { pos, color: c.map(Math.round) as RGBA }];
    picked = next.length - 1;
    emit(next);
  }

  function stopDown(e: PointerEvent, i: number) {
    e.stopPropagation();
    if (e.button === 2) return;
    picked = i;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const r = bar.getBoundingClientRect();
    el.onpointermove = (ev) => {
      const gone = ev.clientY > r.bottom + 34 && stops.length > 2;
      const next = stops.map((s, k) => (k === i ? { ...s, pos: posOf(ev) } : s));
      el.style.opacity = gone ? '0.3' : '';
      emit(next);
    };
    el.onpointerup = (ev) => {
      el.onpointermove = null;
      el.style.opacity = '';
      if (ev.clientY > r.bottom + 34 && stops.length > 2) remove(i);
    };
  }

  function remove(i: number) {
    if (stops.length <= 2) return;
    picked = Math.max(0, i - 1);
    emit(stops.filter((_, k) => k !== i));
  }

  const cur = $derived(sorted[Math.min(picked, sorted.length - 1)]);
</script>

<div class="ge">
  <div class="barwrap">
    <div class="bar" bind:this={bar} role="slider" tabindex="-1" aria-label={t('gradientEditor.bar')} aria-valuenow={Math.round((cur?.pos ?? 0) * 100)} onpointerdown={barDown}>
      <div class="fill" style:background={css}></div>
    </div>
    <div class="marks">
      {#each sorted as s, i (i)}
        <button
          class="mark"
          class:on={i === picked}
          style:left="{s.pos * 100}%"
          style:--c="rgb({s.color[0]},{s.color[1]},{s.color[2]})"
          title={t('gradientEditor.stopTip')}
          aria-label={t('gradientEditor.stop', { n: i + 1 })}
          onpointerdown={(e) => stopDown(e, i)}
          oncontextmenu={(e) => {
            e.preventDefault();
            remove(i);
          }}></button>
      {/each}
    </div>
  </div>
  <div class="row">
    {#if cur}
      {#key picked + ':' + Math.round(cur.pos * 1000) + ':' + cur.color[3]}
        <NumberField label={t('gradientEditor.pos')} unit="%" min={0} max={100} width={64} value={Math.round(cur.pos * 100)} onchange={(v) => emit(stops.map((s, k) => (k === picked ? { ...s, pos: v / 100 } : s)))} />
        <NumberField label={t('gradientEditor.alpha')} min={0} max={255} width={58} value={cur.color[3]} onchange={(v) => emit(stops.map((s, k) => (k === picked ? { ...s, color: [s.color[0], s.color[1], s.color[2], v] as RGBA } : s)))} />
      {/key}
      <button class="btn small" disabled={stops.length <= 2} onclick={() => remove(picked)}>{t('gradientEditor.remove')}</button>
    {/if}
  </div>
  {#if cur}
    <div class="picker">
      <ColorPicker
        size={176}
        rgb={[cur.color[0], cur.color[1], cur.color[2]]}
        old={pickedFrom ?? undefined}
        onchange={(c) => emit(stops.map((s, k) => (k === picked ? { ...s, color: [c[0], c[1], c[2], s.color[3]] as RGBA } : s)))} />
    </div>
  {/if}
  <div class="row">
    <Select
      label={t('gradientEditor.presets')}
      options={[{ value: '', label: t('gradientEditor.presets') }, ...(left && right ? [{ value: 'lr', label: t('gradientEditor.p_lr') }] : []), ...Object.keys(PRESETS).map((k) => ({ value: k, label: t(`gradientEditor.p_${k}`) }))]}
      value=""
      onchange={(v) => {
        if (v === 'lr' && left && right) emit([{ pos: 0, color: [...left] as RGBA }, { pos: 1, color: [...right] as RGBA }]);
        else if (PRESETS[v]) emit(PRESETS[v]);
        picked = 0;
      }} />
    <button class="btn small" onclick={() => emit(stops.map((s) => ({ ...s, pos: 1 - s.pos })))}>{t('gradientEditor.reverse')}</button>
    <button class="btn small" onclick={() => emit(sortStops(stops).map((s, i, a) => ({ ...s, pos: a.length > 1 ? i / (a.length - 1) : 0 })))}>{t('gradientEditor.even')}</button>
  </div>
</div>

<style>
  .ge {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }
  .barwrap {
    padding: 0 7px;
  }
  .bar {
    position: relative;
    height: 26px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 0 0 / 10px 10px;
    cursor: copy;
    overflow: hidden;
  }
  .fill {
    position: absolute;
    inset: 0;
  }
  .marks {
    position: relative;
    height: 16px;
  }
  .mark {
    position: absolute;
    top: 1px;
    width: 12px;
    height: 14px;
    margin-left: -6px;
    padding: 0;
    border: 2px solid var(--ui-text-dim);
    border-radius: 2px 2px 4px 4px;
    background: var(--c);
    cursor: ew-resize;
    touch-action: none;
  }
  .mark::before {
    content: '';
    position: absolute;
    left: 50%;
    top: -6px;
    margin-left: -4px;
    border: 4px solid transparent;
    border-bottom-color: var(--ui-text-dim);
  }
  .mark.on {
    border-color: var(--ui-accent);
  }
  .mark.on::before {
    border-bottom-color: var(--ui-accent);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .picker {
    padding: 8px 0 4px;
    border-top: 1px solid var(--ui-border);
    border-bottom: 1px solid var(--ui-border);
  }
  .small {
    height: 24px;
    padding: 0 8px;
  }
</style>
