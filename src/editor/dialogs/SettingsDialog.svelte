<script lang="ts">
  // Settings (SPEC 4.14): search box on top, sections on the left. Every change applies at once
  // and is saved.
  import { onMount } from 'svelte';
  import { t } from '../../i18n';
  import Dialog from '../../ui/Dialog.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import TextField from '../../ui/TextField.svelte';
  import Seg from '../../ui/Seg.svelte';
  import Check from '../../ui/Check.svelte';
  import Select from '../../ui/Select.svelte';
  import { settings, DEFAULT_SETTINGS, type AppSettings } from '../settings.svelte';
  import { BUILTIN_THEMES, COLOR_TOKENS, THEME_PRESETS, effectiveTheme, type ColorToken } from '../../ui/theme';
  import { layout, type ToolbarPos } from '../layout.svelte';
  import { editor as ed } from '../state.svelte';
  import { COMMANDS, comboOf, keymap, keysOf, settingsSection } from '../commands';
  import { startAutosave } from '../fileOps';
  import { appInfo, dataDirMove, jsonDelete, jsonList, jsonSave, pickFile, pickFolder, pickSavePath, writeFile, type AppInfo, type NamedJson } from '../../lib/ipc';
  import { newId } from '../../model/doc';

  let { onclose }: { onclose: () => void } = $props();

  const SECTIONS = ['general', 'display', 'colors', 'canvas', 'input', 'data', 'external', 'file'] as const;
  type Section = (typeof SECTIONS)[number];
  let section = $state<Section>((SECTIONS as readonly string[]).includes(settingsSection) ? (settingsSection as Section) : 'general');
  let query = $state('');
  let info = $state<AppInfo | null>(null);
  let themes = $state<NamedJson[]>([]);
  let themeName = $state('');
  let recording = $state<string | null>(null);
  let shortcutFilter = $state('');

  onMount(() => {
    void appInfo().then((i) => (info = i));
    void loadThemes();
  });
  async function loadThemes() {
    themes = await jsonList('themes').catch(() => []);
  }

  const v = $derived(settings.v);
  const set = (p: Partial<AppSettings>) => settings.set(p);

  /** With a search, only matching rows show (in every section). */
  const q = $derived(query.trim().toLowerCase());
  const show = (key: string, sec: Section) => (q ? t(key).toLowerCase().includes(q) || t(`settings.${sec}`).toLowerCase().includes(q) : section === sec);
  const sectionHas = (sec: Section, keys: string[]) => keys.some((k) => show(k, sec));

  // ---------- colours ----------
  const colors = $derived(effectiveTheme(v.theme, v.customColors).colors);
  function setColor(token: ColorToken, hex: string) {
    set({ theme: 'custom', customColors: { ...colors, [token]: hex } });
  }
  function toHex6(c: string): string {
    const m = c.match(/^#([0-9a-f]{6})/i);
    if (m) return '#' + m[1];
    const r = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (r) return '#' + [r[1], r[2], r[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('');
    return '#000000';
  }
  async function saveTheme() {
    const name = themeName.trim();
    if (!name) return ed.toast('settings.themeNameNeeded');
    await jsonSave('themes', { id: newId('theme'), name, json: JSON.stringify(colors) });
    themeName = '';
    await loadThemes();
    ed.toast('settings.themeSaved', { name });
  }
  function useTheme(th: NamedJson) {
    try {
      set({ theme: 'custom', customColors: JSON.parse(th.json) });
    } catch {
      ed.toast('settings.badThemeFile');
    }
  }
  async function exportTheme() {
    const p = await pickSavePath(t('settings.exportTheme'), 'bbpaint-theme.json', [{ name: 'JSON', extensions: ['json'] }]);
    if (p) await writeFile(p, new TextEncoder().encode(JSON.stringify({ bbpaintTheme: 1, colors }, null, 2)));
  }
  async function importTheme() {
    const f = await pickFile(t('settings.importTheme'), [{ name: 'JSON', extensions: ['json'] }]);
    if (!f) return;
    try {
      const j = JSON.parse(new TextDecoder().decode(f.bytes));
      const c = j.colors ?? j;
      const clean: Partial<Record<ColorToken, string>> = {};
      for (const k of COLOR_TOKENS) if (typeof c[k] === 'string') clean[k] = c[k];
      if (!Object.keys(clean).length) throw new Error('empty');
      set({ theme: 'custom', customColors: clean });
    } catch {
      ed.toast('settings.badThemeFile');
    }
  }

  // ---------- shortcuts ----------
  const conflicts = $derived.by(() => {
    void v.shortcuts;
    const m = keymap();
    const out = new Map<string, string[]>();
    for (const [k, ids] of m) if (ids.length > 1) for (const id of ids) out.set(id + '|' + k, ids.filter((x) => x !== id));
    return out;
  });
  function setKeys(id: string, keys: string[] | null) {
    set({ shortcuts: { ...v.shortcuts, [id]: keys } });
  }
  function onRecordKey(e: KeyboardEvent) {
    if (!recording) return;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') {
      recording = null;
      return;
    }
    const combo = comboOf(e);
    if (!combo) return;
    const id = recording;
    recording = null;
    const cur = keysOf(id);
    if (!cur.includes(combo)) setKeys(id, [...cur, combo]);
  }
  const shortcutRows = $derived.by(() => {
    const f = shortcutFilter.trim().toLowerCase();
    return COMMANDS.filter((c) => !f || t(c.label).toLowerCase().includes(f) || keysOf(c.id).join(' ').toLowerCase().includes(f));
  });

  // ---------- data ----------
  async function moveData() {
    const dir = await pickFolder(t('settings.pickDataFolder'));
    if (!dir) return;
    try {
      await dataDirMove(dir);
      ed.toast('settings.dataMoved');
    } catch (e) {
      ed.toast('settings.dataMoveFailed', { reason: String(e) });
    }
  }
  async function pickFfmpeg() {
    const f = await pickFile(t('settings.ffmpegPick'), [{ name: 'ffmpeg', extensions: ['exe'] }]);
    if (f) set({ ffmpegPath: f.path });
  }
  async function exportSettings() {
    const p = await pickSavePath(t('settings.exportSettings'), 'bbpaint-settings.json', [{ name: 'JSON', extensions: ['json'] }]);
    if (p) await writeFile(p, new TextEncoder().encode(JSON.stringify({ ...settings.v, layout: settings.v.layout }, null, 2)));
  }
  async function importSettings() {
    const f = await pickFile(t('settings.importSettings'), [{ name: 'JSON', extensions: ['json'] }]);
    if (!f) return;
    try {
      const j = JSON.parse(new TextDecoder().decode(f.bytes));
      const patch: Record<string, unknown> = {};
      for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in j) patch[k] = j[k];
      set(patch as Partial<AppSettings>);
      if (typeof patch.layout === 'string') layout.load();
      ed.toast('settings.imported');
    } catch {
      ed.toast('settings.badSettingsFile');
    }
  }
</script>

<svelte:window onkeydowncapture={onRecordKey} />

<Dialog title={t('settings.title')} {onclose} width={760}>
  <div class="top">
    <TextField width={0} bind:value={query} placeholder={t('settings.search')} label={t('settings.search')} oncommit={(x) => (query = x)} />
  </div>
  <div class="cols">
    <nav class="nav">
      {#each SECTIONS as s (s)}
        <button class:on={!q && section === s} onclick={() => ((section = s), (query = ''))}>{t(`settings.${s}`)}</button>
      {/each}
    </nav>
    <div class="content">
      {#if sectionHas('general', ['settings.language', 'settings.startScreen', 'settings.autosave', 'settings.confirmOnExit', 'settings.backup', 'settings.autosaveToFile'])}
        {#if q}<h3>{t('settings.general')}</h3>{/if}
        {#if show('settings.language', 'general')}
          <div class="row"><span class="lbl">{t('settings.language')}</span><Select label={t('settings.language')} options={[{ value: 'ko', label: t('settings.languageKo') }]} value="ko" onchange={() => {}} /></div>
        {/if}
        {#if show('settings.startScreen', 'general')}
          <div class="row">
            <span class="lbl">{t('settings.startScreen')}</span>
            <Seg label={t('settings.startScreen')} options={[{ value: 'home', label: t('settings.startHome') }, { value: 'last', label: t('settings.startLast') }]} value={v.startScreen} onchange={(x) => set({ startScreen: x })} />
          </div>
        {/if}
        {#if show('settings.autosave', 'general')}
          <div class="row">
            <span class="lbl">{t('settings.autosave')}</span>
            <NumberField unit={t('units.minute')} min={0} max={60} width={70} value={v.autosaveMinutes} onchange={(x) => (set({ autosaveMinutes: x }), startAutosave())} />
            <span class="note inline">{t('settings.autosaveNote')}</span>
          </div>
        {/if}
        {#if show('settings.autosaveToFile', 'general')}
          <div class="row"><span class="lbl"></span><Check label={t('settings.autosaveToFile')} checked={v.autosaveToFile} onchange={(x) => set({ autosaveToFile: x })} /></div>
        {/if}
        {#if show('settings.backup', 'general')}
          <div class="row">
            <span class="lbl">{t('settings.backup')}</span>
            <Check label={t('settings.backupOnSave')} checked={v.backupOnSave} onchange={(x) => set({ backupOnSave: x })} />
            <NumberField label={t('settings.backupKeep')} unit={t('units.count')} min={1} max={100} width={64} value={v.backupKeep} onchange={(x) => set({ backupKeep: x })} />
          </div>
          <p class="note">{t('settings.backupNote')}</p>
        {/if}
        {#if show('settings.confirmOnExit', 'general')}
          <div class="row"><span class="lbl"></span><Check label={t('settings.confirmOnExit')} checked={v.confirmOnExit} onchange={(x) => set({ confirmOnExit: x })} /></div>
        {/if}
      {/if}

      {#if sectionHas('display', ['settings.uiFont', 'settings.uiFontSize', 'settings.uiScale', 'settings.theme', 'settings.toolbarPos'])}
        {#if q}<h3>{t('settings.display')}</h3>{/if}
        {#if show('settings.theme', 'display')}
          <div class="row">
            <span class="lbl">{t('settings.theme')}</span>
            <Seg
              label={t('settings.theme')}
              options={[...BUILTIN_THEMES.map((th) => ({ value: th.id, label: t(`theme.${th.id}`) })), { value: 'custom', label: t('theme.custom') }]}
              value={v.theme}
              onchange={(x) => set(x === 'custom' ? { theme: 'custom', customColors: { ...colors } } : { theme: x })} />
          </div>
        {/if}
        {#if show('settings.uiScale', 'display')}
          <div class="row"><span class="lbl">{t('settings.uiScale')}</span><NumberField unit={t('units.percent')} min={75} max={200} step={5} width={70} value={Math.round(v.uiScale * 100)} onchange={(x) => set({ uiScale: x / 100 })} /></div>
        {/if}
        {#if show('settings.uiFont', 'display')}
          <div class="row"><span class="lbl">{t('settings.uiFont')}</span><TextField width={220} value={v.uiFont} placeholder={t('settings.uiFontPlaceholder')} label={t('settings.uiFont')} oncommit={(x) => set({ uiFont: x })} /></div>
        {/if}
        {#if show('settings.uiFontSize', 'display')}
          <div class="row"><span class="lbl">{t('settings.uiFontSize')}</span><NumberField unit={t('units.px')} min={10} max={20} step={0.5} decimals={1} width={70} value={v.uiFontSize} onchange={(x) => set({ uiFontSize: x })} /></div>
        {/if}
        {#if show('settings.toolbarPos', 'display')}
          <div class="row">
            <span class="lbl">{t('settings.toolbarPos')}</span>
            <Seg
              label={t('settings.toolbarPos')}
              options={(['left', 'right', 'top', 'bottom'] as ToolbarPos[]).map((p) => ({ value: p, label: t(`settings.toolbar_${p}`) }))}
              value={layout.l.toolbar}
              onchange={(x) => layout.setToolbar(x)} />
          </div>
        {/if}
      {/if}

      {#if sectionHas('colors', ['settings.colors', ...COLOR_TOKENS.map((k) => `theme.tokens.${k}`)])}
        {#if q}<h3>{t('settings.colors')}</h3>{/if}
        {#if !q || show('settings.colors', 'colors')}
          <div class="tpresets">
            {#each THEME_PRESETS as p (p.id)}
              <button class="tcard" title={t(`themePresets.${p.id}`)} onclick={() => set(p.id === 'dark' || p.id === 'light' ? { theme: p.id } : { theme: 'custom', customColors: { ...p.colors } })} style:--bg={p.colors.bg} style:--pn={p.colors.panel} style:--hd={p.colors.panelHead} style:--tx={p.colors.text} style:--ac={p.colors.accent} style:--l={p.colors.toolLeft} style:--r={p.colors.toolRight} style:--bd={p.colors.border}>
                <span class="sample"><i class="h"></i><i class="p"><b></b><b class="a"></b></i><i class="c"><u></u><u class="r"></u></i></span>
                <span class="tn">{t(`themePresets.${p.id}`)}</span>
              </button>
            {/each}
          </div>
        {/if}
        <div class="colors">
          {#each COLOR_TOKENS as k (k)}
            {#if show(`theme.tokens.${k}`, 'colors') || show('settings.colors', 'colors')}
              <label class="crow">
                <input type="color" value={toHex6(colors[k])} oninput={(e) => setColor(k, (e.currentTarget as HTMLInputElement).value)} />
                <span>{t(`theme.tokens.${k}`)}</span>
                <code>{colors[k]}</code>
              </label>
            {/if}
          {/each}
        </div>
        {#if !q || show('settings.colors', 'colors')}
          <div class="row wrap">
            <TextField width={160} bind:value={themeName} placeholder={t('settings.themeName')} label={t('settings.themeName')} oncommit={(x) => (themeName = x)} />
            <button class="btn" onclick={saveTheme}>{t('settings.saveTheme')}</button>
            <button class="btn" onclick={exportTheme}>{t('settings.exportTheme')}</button>
            <button class="btn" onclick={importTheme}>{t('settings.importTheme')}</button>
            <button class="btn" onclick={() => set({ theme: 'dark', customColors: {} })}>{t('settings.resetColors')}</button>
          </div>
          {#if themes.length}
            <div class="themes">
              {#each themes as th (th.id)}
                <span class="chip">
                  <button onclick={() => useTheme(th)}>{th.name}</button>
                  <button class="x" title={t('settings.deleteTheme')} aria-label={t('settings.deleteTheme')} onclick={async () => (await jsonDelete('themes', th.id), loadThemes())}>×</button>
                </span>
              {/each}
            </div>
          {/if}
        {/if}
      {/if}

      {#if sectionHas('canvas', ['settings.canvasBg', 'settings.checker', 'settings.grid', 'settings.pixelGrid', 'settings.brushCursor'])}
        {#if q}<h3>{t('settings.canvas')}</h3>{/if}
        {#if show('settings.canvasBg', 'canvas')}
          <div class="row">
            <span class="lbl">{t('settings.canvasBg')}</span>
            <Seg label={t('settings.canvasBg')} options={[{ value: 'checker', label: t('settings.bgChecker') }, { value: 'solid', label: t('settings.bgSolid') }]} value={v.canvasBg} onchange={(x) => set({ canvasBg: x })} />
            {#if v.canvasBg === 'solid'}<input type="color" value={v.canvasBgColor} oninput={(e) => set({ canvasBgColor: (e.currentTarget as HTMLInputElement).value })} />{/if}
          </div>
        {/if}
        {#if show('settings.checker', 'canvas')}
          <div class="row">
            <span class="lbl">{t('settings.checker')}</span>
            <input type="color" value={v.checkerA} oninput={(e) => set({ checkerA: (e.currentTarget as HTMLInputElement).value })} aria-label={t('settings.checkerA')} />
            <input type="color" value={v.checkerB} oninput={(e) => set({ checkerB: (e.currentTarget as HTMLInputElement).value })} aria-label={t('settings.checkerB')} />
            <NumberField label={t('settings.cellSize')} unit={t('units.px')} min={2} max={64} width={64} value={v.checkerSize} onchange={(x) => set({ checkerSize: x })} />
          </div>
        {/if}
        {#if show('settings.grid', 'canvas')}
          <div class="row">
            <span class="lbl">{t('settings.grid')}</span>
            <input type="color" value={toHex6(v.gridColor)} oninput={(e) => set({ gridColor: (e.currentTarget as HTMLInputElement).value })} aria-label={t('settings.gridColor')} />
            <NumberField label={t('fields.width')} unit={t('units.px')} min={1} max={512} width={64} value={v.gridW} onchange={(x) => set({ gridW: x })} />
            <NumberField label={t('fields.height')} unit={t('units.px')} min={1} max={512} width={64} value={v.gridH} onchange={(x) => set({ gridH: x })} />
          </div>
        {/if}
        {#if show('settings.brushCursor', 'canvas')}
          <div class="row">
            <span class="lbl">{t('settings.brushCursor')}</span>
            <input type="color" value={v.brushCursorColor} disabled={v.brushCursorInvert} oninput={(e) => set({ brushCursorColor: (e.currentTarget as HTMLInputElement).value })} aria-label={t('settings.brushCursor')} />
            <Check label={t('settings.brushCursorInvert')} checked={v.brushCursorInvert} onchange={(x) => set({ brushCursorInvert: x })} />
          </div>
        {/if}
        {#if show('settings.pixelGrid', 'canvas')}
          <div class="row">
            <span class="lbl">{t('settings.pixelGrid')}</span>
            <NumberField label={t('settings.minZoom')} unit={t('units.percent')} min={200} max={6400} step={100} width={76} value={v.pixelGridMinZoom * 100} onchange={(x) => set({ pixelGridMinZoom: x / 100 })} />
          </div>
        {/if}
      {/if}

      {#if sectionHas('input', ['settings.wheel', 'settings.shortcuts'])}
        {#if q}<h3>{t('settings.input')}</h3>{/if}
        {#if show('settings.wheel', 'input')}
          <div class="row">
            <span class="lbl">{t('settings.wheel')}</span>
            <Seg label={t('settings.wheel')} options={[{ value: 'zoom', label: t('settings.wheelZoom') }, { value: 'scroll', label: t('settings.wheelScroll') }]} value={v.wheel} onchange={(x) => set({ wheel: x })} />
          </div>
          <div class="row">
            <span class="lbl">{t('settings.zoomStep')}</span>
            <Seg label={t('settings.zoomStep')} options={[{ value: '0', label: t('settings.zoomStepList') }, { value: '25', label: '±25%' }, { value: '50', label: '±50%' }, { value: '100', label: '±100%' }]} value={String(v.zoomStepPct)} onchange={(x) => set({ zoomStepPct: Number(x) })} />
          </div>
        {/if}
        {#if show('settings.shortcuts', 'input') || section === 'input'}
          <div class="row">
            <span class="lbl">{t('settings.shortcuts')}</span>
            <TextField width={0} bind:value={shortcutFilter} placeholder={t('shortcuts.search')} label={t('shortcuts.search')} oncommit={(x) => (shortcutFilter = x)} />
            <button class="btn" onclick={() => set({ shortcuts: {} })}>{t('settings.resetAllKeys')}</button>
          </div>
          <div class="keys">
            {#each shortcutRows as c (c.id)}
              {@const ks = keysOf(c.id)}
              <div class="krow">
                <span class="kl">{t(c.label)}</span>
                <span class="kk">
                  {#each ks as k (k)}
                    {@const other = conflicts.get(c.id + '|' + k)}
                    <span class="key" class:conflict={!!other} title={other ? t('settings.conflictWith', { names: other.map((o) => t(COMMANDS.find((x) => x.id === o)!.label)).join(', ') }) : ''}>
                      {k}<button aria-label={t('settings.removeKey')} title={t('settings.removeKey')} onclick={() => setKeys(c.id, ks.filter((x) => x !== k))}>×</button>
                    </span>
                  {/each}
                  <button class="add" class:rec={recording === c.id} onclick={() => (recording = c.id)}>{recording === c.id ? t('settings.pressKey') : t('settings.addKey')}</button>
                  {#if v.shortcuts[c.id]}<button class="add" onclick={() => setKeys(c.id, null)}>{t('settings.defaultKey')}</button>{/if}
                </span>
              </div>
            {/each}
          </div>
          <p class="note">{t('settings.toolKeyNote')}</p>
        {/if}
      {/if}

      {#if sectionHas('data', ['settings.dataDir', 'settings.iconsDir'])}
        {#if q}<h3>{t('settings.data')}</h3>{/if}
        {#if show('settings.dataDir', 'data')}
          <div class="row"><span class="lbl">{t('settings.dataDir')}</span><code class="path">{info?.dataDir ?? ''}</code></div>
          <div class="row"><span class="lbl"></span><button class="btn" onclick={moveData}>{t('settings.moveData')}</button></div>
          <p class="note">{t('settings.dataNote')}</p>
        {/if}
        {#if show('settings.iconsDir', 'data')}
          <div class="row"><span class="lbl">{t('settings.iconsDir')}</span><code class="path">{info?.iconsDir ?? ''}</code></div>
          <p class="note">{t('settings.iconsNote')}</p>
        {/if}
      {/if}

      {#if sectionHas('external', ['settings.ffmpeg'])}
        {#if q}<h3>{t('settings.external')}</h3>{/if}
        <div class="row">
          <span class="lbl">{t('settings.ffmpeg')}</span>
          <code class="path">{v.ffmpegPath ?? t('settings.ffmpegNone')}</code>
          <button class="btn" onclick={pickFfmpeg}>{t('export.browse')}</button>
          {#if v.ffmpegPath}<button class="btn" onclick={() => set({ ffmpegPath: null })}>{t('settings.clear')}</button>{/if}
        </div>
        <p class="note">{t('settings.ffmpegNote')}</p>
      {/if}

      {#if sectionHas('file', ['settings.exportSettings', 'settings.importSettings'])}
        {#if q}<h3>{t('settings.file')}</h3>{/if}
        <div class="row">
          <button class="btn" onclick={exportSettings}>{t('settings.exportSettings')}</button>
          <button class="btn" onclick={importSettings}>{t('settings.importSettings')}</button>
        </div>
      {/if}
    </div>
  </div>
</Dialog>

<style>
  .top {
    display: flex;
    margin-bottom: 10px;
  }
  .cols {
    display: flex;
    gap: 14px;
    min-height: 420px;
  }
  .nav {
    width: 128px;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 1px;
    border-right: 1px solid var(--ui-border);
    padding-right: 8px;
  }
  .nav button {
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 3px;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .nav button.on {
    background: var(--ui-selection);
    box-shadow: inset 2px 0 0 var(--ui-accent);
  }
  .content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  h3 {
    margin: 10px 0 2px;
    font-size: 1em;
    color: var(--ui-text-dim);
  }
  .row.wrap {
    flex-wrap: wrap;
    margin-top: 8px;
  }
  .inline {
    margin: 0;
  }
  .tpresets {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
    gap: 6px;
    margin-bottom: 12px;
  }
  .tcard {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px;
    border: 1px solid var(--ui-border);
    border-radius: 5px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .tcard:hover {
    border-color: var(--ui-accent);
  }
  .sample {
    position: relative;
    display: block;
    height: 44px;
    border-radius: 3px;
    background: var(--bg);
    border: 1px solid var(--bd);
    overflow: hidden;
  }
  .sample .h {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: 8px;
    background: var(--hd);
  }
  .sample .p {
    position: absolute;
    right: 0;
    top: 8px;
    bottom: 0;
    width: 36%;
    background: var(--pn);
    border-left: 1px solid var(--bd);
  }
  .sample .p b {
    position: absolute;
    left: 4px;
    right: 4px;
    top: 6px;
    height: 3px;
    border-radius: 2px;
    background: var(--tx);
    opacity: 0.8;
  }
  .sample .p b.a {
    top: 13px;
    right: 10px;
    background: var(--ac);
    opacity: 1;
  }
  .sample .c {
    position: absolute;
    left: 6px;
    top: 14px;
    display: flex;
    gap: 3px;
  }
  .sample .c u {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: var(--l);
  }
  .sample .c u.r {
    background: var(--r);
  }
  .tn {
    font-size: 0.92em;
  }
  .colors {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 14px;
  }
  .crow {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 28px;
    cursor: pointer;
  }
  .crow code {
    margin-left: auto;
    color: var(--ui-text-dim);
    font-size: 0.9em;
  }
  input[type='color'] {
    width: 30px;
    height: 22px;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: none;
    cursor: pointer;
  }
  .themes {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
  }
  .chip {
    display: inline-flex;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    overflow: hidden;
  }
  .chip button {
    height: 24px;
    padding: 0 8px;
    border: 0;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .chip .x {
    color: var(--ui-text-dim);
    padding: 0 6px;
    border-left: 1px solid var(--ui-border);
  }
  .keys {
    max-height: 300px;
    overflow: auto;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
  }
  .krow {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 3px 8px;
    border-bottom: 1px solid color-mix(in srgb, var(--ui-border) 50%, transparent);
  }
  .kl {
    flex: 1;
    min-width: 0;
  }
  .kk {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .key {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 0 0 6px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
  }
  .key.conflict {
    border-color: var(--ui-danger);
    color: var(--ui-danger);
  }
  .key button {
    border: 0;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    padding: 0 5px;
  }
  .add {
    height: 22px;
    padding: 0 7px;
    border: 1px dashed var(--ui-border);
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .add.rec {
    border-color: var(--ui-accent);
    color: var(--ui-accent);
  }
  .path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ui-text-dim);
    user-select: text;
  }
</style>
