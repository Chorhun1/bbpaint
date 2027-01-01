<script lang="ts">
  // The bbpaint logo hopping in place like a pudding (squash and stretch, see jelly.ts).
  import { onMount } from 'svelte';
  import logo from '../assets/logo.png';
  import { poseAt } from './jelly';

  let { size = 84 }: { size?: number } = $props();
  let img: HTMLImageElement;
  let shadow: HTMLDivElement;

  onMount(() => {
    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const p = poseAt(now - t0);
      const up = p.lift * size * 0.55;
      img.style.transform = `translateY(${-up}px) scale(${p.sx}, ${p.sy})`;
      shadow.style.transform = `scale(${(1 - 0.4 * p.lift) * p.sx}, ${1 - 0.4 * p.lift})`;
      shadow.style.opacity = String(1 - 0.55 * p.lift);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="jelly" style:width="{size * 1.4}px" style:height="{size * 1.75}px" aria-hidden="true">
  <div class="shadow" bind:this={shadow} style:width="{size * 0.9}px" style:height="{size * 0.14}px"></div>
  <img bind:this={img} src={logo} alt="" style:width="{size}px" style:height="{size}px" style:bottom="{size * 0.1}px" />
</div>

<style>
  .jelly {
    position: relative;
  }
  img {
    position: absolute;
    left: 50%;
    translate: -50% 0;
    transform-origin: 50% 100%;
    border-radius: 22%;
    will-change: transform;
  }
  .shadow {
    position: absolute;
    left: 50%;
    bottom: 0;
    translate: -50% 0;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.28);
    filter: blur(1px);
  }
</style>
