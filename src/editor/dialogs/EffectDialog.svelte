<script lang="ts">
  // Effect window (SPEC 4.9). Left: a preview of the whole picture with the effect applied (the
  // canvas shows it too). Some effects are placed right on the preview: drag to rotate, to place
  // a gradient, to move, to aim a shadow. Right: the values. Bottom: what to apply it to.
  // OK records one undo step, Cancel puts everything back.
  import { onDestroy, untrack } from 'svelte';
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Check from '../../ui/Check.svelte';
  import Seg from '../../ui/Seg.svelte';
  import Select from '../../ui/Select.svelte';
  import GradientEditor from '../../ui/GradientEditor.svelte';
  import Slider from '../../ui/Slider.svelte';
  import { editor as ed } from '../state.svelte';
  import { settings } from '../settings.svelte';
  import { palettes } from '../palette.svelte';
  import { Transaction } from '../../model/history';
  import { allPixelLayers, celOf, isEffectivelyLocked, type PixelLayer } from '../../model/doc';
  import { applyEffect, curveLut, CURVE_PRESETS, DEFAULTS, DITHERS, gradientEnds, rotatePivot, type EffectId, type Params, type Stop } from '../../model/effects';
  import { flatten } from '../../model/blend';
  import { gridToImage } from '../../model/pixels';
  import { toHex, parseHex, type RGBA } from '../../model/color';
  import type { Image } from '../../io/png';
  import type { TileGrid } from '../../model/tiles';

  let { id, onclose }: { id: EffectId; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let p = $state<Params>(JSON.parse(JSON.stringify(DEFAULTS[id])));
  type Target = 'cels' | 'frame' | 'frames' | 'project';
  let target = $state<Target>('cels');
  const sel = ed.doc.selection;
  let selOnly = $state(!!sel);
  const W = ed.doc.width, H = ed.doc.height;
  // svelte-ignore state_referenced_locally
  const tx = new Transaction(`effects.${id}`);
  const originals = new Map<TileGrid, Image>();
  /** The picture before the effect (hold "show original" to compare). */
  const before: Image = { width: ed.doc.width, height: ed.doc.height, data: flatten(ed.doc) };
  let comparing = $state(false);
  let applied = false;

  function targets(): TileGrid[] {
    const d = ed.doc;
    const editable = (l: PixelLayer) => !isEffectivelyLocked(d, l);
    const layers = target === 'frame' || target === 'project' ? allPixelLayers(d).filter(editable) : ed.editableSelectedLayers();
    const keep = d.activeFrame;
    const frames = target === 'frames' || target === 'project' ? d.frames.map((_, i) => i) : [keep];
    const out = new Set<TileGrid>();
    for (const i of frames) {
      d.activeFrame = i;
      for (const l of layers) out.add(celOf(d, l).grid);
    }
    d.activeFrame = keep;
    return [...out];
  }

  // ---------- live preview ----------
  let previewImg: Image | null = $state.raw(null);
  function preview() {
    tx.revert(ed.markDirty);
    const pal = palettes.colors();
    const mask = selOnly && sel ? sel.mask : null;
    for (const g of targets()) {
      let src = originals.get(g);
      if (!src) originals.set(g, (src = gridToImage(g)));
      const res = applyEffect(id, src, p, pal);
      const GW = g.width;
      for (let y = 0; y < g.height; y++)
        for (let x = 0; x < GW; x++) {
          if (mask && !mask[y * GW + x]) continue;
          const i = (y * GW + x) * 4;
          if (res.data[i] === src.data[i] && res.data[i + 1] === src.data[i + 1] && res.data[i + 2] === src.data[i + 2] && res.data[i + 3] === src.data[i + 3]) continue;
          tx.touchPixel(g, x, y);
          g.write(x, y, res.data.subarray(i, i + 4));
        }
      ed.markDirty(g, { x: 0, y: 0, w: g.width, h: g.height });
    }
    ed.requestRender();
    previewImg = { width: W, height: H, data: flatten(ed.doc) };
  }

  let raf = 0;
  $effect(() => {
    JSON.stringify(p);
    void target;
    void selOnly;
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
    if (!applied) {
      tx.revert(ed.markDirty);
      ed.requestRender();
    }
  });

  const color = (k: string) => toHex(p[k] as RGBA, false).slice(0, 7);
  const setColor = (k: string, hex: string) => {
    const c = parseHex(hex);
    if (c) p[k] = [c[0], c[1], c[2], (p[k] as RGBA)[3] ?? 255];
  };
  const num = (k: string) => p[k] as number;

  // ---------- preview canvas and handles ----------
  // preview size: drag the corner to resize (remembered), or "big view" to fill the screen
  const maxBox = () => Math.max(220, Math.min(window.innerWidth - 520, window.innerHeight - 250));
  let BOX = $state(Math.min(maxBox(), Math.max(220, settings.v.effectPreviewSize || 300)));
  let small = 300;
  const big = $derived(BOX >= maxBox() - 4);
  const fitK = $derived(Math.min(BOX / W, BOX / H));
  const scale = $derived(fitK >= 1 ? Math.floor(fitK) : fitK);
  const ox = $derived(Math.round((BOX - W * scale) / 2)), oy = $derived(Math.round((BOX - H * scale) / 2));

  function toggleBig() {
    if (big) BOX = Math.min(maxBox(), small);
    else {
      small = BOX;
      BOX = maxBox();
    }
  }

  function gripDown(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, s0 = BOX;
    el.onpointermove = (ev) => (BOX = Math.round(Math.max(220, Math.min(maxBox(), s0 + Math.max(ev.clientX - sx, ev.clientY - sy)))));
    el.onpointerup = () => {
      el.onpointermove = null;
      settings.set({ effectPreviewSize: BOX });
    };
  }
  let pv: HTMLCanvasElement | undefined = $state();
  const work = document.createElement('canvas');
  let checker: CanvasPattern | null = null;

  $effect(() => {
    const c = pv;
    const img = comparing ? before : previewImg;
    JSON.stringify(p);
    void BOX;
    if (!c || !img) return;
    c.width = BOX;
    c.height = BOX;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, BOX, BOX);
    // checkerboard under the picture (one cached pattern)
    if (!checker) {
      const t = document.createElement('canvas');
      t.width = t.height = 16;
      const tc = t.getContext('2d')!;
      tc.fillStyle = '#f2f2f5';
      tc.fillRect(0, 0, 16, 16);
      tc.fillStyle = '#d4d4da';
      tc.fillRect(0, 0, 8, 8);
      tc.fillRect(8, 8, 8, 8);
      checker = ctx.createPattern(t, 'repeat');
    }
    ctx.save();
    ctx.translate(ox, oy);
    ctx.fillStyle = checker!;
    ctx.fillRect(0, 0, W * scale, H * scale);
    ctx.restore();
    work.width = W;
    work.height = H;
    work.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), W, H), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(work, ox, oy, W * scale, H * scale);
    ctx.strokeStyle = 'rgba(128,128,128,0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 0.5, oy - 0.5, W * scale + 1, H * scale + 1);
    if (!comparing) drawHandles(ctx);
  });

  const toScreen = (x: number, y: number): [number, number] => [ox + x * scale, oy + y * scale];
  const toDoc = (e: PointerEvent): [number, number] => {
    const r = pv!.getBoundingClientRect();
    return [(e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale];
  };

  function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, square = false) {
    ctx.beginPath();
    if (square) ctx.rect(x - r, y - r, r * 2, r * 2);
    else ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ff5c39';
    ctx.stroke();
  }

  function drawHandles(ctx: CanvasRenderingContext2D) {
    ctx.lineWidth = 1.5;
    if (id === 'rotate') {
      const [cx, cy] = toScreen(...rotatePivot(p, W, H));
      const a = (num('angle') * Math.PI) / 180;
      const R = Math.min(BOX / 2 - 12, Math.max(W, H) * scale * 0.55);
      const hx = cx + Math.cos(a - Math.PI / 2) * R, hy = cy + Math.sin(a - Math.PI / 2) * R;
      ctx.strokeStyle = 'rgba(255,92,57,0.45)';
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ff5c39';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      dot(ctx, hx, hy, 5);
      dot(ctx, cx, cy, 5, true);
    } else if (id === 'gradient') {
      const [x0, y0, x1, y1] = gradientEnds(p, W, H);
      const [a, b] = toScreen(x0, y0), [c, d] = toScreen(x1, y1);
      ctx.strokeStyle = '#ff5c39';
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (p.type === 'radial' || p.type === 'diamond') {
        const r = Math.hypot(c - a, d - b);
        if (p.type === 'radial') ctx.arc(a, b, r, 0, Math.PI * 2);
        else {
          ctx.moveTo(a + r, b);
          ctx.lineTo(a, b + r);
          ctx.lineTo(a - r, b);
          ctx.lineTo(a, b - r);
          ctx.closePath();
        }
      }
      ctx.moveTo(a, b);
      ctx.lineTo(c, d);
      ctx.stroke();
      ctx.setLineDash([]);
      dot(ctx, a, b, 6);
      dot(ctx, c, d, 5, true);
    } else if (id === 'radialShadow') {
      const [cx, cy] = toScreen(num('cx') < 0 ? W / 2 : num('cx'), num('cy') < 0 ? H / 2 : num('cy'));
      dot(ctx, cx, cy, 6);
    } else if (id === 'dropShadow' || id === 'offset') {
      const [cx, cy] = toScreen(W / 2, H / 2);
      const [ex, ey] = toScreen(W / 2 + num('dx'), H / 2 + num('dy'));
      ctx.strokeStyle = '#ff5c39';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      dot(ctx, ex, ey, 5);
    } else if (id === 'motionBlur') {
      const [cx, cy] = toScreen(W / 2, H / 2);
      const a = (num('angle') * Math.PI) / 180, L = num('length') * scale;
      ctx.strokeStyle = '#ff5c39';
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * L, cy - Math.sin(a) * L);
      ctx.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L);
      ctx.stroke();
      dot(ctx, cx + Math.cos(a) * L, cy + Math.sin(a) * L, 5);
    }
  }

  // gradient start point, angle and length (or radius), as numbers to type or slide
  const geom = $derived.by(() => {
    const [x0, y0, x1, y1] = gradientEnds(p, W, H);
    return { x0, y0, angle: Math.round((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI), len: Math.round(Math.hypot(x1 - x0, y1 - y0)) };
  });
  function setGeom(patch: Partial<{ x0: number; y0: number; angle: number; len: number }>) {
    const g = { ...geom, ...patch };
    const a = (g.angle * Math.PI) / 180;
    Object.assign(p, { x0: g.x0, y0: g.y0, x1: Math.round((g.x0 + Math.cos(a) * g.len) * 2) / 2, y1: Math.round((g.y0 + Math.sin(a) * g.len) * 2) / 2 });
  }
  const maxLen = Math.ceil(Math.hypot(W, H) * 1.5);

  // svelte-ignore state_referenced_locally
  const draggable = ['rotate', 'gradient', 'radialShadow', 'dropShadow', 'offset', 'motionBlur'].includes(id);
  const snap = (deg: number, on: boolean) => (on ? Math.round(deg / 15) * 15 : Math.round(deg * 10) / 10);
  const norm = (deg: number) => {
    let a = ((deg % 360) + 360) % 360;
    if (a > 180) a -= 360;
    return Math.round(a * 10) / 10;
  };
  const half = (v: number) => Math.round(v * 2) / 2;

  function pvDown(e: PointerEvent) {
    if (!draggable || e.button !== 0) return;
    const c = pv!;
    c.setPointerCapture(e.pointerId);
    const [sx, sy] = toDoc(e);
    let move: (x: number, y: number, ev: PointerEvent) => void = () => {};
    if (id === 'rotate') {
      const [px, py] = rotatePivot(p, W, H);
      const onPivot = Math.hypot((sx - px) * scale, (sy - py) * scale) < 10 || e.altKey;
      if (onPivot) {
        move = (x, y, ev) => {
          p.cx = ev.shiftKey ? Math.round(x) : half(x);
          p.cy = ev.shiftKey ? Math.round(y) : half(y);
        };
      } else {
        const start = num('angle'), a0 = Math.atan2(sy - py, sx - px);
        move = (x, y, ev) => (p.angle = norm(snap(start + ((Math.atan2(y - py, x - px) - a0) * 180) / Math.PI, ev.shiftKey)));
      }
    } else if (id === 'gradient') {
      const [x0, y0, x1, y1] = gradientEnds(p, W, H);
      const near = (x: number, y: number) => Math.hypot((sx - x) * scale, (sy - y) * scale) < 10;
      const setStart = (x: number, y: number) => ((p.x0 = half(x)), (p.y0 = half(y)));
      const setEnd = (x: number, y: number) => ((p.x1 = half(x)), (p.y1 = half(y)));
      if (near(x1, y1)) {
        if (num('x0') < 0) setStart(x0, y0);
        move = (x, y) => setEnd(x, y);
      } else if (near(x0, y0)) {
        if (num('x1') < 0) setEnd(x1, y1);
        move = (x, y) => setStart(x, y);
      } else {
        setStart(sx, sy);
        setEnd(sx + 1, sy);
        move = (x, y, ev) => {
          if (ev.shiftKey) {
            const a = Math.round(Math.atan2(y - sy, x - sx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(x - sx, y - sy);
            setEnd(sx + Math.cos(a) * l, sy + Math.sin(a) * l);
          } else setEnd(x, y);
        };
      }
    } else if (id === 'radialShadow') {
      move = (x, y) => ((p.cx = Math.round(x)), (p.cy = Math.round(y)));
      move(sx, sy, e);
    } else if (id === 'dropShadow' || id === 'offset') {
      const dx0 = num('dx'), dy0 = num('dy');
      move = (x, y) => ((p.dx = Math.round(dx0 + x - sx)), (p.dy = Math.round(dy0 + y - sy)));
    } else if (id === 'motionBlur') {
      move = (x, y, ev) => {
        const vx = x - W / 2, vy = y - H / 2;
        p.angle = norm(snap((Math.atan2(vy, vx) * 180) / Math.PI, ev.shiftKey));
        p.length = Math.max(1, Math.min(64, Math.round(Math.hypot(vx, vy))));
      };
    }
    c.onpointermove = (ev) => move(...toDoc(ev), ev);
    c.onpointerup = () => (c.onpointermove = null);
  }

  function pvWheel(e: WheelEvent) {
    if (id !== 'rotate') return;
    e.preventDefault();
    p.angle = norm(num('angle') + (e.deltaY > 0 ? 1 : -1) * (e.shiftKey ? 15 : 1));
  }

  // ---------- curves editor ----------
  let curveCanvas: HTMLCanvasElement | undefined = $state();
  const ch = $derived(p.channel as string);
  $effect(() => {
    const c = curveCanvas;
    if (id !== 'curves' || !c) return;
    const pts = p[ch] as number[][];
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(128,128,128,0.35)';
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 64, 0);
      ctx.lineTo(i * 64, 256);
      ctx.moveTo(0, i * 64);
      ctx.lineTo(256, i * 64);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(128,128,128,0.25)';
    ctx.beginPath();
    ctx.moveTo(0, 256);
    ctx.lineTo(256, 0);
    ctx.stroke();
    const lut = curveLut(pts);
    ctx.lineWidth = 2;
    ctx.strokeStyle = ch === 'r' ? '#ff5050' : ch === 'g' ? '#50d060' : ch === 'b' ? '#5090ff' : ch === 'a' ? '#bbbbbb' : '#eeeeee';
    ctx.beginPath();
    for (let v = 0; v < 256; v++) {
      const y = 256 - lut[v];
      if (v) ctx.lineTo(v, y);
      else ctx.moveTo(v, y);
    }
    ctx.stroke();
    ctx.lineWidth = 1;
    for (const [x, y] of pts) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - 4, 256 - y - 4, 8, 8);
      ctx.strokeStyle = '#222';
      ctx.strokeRect(x - 4.5, 256 - y - 4.5, 9, 9);
    }
  });
  function curveDown(e: PointerEvent) {
    const c = curveCanvas!;
    const r = c.getBoundingClientRect();
    const toV = (ev: PointerEvent) => [Math.round(Math.max(0, Math.min(255, ((ev.clientX - r.left) / r.width) * 255))), Math.round(Math.max(0, Math.min(255, (1 - (ev.clientY - r.top) / r.height) * 255)))];
    const pts = (p[ch] as number[][]).map((q) => [...q]);
    const [vx, vy] = toV(e);
    let i = pts.findIndex(([x, y]) => Math.abs(x - vx) < 10 && Math.abs(y - vy) < 14);
    if (e.button === 2) {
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

  const ditherOptions = DITHERS.map((d) => ({ value: d, label: t(d === 'floyd' ? 'effects.floyd' : `gradient.d_${d}`) }));
  const flatDither = ditherOptions.filter((o) => o.value !== 'floyd');
  const targetOptions = (['cels', 'frame', 'frames', 'project'] as const).map((v) => ({ value: v, label: t(`effects.t_${v}`) }));
  // svelte-ignore state_referenced_locally
  const controlsW = ['gradient', 'curves', 'brightness', 'outline', 'gradientMap'].includes(id) ? 470 : 420;
  const dialogWidth = $derived(BOX + controlsW + 60);
</script>

{#snippet channels(keys: string[])}
  <div class="chans">
    {#each keys as k (k)}
      <button class="chan" class:on={!!p[k]} aria-pressed={!!p[k]} onclick={() => (p[k] = !p[k])}>{k.toUpperCase()}</button>
    {/each}
  </div>
{/snippet}

{#snippet field(label: string, key: string, min: number, max: number, unit: string)}
  <div class="row">
    <span class="lbl">{label}</span>
    <Slider {label} {min} {max} value={num(key)} reset={DEFAULTS[id][key] as number} onchange={(v) => (p[key] = v)} />
    <NumberField {unit} {min} {max} width={78} value={num(key)} onchange={(v) => (p[key] = v)} />
  </div>
{/snippet}

{#snippet slide(label: string, value: number, min: number, max: number, unit: string, set: (v: number) => void, resetTo?: number)}
  <div class="row">
    <span class="lbl">{label}</span>
    <Slider {label} {min} {max} {value} reset={resetTo} onchange={set} />
    <NumberField {unit} {min} {max} width={78} {value} onchange={set} />
  </div>
{/snippet}

{#snippet colorField(label: string, key: string)}
  <div class="row"><span class="lbl">{label}</span><input type="color" aria-label={label} value={color(key)} oninput={(e) => setColor(key, (e.currentTarget as HTMLInputElement).value)} /></div>
{/snippet}

<Dialog title={t(`effects.${id}`)} {onclose} onapply={apply} width={dialogWidth}>
  <div class="fx">
    <div class="left" style:width="{BOX}px">
      <div class="pvwrap">
        <canvas bind:this={pv} class="pv" class:drag={draggable} style:width="{BOX}px" style:height="{BOX}px" onpointerdown={pvDown} onwheel={pvWheel}></canvas>
        <div class="grip" role="separator" aria-label={t('effects.resizePreview')} title={t('effects.resizePreview')} onpointerdown={gripDown}></div>
      </div>
      <div class="pvbar">
        <button class="btn small" class:on={big} onclick={toggleBig}>{t(big ? 'effects.smallView' : 'effects.bigView')}</button>
        <button
          class="btn small"
          class:on={comparing}
          title={t('effects.compareTip')}
          onpointerdown={() => (comparing = true)}
          onpointerup={() => (comparing = false)}
          onpointerleave={() => (comparing = false)}>{t('effects.compare')}</button>
        <span class="zoomlbl">{scale >= 1 ? `×${scale}` : `${Math.round(scale * 100)}%`}</span>
      </div>
      {#if draggable}<p class="note">{t(`effects.drag_${id}`)}</p>{/if}
    </div>

    <div class="right">
      {#if id === 'offset'}
        <div class="row"><span class="lbl">{t('effects.move')}</span><NumberField label="X" unit={t('units.px')} min={-4096} max={4096} width={78} value={num('dx')} onchange={(v) => (p.dx = v)} /><NumberField label="Y" unit={t('units.px')} min={-4096} max={4096} width={78} value={num('dy')} onchange={(v) => (p.dy = v)} /></div>
        {@render field(t('effects.scale'), 'scale', 10, 1000, '%')}
        <div class="row"><span class="lbl"></span><Check label={t('effects.wrap')} checked={!!p.wrap} onchange={(v) => (p.wrap = v)} /></div>
      {:else if id === 'mirror'}
        <div class="row"><span class="lbl">{t('effects.direction')}</span><Check label={t('effects.mirrorH')} checked={!!p.h} onchange={(v) => (p.h = v)} /><Check label={t('effects.mirrorV')} checked={!!p.v} onchange={(v) => (p.v = v)} /></div>
      {:else if id === 'rotate'}
        <div class="row"><span class="lbl">{t('effects.angle')}</span><NumberField unit="°" min={-360} max={360} decimals={1} width={92} value={num('angle')} onchange={(v) => (p.angle = norm(v))} /></div>
        <div class="row quick">
          <span class="lbl"></span>
          {#each [-90, -45, -15, 15, 45, 90] as a (a)}<button class="btn small" onclick={() => (p.angle = norm(num('angle') + a))}>{a > 0 ? '+' : ''}{a}°</button>{/each}
        </div>
        <div class="row quick">
          <span class="lbl"></span>
          <button class="btn small" onclick={() => (p.angle = 0)}>{t('effects.angleReset')}</button>
          <button class="btn small" onclick={() => (p.angle = 180)}>180°</button>
        </div>
        <div class="row"><span class="lbl">{t('effects.method')}</span><Seg label={t('effects.method')} options={[{ value: 'rotsprite', label: t('effects.m_rotsprite') }, { value: 'nearest', label: t('effects.m_nearest') }]} value={p.method as string} onchange={(v) => (p.method = v)} /></div>
        <div class="row">
          <span class="lbl">{t('effects.pivot')}</span>
          
            <NumberField label="X" min={0} max={W} decimals={1} width={74} value={rotatePivot(p, W, H)[0]} onchange={(v) => (p.cx = v)} />
            <NumberField label="Y" min={0} max={H} decimals={1} width={74} value={rotatePivot(p, W, H)[1]} onchange={(v) => (p.cy = v)} />
          <button class="btn small" onclick={() => ((p.cx = -1), (p.cy = -1))}>{t('effects.center')}</button>
        </div>
      {:else if id === 'isometric'}
        <div class="row"><span class="lbl">{t('effects.face')}</span><Seg label={t('effects.face')} options={[{ value: 'top', label: t('effects.faceTop') }, { value: 'left', label: t('effects.faceLeft') }, { value: 'right', label: t('effects.faceRight') }]} value={p.face as string} onchange={(v) => (p.face = v)} /></div>
      {:else if id === 'desaturate'}
        <div class="row"><span class="lbl">{t('effects.channels')}</span>{@render channels(['r', 'g', 'b', 'a'])}</div>
        {@render field(t('effects.amount'), 'amount', 0, 100, '%')}
        <div class="row"><span class="lbl">{t('effects.method')}</span><Select label={t('effects.method')} options={['luma', 'average', 'max'].map((v) => ({ value: v, label: t(`effects.d_${v}`) }))} value={p.method as string} onchange={(v) => (p.method = v)} /></div>
      {:else if id === 'invert'}
        <div class="row"><span class="lbl">{t('effects.channels')}</span>{@render channels(['r', 'g', 'b', 'a'])}</div>
      {:else if id === 'hsv'}
        {@render field(t('effects.hue'), 'hue', -180, 180, '°')}
        {@render field(t('effects.saturation'), 'sat', -100, 100, '%')}
        {@render field(t('effects.value'), 'val', -100, 100, '%')}
        <div class="row"><span class="lbl"></span><Check label={t('effects.wrapValues')} checked={!!p.wrap} onchange={(v) => (p.wrap = v)} /></div>
      {:else if id === 'brightness'}
        <div class="grid2">
          {@render field(t('effects.brightnessV'), 'brightness', -100, 100, '')}
          {@render field(t('effects.contrast'), 'contrast', 0, 300, '%')}
          {@render field(t('effects.saturation'), 'saturation', 0, 300, '%')}
          <div></div>
          {@render field(t('effects.rShift'), 'rShift', -255, 255, '')}
          {@render field(t('effects.rValue'), 'rValue', 0, 300, '%')}
          {@render field(t('effects.gShift'), 'gShift', -255, 255, '')}
          {@render field(t('effects.gValue'), 'gValue', 0, 300, '%')}
          {@render field(t('effects.bShift'), 'bShift', -255, 255, '')}
          {@render field(t('effects.bValue'), 'bValue', 0, 300, '%')}
          {@render colorField(t('effects.tint'), 'tint')}
          {@render field(t('effects.tintAmount'), 'tintAmount', 0, 100, '%')}
        </div>
        <div class="row"><span class="lbl"></span><Check label={t('effects.wrapValues')} checked={!!p.wrap} onchange={(v) => (p.wrap = v)} /><button class="btn small" onclick={() => (p = JSON.parse(JSON.stringify(DEFAULTS.brightness)))}>{t('effects.resetAll')}</button></div>
      {:else if id === 'curves'}
        <div class="row">
          <span class="lbl">{t('effects.channel')}</span>
          <Seg label={t('effects.channel')} options={[{ value: 'rgb', label: 'RGB' }, { value: 'r', label: 'R' }, { value: 'g', label: 'G' }, { value: 'b', label: 'B' }, { value: 'a', label: 'A' }]} value={ch} onchange={(v) => (p.channel = v)} />
        </div>
        <canvas class="curve" width="256" height="256" bind:this={curveCanvas} onpointerdown={curveDown} oncontextmenu={(e) => e.preventDefault()}></canvas>
        <div class="row">
          <Select label={t('effects.presets')} options={[{ value: '', label: t('effects.presets') }, ...Object.keys(CURVE_PRESETS).map((k) => ({ value: k, label: t(`effects.c_${k}`) }))]} value="" onchange={(v) => { if (CURVE_PRESETS[v]) p[ch] = CURVE_PRESETS[v].map((q) => [...q]); }} />
          <button class="btn small" onclick={() => (p[ch] = (p[ch] as number[][]).map(([x, y]) => [x, 255 - y]))}>{t('effects.flipCurve')}</button>
        </div>
        <p class="note">{t('effects.curvesNote')}</p>
      {:else if id === 'palettize'}
        <div class="row"><span class="lbl">{t('gradient.dither')}</span><Select label={t('gradient.dither')} options={ditherOptions} value={p.dither as string} onchange={(v) => (p.dither = v)} /></div>
        {#if p.dither !== 'none'}{@render field(t('effects.ditherStrength'), 'strength', 0, 100, '%')}{/if}
        <p class="note">{t('effects.palettizeNote', { name: palettes.current?.name ?? '' })}</p>
      {:else if id === 'posterize'}
        {@render field(t('effects.levels'), 'levels', 2, 32, '')}
        <div class="row"><span class="lbl">{t('gradient.dither')}</span><Select label={t('gradient.dither')} options={ditherOptions} value={p.dither as string} onchange={(v) => (p.dither = v)} /></div>
        {#if p.dither !== 'none'}{@render field(t('effects.ditherStrength'), 'strength', 0, 100, '%')}{/if}
      {:else if id === 'gradient' || id === 'gradientMap'}
        <GradientEditor stops={p.stops as Stop[]} left={ed.leftColor} right={ed.rightColor} onchange={(st) => (p.stops = st)} />
        {#if id === 'gradient'}
          <div class="row"><span class="lbl">{t('effects.gradType')}</span><Seg label={t('effects.gradType')} options={['linear', 'radial', 'angle', 'diamond', 'reflect'].map((v) => ({ value: v, label: t(`effects.g_${v}`) }))} value={p.type as string} onchange={(v) => (p.type = v)} /></div>
          {@render slide(t(p.type === 'radial' || p.type === 'diamond' ? 'effects.centerX' : 'effects.startX'), geom.x0, -W, W * 2, t('units.px'), (v) => setGeom({ x0: v }))}
          {@render slide(t(p.type === 'radial' || p.type === 'diamond' ? 'effects.centerY' : 'effects.startY'), geom.y0, -H, H * 2, t('units.px'), (v) => setGeom({ y0: v }))}
          {@render slide(t(p.type === 'radial' || p.type === 'diamond' ? 'effects.radiusG' : 'effects.lengthG'), geom.len, 1, maxLen, t('units.px'), (v) => setGeom({ len: v }))}
          {#if p.type !== 'radial'}{@render slide(t('effects.angle'), geom.angle, -180, 180, '°', (v) => setGeom({ angle: v }), 0)}{/if}
          <div class="row"><span class="lbl">{t('effects.repeat')}</span><Seg label={t('effects.repeat')} options={['none', 'repeat', 'mirror', 'clip'].map((v) => ({ value: v, label: t(`effects.r_${v}`) }))} value={p.repeat as string} onchange={(v) => (p.repeat = v)} /></div>
          <div class="row"><span class="lbl">{t('effects.blend')}</span><Select label={t('effects.blend')} options={['replace', 'over', 'inside', 'behind'].map((v) => ({ value: v, label: t(`effects.b_${v}`) }))} value={p.blend as string} onchange={(v) => (p.blend = v)} /></div>
          <div class="row quick">
            <span class="lbl">{t('effects.place')}</span>
            <button class="btn small" onclick={() => Object.assign(p, { type: 'linear', x0: 0, y0: H / 2, x1: W, y1: H / 2 })}>{t('effects.place_h')}</button>
            <button class="btn small" onclick={() => Object.assign(p, { type: 'linear', x0: W / 2, y0: 0, x1: W / 2, y1: H })}>{t('effects.place_v')}</button>
            <button class="btn small" onclick={() => Object.assign(p, { type: 'linear', x0: 0, y0: 0, x1: W, y1: H })}>{t('effects.place_d')}</button>
            <button class="btn small" onclick={() => Object.assign(p, { type: 'radial', x0: W / 2, y0: H / 2, x1: W, y1: H / 2 })}>{t('effects.place_c')}</button>
          </div>
        {:else}
          <div class="row"><span class="lbl">{t('effects.repeat')}</span><Seg label={t('effects.repeat')} options={['none', 'repeat', 'mirror'].map((v) => ({ value: v, label: t(`effects.r_${v}`) }))} value={(p.repeat as string) || 'none'} onchange={(v) => (p.repeat = v)} /></div>
          {#if p.repeat && p.repeat !== 'none'}{@render field(t('effects.count'), 'count', 1, 8, '')}{/if}
        {/if}
        <div class="row"><span class="lbl">{t('effects.ditherPattern')}</span><Select label={t('effects.ditherPattern')} options={flatDither} value={p.dither as string} onchange={(v) => (p.dither = v)} /></div>
        {@render field(t('effects.steps'), 'steps', 0, 32, '')}
        <p class="note">{t('effects.stepsNote')}</p>
      {:else if id === 'outline'}
        {@render field(t('effects.thickness'), 'thickness', 1, 32, t('units.px'))}
        <div class="row"><span class="lbl">{t('effects.shape')}</span><Seg label={t('effects.shape')} options={['square', 'round', 'diamond'].map((v) => ({ value: v, label: t(`effects.s_${v}`) }))} value={p.shape as string} onchange={(v) => (p.shape = v)} /></div>
        <div class="row"><span class="lbl">{t('effects.where')}</span><Seg label={t('effects.where')} options={[{ value: 'outside', label: t('effects.outside') }, { value: 'inside', label: t('effects.inside') }, { value: 'center', label: t('effects.centerLine') }]} value={p.where as string} onchange={(v) => (p.where = v)} /></div>
        <div class="row"><span class="lbl">{t('effects.fill')}</span><Seg label={t('effects.fill')} options={[{ value: 'solid', label: t('effects.fillSolid') }, { value: 'gradient', label: t('effects.fillGradient') }]} value={p.gradient ? 'gradient' : 'solid'} onchange={(v) => (p.gradient = v === 'gradient')} /></div>
        {#if p.gradient}
          <GradientEditor stops={p.stops as Stop[]} left={ed.leftColor} right={ed.rightColor} onchange={(s) => (p.stops = s)} />
          <p class="note">{t('effects.outlineGradNote')}</p>
        {:else}
          {@const st = p.stops as Stop[]}
          <div class="row">
            <span class="lbl">{t('effects.color')}</span>
            <input type="color" aria-label={t('effects.color')} value={toHex(st[0].color, false).slice(0, 7)} oninput={(e) => { const c = parseHex((e.currentTarget as HTMLInputElement).value); if (c) p.stops = [{ pos: 0, color: [c[0], c[1], c[2], 255] }, ...st.slice(1)]; }} />
            <button class="btn small" onclick={() => (p.stops = [{ pos: 0, color: [...ed.leftColor] as RGBA }, ...st.slice(1)])}>{t('effects.useLeft')}</button>
          </div>
        {/if}
        {@render field(t('effects.alphaThreshold'), 'threshold', 1, 255, '')}
      {:else if id === 'blur'}
        <div class="row"><span class="lbl">{t('effects.blurKind')}</span><Seg label={t('effects.blurKind')} options={[{ value: 'gaussian', label: t('effects.k_gaussian') }, { value: 'box', label: t('effects.k_box') }]} value={p.kind as string} onchange={(v) => (p.kind = v)} /></div>
        {@render field(t('effects.radius'), 'radius', 0, 32, t('units.px'))}
        <div class="row"><span class="lbl"></span><Check label={t('effects.blurAlpha')} checked={!!p.alpha} onchange={(v) => (p.alpha = v)} /></div>
        <div class="row"><span class="lbl"></span><Check label={t('effects.keepColors')} checked={!!p.keepColors} onchange={(v) => (p.keepColors = v)} /></div>
      {:else if id === 'motionBlur'}
        <div class="row"><span class="lbl">{t('effects.angle')}</span><NumberField unit="°" min={-180} max={180} decimals={1} width={92} value={num('angle')} onchange={(v) => (p.angle = v)} /></div>
        <div class="row"><span class="lbl">{t('effects.length')}</span><NumberField unit={t('units.px')} min={1} max={64} width={92} value={num('length')} onchange={(v) => (p.length = v)} /></div>
        <div class="row"><span class="lbl"></span><Check label={t('effects.blurAlpha')} checked={!!p.alpha} onchange={(v) => (p.alpha = v)} /></div>
        <div class="row"><span class="lbl"></span><Check label={t('effects.keepColors')} checked={!!p.keepColors} onchange={(v) => (p.keepColors = v)} /></div>
      {:else if id === 'glow'}
        <div class="row"><span class="lbl">{t('effects.glowMode')}</span><Seg label={t('effects.glowMode')} options={['outer', 'inner', 'bloom'].map((v) => ({ value: v, label: t(`effects.gl_${v}`) }))} value={p.mode as string} onchange={(v) => (p.mode = v)} /></div>
        {#if p.mode !== 'bloom'}{@render colorField(t('effects.color'), 'color')}{:else}{@render field(t('effects.brightFrom'), 'threshold', 0, 255, '')}{/if}
        {@render field(t('effects.radius'), 'radius', 1, 32, t('units.px'))}
        {@render field(t('effects.strength'), 'strength', 0, 300, '%')}
        {@render field(t('effects.bands'), 'bands', 0, 16, '')}
        {#if num('bands') > 0}<div class="row"><span class="lbl">{t('gradient.dither')}</span><Select label={t('gradient.dither')} options={flatDither} value={p.dither as string} onchange={(v) => (p.dither = v)} /></div>{/if}
        <p class="note">{t('effects.glowNote')}</p>
      {:else if id === 'dropShadow'}
        {@render colorField(t('effects.color'), 'color')}
        {@render field(t('layers.opacity'), 'opacity', 0, 100, '%')}
        <div class="row"><span class="lbl">{t('effects.distance')}</span><NumberField label="X" unit={t('units.px')} min={-64} max={64} width={74} value={num('dx')} onchange={(v) => (p.dx = v)} /><NumberField label="Y" unit={t('units.px')} min={-64} max={64} width={74} value={num('dy')} onchange={(v) => (p.dy = v)} /></div>
        {@render field(t('effects.blur'), 'blur', 0, 16, t('units.px'))}
      {:else if id === 'radialShadow'}
        {@render field(t('effects.length'), 'length', 1, 64, t('units.px'))}
        {@render colorField(t('effects.color'), 'color')}
        {@render field(t('layers.opacity'), 'opacity', 0, 100, '%')}
      {/if}
    </div>
  </div>

  <div class="target">
    {#if sel}<Check label={t('effects.selOnly')} checked={selOnly} onchange={(v) => (selOnly = v)} />{/if}
    <span class="sp"></span>
    <span class="lbl2">{t('effects.target')}</span>
    <Select label={t('effects.target')} options={targetOptions} value={target} onchange={(v) => (target = v as Target)} />
  </div>
</Dialog>

<style>
  .fx {
    display: flex;
    gap: 16px;
    align-items: flex-start;
  }
  .left {
    flex: none;
  }
  .pvwrap {
    position: relative;
  }
  .grip {
    position: absolute;
    right: 1px;
    bottom: 1px;
    width: 16px;
    height: 16px;
    cursor: nwse-resize;
    background: linear-gradient(135deg, transparent 0 50%, var(--ui-text-dim) 50% 58%, transparent 58% 70%, var(--ui-text-dim) 70% 78%, transparent 78%);
    opacity: 0.8;
    touch-action: none;
  }
  .pvbar {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 6px;
  }
  .pvbar .on {
    border-color: var(--ui-accent);
    color: var(--ui-accent);
  }
  .zoomlbl {
    margin-left: auto;
    color: var(--ui-text-dim);
    font-variant-numeric: tabular-nums;
  }
  .right {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .pv {
    display: block;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: color-mix(in srgb, var(--ui-text) 6%, var(--ui-panel));
    touch-action: none;
  }
  .pv.drag {
    cursor: crosshair;
  }
  .grid2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 10px;
  }
  .grid2 {
    grid-template-columns: 1fr;
  }
  .quick {
    flex-wrap: wrap;
    gap: 4px;
  }
  .small {
    height: 24px;
    padding: 0 8px;
  }
  .chans {
    display: flex;
    gap: 4px;
  }
  .chan {
    width: 44px;
    height: 26px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    color: var(--ui-text-dim);
    font-weight: 600;
    cursor: pointer;
  }
  .chan.on {
    border-color: var(--ui-accent);
    color: var(--ui-text);
    background: color-mix(in srgb, var(--ui-accent) 22%, var(--ui-input-bg));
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
  .curve {
    display: block;
    margin: 6px 0;
    width: 256px;
    height: 256px;
    border: 1px solid var(--ui-border);
    background: var(--ui-input-bg);
    cursor: crosshair;
    touch-action: none;
  }
  .target {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--ui-border);
  }
  .sp {
    flex: 1;
  }
  .lbl2 {
    color: var(--ui-text-dim);
  }
</style>
