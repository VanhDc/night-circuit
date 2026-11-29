// The pass: a brushed, graphite-coated titanium card (ID-1, 85.6 x 54 x 0.8 mm) under one warm work lamp that follows
// the visitor's pointer, with the game's name and the visitor's callsign laser-engraved through the coating. Drawn into
// whatever render target the page has bound, inside one viewport, as linear radiance (the page's post tone maps it).
//
//   const card = await createCard(renderer, { low });
//   card.update({ callsign, lamp: { x, y }, tilt: { x, y }, reveal, t });   // lamp 0..1 in the view (0,0 top-left);
//                                                                           // tilt -1..1 (+x right, +y down: the face
//                                                                           // turns towards the pointer); reveal 0..1
//   card.render({ x, y, w, h });             // device pixels of the bound target, GL convention (y from the bottom)
//   const blob = await card.exportPNG({ callsign, width: 1080, height: 1350 });
//   card.dispose();
//
// Material: MeshPhysicalMaterial (GGX, anisotropic) extended in onBeforeCompile. The field is a dark PVD coating on
// brushed titanium (metal, F0 ~0.1, anisotropic along the grain, a seeded groove texture adds per-groove slope and
// sheen); the laser cut removes the coating down to bare, frosted titanium (light, rough, partly diffuse, no grain) and
// its walls come from a height field (canvas text, blurred on the GPU) as normals. The edge is the same coating,
// polished. Ground: a dark backdrop 34 mm behind the card takes the lamp's pool and the card's soft shadow (analytic:
// the card is a flat rounded rectangle), faded to the clear colour well inside the viewport edges.
// Everything is a function of the inputs and t: no random numbers at render time (the groove texture is seeded).
import { faces } from './faces.js';
import * as THREE from 'three';
import { Post } from '../../drive/gfx/post.js';
import { CARD, createCardGeometry } from './card-geometry.js';
import { createBrushTexture, createFrostTexture, createEngraver } from './card-maps.js';

const DEG = Math.PI / 180;
const MAX_TILT = 14 * DEG;
const LAMP_COLOR = new THREE.Color(1.0, 0.82, 0.6);   // linear
export const CARD_CLEAR = new THREE.Color(0.004, 0.004, 0.0045); // linear, the page ground
const LAMP_Z = 58;            // mm in front of the card: the plane the pointer moves the lamp in
const LAMP_REACH = [1.3, 1.2];  // the lamp travels a little past the pointer, so the band can leave the card
const LAMP_RADIUS = 9;        // mm, the lamp head (sets the shadow's softness)
const BACKDROP_Z = -34;       // mm
const FOV = 20;               // vertical, degrees
// Post parameters the export uses (the drive's defaults); the page may pass its own
export const CARD_POST = { exposure: 1.25, bloom: 0.7, threshold: 2.0, contrast: 1.2, pivot: 0.606, saturation: 1.0, vignette: 0.32 };

// look (linear values; lengths in mm)
const LOOK = {
  lampI: 3.6e4,                                  // candela-like: irradiance = I / d^2 with d in mm (~11 at the card)
  field: { color: [0.078, 0.076, 0.073], rough: 0.22, metal: 1.0 },
  edge: { color: [0.13, 0.127, 0.123], rough: 0.38, metal: 1.0 },   // satin edge
  etch: { color: [0.34, 0.325, 0.3], rough: 0.58, metal: 0.75 },
  anisotropy: 0.8,
  depth: 0.055,                                  // depth of the cut
  tilt: [0.006, 0.02],                           // per-groove slope along / across the grain (radians, peak)
  sheen: [0.42, 0.3],                            // per-groove reflectance and roughness variation
  backdrop: 0.028,                               // backdrop albedo (near-black paper)
  cavity: 0.5,                                   // darkening of the cut floor along its walls
  envIntensity: 1.0,
};

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smoother = (x) => { const t = clamp(x, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
const cleanCallsign = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9 .\-]/g, '').slice(0, 12);

