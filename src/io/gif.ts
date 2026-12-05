// GIF (89a) encoder and decoder, plus an APNG encoder. Pixel art usually has few colours, so the
// encoder first tries one exact palette for every frame and only reduces colours when it must.
import { encodePng, type Image } from './png';

export type AnimFrame = { img: Image; delayMs: number };

// ---------- colour reduction ----------
/** Exact palette when the frames hold 255 colours or fewer; otherwise a median-cut palette. */
function buildPalette(frames: Image[]): { palette: number[]; exact: boolean } {
  const seen = new Map<number, number>();
  for (const f of frames)
    for (let i = 0; i < f.data.length; i += 4) {
      if (f.data[i + 3] < 128) continue;
      const k = (f.data[i] << 16) | (f.data[i + 1] << 8) | f.data[i + 2];
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
  if (seen.size <= 255) return { palette: [...seen.keys()], exact: true };
  // median cut over the distinct colours, weighted by count
  type Box = { cols: [number, number, number, number][] };
  const all: [number, number, number, number][] = [...seen].map(([k, n]) => [(k >> 16) & 255, (k >> 8) & 255, k & 255, n]);
  let boxes: Box[] = [{ cols: all }];
  while (boxes.length < 255) {
    let best = -1, bestRange = -1, bestCh = 0;
    boxes.forEach((b, bi) => {
      if (b.cols.length < 2) return;
      for (let ch = 0; ch < 3; ch++) {
        let lo = 255, hi = 0;
        for (const c of b.cols) {
          if (c[ch] < lo) lo = c[ch];
          if (c[ch] > hi) hi = c[ch];
        }
        if (hi - lo > bestRange) {
          bestRange = hi - lo;
          best = bi;
          bestCh = ch;
        }
      }
    });
    if (best < 0) break;
    const b = boxes[best];
    b.cols.sort((p, q) => p[bestCh] - q[bestCh]);
    let total = 0;
    for (const c of b.cols) total += c[3];
    let acc = 0, cut = 1;
    for (let i = 0; i < b.cols.length - 1; i++) {
      acc += b.cols[i][3];
      if (acc >= total / 2) {
        cut = i + 1;
        break;
      }
    }
    boxes = [...boxes.slice(0, best), { cols: b.cols.slice(0, cut) }, { cols: b.cols.slice(cut) }, ...boxes.slice(best + 1)];
  }
  const palette = boxes.map((b) => {
    let r = 0, g = 0, bl = 0, n = 0;
    for (const c of b.cols) {
      r += c[0] * c[3];
      g += c[1] * c[3];
      bl += c[2] * c[3];
      n += c[3];
    }
    return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(bl / n);
  });
  return { palette, exact: false };
}

function indexer(palette: number[], exact: boolean): (r: number, g: number, b: number) => number {
  const map = new Map<number, number>();
  palette.forEach((c, i) => map.set(c, i + 1)); // index 0 is transparent
  return (r, g, b) => {
    const k = (r << 16) | (g << 8) | b;
    const hit = map.get(k);
    if (hit !== undefined) return hit;
    if (exact) return 1;
    let best = 1, bd = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const c = palette[i];
      const dr = ((c >> 16) & 255) - r, dg = ((c >> 8) & 255) - g, db = (c & 255) - b;
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < bd) {
        bd = d;
        best = i + 1;
      }
    }
    map.set(k, best);
    return best;
  };
}

// ---------- LZW ----------
function lzwEncode(indices: Uint8Array, minCode: number): Uint8Array {
  const out: number[] = [];
  let cur = 0, bits = 0;
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1;
  let next = eoi + 1;
  let dict = new Map<number, number>();
  const emit = (code: number) => {
    cur |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(cur & 255);
      cur >>>= 8;
      bits -= 8;
    }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i];
    const key = (prefix << 8) | c;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      emit(clear);
      dict = new Map();
      size = minCode + 1;
      next = eoi + 1;
    }
    prefix = c;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(cur & 255);
  return Uint8Array.from(out);
}

