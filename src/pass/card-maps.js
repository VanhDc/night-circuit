// Maps for the pass, all made in code.
//
// Brush: a non-repeating texture over the whole card (x along the grain, y across it), seeded, so the same card comes
// out every time. Rows are grooves: each row has its own small slope across and along the grain (R, G, signed), a sheen
// value (B, roughness and reflectance) and its slope squared (A, kept through the mips so a distant view widens the
// lobe instead of losing the grain's energy). A few deeper scratch rows run part of the width.
//
// Engraving: the text is drawn into a 2D canvas (white = cut), blurred on the GPU (two half-float passes) into a
// height field with a narrow bevel, then one pass writes slope (dh/dx, dh/dy per mm), the height and slope squared into
// a mipmapped half-float texture the card's material reads.
import { faces } from './faces.js';
import { GAME } from '../content.js';
import * as THREE from 'three';
import { CARD } from './card-geometry.js';

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (rnd) => { let s = 0; for (let i = 0; i < 4; i++) s += rnd(); return (s - 2) * 1.732; }; // ~N(0,1)
// 1D value noise from a table, smooth (quintic) between lattice points
function noise1(table, x) {
  const n = table.length, i = Math.floor(x), f = x - i, a = table[((i % n) + n) % n], b = table[(((i + 1) % n) + n) % n];
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  return a + (b - a) * u;
}