// A dim room for reflections, built in code: near-black, one soft warm panel overhead and slightly in front, a faint
// cool fill low on the left. Metres; directions only matter.
function buildRoom(renderer, size) {
  const scene = new THREE.Scene();
  const basic = (c, side = THREE.DoubleSide) => new THREE.MeshBasicMaterial({ color: c, side, toneMapped: false });
  const add = (geo, color, x, y, z, rx = 0, ry = 0) => { const m = new THREE.Mesh(geo, basic(color)); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); scene.add(m); return m; };
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), basic(new THREE.Color(0.0011, 0.00105, 0.001), THREE.BackSide)));
  add(new THREE.PlaneGeometry(7, 3), new THREE.Color(1.0, 0.85, 0.7).multiplyScalar(0.6), 0, 4.6, 4.4, Math.PI / 2 + 0.6);
  add(new THREE.PlaneGeometry(2.2, 3.5), new THREE.Color(0.55, 0.64, 0.8).multiplyScalar(0.06), -6, -0.5, 1.5, 0, Math.PI / 2);
  add(new THREE.PlaneGeometry(9, 1.2), new THREE.Color(0.9, 0.82, 0.72).multiplyScalar(0.012), 0, -3.5, 4, -Math.PI / 2.4);
  // the wall behind the viewer, faintly lit by the lamp's spill (brighter high up): what the face reflects head-on, so
  // the graphite field reads as a dark surface and never as a hole
  // (its borders feathered to black: the polished edge reflects them sharply, a hard border shows as a step in the rim)
  const wall = new THREE.PlaneGeometry(16, 10, 24, 20);
  const wc = new Float32Array(wall.attributes.position.count * 3);
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < wall.attributes.position.count; i++) {
    const v = (wall.attributes.position.getY(i) + 5) / 10, u = Math.abs(wall.attributes.position.getX(i)) / 8;
    const k = 0.12 * Math.pow(v, 1.3) * sm(0.0, 0.45, v) * (1 - sm(0.8, 1.0, v)) * (1 - sm(0.45, 1.0, u));
    wc[i * 3] = k; wc[i * 3 + 1] = k * 0.9; wc[i * 3 + 2] = k * 0.78;
  }
  wall.setAttribute('color', new THREE.BufferAttribute(wc, 3));
  const wm = new THREE.Mesh(wall, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
  wm.position.set(0, 1.0, 7); scene.add(wm);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.02, 0.1, 60, { size });
  pmrem.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return rt;
}

function createCardMaterial(U) {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: LOOK.field.rough, anisotropy: LOOK.anisotropy, anisotropyRotation: Math.PI / 2, envMapIntensity: LOOK.envIntensity });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    // vNormal/vTangent/vBitangent sampled inside the primitive in partly covered (MSAA) pixels (no extrapolated normals at
    // the silhouette; it did not remove the small MSAA steps of the rim line along near-vertical edges)
    const centroid = (src) => src.replace('#include <normal_pars_vertex>', THREE.ShaderChunk.normal_pars_vertex.replace(/varying vec3/g, 'centroid varying vec3'))
      .replace('#include <normal_pars_fragment>', THREE.ShaderChunk.normal_pars_fragment.replace(/varying vec3/g, 'centroid varying vec3'));
    sh.vertexShader = centroid(sh.vertexShader);
    sh.fragmentShader = centroid(sh.fragmentShader);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aKind; varying vec2 vKind; varying vec2 vCard; uniform vec2 uCardSize;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vKind = aKind; vCard = position.xy / uCardSize + 0.5;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tEng; uniform sampler2D tBrush; uniform float uDepth; uniform vec2 uTilt; uniform vec2 uSheen;
