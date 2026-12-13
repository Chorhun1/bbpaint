// Screen colours (ARCHITECTURE 11-1). Components use only these CSS variables.

export const COLOR_TOKENS = [
  'bg',
  'panel',
  'panelHead',
  'border',
  'text',
  'textDim',
  'accent',
  'selection',
  'inputBg',
  'danger',
  'toolLeft',
  'toolRight'
] as const;

export type ColorToken = (typeof COLOR_TOKENS)[number];
export type Theme = { id: string; builtin: boolean; colors: Record<ColorToken, string> };

export const cssVar = (token: ColorToken): string =>
  '--ui-' + token.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

export const BUILTIN_THEMES: Theme[] = [
  {
    id: 'dark',
    builtin: true,
    colors: {
      bg: '#16151a',
      panel: '#1f1e24',
      panelHead: '#25242b',
      border: '#36343d',
      text: '#e9e8ee',
      textDim: '#9d99a6',
      accent: '#ff5c39',
      selection: 'rgba(255, 92, 57, 0.2)',
      inputBg: '#141318',
      danger: '#ff4d5e',
      toolLeft: '#2f9bff',
      toolRight: '#ff8a1f'
    }
  },
  {
    id: 'light',
    builtin: true,
    colors: {
      bg: '#efeef2',
      panel: '#fbfbfc',
      panelHead: '#f2f1f5',
      border: '#d5d2da',
      text: '#1c1a21',
      textDim: '#66626e',
      accent: '#e8482a',
      selection: 'rgba(232, 72, 42, 0.16)',
      inputBg: '#ffffff',
      danger: '#d92638',
      toolLeft: '#1f7fe0',
      toolRight: '#e06f0a'
    }
  }
];

let rev = 0;
/**
 * Goes up each time a theme is applied. The canvas (WebGL) and the small 2D previews cannot use the
 * page's CSS colours directly, so they read the colour they need once and read it again only when
 * this number changes.
 */
export const themeRev = () => rev;

/** A theme colour as [r, g, b], read once per theme (see themeRev). */
const rgbCache = new Map<string, { rev: number; rgb: [number, number, number] }>();
export function themeRgb(name: string, fallback: [number, number, number]): [number, number, number] {
  const hit = rgbCache.get(name);
  if (hit && hit.rev === rev) return hit.rgb;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = /^#?([0-9a-f]{6})$/i.exec(v);
  const n = m ? parseInt(m[1], 16) : -1;
  const rgb: [number, number, number] = n < 0 ? fallback : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(name, { rev, rgb });
  return rgb;
}

let applied = '';
export function applyTheme(theme: Theme, target: HTMLElement = document.documentElement): void {
  // settings change often (brush size, panels...): the page's colours are set again only when the
  // theme itself changed
  const sig = target === document.documentElement ? JSON.stringify(theme.colors) + theme.id : '';
  if (sig && sig === applied) return;
  if (sig) applied = sig;
  rev++;
  for (const token of COLOR_TOKENS) target.style.setProperty(cssVar(token), theme.colors[token]);
  target.style.colorScheme = theme.id === 'light' || isDarkText(theme.colors.text) ? 'light' : 'dark';
}

/** Dark text means a light screen (native scrollbars and fields follow it). */
function isDarkText(c: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 110;
}

export function findTheme(id: string | undefined): Theme {
  return BUILTIN_THEMES.find((t) => t.id === id) ?? BUILTIN_THEMES[0];
}

/** Colours actually shown: a built-in theme, or the user's own colours over the dark theme. */
export function effectiveTheme(id: string, custom: Partial<Record<ColorToken, string>>): Theme {
  if (id === 'custom') return { id: 'custom', builtin: false, colors: { ...BUILTIN_THEMES[0].colors, ...custom } };
  return findTheme(id);
}

/** Screen scale and font (SPEC 4.14). */
export function applyScale(scale: number, font: string, fontSize: number, target: HTMLElement = document.documentElement): void {
  const s = Math.max(0.75, Math.min(2, scale || 1));
  target.style.setProperty('--ui-scale', String(s));
  target.style.setProperty('--ui-font-size', `${(fontSize || 12.5) * s}px`);
  if (font.trim()) target.style.setProperty('--ui-font', `'${font.replace(/'/g, '')}', 'Pretendard', 'Malgun Gothic', 'Yu Gothic UI', 'Meiryo', system-ui, sans-serif`);
  else target.style.removeProperty('--ui-font');
}

