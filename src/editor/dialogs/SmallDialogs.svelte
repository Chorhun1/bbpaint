<script lang="ts">
  // Grow / shrink / border selection (one number), the question window, about and the shortcut list.
  import { onMount } from 'svelte';
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { editor as ed } from '../state.svelte';
  import { ui } from '../ui.svelte';
  import { COMMANDS, keysOf, openSettings } from '../commands';
  import { appInfo, jsonSave, type AppInfo } from '../../lib/ipc';
  import { layout } from '../layout.svelte';
  import { newId } from '../../model/doc';
  import logo from '../../assets/logo.png';

  let { kind, onclose }: { kind: 'grow' | 'shrink' | 'border' | 'about' | 'shortcuts' | 'ask' | 'saveLayout'; onclose: () => void } = $props();
  let layoutName = $state('');
  let nameField: { settle: () => Promise<void> } | undefined = $state();
  async function saveLayout() {
    await nameField?.settle();
    const name = layoutName.trim();
    if (!name) return ed.toast('layoutMenu.nameNeeded');
    await jsonSave('layouts', { id: newId('layout'), name, json: JSON.stringify(layout.l) });
    ed.toast('layoutMenu.saved', { name });
    onclose();
  }

  let amount = $state(1);
  let info = $state<AppInfo | null>(null);
  let filter = $state('');
  onMount(() => {
    if (kind === 'about') void appInfo().then((i) => (info = i));
  });

  function applyAmount() {
    if (kind === 'grow') ed.growSelection(amount);
    else if (kind === 'shrink') ed.growSelection(-amount);
    else ed.borderSelection(amount);
    onclose();
  }

  const groups = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    const m = new Map<string, { label: string; keys: string[] }[]>();
    for (const c of COMMANDS) {
      const label = t(c.label);
      const keys = keysOf(c.id);
      if (!keys.length) continue;
      if (q && !label.toLowerCase().includes(q) && !keys.join(' ').toLowerCase().includes(q)) continue;
      const g = t(c.group);
      m.set(g, [...(m.get(g) ?? []), { label, keys }]);
    }
    return [...m.entries()];
  });

  const LICENSES = [
    ['Tauri', 'MIT / Apache-2.0'],
    ['Svelte', 'MIT'],
    ['Vite', 'MIT'],
    ['fflate', 'MIT'],
    ['rusqlite', 'MIT'],
    ['SQLite', 'Public Domain'],
    ['serde, serde_json', 'MIT / Apache-2.0'],
    ['dirs', 'MIT / Apache-2.0'],
    ['base64', 'MIT / Apache-2.0']
  ];
</script>

{#if kind === 'grow' || kind === 'shrink' || kind === 'border'}
  <Dialog title={t(`selectAmount.${kind}`)} {onclose} onapply={applyAmount} width={340}>
    <div class="row">
      <span class="lbl">{t('selectAmount.amount')}</span>
      <NumberField unit={t('units.px')} min={1} max={256} width={70} value={amount} onchange={(v) => (amount = v)} />
    </div>
  </Dialog>
{:else if kind === 'saveLayout'}
  <Dialog title={t('layoutMenu.saveTitle')} {onclose} onapply={saveLayout} applyLabel={t('layoutMenu.save')} width={380}>
    <div class="row">
      <span class="lbl">{t('layoutMenu.name')}</span>
      <TextField bind:this={nameField} width={200} bind:value={layoutName} label={t('layoutMenu.name')} />
    </div>
  </Dialog>
{:else if kind === 'ask' && ui.ask}
  {@const a = ui.ask}
  <Dialog title={a.title} onclose={() => a.resolve('cancel')} closeLabel={t('common.cancel')} width={440}>
    <p class="msg">{a.message}</p>
    {#snippet extra()}
      {#each a.buttons.filter((b) => b.id !== 'cancel') as b (b.id)}
        <button class="btn" class:primary={b.kind === 'primary'} class:danger={b.kind === 'danger'} onclick={() => a.resolve(b.id)}>{b.label}</button>
      {/each}
    {/snippet}
  </Dialog>
{:else if kind === 'about'}
  <Dialog title={t('about.title')} {onclose} width={420}>
    <div class="about">
      <img class="logo" src={logo} alt="" aria-hidden="true" />
      <div>
        <b class="name">bbpaint</b>
        <div class="note">{t('about.version', { v: info?.version ?? '' })}</div>
        <div class="note">{t('about.tagline')}</div>
      </div>
    </div>
    <h3>{t('about.licenses')}</h3>
    <table>
      <tbody>
        {#each LICENSES as [n, l] (n)}
          <tr><td>{n}</td><td class="dim">{l}</td></tr>
        {/each}
      </tbody>
    </table>
  </Dialog>
{:else if kind === 'shortcuts'}
  <Dialog title={t('shortcuts.title')} {onclose} width={560}>
    <div class="row">
      <TextField width={0} bind:value={filter} placeholder={t('shortcuts.search')} label={t('shortcuts.search')} oncommit={(v) => (filter = v)} />
      <button class="btn" onclick={() => openSettings('shortcuts')}>{t('shortcuts.edit')}</button>
    </div>
    <div class="list">
      {#each groups as [g, items] (g)}
        <h3>{g}</h3>
        {#each items as it (it.label)}
          <div class="kr"><span>{it.label}</span><span class="keys">{#each it.keys as k (k)}<kbd>{k}</kbd>{/each}</span></div>
        {/each}
      {/each}
      <h3>{t('shortcuts.groupMouse')}</h3>
      {#each ['mouseSpace', 'mouseAltLeft', 'mouseAltRight', 'mouseAltKey', 'mouseShiftBrush', 'mouseSelect', 'mouseWheel'] as k (k)}
        <div class="kr"><span>{t(`shortcuts.${k}`)}</span><span class="keys"><kbd>{t(`shortcuts.${k}Key`)}</kbd></span></div>
      {/each}
    </div>
  </Dialog>
{/if}

<style>
  .msg {
    margin: 0;
    line-height: 1.55;
    white-space: pre-line;
  }
  :global(.dlg .btn.danger) {
    color: var(--ui-danger);
  }
  .about {
    display: flex;
    gap: 14px;
    align-items: center;
  }
  .logo {
    width: 64px;
    height: 64px;
    border-radius: 12px;
  }
  .name {
    font-size: 1.4em;
  }
  h3 {
    margin: 14px 0 6px;
    font-size: 1em;
    color: var(--ui-text-dim);
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  td {
    padding: 3px 0;
    border-bottom: 1px solid var(--ui-border);
  }
  .dim {
    color: var(--ui-text-dim);
    text-align: right;
  }
  .list {
    max-height: 60vh;
    overflow: auto;
    margin-top: 6px;
  }
  .kr {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    padding: 3px 0;
    border-bottom: 1px solid color-mix(in srgb, var(--ui-border) 50%, transparent);
  }
  .keys {
    display: flex;
    gap: 4px;
  }
  kbd {
    font: inherit;
    padding: 0 6px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    white-space: nowrap;
  }
</style>
