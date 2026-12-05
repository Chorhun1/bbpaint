// Files (SPEC 4.12): open, save, export, recent files, recovery, close and quit questions, clipboard.
import { t } from '../i18n';
import {
  dirOf,
  fileName,
  pickFile,
  pickSavePath,
  quitApp,
  readFile,
  recentAdd,
  recentList,
  recentRemove,
  recoveryDelete,
  recoveryList,
  recoveryWrite,
  setWindowTitle,
  stripExt,
  writeFile,
  fileExists,
  pickPath,
  backupBeforeSave,
  backupList,
  isTauri,
  workFolder,
  revealPath,
  type BackupRow,
  type PickedFile,
  type RecoveryRow
} from '../lib/ipc';
import { BbpError, docFromImage, readBbp, thumbnail, writeBbp } from '../io/bbp';
import { decodeGif, isGif } from '../io/gif';
import { ImportError, readAseprite, readPxo } from '../io/importers';
import { writeAseprite } from '../io/asepriteWrite';
import { decodeImage, encodePng, pngDataUrl, type Image } from '../io/png';
import { cropImage, opaqueBounds } from '../model/pixels';
import { scaleInt } from '../model/resample';
import { colorsFromImage, parsePalette, rgbaToU32 } from '../io/paletteFiles';
import { editor as ed, type DocTab, type ExportCfg, type ExportFormat } from './state.svelte';
import { encodeApng, encodeGif, type AnimFrame } from '../io/gif';
import { settings } from './settings.svelte';
import { palettes } from './palette.svelte';
import { ui } from './ui.svelte';

const PROJECT_FILTER = { name: t('files.projectType'), extensions: ['bbp'] };
const ASE_FILTER = { name: t('files.asepriteType'), extensions: ['aseprite', 'ase'] };
const SAVE_EXT = ['bbp', 'aseprite', 'ase'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];
const PALETTE_EXT = ['gpl', 'pal', 'hex'];
const OTHER_PROJECT_EXT = ['aseprite', 'ase', 'pxo'];
export const VIDEO_EXT = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'];

const ext = (name: string) => name.toLowerCase().split('.').pop() ?? '';

function failed(e: unknown, key = 'files.readFailed') {
  console.error(e);
  const w = writeProblem(e);
  if (w && key === 'files.writeFailed') return void ed.toast(`files.write_${w.code}`, { name: fileName(w.path), folder: dirOf(w.path) || w.path, why: w.why });
  if (key === 'files.writeFailed' && !(e instanceof BbpError || e instanceof ImportError)) {
    // unknown reason: show what the system said, so it can be looked into
    const msg = e instanceof Error ? e.message : String(e);
    return void ed.toast('files.writeFailedWhy', { why: msg.slice(0, 160) });
  }
  ed.toast(e instanceof BbpError || e instanceof ImportError ? e.message : key);
}

/** The reason a write failed, as the app's file writer reports it ("code|path|message"). */
function writeProblem(e: unknown): { code: string; path: string; why: string } | null {
  const m = /^(busy|nospace|blocked|denied|notfound|relative|other)\|([^|]*)\|(.*)$/s.exec(String(e));
  return m ? { code: m[1], path: m[2], why: m[3].slice(0, 160) } : null;
}

/** Reasons where picking another folder fixes it. */
const tryElsewhere = (e: unknown) => ['denied', 'blocked', 'notfound', 'relative'].includes(writeProblem(e)?.code ?? '');

/**
 * Windows protection (or a missing folder) refused the file: put it in the app's own folder
 * (<home>/bbpaint) under the same name, so saving just works, and say where it went.
 */
async function writeRedirected(path: string, bytes: Uint8Array): Promise<string | null> {
  const dir = await workFolder();
  if (!dir) return null;
  const target = `${dir}\\${fileName(path)}`;
  await writeFile(target, bytes);
  ed.toast('files.redirected', { name: fileName(path), folder: dir }, { label: t('files.openFolder'), run: () => void revealPath(target) });
  return target;
}

const isAbsolute = (p: string) => /^[a-zA-Z]:[\\/]|^[\\/]/.test(p);

