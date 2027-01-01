<script lang="ts" module>
  export type MenuItem =
    | { kind: 'sep' }
    | { kind: 'cmd'; id: string }
    | { kind: 'item'; label: string; action?: () => void; checked?: boolean; disabled?: boolean; note?: string; shortcut?: string; onDelete?: () => void; deleteLabel?: string }
    | { kind: 'head'; label: string }
    | { kind: 'sub'; label: string; items: () => MenuItem[]; disabled?: boolean };
  export type Menu = { key: string; items: () => MenuItem[] };
</script>

<script lang="ts">
  // Top menu (SPEC 4.2). Opened by click or F10, never by Alt + letter. Items can open sub-menus.
  import { t } from '../i18n';
  import { commandById, shortcutText } from './commands';
  import logo from '../assets/logo.png';
  import Icon from '../ui/Icon.svelte';
  import { updates } from './updates.svelte';

  let { menus }: { menus: Menu[] } = $props();

  let open = $state<number | null>(null);
  let sub = $state<number | null>(null);
  let bar: HTMLElement;

  export function focusFirst(): void {
    open = 0;
    sub = null;
  }

  function close() {
    open = null;
    sub = null;
  }

  type Resolved =
    | { kind: 'sep' }
    | { kind: 'item'; label: string; action?: () => void; checked?: boolean; disabled: boolean; note?: string; shortcut?: string; checkable: boolean; onDelete?: () => void; deleteLabel?: string }
    | { kind: 'head'; label: string }
    | { kind: 'sub'; label: string; items: () => MenuItem[]; disabled: boolean };

  function resolve(items: MenuItem[]): Resolved[] {
    return items.map((it) => {
      if (it.kind === 'sep' || it.kind === 'head') return it;
      if (it.kind === 'sub') return { ...it, disabled: !!it.disabled };
      if (it.kind === 'cmd') {
        const c = commandById(it.id);
        if (!c) return { kind: 'item', label: it.id, disabled: true, checkable: false };
        return {
          kind: 'item',
          label: t(c.label),
          action: c.run,
          checked: c.checked?.(),
          checkable: !!c.checked,
          disabled: c.enabled ? !c.enabled() : false,
          shortcut: shortcutText(c.id)
        };
      }
      return { ...it, disabled: !!it.disabled || !it.action, checkable: it.checked !== undefined };
    });
  }

  function run(action?: () => void) {
    if (!action) return;
    close();
    action();
  }
</script>

