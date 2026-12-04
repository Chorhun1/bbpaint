import { describe, expect, it } from 'vitest';
import { clamp, format, parseNumber, scrubValue, stepValue } from './numberRules';

describe('parseNumber', () => {
  it('reads plain numbers and strips units', () => {
    expect(parseNumber('16')).toEqual({ ok: true, value: 16 });
    expect(parseNumber(' 16 px ')).toEqual({ ok: true, value: 16 });
    expect(parseNumber('75%')).toEqual({ ok: true, value: 75 });
    expect(parseNumber('90°')).toEqual({ ok: true, value: 90 });
  });
  it('reads full-width digits and comma decimals', () => {
    expect(parseNumber('１６')).toEqual({ ok: true, value: 16 });
    expect(parseNumber('12,5', { decimals: 1 })).toEqual({ ok: true, value: 12.5 });
  });
  it('rejects text and out-of-range values', () => {
    expect(parseNumber('abc')).toEqual({ ok: false, reason: 'notNumber' });
    expect(parseNumber('')).toEqual({ ok: false, reason: 'notNumber' });
    expect(parseNumber('600', { min: 1, max: 512 })).toEqual({ ok: false, reason: 'outOfRange' });
  });
  it('rounds to the allowed decimals', () => {
    expect(parseNumber('12.345', { decimals: 1 })).toEqual({ ok: true, value: 12.3 });
    expect(parseNumber('12.6')).toEqual({ ok: true, value: 13 });
  });
});

describe('stepping', () => {
  it('steps by 1, or 10 with Shift, and clamps', () => {
    expect(stepValue(5, 1, false)).toBe(6);
    expect(stepValue(5, 1, true)).toBe(15);
    expect(stepValue(5, -1, true, { min: 0 })).toBe(0);
    expect(stepValue(100, 1, false, { max: 100 })).toBe(100);
  });
  it('scrubs one step per 4 pixels', () => {
    expect(scrubValue(10, 9)).toBe(12);
    expect(scrubValue(10, -9)).toBe(8);
    expect(scrubValue(10, 400, { max: 64 })).toBe(64);
  });
  it('clamps and formats', () => {
    expect(clamp(-5, { min: 1 })).toBe(1);
    expect(format(12.5, 1)).toBe('12.5');
    expect(format(12.0, 1)).toBe('12');
    expect(format(7)).toBe('7');
  });
});
