<script lang="ts">
  // The colour picker used everywhere (like Photoshop / Premiere): a big saturation and brightness
  // square, a vertical hue strip, new and old colour, and H S B / R G B / hex fields.
  // Changes are reported live through onchange. Hue is kept while the colour is grey or black.
  import { t } from '../i18n';
  import NumberField from './NumberField.svelte';
  import { hsvToRgb, rgbToHsv, parseHex } from '../model/color';

  type RGB = [number, number, number];
  let {
    rgb,
    onchange,
    old,
    size = 220
  }: {
    rgb: RGB;
    onchange: (c: RGB) => void;
    /** the colour before this edit, shown under the new one (click it to go back) */
    old?: RGB;
    /** side of the square in pixels */
    size?: number;
  } = $props();

  let hsv = $state(rgbToHsv(0, 0, 0));
  let last: RGB = [-1, -1, -1];
  $effect(() => {
    // follow outside changes without losing the hue of greys
    if (rgb[0] !== last[0] || rgb[1] !== last[1] || rgb[2] !== last[2]) {
      hsv = rgbToHsv(rgb[0], rgb[1], rgb[2], hsv.h);
      last = [rgb[0], rgb[1], rgb[2]];
    }
  });

  function setHsv(next: { h: number; s: number; v: number }) {
    hsv = { h: Math.max(0, Math.min(360, next.h)) % 360, s: Math.max(0, Math.min(1, next.s)), v: Math.max(0, Math.min(1, next.v)) };
    const c = hsvToRgb(hsv);
    last = c;
    onchange(c);
  }
  function setRgb(c: RGB) {
    hsv = rgbToHsv(c[0], c[1], c[2], hsv.h);
    last = c;
    onchange(c);
  }

  function drag(e: PointerEvent, fn: (fx: number, fy: number) => void) {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const at = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
    };
    at(e);
    el.onpointermove = at;
    el.onpointerup = () => (el.onpointermove = el.onpointerup = null);
  }

  const hue = $derived(`hsl(${hsv.h} 100% 50%)`);
  const now = $derived(`rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`);
  const hex = $derived(rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase());
  let hexText = $state('');
  $effect(() => {
    hexText = hex;
  });
  function commitHex() {
    const c = parseHex(hexText);
    if (c) setRgb([c[0], c[1], c[2]]);
    else hexText = hex;
  }
  function keyNudge(e: KeyboardEvent, fn: (dx: number, dy: number) => void) {
    const step = e.shiftKey ? 0.1 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    fn(d[0], d[1]);
  }
</script>

