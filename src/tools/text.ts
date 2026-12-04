// Text tool (SPEC 4.13): draws text with the browser's font engine, then turns it into pixels.
// 'pixel' keeps hard edges (alpha cut at half), 'smooth' keeps the anti-aliasing.
import type { Image } from '../io/png';
import type { RGBA } from '../model/color';
import type { TextOpts } from '../editor/state.svelte';

export function fontCss(o: TextOpts): string {
  return `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${o.size}px "${o.font.replace(/"/g, '')}", "Galmuri11", sans-serif`;
}

/** Rasterises text; (0, 0) of the result is the top-left of the text box. */
export function rasterText(text: string, o: TextOpts, color: RGBA): Image | null {
  const lines = text.split('\n');
  if (!text.trim()) return null;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.font = fontCss(o);
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${o.spacing}px`;
  const widths = lines.map((l) => Math.ceil(ctx.measureText(l).width));
  const W = Math.max(1, ...widths) + 2;
  const lh = Math.max(1, Math.round((o.size * o.lineHeight) / 100));
  const H = lh * lines.length + Math.ceil(o.size * 0.4);
  c.width = W;
  c.height = H;
  ctx.font = fontCss(o);
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${o.spacing}px`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  lines.forEach((l, i) => {
    const x = o.align === 'left' ? 0 : o.align === 'center' ? Math.round((W - widths[i]) / 2) : W - widths[i];
    ctx.fillText(l, x, i * lh);
  });
  const src = ctx.getImageData(0, 0, W, H).data;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    let a = src[i * 4 + 3];
    if (o.render === 'pixel') a = a >= 128 ? 255 : 0;
    if (!a) continue;
    out[i * 4] = color[0];
    out[i * 4 + 1] = color[1];
    out[i * 4 + 2] = color[2];
    out[i * 4 + 3] = Math.round((a * color[3]) / 255);
  }
  return { width: W, height: H, data: out };
}
