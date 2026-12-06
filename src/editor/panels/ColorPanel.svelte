<script lang="ts">
  // Colour picker (SPEC 4.6): shape area on top (HSV square or wheel), channel sliders below
  // (RGB / HSV / linear), alpha, HEX and recent colours. The picker edits `pickerTarget`,
  // which changes only when the user clicks a colour box.
  import { t } from '../../i18n';
  import { editor as ed } from '../state.svelte';
  import { settings } from '../settings.svelte';
  import { hsvToRgb, rgbToHsv, toHex, parseHex, rgbToOklch, oklchToRgb, oklchToRgbRaw, type RGBA, type LCh } from '../../model/color';
  import Check from '../../ui/Check.svelte';
  import TextField from '../../ui/TextField.svelte';
  import Icon from '../../ui/Icon.svelte';
  import ColorSlider from './ColorSlider.svelte';

  let area: HTMLCanvasElement;
  let width = $state(240);
  let hsv = $state({ h: 0, s: 0, v: 0 });
  let lch = $state<LCh>({ L: 0.5, C: 0.1, h: 0 });
  let live = $state(false);
  const C_MAX = 0.33;
  let lastSynced = '';

  const target = $derived(ed.pickerTarget === 'left' ? ed.leftColor : ed.rightColor);
  const hex = $derived(toHex(target));
  const shape = $derived(settings.v.colorPickerShape);
  const tab = $derived(settings.v.colorSliderTab);
  const size = $derived(Math.max(120, Math.min(width - 16, 340)));
  const round = $derived(shape === 'wheel' || shape === 'vhs' || shape === 'okwheel');
  const areaH = $derived(round ? Math.min(size, 200) : Math.round(size * 0.42));

  // Follow outside changes (eyedropper, palette, swap) without losing the hue of greys.
  $effect(() => {
    const c = target;
    const key = c.join(',');
    if (key === lastSynced) return;
    lastSynced = key;
    hsv = rgbToHsv(c[0], c[1], c[2], hsv.h);
    lch = rgbToOklch(c[0], c[1], c[2], lch.h);
  });

  $effect(() => {
    const { h, s, v } = hsv;
    const ctx = area?.getContext('2d');
    if (!ctx) return;
    void lch;
    const w = (area.width = round ? areaH : size), hh = (area.height = areaH);
    ctx.clearRect(0, 0, w, hh);
    if (shape !== 'square' && shape !== 'wheel') {
      drawOther(ctx, w, hh);
      return;
    }
    if (shape === 'square') {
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
      marker(ctx, s * w, (1 - v) * hh);
    } else {
      // hue around the circle, saturation from the centre, value applied over it
      const r = w / 2;
      const img = ctx.createImageData(w, w);
      for (let y = 0; y < w; y++)
        for (let x = 0; x < w; x++) {
          const dx = x + 0.5 - r, dy = y + 0.5 - r;
          const d = Math.hypot(dx, dy) / r;
          if (d > 1) continue;
          const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
          // drawn at full brightness so the wheel never turns black; brightness is the bar below
          const [cr, cg, cb] = hsvToRgb({ h: hue, s: d, v: 1 });
          const i = (y * w + x) * 4;
          img.data[i] = cr;
          img.data[i + 1] = cg;
          img.data[i + 2] = cb;
          img.data[i + 3] = d > 0.985 ? Math.round((1 - d) * 255 * 66) : 255;
        }
      ctx.putImageData(img, 0, 0);
      const a = (h * Math.PI) / 180;
      marker(ctx, r + Math.cos(a) * s * r, r + Math.sin(a) * s * r);
    }
  });

  /** VHS circle and the OK shapes are drawn pixel by pixel. */
  function drawOther(ctx: CanvasRenderingContext2D, w: number, hh: number) {
    const img = ctx.createImageData(w, hh);
    const r = w / 2;
    for (let y = 0; y < hh; y++)
      for (let x = 0; x < w; x++) {
        let c: [number, number, number] | null = null;
        let a = 255;
        if (round) {
          const dx = x + 0.5 - r, dy = y + 0.5 - r;
          const d = Math.hypot(dx, dy) / r;
          if (d > 1) continue;
          if (d > 0.985) a = Math.round((1 - d) * 255 * 66);
          const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
          c = shape === 'vhs' ? hsvToRgb({ h: hue, s: hsv.s < 0.04 ? 1 : hsv.s, v: d }) : oklchToRgbRaw({ L: lch.L < 0.08 ? 0.7 : lch.L, C: d * C_MAX, h: hue });
        } else {
          const hue = (x / w) * 360, f = 1 - y / hh;
          c = shape === 'okhs' ? oklchToRgbRaw({ L: lch.L, C: f * C_MAX, h: hue }) : oklchToRgbRaw({ L: f, C: lch.C, h: hue });
        }
        const i = (y * w + x) * 4;
        if (!c) {
          // outside what a screen can show: grey hatch
          const v = (x + y) % 6 < 3 ? 70 : 90;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        } else {
          img.data[i] = c[0];
          img.data[i + 1] = c[1];
          img.data[i + 2] = c[2];
        }
        img.data[i + 3] = a;
      }
    ctx.putImageData(img, 0, 0);
    const rr = w / 2;
    if (shape === 'vhs') marker(ctx, rr + Math.cos((hsv.h * Math.PI) / 180) * hsv.v * rr, rr + Math.sin((hsv.h * Math.PI) / 180) * hsv.v * rr);
    else if (shape === 'okwheel') marker(ctx, rr + Math.cos((lch.h * Math.PI) / 180) * (lch.C / C_MAX) * rr, rr + Math.sin((lch.h * Math.PI) / 180) * (lch.C / C_MAX) * rr);
    else if (shape === 'okhs') marker(ctx, (lch.h / 360) * w, (1 - lch.C / C_MAX) * hh);
    else marker(ctx, (lch.h / 360) * w, (1 - lch.L) * hh);
  }

  function applyLch(next: LCh, alpha = target[3]) {
    lch = next;
    const [r, g, b] = oklchToRgb(next);
    hsv = rgbToHsv(r, g, b, hsv.h);
    setRgba([r, g, b, alpha]);
  }

  function marker(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000';
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  function setRgba(c: RGBA) {
    lastSynced = c.join(',');
    ed.setColor(ed.pickerTarget, c);
    if (live) ed.liveRecolor(c);
  }
  function applyHsv(next: { h: number; s: number; v: number }, alpha = target[3]) {
    hsv = next;
    const [r, g, b] = hsvToRgb(next);
    setRgba([r, g, b, alpha]);
  }

  function drag(el: HTMLElement, fn: (x: number, y: number) => void) {
    return (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 2) return;
      // left button changes the left colour, right button the right colour
      const side = e.button === 2 ? 'right' : 'left';
      if (ed.pickerTarget !== side) {
        ed.pickerTarget = side;
        const c = side === 'left' ? ed.leftColor : ed.rightColor;
        lastSynced = c.join(',');
        hsv = rgbToHsv(c[0], c[1], c[2], hsv.h);
        lch = rgbToOklch(c[0], c[1], c[2], lch.h);
      }
      el.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const r = el.getBoundingClientRect();
        fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
      };
      move(e);
      el.onpointermove = move;
      el.onpointerup = el.onpointercancel = () => {
        el.onpointermove = null;
        if (live) ed.finishRecolor();
      };
    };
  }
  function onArea(x: number, y: number) {
    const polar = () => {
      const dx = x - 0.5, dy = y - 0.5;
      return { d: Math.min(1, Math.hypot(dx, dy) * 2), h: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360 };
    };
    if (shape === 'square') applyHsv({ ...hsv, s: x, v: 1 - y });
    else if (shape === 'vhs') {
      const q = polar();
      applyHsv({ ...hsv, h: q.h, v: q.d, s: hsv.s < 0.04 ? 1 : hsv.s });
    } else if (shape === 'okwheel') {
      const q = polar();
      applyLch({ ...lch, h: q.h, C: q.d * C_MAX, L: lch.L < 0.08 ? 0.7 : lch.L });
    } else if (shape === 'okhs') applyLch({ ...lch, h: x * 359.9, C: (1 - y) * C_MAX });
    else if (shape === 'okhl') applyLch({ ...lch, h: x * 359.9, L: 1 - y });
    else {
      const dx = x - 0.5, dy = y - 0.5;
      const d = Math.min(1, Math.hypot(dx, dy) * 2);
      const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
      // picking on the wheel while the colour is black would change nothing visible
      applyHsv({ ...hsv, h, s: d, v: hsv.v < 0.04 ? 1 : hsv.v });
    }
  }

  let sideBar: HTMLDivElement | undefined = $state();

  const toLin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const fromLin = (l: number) => {
    const v = l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, v)) * 255);
  };
  const rgbCss = (r: number, g: number, b: number) => `rgb(${r},${g},${b})`;
  const setChannel = (k: 0 | 1 | 2, v: number) => {
    const c = [...target] as RGBA;
    c[k] = Math.round(v);
    setRgba(c);
  };
  const setLin = (k: 0 | 1 | 2, v: number) => {
    const c = [...target] as RGBA;
    c[k] = fromLin(v);
    setRgba(c);
  };
  const hueGrad = 'linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';

  const SHAPES = ['square', 'wheel', 'vhs', 'okhs', 'okhl', 'okwheel'] as const;
  let shapeMenu = $state(false);

  function pickRecent(e: MouseEvent, h: string, right: boolean) {
    e.preventDefault();
    const c = parseHex(h);
    if (c) ed.setColor(right ? 'right' : 'left', c);
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    if (shapeMenu && !(e.target as HTMLElement).closest('.shapes')) shapeMenu = false;
  }}
  onkeydown={(e) => {
    if (shapeMenu && e.key === 'Escape') shapeMenu = false;
  }} />

