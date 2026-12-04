// Eyedropper: the colour of one pixel, from all visible layers combined or from one layer.
import { celOf, type Doc, type PixelLayer } from '../model/doc';
import { compositeAt } from '../model/blend';
import type { RGBA } from '../model/color';

export function pickComposite(doc: Doc, x: number, y: number): RGBA {
  return compositeAt(doc, x, y) as RGBA;
}

export function pickLayer(doc: Doc, layer: PixelLayer, x: number, y: number): RGBA {
  return celOf(doc, layer).grid.read(x, y, [0, 0, 0, 0]) as RGBA;
}
