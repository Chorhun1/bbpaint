import { describe, expect, it } from 'vitest';
import { celOf, createDoc, newGroup, newPixelLayer, soloShown, type GroupNode, type PixelLayer } from './doc';
import { compositeAt, flatten } from './blend';
import { readBbp, writeBbp } from '../io/bbp';

function dot(doc: ReturnType<typeof createDoc>, name: string, x: number): PixelLayer {
  const l = newPixelLayer(name, doc.frames, doc.width, doc.height);
  celOf(doc, l).grid.write(x, 0, [255, 0, 0, 255]);
  return l;
}

describe('solo layers', () => {
  it('only solo layers (and what is in a solo group) are drawn; none solo = all', () => {
    const doc = createDoc('t', 4, 1, 'bg');
    const a = dot(doc, 'a', 0), b = dot(doc, 'b', 1), c = dot(doc, 'c', 2), d = dot(doc, 'd', 3);
    const g = newGroup('g', [c, d]);
    doc.root.children = [a, b, g];
    const alpha = () => [0, 1, 2, 3].map((x) => flatten(doc)[x * 4 + 3]);
    expect(alpha()).toEqual([255, 255, 255, 255]);
    b.solo = true;
    expect(alpha()).toEqual([0, 255, 0, 0]);
    expect(compositeAt(doc, 0, 0)[3]).toBe(0);
    d.solo = true; // inside a group: the group leads to it, its sibling stays hidden
    expect(alpha()).toEqual([0, 255, 0, 255]);
    d.solo = undefined;
    g.solo = true; // a solo group shows everything in it
    expect(alpha()).toEqual([0, 255, 255, 255]);
    expect(soloShown(doc.root)?.has(a.id)).toBe(false);
  });

  it('is saved and loaded (1.2.2 "pinned" reads as solo)', () => {
    const doc = createDoc('t', 4, 1, 'bg');
    const a = dot(doc, 'a', 0);
    a.solo = true;
    doc.root.children.push(newGroup('g', [a]));
    const back = readBbp(writeBbp(doc)).doc.root.children[1] as GroupNode;
    expect(back.children[0].solo).toBe(true);
    expect(back.solo).toBeUndefined();
  });
});
