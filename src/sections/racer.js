// The racer for the sections after the journey (r13c): the drive's own model (public/drive/racer.glb, fetched once and
// shared with the drive through the HTTP cache), its loader (three's GLTFLoader with the Meshopt decoder, as
// drive/gfx/assets.js) and the drive's liveries (drive/game/looks.js), with materials of our own: the drive's are patched
// for its track lights and probes. Per instance:
//   paint     one clear-coated physical material per paint slot (main, accent), both on one uniform set: the livery the
//             body is in (from), the livery it is turning into (to), where the change has reached along the body (front,
//             model x: the hull runs from -3.11 at the tail to 3.10 at the nose) and the band of hot light riding it
//   ao        the model's baked ambient occlusion (COLOR_0) darkens the indirect light, not the albedo (as the drive does)
//   emitters  the pads, thrusters and lamps in the site's colours (src/look.js PALETTE)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { LIVERIES } from '../../drive/game/looks.js';
import { PALETTE } from '../look.js';
import { ver } from '../media.js';
import { materialOf } from './look.js';

export const liveryOf = (id) => LIVERIES.find((l) => l.id === id) ?? LIVERIES[1];

let gltfP = null;
// the model, decoded once (the decoder in two workers: the 1.6 MB never blocks a scroll frame)
export function loadRacer() {
  gltfP ??= (async () => {
    MeshoptDecoder.useWorkers?.(2);
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const url = new URL(ver('drive/racer.glb'), document.baseURI).href;   // (r13f: with its content's hash)
    const g = await loader.loadAsync(url);
    // one mesh per primitive (one per material); each keeps its node's transform
    const parts = [];
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => { if (o.isMesh) parts.push({ geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone() }); });
    if (!parts.length) throw new Error('racer: no mesh');
    return { parts };
  })();
  return gltfP;
}

const COAT = { paint_main: [1.0, 0.03], paint_accent: [1.0, 0.04], carbon: [0.7, 0.12] };
const EMIT = {
  emit_pad: PALETTE.racer.emit_pad, emit_thruster: PALETTE.racer.emit_thruster, emit_light_rear: PALETTE.racer.emit_light_rear,
  emit_light_front: [2.6, 2.3, 1.9], screen: [0.05, 0.04, 0.03],
};

const AO = `{
  #ifdef USE_COLOR
    float ambientOcclusion = vColor.r;
  #else
    float ambientOcclusion = 1.0;
  #endif
  reflectedLight.indirectDiffuse *= ambientOcclusion;
  #if defined( USE_CLEARCOAT )
    clearcoatSpecularIndirect *= mix( 1.0, ambientOcclusion, 0.6 );
  #endif
  float dotNVao = saturate( dot( geometryNormal, geometryViewDir ) );
  reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVao, ambientOcclusion, material.roughness );
}`;
// a punctual light's highlight on the near-mirror coat and the bare metal is a pin of light far above white, which the
// bloom spreads into a blob: the direct specular is held to a little over white (the shaped highlights come from the
// room's panels in the prefiltered light, which are not touched)
const CLAMP = `#include <lights_fragment_end>
  reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(1.4));
  #if defined( USE_CLEARCOAT )
    clearcoatSpecularDirect = min(clearcoatSpecularDirect, vec3(1.4));
  #endif`;
const rep = (src, a, b) => { if (!src.includes(a)) throw new Error(`racer patch: ${a.slice(0, 40)}`); return src.replace(a, b); };

// the paint's change along the body: below the front the new livery, above it the old, a soft edge and a band of hot
// light riding it (the light sweep); the band also lifts the clear coat a little where it passes
const PAINT_PARS = `
uniform vec3 uFromC, uToC; uniform vec2 uFromMR, uToMR; uniform float uFront, uDir, uBand, uEdge; uniform vec3 uBandC; uniform mat4 uNode;
varying vec3 vPaintPos;
float paintK() { float x = vPaintPos.x * uDir; return 1.0 - smoothstep(uFront - uEdge, uFront + uEdge, x); }
`;