function lzwDecode(data: Uint8Array, minCode: number, count: number): Uint8Array {
  const out = new Uint8Array(count);
  const clear = 1 << minCode, eoi = clear + 1;
  const prefix = new Int32Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096);
  for (let i = 0; i < clear; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    first[i] = i;
  }
  const stack = new Uint8Array(4097);
  let size = minCode + 1, next = eoi + 1, old = -1, pos = 0;
  let cur = 0, bits = 0, p = 0;
  const write = (code: number) => {
    let sp = 0;
    for (let c = code; c >= 0 && sp < 4097; c = prefix[c]) stack[sp++] = suffix[c];
    while (sp > 0 && pos < count) out[pos++] = stack[--sp];
  };
  while (pos < count) {
    while (bits < size && p < data.length) {
      cur |= data[p++] << bits;
      bits += 8;
    }
    if (bits < size) break;
    const code = cur & ((1 << size) - 1);
    cur >>>= size;
    bits -= size;
    if (code === clear) {
      size = minCode + 1;
      next = eoi + 1;
      old = -1;
      continue;
    }
    if (code === eoi) break;
    if (old < 0) {
      if (code >= clear) break;
      write(code);
      old = code;
      continue;
    }
    if (code < next) {
      write(code);
      if (next < 4096) {
        prefix[next] = old;
        suffix[next] = first[code];
        first[next] = first[old];
        next++;
      }
    } else {
      if (next < 4096) {
        prefix[next] = old;
        suffix[next] = first[old];
        first[next] = first[old];
        next++;
      }
      write(next - 1);
    }
    if (next >= 1 << size && size < 12) size++;
    old = code;
  }
  return out;
}

