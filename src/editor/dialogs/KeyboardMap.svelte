<script lang="ts">
  // Shortcut editor with a keyboard picture (like Premiere / Filmora). Pick Ctrl / Shift / Alt (or
  // hold them), and every key shows what it does with them. Press a key on the real keyboard or
  // click one to see all its uses. To give a command a key: pick the command in the list, then
  // click a key (or drag the command onto a key). Presets: defaults, Photoshop, Aseprite, and sets
  // saved under a name.
  import { t } from '../../i18n';
  import { settings } from '../settings.svelte';
  import { COMMANDS, KEY_PRESETS, comboOf, keymap, keysOf, presetOverrides } from '../commands';
  import TextField from '../../ui/TextField.svelte';
  import Icon from '../../ui/Icon.svelte';
  import { editor as ed } from '../state.svelte';

  const v = $derived(settings.v);
  type Key = { k: string; label?: string; w?: number; mod?: 'Ctrl' | 'Shift' | 'Alt'; dead?: boolean };
  // Every row is 15 units wide and the navigation block 3 units, so keys line up like a real keyboard.
  // Sizes are fixed (see --u / --g); the whole board is scaled to fit instead of squeezing keys.
  const ROWS: Key[][] = [
    [{ k: 'Escape', label: 'Esc' }, { k: '', w: 1, dead: true }, ...[1, 2, 3, 4].map((n) => ({ k: `F${n}` })), { k: '', w: 0.5, dead: true }, ...[5, 6, 7, 8].map((n) => ({ k: `F${n}` })), { k: '', w: 0.5, dead: true }, ...[9, 10, 11, 12].map((n) => ({ k: `F${n}` }))],
    [{ k: '`' }, ...'1234567890'.split('').map((k) => ({ k })), { k: '-' }, { k: '=' }, { k: 'Backspace', label: 'Backspace', w: 2 }],
    [{ k: 'Tab', w: 1.5 }, ...'QWERTYUIOP'.split('').map((k) => ({ k })), { k: '[' }, { k: ']' }, { k: '\\', w: 1.5 }],
    [{ k: '', label: 'Caps', w: 1.75, dead: true }, ...'ASDFGHJKL'.split('').map((k) => ({ k })), { k: ';' }, { k: "'" }, { k: 'Enter', w: 2.25 }],
    [{ k: '', label: 'Shift', w: 2.25, mod: 'Shift' }, ...'ZXCVBNM'.split('').map((k) => ({ k })), { k: ',' }, { k: '.' }, { k: '/' }, { k: '', label: 'Shift', w: 2.75, mod: 'Shift' }],
    [{ k: '', label: 'Ctrl', w: 1.5, mod: 'Ctrl' }, { k: '', label: 'Win', w: 1.25, dead: true }, { k: '', label: 'Alt', w: 1.5, mod: 'Alt' }, { k: 'Space', label: 'Space', w: 6.5, dead: true }, { k: '', label: 'Alt', w: 1.5, mod: 'Alt' }, { k: '', label: 'Menu', w: 1.25, dead: true }, { k: '', label: 'Ctrl', w: 1.5, mod: 'Ctrl' }]
  ];
  const GAP: Key = { k: '', dead: true };
  const NAV: Key[][] = [
    [GAP, GAP, GAP],
    [{ k: 'Insert', label: 'Ins' }, { k: 'Home' }, { k: 'PageUp', label: 'PgUp' }],
    [{ k: 'Delete', label: 'Del' }, { k: 'End' }, { k: 'PageDown', label: 'PgDn' }],
    [GAP, GAP, GAP],
    [GAP, { k: 'Up', label: '↑' }, GAP],
    [{ k: 'Left', label: '←' }, { k: 'Down', label: '↓' }, { k: 'Right', label: '→' }]
  ];
  const keyWidth = (w = 1) => `calc(var(--u) * ${w} + var(--g) * ${w - 1})`;

  // the board keeps its own size and is scaled down as a whole when the window is narrow
  const BOARD_W = 1024;
  let fitW = $state(BOARD_W);
  const zoom = $derived(Math.min(1, fitW / BOARD_W));

  let mods = $state({ Ctrl: false, Shift: false, Alt: false });
  let held = $state({ Ctrl: false, Shift: false, Alt: false });
  const active = $derived({ Ctrl: mods.Ctrl || held.Ctrl, Shift: mods.Shift || held.Shift, Alt: mods.Alt || held.Alt });
  let picked = $state<string | null>(null); // selected key
  let cmd = $state<string | null>(null); // command waiting for a key
  let filter = $state('');
  let group = $state('all');
  let recording = $state<string | null>(null);
  let presetName = $state('');
  let naming = $state(false);

  const comboFor = (k: string, m = active) => [m.Ctrl && 'Ctrl', m.Shift && 'Shift', m.Alt && 'Alt', k].filter(Boolean).join('+');
  const map = $derived.by(() => {
    void v.shortcuts;
    return keymap();
  });
  const label = (id: string) => t(COMMANDS.find((c) => c.id === id)?.label ?? id);
  /** All combos that use a key (any modifiers). */
  function usesOf(k: string): { combo: string; ids: string[] }[] {
    const out: { combo: string; ids: string[] }[] = [];
    for (const [combo, ids] of map) if (combo.split('+').pop() === k) out.push({ combo, ids });
    return out.sort((a, b) => a.combo.length - b.combo.length);
  }

  function setKeys(id: string, keys: string[] | null) {
    settings.set({ shortcuts: { ...v.shortcuts, [id]: keys } });
  }
  function assign(id: string, combo: string) {
    const cur = keysOf(id);
    if (!cur.includes(combo)) setKeys(id, [...cur, combo]);
    ed.toast('keymap.assigned', { key: combo, name: label(id) });
  }
  function removeCombo(id: string, combo: string) {
    setKeys(
      id,
      keysOf(id).filter((x) => x !== combo)
    );
  }

  function clickKey(key: Key) {
    if (key.mod) {
      mods[key.mod] = !mods[key.mod];
      return;
    }
    if (key.dead || !key.k) return;
    picked = key.k;
    if (cmd) {
      assign(cmd, comboFor(key.k));
      cmd = null;
    }
  }

  function onKey(e: KeyboardEvent, down: boolean) {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    held = { Ctrl: e.ctrlKey || e.metaKey, Shift: e.shiftKey, Alt: e.altKey };
    if (!down) return;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) {
      e.preventDefault();
      return;
    }
    if (recording) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return void (recording = null);
      const combo = comboOf(e);
      if (combo) assign(recording, combo);
      recording = null;
      return;
    }
    if (e.key === 'Escape') {
      // Escape drops a picked command; otherwise it closes the window as usual
      if (cmd) {
        e.preventDefault();
        e.stopImmediatePropagation();
        cmd = null;
      }
      return;
    }
    const combo = comboOf(e);
    if (!combo) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    picked = combo.split('+').pop()!;
    if (cmd) {
      assign(cmd, combo);
      cmd = null;
    }
  }

  const groups = $derived(['all', ...new Set(COMMANDS.map((c) => c.group))]);
  const rows = $derived.by(() => {
    void v.shortcuts;
    const f = filter.trim().toLowerCase();
    return COMMANDS.filter((c) => (group === 'all' || c.group === group) && (!f || t(c.label).toLowerCase().includes(f) || keysOf(c.id).join(' ').toLowerCase().includes(f)));
  });

  // ----- presets -----
  const saved = $derived(v.keyPresets ?? []);
  function usePreset(id: string) {
    const p = KEY_PRESETS.find((x) => x.id === id);
    if (p) settings.set({ shortcuts: presetOverrides(p.keys), keyPreset: id });
    else {
      const s = saved.find((x) => x.id === id);
      if (s) settings.set({ shortcuts: { ...s.shortcuts }, keyPreset: id });
    }
  }
  function savePreset() {
    const name = presetName.trim();
    naming = false;
    if (!name) return;
    const same = saved.find((x) => x.name === name);
    const id = same?.id ?? `keys-${Date.now().toString(36)}`;
    settings.set({ keyPresets: [...saved.filter((x) => x.id !== id), { id, name, shortcuts: { ...v.shortcuts } }], keyPreset: id });
    presetName = '';
    ed.toast('keymap.saved', { name });
  }
  function deletePreset(id: string) {
    settings.set({ keyPresets: saved.filter((x) => x.id !== id), keyPreset: v.keyPreset === id ? 'default' : v.keyPreset });
  }
  const keyClass = (k: Key) => {
    if (k.mod) return active[k.mod] ? 'mod on' : 'mod';
    if (k.dead || !k.k) return 'dead';
    const ids = map.get(comboFor(k.k)) ?? [];
    if (ids.length > 1) return 'conflict';
    if (ids.length) return ids[0].startsWith('tool.') ? 'tool' : 'used';
    return '';
  };
