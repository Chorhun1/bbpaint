<script lang="ts">
  // One panel's content. It measures its own box, so panels that lay out differently when wide
  // (the layers panel with its timeline) follow wherever they are put.
  import type { PanelId } from '../layout.svelte';
  import ToolsPanel from '../panels/ToolsPanel.svelte';
  import ColorPanel from '../panels/ColorPanel.svelte';
  import PalettePanel from '../panels/PalettePanel.svelte';
  import LayerPanel from '../panels/LayerPanel.svelte';
  import NavigatorPanel from '../panels/NavigatorPanel.svelte';
  import HistoryPanel from '../panels/HistoryPanel.svelte';
  import BrushesPanel from '../panels/BrushesPanel.svelte';
  import ColorShadingPanel from '../panels/ColorShadingPanel.svelte';

  let { id }: { id: PanelId } = $props();
  let w = $state(300), h = $state(400);
  const wide = $derived(w > h * 1.3);
</script>

<div class="pb" bind:clientWidth={w} bind:clientHeight={h}>

{#if id === 'tools'}
  <ToolsPanel />
{:else if id === 'color'}
  <ColorPanel />
{:else if id === 'palette'}
  <PalettePanel />
{:else if id === 'layers'}
  <LayerPanel {wide} />
{:else if id === 'navigator'}
  <NavigatorPanel />
{:else if id === 'brushes'}
  <BrushesPanel />
{:else if id === 'history'}
  <HistoryPanel />
{:else if id === 'colorShading'}
  <ColorShadingPanel />
{/if}
</div>

<style>
  .pb {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
