import { describe, expect, it } from 'vitest';
import { decodeGif, encodeApng, encodeGif } from './gif';
import { decodePng } from './png';

const frame = (w: number, h: number, seed: number) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    if ((i + seed) % 5 === 0) continue; // transparent
    data.set([((i % 20) * 37 + seed * 50) % 256, ((i % 20) * 11) % 256, (seed * 90) % 256, 255], i * 4);
  }
  return { width: w, height: h, data };
};

describe('gif', () => {
  it('round trips exact colours, transparency and delays', () => {
    const frames = [0, 1, 2].map((s) => ({ img: frame(13, 9, s), delayMs: 80 + s * 20 }));
    const back = decodeGif(encodeGif(frames));
    expect(back).toHaveLength(3);
    back.forEach((f, i) => {
      expect(f.delayMs).toBe(frames[i].delayMs);
      expect([...f.img.data]).toEqual([...frames[i].img.data]);
    });
  });
  it('reduces many colours without failing', () => {
    const w = 64, h = 64;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([i % 256, (i >> 4) % 256, (i * 7) % 256, 255], i * 4);
    const back = decodeGif(encodeGif([{ img: { width: w, height: h, data }, delayMs: 100 }]));
    expect(back[0].img.width).toBe(64);
    let err = 0;
    for (let i = 0; i < data.length; i += 4) err += Math.abs(back[0].img.data[i] - data[i]);
    expect(err / (w * h)).toBeLessThan(24);
  });
  it('apng first frame is a valid png', () => {
    const f = frame(8, 8, 1);
    const apng = encodeApng([{ img: f, delayMs: 100 }, { img: frame(8, 8, 2), delayMs: 100 }]);
    const first = decodePng(apng);
    expect(first && [...first.data]).toEqual([...f.data]);
    expect(new TextDecoder().decode(apng).includes('acTL')).toBe(true);
  });
});
