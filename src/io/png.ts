// Lossless PNG encode/decode for RGBA images (ARCHITECTURE 9). The browser canvas premultiplies
// alpha and can change half-transparent pixels, so project files never go through it.
import { unzlibSync, zlibSync } from 'fflate';

export type Image = { width: number; height: number; data: Uint8ClampedArray };

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** RGBA 8-bit PNG. Each row uses the filter with the smallest sum, like most encoders. */
export function encodePng(img: Image, level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 6): Uint8Array {
  const { width: W, height: H, data } = img;
  const stride = W * 4;
  const raw = new Uint8Array((stride + 1) * H);
  const cand = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  for (let y = 0; y < H; y++) {
    const row = y * stride;
    const prev = y > 0 ? row - stride : -1;
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const c = cand[f];
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const x = data[row + i];
        const a = i >= 4 ? data[row + i - 4] : 0;
        const b = prev >= 0 ? data[prev + i] : 0;
        const cc = i >= 4 && prev >= 0 ? data[prev + i - 4] : 0;
        let v: number;
        if (f === 0) v = x;
        else if (f === 1) v = x - a;
        else if (f === 2) v = x - b;
        else if (f === 3) v = x - ((a + b) >> 1);
        else v = x - paeth(a, b, cc);
        v &= 255;
        c[i] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = f;
      }
    }
    raw[y * (stride + 1)] = best;
    raw.set(cand[best], y * (stride + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const parts = [new Uint8Array(SIG), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw, { level })), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 8 && SIG.every((v, i) => bytes[i] === v);
}

/**
 * Decodes non-interlaced PNGs of every colour type at bit depth 1-16 into RGBA 8-bit.
 * Returns null for interlaced files so the caller can fall back to the browser decoder.
 */
export function decodePng(bytes: Uint8Array): Image | null {
  if (!isPng(bytes)) throw new Error('not a PNG');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 8;
  let W = 0, H = 0, depth = 8, type = 6, interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (o + 8 <= bytes.length) {
    const len = dv.getUint32(o);
    const t = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
    const body = bytes.subarray(o + 8, o + 8 + len);
    if (t === 'IHDR') {
      W = dv.getUint32(o + 8);
      H = dv.getUint32(o + 12);
      depth = body[8];
      type = body[9];
      interlace = body[12];
    } else if (t === 'PLTE') palette = body.slice();
    else if (t === 'tRNS') trns = body.slice();
    else if (t === 'IDAT') idat.push(body);
    else if (t === 'IEND') break;
    o += 12 + len;
  }
  if (interlace) return null;
  const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of idat) {
    joined.set(c, p);
    p += c.length;
  }
  const raw = unzlibSync(joined);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type as 0 | 2 | 3 | 4 | 6];
  if (!channels) throw new Error('unsupported PNG colour type');
  const bpp = Math.max(1, (channels * depth) >> 3); // bytes per pixel for filtering
  const stride = Math.ceil((W * channels * depth) / 8);
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const out = new Uint8ClampedArray(W * H * 4);
  const maxV = (1 << depth) - 1;
  for (let y = 0; y < H; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      const x = src[i];
      cur[i] = (f === 0 ? x : f === 1 ? x + a : f === 2 ? x + b : f === 3 ? x + ((a + b) >> 1) : x + paeth(a, b, c)) & 255;
    }
    const sample = (idx: number): number => {
      if (depth === 8) return cur[idx];
      if (depth === 16) return cur[idx * 2];
      const bit = idx * depth;
      return (cur[bit >> 3] >> (8 - depth - (bit & 7))) & maxV;
    };
    const to8 = (v: number) => (depth === 8 || depth === 16 ? v : Math.round((v * 255) / maxV));
    const raw16 = (idx: number) => (depth === 16 ? (cur[idx * 2] << 8) | cur[idx * 2 + 1] : sample(idx));
    for (let x = 0; x < W; x++) {
      const q = (y * W + x) * 4;
      if (type === 6) {
        for (let k = 0; k < 4; k++) out[q + k] = sample(x * 4 + k);
      } else if (type === 2) {
        const r = sample(x * 3), g = sample(x * 3 + 1), b = sample(x * 3 + 2);
        out[q] = to8(r);
        out[q + 1] = to8(g);
        out[q + 2] = to8(b);
        let alpha = 255;
        if (trns && trns.length >= 6) {
          const tr = (trns[0] << 8) | trns[1], tg = (trns[2] << 8) | trns[3], tb = (trns[4] << 8) | trns[5];
          if (raw16(x * 3) === tr && raw16(x * 3 + 1) === tg && raw16(x * 3 + 2) === tb) alpha = 0;
        }
        out[q + 3] = alpha;
      } else if (type === 0) {
        const v = sample(x);
        const g = to8(v);
        out[q] = out[q + 1] = out[q + 2] = g;
        out[q + 3] = trns && trns.length >= 2 && raw16(x) === ((trns[0] << 8) | trns[1]) ? 0 : 255;
      } else if (type === 4) {
        const g = sample(x * 2);
        out[q] = out[q + 1] = out[q + 2] = g;
        out[q + 3] = sample(x * 2 + 1);
      } else {
        const idx = sample(x);
        if (palette && idx * 3 + 2 < palette.length) {
          out[q] = palette[idx * 3];
          out[q + 1] = palette[idx * 3 + 1];
          out[q + 2] = palette[idx * 3 + 2];
        }
        out[q + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
    prev.set(cur);
  }
  return { width: W, height: H, data: out };
}

/** Any image format the WebView can read (JPG, WebP, interlaced PNG). Alpha is not premultiplied. */
export async function decodeWithBrowser(bytes: Uint8Array, mime: string): Promise<Image> {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const data = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
  return { width: bmp.width, height: bmp.height, data };
}

export async function decodeImage(bytes: Uint8Array, name = ''): Promise<Image> {
  if (isPng(bytes)) {
    const img = decodePng(bytes);
    if (img) return img;
    return decodeWithBrowser(bytes, 'image/png');
  }
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const mime = ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : ext === 'bmp' ? 'image/bmp' : 'image/jpeg';
  return decodeWithBrowser(bytes, mime);
}

export function pngDataUrl(img: Image): string {
  const bytes = encodePng(img, 1);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return 'data:image/png;base64,' + btoa(s);
}
