// The hero's entrance, on the page clock from load (about 3.5 s, input never blocked): the hangar's banks of lamps
// strike one after another (each with one dip: flash-safe), the room is up and the racer seen whole, the banks fall,
// and the work lamp comes up where it rests before it is handed to the pointer. Pure functions of the
// time since load, so a frozen page (freeze=1&t=) gives the same frame.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const seg = (x, a, b) => clamp((x - a) / (b - a));
const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// seconds since load
export const ENTRANCE = { banks: [0.3, 0.68, 1.02], all: [1.3, 1.62], fall: [2.1, 2.9], lamp: [2.55, 3.45], pass: [2.55, 4.1] };

// a lamp striking (seconds since its strike): on, one dip, a smooth rise to full. One flash per strike.
export function strike(x) {
  if (x <= 0) return 0;
  if (x < 0.05) return 0.75;
  if (x < 0.11) return 0.15;
  if (x < 0.34) return 0.15 + 0.85 * ((x - 0.11) / 0.23) ** 0.7;
  return 1;
}

// banks: opacity of the three bank layers and the whole room; lamp: the work lamp's power; pass: its light-pass 0..1
export function entrance(t, reduced = false) {
  if (reduced) return { banks: [0, 0, 0, 0], lamp: 1, pass: 1 };
  const all = inOut(seg(t, ...ENTRANCE.all)), fall = inOut(seg(t, ...ENTRANCE.fall));
  const banks = ENTRANCE.banks.map((t0) => strike(t - t0) * 0.72 * (1 - all) * (1 - fall));
  banks.push(all * (1 - fall));
  return { banks, lamp: inOut(seg(t, ...ENTRANCE.lamp)), pass: 1 };   // (r13f: no light-pass across the racer)
}

// The entrance (enter=wave). r13f (the owner: "I dont like the shimmering light effect that sweeps through elements,
// remove them all"): no beam swings and no front travels any more. The hall comes up from black to its dark state where it
// stands, everywhere at once on one eased curve; the work lamp comes up where it rests; then the name. Given to the
// relight as one front that has already passed every surface (its radius past the hall), its keep the room's level, so
// nothing of a front (band, rim, haze, specks, shafts) is drawn. t: seconds since the passes are ready.
const cam = [760, 460, 42];
const inOutQ = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const UP = [0.2, 1.8];
export const WAVE = { lamp: [1.45, 2.3], words: [1.75, 2.45], W: 260, decay: 2.2, F0: [-1745, -1187, 360], cam };
export function wave(t) {
  const k = inOutQ(seg(t, ...UP));
  const f = { R: 1e7, W: WAVE.W, F0: WAVE.F0, L: cam, keep: k, pow: 0, haze: 0, shaft: 0, glow: 0, early: 1, near: 1 };
  return { fronts: [f], decay: WAVE.decay, breath: 0, R: f.R, F0: f.F0, level: k, done: t > UP[1] + 0.05 };
}
