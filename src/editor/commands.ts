// Every action the user can run from a menu or a key (SPEC 5). Keys can be changed in Settings;
// settings.shortcuts holds the overrides. Tool keys follow the rule "Alt + tool key = right button".
import { t } from '../i18n';
import { APP_VERSION, NOTE_VERSIONS, newer } from './patchNotes';
import { editor as ed, TOOLS, type ShapeKind, type ToolId } from './state.svelte';
import { settings } from './settings.svelte';
import { layout, PANEL_IDS, type PanelId } from './layout.svelte';
import { panes } from './panes.svelte';
import * as files from './fileOps';

export type Command = {
  id: string;
  label: string; // i18n key
  group: string; // i18n key of the group in the shortcut list
  keys: string[]; // default keys
  run: () => void;
  enabled?: () => boolean;
  checked?: () => boolean;
};

const hasDoc = () => ed.tabs.length > 0;
const hasSel = () => hasDoc() && !!ed.doc.selection;
const isAnim = () => hasDoc() && ed.doc.mode === 'animation';
/** Ctrl+A a second time clears the selection. */
const isAllSelected = () => {
  const b = ed.doc.selection?.bounds;
  return !!b && b.x === 0 && b.y === 0 && b.w === ed.doc.width && b.h === ed.doc.height && ed.doc.selection!.mask.every((v) => v === 1);
};

let devScreen = () => {};
export function setDevScreen(fn: () => void): void {
  devScreen = fn;
}

const SHAPES: ShapeKind[] = ['line', 'rect', 'ellipse', 'polygon', 'star'];

function toolCommands(): Command[] {
  return TOOLS.map((x) => ({
    id: `tool.${x.id}`,
    label: `tools.${x.id}`,
    group: 'shortcuts.groupTools',
    keys: x.key ? [x.key] : [],
    run: () => {
      // the shape key again while the shape tool is in hand: next shape (line, rect, ellipse, polygon, star)
      if (x.id === 'shape' && ed.leftTool === 'shape') {
        const next = SHAPES[(SHAPES.indexOf(ed.opts('left').shapeKind) + 1) % SHAPES.length];
        ed.setOpts('left', { shapeKind: next });
        ed.toast(`shape.key${next[0].toUpperCase()}${next.slice(1)}`);
        return;
      }
      ed.setTool(x.id as ToolId, 'left');
    }
  }));
}