uniform vec3 uFieldCol; uniform vec3 uEdgeCol; uniform vec3 uEtchCol; uniform vec3 uRough; uniform vec3 uMetal;
uniform sampler2D tFrost; uniform vec2 uCardSize; uniform float uCavity;
varying vec2 vKind; varying vec2 vCard;
vec4 cEng; vec4 cB1; vec4 cB2; float cCut; float cBrushW; float cSheen; float cFrost;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float face = vKind.x, edge = vKind.y;
  cEng = texture2D(tEng, vCard);
  cCut = clamp(cEng.b, 0.0, 1.0) * face;
  cB1 = texture2D(tBrush, vCard);
  cB2 = texture2D(tBrush, vCard * vec2(1.0, 3.71) + vec2(0.0, 0.113));
  cBrushW = (1.0 - edge) * (1.0 - cCut);
  cSheen = (cB1.b - 0.5) * 1.5 + (cB2.b - 0.5) * 0.5;
  vec3 field = uFieldCol * (1.0 + uSheen.x * cSheen);
  // the cut floor: laser-frosted grain (two incommensurate taps of a small seeded noise, no visible repeat) and a
  // cavity term: floor near a wall sees less of the room (mean height over ~0.3 mm from the engraving's mips)
  vec2 mm = vCard * uCardSize;
  cFrost = texture2D(tFrost, mm / 3.1).r * 0.6 + texture2D(tFrost, vec2(mm.y, -mm.x) / 1.93 + 0.37).g * 0.4 - 0.5;
  float hWide = textureLod(tEng, vCard, 3.0).b;
  float cav = 1.0 - uCavity * clamp((cEng.b - hWide) * 2.2, 0.0, 1.0);
  vec3 etch = uEtchCol * (1.0 + 0.22 * cFrost) * cav;
  diffuseColor.rgb = mix(mix(field, uEdgeCol, edge), etch, cCut);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  float edge = vKind.y;
  float rField = uRough.x * (1.0 + uSheen.y * cSheen);
  // grooves finer than a pixel: their slope variance (kept through the mips) widens the lobe instead of vanishing
  float m1 = cB1.r * 2.0 - 1.0, m2 = cB2.r * 2.0 - 1.0;
  float vB = max(cB1.a - m1 * m1, 0.0) + 0.25 * max(cB2.a - m2 * m2, 0.0);
  float vE = max(cEng.a - dot(cEng.rg, cEng.rg), 0.0) * uDepth * uDepth * vKind.x;
  float r = mix(mix(rField, uRough.y, edge), uRough.z + 0.1 * cFrost, cCut);
  roughnessFactor = sqrt(r * r + vB * uTilt.x * uTilt.x * 4.0 * (1.0 - edge) + vE);
  roughnessFactor = clamp(roughnessFactor, 0.045, 1.0);
}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(mix(uMetal.x, uMetal.y, vKind.y), uMetal.z, cCut);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // surface height z = -depth * h, so n = (depth * dh/dx, depth * dh/dy, 1) in the face's tangent frame
  vec2 slope = cEng.rg * uDepth * vKind.x;
  vec2 groove = vec2((cB1.r - 0.5) * 2.0 + (cB2.r - 0.5), (cB1.g - 0.5) * 2.0 + (cB2.g - 0.5)) * uTilt * cBrushW;
  normal = normalize(tbn * normalize(vec3(slope + groove, 1.0)));
}`)
      .replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('vec2 anisotropyV = anisotropyVector;', 'vec2 anisotropyV = anisotropyVector * cBrushW;'))
      // the edge band at grazing angles reflects much of the room and reads as a drawn outline: a little less room on
      // the edge (the rim stays: without it the dark card loses its silhouette against the ground)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
radiance *= 1.0 - 0.3 * vKind.y;`);
    if (!sh.fragmentShader.includes('anisotropyVector * cBrushW')) throw new Error('card: anisotropy hook not found (three.js changed)');
  };
  mat.customProgramCacheKey = () => 'site-card-5';
  return mat;
}

function createBackdropMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLamp: { value: new THREE.Vector3() }, uLampCol: { value: new THREE.Vector3() }, uAlbedo: { value: LOOK.backdrop },
      uCardInv: { value: new THREE.Matrix4() }, uHalf: { value: new THREE.Vector2(CARD.w / 2, CARD.h / 2) }, uRc: { value: CARD.corner },
      uLampR: { value: LAMP_RADIUS }, uVp: { value: new THREE.Vector4(0, 0, 1, 1) }, uClear: { value: new THREE.Vector3(CARD_CLEAR.r, CARD_CLEAR.g, CARD_CLEAR.b) },
      uFade: { value: 0.2 },
    },
    vertexShader: `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `precision highp float;
