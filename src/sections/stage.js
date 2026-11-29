// The sections' stage (r13c): ONE fixed canvas and one WebGL2 context for every section after the journey that draws in
// 3D or in a shader (the paint shop, the doors, the plinths, the notes, the floor under the name). It is made when the
// first of them comes near and draws only the sections on screen, each cut to its own box on screen, so the page's ground
// (src/light/ground.js, under it) shows everywhere else. The recipe is the pass card's (src/pass/card-stage.js): a
// three.js renderer with no tone mapping of its own and the drive's Post (bloom, AgX, the page's look) for the 3D scenes;
// the shader scenes draw straight into the canvas. Each section's box arrives as an event of the world, not as a box: its
// edge is a soft front rippling as wet ground does, with a faint line of sodium light along it while it moves.
//   const st = createStage({ low }); st.frame(list, { T }); st.dispose()
//   list: [{ kind: '3d' | '2d', el (the section), share, post, render(renderer, target, info) }]
import * as THREE from 'three';
import { Post } from '../../drive/gfx/post.js';
import { LOOK } from '../look.js';

const VS = `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// the edges of each box: alpha 0 outside, a soft front at its top and bottom edge, rippled; written as a multiply onto
// what the scenes drew (premultiplied: colour and alpha together)
const MASK_FS = `precision highp float;
uniform vec2 uRes; uniform float uT, uDpr; uniform vec4 uBox[3]; uniform int uN;
in vec2 vUv; out vec4 o;
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main(){
  float y = (uRes.y - gl_FragCoord.y) / uDpr, x = gl_FragCoord.x / uDpr;   // css px, y down
  float a = 0.0;
  for (int i = 0; i < 3; i++){
    if (i >= uN) break;
    vec4 b = uBox[i];   // top, bottom, feather at the top, feather at the bottom
    float wob = (n1(x * 0.006 + uT * 0.35 + float(i) * 7.0) - 0.5) * 0.7 + (n1(x * 0.021 - uT * 0.6) - 0.5) * 0.3;
    float t0 = b.x + b.z * (0.5 + 0.38 * wob), t1 = b.y - b.w * (0.5 + 0.38 * wob);
    float k = smoothstep(t0 - b.z * 0.5, t0 + b.z * 0.5, y) * (1.0 - smoothstep(t1 - b.w * 0.5, t1 + b.w * 0.5, y));
    if (b.z < 0.5) k = step(b.x, y) * (b.w < 0.5 ? step(y, b.y) : 1.0 - smoothstep(t1 - b.w * 0.5, t1 + b.w * 0.5, y));
    a += k;
  }
  o = vec4(0.0, 0.0, 0.0, clamp(a, 0.0, 1.0));
}`;
// the line of light along a moving front (added)
const LINE_FS = `precision highp float;
uniform vec2 uRes; uniform float uT, uDpr; uniform vec4 uLine[3]; uniform int uN; uniform vec3 uCol;
in vec2 vUv; out vec4 o;
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main(){
  float y = (uRes.y - gl_FragCoord.y) / uDpr, x = gl_FragCoord.x / uDpr;
  vec3 c = vec3(0.0);
  for (int i = 0; i < 3; i++){
    if (i >= uN) break;
    vec4 l = uLine[i];   // y of the front (its middle), its feather, strength, which side (1 top, -1 bottom)
    if (l.z <= 0.0) continue;
    float wob = (n1(x * 0.006 + uT * 0.35 + float(i) * 7.0) - 0.5) * 0.7 + (n1(x * 0.021 - uT * 0.6) - 0.5) * 0.3;
    float yc = l.x + l.w * l.y * 0.38 * wob;
    float d = y - yc;
    float line = exp(-d * d / 3.0) * 0.9 + exp(-d * d / 160.0) * 0.25;
    float along = 0.55 + 0.45 * n1(x * 0.012 + uT * 0.9 + float(i) * 3.0);
    c += uCol * line * along * l.z;
  }
  o = vec4(c, 0.0);
}`;

function tri() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}

export function createStage({ low = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'stage3d'; canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true, depth: true, stencil: false, powerPreference: 'high-performance' });
  if (!(renderer.getContext() instanceof WebGL2RenderingContext)) throw new Error('stage: WebGL2 required');
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.autoClear = false;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  // (r13g: full quality on screen in every state: the device's pixel ratio up to 2, 4 samples, no smaller drawing while a
  // section slides in or out)
  const post = new Post(renderer, { samples: low ? 0 : 4, bloomLevels: 6 });
  post.look = LOOK;
  const cam = new THREE.OrthographicCamera(), geo = tri();
  const mk = (fs, uniforms, blend) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, transparent: true, ...blend });
  const box4 = () => [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()];
  const mask = mk(MASK_FS, { uRes: { value: new THREE.Vector2() }, uT: { value: 0 }, uDpr: { value: 1 }, uBox: { value: box4() }, uN: { value: 0 } },
    { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor });
  const line = mk(LINE_FS, { uRes: { value: new THREE.Vector2() }, uT: { value: 0 }, uDpr: { value: 1 }, uLine: { value: box4() }, uN: { value: 0 }, uCol: { value: new THREE.Vector3(1.0, 0.62, 0.26) } },
    { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  // (r13h audit #2: the hand-over between two sections one under the other: the incoming one drawn into its own target and
  // laid over the outgoing one through a soft mask SEAM px either side of their seam, so no bare ground shows between)
  const OVER_FS = `precision highp float; uniform sampler2D tSrc; uniform vec2 uRes, uIn; uniform float uDpr; in vec2 vUv; out vec4 o;
