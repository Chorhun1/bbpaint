// Panels in their own windows (SPEC 4.11, can be moved to another monitor). The main window owns
// the document and sends a light copy of what panels show; panel windows send actions back.
import { isTauri } from '../lib/ipc';
import { DocTab, editor as ed, rawEditor, satellitePanel, setRemoteSend, type RemoteMsg } from './state.svelte';
import { settings, type AppSettings } from './settings.svelte';
import { palettes } from './palette.svelte';
import { layout, type PanelId, type PanelWindow } from './layout.svelte';
import { createDoc, newId, type Frame, type GroupNode, type LayerNode, type Tag } from '../model/doc';
import { t } from '../i18n';
import { TileGrid } from '../model/tiles';
import type { AdjustParams } from '../model/adjust';
import { cleanLight, type LightParams } from '../model/light';

type Handler = (payload: unknown) => void;

// ---------- transport: Tauri events between windows, BroadcastChannel in a plain browser ----------
const channel = typeof BroadcastChannel !== 'undefined' && !isTauri() ? new BroadcastChannel('bbpaint') : null;
const local = new Map<string, Handler[]>();
channel?.addEventListener('message', (e) => {
  const { name, payload } = e.data as { name: string; payload: unknown };
  for (const h of local.get(name) ?? []) h(payload);
});

async function send(name: string, payload: unknown): Promise<void> {
  if (isTauri()) {
    const { emit } = await import('@tauri-apps/api/event');
    await emit(name, payload);
  } else channel?.postMessage({ name, payload });
}

async function on(name: string, h: Handler): Promise<void> {
  if (isTauri()) {
    const { listen } = await import('@tauri-apps/api/event');
    await listen(name, (e) => h(e.payload));
  } else local.set(name, [...(local.get(name) ?? []), h]);
}

// ---------- what the main window sends ----------
type LiteNode = { id: string; kind: 'pixel' | 'group' | 'adjust' | 'light'; clip?: boolean; mask?: boolean; maskOn?: boolean; adjust?: AdjustParams; light?: LightParams; name: string; visible: boolean; locked: boolean; colorLabel: number; opacity: number; blendMode: string; collapsed?: boolean; children?: LiteNode[] };
type Snapshot = {
  tools: Record<string, unknown>;
  view: { zoom: number; panX: number; panY: number };
  stageSize: { w: number; h: number };
  flipView: boolean;
  doc: {
    name: string;
    width: number;
    height: number;
    mode: 'image' | 'animation';
    activeLayerId: string;
    root: LiteNode[];
    frames: Frame[];
    activeFrame: number;
    tags: Tag[];
    cels: ReturnType<typeof ed.celState>[];
    rows?: Record<string, string>;
    link?: 'linked' | 'can' | 'none';
  } | null;
  playing: boolean;
  frameThumbs?: string[];
  selected: string[];
  thumbs?: Record<string, string>; // base64 RGBA, THUMB x THUMB
  nav?: { w: number; h: number; b64: string };
  history: { labels: string[]; applied: number };
  canUndo: boolean;
  canRedo: boolean;
  rev: number;
};
const THUMB = 40;
const TOOL_FIELDS = ['leftTool', 'rightTool', 'leftColor', 'rightColor', 'pickerTarget', 'leftBrush', 'rightBrush', 'leftOpts', 'rightOpts', 'pixelPerfect', 'alphaLock', 'smoothing'] as const;

const b64 = (a: Uint8ClampedArray): string => {
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string): Uint8ClampedArray => Uint8ClampedArray.from(atob(s), (c) => c.charCodeAt(0));

function lite(n: LayerNode): LiteNode {
  const base: LiteNode = { id: n.id, kind: n.kind, name: n.name, visible: n.visible, locked: n.locked, colorLabel: n.colorLabel, opacity: n.opacity, blendMode: n.blendMode, clip: !!n.clip, ...(n.mask ? { mask: true, maskOn: n.mask.enabled } : {}) };
  if (n.kind === 'adjust') return { ...base, adjust: { ...n.adjust } };
  if (n.kind === 'light') return { ...base, light: { ...n.light } };
  return n.kind === 'group' ? { ...base, collapsed: n.collapsed, children: n.children.map(lite) } : base;
}

// ---------- main window ----------
const open = new Set<string>();
let thumbCache: { key: string; thumbs: Record<string, string>; frameThumbs: string[] } = { key: '', thumbs: {}, frameThumbs: [] };