uniform vec3 uLamp; uniform vec3 uLampCol; uniform float uAlbedo; uniform mat4 uCardInv; uniform vec2 uHalf; uniform float uRc;
uniform float uLampR; uniform vec4 uVp; uniform vec3 uClear; uniform float uFade;
varying vec3 vW;
float sdRoundRect(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec3 L = uLamp - vW; float d2 = dot(L, L); vec3 l = L * inversesqrt(d2);
  float ndl = max(l.z, 0.0);
  // the card's shadow: where the segment to the lamp crosses the card's plane, softened by the lamp's size
  vec3 pc = (uCardInv * vec4(vW, 1.0)).xyz, lc = (uCardInv * vec4(uLamp, 1.0)).xyz;
  float sh = 1.0;
  if (pc.z * lc.z < 0.0) {
    float tt = pc.z / (pc.z - lc.z);
    vec2 hit = mix(pc.xy, lc.xy, tt);
    float w = max(uLampR * tt, 0.05);
    sh = mix(0.04, 1.0, smoothstep(-w, w, sdRoundRect(hit, uHalf, uRc)));
  }
  vec3 lit = uLampCol * (uAlbedo / 3.14159265) * ndl / d2 * sh;
  // fade to the page ground inside the view: an ellipse inscribed in the viewport, soft over its outer half
  vec2 uv = (gl_FragCoord.xy - uVp.xy) / uVp.zw;
  float f = 1.0 - smoothstep(uFade, 1.0, length((uv - 0.5) * 2.0));
  f *= f;
  gl_FragColor = vec4(uClear + lit * f, 1.0);
}`,
    depthWrite: true,
  });
}

export async function createCard(renderer, { low = false, ground = true, name, text } = {}) {
  const gl = renderer.getContext();
  if (!(gl instanceof WebGL2RenderingContext)) throw new Error('card: WebGL2 required');
  const t0 = performance.now();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // type first: the engraving waits for the page's faces
  let fontsLate = false;
  let fontsArrived = () => {};
  if (document.fonts?.load) {
    const F = faces();
    const wait = Promise.all([document.fonts.load(`800 100px ${F.name}`), document.fonts.load(`500 100px ${F.text}`)]).catch(() => null);
    const ok = await Promise.race([wait.then(() => true), new Promise((r) => setTimeout(() => r(false), 4000))]);
    // after a slow load the card is engraved in the fallback face; redo it (on the next render) once the faces arrive
    if (!ok) { fontsLate = true; wait.then(() => fontsArrived()); }
  }

  const scene = new THREE.Scene();
  const envRT = (() => { const st = saveState(); const rt = buildRoom(renderer, low ? 128 : 256); restoreState(st); return rt; })();
  scene.environment = envRT.texture;

  const brush = createBrushTexture({ width: low ? 128 : 256, height: low ? 1024 : 2048, seed: 1729, anisotropy: Math.min(16, maxAniso) });
  const engraver = createEngraver(renderer, { width: low ? 1024 : 2048, ...(name != null && { name }), ...(text != null && { text }) });
  const frost = createFrostTexture({ size: 128, seed: 4099, anisotropy: Math.min(8, maxAniso) });
  const U = {
    tEng: { value: engraver.texture }, tBrush: { value: brush }, uDepth: { value: LOOK.depth },
    uTilt: { value: new THREE.Vector2(...LOOK.tilt) }, uSheen: { value: new THREE.Vector2(...LOOK.sheen) },
    uFieldCol: { value: new THREE.Vector3(...LOOK.field.color) }, uEdgeCol: { value: new THREE.Vector3(...LOOK.edge.color) }, uEtchCol: { value: new THREE.Vector3(...LOOK.etch.color) },
    uRough: { value: new THREE.Vector3(LOOK.field.rough, LOOK.edge.rough, LOOK.etch.rough) }, uMetal: { value: new THREE.Vector3(LOOK.field.metal, LOOK.edge.metal, LOOK.etch.metal) },
    uCardSize: { value: new THREE.Vector2(CARD.w, CARD.h) }, tFrost: { value: frost }, uCavity: { value: LOOK.cavity },
  };
  const mat = createCardMaterial(U);
  const geo = createCardGeometry(low ? { cornerSegments: 20, roundSegments: 6 } : {});
  const pivot = new THREE.Group(); scene.add(pivot);
  const card = new THREE.Mesh(geo, mat); card.frustumCulled = false; pivot.add(card);

  const lamp = new THREE.PointLight(LAMP_COLOR, LOOK.lampI, 0, 2);
  scene.add(lamp);

  const bdMat = createBackdropMaterial();
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bdMat);
  backdrop.position.z = BACKDROP_Z; backdrop.frustumCulled = false; backdrop.renderOrder = 1; backdrop.visible = ground;
  scene.add(backdrop);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 10, 4000);

  // ---- inputs
  const S = { callsign: '', lamp: { x: 0.5, y: 0.45 }, tilt: { x: 0, y: 0 }, reveal: 1, t: 0 };
  let engraved = null, lastEngrave = -1e9, engraveCount = 0;
  const THROTTLE = 80;

  // ---- renderer state: everything render() and exportPNG() touch, restored exactly
  function saveState() {
    const v4 = () => new THREE.Vector4();
    const rt = renderer.getRenderTarget();
    const glVp = gl.getParameter(gl.VIEWPORT), glSc = gl.getParameter(gl.SCISSOR_BOX);
    return {
      rt, face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
      rtVp: rt ? rt.viewport.clone() : null, rtSc: rt ? rt.scissor.clone() : null, rtSt: rt ? rt.scissorTest : false,
      vp: renderer.getViewport(v4()), sc: renderer.getScissor(v4()), st: renderer.getScissorTest(),
      glVp: new THREE.Vector4(glVp[0], glVp[1], glVp[2], glVp[3]), glSc: new THREE.Vector4(glSc[0], glSc[1], glSc[2], glSc[3]), glSt: gl.isEnabled(gl.SCISSOR_TEST),
      cc: renderer.getClearColor(new THREE.Color()), ca: renderer.getClearAlpha(), autoClear: renderer.autoClear,
    };
  }
  function restoreState(s) {
    if (s.rt) { s.rt.viewport.copy(s.rtVp); s.rt.scissor.copy(s.rtSc); s.rt.scissorTest = s.rtSt; }
    renderer.setViewport(s.vp); renderer.setScissor(s.sc); renderer.setScissorTest(s.st);
    renderer.setRenderTarget(s.rt, s.face, s.mip);
    // the exact GL viewport/scissor the caller had (it may differ from the target's own fields)
    renderer.state.viewport(s.glVp); renderer.state.scissor(s.glSc); renderer.state.setScissorTest(s.glSt);
    renderer.setClearColor(s.cc, s.ca); renderer.autoClear = s.autoClear;
  }

  function engraveNow(cs) {
    engraver.engrave(cs);
    engraved = cs; lastEngrave = performance.now(); engraveCount++;
  }

  // ---- the scene for one picture
  const tmpM = new THREE.Matrix4();
  function stage({ aspect, rx, ry, rz = 0, y = 0, lampWorld, lampNdc, light = 1, env = 1, fov = FOV, fit = [1.3, 1.42], vp }) {
    camera.fov = fov; camera.aspect = aspect;
    const tanH = Math.tan((fov / 2) * DEG);
    const D = Math.max((CARD.w / 2) * fit[0] / (tanH * aspect), (CARD.h / 2) * fit[1] / tanH);
    camera.position.set(0, 0, D); camera.near = Math.max(5, D * 0.3); camera.far = D * 2 + 200;
    camera.lookAt(0, 0, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();

    pivot.rotation.set(rx, ry, rz, 'YXZ'); pivot.position.set(0, y, 0); pivot.updateMatrixWorld(true);

    if (lampNdc) {
      const k = D - LAMP_Z;
      lamp.position.set(lampNdc[0] * tanH * aspect * k * LAMP_REACH[0], lampNdc[1] * tanH * k * LAMP_REACH[1], LAMP_Z);
    } else lamp.position.copy(lampWorld);
    lamp.intensity = LOOK.lampI * light;
    scene.environmentIntensity = env;

    // backdrop: covers the frustum at its depth
    const hh = (D - BACKDROP_Z) * tanH * 1.05;
    backdrop.scale.set(hh * aspect, hh, 1); backdrop.updateMatrixWorld();
    const B = bdMat.uniforms;
    B.uLamp.value.copy(lamp.position);
    B.uLampCol.value.set(LAMP_COLOR.r, LAMP_COLOR.g, LAMP_COLOR.b).multiplyScalar(lamp.intensity);
    B.uCardInv.value.copy(tmpM.copy(card.matrixWorld).invert());
    B.uVp.value.copy(vp);
  }

  function livePose() {
    const r = clamp(S.reveal, 0, 1), e = smoother(r), t = S.t;
    const idleX = 0.0045 * Math.sin(t * 0.29 + 1.3), idleY = 0.006 * Math.sin(t * 0.23);
    return {
      rx: clamp(S.tilt.y, -1, 1) * MAX_TILT + idleX - (1 - e) * 62 * DEG,
      ry: clamp(S.tilt.x, -1, 1) * MAX_TILT + idleY + (1 - e) * 9 * DEG,
      y: -18 * (1 - e),
      light: smooth(0.0, 0.75, r), env: smooth(0.12, 0.9, r),
      lampNdc: [clamp(S.lamp.x, -0.9, 1.9) * 2 - 1, 1 - clamp(S.lamp.y, 0, 1) * 2],   // (r13d: x past the view, so the lamp can rest with its streak off the card)
    };
  }

  const vpTmp = new THREE.Vector4();
  let frames = 0;
  function render(viewport) {
    const { x, y, w, h } = viewport;
    if (!(w > 0 && h > 0)) return;
    const s = saveState();
    const want = cleanCallsign(S.callsign);
    if (want !== engraved && performance.now() - lastEngrave >= THROTTLE) engraveNow(want);

    vpTmp.set(x, y, w, h);
    if (s.rt) {
      s.rt.viewport.copy(vpTmp); s.rt.scissor.copy(vpTmp); s.rt.scissorTest = true;
      renderer.setRenderTarget(s.rt, s.face, s.mip);
    } else {
      const pr = renderer.getPixelRatio();
      renderer.setRenderTarget(null);
      renderer.setViewport(x / pr, y / pr, w / pr, h / pr); renderer.setScissor(x / pr, y / pr, w / pr, h / pr); renderer.setScissorTest(true);
    }
    // exact device-pixel state in GL either way
    renderer.state.viewport(vpTmp); renderer.state.scissor(vpTmp); renderer.state.setScissorTest(true);
    renderer.autoClear = false;
    renderer.setClearColor(CARD_CLEAR, 1);
    renderer.clear(true, true, false);

    const p = livePose();
    stage({ aspect: w / h, rx: p.rx, ry: p.ry, y: p.y, lampNdc: p.lampNdc, light: p.light, env: p.env, vp: vpTmp });
    renderer.render(scene, camera);
    frames++;
    restoreState(s);
  }

  // ---- export: a fixed 3/4 pose under a fixed lamp, through the page's own post, as a PNG
  const EXPORT = { rx: -0.15, ry: -0.52, rz: 0, lamp: new THREE.Vector3(-50, 24, 46), fov: 17, fit: [1.08, 1.0] };
  async function exportPNG({ callsign, width = 1080, height = 1350, post: postOpt = {} } = {}) {
    width = Math.round(width); height = Math.round(height);
    const s = saveState();
    const live = engraved;
    const cs = cleanCallsign(callsign ?? S.callsign);
    let post = null, ldr = null, px;
    try {
      if (cs !== engraved) engraveNow(cs);
      post = new Post(renderer, { samples: 4, bloomLevels: 6 });
      post.setSize(width, height);
      ldr = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false, colorSpace: THREE.NoColorSpace });
      renderer.setRenderTarget(post.hdr);
      renderer.state.viewport(vpTmp.set(0, 0, width, height)); renderer.state.scissor(vpTmp); renderer.state.setScissorTest(false);
      renderer.autoClear = false; renderer.setClearColor(CARD_CLEAR, 1); renderer.clear(true, true, false);
      stage({ aspect: width / height, rx: EXPORT.rx, ry: EXPORT.ry, rz: EXPORT.rz, lampWorld: EXPORT.lamp, fov: EXPORT.fov, fit: EXPORT.fit, vp: new THREE.Vector4(0, 0, width, height) });
      renderer.render(scene, camera);
      post.finish({ ...CARD_POST, ...postOpt, near: camera.near, far: camera.far, time: 0, target: ldr });
      px = new Uint8Array(width * height * 4);
      renderer.readRenderTargetPixels(ldr, 0, 0, width, height, px);
      // the live card keeps its own engraving
      if (live !== null && live !== cs) engraveNow(live);
    } finally {
      restoreState(s);
      post?.dispose(); ldr?.dispose();
    }
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const g = c.getContext('2d');
    const img = g.createImageData(width, height), row = width * 4;
    for (let yy = 0; yy < height; yy++) img.data.set(px.subarray((height - 1 - yy) * row, (height - yy) * row), yy * row);
    g.putImageData(img, 0, 0);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('card: PNG encoding failed'))), 'image/png'));
  }

  // ---- warm up: compile for a half-float target (linear output, no tone mapping) and draw once off-screen
  // (the page may render other views while this awaits: renderer state is held only across synchronous stretches)
  {
    const probe = new THREE.WebGLRenderTarget(64, 40, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
    let s = saveState();
    renderer.setRenderTarget(probe);
    stage({ aspect: 1.6, rx: 0, ry: 0, lampNdc: [0, 0], vp: new THREE.Vector4(0, 0, 64, 40) });
    const compiled = renderer.compileAsync ? renderer.compileAsync(scene, camera, scene) : (renderer.compile(scene, camera, scene), null);
    restoreState(s);
    await compiled;
    s = saveState();
    engraveNow('');
    renderer.setRenderTarget(probe);
    renderer.render(scene, camera);
    restoreState(s);
    probe.dispose();
  }
  engraver.checkFonts();
  fontsArrived = () => { engraved = null; engraver.checkFonts(); };
  const createMs = performance.now() - t0;

  return {
    update(o = {}) {
      if (o.callsign !== undefined) S.callsign = String(o.callsign ?? '');
      if (o.lamp) { S.lamp.x = +o.lamp.x; S.lamp.y = +o.lamp.y; }
      if (o.tilt) { S.tilt.x = +o.tilt.x; S.tilt.y = +o.tilt.y; }
      if (o.reveal !== undefined) S.reveal = +o.reveal;
      if (o.t !== undefined) S.t = +o.t;
    },
    render,
    exportPNG,
    // the engraving lags the callsign by at most 80 ms; pending/flush are for captures
    get pending() { return cleanCallsign(S.callsign) !== engraved; },
    flush() { if (cleanCallsign(S.callsign) !== engraved) { const s = saveState(); engraveNow(cleanCallsign(S.callsign)); restoreState(s); } },
    info: {
      get frames() { return frames; }, get engraveMs() { return engraver.ms; }, get engraveDrawMs() { return engraver.msDraw; }, get engraves() { return engraveCount; },
      get fonts() { return engraver.fontCheck; }, fontsLate, createMs, engraveSize: engraver.size, brushSize: [brush.image.width, brush.image.height],
    },
    dispose() {
      engraver.dispose(); brush.dispose(); frost.dispose(); envRT.dispose(); mat.dispose(); geo.dispose(); bdMat.dispose(); backdrop.geometry.dispose();
    },
  };
}