export const COMMANDS: Command[] = [
  // file
  { id: 'file.new', label: 'menu.new', group: 'menu.file', keys: ['Ctrl+N'], run: () => (ed.dialog = 'new') },
  { id: 'file.open', label: 'menu.open', group: 'menu.file', keys: ['Ctrl+O'], run: () => void files.openDialog() },
  { id: 'file.save', label: 'menu.save', group: 'menu.file', keys: ['Ctrl+S'], run: () => void files.save(), enabled: hasDoc },
  { id: 'file.saveAs', label: 'menu.saveAs', group: 'menu.file', keys: ['Ctrl+Shift+S'], run: () => void files.save(ed.tab, true), enabled: hasDoc },
  { id: 'file.export', label: 'menu.export', group: 'menu.file', keys: ['Ctrl+E'], run: () => void files.quickExport(false), enabled: hasDoc },
  { id: 'file.exportAs', label: 'menu.exportAs', group: 'menu.file', keys: ['Ctrl+Shift+E'], run: () => void files.quickExport(true), enabled: hasDoc },
  { id: 'file.reopen', label: 'menu.reopen', group: 'menu.file', keys: ['Ctrl+Shift+T'], run: () => void files.reopenLast() },
  { id: 'file.close', label: 'menu.close', group: 'menu.file', keys: ['Ctrl+W'], run: () => void files.closeTab(), enabled: hasDoc },
  { id: 'file.home', label: 'menu.home', group: 'menu.file', keys: [], run: () => (ed.screen = 'home') },
  { id: 'file.settings', label: 'menu.settings', group: 'menu.file', keys: ['Ctrl+,'], run: () => (ed.dialog = 'settings') },
  { id: 'file.quit', label: 'menu.quit', group: 'menu.file', keys: ['Ctrl+Q'], run: () => void files.quit() },
  // edit
  { id: 'edit.undo', label: 'menu.undo', group: 'menu.edit', keys: ['Ctrl+Z'], run: () => ed.undo(), enabled: () => hasDoc() && ed.history.canUndo },
  { id: 'edit.redo', label: 'menu.redo', group: 'menu.edit', keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], run: () => ed.redo(), enabled: () => hasDoc() && ed.history.canRedo },
  { id: 'edit.cut', label: 'menu.cut', group: 'menu.edit', keys: ['Ctrl+X'], run: () => void files.copyToSystem(true), enabled: hasDoc },
  { id: 'edit.copy', label: 'menu.copy', group: 'menu.edit', keys: ['Ctrl+C'], run: () => void files.copyToSystem(false), enabled: hasDoc },
  { id: 'edit.paste', label: 'menu.paste', group: 'menu.edit', keys: ['Ctrl+V'], run: () => void files.pasteFromSystem(false) },
  { id: 'edit.pasteInPlace', label: 'menu.pasteInPlace', group: 'menu.edit', keys: ['Ctrl+Alt+V'], run: () => void files.pasteFromSystem(false, null, true), enabled: hasDoc },
  { id: 'edit.pasteNewLayer', label: 'menu.pasteNewLayer', group: 'menu.edit', keys: ['Ctrl+Shift+V'], run: () => void files.pasteFromSystem(true), enabled: hasDoc },
  { id: 'edit.clear', label: 'menu.clear', group: 'menu.edit', keys: ['Delete', 'Backspace'], run: () => (ed.focusArea === 'timeline' && !ed.doc.selection ? ed.deleteFrames() : ed.focusArea === 'layers' && !ed.doc.selection ? ed.deleteLayer() : ed.clearSelectionPixels()), enabled: hasDoc },
  { id: 'edit.fill', label: 'menu.fill', group: 'menu.edit', keys: [], run: () => ed.fillSelection('left'), enabled: hasDoc },
  { id: 'edit.stroke', label: 'menu.strokeSelection', group: 'menu.edit', keys: [], run: () => ed.strokeSelection('left'), enabled: hasSel },
  { id: 'edit.makeBrush', label: 'menu.makeBrush', group: 'menu.edit', keys: ['Ctrl+B'], run: () => ed.makeBrush(), enabled: hasDoc },
  { id: 'edit.flipH', label: 'menu.flipH', group: 'menu.edit', keys: ['Shift+H'], run: () => ed.flip('h'), enabled: hasDoc },
  { id: 'edit.flipV', label: 'menu.flipV', group: 'menu.edit', keys: ['Shift+V'], run: () => ed.flip('v'), enabled: hasDoc },
  { id: 'edit.nudgeLeft', label: 'edit.nudgeLeft', group: 'menu.edit', keys: ['Left'], run: () => nudge(-1, 0), enabled: hasDoc },
  { id: 'edit.nudgeRight', label: 'edit.nudgeRight', group: 'menu.edit', keys: ['Right'], run: () => nudge(1, 0), enabled: hasDoc },
  { id: 'edit.nudgeUp', label: 'edit.nudgeUp', group: 'menu.edit', keys: ['Up'], run: () => nudge(0, -1), enabled: hasDoc },
  { id: 'edit.nudgeDown', label: 'edit.nudgeDown', group: 'menu.edit', keys: ['Down'], run: () => nudge(0, 1), enabled: hasDoc },
  { id: 'edit.nudgeLeft10', label: 'edit.nudgeLeft10', group: 'menu.edit', keys: ['Shift+Left'], run: () => nudge(-10, 0), enabled: hasDoc },
  { id: 'edit.nudgeRight10', label: 'edit.nudgeRight10', group: 'menu.edit', keys: ['Shift+Right'], run: () => nudge(10, 0), enabled: hasDoc },
  { id: 'edit.nudgeUp10', label: 'edit.nudgeUp10', group: 'menu.edit', keys: ['Shift+Up'], run: () => nudge(0, -10), enabled: hasDoc },
  { id: 'edit.nudgeDown10', label: 'edit.nudgeDown10', group: 'menu.edit', keys: ['Shift+Down'], run: () => nudge(0, 10), enabled: hasDoc },
  { id: 'edit.shortcuts', label: 'menu.shortcuts', group: 'menu.edit', keys: [], run: () => openSettings('shortcuts') },
  // select
  { id: 'select.all', label: 'menu.selectAll', group: 'menu.select', keys: ['Ctrl+A'], run: () => (isAllSelected() ? ed.deselect() : ed.selectAll()), enabled: hasDoc },
  { id: 'select.none', label: 'menu.deselect', group: 'menu.select', keys: ['Ctrl+D'], run: () => ed.deselect(), enabled: hasSel },
  { id: 'select.reselect', label: 'menu.reselect', group: 'menu.select', keys: ['Ctrl+Shift+D'], run: () => ed.reselect(), enabled: hasDoc },
  { id: 'select.invert', label: 'menu.invert', group: 'menu.select', keys: ['Ctrl+I', 'Ctrl+Shift+I'], run: () => ed.invertSelection(), enabled: hasDoc },
  { id: 'select.grow', label: 'menu.grow', group: 'menu.select', keys: [], run: () => (ed.dialog = 'grow'), enabled: hasSel },
  { id: 'select.shrink', label: 'menu.shrink', group: 'menu.select', keys: [], run: () => (ed.dialog = 'shrink'), enabled: hasSel },
  { id: 'select.border', label: 'menu.border', group: 'menu.select', keys: [], run: () => (ed.dialog = 'border'), enabled: hasSel },
  { id: 'select.sameColor', label: 'menu.sameColor', group: 'menu.select', keys: [], run: () => ed.selectSameColor('left'), enabled: hasDoc },
  { id: 'select.layerPixels', label: 'menu.layerPixels', group: 'menu.select', keys: ['Ctrl+T'], run: () => ed.selectLayerPixels(ed.doc.activeLayerId), enabled: hasDoc },
  { id: 'select.center', label: 'menu.centerSelection', group: 'menu.select', keys: [], run: () => ed.centerSelection(), enabled: hasDoc },
  { id: 'select.wrap', label: 'menu.wrapStrokes', group: 'menu.select', keys: [], run: () => (ed.wrapStrokes = !ed.wrapStrokes), checked: () => ed.wrapStrokes },
  { id: 'select.crop', label: 'menu.crop', group: 'menu.select', keys: [], run: () => ed.cropToSelection(), enabled: hasSel },
  // layer
  { id: 'layer.new', label: 'menu.newLayer', group: 'menu.layer', keys: ['Ctrl+Shift+N'], run: () => ed.addLayer(), enabled: hasDoc },
  { id: 'layer.newGroup', label: 'menu.newGroup', group: 'menu.layer', keys: [], run: () => ed.addGroup(), enabled: hasDoc },
  { id: 'layer.newLight', label: 'menu.newLight', group: 'menu.layer', keys: ['Ctrl+Shift+L'], run: () => ed.addLightLayer(), enabled: hasDoc },
  { id: 'layer.group', label: 'menu.group', group: 'menu.layer', keys: ['Ctrl+G'], run: () => ed.groupSelected(), enabled: hasDoc },
  { id: 'layer.ungroup', label: 'menu.ungroup', group: 'menu.layer', keys: ['Ctrl+Shift+G'], run: () => ed.ungroup(), enabled: hasDoc },
  { id: 'layer.duplicate', label: 'menu.duplicateLayer', group: 'menu.layer', keys: ['Ctrl+J'], run: () => ed.duplicateLayer(), enabled: hasDoc },
  { id: 'layer.delete', label: 'menu.deleteLayer', group: 'menu.layer', keys: [], run: () => ed.deleteLayer(), enabled: hasDoc },
  { id: 'layer.mergeDown', label: 'menu.mergeDown', group: 'menu.layer', keys: ['Ctrl+Alt+E'], run: () => ed.mergeDown(), enabled: hasDoc },
  { id: 'layer.mergeVisible', label: 'menu.mergeVisible', group: 'menu.layer', keys: ['Ctrl+Shift+Alt+E'], run: () => ed.mergeVisible(), enabled: hasDoc },
  { id: 'layer.lock', label: 'menu.lockLayer', group: 'menu.layer', keys: [], run: () => ed.toggleLock(ed.doc.activeLayerId), enabled: hasDoc },
  { id: 'layer.up', label: 'menu.layerUp', group: 'menu.layer', keys: ['Ctrl+]'], run: () => ed.moveLayer(1), enabled: hasDoc },
  { id: 'layer.down', label: 'menu.layerDown', group: 'menu.layer', keys: ['Ctrl+['], run: () => ed.moveLayer(-1), enabled: hasDoc },
  { id: 'layer.props', label: 'menu.props', group: 'menu.layer', keys: [], run: () => (ed.dialog = 'props'), enabled: hasDoc },
  { id: 'layer.canvasSize', label: 'menu.canvasSize', group: 'menu.layer', keys: ['Ctrl+Alt+C'], run: () => (ed.dialog = 'canvasSize'), enabled: hasDoc },
  { id: 'layer.imageSize', label: 'menu.imageSize', group: 'menu.layer', keys: ['Ctrl+Alt+I'], run: () => (ed.dialog = 'imageSize'), enabled: hasDoc },
  { id: 'layer.rotateCw', label: 'menu.rotateCw', group: 'menu.layer', keys: [], run: () => ed.rotateCanvas('cw'), enabled: hasDoc },
  { id: 'layer.rotateCcw', label: 'menu.rotateCcw', group: 'menu.layer', keys: [], run: () => ed.rotateCanvas('ccw'), enabled: hasDoc },
  { id: 'layer.rotate180', label: 'menu.rotate180', group: 'menu.layer', keys: [], run: () => ed.rotateCanvas('180'), enabled: hasDoc },
  { id: 'layer.flipCanvasH', label: 'menu.flipCanvasH', group: 'menu.layer', keys: [], run: () => ed.flipCanvas('h'), enabled: hasDoc },
  { id: 'layer.clip', label: 'layers.clipToggle', group: 'menu.layer', keys: ['Ctrl+Alt+G'], run: () => ed.toggleClip(), enabled: () => hasDoc() && ed.hasLayers, checked: () => hasDoc() && !!ed.activeNode?.clip },
  { id: 'layer.maskAdd', label: 'mask.addReveal', group: 'menu.layer', keys: [], run: () => ed.addMask('reveal'), enabled: () => hasDoc() && ed.hasLayers && !ed.activeNode?.mask },
  { id: 'layer.maskAddHide', label: 'mask.addHide', group: 'menu.layer', keys: [], run: () => ed.addMask('hide'), enabled: () => hasDoc() && ed.hasLayers && !ed.activeNode?.mask },
  { id: 'layer.maskAddSel', label: 'mask.addSelection', group: 'menu.layer', keys: [], run: () => ed.addMask('selection'), enabled: () => hasDoc() && ed.hasLayers && !ed.activeNode?.mask && !!ed.doc.selection },
  { id: 'layer.maskEdit', label: 'mask.editToggle', group: 'menu.layer', keys: ['Ctrl+\\'], run: () => (ed.maskEdit = !ed.maskEdit), enabled: () => hasDoc() && !!ed.activeNode?.mask, checked: () => hasDoc() && ed.maskEdit },
  { id: 'layer.maskToggle', label: 'mask.toggle', group: 'menu.layer', keys: [], run: () => ed.toggleMask(), enabled: () => hasDoc() && !!ed.activeNode?.mask, checked: () => hasDoc() && !!ed.activeNode?.mask?.enabled },
  { id: 'layer.maskInvert', label: 'mask.invert', group: 'menu.layer', keys: [], run: () => ed.invertMask(), enabled: () => hasDoc() && !!ed.activeNode?.mask },
  { id: 'layer.maskApply', label: 'mask.apply', group: 'menu.layer', keys: [], run: () => ed.applyMask(), enabled: () => hasDoc() && ed.activeNode?.kind === 'pixel' && !!ed.activeNode?.mask },
  { id: 'layer.maskDelete', label: 'mask.delete', group: 'menu.layer', keys: [], run: () => ed.deleteMask(), enabled: () => hasDoc() && !!ed.activeNode?.mask },
  { id: 'layer.flipCanvasV', label: 'menu.flipCanvasV', group: 'menu.layer', keys: [], run: () => ed.flipCanvas('v'), enabled: hasDoc },
  // brush preset slots
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(
    (n): Command => ({ id: `brush.slot${n}`, label: `slots.load${n}`, group: 'menu.brushSlots', keys: [`Alt+${n}`], run: () => ed.loadBrushSlot(n - 1), enabled: () => true })
  ),
  // frames (animation)
  { id: 'frame.mode', label: 'menu.animationMode', group: 'menu.frame', keys: [], run: () => ed.setMode(ed.doc.mode === 'animation' ? 'image' : 'animation'), enabled: hasDoc, checked: () => hasDoc() && ed.doc.mode === 'animation' },
  { id: 'frame.play', label: 'timeline.play', group: 'menu.frame', keys: ['Enter'], run: () => ed.togglePlay(), enabled: isAnim, checked: () => ed.playing },
  { id: 'frame.prev', label: 'timeline.prev', group: 'menu.frame', keys: [','], run: () => ed.setFrame(ed.doc.activeFrame - 1), enabled: isAnim },
  { id: 'frame.next', label: 'timeline.next', group: 'menu.frame', keys: ['.'], run: () => ed.setFrame(ed.doc.activeFrame + 1), enabled: isAnim },
  { id: 'frame.first', label: 'timeline.first', group: 'menu.frame', keys: ['Home'], run: () => ed.setFrame(0), enabled: isAnim },
  { id: 'frame.last', label: 'timeline.last', group: 'menu.frame', keys: ['End'], run: () => ed.setFrame(ed.doc.frames.length - 1), enabled: isAnim },
  { id: 'frame.new', label: 'timeline.newFrame', group: 'menu.frame', keys: ['Alt+N'], run: () => ed.addFrame(false), enabled: isAnim },
  { id: 'frame.duplicate', label: 'timeline.duplicateFrame', group: 'menu.frame', keys: ['Alt+D'], run: () => ed.addFrame(true), enabled: isAnim },
  { id: 'frame.delete', label: 'timeline.deleteFrame', group: 'menu.frame', keys: ['Alt+C'], run: () => ed.deleteFrames(), enabled: isAnim },
  { id: 'frame.moveLeft', label: 'timeline.moveLeft', group: 'menu.frame', keys: [], run: () => ed.moveFrame(ed.doc.activeFrame, ed.doc.activeFrame - 1), enabled: isAnim },
  { id: 'frame.moveRight', label: 'timeline.moveRight', group: 'menu.frame', keys: [], run: () => ed.moveFrame(ed.doc.activeFrame, ed.doc.activeFrame + 1), enabled: isAnim },
  { id: 'frame.link', label: 'timeline.link', group: 'menu.frame', keys: [], run: () => ed.toggleLink(), enabled: () => isAnim() && ed.linkState() === 'can' },
  { id: 'frame.unlink', label: 'timeline.unlink', group: 'menu.frame', keys: [], run: () => ed.toggleLink(), enabled: () => isAnim() && ed.linkState() === 'linked' },
  { id: 'frame.onion', label: 'timeline.onion', group: 'menu.frame', keys: ['F3'], run: () => (ed.onion = { ...ed.onion, on: !ed.onion.on }), enabled: isAnim, checked: () => ed.onion.on },
  // view
  { id: 'view.zoomIn', label: 'menu.zoomIn', group: 'menu.view', keys: ['Ctrl+='], run: () => ed.zoomStep(1), enabled: hasDoc },
  { id: 'view.zoomOut', label: 'menu.zoomOut', group: 'menu.view', keys: ['Ctrl+-'], run: () => ed.zoomStep(-1), enabled: hasDoc },
  { id: 'view.fit', label: 'menu.fit', group: 'menu.view', keys: ['Ctrl+0'], run: () => ed.fit(), enabled: hasDoc },
  { id: 'view.actual', label: 'menu.actualSize', group: 'menu.view', keys: ['Ctrl+1'], run: () => ed.zoomTo(1), enabled: hasDoc },
  { id: 'view.center', label: 'menu.center', group: 'menu.view', keys: ['Shift+B'], run: () => ed.center(), enabled: hasDoc },
  { id: 'view.gray', label: 'menu.grayView', group: 'menu.view', keys: [], run: () => toggle('grayView'), checked: () => ed.grayView },
  { id: 'view.maximize', label: 'menu.maximizePanel', group: 'menu.view', keys: ['`'], run: () => layout.toggleMaximize(), checked: () => !!layout.maximized },
  { id: 'view.multiCanvas', label: 'panes.multi', group: 'menu.view', keys: [], run: () => panes.setMulti(!panes.many), checked: () => panes.many, enabled: hasDoc },
  { id: 'view.nextCanvas', label: 'panes.next', group: 'menu.view', keys: ['Ctrl+`'], run: () => panes.next(), enabled: () => panes.many },
  { id: 'view.splitCanvas', label: 'panes.split', group: 'menu.view', keys: [], run: () => panes.split('right'), enabled: () => hasDoc() && panes.many },
  { id: 'view.splitCanvasDown', label: 'panes.splitDown', group: 'menu.view', keys: [], run: () => panes.split('bottom'), enabled: () => hasDoc() && panes.many },
  { id: 'view.lockCanvas', label: 'panes.lock', group: 'menu.view', keys: [], run: () => layout.setPaneLocked(panes.active, !layout.isPaneLocked(panes.active)), checked: () => layout.isPaneLocked(panes.active), enabled: () => panes.many },
  { id: 'view.closeCanvas', label: 'panes.close', group: 'menu.view', keys: [], run: () => panes.close(panes.active), enabled: () => panes.many },
  { id: 'view.flip', label: 'menu.flipView', group: 'menu.view', keys: ['Shift+M'], run: () => toggle('flipView'), checked: () => ed.flipView },
  { id: 'view.grid', label: 'menu.grid', group: 'menu.view', keys: ["Ctrl+'"], run: () => toggle('showGrid'), checked: () => ed.showGrid },
  { id: 'view.pixelGrid', label: 'menu.pixelGrid', group: 'menu.view', keys: ['Ctrl+H'], run: () => toggle('showPixelGrid'), checked: () => ed.showPixelGrid },
  { id: 'view.rulers', label: 'menu.rulers', group: 'menu.view', keys: ['Ctrl+R'], run: () => toggle('showRulers'), checked: () => ed.showRulers },
  { id: 'view.guides', label: 'menu.guides', group: 'menu.view', keys: ['Ctrl+;'], run: () => toggle('showGuides'), checked: () => ed.showGuides },
  { id: 'view.mouseGuide', label: 'menu.mouseGuide', group: 'menu.view', keys: [], run: () => toggle('mouseGuide'), checked: () => ed.mouseGuide },
  { id: 'view.mirrorAxes', label: 'menu.mirrorAxes', group: 'menu.view', keys: [], run: () => (ed.mirror = { ...ed.mirror, showAxes: !ed.mirror.showAxes }), checked: () => ed.mirror.showAxes },
  { id: 'view.snapGrid', label: 'menu.snapGrid', group: 'menu.view', keys: [], run: () => toggle('snapGrid'), checked: () => ed.snapGrid },
  { id: 'view.snapGuides', label: 'menu.snapGuides', group: 'menu.view', keys: [], run: () => toggle('snapGuides'), checked: () => ed.snapGuides },
  { id: 'view.clearGuides', label: 'menu.clearGuides', group: 'menu.view', keys: [], run: () => clearGuides(), enabled: () => hasDoc() && ed.doc.guides.length > 0 },
  // window
  { id: 'window.lock', label: 'menu.lockPanels', group: 'menu.window', keys: [], run: () => layout.setLocked(!layout.l.locked), checked: () => layout.l.locked },
  { id: 'window.resetLayout', label: 'menu.resetLayout', group: 'menu.window', keys: [], run: () => layout.reset() },
  // help
  { id: 'help.shortcuts', label: 'menu.shortcutList', group: 'menu.help', keys: ['F1'], run: () => (ed.dialog = 'shortcuts') },
  { id: 'tools.colorShading', label: 'colorShading.menu', group: 'menu.tools', keys: [], run: () => layout.toggle('colorShading'), checked: () => layout.isShown('colorShading') },
  { id: 'tools.isoBox', label: 'isoBox.menu', group: 'menu.tools', keys: [], run: () => (ed.dialog = 'isoBox'), enabled: hasDoc },
  { id: 'help.notes', label: 'notes.menu', group: 'menu.help', keys: [], run: () => (ed.notesOpen = NOTE_VERSIONS.filter((v) => !newer(v, APP_VERSION))) },
  { id: 'help.tour', label: 'tour.menu', group: 'menu.help', keys: [], run: () => ed.startTour() },
  { id: 'help.update', label: 'update.menu', group: 'menu.help', keys: [], run: () => void import('./updates.svelte').then((m) => m.checkForUpdate(true)) },
  { id: 'help.about', label: 'menu.about', group: 'menu.help', keys: [], run: () => (ed.dialog = 'about') },
  { id: 'help.dev', label: 'menu.devScreen', group: 'menu.help', keys: [], run: () => devScreen() },
  // tools and brush
  ...toolCommands(),
  { id: 'brush.leftSmaller', label: 'brush.leftSmaller', group: 'shortcuts.groupBrush', keys: ['['], run: () => brushSize('left', -1) },
  { id: 'brush.leftBigger', label: 'brush.leftBigger', group: 'shortcuts.groupBrush', keys: [']'], run: () => brushSize('left', 1) },
  { id: 'brush.rightSmaller', label: 'brush.rightSmaller', group: 'shortcuts.groupBrush', keys: ['Shift+['], run: () => brushSize('right', -1) },
  { id: 'brush.rightBigger', label: 'brush.rightBigger', group: 'shortcuts.groupBrush', keys: ['Shift+]'], run: () => brushSize('right', 1) },
  { id: 'color.swap', label: 'color.swap', group: 'shortcuts.groupBrush', keys: ['X'], run: () => ed.swapColors() },
  ...SHAPES.map((k, i) => ({
    id: `shape.${k}`,
    label: `shape.key${k[0].toUpperCase()}${k.slice(1)}`,
    group: 'shortcuts.groupBrush',
    keys: [String(i + 1)],
    run: () => {
      if (ed.leftTool === 'shape') ed.setOpts('left', { shapeKind: k });
    }
  }))
];

