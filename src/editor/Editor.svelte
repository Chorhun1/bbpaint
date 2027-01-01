<script lang="ts" module>
  let booted = false; // window listeners are set up once, even if the editor is shown again
</script>

<script lang="ts">
  let rootEl: HTMLDivElement | undefined = $state();
  /** Where the canvas goes: over its slot in the panel tree (the canvas itself is never rebuilt). */
  let canvasBox = $state({ x: 0, y: 0, w: 0, h: 0 });
  /** Highlight of where a dragged panel would land. */
  let dropBox = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  function placeCanvas() {
    const root = rootEl;
    if (!root) return;
    const rr = root.getBoundingClientRect();
    // ` key: a maximized panel or canvas covers exactly the work area
    const st = document.documentElement.style;
    st.setProperty('--max-l', `${rr.left}px`);
    st.setProperty('--max-t', `${rr.top}px`);
    st.setProperty('--max-w', `${rr.width}px`);
    st.setProperty('--max-h', `${rr.height}px`);
    if (layout.maximized === 'canvas') {
      canvasBox = { x: 0, y: 0, w: rr.width, h: rr.height };
      return;
    }
    const slot = root.querySelector<HTMLElement>(`[data-canvas-slot="${layout.canvasStack?.id}"]`);
    if (!slot) return;
    const r = slot.getBoundingClientRect();
    const next = { x: r.left - rr.left, y: r.top - rr.top, w: r.width, h: r.height };
    if (next.x !== canvasBox.x || next.y !== canvasBox.y || next.w !== canvasBox.w || next.h !== canvasBox.h) canvasBox = next;
  }
  $effect(() => {
    // again whenever the tree, its sizes or the maximized panel change
    void JSON.stringify(layout.l.root);
    void layout.maximized;
    void layout.canvasStack?.id;
    void panes.many;
    const root = rootEl;
    if (!root) return;
    // at once (not a frame later), so the canvas never lags behind its slot while a splitter moves
    placeCanvas();
    const ro = new ResizeObserver(() => placeCanvas());
    ro.observe(root);
    const slot = root.querySelector(`[data-canvas-slot="${layout.canvasStack?.id}"]`);
    if (slot) ro.observe(slot);
    return () => ro.disconnect();
  });
  $effect(() => {
    const tg = layout.hoverTarget;
    const root = rootEl;
    if (!tg || !root) return void (dropBox = null);
    const rr = root.getBoundingClientRect();
    const id = tg.kind === 'tab' ? tg.stackId : tg.nodeId;
    const el = id === layout.l.root.id ? root : root.querySelector<HTMLElement>(`[data-node="${id}"]`);
    if (!el) return void (dropBox = null);
    const r = el.getBoundingClientRect();
    let b = { x: r.left - rr.left, y: r.top - rr.top, w: r.width, h: r.height };
    if (tg.kind === 'side') {
      const k = id === layout.l.root.id ? 0.2 : 0.4;
      if (tg.side === 'left') b = { ...b, w: b.w * k };
      if (tg.side === 'right') b = { ...b, x: b.x + b.w * (1 - k), w: b.w * k };
      if (tg.side === 'top') b = { ...b, h: b.h * k };
      if (tg.side === 'bottom') b = { ...b, y: b.y + b.h * (1 - k), h: b.h * k };
    }
    dropBox = b;
  });
  import PatchNotes from './dialogs/PatchNotes.svelte';
  import UpdateDialog from './dialogs/UpdateDialog.svelte';
  import UpdateOverlay from './dialogs/UpdateOverlay.svelte';
  import { updates, scheduleUpdateCheck } from './updates.svelte';
  import { APP_VERSION, unseenNotes } from './patchNotes';
  // The editing window: menu, document tabs, shared options bar, tool bar, the panel tree with the
  // canvas in it (layout.svelte.ts), status bar, dialogs. Shows the start home when asked or when nothing is open.
  import { onMount } from 'svelte';
  import { writeBbpAsync } from '../io/bbpAsync';
  import { readBbp } from '../io/bbp';
  import Tour from './Tour.svelte';
  import { TOUR_REV } from './tour';
  import { t } from '../i18n';
  import { editor as ed, syncStamps } from './state.svelte';
  import { settings } from './settings.svelte';
  import { layout, PANEL_IDS, stacks } from './layout.svelte';
  import { panes } from './panes.svelte';
  import { palettes } from './palette.svelte';
  import { ui } from './ui.svelte';
  import { COMMANDS, comboOf, dispatchKey, setDevScreen, shortcutText } from './commands';
  import { fileName as fileNameOf } from '../lib/ipc';
  import * as files from './fileOps';
  import { jsonDelete, jsonList, launchFile, onCloseRequested, onFileDrop, onOpenFile, type NamedJson } from '../lib/ipc';
  import MenuBar, { type Menu, type MenuItem } from './MenuBar.svelte';
  import TabBar from './TabBar.svelte';
  import OptionsBar from './OptionsBar.svelte';
  import ToolBar from './ToolBar.svelte';
  import Canvas from './Canvas.svelte';
  import StatusBar from './StatusBar.svelte';
  import StartHome from './StartHome.svelte';
  import DockNode from './dock/DockNode.svelte';
  import NewDocDialog from './dialogs/NewDocDialog.svelte';
  import CanvasSizeDialog from './dialogs/CanvasSizeDialog.svelte';
  import ImageSizeDialog from './dialogs/ImageSizeDialog.svelte';
  import PropsDialog from './dialogs/PropsDialog.svelte';
  import ExportDialog from './dialogs/ExportDialog.svelte';
  import SettingsDialog from './dialogs/SettingsDialog.svelte';
  import EffectDialog from './dialogs/EffectDialog.svelte';
  import IsoBoxDialog from './dialogs/IsoBoxDialog.svelte';
  import SheetImportDialog from './dialogs/SheetImportDialog.svelte';
  import AdjustDialog from './dialogs/AdjustDialog.svelte';
  import BrushEditorDialog from './dialogs/BrushEditorDialog.svelte';
  import { ADJUST_TYPES } from '../model/adjust';
  import { EFFECT_GROUPS } from '../model/effects';
  import SmallDialogs from './dialogs/SmallDialogs.svelte';
  import { recentList, type RecentRow, type BackupRow } from '../lib/ipc';
  import { loadFonts } from '../tools/fonts';
  import { broadcast, dockPanelWindow, openPanelWindow, startHub } from './remote';

  let { iconVersion = 0, onDevScreen }: { iconVersion?: number; onDevScreen: () => void } = $props();

  let spaceDown = $state(false);
  let altDown = $state(false);
  let shiftDown = $state(false);
  let ctrlDown = $state(false);
  let newPreset = $state(32);
  let menuBar: { focusFirst: () => void } | undefined = $state();
  let recent = $state<RecentRow[]>([]);
  let layouts = $state<NamedJson[]>([]);
  let backups = $state<BackupRow[]>([]);
  let pasteHandled = false;

  setDevScreen(() => onDevScreen());

  onMount(() => {
    panes.placeNow = placeCanvas;
    return panes.start();
  });
  onMount(() => {
    // start screen, then what changed in this version (once), then the tutorial (once)
    const unseen = unseenNotes(settings.v.notesSeen);
    if (unseen.length) setTimeout(() => (ed.notesOpen = unseen), 500);
    else if (!settings.v.tourDone || (settings.v.tourRev ?? 0) < TOUR_REV) setTimeout(() => ed.startTour(), 700);
    void refreshLists();
    scheduleUpdateCheck();
    (window as unknown as { __bb: unknown }).__bb = { ed, layout, settings, palettes, panes, writeBbpAsync, readBbp, updates }; // handle for automated checks
    if (booted) return;
    booted = true;
    layout.load();
    syncStamps();
    void loadFonts();
    void palettes.load();
    files.startAutosave();
    void onCloseRequested(() => files.confirmQuit());
    void startHub();
    ed.onFrame(broadcast);
    void onFileDrop(
      (f) => void files.openDropped(f),
      (on) => (ui.dropHover = on)
    );
    void onOpenFile((p) => void files.openPath(p));
    void (async () => {
      // started by double-clicking a picture file: open that one
      const launched = await launchFile();
      if (launched) return void (await files.openPath(launched));
      // "last project" start screen
      if (settings.v.startScreen === 'last' && !ed.tabs.length) {
        const r = (await recentList().catch(() => []))[0];
        if (r) await files.openPath(r.path);
      }
    })();
  });

  async function refreshLists() {
    recent = await recentList().catch(() => []);
    layouts = await jsonList('layouts').catch(() => []);
    backups = await files.listBackups(ed.tabs.length ? ed.tab.path : null);
  }
  $effect(() => {
    void ed.active;
    void ed.histRev;
    void layout.savedRev;
    void refreshLists();
  });

  // custom brush pictures follow the settings (also when another window changed them)
  $effect(() => {
    void settings.v.customBrushes;
    syncStamps();
  });

  // panel windows follow every change
  $effect(() => {
    void ed.rev;
    void ed.histRev;
    void ed.active;
    void ed.leftTool, ed.rightTool, ed.leftColor, ed.rightColor, ed.pickerTarget, ed.leftBrush, ed.rightBrush, ed.leftOpts, ed.rightOpts, ed.view, ed.smoothing;
    void ed.selectedLayers;
    void ed.playing;
    broadcast();
  });

  // an animation needs room for the frame strip under the layers: grow a short bottom dock once
  let grewForAnim = false;
  $effect(() => {
    void ed.rev;
    if (grewForAnim || !ed.tabs.length || ed.doc.mode !== 'animation') return;
    grewForAnim = true;
    // the layers panel, when short and wide, grows to about 250 px tall
    const st = [...stacks(layout.l.root)].find((x) => x.tabs.includes('layers'));
    const el = st && document.querySelector<HTMLElement>(`[data-node="${st.id}"]`);
    if (!st || !el || el.offsetWidth < el.offsetHeight || el.offsetHeight >= 250 || el.offsetHeight < 20) return;
    layout.setNodeSize(st.id, (st.size * 250) / el.offsetHeight);
    layout.save();
  });

  // window title and the dirty marker
  $effect(() => {
    void ed.histRev;
    void ed.active;
    void ed.tabs;
    void ed.rev;
    files.updateTitle();
  });

  const cmd = (id: string): MenuItem => ({ kind: 'cmd', id });
  const sep: MenuItem = { kind: 'sep' };

  const menus: Menu[] = [
    {
      key: 'menu.file',
      items: () => [
        cmd('file.new'),
        cmd('file.open'),
        cmd('file.reopen'),
        {
          kind: 'sub',
          label: t('menu.recent'),
          disabled: !recent.length,
          items: () => recent.slice(0, 12).map((r) => ({ kind: 'item', label: r.name, action: () => void files.openPath(r.path) }))
        },
        sep,
        { kind: 'item', label: ed.tabs.length && ed.tab.path ? t('menu.saveNamed', { name: fileNameOf(ed.tab.path) }) : t('menu.save'), shortcut: shortcutText('file.save'), disabled: !ed.tabs.length, action: () => void files.save() },
        cmd('file.saveAs'),
        {
          kind: 'sub',
          label: t('menu.openBackup'),
          disabled: !backups.length,
          items: () =>
            backups.map((b) => {
              const d = new Date(b.savedMs);
              const p = (n: number) => String(n).padStart(2, '0');
              return { kind: 'item' as const, label: `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`, action: () => void files.openBackup(b, ed.doc.name) };
            })
        },
        cmd('file.export'),
        cmd('file.exportAs'),
        {
          kind: 'sub',
          label: t('menu.exportLight'),
          disabled: !ed.tabs.length,
          items: () => [
            { kind: 'item', label: t('menu.exportNormal'), action: () => void files.exportLightMap('normal') },
            { kind: 'item', label: t('menu.exportLightMask'), action: () => void files.exportLightMap('mask') }
          ]
        },
        {
          kind: 'sub',
          label: t('menu.importAnim'),
          items: () => [
            { kind: 'item', label: t('import.gif'), action: () => void files.importAnimation('gif') },
            { kind: 'item', label: t('import.sequence'), action: () => void files.importAnimation('sequence') },
            { kind: 'item', label: t('import.sheet'), action: () => void files.importAnimation('sheet') },
            { kind: 'item', label: t('import.video'), action: () => void files.importAnimation('video') }
          ]
        },
        sep,
        cmd('file.close'),
        cmd('file.home'),
        cmd('file.settings'),
        sep,
        cmd('file.quit')
      ]
    },
    {
      key: 'menu.edit',
      items: () => [
        cmd('edit.undo'),
        cmd('edit.redo'),
        { kind: 'item', label: t('menu.historyPanel'), action: () => layout.show('history') },
        sep,
        cmd('edit.cut'),
        cmd('edit.copy'),
        cmd('edit.paste'),
        cmd('edit.pasteInPlace'),
        cmd('edit.pasteNewLayer'),
        cmd('edit.clear'),
        cmd('edit.fill'),
        cmd('edit.stroke'),
        sep,
        cmd('edit.flipH'),
        cmd('edit.flipV'),
        cmd('edit.makeBrush'),
        sep,
        cmd('edit.shortcuts'),
        cmd('file.settings')
      ]
    },
    {
      key: 'menu.select',
      items: () => [
        cmd('select.all'),
        cmd('select.none'),
        cmd('select.reselect'),
        cmd('select.invert'),
        cmd('select.layerPixels'),
        cmd('select.sameColor'),
        cmd('select.wrap'),
        { kind: 'sub', label: t('menu.modify'), disabled: !ed.tabs.length, items: () => [cmd('select.grow'), cmd('select.shrink'), cmd('select.border'), cmd('select.center')] },
        sep,
        cmd('select.crop')
      ]
    },
    {
      key: 'menu.layer',
      items: () => [
        cmd('layer.new'),
        cmd('layer.newGroup'),
        {
          kind: 'sub',
          label: t('menu.newAdjust'),
          disabled: !ed.tabs.length,
          items: () => ADJUST_TYPES.map((type) => ({ kind: 'item', label: t(`adjust.${type}`), action: () => ed.addAdjustLayer(type) }))
        },
        cmd('layer.newLight'),
        cmd('layer.clip'),
        cmd('layer.group'),
        cmd('layer.ungroup'),
        cmd('layer.duplicate'),
        cmd('layer.delete'),
        sep,
        cmd('layer.mergeDown'),
        cmd('layer.mergeVisible'),
        cmd('layer.lock'),
        cmd('layer.up'),
        cmd('layer.down'),
        sep,
        cmd('layer.props'),
        cmd('layer.canvasSize'),
        cmd('layer.imageSize'),
        {
          kind: 'sub',
          label: t('menu.rotateImage'),
          disabled: !ed.tabs.length,
          items: () => [cmd('layer.rotateCw'), cmd('layer.rotateCcw'), cmd('layer.rotate180'), sep, cmd('layer.flipCanvasH'), cmd('layer.flipCanvasV')]
        },
        {
          kind: 'sub',
          label: t('menu.colorMode'),
          disabled: !ed.tabs.length,
          items: () => [
            { kind: 'item', label: t('colorMode.rgb'), checked: ed.doc.colorMode !== 'indexed', action: () => ed.setColorMode('rgb') },
            { kind: 'item', label: t('colorMode.indexed', { name: palettes.current?.name ?? '' }), checked: ed.doc.colorMode === 'indexed', action: () => ed.setColorMode('indexed', palettes.colors()) },
            { kind: 'item', label: t('colorMode.reapply'), disabled: ed.doc.colorMode !== 'indexed', action: () => ed.setColorMode('indexed', palettes.colors()) }
          ]
        }
      ]
    },
    {
      key: 'menu.frame',
      items: () => [
        cmd('frame.mode'),
        sep,
        cmd('frame.play'),
        {
          kind: 'sub',
          label: t('timeline.loop'),
          disabled: !ed.tabs.length || ed.doc.mode !== 'animation',
          items: () => (['loop', 'pingpong', 'once'] as const).map((m) => ({ kind: 'item', label: t(`timeline.loop_${m}`), checked: ed.loopMode === m, action: () => (ed.loopMode = m) }))
        },
        cmd('frame.prev'),
        cmd('frame.next'),
        cmd('frame.first'),
        cmd('frame.last'),
        sep,
        cmd('frame.new'),
        cmd('frame.duplicate'),
        cmd('frame.delete'),
        cmd('frame.moveLeft'),
        cmd('frame.moveRight'),
        sep,
        cmd('frame.link'),
        cmd('frame.unlink'),
        cmd('frame.onion')
      ]
    },
    {
      key: 'menu.effects',
      items: () =>
        EFFECT_GROUPS.map((g) => ({
          kind: 'sub' as const,
          label: t(`effects.group_${g.group}`),
          disabled: !ed.tabs.length,
          items: () =>
            g.ids.map((id) => ({
              kind: 'item' as const,
              label: t(`effects.${id}`),
              action: () => {
                ed.effectId = id;
                ed.dialog = 'effect';
              }
            }))
        }))
    },
    {
      // extra tools that open only when picked here
      key: 'menu.tools',
      items: () => [cmd('tools.colorShading'), cmd('tools.isoBox')]
    },
    {
      key: 'menu.view',
      items: () => [
        cmd('view.zoomIn'),
        cmd('view.zoomOut'),
        cmd('view.fit'),
        cmd('view.actual'),
        cmd('view.center'),
        sep,
        {
          kind: 'sub',
          label: t('menu.tileMode'),
          items: () =>
            (['off', 'x', 'y', 'both'] as const).map((m) => ({
              kind: 'item',
              label: t(`menu.tile_${m}`),
              checked: ed.tileMode === m,
              action: () => {
                ed.tileMode = m;
                ed.requestRender();
              }
            }))
        },
        cmd('view.gray'),
        cmd('view.flip'),
        cmd('view.maximize'),
        sep,
        cmd('view.multiCanvas'),
        cmd('view.nextCanvas'),
        cmd('view.splitCanvas'),
        cmd('view.splitCanvasDown'),
        cmd('view.lockCanvas'),
        cmd('view.closeCanvas'),
        sep,
        cmd('view.grid'),
        cmd('view.pixelGrid'),
        cmd('view.rulers'),
        cmd('view.guides'),
        cmd('view.mouseGuide'),
        cmd('view.mirrorAxes'),
        cmd('view.clearGuides'),
        { kind: 'sub', label: t('menu.snap'), items: () => [cmd('view.snapGrid'), cmd('view.snapGuides')] },
        sep,
        {
          kind: 'sub',
          label: t('menu.canvasBackground'),
          items: () => [
            { kind: 'item', label: t('menu.bgChecker'), checked: settings.v.canvasBg === 'checker', action: () => settings.set({ canvasBg: 'checker' }) },
            { kind: 'item', label: t('menu.bgWhite'), checked: settings.v.canvasBg === 'solid' && settings.v.canvasBgColor === '#ffffff', action: () => settings.set({ canvasBg: 'solid', canvasBgColor: '#ffffff' }) },
            { kind: 'item', label: t('menu.bgGray'), checked: settings.v.canvasBg === 'solid' && settings.v.canvasBgColor === '#808080', action: () => settings.set({ canvasBg: 'solid', canvasBgColor: '#808080' }) },
            { kind: 'item', label: t('menu.bgBlack'), checked: settings.v.canvasBg === 'solid' && settings.v.canvasBgColor === '#000000', action: () => settings.set({ canvasBg: 'solid', canvasBgColor: '#000000' }) }
          ]
        }
      ]
    },
    {
      key: 'menu.help',
      items: () => [cmd('help.notes'), cmd('help.tour'), cmd('help.shortcuts'), cmd('help.about'), sep, cmd('help.dev')]
    }
,
    {
      key: 'menu.workspace',
      items: () => [
        {
          kind: 'sub',
          label: t('menu.panels'),
          items: () => PANEL_IDS.map((p) => ({ kind: 'item', label: t(`panels.${p}`), checked: layout.isShown(p), action: () => layout.toggle(p) }))
        },
        {
          kind: 'sub',
          label: t('workspace.detach'),
          items: () => PANEL_IDS.map((p) => ({ kind: 'item', label: t(`panels.${p}`), checked: layout.inWindow(p), action: () => (layout.inWindow(p) ? void dockPanelWindow(p) : void openPanelWindow(p)) }))
        },
        { kind: 'item', label: t('workspace.dockAll'), disabled: !layout.l.windows.length, action: () => layout.l.windows.map((w) => w.panel).forEach((p) => void dockPanelWindow(p)) },
        {
          kind: 'sub',
          label: t('menu.toolbarPos'),
          items: () =>
            (['left', 'right', 'top', 'bottom'] as const).map((p) => ({ kind: 'item', label: t(`settings.toolbar_${p}`), checked: layout.l.toolbar === p, action: () => layout.setToolbar(p) }))
        },
        sep,
        { kind: 'head', label: t('layoutMenu.head') },
        { kind: 'item', label: t('layoutMenu.default'), checked: !settings.v.activeLayout, action: () => useDefaultLayout() },
        ...layouts.map((l) => ({
          kind: 'item' as const,
          label: l.name,
          checked: settings.v.activeLayout === l.id,
          action: () => loadLayout(l),
          onDelete: () => void deleteLayout(l),
          deleteLabel: t('layoutMenu.deleteOne', { name: l.name })
        })),
        { kind: 'item', label: t('layoutMenu.saveCurrent'), action: () => (ed.dialog = 'saveLayout') },
        sep,
        { kind: 'item', label: t('layoutMenu.dragPreview'), checked: settings.v.panelDragPreview, action: () => settings.set({ panelDragPreview: !settings.v.panelDragPreview }) },
        cmd('window.lock')
      ]
    }
  ];

  function useDefaultLayout() {
    for (const w of layout.l.windows) void dockPanelWindow(w.panel);
    layout.reset();
    ed.toast('layoutMenu.loaded', { name: t('layoutMenu.default') });
  }

  async function deleteLayout(l: NamedJson) {
    await jsonDelete('layouts', l.id);
    if (settings.v.activeLayout === l.id) settings.set({ activeLayout: '' });
    await refreshLists();
    ed.toast('layoutMenu.deleted', { name: l.name });
  }

  function loadLayout(l: NamedJson) {
    try {
      const next = JSON.parse(l.json);
      // windows that the saved workspace does not have close; the ones it has open again
      for (const w of layout.l.windows) void dockPanelWindow(w.panel);
      layout.apply(next);
      for (const w of layout.l.windows) void openPanelWindow(w.panel, w);
      settings.set({ activeLayout: l.id });
      ed.toast('layoutMenu.loaded', { name: l.name });
    } catch {
      ed.toast('layoutMenu.broken');
    }
  }

  function typing(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  }

  function onKeydown(e: KeyboardEvent) {
    shiftDown = e.shiftKey;
    ctrlDown = e.ctrlKey || e.metaKey;
    if (e.isComposing) return;
    if (e.key === 'F10') {
      e.preventDefault();
      menuBar?.focusFirst();
      return;
    }
    if (e.key === 'Alt') {
      altDown = true;
      e.preventDefault(); // keep Windows from moving focus to a window menu
      return;
    }
    if (ed.dialog || ui.ask || typing(e.target)) return;
    if (e.key === ' ') {
      spaceDown = true;
      e.preventDefault();
      return;
    }
    const combo = comboOf(e);
    // Ctrl+V: the paste event carries images copied in other programs; fall back after a moment
    if (combo === 'Ctrl+Alt+V') {
      e.preventDefault();
      void files.pasteFromSystem(false, null, true);
      return;
    }
    if (combo === 'Ctrl+V' || combo === 'Ctrl+Shift+V') {
      pasteHandled = false;
      const asNew = combo === 'Ctrl+Shift+V';
      setTimeout(() => {
        if (!pasteHandled) void files.pasteFromSystem(asNew);
      }, 60);
      pasteNew = asNew;
      return;
    }
    if (dispatchKey(e)) e.preventDefault();
  }
  let pasteNew = false;

  function onPaste(e: ClipboardEvent) {
    if (ed.dialog || typing(e.target)) return;
    pasteHandled = true;
    e.preventDefault();
    const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/')) ?? null;
    void files.pasteFromSystem(pasteNew, ed.clipFresh ? null : file);
    pasteNew = false;
  }

  function onKeyup(e: KeyboardEvent) {
    shiftDown = e.shiftKey;
    ctrlDown = e.ctrlKey || e.metaKey;
    if (e.key === ' ') spaceDown = false;
    if (e.key === 'Alt') {
      altDown = false;
      e.preventDefault();
    }
  }

  function openNew(size: number) {
    newPreset = size || 32;
    ed.dialog = 'new';
  }

  const tb = $derived(layout.l.toolbar);
  const closeDialog = () => {
    ed.dialog = null;
    void refreshLists();
  };
  void COMMANDS;
