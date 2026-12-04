<script lang="ts">
  // Checkbox with its label on the right, same height as the other controls.
  let { checked = false, label, onchange, disabled = false }: { checked?: boolean; label: string; onchange: (v: boolean) => void; disabled?: boolean } = $props();
</script>

<button class="ck" role="checkbox" aria-checked={checked} {disabled} onclick={() => onchange(!checked)}>
  <span class="box" class:on={checked}>
    {#if checked}<svg viewBox="0 0 12 12" width="10" height="10"><path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>{/if}
  </span>
  <span class="text">{label}</span>
</button>

<style>
  .ck {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: var(--ui-control-h);
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    text-align: left;
  }
  .ck:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .box {
    width: 14px;
    height: 14px;
    flex: none;
    display: grid;
    place-items: center;
    border: 1px solid var(--ui-text-dim);
    border-radius: 3px;
    background: var(--ui-input-bg);
    color: #fff;
  }
  .box.on {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
  }
  .text {
    line-height: 1.2;
  }
</style>
