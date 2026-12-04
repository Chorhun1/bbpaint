import ko from './ko.json';

type Dict = { [key: string]: string | Dict };

const dictionaries: Record<string, Dict> = { ko };
let current: Dict = dictionaries.ko;

export function setLanguage(lang: string): void {
  current = dictionaries[lang] ?? dictionaries.ko;
}

function lookup(dict: Dict, key: string): string | undefined {
  let node: string | Dict | undefined = dict;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * Every visible string goes through t(). Missing keys return the key itself
 * so they are easy to spot on screen, and are reported once in the console.
 */
const reported = new Set<string>();
export function t(key: string, params?: Record<string, string | number>): string {
  const raw = lookup(current, key);
  if (raw === undefined) {
    if (!reported.has(key)) {
      reported.add(key);
      console.warn(`[i18n] missing key: ${key}`);
    }
    return key;
  }
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m
  );
}

export function hasKey(key: string): boolean {
  return lookup(current, key) !== undefined;
}
