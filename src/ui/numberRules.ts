// Pure logic behind NumberField, kept separate so it can be unit-tested.

export type NumberRules = { min?: number; max?: number; step?: number; decimals?: number };

export type ParseResult =
  | { ok: true; value: number }
  | { ok: false; reason: 'notNumber' | 'outOfRange' };

/** Accepts "12", "12.5", " 12 px", "12%", "-3", full-width digits and a comma decimal. */
export function parseNumber(text: string, rules: NumberRules = {}): ParseResult {
  const normalized = text
    .trim()
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xff10 + 48))
    .replace(/[．]/g, '.')
    .replace(/,/g, '.')
    .replace(/\s*(px|%|°|ms)\s*$/i, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(normalized)) return { ok: false, reason: 'notNumber' };
  const value = round(Number(normalized), rules.decimals);
  if ((rules.min !== undefined && value < rules.min) || (rules.max !== undefined && value > rules.max)) {
    return { ok: false, reason: 'outOfRange' };
  }
  return { ok: true, value };
}

export function clamp(value: number, rules: NumberRules = {}): number {
  let v = value;
  if (rules.min !== undefined) v = Math.max(rules.min, v);
  if (rules.max !== undefined) v = Math.min(rules.max, v);
  return round(v, rules.decimals);
}

/** One arrow-key or wheel step. `big` is Shift (x10). */
export function stepValue(value: number, direction: 1 | -1, big: boolean, rules: NumberRules = {}): number {
  const step = (rules.step ?? 1) * (big ? 10 : 1);
  return clamp(value + direction * step, rules);
}

/** Dragging the label left/right: one step per `pixelsPerStep` pixels. */
export function scrubValue(start: number, deltaX: number, rules: NumberRules = {}, pixelsPerStep = scrubSpeed(rules)): number {
  const steps = Math.trunc(deltaX / pixelsPerStep);
  return clamp(start + steps * (rules.step ?? 1), rules);
}

/**
 * Pixels of mouse travel per step when dragging a value: a whole 0..100 range takes about 250 px,
 * a long range moves faster (at least half a pixel per step), a short one never needs more than 6 px.
 */
export function scrubSpeed(rules: NumberRules = {}): number {
  if (rules.min === undefined || rules.max === undefined) return 2;
  const steps = (rules.max - rules.min) / (rules.step ?? 1);
  if (!(steps > 0)) return 2;
  return Math.max(0.5, Math.min(6, 250 / steps));
}

export function format(value: number, decimals = 0): string {
  return decimals > 0 ? value.toFixed(decimals).replace(/\.?0+$/, '') : String(Math.round(value));
}

function round(v: number, decimals = 0): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}
