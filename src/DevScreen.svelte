<script lang="ts">
  // M0 check screen: shows that the base parts work (text file, theme colours,
  // icon registry, number/text fields, data folder and DB from the Rust core).
  import { onMount } from 'svelte';
  import { t } from './i18n';
  import { appInfo, isTauri, settingsGet, settingsSet, userIcons, type AppInfo } from './lib/ipc';
  import { BUILTIN_THEMES, COLOR_TOKENS, applyTheme, cssVar, findTheme } from './ui/theme';
  import { builtinIconIds, setUserIcons, userIconIds } from './ui/icons';
  import Icon from './ui/Icon.svelte';
  import NumberField from './ui/NumberField.svelte';
  import TextField from './ui/TextField.svelte';
  import ToolStrip from './ui/ToolStrip.svelte';

  let { onclose }: { onclose?: () => void } = $props();

  let info = $state<AppInfo | null>(null);
  let loadError = $state('');
  let themeId = $state('dark');
  let iconVersion = $state(0);
  let userIconCount = $state(0);
  const userIds = $derived.by(() => {
    void iconVersion;
    return new Set(userIconIds());
  });

  let width = $state(16);
  let height = $state(16);
  let opacity = $state(100);
  let angle = $state(0);
  let duration = $state(100);
  let layerName = $state('');
  let commits = $state<string[]>([]);

  onMount(async () => {
    try {
      const settings = await settingsGet();
      themeId = typeof settings.theme === 'string' ? settings.theme : 'dark';
      applyTheme(findTheme(themeId));
      info = await appInfo();
      const icons = await userIcons();
      setUserIcons(icons);
      userIconCount = icons.length;
      iconVersion++;
    } catch (e) {
      loadError = String(e);
    }
  });

  async function chooseTheme(id: string) {
    themeId = id;
    applyTheme(findTheme(id));
    await settingsSet({ theme: id });
  }

  const rows = $derived(
    info
      ? [
          ['info.version', info.version],
          ['info.runtime', t(isTauri() ? 'info.runtimeTauri' : 'info.runtimeBrowser')],
          ['info.dataDir', info.dataDir],
          ['info.dbPath', info.dbPath],
          ['info.dbVersion', String(info.dbVersion)],
          ['info.tables', info.tables.join(', ')],
          ['info.settingsPath', info.settingsPath],
          ['info.iconsDir', info.iconsDir],
          ['info.userIcons', t('info.userIconsCount', { count: userIconCount })]
        ]
      : []
  );
</script>

