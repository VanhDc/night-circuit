// The page's look for every 3D view (no three.js here: the page imports it before WebGL loads).
// the page's grade: highlights toward sodium white, shadows toward a cool graphite, most colour removed
export const LOOK = { amount: 0.7, warm: [1.14, 0.93, 0.68], cool: [0.84, 0.9, 1.06], grain: 0.03 };
// the circuit and the drive (the drive's renderer): their lights come with the assets (the site bake: sodium floods, warm
// white bars, strips and boards at a tenth); here the racer's colours, the haze, the views' own grade, the lamps' glow,
// the wet road, the aerial's strips and the sky
export const PALETTE = {
  racer: { emit_pad: [3.2, 2.5, 1.7], emit_thruster: [6.0, 3.2, 1.2], emit_light_rear: [18, 3.2, 1.0] },
  racerColor: { paint_accent: [0.62, 0.58, 0.5] },   // the livery: bone, as on the trailer's racer
  // night: the baked lamp light raised 1.6x and an amber haze, the city's sodium in the low rain cloud (drive VFX round,
  // second pass). The haze and the horizon glow carry most of the frame's median: thinner (fog 0.075/0.04/0.013,
  // horizon 0.11/0.055/0.016) keeps the amber deeper but leaves the open road's p50 at 12-19 of 255
  night: { gain: 1.6, gamma: 1.0, pivot: 1, fog: [0.1, 0.054, 0.018], near: 60, far: 900, mist: 0.5, env: 1 },
  // the circuit's and the drive's own grade (over LOOK): sodium stays amber, real highlights, lamps bloom through haze
  grade: { exposure: 2.2, expoKnee: 0.6, expoMax: 1.6, bloom: 1.1, threshold: 2.2, knee: 1.0, saturation: 0.95, contrast: 1.4,   /* drive VFX round: sodium stays amber in the lit pixels (0.4-0.55 saturation) and the vivid share stays under 8 %; exposure 2.2 under a ceiling of 1.6 */
    look: { amount: 0.18, warm: [1.08, 0.95, 0.78], cool: [0.9, 0.93, 1.02], grain: 0.03 } },
  halo: { strength: 1.0, size: 0.35, high: 1.5, tags: { grandstand_roof: 0.15, mast: 0.45, gantry_bar: 0.5, crane_flood: 0.6 } },   // the lamps' glow in the wet air
  // r15 (reflections realistic, not mirrors): the film over water's Fresnel 3.4 -> 1.6, the streaks' stretch
  // 4.0 -> 2.5, the mirror floor under standing water 0.08 -> 0.02
  wet: { gain: 1.6, streak: 2.5, floor: 0.02, puddles: 0.06 },   // the road: standing water, the lamps' long reflections down it
  high: { barrier_light: 12, light_white: 3 },   // from the aerial the lap is drawn by its strips (lifted with height)
  sky: { horizon: [0.19, 0.095, 0.028], zenith: [0.0012, 0.0011, 0.0012] },   // the sodium city's glow in the low cloud
  pad: [1.0, 0.78, 0.5], thruster: [1.0, 0.6, 0.28], plume: [1.0, 0.62, 0.3], ghost: [0.9, 0.82, 0.68],
};
