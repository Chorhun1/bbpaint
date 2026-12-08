<script lang="ts">
  import { resolveIcon } from './icons';

  // drawing-tool pictures are solid shapes: their inside takes the input-field colour (white in light
  // themes, a dark tint in dark ones), like Photoshop's tool icons. Line-only pictures stay open.
  const FILLED = new Set([
    'tool-brush', 'tool-eraser', 'tool-bucket', 'mirror-fill-select', 'tool-shape-rect', 'tool-shape-ellipse', 'tool-shape-polygon',
    'tool-shape-star', 'tool-shading', 'tool-gradient', 'tool-eyedropper', 'tool-wand-contiguous', 'tool-wand-global'
  ]);

  let { id, size = 20, version = 0 }: { id: string; size?: number; version?: number } = $props();
  // `version` changes when user icons are reloaded, which re-resolves the icon.
  const icon = $derived.by(() => {
    void version;
    return resolveIcon(id);
  });
</script>

<span class="icon" class:filled={FILLED.has(id)} style:width="{size}px" style:height="{size}px">
  {#if icon.kind === 'svg'}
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
  .icon.filled :global(svg) {
    fill: var(--ui-input-bg);
  }
  img {
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
  }
</style>
