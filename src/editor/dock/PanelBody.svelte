<script lang="ts">
  import type { PanelId } from '../layout.svelte';
  import ToolOptionsPanel from '../panels/ToolOptionsPanel.svelte';
  import ColorPanel from '../panels/ColorPanel.svelte';
  import PalettePanel from '../panels/PalettePanel.svelte';
  import LayerPanel from '../panels/LayerPanel.svelte';
  import NavigatorPanel from '../panels/NavigatorPanel.svelte';
  import HistoryPanel from '../panels/HistoryPanel.svelte';

  let { id }: { id: PanelId } = $props();
</script>

{#if id === 'toolLeft'}
  <ToolOptionsPanel side="left" />
{:else if id === 'toolRight'}
  <ToolOptionsPanel side="right" />
{:else if id === 'color'}
  <ColorPanel />
{:else if id === 'palette'}
  <PalettePanel />
{:else if id === 'layers'}
  <LayerPanel />
{:else if id === 'navigator'}
  <NavigatorPanel />
{:else if id === 'history'}
  <HistoryPanel />
{/if}
