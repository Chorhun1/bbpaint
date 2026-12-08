// Mouse cursors for each tool (SVG drawn here, white outline + dark line so they show on any colour).
// The hot spot is the pixel the tool acts on: the picture itself is the cursor, as in Aseprite,
// with nothing extra hanging beside it.

// `paths`: one path's data; `art`: whole SVG markup (several shapes, transforms); `solid`: white inside
type Spec = { paths?: string; art?: string; hot: [number, number]; solid?: boolean; flip?: boolean };

const SPECS: Record<string, Spec> = {
  // the same pictures as the tool bar, white inside; the tip of each picture is the hot spot
  pencil: { paths: 'M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4M13.5 6.5l4 4', hot: [4, 20], solid: true },
  eraser: { paths: 'M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3M18 13.3l-6.3 -6.3', hot: [6, 18], solid: true },
  // thin cross with a gap (shapes, gradient, rectangle select)
  cross: { paths: 'M12 2v7M12 15v7M2 12h7M15 12h7', hot: [12, 12] },
  // eyedropper (same picture as the tool bar, solid bulb): the point of the tube
  eyedropper: { art: '<g transform="rotate(45 12 12)"><path d="M10.3 8.8v7.2c0 1.5 1.7 3.5 1.7 5.6c0 -2.1 1.7 -4.1 1.7 -5.6v-7.2"/><path d="M9.6 7.4v-3.2a2.4 2.4 0 0 1 4.8 0v3.2z" fill="currentColor"/><path d="M7.6 7.65h8.8v.9h-8.8z" fill="currentColor"/></g>', hot: [5, 19], solid: true },
  // tipped bucket pouring to the left: the bottom of the drop
  bucket: { art: '<g transform="translate(24 0) scale(-1 1)"><path d="M11 3.8l8.7 8.7l-8.7 8.7l-8.7 -8.7z"/><path d="M3.3 3.3l6.4 6.4"/><path d="M9.6 11.1a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0"/><path d="M19.7 12.5c1.4 1.6 2.3 3.2 2.3 4.6a2.15 2.15 0 0 1 -4.3 0c0 -1 .3 -1.9 .9 -2.8"/></g>', hot: [4, 19], solid: true },
  // the tip of the wand
  wand: { art: '<g transform="translate(9.4 14.6) rotate(-45)"><rect x="-9.6" y="-1.3" width="19.2" height="2.6" rx="1.3"/><path d="M6.3 -1.3h2a1.3 1.3 0 0 1 0 2.6h-2z" fill="currentColor"/></g><path d="M16 .8v2.6M16 12.6v2.4M8.9 7.9h2.5M20.7 7.9h2.5M11 2.8l1.7 1.7M21 2.8l-1.7 1.7M19.3 11.3l1.7 1.7"/>', hot: [17, 7], solid: true },
  // rope loop with its knot: the end of the hanging rope
  lasso: { art: '<path d="M6.2 14.4c-2 -1.1 -3.2 -2.8 -3.2 -4.7c0 -3.5 4 -6.2 9 -6.2s9 2.7 9 6.2s-4 6.2 -9 6.2c-1.2 0 -2.3 -.1 -3.3 -.4"/><path d="M5.6 15.2a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0"/><path d="M7.1 16.9c-.5 1.5 -.3 3 .7 4.6"/>', hot: [8, 21] },
  move: { paths: 'M18 9l3 3l-3 3M15 12h6M6 9l-3 3l3 3M3 12h6M9 18l3 3l3 -3M12 15v6M15 6l-3 -3l-3 3M12 3v6', hot: [12, 12] },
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
  const g = s.flip ? '<g transform="translate(24 0) scale(-1 1)">' : '<g>';
  const art = s.art ?? `<path d="${s.paths}"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `${g}<g stroke="#fff" stroke-width="3.4">${art}</g><g stroke="#111" stroke-width="1.5"${s.solid ? ' fill="#fff"' : ''}>${art}</g></g>` +
    (extra ? `<path d="${extra}" stroke="#fff" stroke-width="3.2"/><path d="${extra}" stroke="#111" stroke-width="1.4"/>` : '') +
    `</svg>`;
  const hx = s.flip ? 24 - s.hot[0] : s.hot[0];
  const url = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") ${hx} ${s.hot[1]}, ${fallback}`;
  cache.set(key, url);
  return url;
}
