<script lang="ts">
  // What changed in each version: shown once after an update (start screen, before the tutorial),
  // and from Help at any time.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import { APP_VERSION, noteKey } from '../patchNotes';

  let { versions, onclose }: { versions: string[]; onclose: () => void } = $props();
  const items = (v: string) => t(noteKey(v)).split('\n').filter((x) => x.trim());
</script>

<Dialog title={t('notes.title')} {onclose} closeLabel={t('notes.ok')} width={600}>
  <div class="notes">
    {#each versions as v (v)}
      <section>
        <h3>{t('notes.version', { v })}{#if v === APP_VERSION}<span class="now">{t('notes.current')}</span>{/if}</h3>
        <ul>
          {#each items(v) as it, i (i)}
            <li>{it}</li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
</Dialog>

<style>
  .notes {
    max-height: min(60vh, 520px);
    overflow: auto;
    padding-right: 4px;
  }
  section + section {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--ui-border);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 8px;
    font-size: 14px;
  }
  .now {
    padding: 1px 8px;
    border-radius: 9px;
    background: var(--ui-accent);
    color: #fff;
    font-size: 11px;
    font-weight: 600;
  }
  ul {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    line-height: 1.5;
  }
</style>