// ---------- open ----------
export async function openDialog(): Promise<void> {
  const f = await pickFile(t('files.openTitle'), [
    { name: t('files.openableType'), extensions: ['bbp', ...OTHER_PROJECT_EXT, ...IMAGE_EXT] },
    PROJECT_FILTER,
    { name: t('files.otherProjectType'), extensions: OTHER_PROJECT_EXT },
    { name: t('files.imageType'), extensions: IMAGE_EXT }
  ]);
  if (f) await openPicked(f);
}

export async function openPicked(f: PickedFile): Promise<void> {
  const already = ed.tabs.findIndex((tab) => tab.path === f.path);
  if (already >= 0 && ext(f.name) === 'bbp') {
    ed.switchTab(already);
    return;
  }
  try {
    const e = ext(f.name);
    if (e === 'bbp') {
      const { doc } = readBbp(f.bytes);
      if (!doc.name) doc.name = stripExt(f.name);
      const tab = ed.openTab(doc, f.path);
      tab.savedId = tab.history.topId;
      await remember(tab);
    } else if (PALETTE_EXT.includes(e)) {
      const p = parsePalette(new TextDecoder().decode(f.bytes), f.name);
      if (!p.colors.length) return ed.toast('palette.noColorsInFile');
      await palettes.create(p.name, p.colors.map(rgbaToU32));
      ed.toast('palette.imported', { name: p.name, n: p.colors.length });
      return;
    } else if (OTHER_PROJECT_EXT.includes(e)) {
      const doc = e === 'pxo' ? readPxo(f.bytes, stripExt(f.name)) : readAseprite(f.bytes, stripExt(f.name));
      // an Aseprite file saves back to itself (Ctrl+S); Pixelorama files are saved as new projects
      const tab = ed.openTab(doc, e === 'pxo' ? null : f.path);
      if (e !== 'pxo') tab.savedId = tab.history.topId;
      ed.toast('files.importedProject', { name: f.name });
    } else if (e === 'gif' && isGif(f.bytes)) {
      const frames = decodeGif(f.bytes);
      if (!frames.length) throw new Error('empty gif');
      if (frames.length === 1) {
        ed.openTab(docFromImage(frames[0].img, stripExt(f.name), t('layers.defaultName', { n: 1 })), null);
      } else ed.openFrames(stripExt(f.name), frames);
      ed.tab.savedId = ed.tab.history.topId;
    } else {
      const img = await decodeImage(f.bytes, f.name);
      const doc = docFromImage(img, stripExt(f.name), t('layers.defaultName', { n: 1 }));
      const tab = ed.openTab(doc, null);
      tab.exportCfg = { path: f.path, scale: 1, trim: false };
      tab.savedId = tab.history.topId;
      await recentAdd({ path: f.path, name: f.name, width: img.width, height: img.height, mode: 'image', thumb: pngDataUrl(thumbnail(doc, 64)) });
    }
    settings.set({ lastFolder: dirOf(f.path) });
  } catch (e) {
    failed(e);
  }
}

export async function openPath(path: string): Promise<void> {
  if (VIDEO_EXT.includes(ext(path))) {
    const { importVideo } = await import('./video');
    await importVideo(path, stripExt(fileName(path)));
    return;
  }
  try {
    const bytes = await readFile(path);
    await openPicked({ path, name: fileName(path), bytes });
  } catch (e) {
    console.error(e);
    const r = await ui.question(t('files.missingTitle'), t('files.missingMessage', { name: fileName(path) }), [
      { id: 'remove', label: t('files.removeFromRecent'), kind: 'primary' },
      { id: 'cancel', label: t('common.cancel') }
    ]);
    if (r === 'remove') await recentRemove(path);
  }
}

async function remember(tab: DocTab): Promise<void> {
  if (!tab.path) return;
  const d = tab.doc;
  try {
    await recentAdd({ path: tab.path, name: fileName(tab.path), width: d.width, height: d.height, mode: d.mode, thumb: pngDataUrl(thumbnail(d, 64)) });
  } catch (e) {
    console.error(e);
  }
}

