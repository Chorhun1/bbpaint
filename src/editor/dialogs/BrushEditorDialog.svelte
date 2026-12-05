<script lang="ts">
  // Brush shape editor: draw a brush pixel by pixel (left button draws, right button erases),
  // flip, turn, shift, invert, then save it as a brush preset. White pixels follow the brush
  // colour; "draw in colour" keeps real colours (use with "keep brush colours").
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import TextField from '../../ui/TextField.svelte';
  import Check from '../../ui/Check.svelte';
  import { editor as ed, syncStamps } from '../state.svelte';
  import { settings } from '../settings.svelte';
  import { newId } from '../../model/doc';
  import { bytesToB64 } from '../../tools/brushPresets';

  let { onclose }: { onclose: () => void } = $props();
  const src = ed.brushEdit!;
  let name = $state(src.name);
  let w = $state(src.w);
  let h = $state(src.h);
  let data = $state.raw(new Uint8ClampedArray(src.data));
  let inColor = $state(false);
  const MAX = 64;

  const cell = $derived(Math.max(4, Math.floor(Math.min(320 / w, 320 / h))));
  let cv: HTMLCanvasElement | undefined = $state();

  $effect(() => {
    const c = cv;
    if (!c) return;
    c.width = w * cell;
    c.height = h * cell;
    const ctx = c.getContext('2d')!;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        ctx.fillStyle = (x + y) % 2 ? '#d9d9df' : '#f0f0f4';
        ctx.fillRect(x * cell, y * cell, cell, cell);
        if (data[i + 3]) {
          ctx.fillStyle = `rgba(${inColor ? data[i] : 30},${inColor ? data[i + 1] : 30},${inColor ? data[i + 2] : 36},${data[i + 3] / 255})`;
          ctx.fillRect(x * cell, y * cell, cell, cell);
        }
      }
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.beginPath();
    for (let x = 1; x < w; x++) {
      ctx.moveTo(x * cell + 0.5, 0);
      ctx.lineTo(x * cell + 0.5, h * cell);
    }
    for (let y = 1; y < h; y++) {
      ctx.moveTo(0, y * cell + 0.5);
      ctx.lineTo(w * cell, y * cell + 0.5);
    }
    ctx.stroke();
    // centre mark: where the cursor sits
    ctx.strokeStyle = 'rgba(255,92,57,0.8)';
    ctx.strokeRect(Math.floor(w / 2) * cell + 1.5, Math.floor(h / 2) * cell + 1.5, cell - 3, cell - 3);
  });

  function paintAt(e: PointerEvent, erase: boolean) {
    const r = cv!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * w), y = Math.floor(((e.clientY - r.top) / r.height) * h);
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const next = new Uint8ClampedArray(data);
    const c = inColor ? ed.leftColor : [255, 255, 255, 255];
    next.set(erase ? [0, 0, 0, 0] : c, (y * w + x) * 4);
    data = next;
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 2) return;
    const erase = e.button === 2;
    cv!.setPointerCapture(e.pointerId);
    paintAt(e, erase);
    cv!.onpointermove = (ev) => paintAt(ev, erase);
    cv!.onpointerup = () => (cv!.onpointermove = null);
  }

  /** Builds a new picture of size W x H from a pixel function. */
  function remap(W: number, H: number, from: (x: number, y: number) => [number, number] | null) {
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const s = from(x, y);
        if (!s || s[0] < 0 || s[1] < 0 || s[0] >= w || s[1] >= h) continue;
        out.set(data.subarray((s[1] * w + s[0]) * 4, (s[1] * w + s[0]) * 4 + 4), (y * W + x) * 4);
      }
    data = out;
    w = W;
    h = H;
  }
  const resize = (W: number, H: number) => {
    const ox = Math.floor((W - w) / 2), oy = Math.floor((H - h) / 2);
    remap(W, H, (x, y) => [x - ox, y - oy]);
  };
  const flipH = () => remap(w, h, (x, y) => [w - 1 - x, y]);
  const flipV = () => remap(w, h, (x, y) => [x, h - 1 - y]);
  const turn = () => {
    const W = h, H = w;
    remap(W, H, (x, y) => [y, h - 1 - x]);
  };
  const shift = (dx: number, dy: number) => remap(w, h, (x, y) => [(x - dx + w) % w, (y - dy + h) % h]);
  const invert = () => {
    const next = new Uint8ClampedArray(data.length);
    for (let i = 0; i < next.length; i += 4) if (!data[i + 3]) next.set([255, 255, 255, 255], i);
    data = next;
  };
  const clear = () => (data = new Uint8ClampedArray(w * h * 4));
  /** Removes empty rows and columns around the drawing. */
  function trimmed(): { w: number; h: number; data: Uint8ClampedArray } | null {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3]) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
    if (x1 < 0) return null;
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) out.set(data.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x0 + W) * 4), y * W * 4);
    return { w: W, h: H, data: out };
  }

  function save() {
    const tr = trimmed();
    if (!tr) return ed.toast('brushes.empty');
    const entry = { id: src.id ?? newId('brush'), name: name.trim() || t('brushes.defaultName', { n: settings.v.customBrushes.length + 1 }), w: tr.w, h: tr.h, b64: bytesToB64(tr.data) };
    const list = settings.v.customBrushes;
    settings.set({ customBrushes: src.id && list.some((b) => b.id === src.id) ? list.map((b) => (b.id === src.id ? entry : b)) : [...list, entry] });
    syncStamps();
    ed.setBrush('left', { shape: 'custom', customId: entry.id });
    ed.toast('brushes.saved', { name: entry.name });
    ed.brushEdit = null;
    onclose();
  }