function snapshot(): Snapshot {
  const has = ed.tabs.length > 0;
  const tools: Record<string, unknown> = {};
  for (const k of TOOL_FIELDS) tools[k] = JSON.parse(JSON.stringify(ed[k]));
  const snap: Snapshot = {
    tools,
    view: { ...ed.view },
    stageSize: { ...ed.stageSize },
    flipView: ed.flipView,
    doc: has
      ? {
          name: ed.doc.name,
          width: ed.doc.width,
          height: ed.doc.height,
          mode: ed.doc.mode,
          activeLayerId: ed.doc.activeLayerId,
          root: ed.doc.root.children.map(lite),
          frames: ed.doc.frames.map((f) => ({ ...f })),
          activeFrame: ed.doc.activeFrame,
          tags: ed.doc.tags.map((t) => ({ ...t })),
          cels: ed.doc.mode === 'animation' ? ed.doc.frames.map((_, i) => ed.celState(i)) : [],
          ...(ed.doc.mode === 'animation' ? { rows: celRows(), link: ed.linkState() } : {})
        }
      : null,
    playing: ed.playing,
    selected: [...ed.selectedLayers],
    history: has ? ed.history.list() : { labels: [], applied: 0 },
    canUndo: has && ed.history.canUndo,
    canRedo: has && ed.history.canRedo,
    rev: ed.rev + ed.histRev * 100000
  };
  if (has && open.has('layers')) {
    const key = `${ed.active}:${ed.histRev}:${ed.rev}`;
    if (thumbCache.key !== key) {
      const thumbs: Record<string, string> = {};
      const visit = (ns: LayerNode[]) =>
        ns.forEach((n) => {
          const mt = ed.maskThumb(n, THUMB);
          if (mt) thumbs[`m:${n.id}`] = b64(mt.data);
          if (n.kind === 'group') visit(n.children);
          else {
            const im = ed.layerThumb(n, THUMB);
            if (im) thumbs[n.id] = b64(im.data);
          }
        });
      visit(ed.doc.root.children);
      const frameThumbs: string[] = [];
      if (ed.doc.mode === 'animation' && ed.doc.frames.length <= 240)
        ed.doc.frames.forEach((_, i) => {
          const im = ed.frameThumb(i, THUMB);
          frameThumbs.push(im ? b64(im.data) : '');
        });
      thumbCache = { key, thumbs, frameThumbs };
    }
    snap.thumbs = thumbCache.thumbs;
    snap.frameThumbs = thumbCache.frameThumbs;
  }
  if (has && open.has('navigator')) {
    const im = ed.compositeImage();
    if (im) {
      const k = Math.min(1, 240 / Math.max(im.w, im.h));
      const w = Math.max(1, Math.round(im.w * k)), h = Math.max(1, Math.round(im.h * k));
      const out = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const si = (Math.min(im.h - 1, Math.floor((y + 0.5) / k)) * im.w + Math.min(im.w - 1, Math.floor((x + 0.5) / k))) * 4;
          out.set(im.data.subarray(si, si + 4), (y * w + x) * 4);
        }
      snap.nav = { w, h, b64: b64(out) };
    }
  }
  return snap;
}

let timer = 0;
/** Main window: send the panels' view of things (called on every change, sent at most every 80ms). */
/** Timeline rows for panel windows: one digit per frame (cel kind + 4 when linked to the next). */
function celRows(): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (ns: LayerNode[]) =>
    ns.forEach((n) => {
      const r = ed.celRow(n);
      if (r) out[n.id] = r.map((c) => c.s + (c.link ? 4 : 0)).join('');
      if (n.kind === 'group') visit(n.children);
    });
  visit(ed.doc.root.children);
  return out;
}

export function broadcast(): void {
  if (!open.size || timer) return;
  timer = window.setTimeout(() => {
    timer = 0;
    void send('bb:state', snapshot());
  }, 80);
}

