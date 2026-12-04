<script lang="ts">
  // Effect window (SPEC 4.9): change the values while the canvas shows the result, then apply
  // (one undo step) or cancel. Works inside the selection when there is one.
  import { onDestroy, untrack } from 'svelte';
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Check from '../../ui/Check.svelte';
  import Seg from '../../ui/Seg.svelte';
  import Select from '../../ui/Select.svelte';
  import { editor as ed } from '../state.svelte';
  import { palettes } from '../palette.svelte';
  import { Transaction } from '../../model/history';
  import { celOf, type PixelLayer } from '../../model/doc';
  import { applyEffect, curveLut, DEFAULTS, type EffectId, type Params } from '../../model/effects';
  import { gridToImage } from '../../model/pixels';
  import { toHex, parseHex, type RGBA } from '../../model/color';
  import type { Image } from '../../io/png';
  import type { TileGrid } from '../../model/tiles';

  let { id, onclose }: { id: EffectId; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let p = $state<Params>(JSON.parse(JSON.stringify(DEFAULTS[id])));
  let scope = $state<'layer' | 'selected'>('layer');
  let frames = $state<'current' | 'all'>('current');
  const anim = ed.doc.mode === 'animation' && ed.doc.frames.length > 1;
  const sel = ed.doc.selection;
  // svelte-ignore state_referenced_locally
  if (id === 'radialShadow') {
    p.cx = Math.round(ed.doc.width / 2);
    p.cy = Math.round(ed.doc.height / 2);
  }
  // svelte-ignore state_referenced_locally
  const tx = new Transaction(`effects.${id}`);
  const originals = new Map<TileGrid, Image>();
  let applied = false;

  function targets(): TileGrid[] {
    const layers: PixelLayer[] = scope === 'layer' ? (ed.drawableLayer() ? [ed.activeNode as PixelLayer] : []) : ed.editableSelectedLayers();
    const out: TileGrid[] = [];
    const d = ed.doc;
    const keep = d.activeFrame;
    const fr = frames === 'all' ? d.frames.map((_, i) => i) : [keep];
    for (const i of fr) {
      d.activeFrame = i;
      for (const l of layers) out.push(celOf(d, l).grid);
    }
    d.activeFrame = keep;
    return out;
  }

  function preview() {
    tx.revert(ed.markDirty);
    const pal = palettes.colors();
    for (const g of targets()) {
      let src = originals.get(g);
      if (!src) originals.set(g, (src = gridToImage(g)));
      const res = applyEffect(id, src, p, pal);
      const W = g.width;
      for (let y = 0; y < g.height; y++)
        for (let x = 0; x < W; x++) {
          if (sel && !sel.mask[y * W + x]) continue;
          const i = (y * W + x) * 4;
          if (res.data[i] === src.data[i] && res.data[i + 1] === src.data[i + 1] && res.data[i + 2] === src.data[i + 2] && res.data[i + 3] === src.data[i + 3]) continue;
          tx.touchPixel(g, x, y);
          g.write(x, y, res.data.subarray(i, i + 4));
        }
      ed.markDirty(g, { x: 0, y: 0, w: g.width, h: g.height });
    }
  }

  let raf = 0;
  $effect(() => {
    JSON.stringify(p);
    void scope;
    void frames;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => untrack(preview));
  });

  function apply() {
    cancelAnimationFrame(raf);
    preview();
    applied = true;
    ed.commit(tx);
    onclose();
  }
  onDestroy(() => {
    cancelAnimationFrame(raf);
    if (!applied) tx.revert(ed.markDirty);
  });

  const color = (k: string) => toHex(p[k] as RGBA, false);
  const setColor = (k: string, hex: string) => (p[k] = parseHex(hex) ?? (p[k] as RGBA));
  const num = (k: string) => p[k] as number;

  // ---------- curves editor ----------
  let curveCanvas: HTMLCanvasElement | undefined = $state();
  const ch = $derived(p.channel as string);
  $effect(() => {
    const c = curveCanvas;
    if (id !== 'curves' || !c) return;
    const pts = p[ch] as number[][];
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 200, 200);
    ctx.strokeStyle = 'rgba(128,128,128,0.35)';
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 50, 0);
      ctx.lineTo(i * 50, 200);
      ctx.moveTo(0, i * 50);
      ctx.lineTo(200, i * 50);
      ctx.stroke();
    }
    const lut = curveLut(pts);
    ctx.strokeStyle = ch === 'r' ? '#ff5050' : ch === 'g' ? '#50d060' : ch === 'b' ? '#5090ff' : '#ddd';
    ctx.beginPath();
    for (let v = 0; v < 256; v++) {
      const x = (v / 255) * 200, y = 200 - (lut[v] / 255) * 200;
      if (v) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#fff';
    for (const [x, y] of pts) ctx.fillRect((x / 255) * 200 - 3, 200 - (y / 255) * 200 - 3, 6, 6);
  });
  function curveDown(e: PointerEvent) {
    const c = curveCanvas!;
    const r = c.getBoundingClientRect();
    const toV = (ev: PointerEvent) => [Math.round(Math.max(0, Math.min(255, ((ev.clientX - r.left) / r.width) * 255))), Math.round(Math.max(0, Math.min(255, (1 - (ev.clientY - r.top) / r.height) * 255)))];
    const pts = (p[ch] as number[][]).map((q) => [...q]);
    const [vx, vy] = toV(e);
    let i = pts.findIndex(([x, y]) => Math.abs(x - vx) < 10 && Math.abs(y - vy) < 14);
    if (e.button === 2) {
      // right-click removes a point (the two ends stay)
      if (i > 0 && i < pts.length - 1) pts.splice(i, 1);
      p[ch] = pts;
      return;
    }
    if (i < 0) {
      pts.push([vx, vy]);
      pts.sort((a, b) => a[0] - b[0]);
      i = pts.findIndex((q) => q[0] === vx && q[1] === vy);
    }
    p[ch] = pts;
    c.setPointerCapture(e.pointerId);
    c.onpointermove = (ev) => {
      const [x, y] = toV(ev);
      const list = (p[ch] as number[][]).map((q) => [...q]);
      const lo = i > 0 ? list[i - 1][0] + 1 : 0, hi = i < list.length - 1 ? list[i + 1][0] - 1 : 255;
      list[i] = [i === 0 ? 0 : i === list.length - 1 ? 255 : Math.max(lo, Math.min(hi, x)), y];
      p[ch] = list;
    };
    c.onpointerup = () => (c.onpointermove = null);
  }
  const ditherOptions = (['none', 'bayer2', 'bayer4', 'bayer8', 'checker', 'floyd'] as const).map((d) => ({ value: d, label: t(d === 'floyd' ? 'effects.floyd' : `gradient.d_${d}`) }));
