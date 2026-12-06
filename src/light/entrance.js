// The hero's entrance, on the page clock from load (about 3.5 s, input never blocked): the hangar's banks of lamps
// strike one after another (each with one dip: flash-safe), the room is up and the racer seen whole, the banks fall,
// and the work lamp runs a light-pass across the racer before it is handed to the pointer. Pure functions of the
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
  return { banks, lamp: inOut(seg(t, ...ENTRANCE.lamp)), pass: seg(t, ...ENTRANCE.pass) };
}

// The sweeps (enter=wave), restored 2026-11-29 (several light sweeps running from the back to the
// front; r13f had replaced them with a fade in place, over-applying a note about shimmer bands crossing text and cards,
// which stay removed elsewhere): the hall opens black; two searchlight beams swing across it from high on either side, each
// a narrow cone with a hard edge that travels over the racer and the floor, its shaft seen in the air, leaving the room
// dark again; then a front of light travels from deep in the hall (F0, behind the racer from the camera) toward the
// camera and the room settles to its dark state, where the lamp strikes. Geometry in the hero set's frame (cm; the
// camera at cam looking along fwd, its right rgt). t: seconds since the passes are ready.
const cam = [760, 460, 42], fwd = [-0.8355, -0.549, 0.0239], rgt = [0.5492, -0.8357, 0];
const at = (a, b, k) => a.map((v, i) => v + b[i] * k);
const high = (p, z) => [p[0], p[1], z];
const deg = (d) => Math.cos((d * Math.PI) / 180);
const SWEEPS = [
  // a beam from high left-back swinging from the racer's left to its right, then one from high right-back the other way
  { beam: true, start: 0.15, dur: 1.7, F0: high(at(at([0, 0, 0], rgt, -900), fwd, 700), 560), from: at(at([0, 0, 0], rgt, -650), fwd, -120), to: at([0, 0, 0], rgt, 700), cone: [deg(5.5), deg(7.5)], pow: 1.6e6, haze: 0.9e-4 },
  { beam: true, start: 0.85, dur: 1.7, F0: high(at(at([0, 0, 0], rgt, 900), fwd, 700), 560), from: at(at([0, 0, 0], rgt, 650), fwd, -120), to: at([0, 0, 0], rgt, -700), cone: [deg(5.5), deg(7.5)], pow: 1.6e6, haze: 0.9e-4 },
  // the last front: deep in the hall to the camera; it keeps the room at its dark state behind it
  { start: 2.0, dur: 2.4, F0: [-1745, -1187, 360], to: cam, R: [0, 3350], pow: 3.2e5, keep: 1, haze: 1.5e-5, shaft: 0.2, glow: 0.32, last: true },
];
const LAST = SWEEPS[2];
export const WAVE = { lamp: [LAST.start + LAST.dur, LAST.start + LAST.dur + 0.75], words: [LAST.start + LAST.dur + 0.25, LAST.start + LAST.dur + 0.95],
  breath: [LAST.start + LAST.dur - 0.15, LAST.start + LAST.dur + 0.55], W: 260, decay: 2.2, F0: LAST.F0, cam };