function toggle(k: 'grayView' | 'flipView' | 'showGrid' | 'showPixelGrid' | 'showRulers' | 'showGuides' | 'mouseGuide' | 'snapGrid' | 'snapGuides') {
  ed[k] = !ed[k];
  ed.overlayRev++;
  ed.requestRender();
}

function clearGuides() {
  ed.doc.guides = [];
  ed.overlayRev++;
}

function nudge(dx: number, dy: number) {
  if (ed.leftTool === 'move' || ed.doc.selection) ed.nudge(dx, dy);
  else ed.pan(-dx * 16, -dy * 16);
}

function brushSize(side: 'left' | 'right', d: number) {
  ed.setBrush(side, { size: ed.brushFor(side).size + d });
  ed.toast('brush.sizeToast', { side: t(side === 'left' ? 'status.left' : 'status.right'), size: ed.brushFor(side).size });
}

export let settingsSection = 'general';
export function openSettings(section: string): void {
  settingsSection = section;
  ed.dialog = 'settings';
}

export const commandById = (id: string): Command | undefined => COMMANDS.find((c) => c.id === id);

/** Effective keys of a command (user override or default). */
export function keysOf(id: string): string[] {
  const o = settings.v.shortcuts[id];
  return o ?? commandById(id)?.keys ?? [];
}