</script>

<svelte:window
  onpointermove={(e) => layout.trackPointer(e.clientX, e.clientY)}
  onpointerdowncapture={(e) => {
    // pressing anywhere else finishes a field being typed in (no Enter needed): some places
    // (the canvas, sliders) keep focus from moving, so the field would never notice otherwise
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body) return;
    const typingField = (a.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes((a as HTMLInputElement).type)) || (a.tagName === 'TEXTAREA' && !a.classList.contains('textin'));
    if (typingField && !a.contains(e.target as Node)) a.blur();
  }}
  onkeydown={onKeydown}
  onkeyup={onKeyup}
  onpaste={onPaste}
  onblur={() => {
    spaceDown = altDown = shiftDown = ctrlDown = false;
    files.onWindowBlur();
  }}
  onfocus={() => void refreshLists()} />

<div class="win">
  <MenuBar bind:this={menuBar} {menus} />
  {#if ed.screen === 'home' || !ed.tabs.length}
    <div class="homewrap"><StartHome onnew={openNew} /></div>
  {:else}
    <TabBar />
    <OptionsBar />
    <div class="main {tb}">
      {#if tb === 'left' || tb === 'top'}<div class="tools {tb === 'top' ? 'h t' : 'v l'}"><ToolBar {iconVersion} horizontal={tb === 'top'} /></div>{/if}
      <div class="dockroot" class:maxcanvas={layout.maximized === 'canvas'} bind:this={rootEl} data-node={layout.l.root.id}>
        <div class="tree"><DockNode node={layout.l.root} /></div>
        <div
          class="canvashost"
          data-drop-stack={layout.canvasStack?.id}
          data-canvas="1"
          style:left="{canvasBox.x}px"
          style:top="{canvasBox.y}px"
          style:width="{canvasBox.w}px"
          style:height="{canvasBox.h}px">
          <Canvas {spaceDown} {altDown} {shiftDown} {ctrlDown} />
        </div>
        {#if (layout.drag || layout.docDrag) && dropBox}
          <div class="dropbox" style:left="{dropBox.x}px" style:top="{dropBox.y}px" style:width="{dropBox.w}px" style:height="{dropBox.h}px"></div>
        {/if}
      </div>
      {#if tb === 'right' || tb === 'bottom'}<div class="tools {tb === 'bottom' ? 'h b' : 'v r'}"><ToolBar {iconVersion} horizontal={tb === 'bottom'} /></div>{/if}
    </div>
    <StatusBar />
  {/if}
  {#if ed.toastText}
    <div class="toast" role="status">
      {ed.toastText}
      {#if ed.toastAction}
        {@const a = ed.toastAction}
        <button class="toastbtn" onclick={() => a.run()}>{a.label}</button>
      {/if}
    </div>
  {/if}
  {#if ui.dropHover}
    <div class="drop"><span>{t('files.dropHere')}</span></div>
  {/if}
</div>

{#if ed.notesOpen}
  <PatchNotes
    versions={ed.notesOpen}
    onclose={() => {
      const first = settings.v.notesSeen !== APP_VERSION;
      ed.notesOpen = null;
      settings.set({ notesSeen: APP_VERSION });
      if (first && (!settings.v.tourDone || (settings.v.tourRev ?? 0) < TOUR_REV)) setTimeout(() => ed.startTour(), 200);
    }} />
{/if}

{#if updates.found && updates.open && updates.progress === null && !ed.notesOpen && !ed.tourOpen}
  <UpdateDialog />
{/if}
{#if updates.progress !== null}
  <UpdateOverlay />
{/if}

{#if ed.tourOpen}
  <Tour
    onclose={() => {
      ed.tourOpen = false;
      settings.set({ tourDone: true, tourRev: TOUR_REV });
    }} />
{/if}

{#if ed.dialog === 'new'}
  <NewDocDialog onclose={closeDialog} preset={newPreset} />
{:else if ed.dialog === 'canvasSize' && ed.tabs.length}
  <CanvasSizeDialog onclose={closeDialog} />
{:else if ed.dialog === 'imageSize' && ed.tabs.length}
  <ImageSizeDialog onclose={closeDialog} />
{:else if ed.dialog === 'props' && ed.tabs.length}
  <PropsDialog onclose={closeDialog} />
{:else if ed.dialog === 'export' && ed.tabs.length}
  <ExportDialog onclose={closeDialog} />
{:else if ed.dialog === 'isoBox' && ed.tabs.length}
  <IsoBoxDialog onclose={closeDialog} />
{:else if ed.dialog === 'effect' && ed.tabs.length}
  {#key ed.effectId}<EffectDialog id={ed.effectId} onclose={closeDialog} />{/key}
{:else if ed.dialog === 'adjust' && ed.tabs.length && ed.activeNode?.kind === 'adjust'}
  {#key ed.doc.activeLayerId}<AdjustDialog onclose={closeDialog} />{/key}
{:else if ed.dialog === 'brushEditor' && ed.brushEdit}
  <BrushEditorDialog onclose={closeDialog} />
{:else if ed.dialog === 'sheetImport' && ed.sheetImport}
  <SheetImportDialog onclose={closeDialog} />
{:else if ed.dialog === 'settings'}
  <SettingsDialog onclose={closeDialog} />
{:else if ed.dialog === 'grow' || ed.dialog === 'shrink' || ed.dialog === 'border' || ed.dialog === 'about' || ed.dialog === 'shortcuts' || ed.dialog === 'saveLayout' || ed.dialog === 'labels'}
  <SmallDialogs kind={ed.dialog} onclose={closeDialog} />
{/if}
{#if ui.ask}
  <SmallDialogs kind="ask" onclose={() => ui.ask?.resolve('cancel')} />
{/if}

<style>
  .win {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .homewrap {
    flex: 1;
    min-height: 0;
  }
  .main {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .main.top,
  .main.bottom {
    flex-direction: column;
  }
  .dockroot {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
  }
  .tree {
    flex: 1;
    display: flex;
    min-width: 0;
    min-height: 0;
  }
  .canvashost {
    position: absolute;
    z-index: 2;
  }
  /* ` on the canvas: the panels step aside (kept alive, just not shown) */
  .dockroot.maxcanvas .tree {
    visibility: hidden;
  }
  .dropbox {
    position: absolute;
    z-index: 80;
    pointer-events: none;
    border: 2px solid var(--ui-accent);
    border-radius: 4px;
    background: color-mix(in srgb, var(--ui-accent) 26%, transparent);
    transition:
      left 0.08s,
      top 0.08s,
      width 0.08s,
      height 0.08s;
  }
  .tools {
    flex: none;
    background: var(--ui-panel);
  }
  .tools.v {
    width: calc(var(--ui-tool-size) + 8px);
  }
  .tools.l {
    border-right: 1px solid var(--ui-border);
  }
  .tools.r {
    border-left: 1px solid var(--ui-border);
  }
  .tools.t {
    border-bottom: 1px solid var(--ui-border);
  }
  .tools.b {
    border-top: 1px solid var(--ui-border);
  }
  .toast {
    position: absolute;
    left: 50%;
    bottom: 40px;
    transform: translateX(-50%);
    padding: 6px 14px;
    background: var(--ui-panel-head);
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    pointer-events: none;
    z-index: 120;
    max-width: 80%;
  }
  .drop {
    position: absolute;
    inset: 8px;
    z-index: 130;
    display: grid;
    place-items: center;
    border: 2px dashed var(--ui-accent);
    border-radius: 10px;
    background: color-mix(in srgb, var(--ui-bg) 70%, transparent);
    pointer-events: none;
    font-size: 1.2em;
  }
  .toastbtn {
    margin-left: 10px;
    padding: 2px 10px;
    border-radius: 4px;
    border: 1px solid var(--ui-accent);
    background: transparent;
    color: var(--ui-accent);
    pointer-events: auto;
  }
</style>
