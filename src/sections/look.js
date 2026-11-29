// The racers' light as the path-traced plates have it (r13i): the path-traced environment maps (scene-linear EXR on the plates'
// exposure basis, 1024 x 512 equirect, three's equirect convention, centre column along the nose) for the image-based
// light and the reflections, the racer's materials as the traced renders have them (env/racer-look.json, three.js physical
// equivalents), and the curve the plates were fitted to (ACES filmic at their exposure). One place for the files and the
// values; every file through ver(); the EXR loader is fetched only when a scene first asks for a map.
import * as THREE from 'three';
import { ver } from '../media.js';

export const LOOK_FILES = { look: 'env/racer-look.json', maps: { hangar: 'env/hangar.exr', 'hangar-dark': 'env/hangar-dark.exr', pit: 'env/pit-lane.exr' } };
// ACES filmic exposure (three's toneMappingExposure) fitted to the plates: racer-look.json tone.three_js_fit
export const TONE = { hangar: 0.754, 'hangar-dark': 0.754, pit: 0.622 };
// each map as the racers take it: a white balance and a gain fitted by eye and by the mean colour against the traced
// reference (the review folder's r13i live-vs-traced still; the maps carry no white balance, the plates 4300 K), and
// the floor under the capture point damped (the turntable's light pool, which the racer covers in the renders)
// racer: the racers' envMapIntensity under it (the body's mean colour within 10 to 30 % of the traced one at 2.2)
export const MAP_LOOK = { hangar: { wb: [0.8, 1.0, 1.42], gain: 1.5, floor: 0.12, racer: 1.6 }, 'hangar-dark': { wb: [0.8, 1.0, 1.42], gain: 1.5, floor: 0.12, racer: 1.6 }, pit: { wb: [0.85, 1.0, 1.3], gain: 1.3, floor: 0.35, racer: 2.0 } };
const url = (p) => new URL(ver(p), document.baseURI).href;

let lookP = null;
export const racerLook = () => (lookP ??= fetch(url(LOOK_FILES.look)).then((r) => { if (!r.ok) throw new Error(`look: ${r.status}`); return r.json(); }));

// a map as a prefiltered environment (PMREM) on this renderer, and the equirect itself (for a background), once each
const MAPS = new WeakMap();
export function envMap(renderer, name) {
  let per = MAPS.get(renderer); if (!per) MAPS.set(renderer, (per = new Map()));
  if (!per.has(name)) per.set(name, (async () => {
    const { EXRLoader } = await import('three/examples/jsm/loaders/EXRLoader.js');
    const eq = await new EXRLoader().setDataType(THREE.HalfFloatType).loadAsync(url(LOOK_FILES.maps[name]));
    eq.mapping = THREE.EquirectangularReflectionMapping;
    const L = MAP_LOOK[name];
    if (L && eq.image?.data) {
      const { fromHalfFloat: f, toHalfFloat: h } = THREE.DataUtils, d = eq.image.data, W = eq.image.width, H = eq.image.height, ch = d.length / (W * H);
      const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      for (let y = 0; y < H; y++) {
        const elev = 90 - ((y + 0.5) / H) * 180, k = L.gain * (1 + (L.floor - 1) * ss(-48, -75, elev));   // (rows from the zenith down; only the pool right under the racer)
        for (let x = 0; x < W; x++) { const i = (y * W + x) * ch; for (let c = 0; c < 3; c++) d[i + c] = h(f(d[i + c]) * k * L.wb[c]); }
      }
      eq.needsUpdate = true;
    }
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromEquirectangular(eq); pm.dispose();
    return { texture: rt.texture, equirect: eq, dispose() { rt.dispose(); eq.dispose(); } };
  })());
  return per.get(name);
}

// a racer.glb material's values (MeshPhysicalMaterial parameters) from the look; the circuit's overrides where asked
export function materialOf(look, name, { circuit = false } = {}) {
  const m = look?.materials?.[name]; if (!m) return null;
  const P = { ...(m.three_js?.MeshPhysicalMaterial ?? {}) };
  if (m.three_js?.transparent) { P.transparent = true; P.opacity = m.three_js.opacity ?? 1; P.depthWrite = false; }
  const c = circuit ? look.circuit?.[name] : null;
  if (c?.base_color_linear) P.color = c.base_color_linear;
  if (c?.metallic != null) P.metalness = c.metallic;
  if (c?.roughness != null) P.roughness = c.roughness;
  return P;
}
