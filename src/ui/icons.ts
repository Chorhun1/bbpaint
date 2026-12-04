// Icon registry (ARCHITECTURE 11-2). Code asks for an icon by id only.
// Lookup order: user icon in <dataDir>/icons -> built-in src/assets/icons -> placeholder.
import type { UserIcon } from '../lib/ipc';

const builtinFiles = import.meta.glob('../assets/icons/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

const builtin = new Map<string, string>();
for (const [path, svg] of Object.entries(builtinFiles)) {
  const id = path.split('/').pop()!.replace(/\.svg$/, '');
  builtin.set(id, svg);
}

export type ResolvedIcon = { kind: 'svg'; markup: string } | { kind: 'img'; src: string };

const user = new Map<string, ResolvedIcon>();

export function setUserIcons(list: UserIcon[]): void {
  user.clear();
  for (const icon of list) {
    if (icon.kind === 'svg') user.set(icon.id, { kind: 'svg', markup: prepareSvg(icon.data) });
    else user.set(icon.id, { kind: 'img', src: icon.data });
  }
}

export const builtinIconIds = (): string[] => [...builtin.keys()].sort();
export const userIconIds = (): string[] => [...user.keys()].sort();

const PLACEHOLDER =
  '<svg viewBox="0 0 12 12" fill="currentColor"><rect x="1" y="1" width="10" height="1"/><rect x="1" y="10" width="10" height="1"/><rect x="1" y="2" width="1" height="8"/><rect x="10" y="2" width="1" height="8"/></svg>';

export function resolveIcon(id: string): ResolvedIcon {
  const own = user.get(id);
  if (own) return own;
  const svg = builtin.get(id);
  return { kind: 'svg', markup: prepareSvg(svg ?? PLACEHOLDER) };
}

/**
 * Makes a drawn SVG safe to inline and lets one-colour icons follow the theme text colour.
 * Scripts, event handlers and external references are removed.
 */
export function prepareSvg(source: string): string {
  let svg = source
    .replace(/<\?xml[^>]*>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .trim();

  const colors = new Set<string>();
  for (const m of svg.matchAll(/(?:fill|stroke)\s*[:=]\s*["']?\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\)|[a-z]+)/gi)) {
    const c = m[1].toLowerCase();
    if (c !== 'none' && c !== 'currentcolor' && c !== 'transparent') colors.add(c);
  }
  if (colors.size === 1) {
    const only = [...colors][0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    svg = svg.replace(new RegExp(only, 'gi'), 'currentColor');
  }
  svg = svg.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    const cleaned = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '');
    return `<svg${cleaned} width="100%" height="100%" aria-hidden="true" focusable="false">`;
  });
  return svg;
}
