<script lang="ts">
  import type { DockId, PanelId } from '../layout.svelte';
  import ToolsPanel from '../panels/ToolsPanel.svelte';
  import ColorPanel from '../panels/ColorPanel.svelte';
  import PalettePanel from '../panels/PalettePanel.svelte';
  import LayerPanel from '../panels/LayerPanel.svelte';
  import NavigatorPanel from '../panels/NavigatorPanel.svelte';
  import HistoryPanel from '../panels/HistoryPanel.svelte';
  import BrushesPanel from '../panels/BrushesPanel.svelte';

  let { id, dock = 'right' }: { id: PanelId; dock?: DockId } = $props();
</script>

{#if id === 'tools'}
  <ToolsPanel />
{:else if id === 'color'}
  <ColorPanel />
{:else if id === 'palette'}
  <PalettePanel />
{:else if id === 'layers'}
  <LayerPanel {dock} />
{:else if id === 'navigator'}
  <NavigatorPanel />
{:else if id === 'brushes'}
  <BrushesPanel />
{:else if id === 'history'}
  <HistoryPanel />
{/if}
