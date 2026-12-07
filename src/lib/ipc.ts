// Calls into the Rust core. In a plain browser (npm run dev without Tauri) the calls fall back to
// in-memory or localStorage stand-ins so the UI can still be worked on and tested.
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
export type PaletteRow = { id: string; name: string; favorite: boolean; colors: number[] };
export type NamedJson = { id: string; name: string; json: string };
export type JsonKind = 'layouts' | 'themes' | 'export_presets';
export type RecentRow = { path: string; name: string; width: number; height: number; mode: string; thumb: string | null; openedAt: number };
export type RecoveryRow = { id: string; path: string; modifiedMs: number };
export type FileFilter = { name: string; extensions: string[] };
export type PickedFile = { path: string; name: string; bytes: Uint8Array };

export const isTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// ---------- browser stand-ins ----------
const LS = 'bbpaint.';
function lsGet<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(LS + key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function lsSet(key: string, v: unknown): void {
  try {
    localStorage.setItem(LS + key, JSON.stringify(v));
  } catch {
    /* storage full: the browser build is only for development */
  }
}
const browserFiles = new Map<string, Uint8Array>();

const b64url = (s: string): string => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const toB64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ---------- app ----------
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
  return lsGet<Settings>('settings', { theme: 'dark', uiScale: 1, autosaveMinutes: 3, confirmOnExit: true, startScreen: 'home', wheel: 'zoom' });
}

export async function settingsSet(patch: Settings): Promise<Settings> {
  if (isTauri()) return invoke<Settings>('settings_set', { patch });
  const merged = deepMerge(await settingsGet(), patch);
  lsSet('settings', merged);
  return merged;
}

function deepMerge(base: Settings, patch: Settings): Settings {
  const out: Settings = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    const b = out[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && b && typeof b === 'object' && !Array.isArray(b) ? deepMerge(b as Settings, v as Settings) : v;
  }
  return out;
}

export async function userIcons(): Promise<UserIcon[]> {
  if (isTauri()) return invoke<UserIcon[]>('user_icons');
  return [];
}

// ---------- files ----------
export async function readFile(path: string): Promise<Uint8Array> {
  if (isTauri()) {
    // raw bytes normally; a list or an index-keyed object when the window uses its message channel
    const r = await invoke<unknown>('file_read', { path });
    if (r instanceof ArrayBuffer) return new Uint8Array(r);
    if (ArrayBuffer.isView(r)) return new Uint8Array(r.buffer, r.byteOffset, r.byteLength);
    if (Array.isArray(r)) return Uint8Array.from(r as number[]);
    if (r && typeof r === 'object') return Uint8Array.from(Object.values(r as Record<string, number>));
    return new Uint8Array(0);
  }
  const b = browserFiles.get(path);
  if (!b) throw new Error('not found');
  return b;
}

/**
 * Bytes go to the app on the raw channel. Some PCs (security software, WebView settings) make the
 * window fall back to its message channel, where raw bytes and headers do not arrive: then the
 * same data goes as base64 text, and from then on always that way.
 */
let rawBroken = false;
const rawFailed = (e: unknown) => /expected raw body|missing x-|bad body|bad byte/.test(String(e));
async function sendBytes(raw: () => Promise<unknown>, b64: () => Promise<unknown>): Promise<void> {
  if (!rawBroken) {
    try {
      await raw();
      return;
    } catch (e) {
      if (!rawFailed(e)) throw e;
      rawBroken = true;
    }
  }
  await b64();
}

export async function writeFile(path: string, bytes: Uint8Array): Promise<void> {
  if (isTauri()) {
    await sendBytes(
      () => invoke('file_write', bytes, { headers: { 'x-path': b64url(path) } }),
      () => invoke('file_write_b64', { path, data: toB64(bytes) })
    );
    return;
  }
  browserFiles.set(path, bytes);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart]));
  a.download = fileName(path);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function fileExists(path: string): Promise<boolean> {
  if (isTauri()) return (await invoke<{ exists: boolean }>('file_stat', { path })).exists;
  return browserFiles.has(path);
}

export const fileName = (path: string): string => path.replace(/^browser:/, '').split(/[\\/]/).pop() ?? path;
export const stripExt = (name: string): string => name.replace(/\.[^.]+$/, '');

/** Shows the system open dialog and returns the path only (large files such as videos). */
export async function pickPath(title: string, filters: FileFilter[]): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({ title, multiple: false, directory: false, filters });
  return typeof path === 'string' ? path : null;
}

