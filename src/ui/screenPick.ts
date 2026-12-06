// Screen eyedropper for the colour picker. In the Windows app the colour comes from the screen
// itself (Rust reads the pixel under the mouse), so the canvas, panels and, while the button is
// held, anything outside the window can be picked. In a plain browser it falls back to the
// browser's own EyeDropper when there is one.
import { t } from '../i18n';
import { isTauri, screenPixel } from '../lib/ipc';

type RGB = [number, number, number];

export const canPickScreen = (): boolean => typeof window !== 'undefined' && (isTauri() || 'EyeDropper' in window);

const hexOf = (c: RGB) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

async function browserPick(): Promise<RGB | null> {
  try {
    const ctor = (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    const r = await new ctor().open();
    const h = r.sRGBHex.replace('#', '');
    if (h.length !== 6) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  } catch {
    return null;
  }
}

/** Lets the user click anywhere on the screen; resolves with that colour, or null on Esc. */
export function pickScreen(): Promise<RGB | null> {
  if (!isTauri()) return browserPick();
  return new Promise((resolve) => {
    const cover = document.createElement('div');
    cover.setAttribute('role', 'presentation');
    Object.assign(cover.style, { position: 'fixed', inset: '0', zIndex: '6000', cursor: 'crosshair', background: 'transparent' });
    const chip = document.createElement('div');
    Object.assign(chip.style, {
      position: 'fixed',
      zIndex: '6001',
      pointerEvents: 'none',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      padding: '5px 8px',
      border: '1px solid var(--ui-border)',
      borderRadius: '4px',
      background: 'var(--ui-panel)',
      color: 'var(--ui-text)',
      font: 'var(--ui-font-size) var(--ui-font, sans-serif)',
      boxShadow: '0 6px 18px rgba(0,0,0,0.4)',
      whiteSpace: 'nowrap'
    });
    const sw = document.createElement('span');
    Object.assign(sw.style, { width: '28px', height: '20px', border: '1px solid var(--ui-border)', background: 'transparent' });
    const txt = document.createElement('span');
    txt.textContent = t('colorPicker.pickHint');
    chip.append(sw, txt);
    document.body.append(cover, chip);

    let last: RGB | null = null;
    let busy = false;
    let again = false;
    let done = false;
    const read = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      const c = await screenPixel();
      busy = false;
      if (done) return;
      if (c) {
        last = c;
        sw.style.background = `rgb(${c[0]} ${c[1]} ${c[2]})`;
        txt.textContent = hexOf(c);
      }
      if (again) {
        again = false;
        void read();
      }
    };
    const place = (x: number, y: number) => {
      const w = chip.offsetWidth, h = chip.offsetHeight;
      let left = x + 18, top = y + 18;
      if (left + w > window.innerWidth - 4) left = x - w - 14;
      if (top + h > window.innerHeight - 4) top = y - h - 14;
      chip.style.left = `${Math.max(4, left)}px`;
      chip.style.top = `${Math.max(4, top)}px`;
    };
    const finish = (c: RGB | null) => {
      if (done) return;
      done = true;
      cover.remove();
      chip.remove();
      window.removeEventListener('keydown', onKey, true);
      resolve(c);
    };
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') finish(null);
    };
    window.addEventListener('keydown', onKey, true);
    cover.addEventListener('pointermove', (e) => {
      place(e.clientX, e.clientY);
      void read();
    });
    cover.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (e.button !== 0) {
        finish(null);
        return;
      }
      // held: keeps following the mouse outside the window too
      cover.setPointerCapture(e.pointerId);
      void read();
    });
    cover.addEventListener('pointerup', async (e) => {
      if (e.button !== 0) return;
      const c = (await screenPixel()) ?? last;
      finish(c);
    });
    cover.addEventListener('contextmenu', (e) => e.preventDefault());
    place(window.innerWidth / 2, window.innerHeight / 2);
  });
}
