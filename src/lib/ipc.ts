// Calls into the Rust core. In a plain browser (npm run dev without Tauri)
// the calls fall back to in-memory stand-ins so the UI can still be worked on.
import { invoke } from '@tauri-apps/api/core';

export type AppInfo = {
  version: string;
  dataDir: string;
  dbPath: string;
  dbVersion: number;
  tables: string[];
  settingsPath: string;
  iconsDir: string;
};

export type UserIcon = { id: string; kind: 'svg' | 'png'; data: string };

export type Settings = Record<string, unknown>;

export const isTauri = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const browserSettings: Settings = { theme: 'dark', uiScale: 1 };

export async function appInfo(): Promise<AppInfo> {
  if (isTauri()) return invoke<AppInfo>('app_info');
  return {
    version: '0.1.0',
    dataDir: '(browser)',
    dbPath: '(browser)',
    dbVersion: 1,
    tables: ['palettes', 'palette_colors', 'brushes', 'layouts', 'recent_files', 'export_presets', 'themes'],
    settingsPath: '(browser)',
    iconsDir: '(browser)'
  };
}

export async function settingsGet(): Promise<Settings> {
  if (isTauri()) return invoke<Settings>('settings_get');
  return { ...browserSettings };
}

export async function settingsSet(patch: Settings): Promise<Settings> {
  if (isTauri()) return invoke<Settings>('settings_set', { patch });
  Object.assign(browserSettings, patch);
  return { ...browserSettings };
}

export async function userIcons(): Promise<UserIcon[]> {
  if (isTauri()) return invoke<UserIcon[]>('user_icons');
  return [];
}
