<script lang="ts" generics="T extends string">
  // Small segmented control: one of several options, text or icon.
  import Icon from './Icon.svelte';

  let {
    options,
    value,
    onchange,
    label = ''
  }: {
    options: { value: T; label: string; icon?: string }[];
    value: T;
    onchange: (v: T) => void;
    label?: string;
  } = $props();
</script>

<div class="seg" role="radiogroup" aria-label={label}>
  {#each options as o (o.value)}
    <button
      role="radio"
      aria-checked={value === o.value}
      class:on={value === o.value}
      class:icon={!!o.icon}
      title={o.label}
      aria-label={o.label}
      onclick={() => onchange(o.value)}>
      {#if o.icon}<Icon id={o.icon} size={16} />{:else}{o.label}{/if}
    </button>
  {/each}
</div>

<style>
  .seg {
    display: inline-flex;
    gap: 1px;
    padding: 1px;
    height: var(--ui-control-h);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    flex: none;
  }
  button {
    height: 100%;
    padding: 0 9px;
    border: 0;
    border-radius: 2px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    display: grid;
    place-items: center;
    line-height: 1;
    white-space: nowrap;
  }
  button.icon {
    width: calc(var(--ui-control-h) - 2px);
    padding: 0;
  }
  button:hover {
    color: var(--ui-text);
  }
  button.on {
    background: var(--ui-selection);
    color: var(--ui-text);
  }
</style>
