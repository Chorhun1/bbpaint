<script lang="ts">
  // Left and right tool options in one panel, side by side (stacked when the panel is narrow).
  import ToolOptionsPanel from './ToolOptionsPanel.svelte';
  let w = $state(400);
</script>

<div class="tools" class:narrow={w < 380} bind:clientWidth={w}>
  <div class="half"><ToolOptionsPanel side="left" /></div>
  <div class="half"><ToolOptionsPanel side="right" /></div>
</div>

<style>
  .tools {
    display: flex;
    min-height: 0;
    flex: 1;
  }
  .tools.narrow {
    flex-direction: column;
  }
  .half {
    flex: 1;
    min-width: 0;
    overflow: hidden auto;
  }
  .half + .half {
    border-left: 1px solid var(--ui-border);
  }
  .narrow .half + .half {
    border-left: 0;
    border-top: 1px solid var(--ui-border);
  }
</style>
