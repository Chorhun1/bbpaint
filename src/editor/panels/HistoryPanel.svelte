<script lang="ts">
  // Work history (SPEC 4.11): every undo step. Click a row to go back or forward to it.
  import { t } from '../../i18n';
  import { editor as ed } from '../state.svelte';

  const list = $derived.by(() => {
    void ed.histRev;
    void ed.active;
    return ed.history.list();
  });
</script>

<ol class="hist" aria-label={t('panels.history')}>
  <li class:on={list.applied === 0}>
    <button onclick={() => ed.historyJump(0)}>{t('historyPanel.start')}</button>
  </li>
  {#each list.labels as label, i (i)}
    <li class:on={i + 1 === list.applied} class:future={i + 1 > list.applied}>
      <button onclick={() => ed.historyJump(i + 1)}>{t(label)}</button>
    </li>
  {/each}
</ol>

<style>
  .hist {
    list-style: none;
    margin: 0;
    padding: 2px 0;
    overflow-y: auto;
  }
  li button {
    display: block;
    width: 100%;
    height: var(--ui-row-h);
    padding: 0 var(--ui-gap);
    border: 0;
    background: none;
    text-align: left;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  li button:hover {
    background: var(--ui-panel-head);
  }
  li.on button {
    background: var(--ui-selection);
    box-shadow: inset 2px 0 0 var(--ui-accent);
  }
  li.future button {
    color: var(--ui-text-dim);
    font-style: italic;
  }
</style>
