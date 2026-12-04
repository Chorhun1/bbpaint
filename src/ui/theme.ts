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

export function applyTheme(theme: Theme, target: HTMLElement = document.documentElement): void {
  for (const token of COLOR_TOKENS) target.style.setProperty(cssVar(token), theme.colors[token]);
  target.style.colorScheme = theme.id === 'light' ? 'light' : 'dark';
}

export function findTheme(id: string | undefined): Theme {
  return BUILTIN_THEMES.find((t) => t.id === id) ?? BUILTIN_THEMES[0];
}