<div class="pb" bind:clientWidth={width}>
  <div class="row">
    <button class="box" class:ed={ed.pickerTarget === 'left'} title={t('color.left')} aria-label={t('color.left')} onclick={() => (ed.pickerTarget = 'left')}>
      <i style:background="rgba({ed.leftColor[0]},{ed.leftColor[1]},{ed.leftColor[2]},{ed.leftColor[3] / 255})"></i>
      <span class="tab l"></span>
    </button>
    <button class="swap" title={t('color.swap')} aria-label={t('color.swap')} onclick={() => ed.swapColors()}>
      <Icon id="color-swap" size={16} />
    </button>
    <button class="box" class:ed={ed.pickerTarget === 'right'} title={t('color.right')} aria-label={t('color.right')} onclick={() => (ed.pickerTarget = 'right')}>
      <i style:background="rgba({ed.rightColor[0]},{ed.rightColor[1]},{ed.rightColor[2]},{ed.rightColor[3] / 255})"></i>
      <span class="tab r"></span>
    </button>
    <span class="editing">{t(ed.pickerTarget === 'left' ? 'color.editingLeft' : 'color.editingRight')}</span>
    <span class="shapes">
      <button
        class="shapebtn"
        title={t('color.shapeTip', { name: t(`color.shape_${shape}`) })}
        aria-label={t('color.shape')}
        aria-haspopup="menu"
        aria-expanded={shapeMenu}
        onclick={() => (shapeMenu = !shapeMenu)}>
        <i class="shp {shape}"></i>
        <svg viewBox="0 0 8 8" width="8" height="8" aria-hidden="true"><path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.3" /></svg>
      </button>
      {#if shapeMenu}
        <div class="shapemenu" role="menu">
          {#each SHAPES as v (v)}
            <button
              role="menuitemradio"
              aria-checked={shape === v}
              class:on={shape === v}
              onclick={() => {
                settings.set({ colorPickerShape: v });
                shapeMenu = false;
              }}>
              <i class="shp {v}"></i>{t(`color.shape_${v}`)}
            </button>
          {/each}
        </div>
      {/if}
    </span>
  </div>

  <div class="shape" class:wheel={shape === 'wheel'}>
    <canvas class="area" class:round style:width="{round ? areaH : size}px" style:height="{areaH}px" bind:this={area} onpointerdown={(e) => drag(area, onArea)(e)} oncontextmenu={(e) => e.preventDefault()}></canvas>
  </div>
  {#if shape === 'vhs'}
    {@const s1 = hsvToRgb({ h: hsv.h, s: 1, v: hsv.v })}
    <div class="bar" oncontextmenu={(e) => e.preventDefault()} bind:this={sideBar} role="slider" tabindex="-1" aria-label={t('color.saturation')} aria-valuenow={Math.round(hsv.s * 100)} style:background="linear-gradient(90deg, {rgbCss(hsvToRgb({ h: hsv.h, s: 0, v: hsv.v })[0], hsvToRgb({ h: hsv.h, s: 0, v: hsv.v })[1], hsvToRgb({ h: hsv.h, s: 0, v: hsv.v })[2])}, {rgbCss(s1[0], s1[1], s1[2])})" onpointerdown={(e) => drag(sideBar!, (x) => applyHsv({ ...hsv, s: x }))(e)}>
      <i style:left="{hsv.s * 100}%"></i>
    </div>
  {:else if shape === 'okhs' || shape === 'okwheel'}
    <div class="bar" oncontextmenu={(e) => e.preventDefault()} bind:this={sideBar} role="slider" tabindex="-1" aria-label={t('color.lightness')} aria-valuenow={Math.round(lch.L * 100)} style:background="linear-gradient(90deg, #000, #fff)" onpointerdown={(e) => drag(sideBar!, (x) => applyLch({ ...lch, L: x }))(e)}>
      <i style:left="{lch.L * 100}%"></i>
    </div>
  {:else if shape === 'okhl'}
    {@const c1 = oklchToRgb({ ...lch, C: C_MAX })}
    <div class="bar" oncontextmenu={(e) => e.preventDefault()} bind:this={sideBar} role="slider" tabindex="-1" aria-label={t('color.chroma')} aria-valuenow={Math.round((lch.C / C_MAX) * 100)} style:background="linear-gradient(90deg, #888, {rgbCss(c1[0], c1[1], c1[2])})" onpointerdown={(e) => drag(sideBar!, (x) => applyLch({ ...lch, C: x * C_MAX }))(e)}>
      <i style:left="{(lch.C / C_MAX) * 100}%"></i>
    </div>
  {:else if shape === 'square'}
    <div class="bar" oncontextmenu={(e) => e.preventDefault()} bind:this={sideBar} role="slider" tabindex="-1" aria-label={t('color.hue')} aria-valuenow={Math.round(hsv.h)} style:background={hueGrad} onpointerdown={(e) => drag(sideBar!, (x) => applyHsv({ ...hsv, h: x * 359.9 }))(e)}>
      <i style:left="{(hsv.h / 360) * 100}%"></i>
    </div>
  {:else}
    {@const full = hsvToRgb({ h: hsv.h, s: hsv.s, v: 1 })}
    <div class="bar" oncontextmenu={(e) => e.preventDefault()} bind:this={sideBar} role="slider" tabindex="-1" aria-label={t('color.value')} aria-valuenow={Math.round(hsv.v * 100)} style:background="linear-gradient(90deg, #000, {rgbCss(full[0], full[1], full[2])})" onpointerdown={(e) => drag(sideBar!, (x) => applyHsv({ ...hsv, v: x }))(e)}>
      <i style:left="{hsv.v * 100}%"></i>
    </div>
  {/if}

  <div class="tabs" role="tablist">
    {#each [['rgb', 'RGB'], ['hsv', 'HSV'], ['linear', t('color.linear')]] as [id, name] (id)}
      <button role="tab" aria-selected={tab === id} class:on={tab === id} title={id === 'linear' ? t('color.linearTip') : name} onclick={() => settings.set({ colorSliderTab: id as 'rgb' | 'hsv' | 'linear' })}>{name}</button>
    {/each}
  </div>
  <div class="sliders">
    {#if tab === 'rgb'}
      <ColorSlider label="R" value={target[0]} gradient="linear-gradient(90deg, {rgbCss(0, target[1], target[2])}, {rgbCss(255, target[1], target[2])})" onchange={(v) => setChannel(0, v)} />
      <ColorSlider label="G" value={target[1]} gradient="linear-gradient(90deg, {rgbCss(target[0], 0, target[2])}, {rgbCss(target[0], 255, target[2])})" onchange={(v) => setChannel(1, v)} />
      <ColorSlider label="B" value={target[2]} gradient="linear-gradient(90deg, {rgbCss(target[0], target[1], 0)}, {rgbCss(target[0], target[1], 255)})" onchange={(v) => setChannel(2, v)} />
    {:else if tab === 'hsv'}
      <ColorSlider label="H" value={Math.round(hsv.h)} max={359} gradient={hueGrad} onchange={(v) => applyHsv({ ...hsv, h: v })} />
      {@const s0 = hsvToRgb({ h: hsv.h, s: 0, v: hsv.v })}
      {@const s1 = hsvToRgb({ h: hsv.h, s: 1, v: hsv.v })}
      <ColorSlider label="S" value={Math.round(hsv.s * 100)} max={100} gradient="linear-gradient(90deg, {rgbCss(s0[0], s0[1], s0[2])}, {rgbCss(s1[0], s1[1], s1[2])})" onchange={(v) => applyHsv({ ...hsv, s: v / 100 })} />
      {@const v1 = hsvToRgb({ h: hsv.h, s: hsv.s, v: 1 })}
      <ColorSlider label="V" value={Math.round(hsv.v * 100)} max={100} gradient="linear-gradient(90deg, #000, {rgbCss(v1[0], v1[1], v1[2])})" onchange={(v) => applyHsv({ ...hsv, v: v / 100 })} />
    {:else}
      <ColorSlider label="R" value={+toLin(target[0]).toFixed(3)} max={1} decimals={3} step={0.01} gradient="linear-gradient(90deg, {rgbCss(0, target[1], target[2])}, {rgbCss(255, target[1], target[2])})" onchange={(v) => setLin(0, v)} />
      <ColorSlider label="G" value={+toLin(target[1]).toFixed(3)} max={1} decimals={3} step={0.01} gradient="linear-gradient(90deg, {rgbCss(target[0], 0, target[2])}, {rgbCss(target[0], 255, target[2])})" onchange={(v) => setLin(1, v)} />
      <ColorSlider label="B" value={+toLin(target[2]).toFixed(3)} max={1} decimals={3} step={0.01} gradient="linear-gradient(90deg, {rgbCss(target[0], target[1], 0)}, {rgbCss(target[0], target[1], 255)})" onchange={(v) => setLin(2, v)} />
    {/if}
    <ColorSlider label="A" value={target[3]} checker gradient="linear-gradient(90deg, transparent, {rgbCss(target[0], target[1], target[2])})" onchange={(v) => setRgba([target[0], target[1], target[2], Math.round(v)])} />
  </div>

  <div class="hexrow">
    <span class="dim">{t('color.hex')}</span>
    {#key hex}
      <TextField
        width={96}
        value={hex}
        label={t('color.hex')}
        oncommit={(v) => {
          const c = parseHex(v);
          if (c) setRgba(c);
          else ed.toast('color.badHex');
        }} />
    {/key}
  </div>

  {#if ed.tabs.length && ed.doc.selection}
    <Check label={t('color.liveRecolor')} checked={live} onchange={(v) => { live = v; if (!v) ed.finishRecolor(); }} />
  {/if}

  {#if settings.v.recentColors.length}
    <div class="recent" aria-label={t('color.recent')}>
      <span class="dim">{t('color.recent')}</span>
      <div class="sw">
        {#each settings.v.recentColors as h (h)}
          <button style:--c={h} title={t('color.recentTip', { hex: h })} aria-label={h} onclick={(e) => pickRecent(e, h, false)} oncontextmenu={(e) => pickRecent(e, h, true)}></button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .pb {
    padding: var(--ui-gap);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .box {
    position: relative;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 0 0 / 8px 8px;
    cursor: pointer;
    flex: none;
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
    width: 20px;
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
    color: var(--ui-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .shapes {
    margin-left: auto;
    position: relative;
    display: flex;
    flex: none;
  }
  .shapebtn {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 5px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .shapebtn:hover,
  .shapebtn[aria-expanded='true'] {
    border-color: var(--ui-accent);
    color: var(--ui-text);
  }
  .shapemenu {
    position: absolute;
    right: 0;
    top: 28px;
    z-index: 30;
    min-width: 190px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
  }
  .shapemenu button {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }
  .shapemenu button:hover {
    background: var(--ui-selection);
  }
  .shapemenu button.on {
    color: var(--ui-accent);
  }
  /* small pictures of each picker shape */
  .shp {
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: 2px;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.25);
  }
  .shp.square,
  .shp.vhs {
    background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, #f22);
  }
  .shp.vhs {
    box-shadow: inset 0 -4px 0 #888;
  }
  .shp.okhs,
  .shp.okhl {
    background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #f44, #ec3, #3c6, #39f, #b4f, #f44);
  }
  .shp.okhl {
    background: linear-gradient(to bottom, #fff, transparent 45%, transparent 55%, #000), linear-gradient(to right, #f44, #ec3, #3c6, #39f, #b4f, #f44);
  }
  .shp.wheel,
  .shp.okwheel {
    border-radius: 50%;
    background: radial-gradient(circle, #fff 0 22%, transparent 62%), conic-gradient(#f22, #ff2, #2f2, #2ff, #22f, #f2f, #f22);
  }
  .shp.okwheel {
    background: radial-gradient(circle, #888 0 22%, transparent 62%), conic-gradient(#f55, #ec4, #4c7, #4af, #b5f, #f55);
  }
  .shape {
    display: flex;
    justify-content: center;
  }
  .area {
    border-radius: 3px;
    cursor: crosshair;
    touch-action: none;
    display: block;
  }
  .area.round {
    border-radius: 50%;
  }
  .bar {
    position: relative;
    height: 12px;
    border-radius: 6px;
    cursor: pointer;
    touch-action: none;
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
  .tabs {
    display: flex;
    gap: 1px;
    border-bottom: 1px solid var(--ui-border);
  }
  .tabs button {
    padding: 3px 10px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .tabs button.on {
    color: var(--ui-text);
    border-bottom-color: var(--ui-accent);
  }
  .sliders {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .hexrow,
  .recent {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .recent {
    align-items: flex-start;
  }
  .dim {
    color: var(--ui-text-dim);
    flex: none;
    min-width: 30px;
  }
  .recent .dim {
    padding-top: 2px;
  }
  .sw {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
  }
  .sw button {
    width: 16px;
    height: 16px;
    padding: 0;
    border: 1px solid rgba(0, 0, 0, 0.35);
    border-radius: 2px;
    background: linear-gradient(var(--c), var(--c)), repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 0 0 / 6px 6px;
    cursor: pointer;
  }
</style>
