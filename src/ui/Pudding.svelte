<script lang="ts">
  // The hopping pudding slime (see pudding.ts). `px` is the size of one sprite pixel in CSS pixels.
  // With `still` it stands without moving (used as a small icon).
  import { onMount } from 'svelte';
  import { drawPudding, poseAt, PUDDING_H, PUDDING_W } from './pudding';

  let { px = 6, still = false }: { px?: number; still?: boolean } = $props();
  let canvas: HTMLCanvasElement;

  const cssW = $derived(Math.ceil(PUDDING_W * px * 1.35));
  const cssH = $derived(Math.ceil(PUDDING_H * px * (still ? 1.2 : 1.35 + 0.55)));

  onMount(() => {
    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
      const w = cssW * dpr;
      const h = cssH * dpr;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      const pose = still ? { sx: 1, sy: 1, lift: 0, blink: false } : poseAt(now - t0);
      drawPudding(ctx, w / 2, h - px * dpr * 1.2, px * dpr, pose);
      if (!still) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });
</script>

<canvas bind:this={canvas} style:width="{cssW}px" style:height="{cssH}px" aria-hidden="true"></canvas>

<style>
  canvas {
    display: block;
    image-rendering: pixelated;
  }
</style>
