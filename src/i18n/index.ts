import ko from './ko.json';
import en from './en.json';
import ja from './ja.json';
import { lang } from './lang.svelte';

type Dict = { [key: string]: string | Dict };

const dictionaries: Record<string, Dict> = { ko, en, ja };
export const LANGUAGES = [
  { id: 'ko', name: '한국어' },
  { id: 'en', name: 'English' },
  { id: 'ja', name: '日本語' }
] as const;

/**
 * The language is kept in local storage too, so it is known before any module builds its text
 * (some do at load time).
 */
const LANG_KEY = 'bb.lang';
function savedLanguage(): string {
  try {
    return localStorage.getItem(LANG_KEY) ?? 'ko';
  } catch {
    return 'ko';
  }
}
lang.id = dictionaries[savedLanguage()] ? savedLanguage() : 'ko';
lang.dict = dictionaries[lang.id];
if (typeof document !== 'undefined') document.documentElement.lang = lang.id;

export function currentLanguage(): string {
  return lang.id;
}

/** Switches the language at once (open windows follow through local storage). */
export function setLanguage(id: string, remember = true): void {
  const next = dictionaries[id] ? id : 'ko';
  if (next !== lang.id) {
    lang.id = next;
    lang.dict = dictionaries[next];
  }
  if (remember)
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      /* private mode */
    }
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

// other windows (panels taken out) follow a change made in the main window
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === LANG_KEY && e.newValue) setLanguage(e.newValue, false);
  });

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
  // a missing translation falls back to Korean
  const raw = lookup(lang.dict ?? dictionaries.ko, key) ?? lookup(dictionaries.ko, key);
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
  return lookup(lang.dict ?? dictionaries.ko, key) !== undefined;
}