export function shortcutText(id: string): string {
  return keysOf(id)[0] ?? '';
}

const CODE_NAMES: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Quote: "'",
  Semicolon: ';',
  Equal: '=',
  Minus: '-',
  NumpadAdd: '=',
  NumpadSubtract: '-',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Backquote: '`',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down'
};

/** "Ctrl+Shift+Alt+K" from a key event, using the physical key so Korean input mode does not matter. */
export function comboOf(e: KeyboardEvent): string | null {
  const c = e.code;
  let k: string | null = null;
  if (/^Key[A-Z]$/.test(c)) k = c.slice(3);
  else if (/^Digit[0-9]$/.test(c)) k = c.slice(5);
  else if (/^Numpad[0-9]$/.test(c)) k = c.slice(6);
  else if (/^F([1-9]|1[0-2])$/.test(c)) k = c;
  else if (CODE_NAMES[c]) k = CODE_NAMES[c];
  else if (['Delete', 'Backspace', 'Enter', 'Escape', 'Tab', 'Home', 'End', 'PageUp', 'PageDown', 'Insert'].includes(c)) k = c;
  if (!k) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  parts.push(k);
  return parts.join('+');
}

/**
 * Ready-made key sets, given as changes from the defaults. Keys a preset gives to a tool are taken
 * from any other command that had them, so nothing ends up on two commands.
 */
