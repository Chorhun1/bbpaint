import { describe, expect, it } from 'vitest';
import { newer, unseenNotes, noteKey, NOTE_VERSIONS } from './patchNotes';
import ko from '../i18n/ko.json';

describe('patch notes', () => {
  it('compares versions by number', () => {
    expect(newer('0.1.10', '0.1.9')).toBe(true);
    expect(newer('0.1.1', '0.1.1')).toBe(false);
    expect(newer('0.2.0', '0.10.0')).toBe(false);
  });
  it('shows the versions after the last one seen', () => {
    expect(unseenNotes('', '0.1.1')).toEqual(['0.1.1']);
    expect(unseenNotes('0.1.0', '0.1.1')).toEqual(['0.1.1']);
    expect(unseenNotes('0.0.9', '0.1.1')).toEqual(['0.1.1', '0.1.0']);
    expect(unseenNotes('0.1.1', '0.1.2')).toEqual(['0.1.2']);
    expect(unseenNotes('0.1.1', '0.1.1')).toEqual([]);
  });
  it('every listed version has text', () => {
    for (const v of NOTE_VERSIONS) {
      const [a, b] = noteKey(v).split('.');
      expect((ko as unknown as Record<string, Record<string, string>>)[a][b]).toBeTruthy();
    }
  });
});