{#snippet entry(it: Extract<Resolved, { kind: 'item' }>)}
  <div class="entry">
    <button
      role={it.checkable ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={it.checkable ? !!it.checked : undefined}
      class:dis={it.disabled}
      disabled={it.disabled}
      onclick={() => run(it.action)}>
      <span class="ck" class:show={it.checkable} class:y={it.checked}></span>
      <span class="label">{it.label}</span>
      {#if it.note}<em>{it.note}</em>{/if}
      {#if it.shortcut}<kbd>{it.shortcut}</kbd>{/if}
    </button>
    {#if it.onDelete}
      {@const del = it.onDelete}
      <button class="del" title={it.deleteLabel} aria-label={it.deleteLabel} onclick={(e) => { e.stopPropagation(); del(); }}><Icon id="layer-delete" size={14} /></button>
    {/if}
  </div>
{/snippet}

<svelte:window
  onpointerdown={(e) => {
    if (open !== null && !bar.contains(e.target as Node)) close();
  }}
  onkeydown={(e) => {
    if (open !== null && e.key === 'Escape') close();
  }} />

<nav class="menubar" bind:this={bar} aria-label={t('menu.label')}>
  <img class="mark" src={logo} alt="" aria-hidden="true" />
  {#each menus as m, i (m.key)}
    <div class="mi" class:open={open === i}>
      <button
        class="top"
        aria-haspopup="menu"
        aria-expanded={open === i}
        onclick={() => {
          sub = null;
          open = open === i ? null : i;
        }}
        onpointerenter={() => {
          if (open !== null && open !== i) {
            open = i;
            sub = null;
          }
        }}>{t(m.key)}</button>
      {#if open === i}
        <div class="dd" role="menu">
          {#each resolve(m.items()) as item, j (j)}
            {#if item.kind === 'sep'}
              <hr />
            {:else if item.kind === 'sub'}
              <div class="subwrap" role="none" onpointerenter={() => (sub = j)}>
                <button role="menuitem" aria-haspopup="menu" aria-expanded={sub === j} class:dis={item.disabled} disabled={item.disabled} onclick={() => (sub = j)}>
                  <span class="ck"></span>
                  <span class="label">{item.label}</span>
                  <span class="arrow" aria-hidden="true">
                    <svg viewBox="0 0 8 8" width="8" height="8"><path d="M2.5 1l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.3" /></svg>
                  </span>
                </button>
                {#if sub === j && !item.disabled}
                  <div class="dd subdd" role="menu">
                    {#each resolve(item.items()) as s, k (k)}
                      {#if s.kind === 'sep'}
                        <hr />
                      {:else if s.kind === 'head'}
                        <div class="head">{s.label}</div>
                      {:else if s.kind === 'item'}
                        {@render entry(s)}
                      {/if}
                    {/each}
                  </div>
                {/if}
              </div>
            {:else if item.kind === 'head'}
              <div class="head" role="none" onpointerenter={() => (sub = null)}>{item.label}</div>
            {:else}
              <div class="row" role="none" onpointerenter={() => (sub = null)}>{@render entry(item)}</div>
            {/if}
          {/each}
        </div>
      {/if}
    </div>
  {/each}
  {#if updates.found}
    <button class="upd" title={t('update.buttonTip', { v: updates.found.version })} onclick={() => (updates.open = true)}>
      <img class="hop" src={logo} alt="" aria-hidden="true" />
      {t('update.button')}
    </button>
  {/if}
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
    position: relative;
    z-index: 50;
  }
  .upd {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    margin-left: auto;
    padding: 0 10px 0 6px;
    border: 0;
    border-radius: 11px;
    background: var(--ui-accent);
    color: #fff;
    font-weight: 600;
    font-size: 12px;
    cursor: pointer;
    animation: upd-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .upd:hover {
    filter: brightness(1.1);
  }
  .hop {
    display: block;
    width: 14px;
    height: 14px;
    border-radius: 3px;
    transform-origin: 50% 100%;
    animation: hop 3.2s ease-in-out infinite;
  }
  .upd:hover .hop {
    animation-duration: 0.9s;
  }
  @keyframes hop {
    0%,
    70%,
    100% {
      transform: none;
    }
    74% {
      transform: scale(1.2, 0.8);
    }
    80% {
      transform: translateY(-4px) scale(0.9, 1.12);
    }
    86% {
      transform: translateY(-5px);
    }
    92% {
      transform: scale(1.22, 0.78);
    }
    96% {
      transform: scale(0.95, 1.05);
    }
  }
  @keyframes upd-in {
    from {
      transform: scale(0.6);
      opacity: 0;
    }
  }
  .mark {
    width: 18px;
    height: 18px;
    margin: 0 8px 0 3px;
    border-radius: 4px;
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
    min-width: 270px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
  }
  .subwrap {
    position: relative;
  }
  .subdd {
    left: calc(100% + 2px);
    top: -5px;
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
  .dd button:hover:not(:disabled),
  .subwrap button[aria-expanded='true'] {
    background: var(--ui-selection);
  }
  .dd button.dis {
    color: var(--ui-text-dim);
    opacity: 0.6;
    cursor: default;
  }
  .label {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .arrow {
    color: var(--ui-text-dim);
    display: grid;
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
  .entry {
    display: flex;
    align-items: center;
  }
  .dd .entry > button:first-child {
    flex: 1;
    min-width: 0;
  }
  .dd button.del {
    flex: none;
    width: 26px;
    justify-content: center;
    padding: 0;
    color: var(--ui-text-dim);
  }
  .dd button.del:hover {
    color: #fff;
    background: var(--ui-danger, #c0392b);
  }
  .head {
    padding: 6px 8px 2px;
    font-size: 11px;
    color: var(--ui-text-dim);
    user-select: none;
  }
  hr {
    border: 0;
    border-top: 1px solid var(--ui-border);
    margin: 4px 2px;
  }
</style>
