// Pure logic behind NumberField, kept separate so it can be unit-tested.

export type NumberRules = { min?: number; max?: number; step?: number; decimals?: number };

export type ParseResult =
  | { ok: true; value: number }
  | { ok: false; reason: 'notNumber' | 'outOfRange' };

/**
 * Accepts "12", "12.5", " 12 px", "12%", "-3", full-width digits and a comma decimal,
 * and simple arithmetic: "24/2", "24*3", "96 - 8", "(16+4)*2", "24x3", "24×3", "48÷2".
 */
export function parseNumber(text: string, rules: NumberRules = {}): ParseResult {
  const normalized = text
    .trim()
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xff10 + 48))
    .replace(/[．]/g, '.')
    .replace(/[＋]/g, '+')
    .replace(/[－−]/g, '-')
    .replace(/[＊×]/g, '*')
    .replace(/[／÷]/g, '/')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/,/g, '.')
    .replace(/(\d|\))\s*(px|ms)/gi, '$1')
    .replace(/(\d|\))\s*[%°]/g, '$1')
    .replace(/(\d|\))\s*[xX]\s*(?=[\d.(])/g, '$1*');
  const raw = evaluate(normalized);
  if (raw === null || !Number.isFinite(raw)) return { ok: false, reason: 'notNumber' };
  const value = round(raw, rules.decimals);
  if ((rules.min !== undefined && value < rules.min) || (rules.max !== undefined && value > rules.max)) {
    return { ok: false, reason: 'outOfRange' };
  }
  return { ok: true, value };
}

/** + - * / with brackets and signs; null when the text is anything else. */
function evaluate(src: string): number | null {
  const toks = src.match(/\d+\.?\d*|\.\d+|[-+*/()]|\S/g);
  if (!toks) return null;
  let i = 0;
  const num = (t: string | undefined) => t !== undefined && /^(\d+\.?\d*|\.\d+)$/.test(t);
  function factor(): number | null {
    const t = toks![i];
    if (t === '+' || t === '-') {
      i++;
      const f = factor();
      return f === null ? null : t === '-' ? -f : f;
    }
    if (t === '(') {
      i++;
      const v = sum();
      if (v === null || toks![i] !== ')') return null;
      i++;
      return v;
    }
    if (num(t)) {
      i++;
      return Number(t);
    }
    return null;
  }
  function product(): number | null {
    let v = factor();
    while (v !== null && (toks![i] === '*' || toks![i] === '/')) {
      const op = toks![i++];
      const r = factor();
      if (r === null) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function sum(): number | null {
    let v = product();
    while (v !== null && (toks![i] === '+' || toks![i] === '-')) {
      const op = toks![i++];
      const r = product();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  const v = sum();
  return i === toks.length ? v : null;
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