/** Shows the system open dialog and reads the chosen file. */
export async function pickFile(title: string, filters: FileFilter[]): Promise<PickedFile | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ title, multiple: false, directory: false, filters });
    if (!path || Array.isArray(path)) return null;
    return { path, name: fileName(path), bytes: await readFile(path) };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = filters.flatMap((f) => f.extensions.map((e) => '.' + e)).join(',');
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const bytes = new Uint8Array(await f.arrayBuffer());
      const path = 'browser:' + f.name;
      browserFiles.set(path, bytes);
      resolve({ path, name: f.name, bytes });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function pickFolder(title: string): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const p = await open({ title, directory: true, multiple: false });
  return typeof p === 'string' ? p : null;
}

/** Shows the system save dialog. Returns the chosen path. */
export async function pickSavePath(title: string, defaultName: string, filters: FileFilter[], defaultDir?: string): Promise<string | null> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const sep = defaultDir?.includes('\\') ? '\\' : '/';
    return save({ title, defaultPath: defaultDir ? defaultDir.replace(/[\\/]$/, '') + sep + defaultName : defaultName, filters });
  }
  return 'browser:' + defaultName;
}

export const dirOf = (path: string): string => {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return i > 0 ? path.slice(0, i) : '';
};

// ---------- library ----------
export async function paletteList(): Promise<PaletteRow[]> {
  if (isTauri()) return invoke<PaletteRow[]>('palette_list');
  return lsGet<PaletteRow[]>('palettes', []);
}
export async function paletteSave(palette: PaletteRow): Promise<void> {
  if (isTauri()) return invoke('palette_save', { palette });
  const list = lsGet<PaletteRow[]>('palettes', []).filter((p) => p.id !== palette.id);
  list.push(palette);
  lsSet('palettes', list);
}
export async function paletteDelete(id: string): Promise<void> {
  if (isTauri()) return invoke('palette_delete', { id });
  lsSet('palettes', lsGet<PaletteRow[]>('palettes', []).filter((p) => p.id !== id));
}

export async function jsonList(kind: JsonKind): Promise<NamedJson[]> {
  if (isTauri()) return invoke<NamedJson[]>('json_list', { kind });
  return lsGet<NamedJson[]>(kind, []);
}
export async function jsonSave(kind: JsonKind, item: NamedJson): Promise<void> {
  if (isTauri()) return invoke('json_save', { kind, item });
  const list = lsGet<NamedJson[]>(kind, []).filter((p) => p.id !== item.id);
  list.push(item);
  lsSet(kind, list);
}
export async function jsonDelete(kind: JsonKind, id: string): Promise<void> {
  if (isTauri()) return invoke('json_delete', { kind, id });
  lsSet(kind, lsGet<NamedJson[]>(kind, []).filter((p) => p.id !== id));
}

export async function recentList(): Promise<RecentRow[]> {
  if (isTauri()) return invoke<RecentRow[]>('recent_list');
  return lsGet<RecentRow[]>('recent', []);
}
export async function recentAdd(item: Omit<RecentRow, 'openedAt'>): Promise<void> {
  if (isTauri()) return invoke('recent_add', { item: { ...item, openedAt: 0 } });
  const list = lsGet<RecentRow[]>('recent', []).filter((r) => r.path !== item.path);
  list.unshift({ ...item, openedAt: Date.now() });
  lsSet('recent', list.slice(0, 24));
}
export async function recentRemove(path: string): Promise<void> {
  if (isTauri()) return invoke('recent_remove', { path });
  lsSet('recent', lsGet<RecentRow[]>('recent', []).filter((r) => r.path !== path));
}

// ---------- recovery ----------
export async function recoveryWrite(id: string, bytes: Uint8Array): Promise<void> {
  if (isTauri()) {
    await sendBytes(
      () => invoke('recovery_write', bytes, { headers: { 'x-id': id } }),
      () => invoke('recovery_write_b64', { id, data: toB64(bytes) })
    );
    return;
  }
  const list = lsGet<Record<string, { t: number; b: string }>>('recovery', {});
  list[id] = { t: Date.now(), b: toB64(bytes) };
  lsSet('recovery', list);
}
export async function recoveryList(): Promise<RecoveryRow[]> {
  if (isTauri()) return invoke<RecoveryRow[]>('recovery_list');
  const list = lsGet<Record<string, { t: number; b: string }>>('recovery', {});
  return Object.entries(list).map(([id, v]) => {
    browserFiles.set('recovery:' + id, fromB64(v.b));
    return { id, path: 'recovery:' + id, modifiedMs: v.t };
  });
}
export async function recoveryDelete(id: string): Promise<void> {
  if (isTauri()) return invoke('recovery_delete', { id });
  const list = lsGet<Record<string, unknown>>('recovery', {});
  delete list[id];
  lsSet('recovery', list);
}

export async function fontList(): Promise<string[]> {
  if (isTauri()) return invoke<string[]>('font_list');
  return [];
}

// ---------- backups ----------
export type BackupRow = { path: string; savedMs: number; size: number };
const browserBackups = new Map<string, BackupRow[]>();

