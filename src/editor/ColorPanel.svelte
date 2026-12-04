<script lang="ts">
  // Colour picker (SPEC 4.6): HSV square with hue and alpha bars, HEX, left/right colours.
  // The picker edits `pickerTarget`, which changes only when the user clicks a colour box.
  import { t } from '../i18n';
  import { editor as ed } from './editor.svelte';
  import { hsvToRgb, rgbToHsv, toHex, parseHex, type RGBA } from '../model/color';
  import TextField from '../ui/TextField.svelte';
  import Icon from '../ui/Icon.svelte';

  let sv: HTMLCanvasElement;
  let hsv = $state({ h: 0, s: 0, v: 0 });
  let lastSynced = '';

  const target = $derived(ed.pickerTarget === 'left' ? ed.leftColor : ed.rightColor);
  const hex = $derived(toHex(target));

  // Follow outside changes (eyedropper, palette, swap) without losing the hue of greys.
  $effect(() => {
    const c = target;
    const key = c.join(',');
    if (key === lastSynced) return;
    lastSynced = key;
    hsv = rgbToHsv(c[0], c[1], c[2], hsv.h);
  });

  $effect(() => {
    const { h, s, v } = hsv;
    const ctx = sv?.getContext('2d');
    if (!ctx) return;
    const w = sv.width, hh = sv.height;
    ctx.fillStyle = `hsl(${h}, 100%, 50%)`;
    ctx.fillRect(0, 0, w, hh);
    let g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#fff');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, hh);
    g = ctx.createLinearGradient(0, 0, 0, hh);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, '#000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, hh);
    const x = s * w, y = (1 - v) * hh;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000';
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.stroke();
  });

  function apply(alpha = target[3]) {
    const [r, g, b] = hsvToRgb(hsv);
    const c: RGBA = [r, g, b, alpha];
    lastSynced = c.join(',');
    ed.setColor(ed.pickerTarget, c);
  }

  function drag(el: HTMLElement, fn: (x: number, y: number) => void) {
    return (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const r = el.getBoundingClientRect();
        fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
      };
      move(e);
      el.onpointermove = move;
      el.onpointerup = el.onpointercancel = () => (el.onpointermove = null);
    };
  }

  let hueBar: HTMLDivElement;
  let alphaBar: HTMLDivElement;
</script>

<section class="panel">
  <h2 class="ph">{t('color.title')}</h2>
  <div class="pb">
    <div class="row">
      <button class="box" class:ed={ed.pickerTarget === 'left'} title={t('color.left')} aria-label={t('color.left')} onclick={() => (ed.pickerTarget = 'left')}>
        <i style:background="rgba({ed.leftColor[0]},{ed.leftColor[1]},{ed.leftColor[2]},{ed.leftColor[3] / 255})"></i>
        <span class="tab l"></span>
      </button>
      <button class="swap" title={t('color.swap')} aria-label={t('color.swap')} onclick={() => ed.swapColors()}>
        <Icon id="color-swap" size={14} />
      </button>
      <button class="box" class:ed={ed.pickerTarget === 'right'} title={t('color.right')} aria-label={t('color.right')} onclick={() => (ed.pickerTarget = 'right')}>
        <i style:background="rgba({ed.rightColor[0]},{ed.rightColor[1]},{ed.rightColor[2]},{ed.rightColor[3] / 255})"></i>
        <span class="tab r"></span>
      </button>
      <span class="editing">{t(ed.pickerTarget === 'left' ? 'color.editingLeft' : 'color.editingRight')}</span>
    </div>

    <canvas
      class="sv"
      width="232"
      height="120"
      bind:this={sv}
      onpointerdown={(e) =>
        drag(sv, (x, y) => {
          hsv = { ...hsv, s: x, v: 1 - y };
          apply();
        })(e)}></canvas>

    <div
      class="bar hue"
      bind:this={hueBar}
      role="slider"
      tabindex="-1"
      aria-label={t('color.hue')}
      aria-valuenow={Math.round(hsv.h)}
      onpointerdown={(e) =>
        drag(hueBar, (x) => {
          hsv = { ...hsv, h: x * 359.9 };
          apply();
        })(e)}>
      <i style:left="{(hsv.h / 360) * 100}%"></i>
    </div>
    <div
      class="bar alpha checker"
      bind:this={alphaBar}
      role="slider"
      tabindex="-1"
      aria-label={t('color.alpha')}
      aria-valuenow={target[3]}
      onpointerdown={(e) => drag(alphaBar, (x) => apply(Math.round(x * 255)))(e)}>
      <span style:background="linear-gradient(90deg, transparent, rgb({target[0]},{target[1]},{target[2]}))"></span>
      <i style:left="{(target[3] / 255) * 100}%"></i>
    </div>

    <div class="hexrow">
      <span class="dim">{t('color.hex')}</span>
      {#key hex}
        <TextField
          width={110}
          value={hex}
          label={t('color.hex')}
          oncommit={(v) => {
            const c = parseHex(v);
            if (c) ed.setColor(ed.pickerTarget, c);
            else ed.toast('color.badHex');
          }} />
      {/key}
      <span class="dim">{t('color.alphaValue', { value: target[3] })}</span>
    </div>
  </div>
</section>

<style>
  .panel {
    border-bottom: 1px solid var(--ui-border);
  }
  .ph {
    margin: 0;
    height: var(--ui-panel-head-h);
    display: flex;
    align-items: center;
    padding: 0 var(--ui-gap);
    font-size: 1em;
    font-weight: 600;
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
  }
  .pb {
    padding: var(--ui-gap);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .box {
    position: relative;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 0 0 / 8px 8px;
    cursor: pointer;
  }
  .box i {
    position: absolute;
    inset: 0;
    border-radius: 2px;
  }
  .box.ed {
    outline: 2px solid var(--ui-text);
    outline-offset: 1px;
  }
  .tab {
    position: absolute;
    top: -1px;
    bottom: -1px;
    width: 3px;
  }
  .tab.l {
    left: -1px;
    background: var(--ui-tool-left);
  }
  .tab.r {
    right: -1px;
    background: var(--ui-tool-right);
  }
  .swap {
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .swap:hover {
    color: var(--ui-text);
    background: var(--ui-panel-head);
  }
  .editing {
    margin-left: auto;
    color: var(--ui-text-dim);
  }
  .sv {
    width: 100%;
    height: 120px;
    border-radius: 3px;
    cursor: crosshair;
    touch-action: none;
  }
  .bar {
    position: relative;
    height: 12px;
    border-radius: 6px;
    cursor: pointer;
    touch-action: none;
  }
  .hue {
    background: linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  }
  .checker {
    background: repeating-conic-gradient(#999 0 25%, #ddd 0 50%) 0 0 / 8px 8px;
  }
  .alpha span {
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
  .hexrow {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .dim {
    color: var(--ui-text-dim);
  }
</style>
