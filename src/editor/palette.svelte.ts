// Palettes kept in library.db (SPEC 4.6). Each palette has its own id; colours keep their order.
import { paletteDelete, paletteList, paletteSave, type PaletteRow } from '../lib/ipc';
import { newId } from '../model/doc';
import type { RGBA } from '../model/color';
import { rgbaToU32, u32ToRgba } from '../io/paletteFiles';
import { settings } from './settings.svelte';
import { t } from '../i18n';

const DEFAULT_COLORS = [
  0x000000, 0x1d1b24, 0x3a3546, 0x5f5a6e, 0x8e889c, 0xc2bdcc, 0xece9f2, 0xffffff,
  0x4a1f2b, 0x8a2a3a, 0xd8384a, 0xff7a6e, 0xffc2a6, 0x7a3e1f, 0xc06a2b, 0xf0a03c,
  0xffd84a, 0xfff3a6, 0x2f5a2a, 0x4f8f3a, 0x8cc84b, 0xc8f07a, 0x1f4a5a, 0x2f7f8f,
  0x4fc0c0, 0xa6f0e8, 0x1f2f6a, 0x3058c8, 0x5aa0ff, 0xa6d0ff, 0x4a2a7a, 0x8a50d0
].map((v) => ((v << 8) | 0xff) >>> 0);

class PaletteStore {
  /** Called after the palette database changed (other windows reload). */
  onChange: (() => void) | null = null;
  list = $state.raw<PaletteRow[]>([]);
  currentId = $state('');
  loaded = $state(false);

  get current(): PaletteRow | null {
    return this.list.find((p) => p.id === this.currentId) ?? this.list[0] ?? null;
  }

  colors(): RGBA[] {
    return (this.current?.colors ?? []).map(u32ToRgba);
  }

  async load(): Promise<void> {
    const keep = this.currentId;
    try {
      let rows = await paletteList();
      if (!rows.length) {
        const first: PaletteRow = { id: newId('pal'), name: t('palette.defaultName'), favorite: true, colors: DEFAULT_COLORS };
        await paletteSave(first);
        rows = [first];
      }
      this.list = rows;
      const last = settings.v.lastPaletteId;
      this.currentId = rows.some((r) => r.id === keep) ? keep : rows.some((r) => r.id === last) ? last : rows[0].id;
    } catch (e) {
      console.error(e);
    }
    this.loaded = true;
  }

  private sorted(rows: PaletteRow[]): PaletteRow[] {
    return [...rows].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'ko'));
  }

  private async put(p: PaletteRow): Promise<void> {
    this.list = this.sorted([...this.list.filter((x) => x.id !== p.id), p]);
    try {
      await paletteSave(p);
    } catch (e) {
      console.error(e);
    }
    this.onChange?.();
  }

  select(id: string): void {
    this.currentId = id;
    settings.set({ lastPaletteId: id });
  }

  async create(name: string, colors: number[] = []): Promise<void> {
    const p: PaletteRow = { id: newId('pal'), name: name.trim() || t('palette.newName'), favorite: false, colors };
    await this.put(p);
    this.select(p.id);
  }

  async rename(name: string): Promise<void> {
    const c = this.current;
    const clean = name.trim().slice(0, 60);
    if (!c || !clean || clean === c.name) return;
    await this.put({ ...c, name: clean });
  }

  async duplicate(): Promise<void> {
    const c = this.current;
    if (c) await this.create(t('palette.copyName', { name: c.name }), [...c.colors]);
  }

  async toggleFavorite(): Promise<void> {
    const c = this.current;
    if (c) await this.put({ ...c, favorite: !c.favorite });
  }

  async remove(): Promise<void> {
    const c = this.current;
    if (!c) return;
    this.list = this.list.filter((p) => p.id !== c.id);
    try {
      await paletteDelete(c.id);
    } catch (e) {
      console.error(e);
    }
    this.onChange?.();
    if (!this.list.length) await this.create(t('palette.newName'));
    else this.select(this.list[0].id);
  }

  async setColors(colors: RGBA[]): Promise<void> {
    const c = this.current;
    if (c) await this.put({ ...c, colors: colors.map(rgbaToU32) });
  }

  async addColor(color: RGBA): Promise<boolean> {
    const cur = this.colors();
    const u = rgbaToU32(color);
    if (cur.some((x) => rgbaToU32(x) === u)) return false;
    await this.setColors([...cur, color]);
    return true;
  }

  async removeAt(i: number): Promise<void> {
    const cur = this.colors();
    cur.splice(i, 1);
    await this.setColors(cur);
  }

  async replaceAt(i: number, color: RGBA): Promise<void> {
    const cur = this.colors();
    cur[i] = color;
    await this.setColors(cur);
  }

  async move(from: number, to: number): Promise<void> {
    if (from === to) return;
    const cur = this.colors();
    const [c] = cur.splice(from, 1);
    cur.splice(to, 0, c);
    await this.setColors(cur);
  }
}

export const palettes = new PaletteStore();
