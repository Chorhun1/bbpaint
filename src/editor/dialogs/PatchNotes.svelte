<script lang="ts">
  // What changed in each version: shown once after an update (start screen, before the tutorial),
  // and from Help at any time. One version per page, newest first; older ones with the buttons.
  // A version's text is sections separated by an empty line: the first line is the title.
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import { APP_VERSION, noteKey } from '../patchNotes';

  let { versions, onclose }: { versions: string[]; onclose: () => void } = $props();
  let page = $state(0);
  const v = $derived(versions[Math.min(page, versions.length - 1)]);
  const sections = $derived(
    t(noteKey(v))
      .split(/\n\s*\n/)
      .map((block) => {
        const [title, ...body] = block.split('\n');
        // lines starting with "* " are list items; any other lines are a paragraph
        const items = body.map((l) => l.trim()).filter(Boolean);
        const list = items.length > 0 && items.every((l) => l.startsWith('* '));
        return { title: title.trim(), body: list ? '' : body.join('\n').trim(), items: list ? items.map((l) => l.slice(2)) : [] };
      })
      .filter((s) => s.title)
  );
</script>

<Dialog title={t('notes.title')} {onclose} closeLabel={t('notes.ok')} width={640} height={640}>
  <div class="notes">
    <h3>{t('notes.version', { v })}{#if v === APP_VERSION}<span class="now">{t('notes.current')}</span>{/if}</h3>
    {#key v}
      <div class="list">
        {#each sections as s, i (i)}
          <section>
            <h4>{s.title}</h4>
            {#if s.body}<p>{s.body}</p>{/if}
            {#if s.items.length}<ul>{#each s.items as it, j (j)}<li>{it}</li>{/each}</ul>{/if}
          </section>
          <hr />
        {/each}
      </div>
    {/key}
  </div>
  {#snippet extra()}
    {#if versions.length > 1}
      <div class="pager">
        <button class="btn" disabled={page >= versions.length - 1} onclick={() => page++}>{t('notes.prev')}</button>
        <span>{t('notes.page', { n: page + 1, total: versions.length })}</span>
        <button class="btn" disabled={page <= 0} onclick={() => page--}>{t('notes.next')}</button>
      </div>
    {/if}
  {/snippet}
</Dialog>

<style>
  .notes {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 6px;
    font-size: 15px;
  }
  .now {
    padding: 1px 8px;
    border-radius: 9px;
    background: var(--ui-accent);
    color: #fff;
    font-size: 11px;
    font-weight: 600;
  }
  .list {
    overflow: auto;
    padding-right: 6px;
  }
  section {
    padding: 10px 0 2px;
  }
  h4 {
    margin: 0 0 6px;
    font-size: 13.5px;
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
  li + li {
    margin-top: 2px;
  }
  hr {
    margin: 0;
    border: 0;
    border-top: 1px solid var(--ui-border);
  }
  .pager {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .pager span {
    min-width: 44px;
    text-align: center;
    color: var(--ui-text-dim);
  }
</style>
