<script lang="ts">
  // Starts the editor; the M0 check screen stays reachable from Help.
  import { onMount } from 'svelte';
  import { settingsGet, userIcons } from './lib/ipc';
  import { applyTheme, findTheme } from './ui/theme';
  import { setUserIcons } from './ui/icons';
  import Editor from './editor/Editor.svelte';
  import DevScreen from './DevScreen.svelte';

  let screen = $state<'editor' | 'dev'>('editor');
  let iconVersion = $state(0);

  onMount(async () => {
    try {
      const s = await settingsGet();
      applyTheme(findTheme(typeof s.theme === 'string' ? s.theme : 'dark'));
      setUserIcons(await userIcons());
      iconVersion++;
    } catch (e) {
      console.error(e);
    }
  });
</script>

<svelte:window
  oncontextmenu={(e) => {
    // No browser menu (Back, Reload, Inspect) in the app; text fields keep theirs.
    const el = e.target as HTMLElement;
    if (!(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) e.preventDefault();
  }} />

{#if screen === 'editor'}
  <Editor {iconVersion} onDevScreen={() => (screen = 'dev')} />
{:else}
  <DevScreen onclose={() => (screen = 'editor')} />
{/if}
