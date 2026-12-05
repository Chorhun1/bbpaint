// Fonts for the text tool (SPEC 4.13): the bundled Galmuri pixel fonts (OFL 1.1), fonts from the
// data folder, and system fonts.
import g7 from '../assets/fonts/Galmuri7.woff2?url';
import g9 from '../assets/fonts/Galmuri9.woff2?url';
import g11 from '../assets/fonts/Galmuri11.woff2?url';
import g11b from '../assets/fonts/Galmuri11-Bold.woff2?url';
import g14 from '../assets/fonts/Galmuri14.woff2?url';
import gm11 from '../assets/fonts/GalmuriMono11.woff2?url';
import { fileName, fontList, isTauri, readFile, systemFonts } from '../lib/ipc';

export type FontEntry = { family: string; label?: string; source: 'builtin' | 'user' | 'system'; pixel: boolean; size?: number };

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

let builtin: Promise<FontEntry[]> | null = null;
let loaded: Promise<FontEntry[]> | null = null;

/** The bundled pixel fonts (fast: shown first while the PC's fonts are still being read). */
export function loadBuiltinFonts(): Promise<FontEntry[]> {
  builtin ??= (async () => {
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
    return out;
  })();
  return builtin;
}

/** Every font the text tool can use: bundled, the data folder's fonts, then the PC's fonts.
 *  The PC's fonts are read from the font folders by the app (no browser permission prompt). */
export function loadFonts(): Promise<FontEntry[]> {
  loaded ??= (async () => {
    const out: FontEntry[] = [...(await loadBuiltinFonts())];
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
    let system: { family: string; label: string }[] = SYSTEM.map((family) => ({ family, label: family }));
    if (isTauri()) {
      const found = await systemFonts().catch(() => []);
      if (found.length) system = found;
    }
    for (const f of system)
      if (!out.some((x) => x.family === f.family)) out.push({ family: f.family, label: f.label !== f.family ? f.label : undefined, source: 'system', pixel: PIXEL_HINT.test(f.family) || PIXEL_HINT.test(f.label) });
    return out;
  })();
  return loaded;
}
