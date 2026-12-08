// Mouse cursors for each tool (SVG drawn here, white outline + dark line so they show on any colour).
// The hot spot is the pixel the tool acts on: the picture itself is the cursor, as in Aseprite,
// with nothing extra hanging beside it.

type Spec = { paths: string; hot: [number, number]; fill?: string; flip?: boolean };

const SPECS: Record<string, Spec> = {
  // drawing tools: the tool's own picture, its tip on the pixel (the brush outline shows the size)
  pencil: { paths: 'M15.5 4.5l4 4L8 20l-5 1 1-5zM13 7l4 4', hot: [3, 21] },
  eraser: { paths: 'M8 20l-4.3-4.3a2 2 0 010-2.8L13 3.6a2 2 0 012.8 0l4.6 4.6a2 2 0 010 2.8L11 20zM21 20H8M6.5 10.5l7 7', hot: [4, 17] },
  // thin cross with a gap (shapes, gradient, rectangle select)
  cross: { paths: 'M12 2v7M12 15v7M2 12h7M15 12h7', hot: [12, 12] },
  eyedropper: {
    paths: 'M3 21l2-1 9.5-9.5M14.5 10.5l-1.5-1.5M5 20l-1-1 9.5-9.5 3 3L7 22zM13 9l4-4a2.1 2.1 0 013 3l-4 4',
    hot: [3, 21]
  },
  bucket: {
    paths: 'M4 11l7-7 8 8-7 7zM4 11h15M11 4V2M20 15c0 0 2 2.4 2 3.6a2 2 0 01-4 0c0-1.2 2-3.6 2-3.6z',
    hot: [20, 21],
    flip: true // mirrored: pours to the left, the drip (the hot spot) on the lower left
  },
  wand: { paths: 'M3 21L14 10M12 8l4 4M17 2v3M17 9v3M20 6h3M11 6h3M19.5 3.5l1.5-1.5M14.5 3.5L13 2', hot: [3, 21] },
  lasso: { paths: 'M5 15c-2-2-2-6 2-8.5S18 4 20 8s-2 8-8 8c-2 0-4-.4-5.2-1M7 15c-1 1.5 0 3 1.5 3.5S10 20 9 22', hot: [9, 22] },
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

import { PIXEL_CURSORS } from './pixelCursors';

const cache = new Map<string, string>();

/** CSS cursor value for a tool cursor; `badges` are small marks in the lower right. */
export function toolCursor(kind: keyof typeof SPECS, badges: string[] = [], fallback = 'crosshair'): string {
  const key = kind + ':' + badges.join(',');
  const hit = cache.get(key);
  if (hit) return hit;
  const s = SPECS[kind];
  const extra = badges.map((b) => BADGES[b] ?? '').join('');
  const px = PIXEL_CURSORS[kind];
  if (px) {
    // pixel art at 2x; badges stay at the lower right
    const inner = px.svg.replace(/^<svg[^>]*>|<\/svg>$/g, '');
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="crispEdges">` +
      `<g transform="scale(2)">${inner}</g>` +
      (extra ? `<g transform="scale(1.333)" fill="none" stroke-linecap="round"><path d="${extra}" stroke="#fff" stroke-width="3.2"/><path d="${extra}" stroke="#111" stroke-width="1.4"/></g>` : '') +
      `</svg>`;
    const url = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") ${px.hot[0] * 2 + 1} ${px.hot[1] * 2 + 1}, ${fallback}`;
    cache.set(key, url);
    return url;
  }
  const g = s.flip ? '<g transform="translate(24 0) scale(-1 1)">' : '<g>';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `${g}<path d="${s.paths}" stroke="#fff" stroke-width="3.2"/><path d="${s.paths}" stroke="#111" stroke-width="1.4"/></g>` +
    (extra ? `<path d="${extra}" stroke="#fff" stroke-width="3.2"/><path d="${extra}" stroke="#111" stroke-width="1.4"/>` : '') +
    `</svg>`;
  const hx = s.flip ? 24 - s.hot[0] : s.hot[0];
  const url = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") ${hx} ${s.hot[1]}, ${fallback}`;
  cache.set(key, url);
  return url;
}