<div class="cp" style:--sq="{size}px">
  <div
    class="sq"
    style:background="linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, {hue})"
    role="slider"
    tabindex="0"
    aria-label={t('colorPicker.square')}
    aria-valuenow={Math.round(hsv.s * 100)}
    onpointerdown={(e) => drag(e, (fx, fy) => setHsv({ ...hsv, s: fx, v: 1 - fy }))}
    onkeydown={(e) => keyNudge(e, (dx, dy) => setHsv({ ...hsv, s: hsv.s + dx, v: hsv.v - dy }))}>
    <span class="ring" style:left="{hsv.s * 100}%" style:top="{(1 - hsv.v) * 100}%" style:border-color={hsv.v > 0.55 && hsv.s < 0.45 ? '#000' : '#fff'}></span>
  </div>
  <div
    class="hue"
    role="slider"
    tabindex="0"
    aria-label={t('colorPicker.hue')}
    aria-valuenow={Math.round(hsv.h)}
    onpointerdown={(e) => drag(e, (_fx, fy) => setHsv({ ...hsv, h: (1 - fy) * 359.99 }))}
    onkeydown={(e) => keyNudge(e, (_dx, dy) => setHsv({ ...hsv, h: hsv.h - dy * 360 }))}>
    <span class="arrow" style:top="{(1 - hsv.h / 360) * 100}%"></span>
  </div>
  <div class="side">
    <div class="swatches" title={t('colorPicker.newOld')}>
      <span class="new" style:background={now}></span>
      {#if old}
        <button class="old" style:background="rgb({old[0]} {old[1]} {old[2]})" aria-label={t('colorPicker.old')} title={t('colorPicker.old')} onclick={() => setRgb([...old] as RGB)}></button>
      {/if}
    </div>
    <div class="fields">
      {#key Math.round(hsv.h) + ':' + Math.round(hsv.s * 100) + ':' + Math.round(hsv.v * 100)}
        <NumberField label="H" unit="°" min={0} max={360} width={62} labelWidth={14} value={Math.round(hsv.h)} onchange={(v) => setHsv({ ...hsv, h: v % 360 })} />
        <NumberField label="S" unit="%" min={0} max={100} width={62} labelWidth={14} value={Math.round(hsv.s * 100)} onchange={(v) => setHsv({ ...hsv, s: v / 100 })} />
        <NumberField label="B" unit="%" min={0} max={100} width={62} labelWidth={14} value={Math.round(hsv.v * 100)} onchange={(v) => setHsv({ ...hsv, v: v / 100 })} />
      {/key}
      <span class="gap"></span>
      {#key rgb.join(',')}
        <NumberField label="R" min={0} max={255} width={62} labelWidth={14} value={rgb[0]} onchange={(v) => setRgb([v, rgb[1], rgb[2]])} />
        <NumberField label="G" min={0} max={255} width={62} labelWidth={14} value={rgb[1]} onchange={(v) => setRgb([rgb[0], v, rgb[2]])} />
        <NumberField label="B" min={0} max={255} width={62} labelWidth={14} value={rgb[2]} onchange={(v) => setRgb([rgb[0], rgb[1], v])} />
      {/key}
      <label class="hex">
        <span>#</span>
        <input
          aria-label={t('colorPicker.hex')}
          spellcheck="false"
          maxlength="7"
          bind:value={hexText}
          onblur={commitHex}
          onkeydown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitHex();
            }
          }} />
      </label>
    </div>
  </div>
</div>

<style>
  .cp {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }
  .sq {
    position: relative;
    width: var(--sq);
    height: var(--sq);
    flex: none;
    border: 1px solid var(--ui-border);
    border-radius: 2px;
    cursor: crosshair;
    touch-action: none;
  }
  .ring {
    position: absolute;
    width: 12px;
    height: 12px;
    margin: -7px 0 0 -7px;
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45);
    pointer-events: none;
  }
  .hue {
    position: relative;
    width: 20px;
    height: var(--sq);
    flex: none;
    border: 1px solid var(--ui-border);
    border-radius: 2px;
    background: linear-gradient(to top, #f00 0%, #ff0 16.66%, #0f0 33.33%, #0ff 50%, #00f 66.66%, #f0f 83.33%, #f00 100%);
    cursor: ns-resize;
    touch-action: none;
  }
  .arrow {
    position: absolute;
    left: -7px;
    right: -7px;
    height: 0;
    pointer-events: none;
  }
  .arrow::before,
  .arrow::after {
    content: '';
    position: absolute;
    top: -5px;
    border: 5px solid transparent;
  }
  .arrow::before {
    left: -3px;
    border-left-color: var(--ui-text);
  }
  .arrow::after {
    right: -3px;
    border-right-color: var(--ui-text);
  }
  .sq:focus-visible,
  .hue:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 2px;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }
  .swatches {
    display: flex;
    flex-direction: column;
    width: 72px;
    border: 1px solid var(--ui-border);
    border-radius: 2px;
    overflow: hidden;
  }
  .swatches span,
  .swatches button {
    height: 30px;
    border: 0;
    padding: 0;
  }
  .swatches button {
    cursor: pointer;
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .gap {
    height: 4px;
  }
  .hex {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 4px;
  }
  .hex span {
    width: 14px;
    color: var(--ui-text-dim);
  }
  .hex input {
    width: 62px;
    height: 24px;
    padding: 0 6px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    font-family: var(--ui-mono, monospace);
    text-transform: uppercase;
  }
</style>
