<script lang="ts">
  // Starts the editor after settings are loaded; applies screen colours, scale and user icons.
  // The M0 check screen stays reachable from Help.
  import { onMount } from 'svelte';
  import { userIcons } from './lib/ipc';
  import { applyScale, applyTheme, effectiveTheme } from './ui/theme';
  import { setUserIcons } from './ui/icons';
  import { settings } from './editor/settings.svelte';
  import Editor from './editor/Editor.svelte';
  import Satellite from './editor/Satellite.svelte';
  import { satellitePanel } from './editor/state.svelte';
  import DevScreen from './DevScreen.svelte';

  let screen = $state<'editor' | 'dev'>('editor');
  let iconVersion = $state(0);

  onMount(async () => {
    await settings.load();
    try {
      setUserIcons(await userIcons());
      iconVersion++;
    } catch (e) {
      console.error(e);
    }
  });

  // colours, scale and font follow the settings immediately
  $effect(() => {
    const v = settings.v;
    applyTheme(effectiveTheme(v.theme, v.customColors));
    applyScale(v.uiScale, v.uiFont, v.uiFontSize);
  });
</script>

<svelte:window
  oncontextmenu={(e) => {
    // No browser menu (Back, Reload, Inspect) in the app; text fields keep theirs.
    const el = e.target as HTMLElement;
    if (!(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) e.preventDefault();
  }} />

{#if !settings.loaded}
  <div class="boot"></div>
{:else if satellitePanel}
  <Satellite />
{:else if screen === 'editor'}
  <Editor {iconVersion} onDevScreen={() => (screen = 'dev')} />
{:else}
  <DevScreen onclose={() => (screen = 'editor')} />
{/if}

<style>
  .boot {
    height: 100%;
    background: var(--ui-bg);
  }
</style>
