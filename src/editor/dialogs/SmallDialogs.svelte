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
  import { appInfo, jsonList, jsonSave, type AppInfo } from '../../lib/ipc';
  import { layout } from '../layout.svelte';
  import { settings, DEFAULT_LABEL_COLORS } from '../settings.svelte';
  import { newId } from '../../model/doc';
  import logo from '../../assets/logo.png';

  let { kind, onclose }: { kind: 'grow' | 'shrink' | 'border' | 'about' | 'shortcuts' | 'ask' | 'saveLayout' | 'labels'; onclose: () => void } = $props();
  let layoutName = $state('');
  let presetName = $state('');
  let presetField: { settle: () => Promise<void> } | undefined = $state();
  function setLabel(i: number, c: string) {
    const list = [...settings.v.labelColors];
    list[i] = c;
    settings.set({ labelColors: list });
    ed.rev++;
  }
  async function savePreset() {
    await presetField?.settle();
    const name = presetName.trim();
    if (!name) return ed.toast('labels.nameNeeded');
    settings.set({ labelPresets: [...settings.v.labelPresets.filter((p) => p.name !== name), { name, colors: [...settings.v.labelColors] }] });
    presetName = '';
    ed.toast('labels.saved', { name });
  }
  function usePreset(colors: string[]) {
    settings.set({ labelColors: [...colors] });
    ed.rev++;
  }
  let nameField: { settle: () => Promise<void> } | undefined = $state();
  async function saveLayout() {
    await nameField?.settle();
    const name = layoutName.trim();
    if (!name) return ed.toast('layoutMenu.nameNeeded');
    // the same name replaces that workspace
    const same = (await jsonList('layouts').catch(() => [])).find((x) => x.name === name);
    const id = same?.id ?? newId('layout');
    await jsonSave('layouts', { id, name, json: JSON.stringify(layout.l) });
    settings.set({ activeLayout: id });
    layout.savedRev++;
    ed.toast(same ? 'layoutMenu.replaced' : 'layoutMenu.saved', { name });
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
{:else if kind === 'labels'}
  <Dialog title={t('labels.title')} {onclose} width={460}>
    <div class="lcgrid">
      {#each settings.v.labelColors as c, i (i)}
        <label class="lcell">
          <input type="color" value={c} oninput={(e) => setLabel(i, (e.currentTarget as HTMLInputElement).value)} />
          <span>{i + 1}</span>
        </label>
      {/each}
    </div>
    <div class="row">
      <TextField bind:this={presetField} width={0} bind:value={presetName} placeholder={t('labels.presetName')} label={t('labels.presetName')} />
      <button class="btn" onclick={savePreset}>{t('labels.savePreset')}</button>
      <button class="btn" onclick={() => usePreset(DEFAULT_LABEL_COLORS)}>{t('settings.resetColors')}</button>
    </div>
    {#if settings.v.labelPresets.length}
      <div class="presets">
        {#each settings.v.labelPresets as p (p.name)}
          <span class="chip">
            <button onclick={() => usePreset(p.colors)} title={t('labels.usePreset')}>
              <span class="mini">{#each p.colors.slice(0, 8) as c, i (i)}<i style:background={c}></i>{/each}</span>
              {p.name}
            </button>
            <button class="x" aria-label={t('labels.deletePreset')} title={t('labels.deletePreset')} onclick={() => settings.set({ labelPresets: settings.v.labelPresets.filter((x) => x.name !== p.name) })}>×</button>
          </span>
        {/each}
      </div>
    {/if}
    <p class="note">{t('labels.note')}</p>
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
      {#each ['mouseSpace', 'mouseAltLeft', 'mouseAltRight', 'mouseAltKey', 'mouseShiftBrush', 'mouseSelect', 'mousePickLayer', 'mouseWheel'] as k (k)}
        <div class="kr"><span>{t(`shortcuts.${k}`)}</span><span class="keys"><kbd>{t(`shortcuts.${k}Key`)}</kbd></span></div>
      {/each}
    </div>
  </Dialog>
{/if}

<style>
  .lcgrid {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 6px;
    margin-bottom: 10px;
  }
  .lcell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    color: var(--ui-text-dim);
    font-size: 0.9em;
    cursor: pointer;
  }
  .lcell input {
    width: 36px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: none;
    cursor: pointer;
  }
  .presets {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
  }
  .chip {
    display: inline-flex;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    overflow: hidden;
  }
  .chip button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 8px;
    border: 0;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .chip .x {
    color: var(--ui-text-dim);
    padding: 0 6px;
    border-left: 1px solid var(--ui-border);
  }
  .mini {
    display: inline-flex;
  }
  .mini i {
    width: 6px;
    height: 12px;
  }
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
