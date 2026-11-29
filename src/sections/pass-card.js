// The pass as an object (r13h): a thick ID-1 card (85.6 x 54 mm, 1.8 mm, a rounded bevel all round), brushed and
// graphite-coated titanium, engraved through the coating on both faces, with an enamel livery stripe inlaid on the
// front. Made for the shared stage (src/sections/pass-scene.js); the maps and the brush are the pass's own
// (src/pass/card-maps.js). Written for this page.
//
//   geometry  one swept solid: the edge band with analytic normals, the front (aKind.x 1) and back (aKind.x 2) faces
//   engraver  a canvas drawing (white = cut) blurred on the GPU into a height field, then its slope per mm: any layout
//   material  MeshPhysicalMaterial (anisotropic along the grain) extended: the coating, the cut (bare, frosted), the
//             edge (polished), the enamel stripe (glossy colour), the back's own engraving
//   code128   a real Code 128 (set B) of a string: the bars' widths, start, check and stop included
import * as THREE from 'three';
import { faces } from '../pass/faces.js';

export const CARD = { w: 85.6, h: 54, t: 1.8, corner: 3.4, round: 0.75 };
export const STRIPE = [0, 8.6, 9.8, 11.2];   // mm from the left edge: the enamel band (main) and its line (accent)

export function cardGeometry({ cornerSegments = 32, roundSegments = 14 } = {}) {
  const { w, h, t, corner: rc, round: rf } = CARD;
  const hx = w / 2 - rc, hy = h / 2 - rc;
  const ring = [];
  for (const [cx, cy, a0] of [[hx, hy, 0], [-hx, hy, Math.PI / 2], [-hx, -hy, Math.PI], [hx, -hy, Math.PI * 1.5]]) {
    for (let i = 0; i <= cornerSegments; i++) { const a = a0 + (i / cornerSegments) * (Math.PI / 2); ring.push({ cx, cy, dx: Math.cos(a), dy: Math.sin(a) }); }
  }
  const N = ring.length, zc = t / 2 - rf, prof = [];
  for (let i = 0; i <= roundSegments; i++) { const p = (i / roundSegments) * Math.PI / 2; prof.push({ s: rf - rf * Math.sin(p), z: zc + rf * Math.cos(p), nr: Math.sin(p), nz: Math.cos(p) }); }
  for (let i = 0; i <= roundSegments; i++) { const p = Math.PI / 2 + (i / roundSegments) * Math.PI / 2; prof.push({ s: rf - rf * Math.sin(p), z: -zc + rf * Math.cos(p), nr: Math.sin(p), nz: Math.cos(p) }); }
  const M = prof.length;
  const pos = [], nrm = [], tan = [], kind = [], idx = [];
  const vert = (x, y, z, nx, ny, nz, tx, ty, tz, face, edge) => { pos.push(x, y, z); nrm.push(nx, ny, nz); tan.push(tx, ty, tz, 1); kind.push(face, edge); return pos.length / 3 - 1; };
  const base = 0;
  for (let j = 0; j < M; j++) { const p = prof[j]; for (let i = 0; i < N; i++) { const r = ring[i], rad = rc - p.s; vert(r.cx + rad * r.dx, r.cy + rad * r.dy, p.z, r.dx * p.nr, r.dy * p.nr, p.nz, -r.dy, r.dx, 0, 0, 1); } }
  for (let j = 0; j < M - 1; j++) for (let i = 0; i < N; i++) { const i2 = (i + 1) % N, a = base + j * N + i, b = base + j * N + i2, c = base + (j + 1) * N + i, d = base + (j + 1) * N + i2; idx.push(a, c, b, b, c, d); }
  const front = pos.length / 3;
  vert(0, 0, t / 2, 0, 0, 1, 1, 0, 0, 1, 0);
  for (let i = 0; i < N; i++) { const r = ring[i], rad = rc - rf; vert(r.cx + rad * r.dx, r.cy + rad * r.dy, t / 2, 0, 0, 1, 1, 0, 0, 1, 0); }
  for (let i = 0; i < N; i++) idx.push(front, front + 1 + i, front + 1 + ((i + 1) % N));
  const back = pos.length / 3;
  vert(0, 0, -t / 2, 0, 0, -1, -1, 0, 0, 2, 0);
  for (let i = 0; i < N; i++) { const r = ring[i], rad = rc - rf; vert(r.cx + rad * r.dx, r.cy + rad * r.dy, -t / 2, 0, 0, -1, -1, 0, 0, 2, 0); }
  for (let i = 0; i < N; i++) idx.push(back, back + 1 + ((i + 1) % N), back + 1 + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 2));
  g.setIndex(idx); g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

