// Fallback canvas for computers whose graphics cannot run WebGL2 (old integrated graphics, drivers
// blocked by the browser, remote desktops). The picture is blended on the CPU, the same way export
// does it, and shown with a plain 2D canvas. Slower than the GPU path on big pictures, but the app
// stays fully usable instead of showing an error.
import { flatten } from '../model/blend';
import type { Doc } from '../model/doc';
import type { Rect, TileGrid } from '../model/tiles';
import type { Background, View, ViewFx } from './renderer';

export class FallbackRenderer {
  private ctx: CanvasRenderingContext2D;
  private pic: HTMLCanvasElement = document.createElement('canvas');
  compositeDirty = true;
  compVersion = 0;
  /** the blended picture (straight alpha): previews use it directly, nothing to copy back */
  live: { data: Uint8ClampedArray; w: number; h: number; ver: number; doc: string } | null = null;
  readonly readbackPending = false;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('No 2D canvas either');
    this.ctx = ctx;
  }

  markDirty(_g: TileGrid, _r: Rect): void {
    this.compositeDirty = true;
  }
  invalidate(): void {
    this.compositeDirty = true;
  }
  reset(): void {
    this.compositeDirty = true;
  }
  requestReadback(_doc: Doc): void {}
  pollReadback(): boolean {
    return false;
  }

  private composite(doc: Doc): void {
    if (!this.compositeDirty && this.live?.doc === doc.id && this.live.w === doc.width && this.live.h === doc.height) return;
    const data = flatten(doc);
    if (this.pic.width !== doc.width) this.pic.width = doc.width;
    if (this.pic.height !== doc.height) this.pic.height = doc.height;
    this.pic.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), doc.width, doc.height), 0, 0);
    this.compVersion++;
    this.live = { data, w: doc.width, h: doc.height, ver: this.compVersion, doc: doc.id };
    this.compositeDirty = false;
  }

  readComposite(doc: Doc): Uint8ClampedArray | null {
    this.composite(doc);
    return this.live ? new Uint8ClampedArray(this.live.data) : null;
  }

  clearStage(stage: [number, number, number]): void {
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = `rgb(${stage.join(',')})`;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  render(doc: Doc, view: View, dpr: number, bg: Background, stage: [number, number, number], fx: ViewFx = { tile: 'off', gray: false, flipX: false }): void {
    this.composite(doc);
    const g = this.ctx;
    this.clearStage(stage);
    const z = view.zoom * dpr;
    const W = doc.width * z, H = doc.height * z;
    const ox = view.panX * dpr, oy = view.panY * dpr;
    const tx = fx.tile === 'x' || fx.tile === 'both', ty = fx.tile === 'y' || fx.tile === 'both';
    g.imageSmoothingEnabled = false;
    g.filter = fx.gray ? 'grayscale(1)' : 'none';
    const cells: [number, number][] = [];
    for (const dy of ty ? [-1, 0, 1] : [0]) for (const dx of tx ? [-1, 0, 1] : [0]) cells.push([dx, dy]);
    for (const [dx, dy] of cells) {
      const x = ox + dx * W, y = oy + dy * H;
      // background under the picture
      if (bg.mode === 'checker') {
        const s = Math.max(1, bg.checkerSize * dpr);
        g.save();
        g.beginPath();
        g.rect(x, y, W, H);
        g.clip();
        g.fillStyle = `rgb(${bg.checkerA.join(',')})`;
        g.fillRect(x, y, W, H);
        g.fillStyle = `rgb(${bg.checkerB.join(',')})`;
        const c0 = Math.floor((x - ox) / s), r0 = Math.floor((y - oy) / s);
        for (let r = Math.max(r0, Math.floor(-oy / s) - 1); r * s + oy < Math.min(y + H, this.canvas.height); r++)
          for (let c = Math.max(c0, Math.floor(-ox / s) - 1); c * s + ox < Math.min(x + W, this.canvas.width); c++) if ((r + c) & 1) g.fillRect(ox + c * s, oy + r * s, s, s);
        g.restore();
      } else {
        g.fillStyle = `rgb(${bg.color.join(',')})`;
        g.fillRect(x, y, W, H);
      }
      g.save();
      if (fx.flipX) {
        g.translate(x + W, y);
        g.scale(-1, 1);
        g.drawImage(this.pic, 0, 0, W, H);
      } else g.drawImage(this.pic, x, y, W, H);
      g.restore();
      // tiled copies are shown a little darker, like the GPU path
      if (dx || dy) {
        g.fillStyle = 'rgba(0,0,0,0.18)';
        g.fillRect(x, y, W, H);
      }
    }
    g.filter = 'none';
  }
}