</script>

<svelte:window onkeydown={(e) => onKey(e, true)} onkeyup={(e) => onKey(e, false)} onblur={() => (held = { Ctrl: false, Shift: false, Alt: false })} />

<div class="km">
  <div class="presets">
    <span class="dim">{t('keymap.preset')}</span>
    {#each KEY_PRESETS as p (p.id)}
      <button class="chip" class:on={(v.keyPreset ?? 'default') === p.id} onclick={() => usePreset(p.id)}>{t(p.label)}</button>
    {/each}
    {#each saved as p (p.id)}
      <span class="chip saved" class:on={v.keyPreset === p.id}>
        <button onclick={() => usePreset(p.id)}>{p.name}</button>
        <button class="x" title={t('keymap.deletePreset', { name: p.name })} aria-label={t('keymap.deletePreset', { name: p.name })} onclick={() => deletePreset(p.id)}><Icon id="layer-delete" size={13} /></button>
      </span>
    {/each}
    {#if naming}
      <TextField width={140} autofocus label={t('keymap.presetName')} placeholder={t('keymap.presetName')} value={presetName} oncommit={(x) => ((presetName = x), savePreset())} oncancel={() => (naming = false)} />
    {:else}
      <button class="chip add" onclick={() => (naming = true)}>{t('keymap.saveAs')}</button>
    {/if}
  </div>

  <div class="modbar">
    <span class="dim">{t('keymap.mods')}</span>
    {#each ['Ctrl', 'Shift', 'Alt'] as const as m (m)}
      <button class="modbtn" class:on={active[m]} aria-pressed={active[m]} onclick={() => (mods[m] = !mods[m])}>{m}</button>
    {/each}
    <span class="combo">{comboFor(t('keymap.anyKey'))}</span>
  </div>

  <div class="fit" bind:clientWidth={fitW}>
  <div class="board" style:width="{BOARD_W}px" style:zoom={zoom}>
    <div class="main">
      {#each ROWS as row, r (r)}
        <div class="krow">
          {#each row as key, i (i)}
            {@const ids = key.k && !key.dead && !key.mod ? (map.get(comboFor(key.k)) ?? []) : []}
            {@const n = key.k && !key.dead && !key.mod ? usesOf(key.k).length : 0}
            <button
              class="key {keyClass(key)}"
              class:picked={picked === key.k && !!key.k}
              class:spacer={key.dead && !key.label}
              style:width={keyWidth(key.w)}
              title={ids.length ? ids.map(label).join(', ') : ''}
              ondragover={(e) => e.preventDefault()}
              ondrop={(e) => {
                const id = e.dataTransfer?.getData('text/bb-cmd');
                if (id && key.k && !key.dead && !key.mod) {
                  e.preventDefault();
                  assign(id, comboFor(key.k));
                  picked = key.k;
                }
              }}
              onclick={() => clickKey(key)}>
              <span class="ka">{ids.length ? label(ids[0]) : ''}</span>
              <span class="kn">{key.label ?? key.k}</span>
              {#if n}<span class="cnt">{n}</span>{/if}
            </button>
          {/each}
        </div>
      {/each}
    </div>
    <div class="nav">
      {#each NAV as row, r (r)}
        <div class="krow">
          {#each row as key, i (i)}
            {@const ids = key.k && !key.dead ? (map.get(comboFor(key.k)) ?? []) : []}
            <button class="key {keyClass(key)}" class:picked={picked === key.k && !!key.k} class:spacer={key.dead} style:width={keyWidth(key.w)} title={ids.map(label).join(', ')} onclick={() => clickKey(key)}>
              <span class="ka">{ids.length ? label(ids[0]) : ''}</span>
              <span class="kn">{key.label ?? key.k}</span>
            </button>
          {/each}
        </div>
      {/each}
    </div>
  </div>
  </div>
  <p class="legend">
    <i class="sw used"></i>{t('keymap.lgUsed')}
    <i class="sw tool"></i>{t('keymap.lgTool')}
    <i class="sw conflict"></i>{t('keymap.lgConflict')}
    <span class="howto" class:wait={!!cmd} title={t('keymap.howto')}>{cmd ? t('keymap.pickKeyFor', { name: label(cmd) }) : t('keymap.howto')}</span>
  </p>

  <div class="detail">
    {#if picked}
      {@const uses = usesOf(picked)}
      <b class="pk">{picked}</b>
      {#if !uses.length}<span class="dim">{t('keymap.unused')}</span>{/if}
      {#each uses as u (u.combo)}
        {#each u.ids as id (id)}
          <span class="use" class:conflict={u.ids.length > 1}>{u.combo}: {label(id)}<button aria-label={t('settings.removeKey')} title={t('settings.removeKey')} onclick={() => removeCombo(id, u.combo)}>×</button></span>
        {/each}
      {/each}
    {:else}
      <span class="dim">{t('keymap.pickHint')}</span>
    {/if}
  </div>

  <div class="cmds">
    <div class="groups" role="tablist">
      {#each groups as g (g)}
        <button role="tab" aria-selected={group === g} class:on={group === g} onclick={() => (group = g)}>{g === 'all' ? t('keymap.all') : t(g)}</button>
      {/each}
    </div>
    <div class="list">
      <div class="search">
        <TextField width={0} bind:value={filter} placeholder={t('shortcuts.search')} label={t('shortcuts.search')} oncommit={(x) => (filter = x)} />
        <button class="btn" onclick={() => usePreset(v.keyPreset ?? 'default')}>{t('keymap.resetPreset')}</button>
      </div>
      <div class="rows">
        {#each rows as c (c.id)}
          {@const ks = keysOf(c.id)}
          <div
            class="crow"
            class:sel={cmd === c.id}
            role="button"
            tabindex="-1"
            draggable="true"
            ondragstart={(e) => e.dataTransfer?.setData('text/bb-cmd', c.id)}
            onclick={() => (cmd = cmd === c.id ? null : c.id)}
            onkeydown={() => {}}>
            <span class="cl">{t(c.label)}</span>
            <span class="ck">
              {#each ks as k (k)}
                {@const ids = map.get(k) ?? []}
                <span class="kc" class:conflict={ids.length > 1}>{k}<button aria-label={t('settings.removeKey')} title={t('settings.removeKey')} onclick={(e) => (e.stopPropagation(), removeCombo(c.id, k))}>×</button></span>
              {/each}
              <button class="add" class:rec={recording === c.id} onclick={(e) => (e.stopPropagation(), (recording = c.id))}>{recording === c.id ? t('settings.pressKey') : t('settings.addKey')}</button>
            </span>
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .km {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    --km-board: color-mix(in srgb, var(--ui-text) 6%, var(--ui-panel));
    --km-key: var(--ui-input-bg);
    --km-key-border: color-mix(in srgb, var(--ui-text) 22%, transparent);
    --km-key-shadow: color-mix(in srgb, var(--ui-text) 14%, transparent);
  }
  .dim {
    color: var(--ui-text-dim);
  }
  .presets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--ui-border);
    border-radius: 13px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .chip.on {
    border-color: var(--ui-accent);
    background: color-mix(in srgb, var(--ui-accent) 25%, var(--ui-input-bg));
  }
  .chip.saved {
    padding: 0 2px 0 10px;
    gap: 2px;
  }
  .chip.saved button {
    border: 0;
    background: none;
    cursor: pointer;
    padding: 0;
  }
  .chip .x {
    width: 20px;
    height: 20px;
    display: grid;
    place-items: center;
    border-radius: 10px !important;
    color: var(--ui-text-dim);
  }
  .chip .x:hover {
    color: #fff;
    background: var(--ui-danger, #c0392b) !important;
  }
  .chip.add {
    border-style: dashed;
  }
  .modbar {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
  }
  .modbtn {
    width: 64px;
    height: 28px;
    border: 1px solid var(--km-key-border);
    border-radius: 14px;
    background: var(--km-key);
    color: var(--ui-text);
    cursor: pointer;
    font-weight: 700;
  }
  .modbtn.on {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: #fff;
  }
  .combo {
    margin-left: 6px;
    padding: 3px 10px;
    border-radius: 4px;
    background: var(--km-board);
    font-weight: 600;
    white-space: nowrap;
  }
  .fit {
    width: 100%;
    min-width: 0;
    overflow: hidden;
  }
  /* fixed design size; zoom scales it as a whole so no key ever changes shape */
  .board {
    --u: 50px;
    --g: 4px;
    box-sizing: border-box;
    display: flex;
    justify-content: space-between;
    padding: 14px;
    border-radius: 8px;
    background: var(--km-board);
    border: 1px solid var(--ui-border);
  }
  .main,
  .nav {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--g);
  }
  .krow {
    display: flex;
    gap: var(--g);
  }
  .krow:first-child {
    margin-bottom: 10px;
  }
  .key {
    position: relative;
    flex: none;
    box-sizing: border-box;
    height: 58px;
    padding: 4px 5px;
    border: 1px solid var(--km-key-border);
    border-radius: 5px;
    background: var(--km-key);
    color: var(--ui-text);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: space-between;
    overflow: hidden;
    cursor: pointer;
    text-align: left;
    font-family: var(--ui-font);
    box-shadow: 0 2px 0 var(--km-key-shadow);
  }
  .key:hover {
    border-color: var(--ui-text-dim);
  }
  .key.spacer {
    visibility: hidden;
  }
  .key.dead {
    opacity: 0.45;
    cursor: default;
  }
  .key.mod {
    font-weight: 600;
  }
  .key.mod.on {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: #fff;
  }
  .key.used {
    background: #7357e8;
    border-color: #5d43cf;
    color: #fff;
  }
  .key.tool {
    background: #0f9f78;
    border-color: #0b7f60;
    color: #fff;
  }
  .key.conflict {
    background: #e5484d;
    border-color: #c53035;
    color: #fff;
  }
  .key.picked {
    outline: 2px solid var(--ui-accent);
    outline-offset: 1px;
  }
  /* command name on top (three lines at most), key name at the bottom, like Premiere */
  .ka {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    height: 33px;
    font-size: 10px;
    line-height: 11px;
    overflow: hidden;
    word-break: keep-all;
    overflow-wrap: anywhere;
    color: inherit;
  }
  .kn {
    height: 15px;
    font-size: 12px;
    line-height: 15px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .cnt {
    position: absolute;
    right: 5px;
    bottom: 5px;
    font-size: 9.5px;
    color: inherit;
    opacity: 0.7;
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    height: 20px;
    font-size: 12px;
    white-space: nowrap;
  }
  .howto {
    margin-left: 12px;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--ui-text-dim);
  }
  .howto.wait {
    color: var(--ui-accent);
    font-weight: 600;
  }
  .pk {
    min-width: 34px;
    padding: 2px 8px;
    border-radius: 4px;
    background: var(--ui-accent);
    color: #fff;
    text-align: center;
  }
  .sw {
    width: 11px;
    height: 11px;
    border-radius: 2px;
    margin-left: 6px;
  }
  .sw.used {
    background: #8b5cf6;
  }
  .sw.tool {
    background: #10b981;
  }
  .sw.conflict {
    background: #ef4444;
  }
  .detail {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 10px;
    border: 1px solid var(--ui-border);
    border-radius: 5px;
    overflow-x: auto;
    overflow-y: hidden;
    white-space: nowrap;
  }
  .use,
  .kc {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 2px 0 7px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    white-space: nowrap;
  }
  .use.conflict,
  .kc.conflict {
    border-color: #ef4444;
    color: #ff8a8a;
  }
  .use button,
  .kc button {
    border: 0;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    padding: 0 4px;
  }
  .cmds {
    display: flex;
    gap: 8px;
    min-height: 0;
  }
  .groups {
    flex: 0 0 130px;
    display: flex;
    flex-direction: column;
    gap: 1px;
    height: 266px;
    overflow: auto;
  }
  .groups button {
    text-align: left;
    padding: 4px 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .groups button.on {
    background: var(--ui-selection);
    color: var(--ui-text);
  }
  .list {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .search {
    display: flex;
    gap: 6px;
  }
  .rows {
    height: 230px;
    overflow: auto;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
  }
  .crow {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 30px;
    padding: 2px 8px;
    border-bottom: 1px solid color-mix(in srgb, var(--ui-border) 50%, transparent);
    cursor: grab;
  }
  .crow:hover {
    background: color-mix(in srgb, var(--ui-text) 6%, transparent);
  }
  .crow.sel {
    background: color-mix(in srgb, var(--ui-accent) 22%, transparent);
    box-shadow: inset 3px 0 0 var(--ui-accent);
  }
  .cl {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ck {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 4px;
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
  .btn {
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
    white-space: nowrap;
  }
</style>
