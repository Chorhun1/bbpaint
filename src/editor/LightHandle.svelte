<script lang="ts">
  // On-canvas handles of the active lighting layer, all in picture coordinates (they follow zoom
  // and scrolling):
  //   the dashed circle is the light's area: drag its centre to move it, the square to resize it
  //   each light is a knob: sunlight knobs sit on the dial (direction = where the light comes from,
  //   toward the centre = higher, in front), a lamp knob is where the lamp stands
  // A press anywhere else on the canvas aims the selected light. Shift: 15° steps.
  import { t } from '../i18n';
  import { editor as ed } from './state.svelte';
  import type { LightLayer } from '../model/doc';
  import type { Light, LightParams } from '../model/light';

  let { w, h }: { w: number; h: number } = $props();

  const node = $derived((ed.rev, ed.activeNode?.kind === 'light' ? (ed.activeNode as LightLayer) : null));
  const L = $derived((ed.rev, node ? node.light : null));
  const flip = $derived(ed.flipView);
  const sel = $derived(L ? Math.max(0, Math.min(L.lights.length - 1, ed.lightSel)) : 0);

  /** the light's area on screen (a whole-picture area is drawn around the picture) */
  const dial = $derived.by(() => {
    const z = ed.view.zoom;
    if (L && L.fr > 0) return { cx: ed.docX(L.fx), cy: ed.docY(L.fy), R: Math.max(36, L.fr * z), feather: (L.fr * L.feather * z) / 100, auto: false };
    const cx = (ed.docX(0) + ed.docX(ed.doc.width)) / 2, cy = (ed.docY(0) + ed.docY(ed.doc.height)) / 2;
    return { cx, cy, R: Math.max(36, (Math.max(ed.doc.width, ed.doc.height) * z) / 2), feather: 0, auto: true };
  });

  /** angle (doc, degrees) to the screen angle (radians), with a flipped view mirrored */
  const scr = (deg: number) => ((flip ? 180 - deg : deg) * Math.PI) / 180;
  const knobAt = (l: Light) => {
    if (l.kind === 'point') return { x: ed.docX(l.x), y: ed.docY(l.y) };
    const r = dial.R * ((90 - l.height) / 80);
    const a = scr(l.angle);
    return { x: dial.cx + Math.cos(a) * r, y: dial.cy - Math.sin(a) * r };
  };
  const knobs = $derived(L ? L.lights.map((l, i) => ({ l, i, ...knobAt(l) })) : []);
  const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
  const sq = $derived({ x: dial.cx + dial.R * Math.SQRT1_2, y: dial.cy + dial.R * Math.SQRT1_2 });

  let svg = $state<SVGSVGElement>();

  function setOne(i: number, patch: Partial<Light>) {
    const n = ed.activeNode;
    if (n?.kind !== 'light') return;
    ed.setLight(n.id, { lights: n.light.lights.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  }

  /** Starts a drag; `fn` gets the pointer in screen and picture coordinates and the light params. */
  function drag(e: PointerEvent, fn: (sx: number, sy: number, fx: number, fy: number, p: LightParams, ev: PointerEvent) => void) {
    if (e.button !== 0 || !node || !svg) return null;
    e.stopPropagation();
    e.preventDefault();
    const id = node.id;
    const host = svg.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const cur = ed.activeNode;
      if (cur?.kind !== 'light' || cur.id !== id) return;
      const sx = ev.clientX - host.left, sy = ev.clientY - host.top;
      const d = ed.toDoc(sx, sy);
      fn(sx, sy, d.fx, d.fy, cur.light, ev);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return move;
  }

  /** Moves light i toward the pointer (sunlight: direction and height; lamp: position). */
  function aimLight(i: number, sx: number, sy: number, fx: number, fy: number, p: LightParams, ev: PointerEvent) {
    const l = p.lights[i];
    if (!l) return;
    if (l.kind === 'point') return setOne(i, { x: Math.round(fx), y: Math.round(fy) });
    const dx = sx - dial.cx, dy = dial.cy - sy;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (flip) deg = 180 - deg;
    deg = ((deg % 360) + 360) % 360;
    if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
    const height = Math.round(Math.max(10, Math.min(90, 90 - (Math.hypot(dx, dy) / dial.R) * 80)));
    setOne(i, { angle: Math.round(deg) % 360, height });
  }

  function knobDown(e: PointerEvent, i: number) {
    ed.lightSel = i;
    drag(e, (sx, sy, fx, fy, p, ev) => aimLight(i, sx, sy, fx, fy, p, ev));
  }

  function centreDown(e: PointerEvent) {
    const R = dial.R, z = ed.view.zoom;
    drag(e, (_sx, _sy, fx, fy, p) => ed.setLight(node!.id, { fx: Math.round(fx), fy: Math.round(fy), fr: p.fr > 0 ? p.fr : Math.round(R / z) }));
  }

  function sizeDown(e: PointerEvent) {
    drag(e, (_sx, _sy, fx, fy, p) => {
      const cx = p.fr > 0 ? p.fx : ed.doc.width / 2, cy = p.fr > 0 ? p.fy : ed.doc.height / 2;
      ed.setLight(node!.id, { fx: Math.round(cx), fy: Math.round(cy), fr: Math.max(2, Math.round(Math.hypot(fx - cx, fy - cy))) });
    });
  }

  function reachDown(e: PointerEvent, i: number) {
    drag(e, (_sx, _sy, fx, fy, p) => {
      const l = p.lights[i];
      if (l) setOne(i, { radius: Math.max(2, Math.round(Math.hypot(fx - l.x, fy - l.y))) });
    });
  }

  /** A press on the canvas (not on a handle) aims the selected light. Returns whether it took it. */
  export function aim(e: PointerEvent): boolean {
    if (!node || !L || !node.visible || !svg) return false;
    const i = sel;
    const move = drag(e, (sx, sy, fx, fy, p, ev) => aimLight(i, sx, sy, fx, fy, p, ev));
    if (!move) return false;
    move(e);
    return true;
  }

  // arrow keys on a focused handle: turn (left/right) and raise (up/down); a lamp or the area moves
  function key(e: KeyboardEvent, part: 'knob' | 'centre' | 'size' | 'reach', i = 0) {
    if (!node || !L) return;
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const k = e.shiftKey ? 15 : 5, px = e.shiftKey ? 8 : 1;
    const fr = L.fr || Math.round(dial.R / ed.view.zoom);
    if (part === 'centre') return ed.setLight(node.id, { fx: L.fr ? L.fx + d[0] * px : Math.round(ed.doc.width / 2), fy: L.fr ? L.fy + d[1] * px : Math.round(ed.doc.height / 2), fr });
    if (part === 'size') return ed.setLight(node.id, { fr: Math.max(2, fr + (d[0] || -d[1]) * px) });
    const l = L.lights[i];
    ed.lightSel = i;
    if (part === 'reach') return setOne(i, { radius: Math.max(2, l.radius + (d[0] || -d[1]) * px) });
    if (l.kind === 'point') setOne(i, { x: l.x + d[0] * px, y: l.y + d[1] * px });
    else if (d[0]) setOne(i, { angle: (((l.angle - d[0] * k) % 360) + 360) % 360 });
    else setOne(i, { height: Math.max(10, Math.min(90, l.height - d[1] * k)) });
  }

  const rays = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
</script>

{#if node && L && node.visible}
  <svg class="lh" bind:this={svg} width={w} height={h} aria-hidden="true">
    <circle class="ring" class:auto={dial.auto} cx={dial.cx} cy={dial.cy} r={dial.R} />
    {#if dial.feather > 1}<circle class="ring soft" cx={dial.cx} cy={dial.cy} r={dial.R + dial.feather} />{/if}
    {#each knobs as k (k.i)}
      {#if k.i === sel && k.l.on}
        {#if k.l.kind === 'dir'}<line class="beam" style:stroke={hex(k.l.color)} x1={k.x} y1={k.y} x2={dial.cx} y2={dial.cy} />{/if}
        {#if k.l.kind === 'point'}
          {@const r = Math.max(4, k.l.radius * ed.view.zoom)}
          <circle class="ring reach" cx={k.x} cy={k.y} {r} />
          <rect class="hit sq" x={k.x + r - 5} y={k.y - 5} width="10" height="10" role="slider" tabindex="0" aria-label={t('light.reach')} aria-valuenow={k.l.radius} onpointerdown={(e) => reachDown(e, k.i)} onkeydown={(e) => key(e, 'reach', k.i)}>
            <title>{t('light.reachTip')}</title>
          </rect>
        {/if}
      {/if}
    {/each}
    <g class="centre" transform="translate({dial.cx} {dial.cy})">
      <line x1="-7" y1="0" x2="7" y2="0" />
      <line x1="0" y1="-7" x2="0" y2="7" />
    </g>
    <circle class="hit" cx={dial.cx} cy={dial.cy} r="9" role="slider" tabindex="0" aria-label={t('light.centre')} aria-valuenow={L.fx} onpointerdown={centreDown} onkeydown={(e) => key(e, 'centre')}>
      <title>{t('light.centreTip')}</title>
    </circle>
    <rect class="hit sq" x={sq.x - 5} y={sq.y - 5} width="10" height="10" role="slider" tabindex="0" aria-label={t('light.size')} aria-valuenow={L.fr} onpointerdown={sizeDown} onkeydown={(e) => key(e, 'size')}>
      <title>{t('light.sizeTip')}</title>
    </rect>
    {#each knobs as k (k.i)}
      <g class="knob {k.l.role}" class:sel={k.i === sel} class:off={!k.l.on} transform="translate({k.x} {k.y})">
        {#if k.l.role === 'key'}
          {#each rays as a (a)}<line x1={Math.cos(a) * 9} y1={Math.sin(a) * 9} x2={Math.cos(a) * 13} y2={Math.sin(a) * 13} />{/each}
          <circle class="core" r="6" style:fill={hex(k.l.color)} />
        {:else if k.l.role === 'fill'}
          <circle class="halo" r="8" />
          <circle class="core" r="5" style:fill={hex(k.l.color)} />
        {:else}
          <circle class="rimring" r="7" style:stroke={hex(k.l.color)} />
          <circle class="core" r="3" style:fill={hex(k.l.color)} />
        {/if}
        <text x="12" y={k.l.role === 'key' ? -8 : k.l.role === 'fill' ? 4 : 16}>{t(`light.roleShort.${k.l.role}`)}</text>
      </g>
      <circle class="hit" cx={k.x} cy={k.y} r="13" role="slider" tabindex="0" aria-label={t(`light.role.${k.l.role}`)} aria-valuenow={k.l.angle} onpointerdown={(e) => knobDown(e, k.i)} onkeydown={(e) => key(e, 'knob', k.i)}>
        <title>{t(`light.role.${k.l.role}`)}: {t(k.l.kind === 'dir' ? 'light.handleTip' : 'light.lampTip')}</title>
      </circle>
    {/each}
  </svg>
{/if}

<style>
  .lh {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: visible;
  }
  .ring {
    fill: none;
    stroke: rgba(255, 255, 255, 0.85);
    stroke-width: 1.5;
    stroke-dasharray: 5 4;
    filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.9));
  }
  .ring.auto {
    stroke: rgba(255, 255, 255, 0.45);
  }
  .ring.soft {
    stroke: rgba(255, 255, 255, 0.3);
    stroke-dasharray: 2 5;
  }
  .ring.reach {
    stroke: rgba(255, 220, 140, 0.75);
  }
  .beam {
    stroke-width: 1.5;
    opacity: 0.9;
    filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.9));
  }
  .centre line {
    stroke: #fff;
    stroke-width: 2;
    filter: drop-shadow(0 0 1px #000);
  }
  .knob {
    opacity: 0.7;
  }
  .knob.sel {
    opacity: 1;
  }
  .knob.off {
    opacity: 0.3;
  }
  .knob line {
    stroke: #ffd76a;
    stroke-width: 2;
    stroke-linecap: round;
    filter: drop-shadow(0 0 1px #000);
  }
  .knob .core {
    stroke: #1d1d1d;
    stroke-width: 1.5;
  }
  .knob.sel .core {
    stroke: #fff;
    stroke-width: 2;
  }
  .knob .halo {
    fill: rgba(255, 255, 255, 0.3);
  }
  .knob .rimring {
    fill: none;
    stroke-width: 2.5;
    filter: drop-shadow(0 0 1px #000);
  }
  .knob text {
    font: 600 11px sans-serif;
    fill: #fff;
    paint-order: stroke;
    stroke: #000;
    stroke-width: 3px;
  }
  .hit {
    fill: transparent;
    pointer-events: all;
    cursor: grab;
    outline: none;
  }
  .hit:active {
    cursor: grabbing;
  }
  .hit:focus-visible {
    stroke: var(--ui-accent);
    stroke-width: 2;
  }
  .sq {
    fill: #fff;
    stroke: #222;
    stroke-width: 1.5;
    cursor: nwse-resize;
  }
</style>
