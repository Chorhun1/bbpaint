<script lang="ts">
  // Slider bar for a number. Drag to change (Shift: fine steps), double-click to reset.
  // For ranges around zero the fill grows from the middle.
  let {
    value,
    min,
    max,
    step = 1,
    reset,
    label,
    onchange
  }: { value: number; min: number; max: number; step?: number; reset?: number; label?: string; onchange: (v: number) => void } = $props();

  let bar: HTMLDivElement;
  const span = $derived(max - min || 1);
  const pos = $derived(Math.max(0, Math.min(1, (value - min) / span)));
  const zero = $derived(min < 0 && max > 0 ? (0 - min) / span : 0);
  const left = $derived(Math.min(zero, pos)), width = $derived(Math.abs(pos - zero));

  const snap = (v: number) => {
    const s = Math.round(v / step) * step;
    return Math.max(min, Math.min(max, Number(s.toFixed(4))));
  };

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    bar.setPointerCapture(e.pointerId);
    const r = bar.getBoundingClientRect();
    const startX = e.clientX, startV = value;
    let fine = false;
    const move = (ev: PointerEvent) => {
      if (ev.shiftKey) {
        // fine: a whole bar's drag covers a tenth of the range
        if (!fine) fine = true;
        onchange(snap(startV + ((ev.clientX - startX) / r.width) * span * 0.1));
      } else onchange(snap(min + ((ev.clientX - r.left) / r.width) * span));
    };
    move(e);
    bar.onpointermove = move;
    bar.onpointerup = bar.onpointercancel = () => (bar.onpointermove = null);
  }

  function key(e: KeyboardEvent) {
    const k = e.shiftKey ? step * 10 : step;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onchange(snap(value + k));
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onchange(snap(value - k));
    else return;
    e.preventDefault();
  }
</script>

<div
  class="sl"
  bind:this={bar}
  role="slider"
  tabindex="0"
  aria-label={label}
  aria-valuemin={min}
  aria-valuemax={max}
  aria-valuenow={value}
  onpointerdown={down}
  onkeydown={key}
  ondblclick={() => reset !== undefined && onchange(reset)}>
  <div class="fill" style:left="{left * 100}%" style:width="{width * 100}%"></div>
  {#if zero > 0}<div class="mid" style:left="{zero * 100}%"></div>{/if}
  <div class="knob" style:left="{pos * 100}%"></div>
</div>

<style>
  .sl {
    position: relative;
    flex: 1;
    min-width: 60px;
    height: 22px;
    cursor: ew-resize;
    touch-action: none;
    outline: none;
  }
  .sl::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 9px;
    height: 4px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--ui-text) 16%, transparent);
  }
  .fill {
    position: absolute;
    top: 9px;
    height: 4px;
    border-radius: 2px;
    background: var(--ui-accent);
  }
  .mid {
    position: absolute;
    top: 6px;
    width: 1px;
    height: 10px;
    background: var(--ui-text-dim);
  }
  .knob {
    position: absolute;
    top: 4px;
    width: 14px;
    height: 14px;
    margin-left: -7px;
    border-radius: 50%;
    background: var(--ui-text);
    border: 2px solid var(--ui-accent);
    box-sizing: border-box;
  }
  .sl:focus-visible .knob {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--ui-accent) 40%, transparent);
  }
</style>
