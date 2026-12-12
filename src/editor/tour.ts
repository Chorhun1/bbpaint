// First-run tutorial (like Adobe apps): chapters of steps, each pointing at a part of the window.
// Text lives in ko.json under "tour"; a step names what to point at by CSS selector or menu name.
export type TourStep = {
  /** text key under tour.steps */
  id: string;
  /** element to point at: a CSS selector, a top menu (menu key), or nothing (card in the middle) */
  sel?: string;
  menu?: string;
  /** panel id: the step is skipped quietly when that panel is not on screen */
  panel?: string;
};
export type TourChapter = { id: string; steps: TourStep[] };

/** Raised when the tour is rewritten: people who saw an older one get the new one once. */
export const TOUR_REV = 2;

export const TOUR: TourChapter[] = [
  {
    id: 'start',
    steps: [{ id: 'welcome' }, { id: 'menubar', sel: 'nav.menubar' }, { id: 'tabs', sel: '.tabbar' }, { id: 'toolbar', sel: '.tools .bar' }, { id: 'canvas', sel: '.canvas' }, { id: 'status', sel: 'footer.status' }]
  },
  {
    id: 'draw',
    steps: [
      { id: 'twoButtons', sel: '.tools .swatches' },
      { id: 'brush', sel: '[data-tool="brush"]' },
      { id: 'eraser', sel: '[data-tool="eraser"]' },
      { id: 'bucket', sel: '[data-tool="bucket"]' },
      { id: 'shape', sel: '[data-tool="shape"]' },
      { id: 'shading', sel: '[data-tool="shading"]' },
      { id: 'brushBar', sel: '.bb' },
      { id: 'mirror', sel: '.opts .shared' },
      { id: 'toolOptions', sel: 'section.stack[data-panels~="tools"]', panel: 'tools' }
    ]
  },
  {
    id: 'color',
    steps: [
      { id: 'colorPanel', sel: 'section.stack[data-panels~="color"]', panel: 'color' },
      { id: 'palette', sel: 'section.stack[data-panels~="palette"]', panel: 'palette' },
      { id: 'eyedropper', sel: '[data-tool="eyedropper"]' },
      { id: 'colorShading', menu: 'menu.tools' }
    ]
  },
  {
    id: 'layers',
    steps: [
      { id: 'layerPanel', sel: 'section.stack[data-panels~="layers"]', panel: 'layers' },
      { id: 'mask', sel: 'section.stack[data-panels~="layers"] .bar', panel: 'layers' },
      { id: 'light', sel: 'section.stack[data-panels~="layers"] .bar', panel: 'layers' },
      { id: 'solo', sel: 'section.stack[data-panels~="layers"] .row .ib.solo', panel: 'layers' },
      { id: 'animation', menu: 'menu.frame' }
    ]
  },
  {
    id: 'select',
    steps: [
      { id: 'selectTools', sel: '[data-tool="select"]' },
      { id: 'paste', sel: '.canvas' },
      { id: 'transform', sel: '.canvas' },
      { id: 'move', sel: '[data-tool="move"]' }
    ]
  },
  {
    id: 'extras',
    steps: [{ id: 'isoBox', menu: 'menu.tools' }, { id: 'effects', menu: 'menu.effects' }]
  },
  {
    id: 'view',
    steps: [
      { id: 'preview', sel: 'section.stack[data-panels~="navigator"]', panel: 'navigator' },
      { id: 'multiCanvas', menu: 'menu.view' },
      { id: 'workspace', menu: 'menu.workspace' },
      { id: 'theme' }
    ]
  },
  {
    id: 'save',
    steps: [
      { id: 'save', menu: 'menu.file' },
      { id: 'export', menu: 'menu.file' }
    ]
  },
  {
    id: 'finish',
    steps: [{ id: 'shortcuts', menu: 'menu.help' }, { id: 'done' }]
  }
];
