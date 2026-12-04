<script lang="ts">
  // A panel in its own window: just that panel, plus a button to put it back.
  import { onMount } from 'svelte';
  import { t } from '../i18n';
  import { editor as ed, satellitePanel } from './state.svelte';
  import { palettes } from './palette.svelte';
  import { startSatellite } from './remote';
  import type { PanelId } from './layout.svelte';
  import PanelBody from './dock/PanelBody.svelte';
  import { isTauri } from '../lib/ipc';

  const panel = satellitePanel as PanelId;
  let ready = $state(false);

  onMount(async () => {
    document.title = `${t(`panels.${panel}`)} - bbpaint`;
    await palettes.load();
    await startSatellite();
    ready = true;
  });

  async function dockBack() {
    if (isTauri()) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close(); // the close handler tells the main window
    } else window.close();
  }
</script>

<div class="sat">
  <header>
    <b>{t(`panels.${panel}`)}</b>
    <button onclick={dockBack} title={t('workspace.dockBackTip')}>{t('workspace.dockBack')}</button>
  </header>
  <div class="body">
    {#if ready && ed.tabs.length}
      <PanelBody id={panel} dock={panel === 'layers' ? 'bottom' : 'right'} />
    {:else if ready}
      <p class="empty">{t('workspace.noProject')}</p>
    {/if}
  </div>
  {#if ed.toastText}<div class="toast" role="status">{ed.toastText}</div>{/if}
</div>

<style>
  .sat {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--ui-panel);
    position: relative;
  }
  header {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    height: var(--ui-panel-head-h);
    padding: 0 6px 0 var(--ui-gap);
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
  }
  header button {
    margin-left: auto;
    height: 20px;
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
  }
  .empty {
    color: var(--ui-text-dim);
    padding: 12px;
  }
  .toast {
    position: absolute;
    left: 50%;
    bottom: 12px;
    transform: translateX(-50%);
    padding: 5px 12px;
    background: var(--ui-panel-head);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    pointer-events: none;
  }
</style>
