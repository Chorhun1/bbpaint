<script lang="ts">
  // One colour channel: name, gradient bar, number box and −/+ buttons (SPEC 4.6).
  import NumberField from '../../ui/NumberField.svelte';
  import { t } from '../../i18n';

  let {
    label,
    value,
    min = 0,
    max = 255,
    decimals = 0,
    step = 1,
    gradient,
    checker = false,
    onchange
  }: {
    label: string;
    value: number;
    min?: number;
    max?: number;
    decimals?: number;
    step?: number;
    gradient: string;
    checker?: boolean;
    onchange: (v: number) => void;
  } = $props();

  let bar: HTMLDivElement;
  function down(e: PointerEvent) {
    bar.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = bar.getBoundingClientRect();
      const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      const v = min + f * (max - min);
      const p = 10 ** decimals;
      onchange(Math.round(v * p) / p);
    };
    move(e);
    bar.onpointermove = move;
    bar.onpointerup = bar.onpointercancel = () => (bar.onpointermove = null);
  }
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
</script>

<div class="cs">
  <span class="n">{label}</span>
  <div class="bar" class:checker bind:this={bar} role="slider" tabindex="-1" aria-label={label} aria-valuenow={value} onpointerdown={down}>
    <span class="grad" style:background={gradient}></span>
    <i style:left="{((value - min) / (max - min)) * 100}%"></i>
  </div>
  <NumberField {min} {max} {decimals} {step} width={50} {value} onchange={(v) => onchange(v)} />
  <button class="pm" title={t('color.decrease')} aria-label={t('color.decrease')} onclick={() => onchange(clamp(+(value - step).toFixed(decimals)))}>−</button>
  <button class="pm" title={t('color.increase')} aria-label={t('color.increase')} onclick={() => onchange(clamp(+(value + step).toFixed(decimals)))}>+</button>
</div>

<style>
  .cs {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .n {
    width: 14px;
    flex: none;
    color: var(--ui-text-dim);
    text-align: center;
  }
  .bar {
    position: relative;
    flex: 1;
    min-width: 40px;
    height: 12px;
    border-radius: 6px;
    cursor: pointer;
    touch-action: none;
  }
  .bar.checker {
    background: repeating-conic-gradient(#999 0 25%, #ddd 0 50%) 0 0 / 8px 8px;
  }
  .grad {
    position: absolute;
    inset: 0;
    border-radius: 6px;
  }
  .bar i {
    position: absolute;
    top: -3px;
    width: 8px;
    height: 18px;
    margin-left: -4px;
    border: 2px solid #fff;
    border-radius: 3px;
    box-shadow: 0 0 0 1px #000;
    pointer-events: none;
  }
  .pm {
    width: 18px;
    height: var(--ui-control-h);
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    color: var(--ui-text-dim);
    cursor: pointer;
    flex: none;
    line-height: 1;
  }
  .pm:hover {
    color: var(--ui-text);
  }
</style>
