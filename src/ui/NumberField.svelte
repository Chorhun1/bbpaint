<script lang="ts">
  // The one number input used everywhere (SPEC 4.16): value and unit sit on the
  // vertical centre line, the unit is inside the box on the right in the dim colour.
  import { t } from '../i18n';
  import { format, parseNumber, scrubValue, stepValue, type NumberRules } from './numberRules';

  let {
    value = $bindable(0),
    label = '',
    unit = '',
    min,
    max,
    step = 1,
    decimals = 0,
    width = 64,
    labelWidth = 0,
    onchange
  }: {
    value?: number;
    label?: string;
    unit?: string;
    min?: number;
    max?: number;
    step?: number;
    decimals?: number;
    width?: number;
    labelWidth?: number;
    onchange?: (v: number) => void;
  } = $props();

  const rules: NumberRules = $derived({ min, max, step, decimals });
  let text = $state('');
  let editing = $state(false);
  let error = $state('');

  $effect(() => {
    if (!editing) text = format(value, decimals);
  });

  function commit(v: number) {
    value = v;
    text = format(v, decimals);
    error = '';
    onchange?.(v);
  }

  function tryCommit() {
    const r = parseNumber(text, rules);
    if (r.ok) commit(r.value);
    else {
      error =
        r.reason === 'outOfRange'
          ? t('fields.outOfRange', { min: min ?? '', max: max ?? '' })
          : t('fields.invalidNumber');
    }
    return r.ok;
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      if (tryCommit()) (e.currentTarget as HTMLInputElement).blur();
    } else if (e.key === 'Escape') {
      text = format(value, decimals);
      error = '';
      (e.currentTarget as HTMLInputElement).blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      commit(stepValue(value, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey, rules));
    }
  }

  function onBlur() {
    editing = false;
    if (!tryCommit()) {
      text = format(value, decimals);
      error = '';
    }
  }

  function onWheel(e: WheelEvent) {
    if (document.activeElement !== e.currentTarget) return;
    e.preventDefault();
    commit(stepValue(value, e.deltaY < 0 ? 1 : -1, e.shiftKey, rules));
  }

  // Dragging left and right on the label or on the box changes the value (Shift: 4 times finer).
  // A click on the box without dragging places the cursor in it for typing.
  let scrub: { x: number; start: number; moved: boolean; box: boolean } | null = $state(null);
  let input = $state<HTMLInputElement>();
  function onLabelDown(e: PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    scrub = { x: e.clientX, start: value, moved: true, box: false };
  }
  function onBoxDown(e: PointerEvent) {
    if (e.button !== 0 || editing) return; // while typing, the mouse selects text as usual
    e.preventDefault(); // no focus yet: it may be a drag
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    scrub = { x: e.clientX, start: value, moved: false, box: true };
  }
  function onScrubMove(e: PointerEvent) {
    if (!scrub) return;
    const dx = e.clientX - scrub.x;
    if (!scrub.moved) {
      if (Math.abs(dx) < 3) return;
      scrub.moved = true;
    }
    const next = scrubValue(scrub.start, e.shiftKey ? dx / 4 : dx, rules);
    if (next !== value) commit(next);
  }
  function onScrubUp() {
    const s = scrub;
    scrub = null;
    if (s?.box && !s.moved) {
      input?.focus();
      input?.select();
    }
  }
</script>

<div class="nf" class:invalid={!!error}>
  {#if label}
    <span
      class="label"
      style:width={labelWidth ? `${labelWidth}px` : undefined}
      role="slider"
      tabindex="-1"
      aria-valuenow={value}
      onpointerdown={onLabelDown}
      onpointermove={onScrubMove}
      onpointerup={onScrubUp}
      onpointercancel={onScrubUp}>{label}</span>
  {/if}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <label
    class="box"
    class:scrubbing={!!scrub?.moved}
    class:editing
    style:width={width ? `${width}px` : undefined}
    class:grow={!width}
    onpointerdown={onBoxDown}
    onpointermove={onScrubMove}
    onpointerup={onScrubUp}
    onpointercancel={onScrubUp}>
    <input
      bind:this={input}
      type="text"
      inputmode="decimal"
      spellcheck="false"
      autocomplete="off"
      aria-label={label}
      aria-invalid={!!error}
      bind:value={text}
      onfocus={(e) => {
        editing = true;
        (e.currentTarget as HTMLInputElement).select();
      }}
      onblur={onBlur}
      onkeydown={onKeydown}
      onwheel={onWheel} />
    {#if unit}<span class="unit">{unit}</span>{/if}
  </label>
  {#if error}<span class="err" role="alert">{error}</span>{/if}
</div>

<style>
  .nf {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--ui-control-h);
  }
  .label {
    color: var(--ui-text-dim);
    cursor: ew-resize;
    white-space: nowrap;
    flex: none;
    overflow: hidden;
    text-overflow: ellipsis;
    line-height: 1;
  }
  .box {
    display: flex;
    align-items: center;
    height: var(--ui-control-h);
    padding: 0 6px;
    gap: 3px;
    background: var(--ui-input-bg);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    cursor: ew-resize;
  }
  .box.editing {
    cursor: text;
  }
  .box:not(.editing) input {
    cursor: ew-resize;
  }
  .box.scrubbing {
    border-color: var(--ui-accent);
  }
  .box.grow {
    flex: 1;
    min-width: 40px;
  }
  .box:focus-within {
    border-color: var(--ui-accent);
  }
  .invalid .box {
    border-color: var(--ui-danger);
  }
  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    outline: 0;
    background: none;
    text-align: right;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    user-select: text;
  }
  .unit {
    flex: none;
    color: var(--ui-text-dim);
    font-size: 0.92em;
    line-height: 1;
  }
  .err {
    position: absolute;
    left: 0;
    top: calc(100% + 3px);
    z-index: 5;
    white-space: nowrap;
    padding: 2px 6px;
    border-radius: var(--ui-radius);
    background: var(--ui-danger);
    color: #fff;
    font-size: 0.92em;
  }
</style>
