<script lang="ts">
  // Palette (simple version; the database-backed palette list comes in M6).
  import { t } from '../i18n';
  import { editor as ed } from './editor.svelte';
  import { parseHex, toHex } from '../model/color';
</script>

<section class="panel">
  <h2 class="ph">
    {t('palette.title')}
    <button
      class="add"
      title={t('palette.addTip')}
      onclick={() => {
        const c = toHex(ed.colorFor(ed.pickerTarget));
        if (!ed.palette.includes(c)) ed.palette = [...ed.palette, c];
      }}>{t('palette.add')}</button>
  </h2>
  <div class="pb">
    <div class="grid">
      {#each ed.palette as hex, i (hex + i)}
        <button
          class="sw"
          style:background={hex}
          title={t('palette.swatchTip', { hex })}
          aria-label={t('palette.swatchTip', { hex })}
          onclick={() => ed.setColor('left', parseHex(hex)!)}
          oncontextmenu={(e) => {
            e.preventDefault();
            ed.setColor('right', parseHex(hex)!);
          }}></button>
      {/each}
    </div>
  </div>
</section>

<style>
  .panel {
    border-bottom: 1px solid var(--ui-border);
  }
  .ph {
    margin: 0;
    height: var(--ui-panel-head-h);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 4px 0 var(--ui-gap);
    font-size: 1em;
    font-weight: 600;
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
  }
  .add {
    height: 20px;
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-panel);
    font-weight: 400;
    cursor: pointer;
  }
  .pb {
    padding: var(--ui-gap);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 2px;
  }
  .sw {
    aspect-ratio: 1;
    padding: 0;
    border: 1px solid rgba(0, 0, 0, 0.45);
    border-radius: 2px;
    cursor: pointer;
  }
  .sw:hover {
    outline: 1px solid var(--ui-text);
  }
</style>