export async function startHub(): Promise<void> {
  if (satellitePanel) return;
  await on('bb:hello', (p) => {
    open.add((p as { panel: string }).panel);
    void send('bb:state', snapshot());
  });
  await on('bb:call', (p) => {
    const m = p as RemoteMsg;
    const fn = (ed as unknown as Record<string, (...a: unknown[]) => unknown>)[m.method!];
    if (typeof fn === 'function') fn.apply(ed, m.args ?? []);
    broadcast();
  });
  await on('bb:set', (p) => {
    const m = p as RemoteMsg;
    (ed as unknown as Record<string, unknown>)[m.key!] = m.value;
    ed.overlayRev++;
    broadcast();
  });
  await on('bb:settings', (p) => settings.applyRemote(p as Partial<AppSettings>));
  await on('bb:palettes', () => void palettes.load());
  await on('bb:winrect', (p) => {
    const m = p as PanelWindow;
    layout.setWindowRect(m.panel, { x: m.x, y: m.y, w: m.w, h: m.h });
  });
  await on('bb:closed', (p) => {
    const panel = (p as { panel: PanelId }).panel;
    open.delete(panel);
    layout.reattach(panel);
  });
  settings.onChange = (patch) => void send('bb:settings', patch);
  palettes.onChange = () => void send('bb:palettes', {});
  // windows saved in the workspace come back where they were (or on screen if that monitor is gone)
  for (const w of layout.l.windows) void openPanelWindow(w.panel, w);
}

/** Main window: moves a panel into its own window. */
export async function openPanelWindow(panel: PanelId, at?: Omit<PanelWindow, 'panel'>): Promise<void> {
  const rect = await fitOnScreen(at ?? { x: window.screenX + 120, y: window.screenY + 120, w: panel === 'layers' ? 560 : 320, h: panel === 'layers' ? 260 : 420 });
  layout.detach(panel, rect);
  open.add(panel);
  const url = `${location.pathname}?satellite=${panel}`;
  if (isTauri()) {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const existing = await WebviewWindow.getByLabel(`panel-${panel}`);
    if (existing) {
      await existing.setFocus();
      return;
    }
    new WebviewWindow(`panel-${panel}`, { url, title: `${t(`panels.${panel}`)} - bbpaint`, x: rect.x, y: rect.y, width: rect.w, height: rect.h, minWidth: 200, minHeight: 140, resizable: true });
  } else {
    window.open(url, `panel-${panel}`, `left=${rect.x},top=${rect.y},width=${rect.w},height=${rect.h}`);
  }
}

/** Keeps a saved window rectangle on a monitor that exists now (monitors and their sizes change). */
async function fitOnScreen(r: Omit<PanelWindow, 'panel'>): Promise<Omit<PanelWindow, 'panel'>> {
  let screens: { x: number; y: number; w: number; h: number }[] = [{ x: 0, y: 0, w: window.screen.availWidth, h: window.screen.availHeight }];
  if (isTauri()) {
    try {
      const { availableMonitors } = await import('@tauri-apps/api/window');
      const ms = await availableMonitors();
      if (ms.length)
        screens = ms.map((m) => ({ x: m.position.x / m.scaleFactor, y: m.position.y / m.scaleFactor, w: m.size.width / m.scaleFactor, h: m.size.height / m.scaleFactor }));
    } catch {
      /* keep the browser's idea of the screen */
    }
  }
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const s = screens.find((m) => cx >= m.x && cy >= m.y && cx < m.x + m.w && cy < m.y + m.h) ?? screens[0];
  const w = Math.min(r.w, s.w - 20), h = Math.min(r.h, s.h - 40);
  return { x: Math.round(Math.max(s.x, Math.min(r.x, s.x + s.w - w))), y: Math.round(Math.max(s.y, Math.min(r.y, s.y + s.h - h))), w: Math.round(w), h: Math.round(h) };
}

/** Main window: before quitting, close panel windows but keep them in the workspace. */
export async function closePanelWindows(): Promise<void> {
  await send('bb:quit', {});
}

/** Main window: put a panel back into the docks (its window closes). */
export async function dockPanelWindow(panel: PanelId): Promise<void> {
  await send('bb:dock', { panel });
  open.delete(panel);
  layout.reattach(panel);
}

// ---------- panel window ----------
let snap: Snapshot | null = null;
let navImage: { data: Uint8ClampedArray; w: number; h: number } | null = null;

function toNode(n: LiteNode): LayerNode {
  const base = { id: n.id, name: n.name, visible: n.visible, locked: n.locked, colorLabel: n.colorLabel, opacity: n.opacity, blendMode: n.blendMode as LayerNode['blendMode'], clip: !!n.clip, ...(n.mask ? { mask: { grid: new TileGrid(1, 1), enabled: !!n.maskOn } } : {}) };
  if (n.kind === 'adjust') return { ...base, kind: 'adjust', adjust: n.adjust ?? { type: 'hsv', a: 0, b: 0, c: 0 } };
  if (n.kind === 'light') return { ...base, kind: 'light', light: cleanLight(n.light) };
  return n.kind === 'group' ? { ...base, kind: 'group', collapsed: !!n.collapsed, children: (n.children ?? []).map(toNode) } : { ...base, kind: 'pixel', cels: new Map() };
}