/** Copies the file that is about to be overwritten into the backup folder (keeps the newest `keep`). */
export async function backupBeforeSave(path: string, keep: number): Promise<boolean> {
  if (isTauri()) return invoke<boolean>('backup_before_save', { path, keep });
  const old = browserFiles.get(path);
  if (!old) return false;
  const p = `backup:${path}:${Date.now()}`;
  browserFiles.set(p, old);
  const list = [{ path: p, savedMs: Date.now(), size: old.length }, ...(browserBackups.get(path) ?? [])].slice(0, keep);
  browserBackups.set(path, list);
  return true;
}

export async function backupList(path: string): Promise<BackupRow[]> {
  if (isTauri()) return invoke<BackupRow[]>('backup_list', { path });
  return browserBackups.get(path) ?? [];
}

export async function dataDirMove(target: string): Promise<void> {
  if (isTauri()) return invoke('data_dir_move', { target });
}

// ---------- window ----------
export async function setWindowTitle(title: string): Promise<void> {
  document.title = title;
  if (!isTauri()) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().setTitle(title);
}

/** Calls `handler` when the user tries to close the window; the handler decides. */
export async function onCloseRequested(handler: () => Promise<boolean>): Promise<void> {
  if (!isTauri()) {
    window.addEventListener('beforeunload', (e) => {
      // In the browser we can only ask the generic question.
      void handler;
      if ((window as unknown as { __bbDirty?: boolean }).__bbDirty) e.preventDefault();
    });
    return;
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const w = getCurrentWindow();
  await w.onCloseRequested(async (e) => {
    e.preventDefault();
    if (await handler()) await w.destroy();
  });
}

export async function quitApp(): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().destroy();
}

/** Files dropped on the window (paths in Tauri, File objects in the browser). */
export async function onFileDrop(handler: (files: PickedFile[]) => void, hover: (on: boolean) => void): Promise<void> {
  if (isTauri()) {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    await getCurrentWebview().onDragDropEvent(async (ev) => {
      const p = ev.payload;
      if (p.type === 'enter' || p.type === 'over') hover(true);
      else if (p.type === 'leave') hover(false);
      else if (p.type === 'drop') {
        hover(false);
        const files: PickedFile[] = [];
        for (const path of p.paths) {
          try {
            files.push({ path, name: fileName(path), bytes: await readFile(path) });
          } catch {
            /* folders and unreadable files are skipped */
          }
        }
        handler(files);
      }
    });
    return;
  }
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      hover(true);
    }
  });
  window.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) hover(false);
  });
  window.addEventListener('drop', async (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    hover(false);
    const files: PickedFile[] = [];
    for (const f of Array.from(e.dataTransfer.files)) {
      const path = 'browser:' + f.name;
      const bytes = new Uint8Array(await f.arrayBuffer());
      browserFiles.set(path, bytes);
      files.push({ path, name: f.name, bytes });
    }
    handler(files);
  });
}

// ---------- video (FFmpeg on the user's machine) ----------
export async function videoStatus(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>('video_status');
}
export async function videoWorkDir(): Promise<string> {
  return invoke<string>('video_work_dir');
}
export async function videoEncode(dir: string, out: string): Promise<void> {
  return invoke('video_encode', { dir, out });
}
export async function videoDecode(path: string, fps: number, maxFrames: number): Promise<string> {
  return invoke<string>('video_decode', { path, fps, maxFrames });
}
/** <home>/bbpaint: a folder Windows folder protection does not block. Empty outside the app. */
export async function workFolder(): Promise<string> {
  if (!isTauri()) return '';
  return invoke<string>('work_folder').catch(() => '');
}
/** Shows the file (or folder) in Explorer. */
export async function revealPath(path: string): Promise<void> {
  if (isTauri()) await invoke('reveal_path', { path }).catch(() => {});
}
export async function dirRemove(path: string): Promise<void> {
  if (isTauri()) await invoke('dir_remove', { path }).catch(() => {});
}

/** Fonts installed on the PC (family for CSS, label to show). */
export async function systemFonts(): Promise<{ family: string; label: string }[]> {
  if (!isTauri()) return [];
  return invoke<{ family: string; label: string }[]>('system_fonts');
}

/** Colour of the screen pixel under the mouse (Windows app only; null elsewhere). */
export async function screenPixel(): Promise<[number, number, number] | null> {
  if (!isTauri()) return null;
  return invoke<[number, number, number] | null>('screen_pixel').catch(() => null);
}

/** The picture the app was started with (double-clicking a .bbp file), once; null otherwise. */
export async function launchFile(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>('launch_file').catch(() => null);
}

/** Files opened while the app is already running (double-clicking another .bbp). */
export async function onOpenFile(h: (path: string) => void): Promise<void> {
  if (!isTauri()) return;
  const { listen } = await import('@tauri-apps/api/event');
  await listen<string>('open-file', (e) => h(e.payload));
}
