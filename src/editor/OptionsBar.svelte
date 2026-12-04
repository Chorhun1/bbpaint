<script lang="ts">
  // Shared drawing options (SPEC 4.4-1) on the right end; the selection size and quick actions on
  // the left. Per-tool options live in the left/right tool panels.
  import { t } from '../i18n';
  import Toggle from '../ui/Toggle.svelte';
  import Icon from '../ui/Icon.svelte';
  import { editor as ed } from './state.svelte';
  import { anyMirror, centerAxes } from '../tools/mirror';

  import NumberField from '../ui/NumberField.svelte';
  let mirrorMenu = $state(false);
  let smoothMenu = $state(false);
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

<svelte:window onpointerdown={(e) => { const el = e.target as HTMLElement; if (!el.closest?.('.mirror-menu-wrap')) mirrorMenu = false; if (!el.closest?.('.smooth-wrap')) smoothMenu = false; }} />

<div class="opts">

  {#if sel}
    <span class="selinfo">{t('select.info', { w: sel.w, h: sel.h, x: sel.x, y: sel.y })}</span>
    <button class="txtbtn" onclick={() => ed.deselect()}>{t('menu.deselect')}</button>
    <button class="txtbtn" onclick={() => ed.invertSelection()}>{t('menu.invert')}</button>
    <button class="txtbtn" onclick={() => ed.cropToSelection()}>{t('menu.crop')}</button>
  {/if}

  <span class="spacer"></span>

  <div class="shared" role="group" aria-label={t('shared.label')}>
    <Toggle icon="mirror-vertical" label={t('shared.mirrorVertical')} on={ed.mirror.vertical} onclick={() => toggleMirror('vertical')} />
    <Toggle icon="mirror-horizontal" label={t('shared.mirrorHorizontal')} on={ed.mirror.horizontal} onclick={() => toggleMirror('horizontal')} />
    <Toggle icon="mirror-diagonal-down" label={t('shared.mirrorDiagDown')} on={ed.mirror.diagDown} onclick={() => toggleMirror('diagDown')} />
    <Toggle icon="mirror-diagonal-up" label={t('shared.mirrorDiagUp')} on={ed.mirror.diagUp} onclick={() => toggleMirror('diagUp')} />
    <div class="mirror-menu-wrap">
      <button class="menu-btn" title={t('shared.mirrorMenu')} aria-label={t('shared.mirrorMenu')} aria-expanded={mirrorMenu} onclick={() => (mirrorMenu = !mirrorMenu)}>
        <Icon id="mirror-menu" size={14} />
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
    <Toggle icon="pixel-perfect" label={t('shared.pixelPerfect')} on={ed.pixelPerfect} onclick={() => (ed.pixelPerfect = !ed.pixelPerfect)} />
    <div class="mirror-menu-wrap smooth-wrap">
      <button class="menu-btn" class:on={ed.smoothing > 0} title={t('shared.smoothing')} aria-label={t('shared.smoothing')} aria-expanded={smoothMenu} onclick={() => (smoothMenu = !smoothMenu)}>
        <Icon id="mirror-menu" size={14} />
      </button>
      {#if smoothMenu}
        <div class="menu" role="dialog" aria-label={t('shared.smoothing')}>
          <div class="srow">
            <NumberField label={t('shared.smoothing')} min={0} max={10} width={56} value={ed.smoothing} onchange={(v) => (ed.smoothing = v)} />
          </div>
          <div class="presets">
            {#each [0, 2, 4, 7, 10] as v (v)}
              <button class:on={ed.smoothing === v} onclick={() => (ed.smoothing = v)}>{v === 0 ? t('shared.smoothOff') : v}</button>
            {/each}
          </div>
          <div class="note">{t('shared.smoothingNote')}</div>
        </div>
      {/if}
    </div>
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
  .menu-btn.on {
    color: var(--ui-accent);
  }
  .srow {
    padding: 6px 8px 2px;
  }
  .presets {
    display: flex;
    gap: 3px;
    padding: 4px 8px;
  }
  .presets button {
    flex: 1;
    height: 24px;
    padding: 0;
    justify-content: center;
    border: 1px solid var(--ui-border);
    background: var(--ui-input-bg);
  }
  .presets button.on {
    border-color: var(--ui-accent);
    background: var(--ui-selection);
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
