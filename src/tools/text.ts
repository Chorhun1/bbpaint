// Text tool (SPEC 4.13): draws text with the browser's font engine, then turns it into pixels.
// 'pixel' keeps hard edges (alpha cut at half), 'smooth' keeps the anti-aliasing.
import type { Image } from '../io/png';
import type { RGBA } from '../model/color';
import type { TextOpts } from '../editor/state.svelte';

export function fontCss(o: TextOpts): string {
  return `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${o.size}px "${o.font.replace(/"/g, '')}", "Galmuri11", sans-serif`;
}

/** Line height in pixels for the text options. */
export const lineHeightPx = (o: TextOpts): number => Math.max(1, Math.round((o.size * o.lineHeight) / 100));

/**
 * Text as pixels. Lines are laid out like the typing box (CSS line boxes: the space left over
 * by the font's ascent and descent is split above and below), so what you type is where it lands.
 * The picture has spare room around the lines so tall letters are never cut off; `dx`, `dy` give
 * where its top-left corner sits relative to the text position.
 */
export function rasterText(text: string, o: TextOpts, color: RGBA): (Image & { dx: number; dy: number; boxW: number; boxH: number; boxX: number }) | null {
  const lines = text.split('\n');
  if (!text.trim()) return null;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const setup = () => {
    ctx.font = fontCss(o);
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${o.spacing}px`;
    ctx.textBaseline = 'alphabetic';
  };
  setup();
  const m = ctx.measureText('Hg\uAC00');
  const A = Number.isFinite(m.fontBoundingBoxAscent) ? m.fontBoundingBoxAscent : o.size * 0.8;
  const D = Number.isFinite(m.fontBoundingBoxDescent) ? m.fontBoundingBoxDescent : o.size * 0.2;
  const widths = lines.map((l) => Math.ceil(ctx.measureText(l).width));
  const boxW = Math.max(1, ...widths);
  const lh = lineHeightPx(o);
  const boxH = lh * lines.length;
  const pad = Math.ceil(o.size) + 2;
  const W = boxW + pad * 2, H = boxH + pad * 2;
  c.width = W;
  c.height = H;
  setup();
  ctx.fillStyle = '#fff';
  const half = (lh - (A + D)) / 2;
  lines.forEach((l, i) => {
    const x = o.align === 'left' ? 0 : o.align === 'center' ? Math.round((boxW - widths[i]) / 2) : boxW - widths[i];
    ctx.fillText(l, pad + x, pad + Math.round(i * lh + half + A));
  });
  const src = ctx.getImageData(0, 0, W, H).data;
  // trim the empty border so the picture is no larger than needed
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let a = src[(y * W + x) * 4 + 3];
      if (o.render === 'pixel') a = a >= 128 ? 255 : 0;
      if (!a) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = src[((y + y0) * W + x + x0) * 4 + 3];
      if (o.render === 'pixel') a = a >= 128 ? 255 : 0;
      if (!a) continue;
      const i = (y * w + x) * 4;
      out[i] = color[0];
      out[i + 1] = color[1];
      out[i + 2] = color[2];
      out[i + 3] = Math.round((a * color[3]) / 255);
    }
  // alignment is anchored at the click point: left starts there, centre is centred on it, right ends there
  const ax = o.align === 'center' ? -Math.round(boxW / 2) : o.align === 'right' ? -boxW : 0;
  return { width: w, height: h, data: out, dx: x0 - pad + ax, dy: y0 - pad, boxW, boxH, boxX: ax };
}
