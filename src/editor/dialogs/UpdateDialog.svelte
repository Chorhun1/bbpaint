<script lang="ts">
  // A newer version is out: what changed, then [Update now] or [Later] (the menu bar button stays).
  // Update now saves or asks about open work like quitting; the download shows on UpdateOverlay.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import { updates, installUpdate, notesFromRelease } from '../updates.svelte';

  const u = $derived(updates.found!);
  const sections = $derived(
    notesFromRelease(u.notes)
      .split(/\n\s*\n/)
      .map((block) => {
        const [title, ...body] = block.split('\n');
        const items = body.map((l) => l.trim()).filter(Boolean);
        const list = items.length > 0 && items.every((l) => l.startsWith('* '));
        return { title: title.trim(), body: list ? '' : body.join('\n').trim(), items: list ? items.map((l) => l.slice(2)) : [] };
      })
      .filter((s) => s.title)
  );
  const mb = $derived(u.size ? (u.size / 1048576).toFixed(1) : '');

  function close() {
    updates.open = false;
  }
</script>

<Dialog title={t('update.title')} onclose={close} onapply={() => void installUpdate()} applyLabel={t('update.now')} closeLabel={t('update.later')} width={560} height={560}>
  <div class="upd">
    <p class="head">{t('update.available', { v: u.version, cur: u.current })}</p>
    <div class="list">
      {#each sections as s, i (i)}
        <section>
          <h4>{s.title}</h4>
          {#if s.body}<p>{s.body}</p>{/if}
          {#if s.items.length}<ul>{#each s.items as it, j (j)}<li>{it}</li>{/each}</ul>{/if}
        </section>
      {:else}
        <p>{t('update.noNotes')}</p>
      {/each}
    </div>
    {#if updates.error}
      <p class="err">{t(updates.error)}</p>
    {:else}
      <p class="hint">{t('update.hint', { mb })}</p>
    {/if}
  </div>
</Dialog>

<style>
  .upd {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    gap: 8px;
  }
  .head {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--ui-text);
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0 6px 0 0;
    border-top: 1px solid var(--ui-border);
    border-bottom: 1px solid var(--ui-border);
  }
  section {
    padding: 10px 0 2px;
  }
  h4 {
    margin: 0 0 6px;
    font-size: 13px;
    color: var(--ui-text);
  }
  p {
    margin: 0 0 8px;
    line-height: 1.6;
    color: var(--ui-text-dim);
    white-space: pre-line;
  }
  ul {
    margin: 0 0 8px;
    padding-left: 18px;
    line-height: 1.6;
    color: var(--ui-text-dim);
  }
  .hint,
  .err {
    margin: 0;
    font-size: 12px;
  }
  .err {
    color: var(--ui-danger, #d33);
  }
</style>