</script>

<Dialog title={t(src.id ? 'brushes.editTitle' : 'brushes.newTitle')} onclose={() => { ed.brushEdit = null; onclose(); }} onapply={save} applyLabel={t('brushes.save')} width={620}>
  <div class="be">
    <div class="left">
      <canvas bind:this={cv} class="grid" onpointerdown={down} oncontextmenu={(e) => e.preventDefault()}></canvas>
      <p class="note">{t('brushes.editorNote')}</p>
    </div>
    <div class="right">
      <div class="row"><span class="lbl">{t('brushes.name')}</span><TextField width={0} value={name} label={t('brushes.name')} oncommit={(v) => (name = v)} /></div>
      <div class="row">
        <span class="lbl">{t('brushes.size')}</span>
        <NumberField label="W" min={1} max={MAX} width={64} value={w} onchange={(v) => resize(v, h)} />
        <NumberField label="H" min={1} max={MAX} width={64} value={h} onchange={(v) => resize(w, v)} />
      </div>
      <div class="row quick">
        {#each [3, 5, 7, 9, 16] as n (n)}<button class="btn small" onclick={() => resize(n, n)}>{n}×{n}</button>{/each}
      </div>
      <div class="row quick">
        <button class="btn small" onclick={flipH}>{t('brushes.flipH')}</button>
        <button class="btn small" onclick={flipV}>{t('brushes.flipV')}</button>
        <button class="btn small" onclick={turn}>{t('brushes.turn')}</button>
      </div>
      <div class="row quick">
        <button class="btn small" title={t('brushes.shift')} onclick={() => shift(-1, 0)}>←</button>
        <button class="btn small" title={t('brushes.shift')} onclick={() => shift(1, 0)}>→</button>
        <button class="btn small" title={t('brushes.shift')} onclick={() => shift(0, -1)}>↑</button>
        <button class="btn small" title={t('brushes.shift')} onclick={() => shift(0, 1)}>↓</button>
        <button class="btn small" onclick={invert}>{t('brushes.invert')}</button>
        <button class="btn small" onclick={clear}>{t('brushes.clear')}</button>
      </div>
      <div class="row"><Check label={t('brushes.inColor')} checked={inColor} onchange={(v) => (inColor = v)} /></div>
      <p class="note">{t('brushes.inColorNote')}</p>
    </div>
  </div>
</Dialog>

<style>
  .be {
    display: flex;
    gap: 16px;
    align-items: flex-start;
  }
  .left {
    flex: none;
    width: 322px;
  }
  .grid {
    display: block;
    max-width: 322px;
    border: 1px solid var(--ui-border);
    cursor: crosshair;
    touch-action: none;
    image-rendering: pixelated;
  }
  .right {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .quick {
    flex-wrap: wrap;
    gap: 4px;
  }
  .small {
    height: 24px;
    padding: 0 8px;
  }
</style>