// ---------- import as animation ----------
/** File > Import: GIF, video, numbered PNGs (name_001.png, name_002.png ...) or a sprite sheet. */
export async function importAnimation(kind: 'gif' | 'video' | 'sequence' | 'sheet'): Promise<void> {
  if (kind === 'video') {
    const p = await pickPath(t('files.importTitle'), [{ name: t('video.label'), extensions: VIDEO_EXT }]);
    if (!p) return;
    const { importVideo } = await import('./video');
    await importVideo(p, stripExt(fileName(p)));
    return;
  }
  if (kind === 'gif') {
    const f = await pickFile(t('files.importTitle'), [{ name: 'GIF', extensions: ['gif'] }]);
    if (f) await openPicked(f);
    return;
  }
  const f = await pickFile(t('files.importTitle'), [{ name: t('files.imageType'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]);
  if (!f) return;
  try {
    if (kind === 'sheet') {
      ed.sheetImport = { name: stripExt(f.name), img: await decodeImage(f.bytes, f.name) };
      ed.dialog = 'sheetImport';
      return;
    }
    const m = /^(.*?)(\d+)(\.[^.]+)$/.exec(f.path);
    if (!m) return ed.toast('files.notSequence');
    const [, head, num, tail] = m;
    const imgs: { img: Image; delayMs: number }[] = [];
    for (let n = Number(num); imgs.length < 2000; n++) {
      const p = `${head}${String(n).padStart(num.length, '0')}${tail}`;
      if (n !== Number(num) && !(await fileExists(p))) break;
      const bytes = n === Number(num) ? f.bytes : await readFile(p);
      const img = await decodeImage(bytes, p);
      if (imgs.length && (img.width !== imgs[0].img.width || img.height !== imgs[0].img.height)) break;
      imgs.push({ img, delayMs: 100 });
    }
    ed.openFrames(stripExt(fileName(head)).replace(/[_\-\s]+$/, '') || stripExt(f.name), imgs);
    ed.toast('files.sequenceOpened', { n: imgs.length });
  } catch (e) {
    failed(e);
  }
}

/** Cuts a sprite sheet into frames: a grid of `cols` x `rows` cells. */
export function sliceSheet(img: Image, cols: number, rows: number, count: number, delayMs: number): { img: Image; delayMs: number }[] {
  const fw = Math.floor(img.width / cols), fh = Math.floor(img.height / rows);
  const out: { img: Image; delayMs: number }[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (out.length >= count) break;
      const cell = cropImage(img, { x: c * fw, y: r * fh, w: fw, h: fh });
      out.push({ img: cell, delayMs });
    }
  return out;
}

// ---------- save ----------
/** Ctrl+S (or Ctrl+Shift+S with `as`). Returns false when the user cancelled or writing failed. */
export async function save(tab: DocTab = ed.tab, as = false, quiet = false): Promise<boolean> {
  if (!ed.tabs.includes(tab)) return false;
  let path = tab.path;
  let redirected = false;
  if (!path || as || !SAVE_EXT.includes(ext(path))) {
    path = await pickSavePath(t('files.saveTitle'), `${safeName(tab.doc.name)}.bbp`, [PROJECT_FILTER, ASE_FILTER], settings.v.lastFolder || (tab.path ? dirOf(tab.path) : '') || (await workFolder()));
    if (!path) return false;
    if (!SAVE_EXT.includes(ext(path))) path += '.bbp';
  }
  try {
    const encode = (p: string): Uint8Array => {
      if (ext(p) === 'bbp') return writeBbp(tab.doc);
      // Aseprite file: what it cannot hold is baked in or left out
      const r = writeAseprite(tab.doc, palettes.colors().map((c) => [c[0], c[1], c[2], c[3]]));
      if (r.lost.adjust || r.lost.masks || r.lost.clip) ed.toast('files.aseLost');
      return r.bytes;
    };
    const bytes = encode(path);
    // keep the version that is about to be replaced
    if (settings.v.backupOnSave) await backupBeforeSave(path, Math.max(1, settings.v.backupKeep)).catch((e) => console.error(e));
    try {
      await writeFile(path, bytes);
    } catch (e) {
      if (!tryElsewhere(e)) throw e;
      const moved = await writeRedirected(path, bytes);
      if (!moved) throw e;
      path = moved;
      quiet = true; // the redirect message is the one to show
      redirected = true;
    }
  } catch (e) {
    failed(e, 'files.writeFailed');
    return false;
  }
  tab.path = path;
  tab.savedId = tab.history.topId;
  ed.histRev++;
  settings.set({ lastFolder: dirOf(path) });
  await recoveryDelete(tab.doc.id).catch(() => undefined);
  if (tab.recoveredFrom) await recoveryDelete(tab.recoveredFrom).catch(() => undefined);
  await remember(tab);
  if (redirected) return true;
  if (!quiet) ed.toast('files.saved', { name: fileName(path) });
  else ed.toast('files.autoSaved', { name: fileName(path) });
  return true;
}

const safeName = (name: string) => (name || t('doc.untitled')).replace(/[\\/:*?"<>|]/g, '_');

// ---------- export ----------
/** Ctrl+E: repeats the last export of this project; the first time (or with `as`) opens the export dialog. */
export async function quickExport(as = false): Promise<void> {
  const tab = ed.tab;
  if (!as && tab.exportCfg) {
    await doExport(tab.exportCfg);
    return;
  }
  ed.dialog = 'export';
}

export function exportImage(cfg: Pick<ExportCfg, 'scale' | 'trim'>): Image {
  let img = ed.composite();
  if (cfg.trim) {
    const b = opaqueBounds(img);
    if (b) img = cropImage(img, b);
  }
  return scaleInt(img, Math.max(1, Math.min(20, Math.round(cfg.scale))));
}

/** Frame indexes an export covers. */
export function exportFrames(range = 'all'): number[] {
  const d = ed.doc;
  const all = d.frames.map((_, i) => i);
  if (d.mode !== 'animation' || range === 'current') return [d.activeFrame];
  if (range === 'range' && ed.frameRange) {
    const [a, b] = ed.frameRange;
    return all.slice(Math.min(a, b), Math.max(a, b) + 1);
  }
  const tag = d.tags.find((tg) => tg.id === range);
  if (tag) return all.slice(tag.from, tag.to + 1);
  return all;
}

/** The pictures of the chosen frames, trimmed to one shared box and scaled. */
export function exportAnim(cfg: ExportCfg): AnimFrame[] {
  const d = ed.doc;
  const list = exportFrames(cfg.range);
  const imgs = list.map((i) => ({ img: { width: d.width, height: d.height, data: ed.frameImage(i)! } as Image, delayMs: d.frames[i].durationMs }));
  let box = { x: 0, y: 0, w: d.width, h: d.height };
  if (cfg.trim) {
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (const f of imgs) {
      const b = opaqueBounds(f.img);
      if (!b) continue;
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
    }
    if (x1 >= 0) box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  const k = Math.max(1, Math.min(20, Math.round(cfg.scale)));
  return imgs.map((f) => ({ img: scaleInt(cfg.trim ? cropImage(f.img, box) : f.img, k), delayMs: f.delayMs }));
}

/** Packs frames into one picture, plus Aseprite-style JSON describing it. */
export function spriteSheet(cfg: ExportCfg, imageName: string): { img: Image; json: string } {
  const frames = exportAnim(cfg);
  const fw = frames[0].img.width, fh = frames[0].img.height;
  const n = frames.length;
  const pad = Math.max(0, Math.min(64, cfg.sheetPad ?? 0));
  const cols = cfg.sheetLayout === 'column' ? 1 : cfg.sheetLayout === 'grid' ? Math.max(1, Math.min(n, cfg.sheetCols ?? Math.ceil(Math.sqrt(n)))) : n;
  const rows = Math.ceil(n / cols);
  const W = cols * fw + (cols - 1) * pad, H = rows * fh + (rows - 1) * pad;
  const data = new Uint8ClampedArray(W * H * 4);
  const list = exportFrames(cfg.range);
  const meta: unknown[] = [];
  frames.forEach((f, i) => {
    const x = (i % cols) * (fw + pad), y = Math.floor(i / cols) * (fh + pad);
    for (let r = 0; r < fh; r++) data.set(f.img.data.subarray(r * fw * 4, (r + 1) * fw * 4), ((y + r) * W + x) * 4);
    meta.push({
      filename: `${ed.doc.name} ${list[i] + 1}`,
      frame: { x, y, w: fw, h: fh },
      rotated: false,
      trimmed: cfg.trim,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
      duration: f.delayMs
    });
  });
  const first = list[0];
  const json = JSON.stringify(
    {
      frames: meta,
      meta: {
        app: 'bbpaint',
        image: imageName,
        format: 'RGBA8888',
        size: { w: W, h: H },
        scale: String(cfg.scale),
        frameTags: ed.doc.tags
          .filter((tg) => tg.to >= first && tg.from <= list[list.length - 1])
          .map((tg) => ({ name: tg.name, from: Math.max(0, tg.from - first), to: Math.min(n - 1, tg.to - first), direction: 'forward', color: tg.color }))
      }
    },
    null,
    2
  );
  return { img: { width: W, height: H, data }, json };
}

const stem = (p: string) => p.replace(/\.[^./\\]+$/, '');

export async function doExport(cfg: ExportCfg, retried = false): Promise<boolean> {
  let moved: string | null = null;
  /** Writes one export file; a refused folder sends it (and the next Ctrl+E) to the app folder. */
  const put = async (path: string, bytes: Uint8Array) => {
    if (moved) return void (await writeFile(`${dirOf(moved)}\\${fileName(path)}`, bytes));
    try {
      await writeFile(path, bytes);
    } catch (e) {
      if (!tryElsewhere(e)) throw e;
      const m = await writeRedirected(path, bytes);
      if (!m) throw e;
      moved = m;
    }
  };
  const format: ExportFormat = cfg.format ?? 'png';
  if (!cfg.path || (isTauri() && !isAbsolute(cfg.path))) {
    // a bare name has no folder: ask where it goes
    const p = await pickExportPath(cfg.path, format);
    if (!p) return false;
    cfg = { ...cfg, path: p };
  }
  try {
    if (format === 'png') await put(cfg.path, encodePng(exportImage(cfg)));
    else if (format === 'gif') await put(cfg.path, encodeGif(exportAnim(cfg), cfg.loop ?? true));
    else if (format === 'apng') await put(cfg.path, encodeApng(exportAnim(cfg), cfg.loop ?? true));
    else if (format === 'sheet') {
      const sheet = spriteSheet(cfg, fileName(cfg.path));
      await put(cfg.path, encodePng(sheet.img));
      if (cfg.sheetJson ?? true) await put(`${stem(cfg.path)}.json`, new TextEncoder().encode(sheet.json));
    } else if (format === 'frames') {
      const frames = exportAnim(cfg);
      const digits = Math.max(3, String(frames.length).length);
      for (let i = 0; i < frames.length; i++) await put(`${stem(cfg.path)}_${String(i + 1).padStart(digits, '0')}.png`, encodePng(frames[i].img));
    } else if (format === 'video') {
      const { exportVideo } = await import('./video');
      if (!(await exportVideo(cfg, exportAnim(cfg)))) return false;
    }
  } catch (e) {
    failed(e, 'files.writeFailed');
    if (!retried && tryElsewhere(e)) {
      const p = await pickExportPath(cfg.path, format);
      if (p) return doExport({ ...cfg, path: p }, true);
    }
    return false;
  }
  if (moved) cfg = { ...cfg, path: moved };
  ed.tab.exportCfg = { ...cfg };
  settings.set({ lastExportFolder: dirOf(cfg.path) });
  if (!moved) ed.toast('files.exported', { name: fileName(cfg.path), scale: cfg.scale });
  return true;
}

export const FORMAT_EXT: Record<ExportFormat, string> = { png: 'png', gif: 'gif', apng: 'png', sheet: 'png', frames: 'png', video: 'mp4' };

export async function pickExportPath(current: string, format: ExportFormat = 'png'): Promise<string | null> {
  const want = format === 'video' ? ['mp4', 'webm', 'mov'] : [FORMAT_EXT[format]];
  const base = current ? stem(fileName(current)) : safeName(ed.doc.name);
  const p = await pickSavePath(t('files.exportTitle'), `${base}.${want[0]}`, [{ name: want[0].toUpperCase(), extensions: want }], current ? dirOf(current) : settings.v.lastExportFolder || settings.v.lastFolder || (await workFolder()));
  if (!p) return null;
  return want.includes(ext(p)) ? p : `${p}.${want[0]}`;
}

// ---------- close and quit ----------
async function askSave(names: string[], quitting: boolean): Promise<'save' | 'discard' | 'cancel'> {
  const one = names.length === 1;
  const r = await ui.question(
    t(quitting ? 'files.quitTitle' : 'files.closeTitle'),
    one ? t('files.unsavedOne', { name: names[0] }) : t('files.unsavedMany', { n: names.length, names: names.join(', ') }),
    [
      { id: 'save', label: t(quitting ? 'files.saveAndQuit' : 'files.saveAndClose'), kind: 'primary' },
      { id: 'discard', label: t('files.dontSave'), kind: 'danger' },
      { id: 'cancel', label: t('common.cancel') }
    ]
  );
  return r as 'save' | 'discard' | 'cancel';
}

export async function closeTab(i = ed.active): Promise<boolean> {
  const tab = ed.tabs[i];
  if (!tab) return true;
  if (tab.dirty && settings.v.confirmOnExit) {
    const r = await askSave([tab.doc.name], false);
    if (r === 'cancel') return false;
    if (r === 'save' && !(await save(tab))) return false;
  }
  await recoveryDelete(tab.doc.id).catch(() => undefined);
  if (tab.path) closedPaths.push(tab.path);
  ed.dropTab(ed.tabs.indexOf(tab));
  return true;
}

const closedPaths: string[] = [];
/** Ctrl+Shift+T: opens the project closed last (or the most recent one). */
export async function reopenLast(): Promise<void> {
  const p = closedPaths.pop();
  if (p) return openPath(p);
  const r = (await recentList().catch(() => [])).find((x) => !ed.tabs.some((tab) => tab.path === x.path));
  if (r) await openPath(r.path);
  else ed.toast('files.nothingToReopen');
}

/** Window close button / File > Quit. Returns true when the app may close. */
export async function confirmQuit(): Promise<boolean> {
  const dirty = ed.tabs.filter((tab) => tab.dirty);
  if (dirty.length && settings.v.confirmOnExit) {
    const r = await askSave(
      dirty.map((d) => d.doc.name),
      true
    );
    if (r === 'cancel') return false;
    if (r === 'save') for (const tab of dirty) if (!(await save(tab))) return false;
  }
  for (const tab of ed.tabs) await recoveryDelete(tab.doc.id).catch(() => undefined);
  await settings.flush();
  const { closePanelWindows } = await import('./remote');
  await closePanelWindows();
  return true;
}

export async function quit(): Promise<void> {
  if (await confirmQuit()) await quitApp();
}

// ---------- recovery ----------
let autosaveTimer = 0;
export function startAutosave(): void {
  clearInterval(autosaveTimer);
  const minutes = settings.v.autosaveMinutes;
  if (!minutes || minutes <= 0) return;
  autosaveTimer = window.setInterval(() => void writeRecovery(), minutes * 60_000);
}

export async function writeRecovery(): Promise<void> {
  for (const tab of ed.tabs) {
    try {
      if (!tab.dirty) continue;
      // projects that already have a file can be saved to it directly
      if (settings.v.autosaveToFile && tab.path && ext(tab.path) === 'bbp') {
        if (await save(tab, false, true)) continue;
      }
      await recoveryWrite(tab.doc.id, writeBbp(tab.doc, { path: tab.path }));
    } catch (e) {
      console.error(e);
    }
  }
}

export const listRecovery = (): Promise<RecoveryRow[]> => recoveryList().catch(() => []);

export async function openRecovery(row: RecoveryRow): Promise<void> {
  try {
    const { doc, extra } = readBbp(await readFile(row.path));
    const tab = ed.openTab(doc, typeof extra.path === 'string' ? extra.path : null);
    tab.savedId = -1; // recovered work counts as unsaved
    tab.recoveredFrom = row.id;
    ed.histRev++;
  } catch (e) {
    failed(e);
  }
}

export const discardRecovery = (row: RecoveryRow): Promise<void> => recoveryDelete(row.id).catch(() => undefined);

// ---------- clipboard ----------
/** Also puts the copied pixels on the system clipboard as PNG (other programs can paste them). */
export async function copyToSystem(cut = false): Promise<void> {
  if (!ed.copy(cut) || !ed.clip) return;
  try {
    const blob = new Blob([encodePng(ed.clip.img, 1) as BlobPart], { type: 'image/png' });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  } catch {
    /* the internal clipboard still works */
  }
}

/** Paste from the system clipboard when it holds an image copied elsewhere, otherwise from bbpaint's own. */
export async function pasteFromSystem(asNewLayer: boolean, file?: File | null, inPlace = false): Promise<void> {
  if (!ed.clipFresh) {
    try {
      let blob: Blob | null = file ?? null;
      if (!blob && navigator.clipboard?.read) {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find((x) => x.startsWith('image/'));
          if (type) {
            blob = await item.getType(type);
            break;
          }
        }
      }
      if (blob) {
        const img = await decodeImage(new Uint8Array(await blob.arrayBuffer()), blob.type === 'image/png' ? 'x.png' : 'x.' + blob.type.split('/')[1]);
        if (!ed.tabs.length) {
          ed.openTab(docFromImage(img, t('files.pastedImage'), t('layers.defaultName', { n: 1 })));
          return;
        }
        ed.paste({ img, x: -1, y: -1 }, asNewLayer, false);
        return;
      }
    } catch {
      /* no permission or no image: fall back to the internal clipboard */
    }
  }
  ed.paste(ed.clip, asNewLayer, inPlace);
}

/** bbpaint's own clipboard is newer than anything copied in other programs until the window loses focus. */
export function onWindowBlur(): void {
  ed.clipFresh = false;
}

// ---------- drop and title ----------
export async function openDropped(files: PickedFile[]): Promise<void> {
  for (const f of files) {
    const e = ext(f.name);
    if (e === 'bbp' || IMAGE_EXT.includes(e) || PALETTE_EXT.includes(e) || OTHER_PROJECT_EXT.includes(e)) await openPicked(f);
    else if (VIDEO_EXT.includes(e) && !f.path.startsWith('browser:')) await openPath(f.path);
    else ed.toast('files.unknownType', { name: f.name });
  }
}

export function updateTitle(): void {
  const tab = ed.tabs[ed.active];
  const title = tab ? `${tab.dirty ? '● ' : ''}${tab.doc.name} - bbpaint` : 'bbpaint';
  void setWindowTitle(title);
  (window as unknown as { __bbDirty?: boolean }).__bbDirty = ed.tabs.some((x) => x.dirty);
}

export function paletteFromImage(img: Image, name: string): void {
  void palettes.create(name, colorsFromImage(img).map(rgbaToU32));
}

// ---------- backups ----------
export const listBackups = (path: string | null): Promise<BackupRow[]> => (path ? backupList(path).catch(() => []) : Promise.resolve([]));

/** Opens a backup as a new, unsaved tab (the original file is not touched). */
export async function openBackup(row: BackupRow, name: string): Promise<void> {
  try {
    const { doc } = readBbp(await readFile(row.path));
    const d = new Date(row.savedMs);
    const p = (n: number) => String(n).padStart(2, '0');
    doc.name = t('files.backupName', { name, time: `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}` });
    const tab = ed.openTab(doc, null);
    tab.savedId = -1;
    ed.histRev++;
  } catch (e) {
    failed(e);
  }
}
