<script lang="ts">
  // The editing window: menu, options bar, tool bar, canvas, right panels, status bar.
  import { t } from '../i18n';
  import { editor as ed, TOOLS, type ShapeKind } from './editor.svelte';
  import MenuBar, { type MenuItem } from './MenuBar.svelte';
  import OptionsBar from './OptionsBar.svelte';
  import ToolBar from './ToolBar.svelte';
  import Canvas from './Canvas.svelte';
  import ColorPanel from './ColorPanel.svelte';
  import PalettePanel from './PalettePanel.svelte';
  import LayerPanel from './LayerPanel.svelte';
  import StatusBar from './StatusBar.svelte';
  import NewDocDialog from './NewDocDialog.svelte';

  let { iconVersion = 0, onDevScreen }: { iconVersion?: number; onDevScreen: () => void } = $props();

  let showNew = $state(false);
  let spaceDown = $state(false);
  let altDown = $state(false);
  let menuBar: { focusFirst: () => void } | undefined = $state();

  const later = 'menu.later';
  const nextStep = 'menu.nextStep';

  const menus: { key: string; items: MenuItem[] }[] = [
    {
      key: 'menu.file',
      items: [
        { key: 'menu.new', shortcut: 'Ctrl+N', action: () => (showNew = true) },
        { key: 'menu.open', shortcut: 'Ctrl+O', stage: nextStep },
        { key: 'menu.save', shortcut: 'Ctrl+S', stage: nextStep },
        { key: 'menu.saveAs', shortcut: 'Ctrl+Shift+S', stage: nextStep },
        { key: 'menu.export', shortcut: 'Ctrl+E', stage: nextStep },
        { key: 'menu.exportAs', shortcut: 'Ctrl+Shift+E', stage: nextStep },
        { kind: 'sep' },
        { key: 'menu.import', stage: later },
        { key: 'menu.settings', stage: nextStep }
      ]
    },
    {
      key: 'menu.edit',
      items: [
        { key: 'menu.undo', shortcut: 'Ctrl+Z', action: () => ed.undo() },
        { key: 'menu.redo', shortcut: 'Ctrl+Y', action: () => ed.redo() },
        { kind: 'sep' },
        { key: 'menu.cut', shortcut: 'Ctrl+X', stage: nextStep },
        { key: 'menu.copy', shortcut: 'Ctrl+C', stage: nextStep },
        { key: 'menu.paste', shortcut: 'Ctrl+V', stage: nextStep },
        { key: 'menu.shortcuts', stage: nextStep }
      ]
    },
    {
      key: 'menu.select',
      items: [
        { key: 'menu.selectAll', shortcut: 'Ctrl+A', stage: nextStep },
        { key: 'menu.deselect', shortcut: 'Ctrl+D', stage: nextStep },
        { key: 'menu.invert', shortcut: 'Ctrl+Shift+I', stage: nextStep }
      ]
    },
    {
      key: 'menu.layer',
      items: [
        { key: 'menu.newLayer', shortcut: 'Ctrl+Shift+N', action: () => ed.addLayer() },
        { key: 'menu.duplicateLayer', shortcut: 'Ctrl+J', action: () => ed.duplicateLayer() },
        { key: 'menu.deleteLayer', action: () => ed.deleteLayer() },
        { key: 'menu.layerUp', action: () => ed.moveLayer(1) },
        { key: 'menu.layerDown', action: () => ed.moveLayer(-1) },
        { kind: 'sep' },
        { key: 'menu.newGroup', shortcut: 'Ctrl+G', stage: nextStep },
        { key: 'menu.mergeDown', shortcut: 'Ctrl+Alt+E', stage: nextStep },
        { kind: 'sep' },
        { key: 'menu.canvasSize', stage: nextStep },
        { key: 'menu.imageSize', stage: nextStep }
      ]
    },
    {
      key: 'menu.effects',
      items: [
        { key: 'menu.effectsTransform', stage: later },
        { key: 'menu.effectsColor', stage: later },
        { key: 'menu.effectsOutline', stage: later },
        { key: 'menu.effectsShadow', stage: later }
      ]
    },
    {
      key: 'menu.view',
      items: [
        { key: 'menu.zoomIn', shortcut: 'Ctrl+=', action: () => ed.zoomStep(1) },
        { key: 'menu.zoomOut', shortcut: 'Ctrl+-', action: () => ed.zoomStep(-1) },
        { key: 'menu.fit', shortcut: 'Ctrl+0', action: () => ed.fit() },
        { key: 'menu.actualSize', shortcut: 'Ctrl+1', action: () => ed.zoomTo(1) },
        { key: 'menu.center', shortcut: 'Shift+B', action: () => ed.center() },
        { kind: 'sep' },
        { key: 'menu.pixelGrid', shortcut: 'Ctrl+H', checked: () => ed.showPixelGrid, action: () => (ed.showPixelGrid = !ed.showPixelGrid) },
        { key: 'menu.mirrorAxes', checked: () => ed.mirror.showAxes, action: () => (ed.mirror = { ...ed.mirror, showAxes: !ed.mirror.showAxes }) },
        { kind: 'sep' },
        { key: 'menu.bgChecker', checked: () => ed.background.mode === 'checker', action: () => (ed.background = { ...ed.background, mode: 'checker' }) },
        { key: 'menu.bgWhite', checked: () => ed.background.mode === 'solid' && ed.background.color[0] === 255, action: () => (ed.background = { ...ed.background, mode: 'solid', color: [255, 255, 255] }) },
        { key: 'menu.bgGray', checked: () => ed.background.mode === 'solid' && ed.background.color[0] === 128, action: () => (ed.background = { ...ed.background, mode: 'solid', color: [128, 128, 128] }) },
        { key: 'menu.bgBlack', checked: () => ed.background.mode === 'solid' && ed.background.color[0] === 0, action: () => (ed.background = { ...ed.background, mode: 'solid', color: [0, 0, 0] }) }
      ]
    },
    {
      key: 'menu.window',
      items: [
        { key: 'menu.layouts', stage: nextStep },
        { key: 'menu.lockPanels', stage: nextStep }
      ]
    },
    {
      key: 'menu.help',
      items: [
        { key: 'menu.shortcutList', stage: nextStep },
        { key: 'menu.devScreen', action: () => onDevScreen() },
        { key: 'menu.about', stage: nextStep }
      ]
    }
  ];

  const SHAPE_KEYS: ShapeKind[] = ['line', 'rect', 'ellipse', 'polygon', 'star'];

  function typing(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.isComposing || showNew) return;
    if (e.key === 'F10') {
      e.preventDefault();
      menuBar?.focusFirst();
      return;
    }
    if (typing(e.target)) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key;
    const code = e.code;

    if (k === ' ') {
      spaceDown = true;
      e.preventDefault();
      return;
    }
    if (k === 'Alt') {
      altDown = true;
      e.preventDefault(); // keep Windows from moving focus to a window menu
      return;
    }

    if (ctrl) {
      const lower = k.toLowerCase();
      const actions: Record<string, () => void> = {
        z: () => (e.shiftKey ? ed.redo() : ed.undo()),
        y: () => ed.redo(),
        n: () => (e.shiftKey ? ed.addLayer() : (showNew = true)),
        j: () => ed.duplicateLayer(),
        '=': () => ed.zoomStep(1),
        '+': () => ed.zoomStep(1),
        '-': () => ed.zoomStep(-1),
        '0': () => ed.fit(),
        '1': () => ed.zoomTo(1),
        h: () => (ed.showPixelGrid = !ed.showPixelGrid)
      };
      const fn = actions[lower];
      if (fn) {
        e.preventDefault();
        fn();
      }
      return;
    }

    // Shift+B: centre the canvas. Shift+[ / ]: right-button brush size.
    if (e.shiftKey && code === 'KeyB') {
      e.preventDefault();
      ed.center();
      return;
    }
    if (code === 'BracketLeft' || code === 'BracketRight') {
      e.preventDefault();
      const side = e.shiftKey ? 'right' : 'left';
      ed.setBrush(side, { size: ed.brushFor(side).size + (code === 'BracketRight' ? 1 : -1) });
      ed.toast('brush.sizeToast', { side: t(side === 'left' ? 'status.left' : 'status.right'), size: ed.brushFor(side).size });
      return;
    }
    if (code === 'KeyX' && !e.altKey) {
      ed.swapColors();
      return;
    }
    // Shape kind 1-5 while the shape brush is active
    if (ed.leftTool === 'shape' && /^Digit[1-5]$/.test(code)) {
      ed.shapeKind = SHAPE_KEYS[Number(code.slice(5)) - 1];
      return;
    }
    // Tool keys: letter = left button, Alt + letter = right button
    if (/^Key[A-Z]$/.test(code) && !e.shiftKey) {
      const letter = code.slice(3);
      const tool = TOOLS.find((x) => x.key === letter);
      if (tool) {
        e.preventDefault();
        ed.setTool(tool.id, e.altKey ? 'right' : 'left');
        if (e.altKey && tool.ready) ed.toast('tools.assignedRight', { name: t(`tools.${tool.id}`) });
      }
    }
  }

  function onKeyup(e: KeyboardEvent) {
    if (e.key === ' ') spaceDown = false;
    if (e.key === 'Alt') {
      altDown = false;
      e.preventDefault();
    }
  }
