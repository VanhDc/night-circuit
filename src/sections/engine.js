// The sections' 3D, loaded only when the first of them comes near (src/sections/index.js): the stage (one context),
// the racer's model and the hangar's light, each made once and shared by every section that asks.
import { createStage } from './stage.js';
import { loadRacer } from './racer.js';
import { makeHangarEnv } from './hangar.js';
import { ver } from '../media.js';

// THE HALL: the one plate of the hangar the 3D sections stand in, for the far wall behind them and the prefiltered light
// their paint and glass reflect. A new plate is one edit here: its url, the part of it the room of light wraps round (env:
// u0, u1, v0, v1, v up from the plate's foot), and each section's own crop, repeats, phase, blur (mip) and light, so no two
// backdrops read as one picture. (r13g: the hero's plate until the hall's own plate, landings/hall-far.webp, lands.)
export const HALL = {
  url: 'landings/hall-far.webp',   // (r13g: the hall's own plate, no racer in it; its floor line about 0.14 up from its foot)
  env: [0.0, 1.0, 0.12, 1.0],
  paint: { crop: [0.0, 0.62, 0.14, 1.0], rep: 3, phase: 0, lod: 3.3, gain: 0.55, lodTop: 2.3, topGain: 1.6 },
  editions: { crop: [0.38, 1.0, 0.3, 0.96], rep: 2, phase: 0.31, lod: 4.6, gain: 0.12 },
  notes: { crop: [0.18, 0.82, 0.22, 1.0], rep: 4, phase: 0.63, lod: 4.2, gain: 0.2 },
};

export function createEngine({ low = false } = {}) {
  const stage = createStage({ low });
  let env = null, racer = null;
  return {
    stage, low,
    racer: () => (racer ??= loadRacer()),
    // (r13i: the path-traced environment maps and the racer's traced materials, src/sections/look.js; loaded when first asked)
    ibl: (name) => import('./look.js').then((m) => m.envMap(stage.renderer, name)),
    look: () => import('./look.js').then((m) => m.racerLook()),
    env: () => (env ??= makeHangarEnv(stage.renderer, { plateUrl: new URL(ver(HALL.url), document.baseURI).href, envCrop: HALL.env }).then((e) => Object.assign(e, { hall: HALL }))),
    // compile a scene's programs off the main thread where the browser can (KHR_parallel_shader_compile)
    compile: (scene, camera) => stage.renderer.compileAsync(scene, camera).catch(() => {}),
    dispose() { env?.then((e) => e.dispose()).catch(() => {}); stage.dispose(); },
  };
}
