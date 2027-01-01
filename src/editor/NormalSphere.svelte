<script lang="ts">
  // Picks a direction by pointing at a ball painted in normal map colours: the middle faces the
  // viewer, the rim faces sideways. Drag to move the dot.
  import { onMount } from 'svelte';
  import { encodeNormal } from '../model/light';

  let { value, onchange, label, size = 84 }: { value: [number, number, number]; onchange: (v: [number, number, number]) => void; label: string; size?: number } = $props();
  let canvas: HTMLCanvasElement;

  onMount(() => {
    const n = 64;
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(n, n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const dx = ((x + 0.5) / n) * 2 - 1, dy = 1 - ((y + 0.5) / n) * 2;
        const r = dx * dx + dy * dy;
        if (r > 1) continue;
        const e = encodeNormal(dx, dy, Math.sqrt(1 - r));
        const o = (y * n + x) * 4;
        img.data[o] = e[0];
        img.data[o + 1] = e[1];
        img.data[o + 2] = e[2];
        img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
  });

  function pickAt(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 2 - 1;
    let y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const l = Math.hypot(x, y);
    if (l > 0.98) {
      x *= 0.98 / l;
      y *= 0.98 / l;
    }
    onchange([x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))]);
  }
  function down(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pickAt(e);
  }
  function move(e: PointerEvent) {
    if (e.buttons & 1) pickAt(e);
  }
  function key(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.02 : 0.08;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const m = d[e.key];
    if (!m) return;
    e.preventDefault();
    let x = value[0] + m[0], y = value[1] + m[1];
    const l = Math.hypot(x, y);
    if (l > 0.98) {
      x *= 0.98 / l;
      y *= 0.98 / l;
    }
    onchange([x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))]);
  }
  const dotX = $derived(((value[0] + 1) / 2) * size);
  const dotY = $derived(((1 - value[1]) / 2) * size);
</script>

<div class="ns" style:width="{size}px" style:height="{size}px" role="slider" tabindex="0" aria-label={label} aria-valuetext="{Math.round(value[0] * 100)}, {Math.round(value[1] * 100)}" aria-valuenow={Math.round(value[0] * 100)} onkeydown={key}>
  <canvas bind:this={canvas} style:width="{size}px" style:height="{size}px" onpointerdown={down} onpointermove={move}></canvas>
  <span class="dot" style:left="{dotX}px" style:top="{dotY}px"></span>
</div>

<style>
  .ns {
    position: relative;
    flex: none;
    border-radius: 50%;
    outline-offset: 2px;
  }
  canvas {
    display: block;
    border-radius: 50%;
    cursor: crosshair;
    image-rendering: auto;
  }
  .dot {
    position: absolute;
    width: 10px;
    height: 10px;
    margin: -5px 0 0 -5px;
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 1px #000;
    pointer-events: none;
  }
</style>
