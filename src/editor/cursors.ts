// Mouse cursors for each tool (SVG drawn here, white outline + dark line so they show on any colour).
// The hot spot is the pixel the tool acts on.

type Spec = { paths: string; hot: [number, number]; fill?: string; precise?: boolean };

const SPECS: Record<string, Spec> = {
  // thin cross with a gap; the brush preview shows the footprint
  cross: { paths: 'M12 2v7M12 15v7M2 12h7M15 12h7', hot: [12, 12] },
  eyedropper: {
    paths: 'M3 21l2-1 9.5-9.5M14.5 10.5l-1.5-1.5M5 20l-1-1 9.5-9.5 3 3L7 22zM13 9l4-4a2.1 2.1 0 013 3l-4 4',
    hot: [3, 21],
    precise: true
  },
  bucket: {
    paths: 'M4 11l7-7 8 8-7 7zM4 11h15M11 4V2M20 15c0 0 2 2.4 2 3.6a2 2 0 01-4 0c0-1.2 2-3.6 2-3.6z',
    hot: [20, 21],
    precise: true
  },
  wand: { paths: 'M3 21L14 10M12 8l4 4M17 2v3M17 9v3M20 6h3M11 6h3M19.5 3.5l1.5-1.5M14.5 3.5L13 2', hot: [3, 21], precise: true },
  lasso: { paths: 'M5 15c-2-2-2-6 2-8.5S18 4 20 8s-2 8-8 8c-2 0-4-.4-5.2-1M7 15c-1 1.5 0 3 1.5 3.5S10 20 9 22', hot: [9, 22], precise: true },
  move: { paths: 'M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3', hot: [12, 12] },
  rotate: { paths: 'M4.5 12a7.5 7.5 0 0 1 13-5.1M19.5 12a7.5 7.5 0 0 1-13 5.1M17.5 2.5v4.4h-4.4M6.5 21.5v-4.4h4.4', hot: [12, 12] },
  zoom: { paths: 'M10 3a7 7 0 110 14 7 7 0 010-14zM15 15l6 6', hot: [10, 10] }
};

const BADGES: Record<string, string> = {
  rect: 'M15 15h7v7h-7z',
  ellipse: 'M18.5 15a3.5 3.5 0 110 7 3.5 3.5 0 010-7z',
  add: 'M19 14v8M15 18h8',
  subtract: 'M15 18h8',
  intersect: 'M15 15l7 7M22 15l-7 7'
};

const cache = new Map<string, string>();

/** CSS cursor value for a tool cursor; `badges` are small marks in the lower right. */
export function toolCursor(kind: keyof typeof SPECS, badges: string[] = [], fallback = 'crosshair'): string {
  const key = kind + ':' + badges.join(',');
  const hit = cache.get(key);
  if (hit) return hit;
  const s = SPECS[kind];
  const extra = badges.map((b) => BADGES[b] ?? '').join('');
  const d = s.paths + extra;
  if (s.precise) {
    // a crosshair marks the exact pixel; the tool's picture sits right beside it with its tip
    // (the spot it works with) almost touching the cross, leaning away from the tip's corner
    const C = 20, k = 0.78, gap = 3.5;
    const cross = `M${C} ${C - 8}v5M${C} ${C + 3}v5M${C - 8} ${C}h5M${C + 3} ${C}h5`;
    const right = s.hot[0] < 12; // tip on the picture's left: the picture goes up-right of the cross
    const tipX = right ? C + gap : C - gap, tipY = C - gap;
    const tx = (tipX - s.hot[0] * k).toFixed(2), ty = (tipY - s.hot[1] * k).toFixed(2);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
      `<path d="${cross}" stroke="#fff" stroke-width="3.6"/><path d="${cross}" stroke="#111" stroke-width="1.6"/>` +
      `<rect x="${C - 1.5}" y="${C - 1.5}" width="3" height="3" fill="#111" stroke="#fff" stroke-width="1"/>` +
      `<g transform="translate(${tx} ${ty}) scale(${k})"><path d="${d}" stroke="#fff" stroke-width="3.6"/><path d="${d}" stroke="#111" stroke-width="1.6"/></g></svg>`;
    const url = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") ${C} ${C}, ${fallback}`;
    cache.set(key, url);
    return url;
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${d}" stroke="#fff" stroke-width="3.2"/>` +
    `<path d="${d}" stroke="#111" stroke-width="1.4"/></svg>`;
  const url = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") ${s.hot[0]} ${s.hot[1]}, ${fallback}`;
  cache.set(key, url);
  return url;
}
