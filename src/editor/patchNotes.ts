// Patch notes: what changed in each version. The text lives in i18n under notes.v<version with _>:
// sections separated by an empty line, each a title line followed by its text. After an update the notes of every version newer than the last one seen
// are shown once on the start screen, before the tutorial.
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

/** Versions with notes, newest first. Add the new version here (and its text) with every release. */
export const NOTE_VERSIONS = ['1.3.0', '1.2.10', '1.2.9', '1.2.8', '1.2.7', '1.2.6', '1.2.5', '1.2.4', '1.2.3', '1.2.2', '1.2.1', '1.2.0', '1.1.0', '1.0.0', '0.1.9', '0.1.8', '0.1.7', '0.1.6', '0.1.5', '0.1.4', '0.1.3', '0.1.2', '0.1.1', '0.1.0'];

export const noteKey = (v: string): string => `notes.v${v.replace(/\./g, '_')}`;

const parts = (v: string) => v.split('.').map((x) => parseInt(x, 10) || 0);
export function newer(a: string, b: string): boolean {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** Versions whose notes are still unseen (newest first). A fresh install sees only this version's. */
export function unseenNotes(seen: string, current = APP_VERSION): string[] {
  const upto = NOTE_VERSIONS.filter((v) => !newer(v, current));
  if (!seen) return upto.filter((v) => v === current);
  return upto.filter((v) => newer(v, seen));
}
