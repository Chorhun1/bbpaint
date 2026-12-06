<script lang="ts">
  // Shared drawing options (SPEC 4.4-1) on the right end; the selection size and quick actions on
  // the left. Per-tool options live in the left/right tool panels.
  import { t } from '../i18n';
  import Toggle from '../ui/Toggle.svelte';
  import { settings } from './settings.svelte';
  import Icon from '../ui/Icon.svelte';
  import { editor as ed } from './state.svelte';
  import { anyMirror, centerAxes } from '../tools/mirror';

  import BrushBar from './BrushBar.svelte';
  let mirrorMenu = $state(false);
  let bgMenu = $state(false);
  const CHECK_PRESETS = [
    ['#ecebf0', '#cccad2'],
    ['#ffffff', '#e6e6e6'],
    ['#5a5a66', '#46464f'],
    ['#2a2a30', '#202026'],
    ['#ffd6f2', '#f5b8e0']
  ];
  const SOLID_PRESETS = ['#ffffff', '#c0c0c8', '#808080', '#3a3a44', '#000000', '#ff00ff', '#00ff00'];
  const sel = $derived.by(() => {
    void ed.selRev;
    void ed.overlayRev;
    return ed.tabs.length ? ed.doc.selection?.bounds ?? null : null;
  });

  function toggleMirror(key: 'vertical' | 'horizontal' | 'diagDown' | 'diagUp') {
    ed.mirror = { ...ed.mirror, [key]: !ed.mirror[key] };
  }
  function axesToCanvas() {
    const m = { ...ed.mirror };
    centerAxes(m, ed.doc.width, ed.doc.height);
    ed.mirror = m;
    mirrorMenu = false;
  }
  function axesToView() {
    const d = ed.toDoc(ed.stageSize.w / 2, ed.stageSize.h / 2);
    ed.mirror = {
      ...ed.mirror,
      ax2: Math.max(0, Math.min(ed.doc.width * 2, Math.round(d.fx * 2))),
      ay2: Math.max(0, Math.min(ed.doc.height * 2, Math.round(d.fy * 2)))
    };
    mirrorMenu = false;
  }
  function axesToSelection() {
    const b = ed.doc.selection?.bounds;
    if (!b) return;
    ed.mirror = { ...ed.mirror, ax2: b.x * 2 + b.w, ay2: b.y * 2 + b.h };
    mirrorMenu = false;
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    const el = e.target as HTMLElement;
    if (!el.closest?.('.mirror-menu-wrap')) mirrorMenu = bgMenu = false;
  }} />

