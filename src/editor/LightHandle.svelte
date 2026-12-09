<script lang="ts">
  // On-canvas handle of the active lighting layer.
  // Sunlight: a dial around the picture. The knob's direction is where the light comes from;
  // toward the middle the light stands higher (in front), on the ring it grazes. Shift snaps to 15°.
  // Lamp: drag the lamp to move it, drag the ring's dot to change its reach.
  import { t } from '../i18n';
  import { editor as ed } from './state.svelte';
  import type { LightLayer } from '../model/doc';

  let { w, h }: { w: number; h: number } = $props();

  const node = $derived((ed.rev, ed.activeNode?.kind === 'light' ? (ed.activeNode as LightLayer) : null));
  const L = $derived((ed.rev, node ? { ...node.light } : null));
  const flip = $derived(ed.flipView);

  // the dial sits on the picture, kept inside the view
  const dial = $derived.by(() => {
    const z = ed.view.zoom;
    const x0 = ed.docX(0), x1 = ed.docX(ed.doc.width);
    const left = Math.min(x0, x1), right = Math.max(x0, x1);
    const top = ed.docY(0), bottom = ed.docY(ed.doc.height);
    let cx = (left + right) / 2, cy = (top + bottom) / 2;
    const fitR = Math.max(48, Math.min(w, h) / 2 - 34);
    const R = Math.max(48, Math.min(fitR, (Math.max(ed.doc.width, ed.doc.height) * z) / 2 + 30));
    cx = Math.max(R + 8, Math.min(w - R - 8, cx));
    cy = Math.max(R + 8, Math.min(h - R - 8, cy));
    return { cx, cy, R };
  });

  /** angle (doc, degrees) to the screen angle (radians), with a flipped view mirrored */
  const scr = (deg: number) => ((flip ? 180 - deg : deg) * Math.PI) / 180;
  const knob = $derived.by(() => {
    if (!L) return null;
    if (L.kind === 'point') return { x: ed.docX(L.x), y: ed.docY(L.y) };
    const r = dial.R * ((90 - L.height) / 80);
    const a = scr(L.angle);
    return { x: dial.cx + Math.cos(a) * r, y: dial.cy - Math.sin(a) * r };
  });
  const reach = $derived(L && L.kind === 'point' ? L.radius * ed.view.zoom : 0);

  let svg = $state<SVGSVGElement>();

  function drag(e: PointerEvent, part: 'knob' | 'reach') {
    if (e.button !== 0 || !node || !L || !svg) return;
    e.stopPropagation();
    e.preventDefault();
    const id = node.id;
    const host = svg.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const cur = ed.activeNode;
      if (cur?.kind !== 'light' || cur.id !== id) return;
      const sx = ev.clientX - host.left, sy = ev.clientY - host.top;
      if (cur.light.kind === 'point') {
        const d = ed.toDoc(sx, sy);
        if (part === 'knob') ed.setLight(id, { x: Math.round(d.fx), y: Math.round(d.fy) });
        else ed.setLight(id, { radius: Math.max(2, Math.round(Math.hypot(d.fx - cur.light.x, d.fy - cur.light.y))) });
        return;
      }
      const dx = sx - dial.cx, dy = dial.cy - sy;
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (flip) deg = 180 - deg;
      deg = ((deg % 360) + 360) % 360;
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
      const height = Math.round(Math.max(10, Math.min(90, 90 - (Math.hypot(dx, dy) / dial.R) * 80)));
      ed.setLight(id, { angle: Math.round(deg) % 360, height });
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

  /**
   * A press anywhere on the canvas while a lighting layer is active aims the light (sunlight)
   * or moves the lamp there. Returns whether it took the press.
   */
  export function aim(e: PointerEvent): boolean {
    if (!node || !L || !node.visible || !svg) return false;
    const move = drag(e, 'knob');
    move?.(e);
    return !!move;
  }

  // arrow keys on the focused knob: turn (left/right) and raise (up/down); a lamp moves
  function key(e: KeyboardEvent, part: 'knob' | 'reach') {
    if (!node || !L) return;
    const k = e.shiftKey ? 15 : 5;
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    if (part === 'reach') ed.setLight(node.id, { radius: Math.max(2, L.radius + (d[0] || -d[1]) * (e.shiftKey ? 8 : 1)) });
    else if (L.kind === 'point') ed.setLight(node.id, { x: L.x + d[0] * (e.shiftKey ? 8 : 1), y: L.y + d[1] * (e.shiftKey ? 8 : 1) });
    else if (d[0]) ed.setLight(node.id, { angle: (((L.angle - d[0] * k) % 360) + 360) % 360 });
    else ed.setLight(node.id, { height: Math.max(10, Math.min(90, L.height - d[1] * k)) });
  }

  const rays = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
</script>

{#if node && L && knob && node.visible}
  <svg class="lh" bind:this={svg} width={w} height={h} aria-hidden="true">
    {#if L.kind === 'dir'}
      <circle class="ring" cx={dial.cx} cy={dial.cy} r={dial.R} />
      <circle class="ring faint" cx={dial.cx} cy={dial.cy} r={dial.R * 0.5} />
      <line class="beam" x1={knob.x} y1={knob.y} x2={dial.cx} y2={dial.cy} />
      <circle class="dot" cx={dial.cx} cy={dial.cy} r="2.5" />
    {:else}
      <circle class="ring" cx={knob.x} cy={knob.y} r={Math.max(4, reach)} />
      <circle
        class="hit small"
        cx={knob.x + Math.max(4, reach)}
        cy={knob.y}
        r="6"
        role="slider"
        tabindex="0"
        onkeydown={(e) => key(e, 'reach')}
        aria-label={t('light.reach')}
        aria-valuenow={L.radius}
        onpointerdown={(e) => drag(e, 'reach')}><title>{t('light.reachTip')}</title></circle>
    {/if}
    <g class="sun" transform="translate({knob.x} {knob.y})">
      {#each rays as a (a)}
        <line x1={Math.cos(a) * 9} y1={Math.sin(a) * 9} x2={Math.cos(a) * 13} y2={Math.sin(a) * 13} />
      {/each}
      <circle r="6" style:fill="#{L.color.toString(16).padStart(6, '0')}" />
    </g>
    <circle class="hit" cx={knob.x} cy={knob.y} r="15" role="slider" tabindex="0" onkeydown={(e) => key(e, 'knob')} aria-label={t('light.handle')} aria-valuenow={L.angle} onpointerdown={(e) => drag(e, 'knob')}>
      <title>{t(L.kind === 'dir' ? 'light.handleTip' : 'light.lampTip')}</title>
    </circle>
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
    stroke: rgba(255, 255, 255, 0.75);
    stroke-width: 1.5;
    stroke-dasharray: 4 4;
    filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.9));
  }
  .ring.faint {
    stroke: rgba(255, 255, 255, 0.3);
  }
  .beam {
    stroke: rgba(255, 230, 160, 0.9);
    stroke-width: 1.5;
    filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.9));
  }
  .dot {
    fill: #fff;
    filter: drop-shadow(0 0 1px #000);
  }
  .sun line {
    stroke: #ffd76a;
    stroke-width: 2;
    stroke-linecap: round;
    filter: drop-shadow(0 0 1px #000);
  }
  .sun circle {
    stroke: #222;
    stroke-width: 1.5;
  }
  .hit {
    fill: transparent;
    pointer-events: all;
    cursor: grab;
  }
  .hit:active {
    cursor: grabbing;
  }
  .hit.small {
    fill: #fff;
    stroke: #222;
    stroke-width: 1.5;
    cursor: ew-resize;
  }
</style>
