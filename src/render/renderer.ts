// WebGL2 canvas (ARCHITECTURE 4): one texture per cel, only changed rectangles are uploaded,
// layers are blended into offscreen textures (groups isolated, blend modes like model/blend.ts),
// then drawn on screen with nearest sampling.
import { celOf, type Doc, type GroupNode } from '../model/doc';
import { blendIndex, type Blend } from '../model/blend';
import { clipRect, unionRect, type Rect, type TileGrid } from '../model/tiles';

export type View = { zoom: number; panX: number; panY: number };
export type ViewFx = { tile: 'off' | 'x' | 'y' | 'both'; gray: boolean; flipX: boolean };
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
  float ab = d.a;
  vec3 cb = ab > 0.0 ? d.rgb / ab : vec3(0.0);
  vec3 mixed = vec3(
    (1.0 - ab) * cs.r + ab * bl(uMode, cb.r, cs.r),
    (1.0 - ab) * cs.g + ab * bl(uMode, cb.g, cs.g),
    (1.0 - ab) * cs.b + ab * bl(uMode, cb.b, cs.b));
  outColor = vec4(mixed * as + d.rgb * (1.0 - as), as + ab * (1.0 - as));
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
  vec3 rgb = c.rgb + bg * (1.0 - c.a);
  if (uGray) rgb = vec3(dot(rgb, vec3(0.299, 0.587, 0.114)));
  if (outside) rgb *= 0.82;
  outColor = vec4(rgb, 1.0);
}`;

type CelTex = { tex: WebGLTexture; w: number; h: number; dirty: Rect | null };
type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };

export class Renderer {
  private gl: WebGL2RenderingContext;
  private layerProg: WebGLProgram;
  private presentProg: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private celTex = new WeakMap<TileGrid, CelTex>();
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
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (const p of [this.layerProg, this.presentProg]) {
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
    const key = (p === this.layerProg ? 'L:' : 'P:') + name;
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
    this.celTex = new WeakMap();
    if (this.comp) this.gl.deleteFramebuffer(this.comp.fbo);
    this.comp = null;
    for (const l of this.levels) {
      this.gl.deleteFramebuffer(l.a.fbo);
      this.gl.deleteFramebuffer(l.b.fbo);
    }
    this.levels = [];
    this.compositeDirty = true;
  }

  markDirty(grid: TileGrid, rect: Rect): void {
    const ct = this.celTex.get(grid);
    if (ct) {
      const r = clipRect(rect, ct.w, ct.h);
      if (r) ct.dirty = unionRect(ct.dirty, r);
    }
    this.compositeDirty = true;
  }

  private textureFor(grid: TileGrid): WebGLTexture {
    let ct = this.celTex.get(grid);
    if (!ct || ct.w !== grid.width || ct.h !== grid.height) {
      const full = grid.readRect({ x: 0, y: 0, w: grid.width, h: grid.height });
      ct = { tex: this.newTexture(grid.width, grid.height, full), w: grid.width, h: grid.height, dirty: null };
      this.celTex.set(grid, ct);
      return ct.tex;
    }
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
  private blendInto(read: Target, write: Target, src: WebGLTexture, premul: boolean, opacity: number, mode: Blend) {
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
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Renders a group into its level's targets and returns the one holding the result. */
  private renderGroup(doc: Doc, g: GroupNode, depth: number): Target {
    const { a, b } = this.level(depth, doc.width, doc.height);
    let read = a, write = b;
    this.clear(read);
    for (const child of g.children) {
      if (!child.visible) continue;
      let src: WebGLTexture;
      let premul: boolean;
      if (child.kind === 'group') {
        if (depth > 24) continue;
        src = this.renderGroup(doc, child, depth + 1).tex;
        premul = true;
      } else {
        src = this.textureFor(celOf(doc, child).grid);
        premul = false;
      }
      this.blendInto(read, write, src, premul, child.opacity, child.blendMode as Blend);
      [read, write] = [write, read];
    }
    return read;
  }

  private composite(doc: Doc): WebGLTexture {
    const gl = this.gl;
    if (!this.comp || this.comp.w !== doc.width || this.comp.h !== doc.height) {
      this.comp = this.target(doc.width, doc.height);
      this.compositeDirty = true;
    }
    if (!this.compositeDirty) return this.comp.tex;
    gl.disable(gl.BLEND);
    const result = this.renderGroup(doc, doc.root, 0);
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
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
