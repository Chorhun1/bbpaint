// Palette import/export (SPEC 4.6): .gpl (GIMP), .pal (JASC), .hex (one colour per line), .png (colours of an image).
import type { RGBA } from '../model/color';
import type { Image } from './png';

export type PaletteFile = { name: string; colors: RGBA[] };

const hex2 = (v: number) => v.toString(16).padStart(2, '0');

export function parsePalette(text: string, fileName: string): PaletteFile {
  const ext = fileName.toLowerCase().split('.').pop();
  const base = fileName.replace(/\.[^.]+$/, '').split(/[\\/]/).pop() || '';
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const colors: RGBA[] = [];
  let name = base;
  if (ext === 'gpl' || lines[0]?.trim() === 'GIMP Palette') {
    for (const raw of lines.slice(1)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const nm = line.match(/^Name:\s*(.*)$/i);
      if (nm) {
        name = nm[1].trim() || name;
        continue;
      }
      if (/^Columns:/i.test(line)) continue;
      const m = line.match(/^(\d+)\s+(\d+)\s+(\d+)/);
      if (m) colors.push([+m[1] & 255, +m[2] & 255, +m[3] & 255, 255]);
    }
  } else if (ext === 'pal' || lines[0]?.trim() === 'JASC-PAL') {
    for (const raw of lines.slice(3)) {
      const m = raw.trim().match(/^(\d+)\s+(\d+)\s+(\d+)(?:\s+(\d+))?/);
      if (m) colors.push([+m[1] & 255, +m[2] & 255, +m[3] & 255, m[4] !== undefined ? +m[4] & 255 : 255]);
    }
  } else {
    for (const raw of lines) {
      const m = raw.trim().replace(/^#/, '').match(/^([0-9a-f]{6})([0-9a-f]{2})?$/i);
      if (!m) continue;
      const n = parseInt(m[1], 16);
      colors.push([(n >> 16) & 255, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) : 255]);
    }
  }
  return { name, colors };
}

export function serializePalette(p: PaletteFile, format: 'gpl' | 'pal' | 'hex'): string {
  if (format === 'gpl') {
    const body = p.colors.map((c) => `${String(c[0]).padStart(3)} ${String(c[1]).padStart(3)} ${String(c[2]).padStart(3)}\t${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`);
    return ['GIMP Palette', `Name: ${p.name}`, 'Columns: 8', '#', ...body, ''].join('\n');
  }
  if (format === 'pal') {
    return ['JASC-PAL', '0100', String(p.colors.length), ...p.colors.map((c) => `${c[0]} ${c[1]} ${c[2]}`), ''].join('\r\n');
  }
  return p.colors.map((c) => hex2(c[0]) + hex2(c[1]) + hex2(c[2]) + (c[3] < 255 ? hex2(c[3]) : '')).join('\n') + '\n';
}

/** Distinct colours of an image in reading order, at most `max`. Fully transparent pixels are skipped. */
export function colorsFromImage(img: Image, max = 256): RGBA[] {
  const seen = new Set<number>();
  const out: RGBA[] = [];
  for (let i = 0; i < img.width * img.height && out.length < max; i++) {
    const a = img.data[i * 4 + 3];
    if (!a) continue;
    const key = ((img.data[i * 4] << 24) | (img.data[i * 4 + 1] << 16) | (img.data[i * 4 + 2] << 8) | a) >>> 0;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2], a]);
  }
  return out;
}

export const rgbaToU32 = (c: RGBA): number => ((c[0] << 24) | (c[1] << 16) | (c[2] << 8) | c[3]) >>> 0;
export const u32ToRgba = (v: number): RGBA => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