</script>

<svelte:window
  onkeydown={onKeydown}
  onkeyup={onKeyup}
  onblur={() => {
    spaceDown = false;
    altDown = false;
  }} />

<div class="win">
  <div class="menu"><MenuBar bind:this={menuBar} {menus} /></div>
  <div class="opts"><OptionsBar /></div>
  <div class="tools"><ToolBar {iconVersion} /></div>
  <div class="canvas"><Canvas {spaceDown} {altDown} /></div>
  <aside class="side">
    <ColorPanel />
    <PalettePanel />
    <LayerPanel />
  </aside>
  <div class="status"><StatusBar /></div>
  {#if ed.toastText}
    <div class="toast" role="status">{ed.toastText}</div>
  {/if}
</div>
{#if showNew}
  <NewDocDialog onclose={() => (showNew = false)} />
{/if}

<style>
  .win {
    position: relative;
    height: 100%;
    display: grid;
    grid-template-columns: calc(var(--ui-tool-size) + 8px) minmax(0, 1fr) 260px;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    grid-template-areas:
      'menu menu menu'
      'opts opts opts'
      'tools canvas side'
      'status status status';
  }
  .menu {
    grid-area: menu;
  }
  .opts {
    grid-area: opts;
    position: relative;
    z-index: 5;
  }
  .tools {
    grid-area: tools;
    min-height: 0;
  }
  .canvas {
    grid-area: canvas;
    min-width: 0;
    min-height: 0;
  }
  .side {
    grid-area: side;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--ui-panel);
    border-left: 1px solid var(--ui-border);
    overflow: hidden;
  }
  .status {
    grid-area: status;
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
    z-index: 20;
  }
</style>