</script>

<Dialog title={t(`effects.${id}`)} {onclose} onapply={apply} width={420}>
  <div class="row">
    <span class="lbl">{t('effects.scope')}</span>
    <Seg label={t('effects.scope')} options={[{ value: 'layer', label: t('effects.scopeLayer') }, { value: 'selected', label: t('effects.scopeSelected') }]} value={scope} onchange={(v) => (scope = v as 'layer' | 'selected')} />
  </div>
  {#if anim}
    <div class="row">
      <span class="lbl">{t('effects.frames')}</span>
      <Seg label={t('effects.frames')} options={[{ value: 'current', label: t('effects.framesCurrent') }, { value: 'all', label: t('effects.framesAll') }]} value={frames} onchange={(v) => (frames = v as 'current' | 'all')} />
    </div>
  {/if}
  {#if sel}<p class="note">{t('effects.inSelection')}</p>{/if}
  <hr />
  {#if id === 'offset'}
    <div class="row"><span class="lbl">{t('effects.move')}</span><NumberField label="X" unit={t('units.px')} min={-4096} max={4096} width={70} value={num('dx')} onchange={(v) => (p.dx = v)} /><NumberField label="Y" unit={t('units.px')} min={-4096} max={4096} width={70} value={num('dy')} onchange={(v) => (p.dy = v)} /></div>
    <div class="row"><span class="lbl"></span><Check label={t('effects.wrap')} checked={!!p.wrap} onchange={(v) => (p.wrap = v)} /></div>
    <div class="row"><span class="lbl">{t('effects.scale')}</span><NumberField unit={t('units.percent')} min={10} max={1000} width={70} value={num('scale')} onchange={(v) => (p.scale = v)} /></div>
  {:else if id === 'mirror'}
    <div class="row"><span class="lbl"></span><Check label={t('effects.mirrorH')} checked={!!p.h} onchange={(v) => (p.h = v)} /><Check label={t('effects.mirrorV')} checked={!!p.v} onchange={(v) => (p.v = v)} /></div>
  {:else if id === 'rotate'}
    <div class="row"><span class="lbl">{t('effects.angle')}</span><NumberField unit={t('units.degree')} min={-360} max={360} width={70} value={num('angle')} onchange={(v) => (p.angle = v)} />
      {#each [90, 180, 270] as a (a)}<button class="btn" onclick={() => (p.angle = a)}>{a}°</button>{/each}</div>
    <div class="row"><span class="lbl"></span><Check label={t('effects.rotSprite')} checked={!!p.smooth} onchange={(v) => (p.smooth = v)} /></div>
  {:else if id === 'isometric'}
    <div class="row"><span class="lbl">{t('effects.face')}</span><Seg label={t('effects.face')} options={[{ value: 'top', label: t('effects.faceTop') }, { value: 'left', label: t('effects.faceLeft') }, { value: 'right', label: t('effects.faceRight') }]} value={p.face as string} onchange={(v) => (p.face = v)} /></div>
  {:else if id === 'invert'}
    <div class="row"><span class="lbl">{t('effects.channels')}</span>{#each ['r', 'g', 'b', 'a'] as k (k)}<Check label={k.toUpperCase()} checked={!!p[k]} onchange={(v) => (p[k] = v)} />{/each}</div>
  {:else if id === 'hsv'}
    <div class="row"><NumberField label={t('effects.hue')} labelWidth={92} unit={t('units.degree')} min={-180} max={180} width={80} value={num('hue')} onchange={(v) => (p.hue = v)} /></div>
    <div class="row"><NumberField label={t('effects.saturation')} labelWidth={92} unit={t('units.percent')} min={-100} max={100} width={80} value={num('sat')} onchange={(v) => (p.sat = v)} /></div>
    <div class="row"><NumberField label={t('effects.value')} labelWidth={92} unit={t('units.percent')} min={-100} max={100} width={80} value={num('val')} onchange={(v) => (p.val = v)} /></div>
  {:else if id === 'brightness'}
    <div class="row"><NumberField label={t('effects.brightnessV')} labelWidth={92} min={-100} max={100} width={80} value={num('brightness')} onchange={(v) => (p.brightness = v)} /></div>
    <div class="row"><NumberField label={t('effects.contrast')} labelWidth={92} min={-100} max={100} width={80} value={num('contrast')} onchange={(v) => (p.contrast = v)} /></div>
  {:else if id === 'curves'}
    <div class="row"><span class="lbl">{t('effects.channel')}</span><Seg label={t('effects.channel')} options={[{ value: 'rgb', label: 'RGB' }, { value: 'r', label: 'R' }, { value: 'g', label: 'G' }, { value: 'b', label: 'B' }]} value={ch} onchange={(v) => (p.channel = v)} /></div>
    <canvas class="curve" width="200" height="200" bind:this={curveCanvas} onpointerdown={curveDown} oncontextmenu={(e) => e.preventDefault()}></canvas>
    <p class="note">{t('effects.curvesNote')}</p>
  {:else if id === 'palettize'}
    <div class="row"><span class="lbl">{t('gradient.dither')}</span><Select label={t('gradient.dither')} options={ditherOptions} value={p.dither as string} onchange={(v) => (p.dither = v)} /></div>
    <p class="note">{t('effects.palettizeNote', { name: palettes.current?.name ?? '' })}</p>
  {:else if id === 'posterize'}
    <div class="row"><NumberField label={t('effects.levels')} labelWidth={92} min={2} max={32} width={80} value={num('levels')} onchange={(v) => (p.levels = v)} /></div>
    <div class="row"><span class="lbl">{t('gradient.dither')}</span><Select label={t('gradient.dither')} options={ditherOptions} value={p.dither as string} onchange={(v) => (p.dither = v)} /></div>
  {:else if id === 'gradientMap'}
    <div class="row"><span class="lbl">{t('effects.dark')}</span><input type="color" value={color('c0')} oninput={(e) => setColor('c0', (e.currentTarget as HTMLInputElement).value)} />
      <span class="lbl short">{t('effects.light')}</span><input type="color" value={color('c1')} oninput={(e) => setColor('c1', (e.currentTarget as HTMLInputElement).value)} /></div>
    <div class="row"><span class="lbl"></span><Check label={t('effects.midColor')} checked={!!p.mid} onchange={(v) => (p.mid = v)} />{#if p.mid}<input type="color" value={color('cm')} oninput={(e) => setColor('cm', (e.currentTarget as HTMLInputElement).value)} />{/if}</div>
  {:else if id === 'outline'}
    <div class="row"><span class="lbl">{t('effects.color')}</span><input type="color" value={color('color')} oninput={(e) => setColor('color', (e.currentTarget as HTMLInputElement).value)} />
      <Check label={t('effects.gradientColor')} checked={!!p.gradient} onchange={(v) => (p.gradient = v)} />{#if p.gradient}<input type="color" value={color('color2')} oninput={(e) => setColor('color2', (e.currentTarget as HTMLInputElement).value)} />{/if}</div>
    <div class="row"><NumberField label={t('effects.thickness')} labelWidth={92} unit={t('units.px')} min={1} max={8} width={80} value={num('thickness')} onchange={(v) => (p.thickness = v)} /></div>
    <div class="row"><span class="lbl">{t('effects.where')}</span><Seg label={t('effects.where')} options={[{ value: 'outside', label: t('effects.outside') }, { value: 'inside', label: t('effects.inside') }, { value: 'center', label: t('effects.centerLine') }]} value={p.where as string} onchange={(v) => (p.where = v)} /></div>
    <div class="row"><span class="lbl">{t('effects.corners')}</span><Seg label={t('effects.corners')} options={[{ value: 'square', label: t('effects.cornerSquare') }, { value: 'round', label: t('effects.cornerRound') }]} value={p.corners as string} onchange={(v) => (p.corners = v)} /></div>
    <div class="row"><NumberField label={t('effects.alphaThreshold')} labelWidth={92} min={1} max={255} width={80} value={num('threshold')} onchange={(v) => (p.threshold = v)} /></div>
  {:else if id === 'dropShadow'}
    <div class="row"><span class="lbl">{t('effects.color')}</span><input type="color" value={color('color')} oninput={(e) => setColor('color', (e.currentTarget as HTMLInputElement).value)} /></div>
    <div class="row"><NumberField label={t('layers.opacity')} labelWidth={92} unit={t('units.percent')} min={0} max={100} width={80} value={num('opacity')} onchange={(v) => (p.opacity = v)} /></div>
    <div class="row"><span class="lbl">{t('effects.distance')}</span><NumberField label="X" unit={t('units.px')} min={-64} max={64} width={66} value={num('dx')} onchange={(v) => (p.dx = v)} /><NumberField label="Y" unit={t('units.px')} min={-64} max={64} width={66} value={num('dy')} onchange={(v) => (p.dy = v)} /></div>
    <div class="row"><NumberField label={t('effects.blur')} labelWidth={92} unit={t('units.px')} min={0} max={16} width={80} value={num('blur')} onchange={(v) => (p.blur = v)} /></div>
  {:else if id === 'radialShadow'}
    <div class="row"><span class="lbl">{t('effects.centerPoint')}</span><NumberField label="X" unit={t('units.px')} min={-4096} max={4096} width={66} value={num('cx')} onchange={(v) => (p.cx = v)} /><NumberField label="Y" unit={t('units.px')} min={-4096} max={4096} width={66} value={num('cy')} onchange={(v) => (p.cy = v)} /></div>
    <div class="row"><NumberField label={t('effects.length')} labelWidth={92} unit={t('units.px')} min={1} max={64} width={80} value={num('length')} onchange={(v) => (p.length = v)} /></div>
    <div class="row"><span class="lbl">{t('effects.color')}</span><input type="color" value={color('color')} oninput={(e) => setColor('color', (e.currentTarget as HTMLInputElement).value)} /></div>
    <div class="row"><NumberField label={t('layers.opacity')} labelWidth={92} unit={t('units.percent')} min={0} max={100} width={80} value={num('opacity')} onchange={(v) => (p.opacity = v)} /></div>
  {/if}
</Dialog>

<style>
  hr {
    border: 0;
    border-top: 1px solid var(--ui-border);
    margin: 8px 0;
  }
  input[type='color'] {
    width: 34px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: none;
    cursor: pointer;
  }
  .short {
    width: auto !important;
    margin-left: 8px;
  }
  .curve {
    display: block;
    margin: 6px auto;
    width: 200px;
    height: 200px;
    border: 1px solid var(--ui-border);
    background: var(--ui-input-bg);
    cursor: crosshair;
    touch-action: none;
  }
</style>