export const KEY_PRESETS: { id: string; label: string; keys: Record<string, string[]> }[] = [
  { id: 'default', label: 'keymap.p_default', keys: {} },
  {
    id: 'photoshop',
    label: 'keymap.p_photoshop',
    keys: {
      'tool.move': ['V'],
      'tool.pointer': ['A'],
      'tool.select': ['M'],
      'tool.lasso': ['L'],
      'tool.wand': ['W'],
      'tool.brush': ['B'],
      'tool.eraser': ['E'],
      'tool.bucket': ['G'],
      'tool.gradient': ['Shift+G'],
      'tool.eyedropper': ['I'],
      'tool.shading': ['O'],
      'tool.shape': ['U'],
      'tool.text': ['T'],
      'tool.hand': ['H']
    }
  },
  {
    id: 'aseprite',
    label: 'keymap.p_aseprite',
    keys: {
      'tool.move': ['V'],
      'tool.pointer': ['Shift+A'],
      'tool.select': ['M'],
      'tool.lasso': ['Q'],
      'tool.wand': ['W'],
      'tool.brush': ['B'],
      'tool.eraser': ['E'],
      'tool.bucket': ['G'],
      'tool.gradient': ['Shift+G'],
      'tool.eyedropper': ['I'],
      'tool.shading': ['Shift+U'],
      'tool.shape': ['U'],
      'tool.text': ['T'],
      'tool.hand': ['H']
    }
  }
];

