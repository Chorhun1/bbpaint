<script lang="ts">
  // Square icon toggle button for the shared tool options (SPEC 4.4-1).
  import Icon from './Icon.svelte';
  let { icon, label, on = false, onclick }: { icon: string; label: string; on?: boolean; onclick: () => void } = $props();
</script>

<button class="tg" class:on title={label} aria-label={label} aria-pressed={on} {onclick}>
  <Icon id={icon} size={18} />
</button>

<style>
  .tg {
    width: 28px;
    height: 28px;
    flex: none;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .tg:hover {
    background: var(--ui-panel-head);
    color: var(--ui-text);
  }
  .tg.on {
    border-color: var(--ui-accent);
    background: var(--ui-selection);
    color: var(--ui-text);
  }
</style>
