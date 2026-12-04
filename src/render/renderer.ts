// WebGL2 canvas (ARCHITECTURE 4): one texture per cel, only changed rectangles are uploaded,
// layers are composited into an offscreen texture, then drawn on screen with nearest sampling.
import { celOf, renderList, type Doc } from '../model/doc';
import { clipRect, unionRect, type Rect, type TileGrid } from '../model/tiles';

export type View = { zoom: number; panX: number; panY: number };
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
uniform sampler2D uTex;
uniform float uOpacity;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUv);
  outColor = vec4(c.rgb * c.a, c.a) * uOpacity;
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
out vec4 outColor;
void main() {
  vec2 css = vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y) / uDpr;
  vec2 doc = (css - uView.yz) / uView.x;
  if (doc.x < 0.0 || doc.y < 0.0 || doc.x >= uDocSize.x || doc.y >= uDocSize.y) discard;
  vec3 bg = uBg;
  if (uBgMode == 0) {
    vec2 cell = floor((css - uView.yz) / uCheckSize);
    bg = mod(cell.x + cell.y, 2.0) < 1.0 ? uCheckA : uCheckB;
  }
  vec4 c = texelFetch(uComp, ivec2(floor(doc)), 0);
  outColor = vec4(c.rgb + bg * (1.0 - c.a), 1.0);
}`;

type CelTex = { tex: WebGLTexture; w: number; h: number; dirty: Rect | null };

export class Renderer {
  private gl: WebGL2RenderingContext;
  private layerProg: WebGLProgram;
  private presentProg: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private celTex = new WeakMap<TileGrid, CelTex>();
  private allTex = new Set<WebGLTexture>();
  private comp: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number } | null = null;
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

  private composite(doc: Doc): WebGLTexture {
    const gl = this.gl;
    if (!this.comp || this.comp.w !== doc.width || this.comp.h !== doc.height) {
      const tex = this.newTexture(doc.width, doc.height, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.comp = { tex, fbo, w: doc.width, h: doc.height };
      this.compositeDirty = true;
    }
    if (!this.compositeDirty) return this.comp.tex;
    const list = renderList(doc);
    const textures = list.map(({ layer }) => this.textureFor(celOf(doc, layer).grid));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.comp.fbo);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.layerProg);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.u(this.layerProg, 'uTex'), 0);
    list.forEach(({ opacity }, i) => {
      gl.bindTexture(gl.TEXTURE_2D, textures[i]);
      gl.uniform1f(this.u(this.layerProg, 'uOpacity'), opacity);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.compositeDirty = false;
    return this.comp.tex;
  }

  render(doc: Doc, view: View, dpr: number, bg: Background, stage: [number, number, number]): void {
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
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