void main(){ float y = (uRes.y - gl_FragCoord.y) / uDpr; float k = smoothstep(uIn.x, uIn.y, y); o = vec4(texture(tSrc, gl_FragCoord.xy / uRes).rgb, k); }`;
  const over = mk(OVER_FS, { tSrc: { value: null }, uRes: { value: new THREE.Vector2() }, uIn: { value: new THREE.Vector2() }, uDpr: { value: 1 } },
    { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  let hdrB = null;
  const SEAM = 150;
  const quad = new THREE.Mesh(geo, mask); quad.frustumCulled = false;
  const full = (m) => { quad.material = m; renderer.setRenderTarget(null); renderer.render(quad, cam); };

  let W = 1, H = 1, dpr = 1, cssW = 1, cssH = 1;
  function resize() {
    dpr = low ? 1 : Math.min(devicePixelRatio || 1, 2);
    cssW = innerWidth; cssH = innerHeight;
    renderer.setPixelRatio(dpr); renderer.setSize(cssW, cssH, false);
    W = Math.round(cssW * dpr); H = Math.round(cssH * dpr); post.setSize(W, H);
  }
  resize();
  addEventListener('resize', resize);
  let shown = false;
  const show = (on) => { if (on !== shown) { shown = on; canvas.style.visibility = on ? 'visible' : 'hidden'; } };
  show(false);

  // the page's ground under the stage: where a 3D section is opaque on screen the ground is cut away (a clip on .ground,
  // or hidden while the section covers the window), so only one of the two full-window canvases is lit there
  const root = document.documentElement;
  let gKey = '', groundEl = null;
  function groundUnder(three) {
    let t = 0, b = 0, mode = 'none';
    if (three && three.length) {
      const top = Math.min(...three.map((s) => s.top + (s.top > 0 ? (s.feather?.[0] ?? 0) : 0)));
      const bot = Math.max(...three.map((s) => s.bottom - (s.bottom < cssH ? (s.feather?.[1] ?? 0) : 0)));
      if (top <= 0 && bot >= cssH) mode = 'cover';
      else if (bot > top && (top > 0 || bot < cssH)) { mode = 'clip'; t = Math.max(0, top); b = Math.min(cssH, bot); }
    }
    const key = `${mode} ${t.toFixed(0)} ${b.toFixed(0)}`;
    if (key === gKey) return;
    gKey = key;
    // (written on the ground's own element: a variable on the root would restyle the whole page every frame)
    groundEl ??= document.querySelector('.ground');
    if (!groundEl) return;
    groundEl.style.visibility = mode === 'cover' ? 'hidden' : '';
    // (the ground stays above or below the opaque band: two strips are not one inset, so keep the larger side)
    groundEl.style.clipPath = mode !== 'clip' ? '' : t >= cssH - b ? `inset(0 0 ${(cssH - t).toFixed(0)}px 0)` : `inset(${b.toFixed(0)}px 0 0 0)`;
  }
  // a box on screen (css px, y down) as a scissor rectangle in device px (y up)
  const scis = (t, b) => { const y0 = Math.max(0, Math.floor((cssH - Math.min(b, cssH)) * dpr)), y1 = Math.min(H, Math.ceil((cssH - Math.max(t, 0)) * dpr)); return [0, y0, W, Math.max(0, y1 - y0)]; };

  return {
    renderer, post, canvas, get size() { return { W, H, dpr, cssW, cssH }; },
    // draw the sections on screen: each { kind, top, bottom, feather: [top, bottom], line: [y, strength], post, render }
    frame(list, { T = 0 } = {}) {
      const vis = list.filter((s) => s.bottom > 0 && s.top < cssH).sort((a, b) => a.top - b.top);
      // two sections meeting on screen: the outgoing one runs on under the seam, the incoming one fades in over it
      for (let i = 0; i + 1 < vis.length; i++) {
        const a = vis[i], b = vis[i + 1], y = b.top;
        if (Math.abs(a.bottom - y) > 4 || y < -SEAM || y > cssH + SEAM) continue;
        a.bottom = y + SEAM; a.feather = [a.feather?.[0] ?? 0, 0]; a.fadeOut = [y - SEAM, y + SEAM];
        b.top = y - SEAM; b.feather = [0, b.feather?.[1] ?? 0]; b.fadeIn = [y - SEAM, y + SEAM]; b.after = a;
      }
      if (!vis.length) { show(false); groundUnder(null); return false; }
      show(true);
      renderer.setRenderTarget(null); renderer.setScissorTest(false);
      renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false);
      const info = { W, H, dpr, cssW, cssH, T };
      const three = vis.filter((s) => s.kind === '3d');
      if (three.length) {
        const P = post, f = 1;
        const hdr = P.hdr;
        renderer.setRenderTarget(hdr); renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
        for (const s of three) {
          const [x, y, w, h] = scis(s.top, s.bottom);
          if (h <= 0) continue;
          // (an incoming 3D section over an outgoing 3D one: drawn apart, then laid over it through the seam's mask)
          const apart = s.fadeIn && s.after?.kind === '3d';
          let t = hdr;
          if (apart) {
            if (!hdrB || hdrB.width !== hdr.width || hdrB.height !== hdr.height) { hdrB?.dispose(); hdrB = new THREE.WebGLRenderTarget(hdr.width, hdr.height, { type: THREE.HalfFloatType, samples: low ? 0 : 4, depthBuffer: true }); }
            t = hdrB; renderer.setRenderTarget(t); renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
          }
          t.scissor.set(Math.floor(x * f), Math.floor(y * f), Math.ceil(w * f) + 1, Math.ceil(h * f) + 1); t.scissorTest = true; t.viewport.set(0, 0, t.width, t.height);
          s.render(renderer, t, info);
          if (apart) {
            t.scissorTest = false;
            const U = over.uniforms; U.tSrc.value = t.texture; U.uRes.value.set(hdr.width, hdr.height); U.uIn.value.set(s.fadeIn[0], s.fadeIn[1]); U.uDpr.value = dpr;
            quad.material = over; hdr.scissor.set(x, y, w, h); hdr.scissorTest = true; renderer.setRenderTarget(hdr); renderer.render(quad, cam);
          }
        }
        hdr.scissorTest = false;
        const lead = three.reduce((a, b) => ((b.share ?? 0) > (a.share ?? 0) ? b : a));
        // the final pass only inside the boxes
        const t0 = Math.min(...three.map((s) => s.top)), b0 = Math.max(...three.map((s) => s.bottom));
        const [x, y, w, h] = scis(t0, b0);
        renderer.setScissorTest(true); renderer.setScissor(x / dpr, y / dpr, w / dpr, h / dpr);
        P.finish({ exposure: 1, bloom: 0.3, threshold: 2.2, knee: 1, contrast: 1.2, pivot: 0.606, saturation: 1, vignette: 0.28, near: 0.1, far: 200, ...lead.post, time: T, target: null });
        renderer.setScissorTest(false);
      }
      groundUnder(three);
      for (const s of vis.filter((x) => x.kind === '2d')) {
        const [x, y, w, h] = scis(s.top, s.bottom);
        if (h <= 0) continue;
        renderer.setScissorTest(true); renderer.setScissor(x / dpr, y / dpr, w / dpr, h / dpr);
        // (a 2D section at a seam fades in over the one above it, or out over the one under it)
        s.render(renderer, null, (s.fadeIn || s.fadeOut) ? { ...info, fade: [...(s.fadeIn ?? [0, 0]), ...(s.fadeOut ?? [0, 0])] } : info);
        renderer.setScissorTest(false);
      }
      // the boxes' edges, and the light along the fronts that move
      const M = mask.uniforms, L = line.uniforms;
      for (const U of [M, L]) { U.uRes.value.set(W, H); U.uT.value = T; U.uDpr.value = dpr; }
      M.uN.value = Math.min(3, vis.length); L.uN.value = M.uN.value;
      vis.slice(0, 3).forEach((s, i) => {
        M.uBox.value[i].set(s.top, s.bottom, s.feather?.[0] ?? 0, s.feather?.[1] ?? 0);
        L.uLine.value[i].set(s.line?.[0] ?? 0, s.feather?.[0] ?? 0, s.line?.[1] ?? 0, 1);
      });
      full(mask);
      // (r13f: no line of light runs along a moving edge any more; the edges are soft fronts only)
      return true;
    },
    // ahead of the first frame: every program of the post and the edges compiled off the main thread where the browser
    // can, then each drawn once into one pixel (the canvas is hidden), so the first frame on screen compiles nothing
    async warm() {
      const sc = new THREE.Scene();
      for (const m of [post.down, post.up, post.comp, mask, line]) { const q = new THREE.Mesh(geo, m); q.frustumCulled = false; sc.add(q); }
      await renderer.compileAsync(sc, cam).catch(() => {});
      renderer.setRenderTarget(post.hdr); renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
      renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
      post.finish({ exposure: 1, bloom: 0.3, threshold: 2.2, knee: 1, contrast: 1.2, pivot: 0.606, saturation: 1, vignette: 0.28, near: 0.1, far: 200, time: 0, target: null });
      full(mask); full(line);
      renderer.setScissorTest(false);
    },
    // one draw of a scene into one pixel (uploads its geometry and textures, compiles what compileAsync cannot: the
    // shadow maps' programs)
    warmScene(kind, render, info) {
      const hdr = post.hdr;
      if (kind === '3d') { hdr.scissor.set(0, 0, 1, 1); hdr.scissorTest = true; render(renderer, hdr, info); hdr.scissorTest = false; }
      else { renderer.setRenderTarget(null); renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1); render(renderer, null, info); renderer.setScissorTest(false); }
    },
    hide() { show(false); groundUnder(null); },
    dispose() { groundUnder(null); removeEventListener('resize', resize); post.dispose(); hdrB?.dispose(); over.dispose(); mask.dispose(); line.dispose(); geo.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); },
  };
}
