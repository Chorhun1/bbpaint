<script lang="ts">
  // Tutorial overlay: darkens the window except the part being explained, with a card beside it.
  // Next / back, skip this chapter, or skip everything. Arrow keys and Esc work too.
  import { t } from '../i18n';
  import { TOUR, type TourStep } from './tour';
  import { TOOLS } from './state.svelte';
  import { keysOf } from './commands';

  let { onclose }: { onclose: (finished: boolean) => void } = $props();

  // the steps whose target is on screen (or that need none)
  const flat = TOUR.flatMap((c, ci) => c.steps.map((s) => ({ ...s, chapter: c.id, ci })));
  let i = $state(0);
  let rect = $state<DOMRect | null>(null);
  let vw = $state(window.innerWidth), vh = $state(window.innerHeight);
  const step = $derived(flat[i]);
  /** The text names tool keys as set now (a key preset or the user's own keys): {k_brush} and so on. */
  const keyParams = $derived(Object.fromEntries(TOOLS.map((x) => [`k_${x.id}`, keysOf(`tool.${x.id}`)[0] ?? '-'])));

  function targetOf(s: TourStep): Element | null {
    if (s.menu) {
      const label = t(s.menu);
      return [...document.querySelectorAll('nav.menubar button')].find((b) => b.textContent?.trim() === label) ?? null;
    }
    return s.sel ? document.querySelector(s.sel) : null;
  }
  /** A step is shown when it needs no target or its target is on screen. */
  function shown(n: number): boolean {
    const s = flat[n];
    if (!s.sel && !s.menu) return true;
    const el = targetOf(s);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function go(n: number, dir = 1) {
    while (n >= 0 && n < flat.length && !shown(n)) n += dir;
    if (n >= flat.length) return onclose(true);
    if (n < 0) return;
    i = n;
  }
  const next = () => go(i + 1);
  const prev = () => go(i - 1, -1);
  /** to the first step of the next chapter */
  function skipChapter() {
    const ci = flat[i].ci;
    const n = flat.findIndex((s) => s.ci > ci);
    if (n < 0) onclose(true);
    else go(n);
  }

  function measure() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    const el = step ? targetOf(step) : null;
    rect = el ? el.getBoundingClientRect() : null;
  }
  $effect(() => {
    void i;
    measure();
    const id = setInterval(measure, 400); // follows panels that move or resize
    return () => clearInterval(id);
  });
  go(0);

  const PAD = 6;
  const hole = $derived(rect ? { x: rect.left - PAD, y: rect.top - PAD, w: rect.width + PAD * 2, h: rect.height + PAD * 2 } : null);
  const CW = 340;
  // the card goes beside the highlighted part, where there is room
  const card = $derived.by(() => {
    if (!hole) return { x: (vw - CW) / 2, y: vh / 2 - 120 };
    const room = { r: vw - (hole.x + hole.w), l: hole.x, b: vh - (hole.y + hole.h), t: hole.y };
    let x: number, y: number;
    if (room.r >= CW + 24) {
      x = hole.x + hole.w + 14;
      y = hole.y;
    } else if (room.l >= CW + 24) {
      x = hole.x - CW - 14;
      y = hole.y;
    } else if (room.b >= 220) {
      x = hole.x;
      y = hole.y + hole.h + 14;
    } else {
      x = hole.x;
      y = Math.max(10, hole.y - 240);
    }
    return { x: Math.max(10, Math.min(vw - CW - 10, x)), y: Math.max(10, Math.min(vh - 260, y)) };
  });
  const chapterIndex = $derived(step.ci);
  const total = flat.length;

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowRight' || e.key === 'Enter') next();
    else if (e.key === 'ArrowLeft') prev();
    else if (e.key === 'Escape') onclose(false);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
</script>

<svelte:window onkeydowncapture={onKey} onresize={measure} />

<div class="tour" role="dialog" aria-modal="true" aria-label={t('tour.title')}>
  <svg class="shade" width={vw} height={vh} aria-hidden="true">
    <defs>
      <mask id="tour-hole">
        <rect width={vw} height={vh} fill="#fff" />
        {#if hole}<rect x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx="6" fill="#000" />{/if}
      </mask>
    </defs>
    <rect width={vw} height={vh} fill="rgba(0,0,0,0.62)" mask="url(#tour-hole)" />
    {#if hole}<rect class="ring" x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx="6" />{/if}
  </svg>
  <div class="card" style:left="{card.x}px" style:top="{card.y}px" style:width="{CW}px">
    <div class="chap">
      {#each TOUR as c, ci (c.id)}
        <span class="dot" class:on={ci === chapterIndex} class:done={ci < chapterIndex} title={t(`tour.ch_${c.id}`)}></span>
      {/each}
      <span class="cname">{t(`tour.ch_${step.chapter}`)}</span>
      <span class="count">{i + 1} / {total}</span>
    </div>
    <h3>{t(`tour.steps.${step.id}.title`, keyParams)}</h3>
    <p>{t(`tour.steps.${step.id}.body`, keyParams)}</p>
    <div class="btns">
      <button class="link" onclick={() => onclose(false)}>{t('tour.skipAll')}</button>
      <button class="link" onclick={skipChapter}>{t('tour.skipChapter')}</button>
      <span class="grow"></span>
      {#if i > 0}<button class="btn" onclick={prev}>{t('tour.prev')}</button>{/if}
      <button class="btn primary" onclick={next}>{i === total - 1 ? t('tour.finish') : t('tour.next')}</button>
    </div>
  </div>
</div>

<style>
  .tour {
    position: fixed;
    inset: 0;
    z-index: 2000;
  }
  .shade {
    position: absolute;
    inset: 0;
  }
  .ring {
    fill: none;
    stroke: var(--ui-accent);
    stroke-width: 2;
    animation: pulse 1.6s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      stroke-width: 4;
    }
  }
  .card {
    position: absolute;
    padding: 14px 16px 12px;
    border: 1px solid var(--ui-accent);
    border-radius: 8px;
    background: var(--ui-panel);
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
    transition:
      left 0.18s ease,
      top 0.18s ease;
  }
  .chap {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    color: var(--ui-text-dim);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ui-border);
  }
  .dot.done {
    background: color-mix(in srgb, var(--ui-accent) 50%, var(--ui-border));
  }
  .dot.on {
    background: var(--ui-accent);
    width: 16px;
    border-radius: 4px;
  }
  .cname {
    margin-left: 6px;
    color: var(--ui-accent);
    font-weight: 600;
  }
  .count {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
  }
  h3 {
    margin: 10px 0 6px;
    font-size: 15px;
  }
  p {
    margin: 0 0 12px;
    line-height: 1.55;
    white-space: pre-line;
  }
  .btns {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .grow {
    flex: 1;
  }
  .link {
    border: 0;
    background: none;
    padding: 4px 2px;
    color: var(--ui-text-dim);
    cursor: pointer;
    font-size: 12px;
  }
  .link:hover {
    color: var(--ui-text);
    text-decoration: underline;
  }
  .btn {
    height: 28px;
    padding: 0 14px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    background: var(--ui-input-bg);
    cursor: pointer;
  }
  .btn.primary {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: #fff;
    font-weight: 600;
  }
</style>