<div class="shell">
  <header class="titlebar">
    <span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    <strong>{t('app.nameTentative')}</strong>
    <span class="dim">{t('app.devScreen')}</span>
    {#if onclose}<button class="back" onclick={onclose}>{t('app.backToEditor')}</button>{/if}
  </header>

  <main class="grid">
    <section class="panel">
      <h2 class="ph">{t('info.title')}</h2>
      <div class="pb">
        {#if loadError}
          <p class="err">{t('info.loadFailed', { message: loadError })}</p>
        {:else if !info}
          <p class="dim">{t('info.loading')}</p>
        {:else}
          <dl class="kv">
            {#each rows as [key, value] (key)}
              <dt>{t(key)}</dt>
              <dd title={value}>{value}</dd>
            {/each}
          </dl>
        {/if}
        <p class="hint">{t('app.devScreenHint')}</p>
      </div>

      <h2 class="ph">{t('theme.title')}</h2>
      <div class="pb">
        <div class="seg" role="radiogroup" aria-label={t('theme.title')}>
          {#each BUILTIN_THEMES as th (th.id)}
            <button
              role="radio"
              aria-checked={themeId === th.id}
              class:on={themeId === th.id}
              onclick={() => chooseTheme(th.id)}>{t(`theme.${th.id}`)}</button>
          {/each}
        </div>
        <p class="hint">{t('theme.saved')}</p>
        <div class="tokens">
          {#each COLOR_TOKENS as token (token)}
            <div class="tok">
              <i style:background="var({cssVar(token)})"></i>
              <span>{t(`theme.tokens.${token}`)}</span>
            </div>
          {/each}
        </div>
      </div>
    </section>

    <section class="panel">
      <h2 class="ph">{t('tools.barTitle')}</h2>
      <div class="pb">
        <ToolStrip {iconVersion} />
        <p class="hint">{t('tools.barHint')}</p>
      </div>

      <h2 class="ph">{t('fields.title')}</h2>
      <div class="pb fields">
        <div class="frow">
          <NumberField label={t('fields.width')} unit={t('units.px')} min={1} max={512} bind:value={width} />
          <NumberField label={t('fields.height')} unit={t('units.px')} min={1} max={512} bind:value={height} />
        </div>
        <div class="frow">
          <NumberField label={t('fields.opacity')} unit={t('units.percent')} min={0} max={100} bind:value={opacity} />
          <NumberField label={t('fields.angle')} unit={t('units.degree')} min={-360} max={360} bind:value={angle} />
          <NumberField label={t('fields.duration')} unit={t('units.ms')} min={10} max={10000} step={10} width={72} bind:value={duration} />
        </div>
        <div class="frow">
          <span class="dim">{t('fields.layerName')}</span>
          <TextField
            width={200}
            placeholder={t('fields.layerNamePlaceholder')}
            bind:value={layerName}
            oncommit={(v) => (commits = [v, ...commits].slice(0, 5))} />
        </div>
        <div class="frow dim">
          {t('fields.committed')}:
          <b class="commit">{commits[0] ?? t('fields.nothingYet')}</b>
        </div>
        <p class="hint">{t('fields.imeHint')}</p>
      </div>

      <h2 class="ph">{t('icons.title')}</h2>
      <div class="pb">
        <div class="icons">
          {#each builtinIconIds() as id (id)}
            <div class="ic" title={id} class:user={userIds.has(id)}>
              <Icon {id} size={22} version={iconVersion} />
              <span>{id}</span>
            </div>
          {/each}
        </div>
        <p class="hint">{t('icons.hint')}</p>
      </div>
    </section>
  </main>
</div>

<style>
  .shell {
    height: 100%;
    display: grid;
    grid-template-rows: 30px minmax(0, 1fr);
  }
  .titlebar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 10px;
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
  }
  .back {
    margin-left: auto;
    height: 22px;
    padding: 0 10px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-panel);
    cursor: pointer;
  }
  .mark {
    display: grid;
    grid-template-columns: repeat(2, 5px);
    gap: 1px;
  }
  .mark i {
    width: 5px;
    height: 5px;
    background: var(--ui-accent);
  }
  .mark i:nth-child(2),
  .mark i:nth-child(3) {
    background: var(--ui-text);
  }
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 420px) minmax(0, 1fr);
    gap: 8px;
    padding: 8px;
    overflow: auto;
  }
  .panel {
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    overflow: hidden;
    align-self: start;
  }
  .ph {
    margin: 0;
    height: var(--ui-panel-head-h);
    display: flex;
    align-items: center;
    padding: 0 var(--ui-gap);
    font-size: 1em;
    font-weight: 600;
    background: var(--ui-panel-head);
    border-bottom: 1px solid var(--ui-border);
    border-top: 1px solid var(--ui-border);
  }
  .ph:first-child {
    border-top: 0;
  }
  .pb {
    padding: var(--ui-gap);
  }
  .dim {
    color: var(--ui-text-dim);
  }
  .err {
    color: var(--ui-danger);
    margin: 0;
  }
  .hint {
    margin: 8px 0 0;
    color: var(--ui-text-dim);
    font-size: 0.95em;
    line-height: 1.5;
  }
  .kv {
    display: grid;
    grid-template-columns: 96px minmax(0, 1fr);
    gap: 4px 10px;
    margin: 0;
  }
  .kv dt {
    color: var(--ui-text-dim);
  }
  .kv dd {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
  }
  .seg {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
  }
  .seg button {
    height: 22px;
    padding: 0 12px;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .seg button.on {
    background: var(--ui-selection);
    color: var(--ui-text);
  }
  .tokens {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 10px;
    margin-top: 10px;
  }
  .tok {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tok i {
    width: 16px;
    height: 16px;
    border-radius: 3px;
    border: 1px solid var(--ui-border);
    flex: none;
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .frow {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
  }
  .commit {
    color: var(--ui-text);
    font-weight: 600;
    user-select: text;
  }
  .icons {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
    gap: 2px 8px;
  }
  .ic {
    display: flex;
    align-items: center;
    gap: 8px;
    height: var(--ui-row-h);
    color: var(--ui-text);
  }
  .ic span {
    color: var(--ui-text-dim);
    font-size: 0.92em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ic.user span {
    color: var(--ui-accent);
  }
</style>
