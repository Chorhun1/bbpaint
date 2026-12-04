// Eyedropper: the colour of one pixel, from all visible layers combined or from one layer.
import { celOf, renderList, type Doc, type PixelLayer } from '../model/doc';
import type { RGBA } from '../model/color';

export function pickComposite(doc: Doc, x: number, y: number): RGBA {
  const out: RGBA = [0, 0, 0, 0];
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return out;
  const px = [0, 0, 0, 0] as RGBA;
  let r = 0, g = 0, b = 0, a = 0; // premultiplied
  for (const { layer, opacity } of renderList(doc)) {
    celOf(doc, layer).grid.read(x, y, px);
    const sa = (px[3] / 255) * opacity;
    if (sa === 0) continue;
    r = px[0] * sa + r * (1 - sa);
    g = px[1] * sa + g * (1 - sa);
    b = px[2] * sa + b * (1 - sa);
    a = sa + a * (1 - sa);
  }
  if (a <= 0) return out;
  return [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a * 255)];
}

export function pickLayer(doc: Doc, layer: PixelLayer, x: number, y: number): RGBA {
  return celOf(doc, layer).grid.read(x, y, [0, 0, 0, 0]) as RGBA;
}
