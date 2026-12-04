<script lang="ts">
  // Start home (SPEC 4.1): new canvas buttons, open, recent projects with thumbnails, and the
  // list of projects that can be recovered after a crash.
  import { onMount } from 'svelte';
  import { t } from '../i18n';
  import { editor as ed } from './state.svelte';
  import { discardRecovery, listRecovery, openDialog, openPath, openRecovery } from './fileOps';
  import { fileExists, fileName, recentList, recentRemove, type RecentRow, type RecoveryRow } from '../lib/ipc';
  import logo from '../assets/logo.png';

  let { onnew }: { onnew: (size: number) => void } = $props();

  let recent = $state<RecentRow[]>([]);
  let missing = $state<Set<string>>(new Set());
  let recovery = $state<RecoveryRow[]>([]);

  async function load() {
    recent = await recentList().catch(() => []);
    recovery = await listRecovery();
    const gone = new Set<string>();
    for (const r of recent) if (!(await fileExists(r.path).catch(() => false))) gone.add(r.path);
    missing = gone;
  }
  onMount(() => void load());

  function when(ms: number): string {
    if (!ms) return '';
    const d = new Date(ms);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const p = (n: number) => String(n).padStart(2, '0');
    return sameDay ? t('home.today', { time: `${p(d.getHours())}:${p(d.getMinutes())}` }) : `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
  }

  async function remove(path: string) {
    await recentRemove(path);
    await load();
  }
</script>

<div class="home">
  <div class="inner">
    <header>
      <img src={logo} alt="" class="logo" />
      <div>
        <h1>bbpaint</h1>
        <p>{t('home.tagline')}</p>
      </div>
      {#if ed.tabs.length}
        <button class="back" onclick={() => (ed.screen = 'editor')}>{t('home.backToEditor')}</button>
      {/if}
    </header>

    {#if recovery.length}
      <section class="recovery">
        <h2>{t('home.recoveryTitle')}</h2>
        <p class="dim">{t('home.recoveryNote')}</p>
        {#each recovery as r (r.id)}
          <div class="rrow">
            <span>{t('home.recoveryItem', { time: when(r.modifiedMs) })}</span>
            <button class="btn primary" onclick={async () => (await openRecovery(r), load())}>{t('home.recover')}</button>
            <button class="btn" onclick={async () => (await discardRecovery(r), load())}>{t('home.discard')}</button>
          </div>
        {/each}
      </section>
    {/if}

    <section class="start">
      <h2>{t('home.new')}</h2>
      <div class="newrow">
        {#each [16, 32, 64] as s (s)}
          <button class="tile" onclick={() => onnew(s)}>
            <span class="sq" style:--k={s === 16 ? 0.45 : s === 32 ? 0.7 : 1}></span>
            <b>{s} × {s}</b>
            <small>{t('newDoc.image')}</small>
          </button>
        {/each}
        <button class="tile" onclick={() => onnew(0)}>
          <span class="plus">+</span>
          <b>{t('home.custom')}</b>
          <small>{t('home.customNote')}</small>
        </button>
        <button class="tile" onclick={() => void openDialog()}>
          <span class="plus">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 7h6l2 2h10v10H3z" /></svg>
          </span>
          <b>{t('home.open')}</b>
          <small>{t('home.openNote')}</small>
        </button>
      </div>
    </section>

    <section class="recent">
      <h2>{t('home.recent')}</h2>
      {#if !recent.length}
        <p class="dim">{t('home.noRecent')}</p>
      {:else}
        <div class="grid">
          {#each recent as r (r.path)}
            {@const gone = missing.has(r.path)}
            <div class="card" class:gone>
              <button class="open" disabled={gone} title={r.path} onclick={() => void openPath(r.path)}>
                <span class="th">{#if r.thumb}<img src={r.thumb} alt="" />{/if}</span>
                <b>{r.name || fileName(r.path)}</b>
                <small>{r.width} × {r.height} {t('units.px')}{r.openedAt ? ', ' + when(r.openedAt) : ''}</small>
                {#if gone}<small class="warn">{t('home.missing')}</small>{/if}
              </button>
              <button class="x" title={t('files.removeFromRecent')} aria-label={t('files.removeFromRecent')} onclick={() => remove(r.path)}>×</button>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>
</div>

<style>
  .home {
    height: 100%;
    overflow: auto;
    background: var(--ui-bg);
  }
  .inner {
    max-width: 920px;
    margin: 0 auto;
    padding: 36px 28px 48px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-bottom: 26px;
  }
  .logo {
    width: 64px;
    height: 64px;
    border-radius: 14px;
  }
  h1 {
    margin: 0;
    font-size: 1.9em;
    letter-spacing: 0.01em;
  }
  header p {
    margin: 2px 0 0;
    color: var(--ui-text-dim);
  }
  .back {
    margin-left: auto;
    height: 30px;
    padding: 0 14px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-panel);
    cursor: pointer;
  }
  h2 {
    font-size: 1.05em;
    margin: 0 0 10px;
  }
  section {
    margin-bottom: 26px;
  }
  .dim {
    color: var(--ui-text-dim);
    margin: 0 0 8px;
  }
  .recovery {
    padding: 12px 14px;
    border: 1px solid var(--ui-accent);
    border-radius: 6px;
    background: color-mix(in srgb, var(--ui-accent) 8%, var(--ui-panel));
  }
  .rrow {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 0;
  }
  .rrow span {
    flex: 1;
  }
  .btn {
    height: 28px;
    padding: 0 12px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .btn.primary {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
    color: #fff;
    font-weight: 600;
  }
  .newrow {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 10px;
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 16px 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    background: var(--ui-panel);
    cursor: pointer;
  }
  .tile:hover {
    border-color: var(--ui-accent);
  }
  .sq {
    width: calc(44px * var(--k));
    height: calc(44px * var(--k));
    margin: calc(22px * (1 - var(--k))) 0 6px;
    border: 2px solid var(--ui-text-dim);
    border-radius: 3px;
  }
  .plus {
    height: 44px;
    margin-bottom: 6px;
    display: grid;
    place-items: center;
    font-size: 30px;
    color: var(--ui-text-dim);
  }
  .tile small,
  .card small {
    color: var(--ui-text-dim);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 10px;
  }
  .card {
    position: relative;
  }
  .card .open {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 8px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    background: var(--ui-panel);
    cursor: pointer;
    text-align: left;
  }
  .card .open:hover:not(:disabled) {
    border-color: var(--ui-accent);
  }
  .card.gone .open {
    opacity: 0.5;
    cursor: default;
  }
  .th {
    height: 110px;
    display: grid;
    place-items: center;
    border-radius: 4px;
    background: repeating-conic-gradient(#3a3846 0 25%, #2c2a35 0 50%) 0 0 / 12px 12px;
    margin-bottom: 4px;
  }
  .th img {
    max-width: 100%;
    max-height: 100%;
    image-rendering: pixelated;
  }
  b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .warn {
    color: var(--ui-danger) !important;
  }
  .x {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: 3px;
    background: rgba(0, 0, 0, 0.5);
    color: #fff;
    cursor: pointer;
    opacity: 0;
  }
  .card:hover .x {
    opacity: 1;
  }
</style>
