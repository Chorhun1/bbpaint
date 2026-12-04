// Video export and import (SPEC stage 3). Needs FFmpeg on the user's computer; bbpaint looks in
// the folder set in Settings, the data folder's "ffmpeg" folder, next to the app, then PATH.
import { t } from '../i18n';
import { dirRemove, fileExists, readFile, videoDecode, videoEncode, videoStatus, videoWorkDir, writeFile } from '../lib/ipc';
import { decodePng, encodePng, type Image } from '../io/png';
import type { AnimFrame } from '../io/gif';
import { editor as ed, type ExportCfg } from './state.svelte';
import { settings, hexToRgb } from './settings.svelte';

const join = (dir: string, name: string) => `${dir}${dir.includes('\\') ? '\\' : '/'}${name}`;

async function needFfmpeg(): Promise<boolean> {
  if (await videoStatus()) return true;
  ed.toast('video.missing');
  return false;
}

/** Video has no transparency: frames are put on the canvas background colour (white when checkered). */
function flattenOn(img: Image): Image {
  const bg = settings.v.canvasBg === 'solid' ? hexToRgb(settings.v.canvasBgColor) : [255, 255, 255];
  const out = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3] / 255;
    out[i] = img.data[i] * a + bg[0] * (1 - a);
    out[i + 1] = img.data[i + 1] * a + bg[1] * (1 - a);
    out[i + 2] = img.data[i + 2] * a + bg[2] * (1 - a);
    out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

export async function exportVideo(cfg: ExportCfg, frames: AnimFrame[]): Promise<boolean> {
  if (!(await needFfmpeg())) return false;
  const dir = await videoWorkDir();
  ed.toast('video.working');
  let list = '';
  for (let i = 0; i < frames.length; i++) {
    const name = `f_${String(i + 1).padStart(5, '0')}.png`;
    await writeFile(join(dir, name), encodePng(flattenOn(frames[i].img), 1));
    list += `file '${name}'\nduration ${(frames[i].delayMs / 1000).toFixed(3)}\n`;
  }
  // the last frame is listed twice so its duration is kept
  if (frames.length) list += `file 'f_${String(frames.length).padStart(5, '0')}.png'\n`;
  await writeFile(join(dir, 'list.txt'), new TextEncoder().encode(list));
  try {
    await videoEncode(dir, cfg.path);
  } catch (e) {
    console.error(e);
    ed.toast('video.failed', { why: String(e).slice(0, 160) });
    return false;
  }
  return true;
}

/** Reads a video into a new animation: one frame per 1/fps second, at most `max` frames. */
export async function importVideo(path: string, name: string, fps = 12, max = 600): Promise<boolean> {
  if (!(await needFfmpeg())) return false;
  ed.toast('video.working');
  let dir = '';
  try {
    dir = await videoDecode(path, fps, max);
    const imgs: Image[] = [];
    for (let i = 1; i <= max; i++) {
      const p = join(dir, `f_${String(i).padStart(5, '0')}.png`);
      if (!(await fileExists(p))) break;
      const img = decodePng(await readFile(p));
      if (img) imgs.push(img);
    }
    if (!imgs.length) throw new Error('no frames');
    if (imgs[0].width * imgs[0].height > 2048 * 2048) {
      ed.toast('video.tooBig');
      return false;
    }
    ed.openFrames(name, imgs.map((img) => ({ img, delayMs: Math.round(1000 / fps) })));
    return true;
  } catch (e) {
    console.error(e);
    ed.toast('video.failed', { why: String(e).slice(0, 160) });
    return false;
  } finally {
    if (dir) await dirRemove(dir);
  }
}

export const videoLabel = () => t('video.label');
