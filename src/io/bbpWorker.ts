// Writes .bbp files off the main thread: encoding every cel as PNG and zipping them takes long
// enough on big pictures (hundreds of ms) to freeze drawing if it ran in the page itself.
import { writeBbp } from './bbp';
import { TileGrid } from '../model/tiles';
import type { Doc, LayerNode } from '../model/doc';

type Req = { id: number; doc: Doc; extra: Record<string, unknown> };

/** A cloned document lost its classes: give the picture grids theirs back. */
function revive(doc: Doc): void {
  const fix = (g: unknown) => {
    if (g && typeof g === 'object') Object.setPrototypeOf(g, TileGrid.prototype);
  };
  const visit = (n: LayerNode) => {
    if (n.mask) fix(n.mask.grid);
    if (n.kind === 'pixel') for (const c of n.cels.values()) fix(c.grid);
    if (n.kind === 'group') n.children.forEach(visit);
  };
  visit(doc.root);
}

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, doc, extra } = e.data;
  try {
    revive(doc);
    const bytes = writeBbp(doc, extra);
    (self as unknown as Worker).postMessage({ id, bytes }, [bytes.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