// ---- the engraver: draw(g, k) paints white where the laser cuts (k: canvas px per mm), on black
const VS = `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const BLUR_FS = `precision highp float; uniform sampler2D tSrc; uniform vec2 uStep; uniform float uW[6]; in vec2 vUv; out vec4 o;
void main() { float h = texture(tSrc, vUv).r * uW[0]; for (int i = 1; i < 6; i++) h += (texture(tSrc, vUv + uStep * float(i)).r + texture(tSrc, vUv - uStep * float(i)).r) * uW[i]; o = vec4(h, 0.0, 0.0, 1.0); }`;
const GRAD_FS = `precision highp float; uniform sampler2D tSrc; uniform vec2 uTexel; uniform vec2 uMm; in vec2 vUv; out vec4 o;
float H(vec2 uv) { return smoothstep(0.04, 0.96, texture(tSrc, uv).r); }
void main() { float h = H(vUv); float gx = (H(vUv + vec2(uTexel.x, 0.0)) - H(vUv - vec2(uTexel.x, 0.0))) / (2.0 * uTexel.x * uMm.x);
  float gy = (H(vUv + vec2(0.0, uTexel.y)) - H(vUv - vec2(0.0, uTexel.y))) / (2.0 * uTexel.y * uMm.y); o = vec4(gx, gy, h, gx * gx + gy * gy); }`;

export function makeEngraver(renderer, { width = 2048, sigma = 1.25 } = {}) {
  const EW = width, EH = Math.round(width * CARD.h / CARD.w), k = EW / CARD.w;
  const canvas = document.createElement('canvas'); canvas.width = EW; canvas.height = EH;
  const g = canvas.getContext('2d', { alpha: false });
  const src = new THREE.Texture(canvas);
  src.premultiplyAlpha = true; src.minFilter = THREE.LinearFilter; src.magFilter = THREE.LinearFilter; src.generateMipmaps = false; src.colorSpace = THREE.NoColorSpace; src.flipY = true;
  const temp = { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace };
  const rtA = new THREE.WebGLRenderTarget(EW, EH, temp), rtB = new THREE.WebGLRenderTarget(EW, EH, temp);
  const out = new THREE.WebGLRenderTarget(EW, EH, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
  out.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const W6 = []; { let s = 0; for (let i = 0; i < 6; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); W6.push(w); s += i ? 2 * w : w; } for (let i = 0; i < 6; i++) W6[i] /= s; }
  const mk = (fs, uniforms) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
  const blur = mk(BLUR_FS, { tSrc: { value: null }, uStep: { value: new THREE.Vector2() }, uW: { value: W6 } });
  const grad = mk(GRAD_FS, { tSrc: { value: rtB.texture }, uTexel: { value: new THREE.Vector2(1 / EW, 1 / EH) }, uMm: { value: new THREE.Vector2(CARD.w, CARD.h) } });
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(tri, blur); quad.frustumCulled = false;
  const cam = new THREE.OrthographicCamera();
  return {
    texture: out.texture, canvas, k,
    // (binds its own targets: the caller keeps the renderer's state round it)
    engrave(draw) {
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, EW, EH); g.fillStyle = '#fff';
      draw(g, k, EW, EH);
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      src.needsUpdate = true;
      quad.material = blur;
      blur.uniforms.tSrc.value = src; blur.uniforms.uStep.value.set(1 / EW, 0); renderer.setRenderTarget(rtA); renderer.render(quad, cam);
      blur.uniforms.tSrc.value = rtA.texture; blur.uniforms.uStep.value.set(0, 1 / EH); renderer.setRenderTarget(rtB); renderer.render(quad, cam);
      quad.material = grad; renderer.setRenderTarget(out); renderer.render(quad, cam);
    },
    dispose() { src.dispose(); rtA.dispose(); rtB.dispose(); out.dispose(); blur.dispose(); grad.dispose(); tri.dispose(); },
  };
}

// ---- type on the canvas, in the page's faces
export function typeKit(g) {
  const F = faces();
  const set = (style, weight, stretch, px, fam) => { g.font = `${style} ${weight} ${px}px ${fam}`; try { g.fontStretch = stretch; } catch { /* (older canvas) */ } };
  const cap = (style, weight, stretch, fam) => { set(style, weight, stretch, 200, fam); return (g.measureText('H').actualBoundingBoxAscent || 140) / 200; };
  const sp = (em, px) => { if ('letterSpacing' in g) g.letterSpacing = `${(em * px).toFixed(2)}px`; };
  // text whose capitals are capMm tall at (x, base) mm, optionally fitted into maxMm; align 'left' | 'right' | 'center'
  return (str, { x, base, capMm, k, style = 'normal', weight = 500, stretch = 'normal', fam = 'text', track = 0, align = 'left', maxMm = 0 }) => {
    const family = fam === 'name' ? F.name : F.text;
    let px = (capMm * k) / cap(style, weight, stretch, family);
    set(style, weight, stretch, px, family); sp(track, px);
    if (maxMm) { const w = g.measureText(str).width; if (w > maxMm * k) { px *= (maxMm * k) / w; set(style, weight, stretch, px, family); sp(track, px); } }
    g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(str, x * k, base * k);
    return g.measureText(str).width / k;
  };
}

// ---- Code 128, set B (the standard's bar/space widths for values 0 to 106; 106 is the stop, one bar longer)
const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
  + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
  + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
  + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
  + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
  + '114131 311141 411131 211412 211214 211232 2331112').split(' ');
// the widths, bar first, start to stop: [bars and spaces in modules]
export function code128(text) {
  const vals = [...String(text)].map((c) => c.charCodeAt(0)).filter((c) => c >= 32 && c <= 126).map((c) => c - 32);
  let sum = 104; vals.forEach((v, i) => { sum += v * (i + 1); });
  return [104, ...vals, sum % 103, 106].flatMap((v) => [...C128[v]].map(Number));
}

// ---- the material
const LOOK = {
  field: [0.078, 0.076, 0.073], edge: [0.15, 0.146, 0.14], etch: [0.36, 0.345, 0.32],
  rough: [0.22, 0.3, 0.58], metal: [1.0, 1.0, 0.75], depth: 0.07, tilt: [0.006, 0.02], sheen: [0.42, 0.3], cavity: 0.5,
};
export function cardMaterial({ engF, engB, brush, frost }) {
  const U = {
    tEng: { value: engF }, tEngB: { value: engB }, tBrush: { value: brush }, tFrost: { value: frost }, uDepth: { value: LOOK.depth },
    uTilt: { value: new THREE.Vector2(...LOOK.tilt) }, uSheen: { value: new THREE.Vector2(...LOOK.sheen) },
    uFieldCol: { value: new THREE.Vector3(...LOOK.field) }, uEdgeCol: { value: new THREE.Vector3(...LOOK.edge) }, uEtchCol: { value: new THREE.Vector3(...LOOK.etch) },
    uRough: { value: new THREE.Vector3(...LOOK.rough) }, uMetal: { value: new THREE.Vector3(...LOOK.metal) }, uCardSize: { value: new THREE.Vector2(CARD.w, CARD.h) }, uCavity: { value: LOOK.cavity },
    uMir: { value: 1 }, uStripe: { value: new THREE.Vector4(...STRIPE) }, uInA: { value: new THREE.Vector3(0.3, 0.012, 0.018) }, uInB: { value: new THREE.Vector3(0.62, 0.58, 0.5) },
  };
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: LOOK.rough[0], anisotropy: 0.55, anisotropyRotation: Math.PI / 2, envMapIntensity: 1 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    const centroid = (s) => s.replace('#include <normal_pars_vertex>', THREE.ShaderChunk.normal_pars_vertex.replace(/varying vec3/g, 'centroid varying vec3'))
      .replace('#include <normal_pars_fragment>', THREE.ShaderChunk.normal_pars_fragment.replace(/varying vec3/g, 'centroid varying vec3'));
    sh.vertexShader = centroid(sh.vertexShader).replace('#include <common>', `#include <common>