export async function startSatellite(): Promise<void> {
  const panel = satellitePanel as PanelId;
  const raw = rawEditor;
  setRemoteSend((m) => void send(m.method ? 'bb:call' : 'bb:set', m));
  settings.onChange = (patch) => void send('bb:settings', patch);
  palettes.onChange = () => void send('bb:palettes', {});
  raw.layerThumb = (node) => {
    const s = snap?.thumbs?.[node.id];
    return s ? { data: unb64(s), w: THUMB, h: THUMB } : null;
  };
  raw.maskThumb = (node) => {
    const s = snap?.thumbs?.[`m:${node.id}`];
    return s ? { data: unb64(s), w: THUMB, h: THUMB } : null;
  };
  raw.compositeImage = () => navImage;
  raw.frameThumb = (i) => {
    const s = snap?.frameThumbs?.[i];
    return s ? { data: unb64(s), w: THUMB, h: THUMB } : null;
  };
  raw.celState = (i) => snap?.doc?.cels[i] ?? 'none';
  raw.linkState = () => snap?.doc?.link ?? 'none';
  raw.celRow = (n) => {
    const r = snap?.doc?.rows?.[n.id];
    return r ? [...r].map((ch) => ({ s: (Number(ch) & 3) as 0 | 1 | 2, link: (Number(ch) & 4) !== 0 })) : null;
  };
  await on('bb:state', (p) => {
    snap = p as Snapshot;
    for (const k of TOOL_FIELDS) (raw as unknown as Record<string, unknown>)[k] = snap.tools[k];
    raw.view = snap.view;
    raw.stageSize = snap.stageSize;
    raw.flipView = snap.flipView;
    raw.playing = snap.playing;
    navImage = snap.nav ? { data: unb64(snap.nav.b64), w: snap.nav.w, h: snap.nav.h } : null;
    if (snap.doc) {
      const doc = createDoc(snap.doc.name, snap.doc.width, snap.doc.height, '');
      doc.root = { ...(doc.root as GroupNode), id: newId('group'), children: snap.doc.root.map(toNode) };
      doc.activeLayerId = snap.doc.activeLayerId;
      doc.mode = snap.doc.mode;
      doc.frames = snap.doc.frames;
      doc.activeFrame = snap.doc.activeFrame;
      doc.tags = snap.doc.tags;
      const tab = new DocTab(doc);
      const h = snap.history, cu = snap.canUndo, cr = snap.canRedo;
      tab.history.list = () => h;
      Object.defineProperty(tab.history, 'canUndo', { get: () => cu });
      Object.defineProperty(tab.history, 'canRedo', { get: () => cr });
      raw.tabs = [tab];
      raw.active = 0;
    } else raw.tabs = [];
    raw.selectedLayers = new Set(snap.selected);
    raw.rev++;
    raw.histRev++;
    raw.overlayRev++;
    raw.afterFrame();
  });
  await on('bb:settings', (p) => settings.applyRemote(p as Partial<AppSettings>));
  await on('bb:palettes', () => void palettes.load());
  const closeSelf = async (tell: boolean) => {
    if (tell) await send('bb:closed', { panel });
    if (isTauri()) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().destroy();
    } else window.close();
  };
  await on('bb:quit', () => void closeSelf(false));
  await on('bb:dock', (p) => {
    if ((p as { panel: string }).panel === panel) void closeSelf(false);
  });
  if (isTauri()) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const w = getCurrentWindow();
    let t2 = 0;
    const report = () => {
      clearTimeout(t2);
      t2 = window.setTimeout(async () => {
        const sf = await w.scaleFactor();
        const pos = (await w.outerPosition()).toLogical(sf);
        const size = (await w.innerSize()).toLogical(sf);
        void send('bb:winrect', { panel, x: Math.round(pos.x), y: Math.round(pos.y), w: Math.round(size.width), h: Math.round(size.height) });
      }, 300);
    };
    await w.onMoved(report);
    await w.onResized(report);
    await w.onCloseRequested(async (e) => {
      e.preventDefault();
      await closeSelf(true);
    });
  } else {
    window.addEventListener('beforeunload', () => void send('bb:closed', { panel }));
  }
  await send('bb:hello', { panel });
}
