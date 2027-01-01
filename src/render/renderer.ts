// WebGL2 canvas (ARCHITECTURE 4): one texture per cel, only changed rectangles are uploaded,
// layers are blended into offscreen textures (groups isolated, blend modes like model/blend.ts),
// then drawn on screen with nearest sampling.
import { celOf, maskHideAt, soloShown, type Doc, type GroupNode, type LayerNode, type LightLayer } from '../model/doc';
import { applyLight, frozenShapeFor, lightView } from '../model/light';
import { blendIndex, type Blend } from '../model/blend';
import { ADJUST_GLSL, adjustIndex, type AdjustParams } from '../model/adjust';
import { clipRect, unionRect, type Rect, type TileGrid } from '../model/tiles';

export type View = { zoom: number; panX: number; panY: number };
export type ViewFx = { tile: 'off' | 'x' | 'y' | 'both'; gray: boolean; flipX: boolean; mask?: TileGrid | null };
export type Background = { mode: 'checker' | 'solid'; color: [number, number, number]; checkerA: [number, number, number]; checkerB: [number, number, number]; checkerSize: number };

const QUAD_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const LAYER_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uDst;   // accumulated result, premultiplied
uniform sampler2D uSrc;   // layer (straight alpha) or group result (premultiplied)
uniform bool uSrcPremul;
uniform float uOpacity;
uniform int uMode;
uniform sampler2D uBase;  // clipping base (its alpha limits the layer)
uniform int uClip;        // 0 off, 1 base straight, 2 base premultiplied (same alpha either way)
uniform sampler2D uMask;  // layer mask: its alpha is how much to hide
uniform int uUseMask;
out vec4 outColor;
float bl(int m, float cb, float cs) {
  if (m == 1) return cb * cs;
  if (m == 2) return cb + cs - cb * cs;
  if (m == 3) return cb <= 0.5 ? 2.0 * cb * cs : 1.0 - 2.0 * (1.0 - cb) * (1.0 - cs);
  if (m == 4) return min(1.0, cb + cs);
  if (m == 5) return max(0.0, cb - cs);
  if (m == 6) return max(cb, cs);
  if (m == 7) return min(cb, cs);
  return cs;
}
void main() {
  vec4 d = texture(uDst, vUv);
  vec4 s = texture(uSrc, vUv);
  vec3 cs = uSrcPremul ? (s.a > 0.0 ? s.rgb / s.a : vec3(0.0)) : s.rgb;
  float as = s.a * uOpacity;
  if (uClip > 0) as *= texture(uBase, vUv).a;
  if (uUseMask > 0) as *= 1.0 - texture(uMask, vUv).a;
  float ab = d.a;
  vec3 cb = ab > 0.0 ? d.rgb / ab : vec3(0.0);
  vec3 mixed = vec3(
    (1.0 - ab) * cs.r + ab * bl(uMode, cb.r, cs.r),
    (1.0 - ab) * cs.g + ab * bl(uMode, cb.g, cs.g),
    (1.0 - ab) * cs.b + ab * bl(uMode, cb.b, cs.b));
  outColor = vec4(mixed * as + d.rgb * (1.0 - as), as + ab * (1.0 - as));
}`;

const ADJUST_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uDst;   // accumulated result, premultiplied
uniform sampler2D uBase;
uniform int uClip;
uniform sampler2D uMask;
uniform int uUseMask;
uniform int uAdjType;
uniform vec3 uAdj;
uniform float uOpacity;
out vec4 outColor;
${ADJUST_GLSL}
void main() {
  vec4 d = texture(uDst, vUv);
  if (d.a <= 0.0) { outColor = d; return; }
  vec3 c = d.rgb / d.a;
  float k = uOpacity;
  if (uClip > 0) k *= texture(uBase, vUv).a;
  if (uUseMask > 0) k *= 1.0 - texture(uMask, vUv).a;
  vec3 r = mix(c, adjust(uAdjType, uAdj, c), k);
  outColor = vec4(r * d.a, d.a);
}`;