<div class="opts">
  <BrushBar />

  {#if sel}
    <span class="selinfo">{t('select.info', { w: sel.w, h: sel.h, x: sel.x, y: sel.y })}</span>
    <button class="txtbtn" onclick={() => ed.deselect()}>{t('menu.deselect')}</button>
    <button class="txtbtn" onclick={() => ed.invertSelection()}>{t('menu.invert')}</button>
    <button class="txtbtn" onclick={() => ed.cropToSelection()}>{t('menu.crop')}</button>
    <button class="txtbtn ico" title={t('select.flipH')} aria-label={t('select.flipH')} onclick={() => ed.flip('h')}><Icon id="flip-h" size={16} /></button>
    <button class="txtbtn ico" title={t('select.flipV')} aria-label={t('select.flipV')} onclick={() => ed.flip('v')}><Icon id="flip-v" size={16} /></button>
  {/if}
  {#if ed.floating}
    <span class="floatnote">{t('select.floating')}</span>
    <button class="txtbtn place" onclick={() => ed.settleFloating()}>{t('select.place')}</button>
    <button class="txtbtn" onclick={() => ed.cancelFloating()}>{t('select.cancelFloat')}</button>
  {/if}

  <span class="spacer"></span>

  <div class="shared" role="group" aria-label={t('shared.label')}>
    <Toggle
      icon="mirror-fill-select"
      label={t(anyMirror(ed.mirror) ? 'shared.mirrorFillSelect' : 'shared.mirrorFillSelectOff')}
      on={ed.mirror.fillSelect}
      onclick={() => (ed.mirror = { ...ed.mirror, fillSelect: !ed.mirror.fillSelect })} />
    <Toggle icon="mirror-horizontal" label={t('shared.mirrorVertical')} on={ed.mirror.vertical} onclick={() => toggleMirror('vertical')} />
    <Toggle icon="mirror-vertical" label={t('shared.mirrorHorizontal')} on={ed.mirror.horizontal} onclick={() => toggleMirror('horizontal')} />
    <Toggle icon="mirror-diagonal-down" label={t('shared.mirrorDiagDown')} on={ed.mirror.diagDown} onclick={() => toggleMirror('diagDown')} />
    <Toggle icon="mirror-diagonal-up" label={t('shared.mirrorDiagUp')} on={ed.mirror.diagUp} onclick={() => toggleMirror('diagUp')} />
    <div class="mirror-menu-wrap">
      <button class="menu-btn" title={t('shared.mirrorMenu')} aria-label={t('shared.mirrorMenu')} aria-expanded={mirrorMenu} onclick={() => (mirrorMenu = !mirrorMenu)}>
        <Icon id="mirror-menu" size={16} />
      </button>
      {#if mirrorMenu}
        <div class="menu" role="menu">
          <button role="menuitem" onclick={axesToCanvas}>{t('shared.axesToCanvas')}</button>
          <button role="menuitem" onclick={axesToView}>{t('shared.axesToView')}</button>
          <button role="menuitem" class:dis={!sel} disabled={!sel} onclick={axesToSelection}>{t('shared.axesToSelection')}</button>
          <button
            role="menuitemcheckbox"
            aria-checked={ed.mirror.showAxes}
            onclick={() => {
              ed.mirror = { ...ed.mirror, showAxes: !ed.mirror.showAxes };
              mirrorMenu = false;
            }}><span class="ck" class:y={ed.mirror.showAxes}></span>{t('shared.showAxes')}</button>
          <div class="note">{anyMirror(ed.mirror) ? t('shared.axesHint') : t('shared.mirrorOffHint')}</div>
        </div>
      {/if}
    </div>
    <span class="vsep"></span>
    <!-- canvas background: see-through checks or one colour, and its colours -->
    <Toggle
      icon={settings.v.canvasBg === 'checker' ? 'bg-checker' : 'bg-solid'}
      label={t(settings.v.canvasBg === 'checker' ? 'shared.bgChecker' : 'shared.bgSolid')}
      on={settings.v.canvasBg === 'checker'}
      onclick={() => settings.set({ canvasBg: settings.v.canvasBg === 'checker' ? 'solid' : 'checker' })} />
    <div class="mirror-menu-wrap">
      <button
        class="bgsw"
        title={t('shared.bgColors')}
        aria-label={t('shared.bgColors')}
        aria-expanded={bgMenu}
        style:background={settings.v.canvasBg === 'checker' ? `repeating-conic-gradient(${settings.v.checkerA} 0 25%, ${settings.v.checkerB} 0 50%) 0 0 / 8px 8px` : settings.v.canvasBgColor}
        onclick={() => (bgMenu = !bgMenu)}></button>
      {#if bgMenu}
        <div class="menu bgmenu" role="menu">
          {#if settings.v.canvasBg === 'checker'}
            <div class="bgrow">
              <input type="color" aria-label={t('shared.checkA')} title={t('shared.checkA')} value={settings.v.checkerA} oninput={(e) => settings.set({ checkerA: (e.currentTarget as HTMLInputElement).value })} />
              <input type="color" aria-label={t('shared.checkB')} title={t('shared.checkB')} value={settings.v.checkerB} oninput={(e) => settings.set({ checkerB: (e.currentTarget as HTMLInputElement).value })} />
              {#each [4, 8, 16] as n (n)}
                <button class="sz" class:on={settings.v.checkerSize === n} title={t('shared.checkSize', { n })} aria-label={t('shared.checkSize', { n })} onclick={() => settings.set({ checkerSize: n })}>{n}</button>
              {/each}
            </div>
            <div class="bgrow">
              {#each CHECK_PRESETS as p (p.join())}
                <button class="pre" title={p.join(' / ')} aria-label={p.join(' / ')} style:background="repeating-conic-gradient({p[0]} 0 25%, {p[1]} 0 50%) 0 0 / 8px 8px" onclick={() => settings.set({ checkerA: p[0], checkerB: p[1] })}></button>
              {/each}
            </div>
          {:else}
            <div class="bgrow">
              <input type="color" aria-label={t('shared.bgSolidColor')} title={t('shared.bgSolidColor')} value={settings.v.canvasBgColor} oninput={(e) => settings.set({ canvasBgColor: (e.currentTarget as HTMLInputElement).value })} />
              {#each SOLID_PRESETS as c (c)}
                <button class="pre" title={c} aria-label={c} style:background={c} onclick={() => settings.set({ canvasBgColor: c })}></button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    </div>
    <span class="vsep"></span>
    <Toggle icon="pixel-perfect" label={t('shared.pixelPerfect')} on={ed.pixelPerfect} onclick={() => (ed.pixelPerfect = !ed.pixelPerfect)} />
    <Toggle icon="alpha-lock" label={t('shared.alphaLock')} on={ed.alphaLock} onclick={() => (ed.alphaLock = !ed.alphaLock)} />
  </div>
</div>

<style>
  .opts {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 34px;
    padding: 0 8px 0 10px;
    background: var(--ui-panel);
    border-bottom: 1px solid var(--ui-border);
    white-space: nowrap;
    overflow: visible;
    min-width: 0;
  }
  .selinfo {
    font-variant-numeric: tabular-nums;
    flex: none;
  }
  .txtbtn {
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
    flex: none;
  }
  .txtbtn:hover {
    border-color: var(--ui-text-dim);
  }
  .txtbtn.ico {
    width: 26px;
    padding: 0;
    display: grid;
    place-items: center;
  }
  .txtbtn.place {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: #fff;
  }
  .floatnote {
    color: var(--ui-accent);
    font-weight: 600;
    white-space: nowrap;
  }
  .spacer {
    flex: 1;
  }
  .shared {
    display: flex;
    align-items: center;
    gap: 1px;
    flex: none;
  }
  .vsep {
    width: 1px;
    height: 18px;
    margin: 0 5px;
    background: var(--ui-border);
  }
  .mirror-menu-wrap {
    position: relative;
  }
  .bgsw {
    width: 20px;
    height: 20px;
    margin: 0 4px 0 2px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    cursor: pointer;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.25);
  }
  .bgsw:hover,
  .bgsw[aria-expanded='true'] {
    border-color: var(--ui-accent);
  }
  .bgmenu {
    padding: 8px;
    min-width: 0;
  }
  .bgrow {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .bgrow + .bgrow {
    margin-top: 6px;
  }
  .bgrow input[type='color'] {
    width: 28px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: none;
    cursor: pointer;
  }
  .bgrow .pre {
    width: 22px;
    height: 22px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    cursor: pointer;
  }
  .bgrow .sz {
    min-width: 26px;
    height: 24px;
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    background: var(--ui-input-bg);
    cursor: pointer;
    font-size: 11px;
  }
  .bgrow .sz.on {
    border-color: var(--ui-accent);
    color: var(--ui-accent);
  }
  .menu-btn {
    width: 18px;
    height: 28px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
  }
  .menu-btn:hover {
    background: var(--ui-panel-head);
    color: var(--ui-text);
  }
  .menu {
    position: absolute;
    right: 0;
    top: 32px;
    z-index: 30;
    min-width: 220px;
    padding: 4px;
    background: var(--ui-panel);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .menu button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .menu button:hover:not(:disabled) {
    background: var(--ui-selection);
  }
  .menu button.dis {
    color: var(--ui-text-dim);
    cursor: default;
  }
  .ck {
    width: 12px;
    height: 12px;
    border: 1px solid var(--ui-text-dim);
    border-radius: 2px;
    flex: none;
  }
  .ck.y {
    background: var(--ui-accent);
    border-color: var(--ui-accent);
  }
  .note {
    padding: 6px 8px 4px;
    color: var(--ui-text-dim);
    white-space: normal;
    line-height: 1.4;
  }
</style>
