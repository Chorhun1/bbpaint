<script lang="ts">
  // Settings of the active lighting layer, in a small card over the canvas (not a window: the
  // picture and the light handle stay usable). Every change shows at once; a pause makes one undo step.
  import { t } from '../i18n';
  import { editor as ed } from './state.svelte';
  import type { LightLayer } from '../model/doc';
  import { LIGHT_DEFAULTS, LIGHT_PRESETS, type LightParams } from '../model/light';
  import { toHex, parseHex } from '../model/color';
  import Icon from '../ui/Icon.svelte';
  import Slider from '../ui/Slider.svelte';
  import NumberField from '../ui/NumberField.svelte';
  import Seg from '../ui/Seg.svelte';
  import Check from '../ui/Check.svelte';
  import ColorField from '../ui/ColorField.svelte';

  const node = $derived((ed.rev, ed.activeNode?.kind === 'light' ? (ed.activeNode as LightLayer) : null));
  const L = $derived((ed.rev, node ? { ...node.light } : null));
  const set = (p: Partial<LightParams>) => node && ed.setLight(node.id, p);
  const hex = $derived(L ? toHex([(L.color >> 16) & 255, (L.color >> 8) & 255, L.color & 255, 255]).slice(0, 7) : '#ffffff');
  let more = $state(false);

  // arrows point the way the light travels: from the light's side toward the picture
  const presetIcon: Record<string, string> = { topLeft: '↘', top: '↓', topRight: '↙', front: '◎', back: '○', bottom: '↑' };
  const isPreset = (id: string) => {
    const p = LIGHT_PRESETS.find((q) => q.id === id)!;
    return !!L && L.kind === 'dir' && Math.round(L.angle) === p.angle && Math.round(L.height) === p.height;
  };
  const stepOpts = [
    { value: '0', label: t('light.smooth') },
    { value: '2', label: '2' },
    { value: '3', label: '3' },
    { value: '4', label: '4' },
    { value: '5', label: '5' }
  ];
</script>