const PRESENT_FS = `#version 300 es
precision highp float;
uniform sampler2D uComp;
uniform vec2 uDocSize;
uniform vec3 uView;      // zoom, panX, panY (CSS px)
uniform float uDpr;
uniform float uCanvasH;  // device px
uniform int uBgMode;     // 0 checker, 1 solid
uniform vec3 uBg;
uniform vec3 uCheckA;
uniform vec3 uCheckB;
uniform float uCheckSize; // CSS px
uniform int uTile;        // 0 off, 1 x, 2 y, 3 both
uniform bool uGray;
uniform bool uFlipX;
uniform sampler2D uShowMask; // shown instead of the picture (mask view): white shows, black hides
uniform bool uMaskView;
out vec4 outColor;
void main() {
  vec2 css = vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y) / uDpr;
  vec2 doc = (css - uView.yz) / uView.x;
  bool tx = uTile == 1 || uTile == 3;
  bool ty = uTile == 2 || uTile == 3;
  bool outside = doc.x < 0.0 || doc.y < 0.0 || doc.x >= uDocSize.x || doc.y >= uDocSize.y;
  if ((!tx && (doc.x < 0.0 || doc.x >= uDocSize.x)) || (!ty && (doc.y < 0.0 || doc.y >= uDocSize.y))) discard;
  if (tx) doc.x = mod(doc.x, uDocSize.x);
  if (ty) doc.y = mod(doc.y, uDocSize.y);
  if (uFlipX) doc.x = uDocSize.x - doc.x - 0.0001;
  vec3 bg = uBg;
  if (uBgMode == 0) {
    vec2 cell = floor((css - uView.yz) / uCheckSize);
    bg = mod(cell.x + cell.y, 2.0) < 1.0 ? uCheckA : uCheckB;
  }
  vec4 c = texelFetch(uComp, ivec2(floor(doc)), 0);
  if (uMaskView) c = vec4(vec3(1.0 - texelFetch(uShowMask, ivec2(floor(doc)), 0).a), 1.0);
  vec3 rgb = c.rgb + bg * (1.0 - c.a);
  if (uGray) rgb = vec3(dot(rgb, vec3(0.299, 0.587, 0.114)));
  if (outside) rgb *= 0.82;
  outColor = vec4(rgb, 1.0);
}`;

type CelTex = { tex: WebGLTexture; w: number; h: number; dirty: Rect | null; used: number };
type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };

/** Premultiplied bytes from the GPU to straight alpha (what 2D canvases and PNGs use). */
function unpremultiply(buf: Uint8Array, n: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const a = buf[i * 4 + 3];
    if (!a) continue;
    out[i * 4] = (buf[i * 4] * 255) / a;
    out[i * 4 + 1] = (buf[i * 4 + 1] * 255) / a;
    out[i * 4 + 2] = (buf[i * 4 + 2] * 255) / a;
    out[i * 4 + 3] = a;
  }
  return out;
}

/** Whether a layer (or anything inside a group) draws from this grid in the given frame. */
function holdsGrid(n: LayerNode, grid: TileGrid, frame: string | undefined): boolean {
  if (n.mask?.grid === grid) return true;
  if (n.kind === 'pixel') return !!frame && n.cels.get(frame)?.grid === grid;
  if (n.kind === 'group') return n.children.some((c) => holdsGrid(c, grid, frame));
  return false;
}

