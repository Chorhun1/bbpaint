<script lang="ts">
  // Font chooser: a button showing the current font in its own typeface, opening a list of every
  // font (bundled, the data folder's, the PC's) with a search box. The first row is the default.
  import { onMount } from 'svelte';
  import { t } from '../i18n';
  import { loadBuiltinFonts, loadFonts, type FontEntry } from '../tools/fonts';
  import TextField from './TextField.svelte';

  let {
    value,
    onchange,
    label,
    width = 220
  }: {
    /** family name; empty = the default font */
    value: string;
    onchange: (family: string) => void;
    label: string;
    width?: number;
  } = $props();

  let fonts = $state<FontEntry[]>([]);
  let loading = $state(true);
  let query = $state('');
  let open = $state(false);
  let pos = $state({ x: 0, y: 0, w: 300, h: 360 });
  let btn: HTMLButtonElement;
  let list: HTMLUListElement | undefined = $state();

  onMount(() => {
    void loadBuiltinFonts().then((b) => {
      if (!fonts.length) fonts = b;
    });
    void loadFonts().then((all) => {
      fonts = all;
      loading = false;
    });
  });

  const nameOf = (fam: string) => {
    const f = fonts.find((x) => x.family === fam);
    return f?.label ?? fam;
  };
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return fonts.filter((f) => !q || f.family.toLowerCase().includes(q) || (f.label ?? '').toLowerCase().includes(q));
  });

  /** Fonts only load their typeface once their row is on screen. */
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

  function show() {
    const r = btn.getBoundingClientRect();
    const W = Math.max(300, r.width), H = 360;
    let x = r.left, y = r.bottom + 4;
    if (x + W > window.innerWidth - 8) x = window.innerWidth - W - 8;
    if (y + H > window.innerHeight - 8) y = Math.max(8, r.top - H - 4);
    pos = { x: Math.max(8, x), y, w: W, h: H };
    query = '';
    open = true;
    requestAnimationFrame(() => list?.querySelector<HTMLElement>('.on')?.scrollIntoView({ block: 'center' }));
  }
  function choose(fam: string) {
    open = false;
    if (fam !== value) onchange(fam);
    btn?.focus();
  }
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }
</script>

<button bind:this={btn} class="fs" style:width="{width}px" style:font-family={value ? `'${value}'` : null} aria-label={label} title={label} aria-expanded={open} onclick={show}>
  <span>{value ? nameOf(value) : t('fontSelect.default')}</span>
  <span class="caret">▾</span>
</button>

{#if open}
  <div class="back" use:portal role="presentation" onpointerdown={() => (open = false)}></div>
  <div
    class="pop"
    use:portal
    role="dialog"
    tabindex="-1"
    aria-label={label}
    style:left="{pos.x}px"
    style:top="{pos.y}px"
    style:width="{pos.w}px"
    style:height="{pos.h}px"
    onkeydown={(e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        open = false;
        btn?.focus();
      }
    }}>
    <div class="q">
      <TextField width={0} bind:value={query} autofocus placeholder={t('fontSelect.search')} label={t('fontSelect.search')} oncommit={(v) => (query = v)} />
    </div>
    <ul bind:this={list}>
      {#if !query.trim()}
        <li><button class="name" class:on={!value} onclick={() => choose('')}>{t('fontSelect.default')}</button></li>
      {/if}
      {#each shown as f (f.family + f.source)}
        <li>
          <button
            class="name"
            class:on={f.family === value}
            use:lazy={f.family}
            style:font-family={f.source === 'system' && !seen.has(f.family) ? null : `'${f.family}'`}
            title={f.family}
            onclick={() => choose(f.family)}>{f.label ?? f.family}</button>
        </li>
      {/each}
      {#if loading}
        <li class="note">{t('fontSelect.loading')}</li>
      {:else if !shown.length}
        <li class="note">{t('fontSelect.none')}</li>
      {/if}
    </ul>
  </div>
{/if}

<style>
  .fs {
    display: flex;
    align-items: center;
    gap: 6px;
    height: var(--ui-control-h);
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    background: var(--ui-input-bg);
    color: var(--ui-text);
    text-align: left;
    cursor: pointer;
  }
  .fs:hover {
    border-color: var(--ui-text-dim);
  }
  .fs span:first-child {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .caret {
    flex: none;
    color: var(--ui-text-dim);
    font-family: var(--ui-font);
  }
  .back {
    position: fixed;
    inset: 0;
    z-index: 1990;
  }
  .pop {
    position: fixed;
    z-index: 2000;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    background: var(--ui-panel);
    color: var(--ui-text);
    box-shadow: 0 16px 44px rgba(0, 0, 0, 0.45);
    font-family: var(--ui-font);
    font-size: var(--ui-font-size);
  }
  .q {
    flex: none;
    display: flex;
  }
  .q > :global(*) {
    flex: 1;
  }
  .pop:focus {
    outline: none;
  }
  ul {
    flex: 1;
    min-height: 0;
    list-style: none;
    margin: 0;
    padding: 0;
    overflow-y: auto;
  }
  .name {
    display: block;
    width: 100%;
    padding: 5px 8px;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--ui-text);
    font-size: 1.08em;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  .name:hover {
    background: var(--ui-input-bg);
  }
  .name.on {
    background: var(--ui-selection);
    color: var(--ui-text);
  }
  .note {
    padding: 6px 8px;
    color: var(--ui-text-dim);
  }
</style>