function patchPaint(m, U, slot, matrix) {
  const node = { value: matrix.clone() };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U[slot], { uFront: U.front, uDir: U.dir, uBand: U.band, uEdge: U.edge, uBandC: U.bandC, uNode: node });
    sh.vertexShader = 'varying vec3 vPaintPos; uniform mat4 uNode;\n' + rep(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvPaintPos = (uNode * vec4(position, 1.0)).xyz;');
    let f = PAINT_PARS + sh.fragmentShader;
    f = rep(f, '#include <color_fragment>', 'float pk = paintK(); diffuseColor.rgb = mix(uFromC, uToC, pk);');
    f = rep(f, '#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(uFromMR.x, uToMR.x, pk);');
    f = rep(f, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(uFromMR.y, uToMR.y, pk);');
    f = rep(f, '#include <aomap_fragment>', AO);
    f = rep(f, '#include <lights_fragment_end>', CLAMP);
    // the band: hot light on the coat where the change is (in display light it blooms; the floor mirrors it)
    f = rep(f, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float x = vPaintPos.x * uDir; float b = exp(-pow((x - uFront) / 0.16, 2.0)) + 0.35 * exp(-pow((x - uFront + 0.5) / 0.6, 2.0));
        totalEmissiveRadiance += uBandC * uBand * b; }`);
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `nc-paint-${slot}`;
}
function patchAO(m) {
  m.onBeforeCompile = (sh) => {
    let f = sh.fragmentShader;
    f = rep(f, '#include <color_fragment>', '');
    f = rep(f, '#include <aomap_fragment>', AO);
    f = rep(f, '#include <lights_fragment_end>', CLAMP);
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `nc-ao-${m.type}-${m.vertexColors ? 1 : 0}`;
}

// one racer: { mesh, U (the paint's uniforms), setLivery(id, {now}), sweep(k), materials }
export function makeRacer({ parts }, env, { envIntensity = 1, look = null, circuit = false } = {}) {
  const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const U = {
    main: { uFromC: { value: new THREE.Vector3() }, uToC: { value: new THREE.Vector3() }, uFromMR: { value: new THREE.Vector2() }, uToMR: { value: new THREE.Vector2() } },
    accent: { uFromC: { value: new THREE.Vector3() }, uToC: { value: new THREE.Vector3() }, uFromMR: { value: new THREE.Vector2() }, uToMR: { value: new THREE.Vector2() } },
    front: { value: 9 }, dir: { value: -1 }, band: { value: 0 }, edge: { value: 0.45 }, bandC: { value: v3([1.0, 0.82, 0.6]) },
  };
  const mesh = new THREE.Group();   // (the racer in metres: nose +x, up +y, on the floor at y 0)
  const mats = parts.map(({ geometry, material: src, matrix }) => {
    const add = (m) => { const b = new THREE.Mesh(geometry, m); b.castShadow = true; b.receiveShadow = true; matrix.decompose(b.position, b.quaternion, b.scale); mesh.add(b); return m; };
    const name = src.name;
    // (r13i: with the plates' look, every material as the traced renders have it: src/sections/look.js, env/racer-look.json)
    const L = look ? materialOf(look, name, { circuit }) : null;
    if (L && (L.emissive || EMIT[name])) {
      const e = L.emissive ?? [0, 0, 0], k = L.emissiveIntensity ?? 1;
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(e[0] * k, e[1] * k, e[2] * k), side: THREE.DoubleSide, toneMapped: false });
      m.name = name; m.userData.base = m.color.clone();
      return add(m);
    }
    if (L) {
      const { color, emissive, emissiveIntensity, side, ...rest } = L;
      const m = new THREE.MeshPhysicalMaterial({ ...rest, color: color ? new THREE.Color(color[0], color[1], color[2]) : src.color.clone(), envMap: env, envMapIntensity: envIntensity, vertexColors: !!geometry.attributes.color, side: THREE.DoubleSide });
      if (name === 'paint_main') patchPaint(m, U, 'main', matrix);
      else if (name === 'paint_accent') patchPaint(m, U, 'accent', matrix);
      else patchAO(m);
      m.name = name;
      return add(m);
    }
    if (EMIT[name]) {
      const c = EMIT[name];
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c[0], c[1], c[2]), side: THREE.DoubleSide, toneMapped: false });
      m.name = name; m.userData.base = m.color.clone();
      return add(m);
    }
    const P = { color: src.color.clone(), metalness: src.metalness, roughness: src.roughness, envMap: env, envMapIntensity: envIntensity, vertexColors: !!geometry.attributes.color, side: THREE.DoubleSide };
    let m;
    const coat = COAT[name];
    if (coat) m = new THREE.MeshPhysicalMaterial({ ...P, clearcoat: coat[0], clearcoatRoughness: coat[1] });
    else if (name === 'glass_canopy') m = new THREE.MeshPhysicalMaterial({ ...P, color: new THREE.Color(0.006, 0.0068, 0.0078), transparent: true, opacity: 0.9, depthWrite: false, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.05 });
    else if (name === 'glass_light') m = new THREE.MeshPhysicalMaterial({ ...P, transparent: true, opacity: 0.35, depthWrite: false });
    else m = new THREE.MeshStandardMaterial(name === 'metal_bare' ? { ...P, roughness: Math.max(P.roughness, 0.3) } : P);   // (bare metal a little satin: no pins of light)
    if (name === 'paint_main') patchPaint(m, U, 'main', matrix);
    else if (name === 'paint_accent') patchPaint(m, U, 'accent', matrix);
    else patchAO(m);
    m.name = name;
    return add(m);
  });
  const byName = Object.fromEntries(mats.map((m) => [m.name, m]));
  // the livery shown (from) and the one coming (to): the change is a front along the body, 0 none of it, 1 all of it
  let shown = null;
  const put = (slot, which, v) => { U[slot][which === 'from' ? 'uFromC' : 'uToC'].value.set(v[0], v[1], v[2]); U[slot][which === 'from' ? 'uFromMR' : 'uToMR'].value.set(v[3], v[4]); };
  const tailOf = (L) => L.tail ?? [18, 3.2, 1];
  const api = {
    mesh, U, byName, materials: mats,
    get livery() { return shown; },
    // jump to a livery (no change)
    setLivery(id) {
      const L = liveryOf(id); shown = L.id;
      for (const w of ['from', 'to']) { put('main', w, L.main); put('accent', w, L.accent); }
      U.front.value = 9; U.band.value = 0;
      const t = tailOf(L); byName.emit_light_rear?.color.setRGB(t[0], t[1], t[2]);
    },
    // (r13i: a paint given as values, [r, g, b, metalness, roughness] each: the traced reference's own)
    setPaint(main, accent) { for (const w of ['from', 'to']) { put('main', w, main); put('accent', w, accent); } U.front.value = 9; U.band.value = 0; },
    // begin a change from what is shown to id (the old livery on the body, the new waiting at the front)
    begin(id) {
      const to = liveryOf(id);
      // (a change while one is running starts from what most of the body shows)
      U.main.uFromC.value.copy(U.front.value > 0 ? U.main.uToC.value : U.main.uFromC.value);
      U.main.uFromMR.value.copy(U.front.value > 0 ? U.main.uToMR.value : U.main.uFromMR.value);
      U.accent.uFromC.value.copy(U.front.value > 0 ? U.accent.uToC.value : U.accent.uFromC.value);
      U.accent.uFromMR.value.copy(U.front.value > 0 ? U.accent.uToMR.value : U.accent.uFromMR.value);
      put('main', 'to', to.main); put('accent', 'to', to.accent);
      shown = to.id;
      const t = tailOf(to); byName.emit_light_rear?.color.setRGB(t[0], t[1], t[2]);
    },
    // k 0..1 through the change: the front runs from the nose to the tail (model x 3.3 to -3.3, uDir -1 flips it so the
    // front value grows), the band rises and falls with it
    sweep(k, gain = 1) {
      const e = k * k * (3 - 2 * k);
      U.dir.value = -1;
      U.front.value = -4.0 + 8.0 * e;   // (in -x: from in front of the nose to past the tail, the soft edge included)
      U.band.value = 0;   // (r13f: no band of light rides the change: a clean, soft wipe of paint)
      if (k >= 1) { U.front.value = 9; U.band.value = 0; for (const s of ['main', 'accent']) { U[s].uFromC.value.copy(U[s].uToC.value); U[s].uFromMR.value.copy(U[s].uToMR.value); } }
    },
    dispose() { for (const m of mats) m.dispose(); },
  };
  return api;
}