export class Renderer {
  private gl: WebGL2RenderingContext;
  private layerProg: WebGLProgram;
  private presentProg: WebGLProgram;
  private adjustProg: WebGLProgram;
  /** Copies of group results used as clipping bases, one per depth. */
  private bases: Target[] = [];
  private emptyTex: WebGLTexture | null = null;
  private vao: WebGLVertexArrayObject;
  private celTex = new Map<TileGrid, CelTex>();
  private allTex = new Set<WebGLTexture>();
  private comp: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number } | null = null;
  /** Two render targets per group depth, used in turn while blending layers. */
  private levels: { a: Target; b: Target }[] = [];
  private loc = new Map<string, WebGLUniformLocation | null>();
  compositeDirty = true;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.layerProg = this.program(QUAD_VS, LAYER_FS);
    this.presentProg = this.program(QUAD_VS, PRESENT_FS);
    this.adjustProg = this.program(QUAD_VS, ADJUST_FS);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (const p of [this.layerProg, this.presentProg, this.adjustProg]) {
      const a = gl.getAttribLocation(p, 'aPos');
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  private program(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    return p;
  }

  private u(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    const key = (p === this.layerProg ? 'L:' : p === this.adjustProg ? 'A:' : 'P:') + name;
    if (!this.loc.has(key)) this.loc.set(key, this.gl.getUniformLocation(p, name));
    return this.loc.get(key)!;
  }

  private newTexture(w: number, h: number, data: ArrayBufferView | null): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this.allTex.add(t);
    return t;
  }

  /** Forget every texture (new document or canvas size change). */
  reset(): void {
    for (const t of this.allTex) this.gl.deleteTexture(t);
    this.allTex.clear();
    this.celTex = new Map();
    this.texBytes = 0;
    if (this.comp) this.gl.deleteFramebuffer(this.comp.fbo);
    this.comp = null;
    for (const l of this.levels) {
      this.gl.deleteFramebuffer(l.a.fbo);
      this.gl.deleteFramebuffer(l.b.fbo);
    }
    this.levels = [];
    for (const b of this.bases) this.gl.deleteFramebuffer(b.fbo);
    this.bases = [];
    this.maskedBases = [];
    this.blank = null;
    this.emptyTex = null;
    this.compositeDirty = true;
    this.fullDirty = true;
    this.lightCache.clear();
    this.stroke = null;
  }

  /** GPU memory kept for layer pictures before the least recently drawn ones are let go (about 160 MB). */
  private static TEX_BUDGET = 160 * 1024 * 1024;
  private texBytes = 0;
  private useStamp = 0;
  private dropTexture(grid: TileGrid, ct: { tex: WebGLTexture; w: number; h: number }): void {
    this.gl.deleteTexture(ct.tex);
    this.allTex.delete(ct.tex);
    this.celTex.delete(grid);
    this.texBytes -= ct.w * ct.h * 4;
  }
  /**
   * Frees layer pictures (other frames, layers no longer shown...) once the budget is passed, least
   * recently drawn first; integrated graphics share the computer's memory, so this keeps long
   * animations from filling it. Pictures drawn in the last composite always stay.
   */
  private trimTextures(): void {
    if (this.texBytes <= Renderer.TEX_BUDGET) return;
    const old = [...this.celTex.entries()].filter(([, ct]) => ct.used < this.useStamp).sort((a, b) => a[1].used - b[1].used);
    for (const [grid, ct] of old) {
      if (this.texBytes <= Renderer.TEX_BUDGET * 0.75) break;
      this.dropTexture(grid, ct);
    }
  }

  markDirty(grid: TileGrid, rect: Rect): void {
    const ct = this.celTex.get(grid);
    if (ct) {
      const r = clipRect(rect, ct.w, ct.h);
      if (r) ct.dirty = unionRect(ct.dirty, r);
    }
    this.compositeDirty = true;
    this.pixelDirty = unionRect(this.pixelDirty, rect);
    this.dirtyGrids.add(grid);
  }

  /** Layers were added, hidden, moved, re-blended...: the next composite starts from scratch. */
  invalidate(): void {
    this.compositeDirty = true;
    this.fullDirty = true;
    this.stroke = null;
  }

  /** where pixels changed since the last composite (only pixels: see fullDirty) */
  private pixelDirty: Rect | null = null;
  /** something other than pixels changed: nothing of the last composite can be reused */
  private fullDirty = true;
  /** counts composites, so readers can tell whether the picture changed */
  compVersion = 0;
  /** last light result per lighting layer: lets a stroke under a light redo only what it touched */
  private lightCache = new Map<string, { w: number; h: number; key: string; inp: Uint8Array; out: Uint8Array }>();

  private textureFor(grid: TileGrid): WebGLTexture {
    let ct = this.celTex.get(grid);
    if (ct && (ct.w !== grid.width || ct.h !== grid.height)) {
      this.dropTexture(grid, ct);
      ct = undefined;
    }
    if (!ct) {
      const full = grid.readRect({ x: 0, y: 0, w: grid.width, h: grid.height });
      ct = { tex: this.newTexture(grid.width, grid.height, full), w: grid.width, h: grid.height, dirty: null, used: this.useStamp };
      this.celTex.set(grid, ct);
      this.texBytes += grid.width * grid.height * 4;
      return ct.tex;
    }
    ct.used = this.useStamp;
    if (ct.dirty) {
      const r = ct.dirty;
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, ct.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x, r.y, r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, grid.readRect(r));
      ct.dirty = null;
    }
    return ct.tex;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const tex = this.newTexture(w, h, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  private level(depth: number, w: number, h: number): { a: Target; b: Target } {
    let l = this.levels[depth];
    if (!l || l.a.w !== w || l.a.h !== h) {
      l = { a: this.target(w, h), b: this.target(w, h) };
      this.levels[depth] = l;
    }
    return l;
  }

  private clear(t: Target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.w, t.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** dst = blend(src over read) */
  private blendInto(read: Target, write: Target, src: WebGLTexture, premul: boolean, opacity: number, mode: Blend, base: WebGLTexture | null = null, mask: WebGLTexture | null = null) {
    const gl = this.gl;
    const p = this.layerProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo);
    gl.viewport(0, 0, write.w, write.h);
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, read.tex);
    gl.uniform1i(this.u(p, 'uDst'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(this.u(p, 'uSrc'), 1);
    gl.uniform1i(this.u(p, 'uSrcPremul'), premul ? 1 : 0);
    gl.uniform1f(this.u(p, 'uOpacity'), opacity);
    gl.uniform1i(this.u(p, 'uMode'), blendIndex(mode));
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, base ?? this.empty());
    gl.uniform1i(this.u(p, 'uBase'), 2);
    gl.uniform1i(this.u(p, 'uClip'), base ? 1 : 0);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, mask ?? this.empty());
    gl.uniform1i(this.u(p, 'uMask'), 3);
    gl.uniform1i(this.u(p, 'uUseMask'), mask ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** A cleared target of the document size (read side for drawing a layer alone). */
  private blankTarget(w: number, h: number): Target {
    if (!this.blank || this.blank.w !== w || this.blank.h !== h) this.blank = this.target(w, h);
    this.clear(this.blank);
    return this.blank;
  }
  private blank: Target | null = null;
  private maskedBases: Target[] = [];

  /** The layer drawn alone through its mask, kept as a clipping base. */
  private maskedBase(depth: number, src: WebGLTexture, premul: boolean, mask: WebGLTexture, w: number, h: number): WebGLTexture {
    let t = this.maskedBases[depth];
    if (!t || t.w !== w || t.h !== h) t = this.maskedBases[depth] = this.target(w, h);
    this.blendInto(this.blankTarget(w, h), t, src, premul, 1, 'normal' as Blend, null, mask);
    return t.tex;
  }

  private empty(): WebGLTexture {
    if (!this.emptyTex) this.emptyTex = this.newTexture(1, 1, new Uint8Array(4));
    return this.emptyTex;
  }

  /** write = adjust(read), mixed in by opacity (and the clipping base when given). */
  private adjustInto(read: Target, write: Target, a: AdjustParams, opacity: number, base: WebGLTexture | null, mask: WebGLTexture | null = null) {
    const gl = this.gl;
    const p = this.adjustProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo);
    gl.viewport(0, 0, write.w, write.h);
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, read.tex);
    gl.uniform1i(this.u(p, 'uDst'), 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, base ?? this.empty());
    gl.uniform1i(this.u(p, 'uBase'), 2);
    gl.uniform1i(this.u(p, 'uClip'), base ? 1 : 0);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, mask ?? this.empty());
    gl.uniform1i(this.u(p, 'uMask'), 3);
    gl.uniform1i(this.u(p, 'uUseMask'), mask ? 1 : 0);
    gl.uniform1i(this.u(p, 'uAdjType'), adjustIndex(a.type));
    gl.uniform3f(this.u(p, 'uAdj'), a.a, a.b, a.c);
    gl.uniform1f(this.u(p, 'uOpacity'), opacity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }

  /**
   * write = the light shone on read. The light needs the pixels around each pixel (the shape),
   * so this one is worked out on the CPU from the group so far, then sent back.
   */
  private lightInto(read: Target, write: Target, n: LightLayer): void {
    const gl = this.gl;
    const W = read.w, H = read.h;
    const key = JSON.stringify(n.light) + ':' + n.opacity + ':' + (n.mask?.enabled ? 'm' : '') + ':' + (n.hand?.ver ?? 0) + ':' + lightView();
    const cached = this.lightCache.get(n.id);
    const masked = !!n.mask?.enabled;
    gl.bindFramebuffer(gl.FRAMEBUFFER, read.fbo);
    // while drawing (shape kept as it was), only the pixels that changed are lit again
    const r = this.region;
    const kept = frozenShapeFor(W, H, n.light);
    if (cached && cached.w === W && cached.h === H && cached.key === key && kept && r && !masked) {
      const part = new Uint8Array(r.w * r.h * 4);
      gl.readPixels(r.x, r.y, r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, part);
      for (let y = 0; y < r.h; y++) cached.inp.set(part.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((r.y + y) * W + r.x) * 4);
      const acc = new Float32Array(W * H * 4);
      for (let y = r.y; y < r.y + r.h; y++) for (let i = (y * W + r.x) * 4, e = (y * W + r.x + r.w) * 4; i < e; i++) acc[i] = cached.inp[i] / 255;
      applyLight(acc, W, H, n.light, n.opacity, kept, r, n.hand, lightView());
      for (let y = r.y; y < r.y + r.h; y++)
        for (let i = (y * W + r.x) * 4, e = (y * W + r.x + r.w) * 4; i < e; i++) cached.out[i] = Math.max(0, Math.min(255, Math.round(acc[i] * 255)));
      gl.bindTexture(gl.TEXTURE_2D, write.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, cached.out);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }
    const bytes = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    const acc = new Float32Array(W * H * 4);
    for (let i = 0; i < acc.length; i++) acc[i] = bytes[i] / 255;
    applyLight(acc, W, H, n.light, n.opacity, undefined, undefined, n.hand, lightView());
    const out = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const k = masked ? 1 - maskHideAt(n, i % W, (i / W) | 0) : 1;
      for (let c = 0; c < 4; c++) {
        const o = i * 4 + c;
        out[o] = c === 3 ? bytes[o] : Math.max(0, Math.min(255, Math.round((bytes[o] / 255 + (acc[o] - bytes[o] / 255) * k) * 255)));
      }
    }
    this.lightCache.set(n.id, { w: W, h: H, key, inp: bytes, out });
    gl.bindTexture(gl.TEXTURE_2D, write.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Keeps a copy of a group result so a clipping layer above can use its alpha. */
  private baseCopy(depth: number, src: Target): WebGLTexture {
    const gl = this.gl;
    let t = this.bases[depth];
    if (!t || t.w !== src.w || t.h !== src.h) {
      t = this.target(src.w, src.h);
      this.bases[depth] = t;
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.fbo);
    gl.blitFramebuffer(0, 0, src.w, src.h, 0, 0, src.w, src.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    return t.tex;
  }

  /** Renders a group into its level's targets and returns the one holding the result. */
  private renderGroup(doc: Doc, g: GroupNode, depth: number): Target {
    const { a, b } = this.level(depth, doc.width, doc.height);
    this.clear(a);
    if (depth === 0) {
      const fast = this.strokeComposite(doc, g, a, b);
      if (fast) return fast;
    }
    return this.renderRange(doc, g, depth, 0, g.children.length, a, b);
  }

  /** Blends children [from, to) of a group onto `read` (ping-ponging with `write`); returns the result. */
  private renderRange(doc: Doc, g: GroupNode, depth: number, from: number, to: number, read: Target, write: Target): Target {
    let base: WebGLTexture | null = null;
    let baseShown = true;
    for (let ci = from; ci < to; ci++) {
      const child = g.children[ci];
      const clipping = !!child.clip && ci > 0 && child.kind !== 'light';
      const nextClips = !!g.children[ci + 1]?.clip;
      if (!clipping) {
        base = null;
        baseShown = child.visible && (!this.solo || this.solo.has(child.id));
      }
      if (!child.visible || (this.solo && !this.solo.has(child.id)) || (clipping && !baseShown)) continue;
      if (child.kind === 'light') {
        this.lightInto(read, write, child);
        [read, write] = [write, read];
        continue;
      }
      const clipTex = clipping ? base : null;
      const maskTex = child.mask?.enabled ? this.textureFor(child.mask.grid) : null;
      if (child.kind === 'adjust') {
        if (clipping && !base) continue;
        this.adjustInto(read, write, child.adjust, child.opacity, clipTex, maskTex);
        [read, write] = [write, read];
        continue;
      }
      let src: WebGLTexture;
      let premul: boolean;
      if (child.kind === 'group') {
        if (depth > 24) continue;
        const res = this.renderGroup(doc, child, depth + 1);
        src = res.tex;
        premul = true;
        if (!clipping && nextClips) src = this.baseCopy(depth, res);
      } else {
        src = this.textureFor(celOf(doc, child).grid);
        premul = false;
      }
      if (!clipping && nextClips) base = maskTex ? this.maskedBase(depth, src, premul, maskTex, doc.width, doc.height) : src;
      this.blendInto(read, write, src, premul, child.opacity, child.blendMode as Blend, clipTex, maskTex);
      [read, write] = [write, read];
    }
    return read;
  }

  /**
   * Drawing fast path (like Aseprite): while a stroke changes only one top-level layer (or one
   * group), everything under it and everything over it is blended once and kept; each frame then
   * only puts the changed layer between the two. With many layers this turns N blends per frame into
   * two. Used only when it gives the same picture: the layers over it must be plain (normal blend,
   * no adjustment or lighting layer, no clipping onto it).
   */
  private strokeComposite(doc: Doc, g: GroupNode, a: Target, b: Target): Target | null {
    const W = doc.width, H = doc.height;
    if (this.fullDirty || !this.dirtyGrids.size) {
      this.stroke = null;
      return null;
    }
    // which top-level child holds every changed grid
    const frame = doc.frames[doc.activeFrame]?.id;
    let idx = -1;
    for (const grid of this.dirtyGrids) {
      const i = g.children.findIndex((c) => holdsGrid(c, grid, frame));
      if (i < 0 || (idx >= 0 && i !== idx)) {
        this.stroke = null;
        return null;
      }
      idx = i;
    }
    const child = g.children[idx];
    if (child.kind === 'light' || child.clip || g.children[idx + 1]?.clip) {
      this.stroke = null;
      return null;
    }
    const shown = (c: (typeof g.children)[number]) => c.visible && (!this.solo || this.solo.has(c.id));
    for (let i = idx + 1; i < g.children.length; i++) {
      const c = g.children[i];
      if (!shown(c)) continue;
      if (c.kind === 'adjust' || c.kind === 'light' || c.blendMode !== 'normal') {
        this.stroke = null;
        return null;
      }
    }
    const key = `${doc.id}:${frame}:${idx}:${W}x${H}`;
    if (!this.stroke || this.stroke.key !== key || this.stroke.below.w !== W || this.stroke.below.h !== H) {
      const below = this.stroke?.below.w === W && this.stroke.below.h === H ? this.stroke.below : this.target(W, H);
      const above = this.stroke?.above.w === W && this.stroke.above.h === H ? this.stroke.above : this.target(W, H);
      // under: the usual blending of the children below
      this.clear(a);
      this.copyTarget(this.renderRange(doc, g, 0, 0, idx, a, b), below);
      // over: the children above blended on their own (plain "over" blending gives the same result)
      this.clear(a);
      this.copyTarget(this.renderRange(doc, g, 0, idx + 1, g.children.length, a, b), above);
      this.stroke = { key, below, above };
    }
    // each frame: under, then the changed child, then over
    this.copyTarget(this.stroke.below, a);
    const mid = this.renderRange(doc, g, 0, idx, idx + 1, a, b);
    const out = mid === a ? b : a;
    this.blendInto(mid, out, this.stroke.above.tex, true, 1, 'normal' as Blend);
    return out;
  }

  /** what is kept for the drawing fast path (see strokeComposite) */
  private stroke: { key: string; below: Target; above: Target } | null = null;
  /** grids whose pixels changed since the last composite */
  private dirtyGrids = new Set<TileGrid>();

  private copyTarget(src: Target, dst: Target): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst.fbo);
    gl.blitFramebuffer(0, 0, src.w, src.h, 0, 0, dst.w, dst.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  /** layers drawn while some are solo (null: none is) */
  private solo: Set<string> | null = null;
  /** the part of the picture whose pixels changed for this composite (null: all of it) */
  private region: Rect | null = null;

  private composite(doc: Doc): WebGLTexture {
    const gl = this.gl;
    if (!this.comp || this.comp.w !== doc.width || this.comp.h !== doc.height) {
      this.comp = this.target(doc.width, doc.height);
      this.compositeDirty = true;
    }
    if (!this.compositeDirty) return this.comp.tex;
    gl.disable(gl.BLEND);
    this.solo = soloShown(doc.root);
    this.region = this.fullDirty ? null : this.pixelDirty ? clipRect(this.pixelDirty, doc.width, doc.height) : null;
    this.useStamp++;
    const result = this.renderGroup(doc, doc.root, 0);
    this.trimTextures();
    this.pixelDirty = null;
    this.dirtyGrids.clear();
    this.fullDirty = false;
    this.compVersion++;
    // copy the result into the stable composite texture
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, result.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.comp.fbo);
    gl.blitFramebuffer(0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.compositeDirty = false;
    return this.comp.tex;
  }

  // ---------- reading the picture back for previews, without stopping the GPU ----------
  // A plain readPixels makes the page wait until the GPU has finished everything queued, which on
  // integrated graphics can take several milliseconds every time. Previews instead ask for a copy
  // into a GPU buffer, carry on, and pick the copy up a frame or two later when it is ready.
  private pending: { buf: WebGLBuffer; sync: WebGLSync; w: number; h: number; ver: number; doc: string } | null = null;
  /** the newest copy picked up: straight-alpha RGBA */
  live: { data: Uint8ClampedArray; w: number; h: number; ver: number; doc: string } | null = null;

  /** Starts copying the composite into a buffer (nothing happens while a copy is still on its way). */
  requestReadback(doc: Doc): void {
    if (this.pending || !this.comp || this.comp.w !== doc.width || this.comp.h !== doc.height) return;
    const gl = this.gl;
    const W = doc.width, H = doc.height;
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, W * H * 4, gl.STREAM_READ);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.comp.fbo);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      gl.deleteBuffer(buf);
      return;
    }
    gl.flush();
    this.pending = { buf, sync, w: W, h: H, ver: this.compVersion, doc: doc.id };
  }

  get readbackPending(): boolean {
    return !!this.pending;
  }

  /** Picks up a finished copy (true when a new one arrived). Never waits. */
  pollReadback(): boolean {
    const p = this.pending;
    if (!p) return false;
    const gl = this.gl;
    const st = gl.clientWaitSync(p.sync, 0, 0);
    if (st === gl.TIMEOUT_EXPIRED) return false;
    this.pending = null;
    gl.deleteSync(p.sync);
    if (st === gl.WAIT_FAILED) {
      gl.deleteBuffer(p.buf);
      return false;
    }
    const buf = new Uint8Array(p.w * p.h * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, p.buf);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, buf);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(p.buf);
    this.live = { data: unpremultiply(buf, p.w * p.h), w: p.w, h: p.h, ver: p.ver, doc: p.doc };
    return true;
  }

  /** The composite as straight-alpha RGBA, top row first (navigator, thumbnails). */
  readComposite(doc: Doc): Uint8ClampedArray | null {
    if (!this.comp || this.comp.w !== doc.width || this.comp.h !== doc.height) return null;
    const gl = this.gl;
    const W = doc.width, H = doc.height;
    const buf = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.comp.fbo);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // The composite texture's row 0 is doc row 0 (uploads are not flipped), so rows match.
    const out = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const a = buf[i * 4 + 3];
      if (!a) continue;
      out[i * 4] = (buf[i * 4] * 255) / a;
      out[i * 4 + 1] = (buf[i * 4 + 1] * 255) / a;
      out[i * 4 + 2] = (buf[i * 4 + 2] * 255) / a;
      out[i * 4 + 3] = a;
    }
    return out;
  }

  /** Only the stage colour (no layers yet). */
  clearStage(stage: [number, number, number]): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(stage[0] / 255, stage[1] / 255, stage[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  render(doc: Doc, view: View, dpr: number, bg: Background, stage: [number, number, number], fx: ViewFx = { tile: 'off', gray: false, flipX: false }): void {
    const gl = this.gl;
    const comp = this.composite(doc);
    const W = this.canvas.width, H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    gl.clearColor(stage[0] / 255, stage[1] / 255, stage[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const p = this.presentProg;
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, comp);
    gl.uniform1i(this.u(p, 'uComp'), 0);
    gl.uniform2f(this.u(p, 'uDocSize'), doc.width, doc.height);
    gl.uniform3f(this.u(p, 'uView'), view.zoom, view.panX, view.panY);
    gl.uniform1f(this.u(p, 'uDpr'), dpr);
    gl.uniform1f(this.u(p, 'uCanvasH'), H);
    gl.uniform1i(this.u(p, 'uBgMode'), bg.mode === 'checker' ? 0 : 1);
    const n = (c: [number, number, number]) => c.map((v) => v / 255) as [number, number, number];
    gl.uniform3f(this.u(p, 'uBg'), ...n(bg.color));
    gl.uniform3f(this.u(p, 'uCheckA'), ...n(bg.checkerA));
    gl.uniform3f(this.u(p, 'uCheckB'), ...n(bg.checkerB));
    gl.uniform1f(this.u(p, 'uCheckSize'), bg.checkerSize);
    gl.uniform1i(this.u(p, 'uTile'), { off: 0, x: 1, y: 2, both: 3 }[fx.tile]);
    gl.uniform1i(this.u(p, 'uGray'), fx.gray ? 1 : 0);
    gl.uniform1i(this.u(p, 'uFlipX'), fx.flipX ? 1 : 0);
    const mt = fx.mask ? this.textureFor(fx.mask) : null;
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, mt ?? this.empty());
    gl.uniform1i(this.u(p, 'uShowMask'), 4);
    gl.uniform1i(this.u(p, 'uMaskView'), mt ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