attribute vec2 aKind; varying vec2 vKind; varying vec2 vCard; uniform vec2 uCardSize;`).replace('#include <begin_vertex>', `#include <begin_vertex>
vKind = aKind; vCard = position.xy / uCardSize + 0.5;`);
    sh.fragmentShader = centroid(sh.fragmentShader).replace('#include <common>', `#include <common>
uniform sampler2D tEng, tEngB, tBrush, tFrost; uniform float uDepth, uCavity; uniform vec2 uTilt, uSheen, uCardSize;
uniform vec3 uFieldCol, uEdgeCol, uEtchCol, uRough, uMetal, uInA, uInB; uniform vec4 uStripe; uniform float uMir;
varying vec2 vKind; varying vec2 vCard;
vec4 cEng; vec4 cB1; vec4 cB2; float cCut; float cBrushW; float cSheen; float cFrost; float cIn; vec3 cInC; float cFace;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float front = step(0.5, vKind.x) * step(vKind.x, 1.5), back = step(1.5, vKind.x), edge = vKind.y;
  cFace = front + back;
  vec2 uv = back > 0.5 ? vec2(1.0 - vCard.x, vCard.y) : vCard;   // (the back seen from behind)
  cEng = back > 0.5 ? texture2D(tEngB, uv) : texture2D(tEng, uv);
  // the enamel stripe on the front's left: an inlay, flush, glossy colour (anti-aliased by its own footprint)
  float xm = vCard.x * uCardSize.x, fw = max(fwidth(xm), 1e-3);
  float a = front * (1.0 - smoothstep(uStripe.y - fw, uStripe.y + fw, xm));
  float b = front * smoothstep(uStripe.z - fw, uStripe.z + fw, xm) * (1.0 - smoothstep(uStripe.w - fw, uStripe.w + fw, xm));
  cIn = clamp(a + b, 0.0, 1.0); cInC = a > b ? uInA : uInB;
  cCut = clamp(cEng.b, 0.0, 1.0) * cFace * (1.0 - cIn);
  cB1 = texture2D(tBrush, vCard); cB2 = texture2D(tBrush, vCard * vec2(1.0, 3.71) + vec2(0.0, 0.113));
  cBrushW = (1.0 - edge) * (1.0 - cCut) * (1.0 - cIn);
  cSheen = (cB1.b - 0.5) * 1.5 + (cB2.b - 0.5) * 0.5;
  vec3 field = uFieldCol * (1.0 + uSheen.x * cSheen);
  vec2 mm = vCard * uCardSize;
  cFrost = texture2D(tFrost, mm / 3.1).r * 0.6 + texture2D(tFrost, vec2(mm.y, -mm.x) / 1.93 + 0.37).g * 0.4 - 0.5;
  float hWide = back > 0.5 ? textureLod(tEngB, uv, 3.0).b : textureLod(tEng, uv, 3.0).b;
  float cav = 1.0 - uCavity * clamp((cEng.b - hWide) * 2.2, 0.0, 1.0);
  vec3 etch = uEtchCol * (1.0 + 0.22 * cFrost) * cav;
  diffuseColor.rgb = mix(mix(mix(field, uEdgeCol, edge), etch, cCut), cInC, cIn);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  float edge = vKind.y;
  float rField = uRough.x * (1.0 + uSheen.y * cSheen);
  float m1 = cB1.r * 2.0 - 1.0, m2 = cB2.r * 2.0 - 1.0;
  float vB = max(cB1.a - m1 * m1, 0.0) + 0.25 * max(cB2.a - m2 * m2, 0.0);
  float vE = max(cEng.a - dot(cEng.rg, cEng.rg), 0.0) * uDepth * uDepth * cFace;
  float r = mix(mix(rField, uRough.y, edge), uRough.z + 0.1 * cFrost, cCut);
  roughnessFactor = clamp(sqrt(r * r + vB * uTilt.x * uTilt.x * 4.0 * (1.0 - edge) + vE), 0.045, 1.0);
  roughnessFactor = mix(roughnessFactor, 0.16, cIn);
}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(mix(mix(uMetal.x, uMetal.y, vKind.y), uMetal.z, cCut), 0.05, cIn);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 slope = cEng.rg * uDepth * cFace * (1.0 - cIn);
  vec2 groove = vec2((cB1.r - 0.5) * 2.0 + (cB2.r - 0.5), (cB1.g - 0.5) * 2.0 + (cB2.g - 0.5)) * uTilt * cBrushW;
  normal = normalize(tbn * normalize(vec3(slope + groove, 1.0)));
}`)
      .replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('vec2 anisotropyV = anisotropyVector;', 'vec2 anisotropyV = anisotropyVector * cBrushW;'))
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
radiance *= 1.0 - 0.3 * vKind.y;`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= uMir;');   // (uMir: its share in the floor's mirror)
    if (!sh.fragmentShader.includes('anisotropyVector * cBrushW')) throw new Error('pass card: anisotropy hook not found (three.js changed)');
  };
  mat.customProgramCacheKey = () => 'nc-pass-card-1';
  return { mat, U };
}
