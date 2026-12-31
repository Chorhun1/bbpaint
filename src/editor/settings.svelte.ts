// User settings (SPEC 4.14). Loaded once at start; every change is saved right away.
import { settingsGet, settingsSet, type Settings } from '../lib/ipc';
import type { ColorToken } from '../ui/theme';

export type Sensor = 'none' | 'pressure' | 'velocity';
export type Dynamics = { size: Sensor; opacity: Sensor; gradient: Sensor; minSize: number; minOpacity: number; pLow: number; pHigh: number; velMax: number };
/**
 * Stroke stabiliser. 'string': like Aseprite, the brush sits in the middle of a circle around the
 * pointer and only moves when the pointer pulls it out of the circle. 'average': the brush runs
 * after the pointer, averaging out shakes. With `catchUp` the stroke finishes at the pointer.
 */
export type Stabilizer = { mode: 'string' | 'average'; catchUp: boolean };
/** One saved brush: shape and size, ink, drawing options and (if chosen) the colour. */
export type BrushSlot = {
  name: string;
  tool: 'brush' | 'eraser';
  brush: { shape: 'square' | 'circle' | 'custom'; size: number; hardness: number; customId?: string; keepColors?: boolean };
  ink: string;
  pixelPerfect: boolean;
  smoothing: number;
  dynamics: Dynamics | null;
  color: [number, number, number, number] | null;
};

export type AppSettings = {
  language: string;
  theme: string; // 'dark' | 'light' | custom theme id
  customColors: Partial<Record<ColorToken, string>>;
  uiScale: number; // 0.75..2
  uiFont: string;
  uiFontSize: number; // px at scale 1
  /** Left and right brush sizes change together. */
  linkBrushSize: boolean;
  /** Preview panel: its own zoom and pan ('preview'), or a map that moves the main view ('nav'). */
  navMode: 'preview' | 'nav';
  autosaveMinutes: number; // 0 = off
  autosaveToFile: boolean; // also save projects that have a file to that file
  backupOnSave: boolean;
  backupKeep: number;
  confirmOnExit: boolean;
  startScreen: 'home' | 'last';
  wheel: 'zoom' | 'scroll';
  /** Pen dynamics for brush and eraser (like Aseprite): what pressure or speed changes. */
  dynamics: Dynamics;
  stabilizer: Stabilizer;
  /** Brush preset slots (Alt+1..9 load the first nine). */
  brushSlots: (BrushSlot | null)[];
  /** Ink per tool (brush, shape, bucket), or one ink for all of them. */
  inkShared: boolean;
  inkAll: string;
  inkPerTool: Record<string, string>;
  /** Zoom in/out step: 0 = the usual step list, otherwise this many percent each time. */
  zoomStepPct: number;
  /** Size of the preview in effect windows (px). */
  effectPreviewSize: number;
  ffmpegPath: string | null;
  canvasBg: 'checker' | 'solid';
  canvasBgColor: string;
  checkerA: string;
  checkerB: string;
  checkerSize: number;
  gridColor: string;
  gridW: number;
  gridH: number;
  pixelGridMinZoom: number;
  pixelGridColor: string;
  shortcuts: Record<string, string[] | null>; // command id -> keys (null = default)
  /** key set in use: 'default', 'photoshop', 'aseprite' or a saved set id */
  keyPreset: string;
  keyPresets: { id: string; name: string; shortcuts: Record<string, string[] | null> }[];
  layout: string; // current panel layout (JSON)
  /** key held with the wheel to change the brush size over the canvas ('off' = none) */
  sizeWheel: 'ctrl' | 'alt' | 'shift' | 'off';
  /** the first-run tutorial has been seen (finished or skipped) */
  tourDone: boolean;
  /** Which version of the tour was last seen (see TOUR_REV). */
  tourRev: number;
  /** version whose patch notes were last seen ('' = none yet) */
  notesSeen: string;
  /** saved workspace in use ('' = the default) */
  activeLayout: string;
  /** show the panel following the pointer while it is dragged to another place */
  panelDragPreview: boolean;
  toolbarPos: 'left' | 'right' | 'top' | 'bottom';
  lastFolder: string;
  lastExportFolder: string;
  lastPaletteId: string;
  recentColors: string[];
  colorPickerShape: 'square' | 'wheel' | 'vhs' | 'okhs' | 'okhl' | 'okwheel';
  colorSliderTab: 'rgb' | 'hsv' | 'linear';
  brushCursorColor: string; // brush outline and Alt+right drag size circle
  brushCursorInvert: boolean; // show the opposite of what is behind instead
  /** Shift while drawing: on = the stroke turns into a straight line from where Shift was pressed; off = Shift+press draws a line from the last stroke end */
  shiftLineLive: boolean;
  updateCheck: boolean; // look for a newer version at startup
  fontFavorites: string[];
  customBrushes: { id: string; name: string; w: number; h: number; b64: string }[];
  labelColors: string[]; // 16 layer marker colours
  labelPresets: { name: string; colors: string[] }[];
};