// ---------- encoder ----------
/** `loop`: true = forever, false = once, a number = how many times it plays (0 = forever). */
export function encodeGif(frames: AnimFrame[], loop: boolean | number = true): Uint8Array {
  const plays = loop === true ? 0 : loop === false ? 1 : Math.max(0, Math.round(loop));
  if (!frames.length) throw new Error('no frames');
  const W = frames[0].img.width, H = frames[0].img.height;
  const { palette, exact } = buildPalette(frames.map((f) => f.img));
  const idx = indexer(palette, exact);
  let bitsPer = 1;
  while (1 << bitsPer < palette.length + 1) bitsPer++;
  const tableSize = 1 << bitsPer;
  const bytes: number[] = [];
  const push = (...v: number[]) => bytes.push(...v);
  const u16 = (v: number) => push(v & 255, (v >> 8) & 255);
  for (const ch of 'GIF89a') push(ch.charCodeAt(0));
  u16(W);
  u16(H);
  push(0x80 | 0x70 | (bitsPer - 1), 0, 0);
  push(0, 0, 0); // index 0: transparent
  for (let i = 0; i < tableSize - 1; i++) {
    const c = palette[i] ?? 0;
    push((c >> 16) & 255, (c >> 8) & 255, c & 255);
  }
  if (plays !== 1 && frames.length > 1) {
    // NETSCAPE loop count = repeats after the first play (0 = forever)
    const n = plays === 0 ? 0 : Math.min(65535, plays - 1);
    push(0x21, 0xff, 11);
    for (const ch of 'NETSCAPE2.0') push(ch.charCodeAt(0));
    push(3, 1, n & 255, n >> 8, 0);
  }
  const minCode = Math.max(2, bitsPer);
  for (const f of frames) {
    const ind = new Uint8Array(W * H);
    const d = f.img.data;
    for (let i = 0; i < W * H; i++) ind[i] = d[i * 4 + 3] < 128 ? 0 : idx(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    // graphic control: restore to background (keeps transparent frames clean), index 0 transparent
    push(0x21, 0xf9, 4, (2 << 2) | 1);
    u16(Math.max(2, Math.round(f.delayMs / 10)));
    push(0, 0);
    push(0x2c);
    u16(0);
    u16(0);
    u16(W);
    u16(H);
    push(0);
    push(minCode);
    const lz = lzwEncode(ind, minCode);
    for (let i = 0; i < lz.length; i += 255) {
      const n = Math.min(255, lz.length - i);
      push(n);
      for (let k = 0; k < n; k++) bytes.push(lz[i + k]);
    }
    push(0);
  }
  push(0x3b);
  return Uint8Array.from(bytes);
}

// ---------- decoder ----------
export function isGif(b: Uint8Array): boolean {
  return b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46;
}

export function decodeGif(b: Uint8Array): AnimFrame[] {
  if (!isGif(b)) throw new Error('not a gif');
  let p = 6;
  const u16 = () => {
    const v = b[p] | (b[p + 1] << 8);
    p += 2;
    return v;
  };
  const W = u16(), H = u16();
  const flags = b[p++];
  const bgIndex = b[p++];
  p++;
  const readTable = (n: number) => {
    const tbl = b.subarray(p, p + n * 3);
    p += n * 3;
    return tbl;
  };
  const global = flags & 0x80 ? readTable(1 << ((flags & 7) + 1)) : null;
  void bgIndex;
  const canvas = new Uint8ClampedArray(W * H * 4);
  const frames: AnimFrame[] = [];
  let delay = 100, transp = -1, disposal = 0;
  while (p < b.length) {
    const block = b[p++];
    if (block === 0x3b) break;
    if (block === 0x21) {
      const label = b[p++];
      if (label === 0xf9) {
        p++; // size
        const f = b[p++];
        disposal = (f >> 2) & 7;
        delay = u16() * 10 || 100;
        transp = f & 1 ? b[p] : -1;
        p++;
        p++; // terminator
      } else {
        while (p < b.length && b[p]) p += b[p] + 1;
        p++;
      }
      continue;
    }
    if (block !== 0x2c) break;
    const fx = u16(), fy = u16(), fw = u16(), fh = u16();
    const lf = b[p++];
    const local = lf & 0x80 ? readTable(1 << ((lf & 7) + 1)) : null;
    const interlaced = !!(lf & 0x40);
    const minCode = b[p++];
    const chunks: number[] = [];
    while (p < b.length && b[p]) {
      const n = b[p++];
      for (let k = 0; k < n; k++) chunks.push(b[p + k]);
      p += n;
    }
    p++;
    const ind = lzwDecode(Uint8Array.from(chunks), minCode, fw * fh);
    const tbl = local ?? global;
    const before = disposal === 3 ? canvas.slice() : null;
    const rowOf = (r: number) => {
      if (!interlaced) return r;
      const passes = [
        [0, 8],
        [4, 8],
        [2, 4],
        [1, 2]
      ];
      let k = r;
      for (const [start, step] of passes) {
        const n = Math.ceil((fh - start) / step);
        if (k < n) return start + k * step;
        k -= n;
      }
      return r;
    };
    if (tbl)
      for (let r = 0; r < fh; r++) {
        const y = fy + rowOf(r);
        if (y >= H) continue;
        for (let x = 0; x < fw; x++) {
          const X = fx + x;
          if (X >= W) continue;
          const c = ind[r * fw + x];
          if (c === transp) continue;
          const o = (y * W + X) * 4;
          canvas[o] = tbl[c * 3];
          canvas[o + 1] = tbl[c * 3 + 1];
          canvas[o + 2] = tbl[c * 3 + 2];
          canvas[o + 3] = 255;
        }
      }
    frames.push({ img: { width: W, height: H, data: canvas.slice() }, delayMs: delay });
    if (disposal === 2)
      for (let y = fy; y < Math.min(H, fy + fh); y++) canvas.fill(0, (y * W + fx) * 4, (y * W + Math.min(W, fx + fw)) * 4);
    else if (disposal === 3 && before) canvas.set(before);
    delay = 100;
    transp = -1;
    disposal = 0;
  }
  return frames;
}

// ---------- APNG ----------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const v of bytes) c = crcTable[(c ^ v) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
  return out;
}
/** The IDAT payloads and IHDR of a PNG made by encodePng. */
function pngParts(png: Uint8Array): { ihdr: Uint8Array; idat: Uint8Array[] } {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let p = 8;
  let ihdr: Uint8Array = new Uint8Array();
  const idat: Uint8Array[] = [];
  while (p < png.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(...png.subarray(p + 4, p + 8));
    const data = png.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') ihdr = data;
    else if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  return { ihdr, idat };
}

export function encodeApng(frames: AnimFrame[], loop: boolean | number = true): Uint8Array {
  const plays = loop === true ? 0 : loop === false ? 1 : Math.max(0, Math.round(loop));
  const parts: Uint8Array[] = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])];
  const W = frames[0].img.width, H = frames[0].img.height;
  let seq = 0;
  frames.forEach((f, i) => {
    const { ihdr, idat } = pngParts(encodePng(f.img));
    if (i === 0) {
      parts.push(chunk('IHDR', ihdr));
      const ac = new Uint8Array(8);
      new DataView(ac.buffer).setUint32(0, frames.length);
      new DataView(ac.buffer).setUint32(4, plays);
      parts.push(chunk('acTL', ac));
    }
    const fc = new Uint8Array(26);
    const dv = new DataView(fc.buffer);
    dv.setUint32(0, seq++);
    dv.setUint32(4, W);
    dv.setUint32(8, H);
    dv.setUint32(12, 0);
    dv.setUint32(16, 0);
    dv.setUint16(20, Math.max(1, Math.round(f.delayMs)));
    dv.setUint16(22, 1000);
    fc[24] = 1; // dispose to background
    fc[25] = 0; // replace
    parts.push(chunk('fcTL', fc));
    for (const d of idat) {
      if (i === 0) parts.push(chunk('IDAT', d));
      else {
        const fd = new Uint8Array(4 + d.length);
        new DataView(fd.buffer).setUint32(0, seq++);
        fd.set(d, 4);
        parts.push(chunk('fdAT', fd));
      }
    }
  });
  parts.push(chunk('IEND', new Uint8Array()));
  const total = parts.reduce((a, x) => a + x.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const x of parts) {
    out.set(x, o);
    o += x.length;
  }
  return out;
}
