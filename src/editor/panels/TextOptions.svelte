<script lang="ts">
  // Text tool options (SPEC 4.13): font list shown in each font, search, favourites, pixel-font
  // filter; size, bold/italic, alignment, line height, letter spacing, pixel or smooth edges.
  import { onMount } from 'svelte';
  import { t } from '../../i18n';
  import { editor as ed } from '../state.svelte';
  import { settings } from '../settings.svelte';
  import { loadBuiltinFonts, loadFonts, type FontEntry } from '../../tools/fonts';
  import NumberField from '../../ui/NumberField.svelte';
  import Seg from '../../ui/Seg.svelte';
  import Check from '../../ui/Check.svelte';
  import TextField from '../../ui/TextField.svelte';

  let fonts = $state<FontEntry[]>([]);
  let query = $state('');
  let pixelOnly = $state(false);
  let open = $state(false);
  onMount(() => {
    // bundled fonts right away, the rest when ready
    void loadBuiltinFonts().then((b) => {
      if (!fonts.length) fonts = b;
    });
    void loadFonts().then((all) => (fonts = all));
  });

  /** Shown fonts load their own typeface only once their row is on screen. */
  let seen = $state(new Set<string>());
  let io: IntersectionObserver | null = null;
  function lazy(el: HTMLElement, family: string) {
    io ??= new IntersectionObserver(
      (entries) => {
        const add = entries.filter((e) => e.isIntersecting).map((e) => (e.target as HTMLElement).dataset.family!);
        if (add.length) seen = new Set([...seen, ...add]);
      },
      { rootMargin: '120px' }
    );
    el.dataset.family = family;
    io.observe(el);
    return { destroy: () => io?.unobserve(el) };
  }

  const o = $derived(ed.textOpts);
  const set = (p: Partial<typeof ed.textOpts>) => (ed.textOpts = { ...ed.textOpts, ...p });
  const favs = $derived(settings.v.fontFavorites);
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return fonts
      .filter((f) => (!pixelOnly || f.pixel) && (!q || f.family.toLowerCase().includes(q) || (f.label ?? '').toLowerCase().includes(q)))
      .sort((a, b) => Number(favs.includes(b.family)) - Number(favs.includes(a.family)));
  });
  const toggleFav = (f: string) => settings.set({ fontFavorites: favs.includes(f) ? favs.filter((x) => x !== f) : [...favs, f] });
  const LW = 46;
</script>

<div class="row">
  <span class="lbl" style:width="{LW}px">{t('text.font')}</span>
  <button class="fontbtn" style:font-family="'{o.font}'" onclick={() => (open = !open)} aria-expanded={open}>{o.font}</button>
</div>
{#if open}
  <div class="picker">
    <div class="row">
      <TextField width={0} bind:value={query} placeholder={t('text.search')} label={t('text.search')} oncommit={(v) => (query = v)} />
    </div>
    <Check label={t('text.pixelOnly')} checked={pixelOnly} onchange={(v) => (pixelOnly = v)} />
    <ul>
      {#each shown as f (f.family + f.source)}
        <li class:on={f.family === o.font}>
          <button class="star" class:y={favs.includes(f.family)} title={t('text.favorite')} aria-label={t('text.favorite')} onclick={() => toggleFav(f.family)}>★</button>
          <button
            class="name"
            use:lazy={f.family}
            style:font-family={f.source === 'system' && !seen.has(f.family) ? null : `'${f.family}'`}
            title={f.size ? t('text.nativeSize', { size: f.size }) : f.family}
            onclick={() => {
              set({ font: f.family, ...(f.size && o.render === 'pixel' ? { size: f.size } : {}) });
              open = false;
            }}>{f.label ?? f.family} {t('text.sample')}</button>
          {#if f.pixel}<span class="tag">{t('text.pixelTag')}</span>{/if}
        </li>
      {/each}
    </ul>
  </div>
{/if}
<div class="row"><NumberField label={t('text.size')} labelWidth={LW} unit={t('units.px')} min={4} max={256} width={0} value={o.size} onchange={(v) => set({ size: v })} /></div>
<div class="row">
  <span class="lbl" style:width="{LW}px">{t('text.style')}</span>
  <Check label={t('text.bold')} checked={o.bold} onchange={(v) => set({ bold: v })} />
  <Check label={t('text.italic')} checked={o.italic} onchange={(v) => set({ italic: v })} />
</div>
<div class="row">
  <span class="lbl" style:width="{LW}px">{t('text.align')}</span>
  <Seg label={t('text.align')} options={[{ value: 'left', label: t('text.left') }, { value: 'center', label: t('text.center') }, { value: 'right', label: t('text.right') }]} value={o.align} onchange={(v) => set({ align: v as 'left' | 'center' | 'right' })} />
</div>
<div class="row"><NumberField label={t('text.lineHeight')} labelWidth={LW} unit={t('units.percent')} min={50} max={300} width={0} value={o.lineHeight} onchange={(v) => set({ lineHeight: v })} /></div>
<div class="row"><NumberField label={t('text.spacing')} labelWidth={LW} unit={t('units.px')} min={-10} max={50} width={0} value={o.spacing} onchange={(v) => set({ spacing: v })} /></div>
<div class="row">
  <span class="lbl" style:width="{LW}px">{t('text.render')}</span>
  <Seg label={t('text.render')} options={[{ value: 'pixel', label: t('text.pixel') }, { value: 'smooth', label: t('text.smooth') }]} value={o.render} onchange={(v) => set({ render: v as 'pixel' | 'smooth' })} />
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .row :global(.nf) {
    flex: 1;
    min-width: 0;
  }
  .lbl {
    flex: none;
    color: var(--ui-text-dim);
    white-space: nowrap;
    overflow: hidden;
  }
  .fontbtn {
    flex: 1;
    min-width: 0;
    height: var(--ui-control-h);
    padding: 0 8px;
    text-align: left;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .picker {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-panel-head);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 220px;
    overflow-y: auto;
  }
  li {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  li.on {
    background: var(--ui-selection);
  }
  .name {
    flex: 1;
    min-width: 0;
    height: 26px;
    border: 0;
    background: none;
    text-align: left;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
  }
  .star {
    border: 0;
    background: none;
    color: var(--ui-text-dim);
    cursor: pointer;
    opacity: 0.4;
  }
  .star.y {
    color: #f2c94c;
    opacity: 1;
  }
  .tag {
    font-size: 0.85em;
    color: var(--ui-text-dim);
    border: 1px solid var(--ui-border);
    border-radius: 3px;
    padding: 0 4px;
  }
</style>