/** The shortcut overrides that make up a preset (other commands give up keys the preset uses). */
export function presetOverrides(keys: Record<string, string[]>): Record<string, string[] | null> {
  const taken = new Set(Object.values(keys).flat());
  const out: Record<string, string[] | null> = { ...keys };
  for (const c of COMMANDS) {
    if (keys[c.id]) continue;
    const kept = c.keys.filter((k) => !taken.has(k));
    if (kept.length !== c.keys.length) out[c.id] = kept;
  }
  return out;
}

/** combo -> command ids (more than one = conflict). */
export function keymap(): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const c of COMMANDS) for (const k of keysOf(c.id)) m.set(k, [...(m.get(k) ?? []), c.id]);
  return m;
}

/** Runs the command bound to a key event. Returns true when something ran. */
export function dispatchKey(e: KeyboardEvent): boolean {
  const combo = comboOf(e);
  if (!combo) return false;
  const ids = keymap().get(combo);
  if (ids?.length) {
    const cmd = commandById(ids[0])!;
    if (cmd.enabled && !cmd.enabled()) return true;
    cmd.run();
    return true;
  }
  // Alt + tool key = put the tool on the right button
  if (combo.startsWith('Alt+') && !combo.includes('Ctrl') && !combo.includes('Shift')) {
    const rest = combo.slice(4);
    const tool = COMMANDS.find((c) => c.id.startsWith('tool.') && keysOf(c.id).includes(rest));
    if (tool) {
      const id = tool.id.slice(5) as ToolId;
      ed.setTool(id, 'right');
      if (TOOLS.find((x) => x.id === id)?.ready) ed.toast('tools.assignedRight', { name: t(`tools.${id}`) });
      return true;
    }
  }
  return false;
}

export const panelLabel = (p: PanelId): string => t(`panels.${p}`);
export const ALL_PANELS = PANEL_IDS;