export const DEFAULT_LABEL_COLORS = [
  '#e2364a', '#f0702c', '#f2a33a', '#f2d64c', '#a6d84a', '#4fbf6a', '#3fb6a0', '#3fb6c8',
  '#4a9cf0', '#4a6af0', '#7a5cf0', '#b05cf0', '#e05cc0', '#f08aa8', '#9a6a4a', '#8e889c'
];

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'ko',
  theme: 'dark',
  customColors: {},
  uiScale: 1,
  uiFont: '',
  uiFontSize: 12.5,
  linkBrushSize: true,
  navMode: 'preview',
  autosaveMinutes: 3,
  autosaveToFile: false,
  backupOnSave: true,
  backupKeep: 10,
  confirmOnExit: true,
  startScreen: 'home',
  wheel: 'zoom',
  zoomStepPct: 0,
  dynamics: { size: 'pressure', opacity: 'none', gradient: 'none', minSize: 1, minOpacity: 20, pLow: 5, pHigh: 95, velMax: 60 },
  stabilizer: { mode: 'string', catchUp: true },
  brushSlots: Array(12).fill(null),
  inkShared: false,
  inkAll: 'simple',
  inkPerTool: {},
  effectPreviewSize: 300,
  ffmpegPath: null,
  canvasBg: 'checker',
  canvasBgColor: '#ffffff',
  checkerA: '#ecebf0',
  checkerB: '#cccad2',
  checkerSize: 8,
  gridColor: '#4fc0ff',
  gridW: 16,
  gridH: 16,
  pixelGridMinZoom: 8,
  pixelGridColor: '#28263038',
  shortcuts: {},
  keyPreset: 'default',
  keyPresets: [],
  layout: '',
  activeLayout: '',
  tourDone: false,
  tourRev: 0,
  notesSeen: '',
  sizeWheel: 'ctrl',
  panelDragPreview: true,
  toolbarPos: 'left',
  lastFolder: '',
  lastExportFolder: '',
  lastPaletteId: '',
  recentColors: [],
  colorPickerShape: 'square',
  colorSliderTab: 'rgb',
  brushCursorColor: '#ff3b3b',
  brushCursorInvert: false,
  shiftLineLive: true,
  updateCheck: true,
  fontFavorites: ['Galmuri11'],
  customBrushes: [],
  labelColors: [...DEFAULT_LABEL_COLORS],
  labelPresets: []
};

class SettingsStore {
  v = $state<AppSettings>({ ...DEFAULT_SETTINGS });
  loaded = $state(false);
  private timer = 0;
  private pending: Partial<AppSettings> = {};

  async load(): Promise<void> {
    try {
      const raw = (await settingsGet()) as Settings;
      const merged = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
      for (const k of Object.keys(DEFAULT_SETTINGS)) if (raw[k] !== undefined && raw[k] !== null) merged[k] = raw[k];
      if (raw.ffmpegPath === null) merged.ffmpegPath = null;
      this.v = merged as AppSettings;
    } catch (e) {
      console.error(e);
    }
    this.loaded = true;
  }

  /** Changes settings now and saves them shortly after (several quick changes = one write). */
  /** Called after every local change (panel windows pass changes to each other). */
  onChange: ((patch: Partial<AppSettings>) => void) | null = null;

  /** A change made in another window: show it, it is already saved there. */
  applyRemote(patch: Partial<AppSettings>): void {
    this.v = { ...this.v, ...patch };
  }

  set(patch: Partial<AppSettings>): void {
    this.onChange?.(patch);
    this.v = { ...this.v, ...patch };
    Object.assign(this.pending, patch);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 300);
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    const p = this.pending;
    this.pending = {};
    if (!Object.keys(p).length) return;
    // objects that must replace (not merge) are sent whole
    try {
      await settingsSet(p as Settings);
    } catch (e) {
      console.error(e);
    }
  }
}

export const settings = new SettingsStore();

export function hexToRgb(hex: string): [number, number, number] {
  const m = hex.trim().match(/^#?([0-9a-f]{6})/i);
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
