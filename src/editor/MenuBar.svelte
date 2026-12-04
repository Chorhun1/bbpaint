<script lang="ts">
  // Top menu (SPEC 4.2). Opened by click or F10, never by Alt + letter.
  import { t } from '../i18n';

  export type MenuItem =
    | { kind: 'sep' }
    | {
        kind?: 'item';
        key: string; // i18n key
        shortcut?: string;
        action?: () => void;
        checked?: () => boolean;
        stage?: string; // shown as a badge when the item is not ready yet
      };

  let { menus, onopen }: { menus: { key: string; items: MenuItem[] }[]; onopen?: (open: boolean) => void } = $props();

  let open = $state<number | null>(null);
  let bar: HTMLElement;

  export function focusFirst(): void {
    open = 0;
    onopen?.(true);
  }

  function close() {
    open = null;
    onopen?.(false);
  }

  function run(item: MenuItem) {
    if (item.kind === 'sep' || !item.action) return;
    close();
    item.action();
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    if (open !== null && !bar.contains(e.target as Node)) close();
  }}
  onkeydown={(e) => {
    if (open !== null && e.key === 'Escape') close();
  }} />

<nav class="menubar" bind:this={bar} aria-label={t('menu.label')}>
  <span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
  {#each menus as m, i (m.key)}
    <div class="mi" class:open={open === i}>
      <button
        class="top"
        aria-haspopup="menu"
        aria-expanded={open === i}
        onclick={() => {
          if (open === i) close();
          else {
            open = i;
            onopen?.(true);
          }
        }}
        onpointerenter={() => {
          if (open !== null) open = i;
        }}>{t(m.key)}</button>
      {#if open === i}
        <div class="dd" role="menu">
          {#each m.items as item, j (j)}
            {#if item.kind === 'sep'}
              <hr />
            {:else}
              <button
                role={item.checked ? 'menuitemcheckbox' : 'menuitem'}
                aria-checked={item.checked ? item.checked() : undefined}
                class:dis={!item.action}
                disabled={!item.action}
                onclick={() => run(item)}>
                <span class="ck" class:show={!!item.checked} class:y={item.checked?.()}></span>
                <span class="label">{t(item.key)}</span>
                {#if item.stage}<em>{t(item.stage)}</em>{/if}
                {#if item.shortcut}<kbd>{item.shortcut}</kbd>{/if}
              </button>
            {/if}
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</nav>

<style>
  .menubar {
    display: flex;
    align-items: center;
    gap: 1px;
    height: 30px;
    padding: 0 6px;
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
  }
  .mark {
    display: grid;
    grid-template-columns: repeat(2, 5px);
    gap: 1px;
    margin: 0 8px 0 4px;
  }
  .mark i {
    width: 5px;
    height: 5px;
    background: var(--ui-accent);
  }
  .mark i:nth-child(2),
  .mark i:nth-child(3) {
    background: var(--ui-text);
  }
  .mi {
    position: relative;
  }
  .top {
    height: 24px;
    padding: 0 10px;
    border: 0;
    border-radius: 3px;
    background: none;
    cursor: pointer;
  }
  .top:hover,
  .open .top {
    background: var(--ui-selection);
  }
  .dd {
    position: absolute;
    left: 0;
    top: 27px;
    z-index: 50;
    min-width: 260px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
  }
  .dd button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }
  .dd button:hover:not(:disabled) {
    background: var(--ui-selection);
  }
  .dd button.dis {
    color: var(--ui-text-dim);
    cursor: default;
  }
  .label {
    flex: 1;
  }
  .ck {
    width: 12px;
    height: 12px;
    flex: none;
    border-radius: 2px;
  }
  .ck.show {
    border: 1px solid var(--ui-text-dim);
  }
  .ck.y {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
  }
  em {
    font-style: normal;
    font-size: 0.88em;
    padding: 0 5px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    color: var(--ui-text-dim);
  }
  kbd {
    font: inherit;
    color: var(--ui-text-dim);
    margin-left: 12px;
  }
  hr {
    border: 0;
    border-top: 1px solid var(--ui-border);
    margin: 4px 2px;
  }
</style>
