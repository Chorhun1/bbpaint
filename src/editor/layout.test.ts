import { describe, expect, it } from 'vitest';
import { layout, stacks, defaultLayout, type LNode, type Split } from './layout.svelte';

// saving settings is not part of these tests
(globalThis as unknown as { window: unknown }).window ??= { setTimeout: () => 0 };

const shape = (n: LNode): unknown => (n.kind === 'stack' ? n.tabs.join('+') : { [n.dir]: n.children.map(shape) });
const find = (tab: string) => [...stacks(layout.l.root)].find((s) => s.tabs.includes(tab as never))!;

describe('panel tree', () => {
  it('splits on every side of the canvas, as many times as wanted', () => {
    layout.l = defaultLayout();
    const cv = () => find('canvas').id;
    layout.drop('tools', { kind: 'side', nodeId: cv(), side: 'left' });
    layout.drop('history', { kind: 'side', nodeId: cv(), side: 'right' });
    layout.drop('navigator', { kind: 'side', nodeId: cv(), side: 'top' });
    layout.drop('brushes', { kind: 'side', nodeId: cv(), side: 'bottom' });
    // a second row under the canvas
    layout.drop('palette', { kind: 'side', nodeId: find('brushes').id, side: 'bottom' });
    expect(shape(layout.l.root)).toEqual({
      row: [
        { col: [{ row: ['tools', { col: ['navigator', 'canvas', 'brushes', 'palette'] }, 'history'] }, 'layers'] },
        'color'
      ]
    });
  });

  it('adds a tab in the middle of a panel, never to the canvas', () => {
    layout.l = defaultLayout();
    layout.drop('history', { kind: 'tab', stackId: find('color').id });
    expect(find('history').tabs).toEqual(['color', 'history']);
    layout.drop('history', { kind: 'tab', stackId: find('canvas').id });
    expect(find('canvas').tabs).toEqual(['canvas']);
    expect(find('history').tabs).toEqual(['history']);
  });

  it('an edge of the whole area makes a new outer column', () => {
    layout.l = defaultLayout();
    layout.drop('navigator', { kind: 'side', nodeId: layout.l.root.id, side: 'left' });
    const root = layout.l.root as Split;
    expect(root.dir).toBe('row');
    expect(shape(root.children[0])).toBe('navigator');
  });

  it('reads the old dock layout', () => {
    layout.apply({
      version: 1,
      toolbar: 'left',
      locked: false,
      docks: {
        left: { size: 220, slots: [{ weight: 1, stacks: [{ tabs: ['history'], active: 0, collapsed: false, weight: 1 }] }] },
        right: { size: 392, slots: [{ weight: 1, stacks: [{ tabs: ['color'], active: 0, collapsed: false, weight: 1 }] }] },
        bottom: { size: 196, slots: [{ weight: 1, stacks: [{ tabs: ['layers'], active: 0, collapsed: false, weight: 1 }] }] }
      }
    });
    expect(shape(layout.l.root)).toEqual({ row: ['history', { col: ['canvas', 'layers'] }, 'color'] });
  });
});