{#if node && L}
  <div class="lc" class:closed={!ed.lightCardOpen} role="group" aria-label={t('light.title')} onpointerdown={(e) => e.stopPropagation()} onwheel={(e) => e.stopPropagation()}>
    <div class="hd">
      <Icon id="layer-light" size={16} />
      <b title={node.name}>{node.name}</b>
      <span class="sp"></span>
      <button class="ib" title={t(node.visible ? 'light.off' : 'light.on')} aria-label={t(node.visible ? 'light.off' : 'light.on')} onclick={() => ed.toggleVisible(node.id)}>
        <Icon id={node.visible ? 'layer-visible' : 'layer-hidden'} size={16} />
      </button>
      <button class="ib" title={t(ed.lightCardOpen ? 'light.fold' : 'light.unfold')} aria-label={t(ed.lightCardOpen ? 'light.fold' : 'light.unfold')} onclick={() => (ed.lightCardOpen = !ed.lightCardOpen)}>
        <Icon id={ed.lightCardOpen ? 'panel-collapse' : 'panel-expand'} size={16} />
      </button>
    </div>
    {#if ed.lightCardOpen}
      <div class="bd">
        <Seg
          label={t('light.kind')}
          options={[
            { value: 'dir', label: t('light.sun') },
            { value: 'point', label: t('light.lamp') }
          ]}
          value={L.kind}
          onchange={(v) => set({ kind: v })} />
        {#if L.kind === 'dir'}
          <div class="presets" role="group" aria-label={t('light.presets')}>
            {#each LIGHT_PRESETS as p (p.id)}
              <button class:on={isPreset(p.id)} title={t(`light.preset.${p.id}`)} aria-label={t(`light.preset.${p.id}`)} onclick={() => set({ angle: p.angle, height: p.height })}>{presetIcon[p.id]}</button>
            {/each}
          </div>
          <div class="r"><span class="l">{t('light.angle')}</span><Slider label={t('light.angle')} min={0} max={359} value={Math.round(L.angle)} reset={135} onchange={(v) => set({ angle: v })} /><NumberField min={0} max={359} width={56} unit="°" value={Math.round(L.angle)} onchange={(v) => set({ angle: v })} /></div>
          <div class="r"><span class="l">{t('light.height')}</span><Slider label={t('light.height')} min={10} max={90} value={Math.round(L.height)} reset={40} onchange={(v) => set({ height: v })} /><NumberField min={10} max={90} width={56} unit="°" value={Math.round(L.height)} onchange={(v) => set({ height: v })} /></div>
        {:else}
          <div class="r"><span class="l">{t('light.reach')}</span><Slider label={t('light.reach')} min={4} max={Math.max(64, Math.max(ed.doc.width, ed.doc.height) * 2)} value={Math.round(L.radius)} onchange={(v) => set({ radius: v })} /><NumberField min={2} max={100000} width={56} unit={t('units.px')} value={Math.round(L.radius)} onchange={(v) => set({ radius: v })} /></div>
        {/if}
        <div class="r"><span class="l">{t('light.power')}</span><Slider label={t('light.power')} min={0} max={200} value={L.power} reset={LIGHT_DEFAULTS.power} onchange={(v) => set({ power: v })} /><NumberField min={0} max={200} width={56} unit="%" value={L.power} onchange={(v) => set({ power: v })} /></div>
        <div class="r"><span class="l">{t('light.shadow')}</span><Slider label={t('light.shadow')} min={0} max={100} value={L.shadow} reset={LIGHT_DEFAULTS.shadow} onchange={(v) => set({ shadow: v })} /><NumberField min={0} max={100} width={56} unit="%" value={L.shadow} onchange={(v) => set({ shadow: v })} /></div>
        <div class="r"><span class="l">{t('light.color')}</span><ColorField value={hex} label={t('light.color')} onchange={(h) => { const c = parseHex(h); if (c) set({ color: (c[0] << 16) | (c[1] << 8) | c[2] }); }} /><span class="sp"></span></div>
        <div class="r"><span class="l">{t('light.steps')}</span><Seg label={t('light.steps')} options={stepOpts} value={String(L.steps)} onchange={(v) => set({ steps: Number(v) })} /></div>
        <button class="more" aria-expanded={more} onclick={() => (more = !more)}>{t(more ? 'light.less' : 'light.more')}</button>
        {#if more}
          <div class="r"><span class="l">{t('light.bulge')}</span><Slider label={t('light.bulge')} min={0} max={100} value={L.bulge} reset={LIGHT_DEFAULTS.bulge} onchange={(v) => set({ bulge: v })} /><NumberField min={0} max={100} width={56} unit="%" value={L.bulge} onchange={(v) => set({ bulge: v })} /></div>
          <div class="r"><span class="l">{t('light.warmth')}</span><Slider label={t('light.warmth')} min={0} max={100} value={L.warmth} reset={LIGHT_DEFAULTS.warmth} onchange={(v) => set({ warmth: v })} /><NumberField min={0} max={100} width={56} unit="%" value={L.warmth} onchange={(v) => set({ warmth: v })} /></div>
          <div class="r"><Check label={t('light.keepOutline')} checked={L.keepOutline} onchange={(v) => set({ keepOutline: v })} /></div>
          <button class="more" onclick={() => set({ ...LIGHT_DEFAULTS, kind: L.kind, x: L.x, y: L.y, radius: L.radius })}>{t('light.reset')}</button>
        {/if}
        <p class="tip">{t(L.kind === 'dir' ? 'light.handleTip' : 'light.lampTip')}</p>
      </div>
    {/if}
  </div>
{/if}

<style>
  .lc {
    position: absolute;
    top: 10px;
    right: 10px;
    width: 292px;
    max-height: calc(100% - 20px);
    overflow: auto;
    background: var(--ui-panel);
    color: var(--ui-text);
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    font-size: 12px;
    z-index: 3;
  }
  .lc.closed {
    width: auto;
  }
  .hd {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 6px 6px 10px;
  }
  .hd b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 150px;
  }
  .sp {
    flex: 1;
  }
  .ib {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--ui-text);
    cursor: pointer;
  }
  .ib:hover {
    background: color-mix(in srgb, var(--ui-text) 12%, transparent);
  }
  .bd {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 2px 10px 10px;
    border-top: 1px solid var(--ui-border);
    padding-top: 8px;
  }
  .bd > :global(.seg) {
    display: flex;
  }
  .bd > :global(.seg button) {
    flex: 1;
  }
  .presets {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 4px;
  }
  .presets button {
    height: 26px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    color: var(--ui-text);
    font-size: 14px;
    cursor: pointer;
  }
  .presets button.on {
    border-color: var(--ui-accent);
    background: color-mix(in srgb, var(--ui-accent) 25%, var(--ui-input-bg));
  }
  .r {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 24px;
  }
  .l {
    width: 66px;
    flex: none;
    color: var(--ui-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .r :global(.seg) {
    flex: 1;
    display: flex;
  }
  .r :global(.seg button) {
    flex: 1;
    padding: 0 2px;
  }
  .more {
    align-self: flex-start;
    border: 0;
    background: none;
    padding: 0;
    color: var(--ui-accent);
    cursor: pointer;
    font-size: 12px;
  }
  .tip {
    margin: 0;
    color: var(--ui-text-dim);
    font-size: 11px;
    line-height: 1.4;
  }
</style>
