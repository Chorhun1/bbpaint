<script lang="ts">
  import { resolveIcon } from './icons';

  let { id, size = 20, version = 0 }: { id: string; size?: number; version?: number } = $props();
  // `version` changes when user icons are reloaded, which re-resolves the icon.
  const icon = $derived.by(() => {
    void version;
    return resolveIcon(id);
  });
  // pixel-art icons draw at a whole multiple of their size so every pixel stays square
  const pixel = $derived(icon.kind === 'svg' ? Number(/data-pixel="(\d+)"/.exec(icon.markup)?.[1] ?? 0) : 0);
  const pixelSize = $derived(pixel && size >= pixel ? Math.floor(size / pixel) * pixel : size);
</script>

<span class="icon" style:width="{size}px" style:height="{size}px">
  {#if icon.kind === 'svg' && pixel}
    <span class="px" style:width="{pixelSize}px" style:height="{pixelSize}px">{@html icon.markup}</span>
  {:else if icon.kind === 'svg'}
    {@html icon.markup}
  {:else}
    <img src={icon.src} alt="" draggable="false" />
  {/if}
</span>

<style>
  .icon {
    display: inline-grid;
    place-items: center;
    flex: none;
    color: inherit;
    shape-rendering: geometricPrecision;
  }
  .icon :global(svg) {
    display: block;
  }
  .px {
    display: block;
  }
  .px :global(svg) {
    display: block;
  }
  img {
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
  }
</style>
