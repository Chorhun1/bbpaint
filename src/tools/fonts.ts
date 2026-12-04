// Fonts for the text tool (SPEC 4.13): the bundled Galmuri pixel fonts (OFL 1.1), fonts from the
// data folder, and system fonts.
import g7 from '../assets/fonts/Galmuri7.woff2?url';
import g9 from '../assets/fonts/Galmuri9.woff2?url';
import g11 from '../assets/fonts/Galmuri11.woff2?url';
import g11b from '../assets/fonts/Galmuri11-Bold.woff2?url';
import g14 from '../assets/fonts/Galmuri14.woff2?url';
import gm11 from '../assets/fonts/GalmuriMono11.woff2?url';
import { fileName, fontList, readFile } from '../lib/ipc';

export type FontEntry = { family: string; source: 'builtin' | 'user' | 'system'; pixel: boolean; size?: number };

const BUILTIN: [string, string, number, string?][] = [
  ['Galmuri7', g7, 8],
  ['Galmuri9', g9, 10],
  ['Galmuri11', g11, 12],
  ['Galmuri11', g11b, 12, 'bold'],
  ['Galmuri14', g14, 15],
  ['GalmuriMono11', gm11, 12]
];

const SYSTEM = ['Malgun Gothic', 'Gulim', 'Dotum', 'Batang', 'Gungsuh', 'Segoe UI', 'Arial', 'Tahoma', 'Verdana', 'Consolas', 'Courier New', 'Times New Roman'];
const PIXEL_HINT = /pixel|bit|dot|galmuri|dunggeun|neodgm|mona|px/i;

let loaded: Promise<FontEntry[]> | null = null;

/** Loads the bundled and user fonts once; returns every font the text tool can use. */
export function loadFonts(): Promise<FontEntry[]> {
  loaded ??= (async () => {
    const out: FontEntry[] = [];
    for (const [family, url, size, weight] of BUILTIN) {
      try {
        const f = new FontFace(family, `url(${url})`, { weight: weight ?? 'normal' });
        document.fonts.add(await f.load());
        if (!weight) out.push({ family, source: 'builtin', pixel: true, size });
      } catch (e) {
        console.error(e);
      }
    }
    for (const path of await fontList().catch(() => [])) {
      try {
        const family = fileName(path).replace(/\.[^.]+$/, '');
        const bytes = await readFile(path);
        const f = new FontFace(family, bytes as unknown as ArrayBuffer);
        document.fonts.add(await f.load());
        out.push({ family, source: 'user', pixel: PIXEL_HINT.test(family) });
      } catch (e) {
        console.error(e);
      }
    }
    let system = SYSTEM;
    try {
      // Chromium can list installed fonts (asks for permission once); fall back to a short list
      const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
      if (q) {
        const fams = [...new Set((await q()).map((f) => f.family))];
        if (fams.length) system = fams;
      }
    } catch {
      /* permission refused */
    }
    for (const family of system) if (!out.some((f) => f.family === family)) out.push({ family, source: 'system', pixel: PIXEL_HINT.test(family) });
    return out;
  })();
  return loaded;
}