/** Ready-made screen colours (Settings, screen colours). Applied as the user's own colours so they can be tweaked. */
export const THEME_PRESETS: { id: string; colors: Record<ColorToken, string> }[] = [
  { id: 'dark', colors: BUILTIN_THEMES[0].colors },
  { id: 'light', colors: BUILTIN_THEMES[1].colors },
  { id: 'midnight', colors: { bg: '#0f1422', panel: '#161d2f', panelHead: '#1c2439', border: '#2a3550', text: '#e4e9f5', textDim: '#8f9bb8', accent: '#4f8cff', selection: 'rgba(79, 140, 255, 0.22)', inputBg: '#0c111d', danger: '#ff5a6a', toolLeft: '#3fa8ff', toolRight: '#ff9a3c' } },
  { id: 'forest', colors: { bg: '#121a15', panel: '#18231c', panelHead: '#1e2b23', border: '#2c3d31', text: '#e3eee6', textDim: '#93a898', accent: '#5fcf7a', selection: 'rgba(95, 207, 122, 0.2)', inputBg: '#0e1511', danger: '#ff5d5d', toolLeft: '#43a6ff', toolRight: '#ffa13c' } },
  { id: 'mocha', colors: { bg: '#1b1613', panel: '#231d19', panelHead: '#2a231e', border: '#3c322b', text: '#efe6dd', textDim: '#ab9d90', accent: '#e0a060', selection: 'rgba(224, 160, 96, 0.2)', inputBg: '#16120f', danger: '#ff5f57', toolLeft: '#4aa3ff', toolRight: '#ff8a3c' } },
  { id: 'plum', colors: { bg: '#171320', panel: '#1f1a2b', panelHead: '#262034', border: '#382f4b', text: '#ece6f7', textDim: '#a198b6', accent: '#b07cff', selection: 'rgba(176, 124, 255, 0.22)', inputBg: '#120f1a', danger: '#ff5c7a', toolLeft: '#47a3ff', toolRight: '#ff9440' } },
  { id: 'ocean', colors: { bg: '#0f1a1d', panel: '#152328', panelHead: '#1a2b31', border: '#284048', text: '#e2f0f2', textDim: '#8fa9ae', accent: '#2fc4c8', selection: 'rgba(47, 196, 200, 0.2)', inputBg: '#0b1416', danger: '#ff5f5f', toolLeft: '#3f9dff', toolRight: '#ff9a35' } },
  { id: 'sunset', colors: { bg: '#1c1416', panel: '#251a1d', panelHead: '#2d2023', border: '#433035', text: '#f6e7e6', textDim: '#b39a9a', accent: '#ff7a4a', selection: 'rgba(255, 122, 74, 0.22)', inputBg: '#170f11', danger: '#ff4d6d', toolLeft: '#4aa0ff', toolRight: '#ffb23c' } },
  { id: 'graphite', colors: { bg: '#1a1a1a', panel: '#222222', panelHead: '#2a2a2a', border: '#3a3a3a', text: '#ececec', textDim: '#a0a0a0', accent: '#d0d0d0', selection: 'rgba(255, 255, 255, 0.12)', inputBg: '#151515', danger: '#ff5f5f', toolLeft: '#3d9bff', toolRight: '#ff8f2e' } },
  { id: 'paper', colors: { bg: '#e9e3d6', panel: '#f6f1e6', panelHead: '#eee7d8', border: '#cfc5b2', text: '#2b261e', textDim: '#6f6656', accent: '#c4552f', selection: 'rgba(196, 85, 47, 0.16)', inputBg: '#fffdf7', danger: '#c62f3a', toolLeft: '#1f6fd0', toolRight: '#d2690a' } },
  { id: 'contrast', colors: { bg: '#000000', panel: '#0a0a0a', panelHead: '#141414', border: '#5a5a5a', text: '#ffffff', textDim: '#cfcfcf', accent: '#ffd400', selection: 'rgba(255, 212, 0, 0.28)', inputBg: '#000000', danger: '#ff3b3b', toolLeft: '#33a1ff', toolRight: '#ff8c1a' } }
];
