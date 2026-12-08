// Mouse cursors for each tool (SVG drawn here, white outline + dark line so they show on any colour).
// The hot spot is the pixel the tool acts on: the picture itself is the cursor, as in Aseprite,
// with nothing extra hanging beside it.

type Spec = { paths: string; hot: [number, number]; fill?: string; flip?: boolean };

const SPECS: Record<string, Spec> = {
  // drawn from the same Tabler icons as the tool bar; the tip of each picture is the hot spot
  pencil: { paths: 'M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4M13.5 6.5l4 4', hot: [4, 20] },
  eraser: { paths: 'M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3M18 13.3l-6.3 -6.3', hot: [6, 18] },
  // thin cross with a gap (shapes, gradient, rectangle select)
  cross: { paths: 'M12 2v7M12 15v7M2 12h7M15 12h7', hot: [12, 12] },
  eyedropper: { paths: 'M11 7l6 6M4 16l11.7 -11.7a1 1 0 0 1 1.4 0l2.6 2.6a1 1 0 0 1 0 1.4l-11.7 11.7h-4v-4', hot: [4, 20] },
  // pours to the left: the drop on the lower left is the hot spot
  bucket: {
    paths:
      'M5 16l1.465 1.638a2 2 0 1 1 -3.015 .099l1.55 -1.737M13.737 9.737c2.299 -2.3 3.23 -5.095 2.081 -6.245c-1.15 -1.15 -3.945 -.217 -6.244 2.082c-2.3 2.299 -3.231 5.095 -2.082 6.244c1.15 1.15 3.946 .218 6.245 -2.081M7.492 11.818c.362 .362 .768 .676 1.208 .934l6.895 4.047c1.078 .557 2.255 -.075 3.692 -1.512c1.437 -1.437 2.07 -2.614 1.512 -3.692c-.372 -.718 -1.72 -3.017 -4.047 -6.895a6.015 6.015 0 0 0 -.934 -1.208',
    hot: [5, 20]
  },
  wand: { paths: 'M6 21l15 -15l-3 -3l-15 15l3 3M15 6l3 3M9 3a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2M19 13a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2', hot: [20, 4] },
  lasso: {
    paths: 'M4.028 13.252c-.657 -.972 -1.028 -2.078 -1.028 -3.252c0 -3.866 4.03 -7 9 -7s9 3.134 9 7s-4.03 7 -9 7c-1.913 0 -3.686 -.464 -5.144 -1.255M3 15a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M5 17c0 1.42 .316 2.805 1 4',
    hot: [6, 21]
  },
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
