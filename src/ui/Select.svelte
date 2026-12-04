<script lang="ts" generics="T extends string">
  // Drop-down list with the same height and look as the other controls.
  let {
    options,
    value,
    onchange,
    label = '',
    width = 0
  }: { options: { value: T; label: string; disabled?: boolean }[]; value: T; onchange: (v: T) => void; label?: string; width?: number } = $props();
</script>

<select aria-label={label} title={label} style:width={width ? `${width}px` : undefined} {value} onchange={(e) => onchange((e.currentTarget as HTMLSelectElement).value as T)}>
  {#each options as o (o.value)}
    <option value={o.value} disabled={o.disabled}>{o.label}</option>
  {/each}
</select>

<style>
  select {
    height: var(--ui-control-h);
    padding: 0 6px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    min-width: 0;
    cursor: pointer;
  }
  select:focus {
    outline: none;
    border-color: var(--ui-accent);
  }
  option {
    background: var(--ui-panel);
  }
</style>