// a front's travel: slow while it is deep in the hall (but already travelling), fastest in the middle, landing soft
const ease = (u) => { if (u <= 0) return 0; if (u >= 1) return 1; const a = 0.18 * u + 0.82 * Math.pow(u, 1.45); return a * a * (3 - 2 * a); };
function beam(S, t) {
  const u = seg(t, S.start, S.start + S.dur);
  if (t < S.start || t > S.start + S.dur) return null;
  // the swing eases in and out; the beam strikes (0.2 s) and goes out (0.3 s) at its ends
  const e = u * u * (3 - 2 * u);
  const aim = S.from.map((v, i) => v + (S.to[i] - v) * e);
  const d = aim.map((v, i) => v - S.F0[i]), len = Math.hypot(...d);
  const env = seg(t, S.start, S.start + 0.2) * (1 - seg(t, S.start + S.dur - 0.3, S.start + S.dur));
  return { beam: true, R: 0, W: 1, F0: S.F0, dir: d.map((v) => v / len), cone: S.cone, pow: S.pow * env, haze: S.haze * env, keep: 0, glow: 0, shaft: 0, early: 1, near: 1 };
}
function front(S, t) {
  if (S.beam) return beam(S, t);
  const u = seg(t, S.start, S.start + S.dur);
  if (t < S.start - 0.05 || (!S.last && u >= 1 && t > S.start + S.dur + 0.6)) return null;
  const R = S.R[0] + ease(u) * (S.R[1] - S.R[0]);
  const d = S.to.map((c, i) => c - S.F0[i]), len = Math.hypot(...d);
  const L = S.F0.map((f, i) => f + (d[i] / len) * Math.min(len, R + 180));
  L[2] = S.last ? 330 : 300;
  const end = S.start + S.dur;
  // the air catches a front most while it is deep in the hall; the leading edge burns brighter early, so it is seen
  // coming from the start; the last front dims as it reaches the camera
  const deep = 1 + (S.last ? 0.8 : 1.5) * (1 - seg(u, 0.25, 0.65));   // (the last front's veil was milky at 2.5 to 3.5 s)
  return { R, W: WAVE.W, F0: S.F0, L, keep: S.keep, glow: S.glow * seg(t, S.start - 0.15, S.start + 0.1) * (1 - seg(u, 0.35, 0.72)),
    haze: S.haze * deep * (1 - seg(t, S.start + S.dur * 0.9, end + 0.3)),
    shaft: S.shaft * seg(t, S.start - 0.1, S.start + 0.25) * (1 - seg(u, 0.4, 0.78)),
    pow: S.pow * (S.last ? 1 - 0.7 * seg(t, S.start + S.dur * 0.85, end + 0.4) : 1 - seg(t, end - 0.2, end + 0.5)),
    early: 1 + (S.last ? 2.6 : 1.6) * (1 - seg(u, 0.15, 0.55)), near: S.last ? 1 - 0.5 * seg(u, 0.68, 0.99) : 1 };
}
export function wave(t) {
  const fronts = SWEEPS.map((S) => front(S, t)).filter(Boolean);
  const b = seg(t, ...WAVE.breath);
  const breath = 0.32 * Math.sin(Math.PI * b) * Math.sin(Math.PI * b);   // one smooth rise and fall (one flash at most)
  const last = fronts.find((f) => f.keep) ?? { R: -1, F0: LAST.F0 };
  return { fronts, decay: WAVE.decay, breath, R: last.R, F0: last.F0, done: t > LAST.start + LAST.dur + 1.6 };
}

// The ignition (current hero + ignition, 2026-12-05): the entrance's last beat. Once the last front has landed, the lamp
// is up and the name has risen, the racer's rear thrusters light: the pads spool (0.6 s), the burn climbs to full (about
// 2.2 s, faster as it goes), a burst as it reaches full, the full burn held, then it winds down (0.9 s) and the pads fade
// (2.5 s). Pure function of the time since the passes are ready, like the sweeps (a frozen page gives the same frame).
export const IGNITE = { start: WAVE.words[0] + 1.0, hold: 3.4, down: 0.9, padsOut: 2.5 };
export function ignition(t) {
  const x = t - IGNITE.start;
  if (x < 0 || x > IGNITE.hold + IGNITE.padsOut + 0.1) return null;
  const up = Math.min(1, 0.35 * (Math.exp(Math.min(x, IGNITE.hold) / 1.63) - 1));   // dk/dt = (0.35 + k) / 1.63
  const tFull = 1.63 * Math.log(1 + 1 / 0.35);
  const k = x < IGNITE.hold ? up : Math.max(0, up - (x - IGNITE.hold) / IGNITE.down);
  const burst = x >= tFull ? Math.max(0, 1 - (x - tFull) / 0.55) : 0;
  const pad = x < IGNITE.hold ? Math.min(1, x / 0.6) : Math.max(0, 1 - (x - IGNITE.hold) / IGNITE.padsOut);
  const kk = k * k * (3 - 2 * k);
  // the right (far) thruster: its own track, as two engines never light together: it catches 0.32 s after the left,
  // spools 8 % slower, bursts at 80 %, and shuts down 0.15 s after it (owner, 12-05: not identical, more realistic)
  const R = { lag: 0.32, tau: 1.63 * 1.08, amp: 0.8, late: 0.15 }, x2 = x - R.lag, hold2 = IGNITE.hold + R.late - R.lag;
  let k2 = 0, burst2 = 0;
  if (x2 > 0) { const up2 = Math.min(1, 0.35 * (Math.exp(Math.min(x2, hold2) / R.tau) - 1)), tFull2 = R.tau * Math.log(1 + 1 / 0.35);
    const kr = x2 < hold2 ? up2 : Math.max(0, up2 - (x2 - hold2) / IGNITE.down); k2 = kr * kr * (3 - 2 * kr);
    burst2 = x2 >= tFull2 ? R.amp * Math.max(0, 1 - (x2 - tFull2) / 0.55) : 0; }
  return { k: kk, burst, pad: pad * (0.9 + 0.1 * Math.sin(x * 40)), pilot: 0.5 + 0.5 * Math.sin(x * 23) * Math.sin(x * 7.1), flen: 34 + 80 * kk + 40 * burst, time: x,
    k2, burst2, flen2: 34 + 80 * k2 + 40 * burst2 };
}
