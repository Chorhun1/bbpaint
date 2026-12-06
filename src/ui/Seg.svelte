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
      {#if o.icon}<Icon id={o.icon} size={18} />{:else}{o.label}{/if}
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
    /* shrinks with its panel instead of spilling over its neighbours */
    flex: 0 1 auto;
    min-width: 0;
    max-width: 100%;
  }
  button {
    height: 100%;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0 9px;
    border: 0;
    border-radius: 2px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    display: block;
    line-height: calc(var(--ui-control-h) - 4px);
    white-space: nowrap;
  }
  button.icon {
    flex: none;
    width: calc(var(--ui-control-h) - 2px);
    padding: 0;
    display: grid;
    place-items: center;
  }
  button:hover {
    color: var(--ui-text);
  }
  button.on {
    background: var(--ui-selection);
    color: var(--ui-text);
  }
</style>
