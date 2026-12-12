import { describe, expect, it } from 'vitest';
import { createDoc, newGroup, newPixelLayer, type GroupNode } from '../model/doc';
import { readBbp, writeBbp } from './bbp';

describe('marked layers', () => {
  it('keep their mark through save and load', () => {
    const doc = createDoc('t', 8, 8, 'bg');
    const a = newPixelLayer('a', doc.frames, 8, 8);
    a.pinned = true;
    const g = newGroup('g', [a, newPixelLayer('b', doc.frames, 8, 8)]);
    doc.root.children.push(g);
    const back = readBbp(writeBbp(doc)).doc;
    const bg = back.root.children[1] as GroupNode;
    expect(bg.children[0].pinned).toBe(true);
    expect(bg.children[1].pinned).toBeUndefined();
    expect(bg.pinned).toBeUndefined();
  });
});