export function createBrushTexture({ width = 256, height = 2048, seed = 7, anisotropy = 8 } = {}) {
  const rnd = mulberry32(seed);
  const W = width, H = height;
  const tx = new Float32Array(W * H), ty = new Float32Array(W * H), sh = new Float32Array(W * H);
  // across the grain: white per row, plus smoother bands (period 5 and 28 rows)
  const white = Float32Array.from({ length: H }, () => gauss(rnd));
  const t5 = Float32Array.from({ length: Math.ceil(H / 5) + 2 }, () => gauss(rnd));
  const t28 = Float32Array.from({ length: Math.ceil(H / 28) + 2 }, () => gauss(rnd));
  const s9 = Float32Array.from({ length: Math.ceil(H / 9) + 2 }, () => gauss(rnd));
  const s60 = Float32Array.from({ length: Math.ceil(H / 60) + 2 }, () => gauss(rnd));
  const whiteY = Float32Array.from({ length: H }, () => gauss(rnd));
  // along the grain: each row's strength wanders slowly (streaks a few to 20 mm long)
  const env = Float32Array.from({ length: 97 }, () => rnd());
  const phase = Float32Array.from({ length: H }, () => rnd() * 97);
  const rate = Float32Array.from({ length: H }, () => 0.5 + rnd());
  for (let y = 0; y < H; y++) {
    const across = 0.8 * white[y] + 0.22 * noise1(t5, y / 5) + 0.08 * noise1(t28, y / 28);
    const acrossY = 0.7 * whiteY[y] + 0.3 * noise1(t5, y / 5 + 31.7);
    const sheen = 0.55 * noise1(s9, y / 9) + 0.45 * noise1(s60, y / 60);
    for (let x = 0; x < W; x++) {
      const e = 0.25 + 0.75 * noise1(env, phase[y] + (x / W) * 11 * rate[y]);
      const k = y * W + x;
      tx[k] = across * e; ty[k] = acrossY * e; sh[k] = sheen * (0.7 + 0.3 * e);
    }
  }
  // scratches: deeper grooves over part of the width, fading in and out
  const nScratch = Math.round(H / 40);
  for (let s = 0; s < nScratch; s++) {
    const y = Math.floor(rnd() * H), len = 0.15 + rnd() * 0.7, x0 = rnd() * (1 - len * 0.6), amp = (rnd() < 0.5 ? -1 : 1) * (1.2 + rnd() * 1.2);
    for (let x = 0; x < W; x++) {
      const u = (x / W - x0) / len; if (u <= 0 || u >= 1) continue;
      const fade = Math.sin(Math.PI * u) ** 0.6;
      tx[y * W + x] += amp * fade; sh[y * W + x] += 0.6 * fade;
    }
  }
  let mx = 0, my = 0, ms = 0;
  for (let i = 0; i < W * H; i++) { mx = Math.max(mx, Math.abs(tx[i])); my = Math.max(my, Math.abs(ty[i])); ms = Math.max(ms, Math.abs(sh[i])); }
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const a = tx[i] / mx, b = ty[i] / my;
    data[i * 4] = Math.round((0.5 + 0.5 * a) * 255);
    data[i * 4 + 1] = Math.round((0.5 + 0.5 * b) * 255);
    data[i * 4 + 2] = Math.round((0.5 + 0.5 * sh[i] / ms) * 255);
    data[i * 4 + 3] = Math.round(Math.min(1, a * a) * 255);
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = anisotropy; tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Frost: a small tiling noise (two octaves of seeded value noise, period-correct so it wraps) for the laser-cut floor.
export function createFrostTexture({ size = 128, seed = 11, anisotropy = 8 } = {}) {
  const rnd = mulberry32(seed), N = size;
  const lattice = (n) => Float32Array.from({ length: n * n }, () => rnd());
  const L1 = lattice(N / 4), L2 = lattice(N / 2), L3 = lattice(N / 2);
  const vn = (L, n, x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const s = (t) => t * t * (3 - 2 * t), u = s(fx), v = s(fy);
    const at = (i, j) => L[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const a = 0.45 * vn(L1, N / 4, x / 4, y / 4) + 0.55 * vn(L2, N / 2, x / 2, y / 2);
    const b = vn(L3, N / 2, x / 2, y / 2);
    const k = (y * N + x) * 4;
    data[k] = Math.round(a * 255); data[k + 1] = Math.round(b * 255); data[k + 2] = 128; data[k + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = anisotropy; tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---- engraving

const VS = `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const BLUR_FS = `precision highp float;
uniform sampler2D tSrc; uniform vec2 uStep; uniform float uW[6];
in vec2 vUv; out vec4 o;
void main() {
  float h = texture(tSrc, vUv).r * uW[0];
  for (int i = 1; i < 6; i++) h += (texture(tSrc, vUv + uStep * float(i)).r + texture(tSrc, vUv - uStep * float(i)).r) * uW[i];
  o = vec4(h, 0.0, 0.0, 1.0);
}`;
// height h = 1 on the cut floor; slope per mm from central differences; the bevel is shaped a little steeper
const GRAD_FS = `precision highp float;
uniform sampler2D tSrc; uniform vec2 uTexel; uniform vec2 uMmPerUv;
in vec2 vUv; out vec4 o;
float H(vec2 uv) { float b = texture(tSrc, uv).r; return smoothstep(0.04, 0.96, b); }
void main() {
  float h = H(vUv);
  float gx = (H(vUv + vec2(uTexel.x, 0.0)) - H(vUv - vec2(uTexel.x, 0.0))) / (2.0 * uTexel.x * uMmPerUv.x);
  float gy = (H(vUv + vec2(0.0, uTexel.y)) - H(vUv - vec2(0.0, uTexel.y))) / (2.0 * uTexel.y * uMmPerUv.y);
  o = vec4(gx, gy, h, gx * gx + gy * gy);
}`;

function tri() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}

const FIT_CHARS = /[^A-Z0-9 .\-]/g;

export function createEngraver(renderer, { width = 2048, sigma = 1.25, text = GAME.kind, name = GAME.name } = {}) {
  const EW = width, EH = Math.round(width * CARD.h / CARD.w), k = EW / CARD.w; // px per mm
  const canvas = document.createElement('canvas'); canvas.width = EW; canvas.height = EH;
  // opaque canvas, uploaded as premultiplied (identical for opaque pixels): no unpremultiply on the upload path
  const g = canvas.getContext('2d', { alpha: false, willReadFrequently: false });
  const src = new THREE.Texture(canvas);
  src.premultiplyAlpha = true;
  src.minFilter = THREE.LinearFilter; src.magFilter = THREE.LinearFilter; src.generateMipmaps = false; src.colorSpace = THREE.NoColorSpace;
  src.flipY = true;
  const temp = { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace };
  const rtA = new THREE.WebGLRenderTarget(EW, EH, temp), rtB = new THREE.WebGLRenderTarget(EW, EH, temp);
  const out = new THREE.WebGLRenderTarget(EW, EH, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
  out.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const weights = []; { let s = 0; for (let i = 0; i < 6; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); weights.push(w); s += i ? 2 * w : w; } for (let i = 0; i < 6; i++) weights[i] /= s; }
  const mk = (fs, uniforms) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
  const blur = mk(BLUR_FS, { tSrc: { value: null }, uStep: { value: new THREE.Vector2() }, uW: { value: weights } });
  const grad = mk(GRAD_FS, { tSrc: { value: rtB.texture }, uTexel: { value: new THREE.Vector2(1 / EW, 1 / EH) }, uMmPerUv: { value: new THREE.Vector2(CARD.w, CARD.h) } });
  const quad = new THREE.Mesh(tri(), blur); quad.frustumCulled = false;
  const cam = new THREE.OrthographicCamera();

  // type: the page's name face and reading face (src/pass/faces.js)
  const F = faces(), DISPLAY = F.name, TEXT = F.text;
  const setFont = (weight, stretch, px, fam) => {
    g.font = `${weight} ${px}px ${fam}`;
    try { g.fontStretch = stretch; } catch {}
  };
  const capRatio = (fam, weight, stretch) => { setFont(weight, stretch, 200, fam); const m = g.measureText('H'); return (m.actualBoundingBoxAscent || 140) / 200; };
  const spacing = (em, px) => { if ('letterSpacing' in g) g.letterSpacing = `${(em * px).toFixed(2)}px`; };

  const layout = { margin: 6.2, nameCap: 2.35, textCap: 1.5, callCap: 7.6, callBase: CARD.h - 6.6, nameBase: 6.2 + 2.35 };
  let fontCheck = null;

  function draw(callsign) {
    const cs = String(callsign || '').toUpperCase().replace(FIT_CHARS, '').slice(0, 12);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000'; g.fillRect(0, 0, EW, EH);
    g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const m = layout.margin * k;
    // the game, small, wide and heavy
    const rName = capRatio(DISPLAY, 800, 'extra-expanded');
    const pxName = (layout.nameCap * k) / rName;
    setFont(800, 'extra-expanded', pxName, DISPLAY); spacing(0.06, pxName);
    g.fillText(name, m, layout.nameBase * k);
    // one line of text, right-aligned on the same baseline
    const rText = capRatio(TEXT, 500, 'normal');
    const pxText = (layout.textCap * k) / rText;
    setFont(500, 'normal', pxText, TEXT); spacing(0.01, pxText);
    g.textAlign = 'right'; g.fillText(text, EW - m, layout.nameBase * k); g.textAlign = 'left';
    // the callsign, large, fitted to the width
    if (cs.trim()) {
      const rCall = capRatio(DISPLAY, 800, 'extra-expanded');
      let px = (layout.callCap * k) / rCall;
      setFont(800, 'extra-expanded', px, DISPLAY); spacing(0.01, px);
      const wAvail = EW - 2 * m;
      const w0 = g.measureText(cs).width;
      if (w0 > wAvail) { px *= wAvail / w0; setFont(800, 'extra-expanded', px, DISPLAY); spacing(0.01, px); }
      g.fillText(cs, m, layout.callBase * k);
    }
    if ('letterSpacing' in g) g.letterSpacing = '0px';
    return cs;
  }

  function checkFonts() {
    setFont(800, 'normal', 100, DISPLAY); const a = g.measureText('WIDTH TEST').width;
    setFont(800, 'extra-expanded', 100, DISPLAY); const b = g.measureText('WIDTH TEST').width;
    fontCheck = { normal: a, wide: b, stretched: b > a * 1.15, display: document.fonts?.check?.(`800 100px ${DISPLAY}`) ?? null, text: document.fonts?.check?.(`500 100px ${TEXT}`) ?? null };
    return fontCheck;
  }

  let ms = 0;
  // draws the canvas and runs the GPU passes; binds its own targets (the caller saves and restores renderer state)
  let msDraw = 0;
  function engrave(callsign) {
    const t0 = performance.now();
    const cs = draw(callsign);
    msDraw = performance.now() - t0;
    src.needsUpdate = true;
    quad.material = blur;
    blur.uniforms.tSrc.value = src; blur.uniforms.uStep.value.set(1 / EW, 0);
    renderer.setRenderTarget(rtA); renderer.render(quad, cam);
    blur.uniforms.tSrc.value = rtA.texture; blur.uniforms.uStep.value.set(0, 1 / EH);
    renderer.setRenderTarget(rtB); renderer.render(quad, cam);
    quad.material = grad;
    renderer.setRenderTarget(out); renderer.render(quad, cam);
    ms = performance.now() - t0;
    return cs;
  }

  return {
    texture: out.texture, canvas, size: [EW, EH], engrave, checkFonts,
    get fontCheck() { return fontCheck; }, get ms() { return ms; }, get msDraw() { return msDraw; },
    dispose() { src.dispose(); rtA.dispose(); rtB.dispose(); out.dispose(); blur.dispose(); grad.dispose(); quad.geometry.dispose(); },
  };
}
