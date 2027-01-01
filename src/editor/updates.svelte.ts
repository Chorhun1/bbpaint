// In-app updates: look for a newer release on GitHub, ask, download, install, start again.
// The Rust side (src-tauri/src/updater.rs) does the network work and runs the installer.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isTauri } from '../lib/ipc';
import { editor as ed } from './state.svelte';
import { settings } from './settings.svelte';

export type UpdateInfo = { version: string; current: string; notes: string; url: string; name: string; size: number; sha256: string };

class Updates {
  /** the newer version found: the update button shows in the menu bar while set */
  found = $state<UpdateInfo | null>(null);
  /** the update window (what changed, Update now) is open */
  open = $state(false);
  checking = $state(false);
  /** download progress 0..1, or null when not downloading */
  progress = $state<number | null>(null);
  error = $state('');
}
export const updates = new Updates();

/** Release text (markdown from CI) as the patch-notes format: sections split by an empty line. */
export function notesFromRelease(md: string): string {
  return md
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => l.trim() !== '---')
    .map((l) => l.replace(/^#{1,6}\s*/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Looks for a newer version. `manual`: from the Help menu, so "up to date" and errors are told. */
export async function checkForUpdate(manual = false): Promise<void> {
  if (!isTauri() || updates.checking) return;
  updates.checking = true;
  try {
    const u = await invoke<UpdateInfo | null>('update_check');
    if (u) {
      updates.error = '';
      updates.progress = null;
      updates.found = u;
      // at startup only the button appears; from the Help menu the window opens at once
      if (manual) updates.open = true;
    } else if (manual) ed.toast('update.upToDate');
  } catch {
    if (manual) ed.toast('update.checkFailed');
  } finally {
    updates.checking = false;
  }
}

/** Startup check, a little after the window is up so it never slows the start. */
export function scheduleUpdateCheck(): void {
  if (!isTauri() || !settings.v.updateCheck) return;
  setTimeout(() => void checkForUpdate(false), 6000);
}

/** Saves or asks about open work (like quitting), then downloads and installs. The app closes. */
export async function installUpdate(): Promise<void> {
  const u = updates.found;
  if (!u || updates.progress !== null) return;
  const { confirmQuit } = await import('./fileOps');
  if (!(await confirmQuit())) return;
  updates.error = '';
  updates.open = false;
  updates.progress = 0;
  const off = await listen<{ done: number; total: number }>('update-progress', (e) => {
    const total = e.payload.total || u.size;
    if (total > 0) updates.progress = Math.min(1, e.payload.done / total);
  });
  try {
    await invoke('update_install', { url: u.url, sha256: u.sha256, name: u.name });
  } catch {
    updates.progress = null;
    updates.error = 'update.failed';
    updates.open = true;
  } finally {
    off();
  }
}
