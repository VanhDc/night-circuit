// The racer's game loop, a line-for-line port of the game's pawn without
// the engine: fixed 120 Hz sim steps from an accumulator (at most 8 a frame), input shaping per step (keys ramp to full
// lock in 0.14 s and back in 0.08 s), the test driver until the first input and again after 8 s idle (blended in over
// 1.5 s), R = back to the last track sample. Pure module: no three.js, no DOM, so Node tests drive it exactly as the page.
import { DT, TUNE, makeState, step, autopilot } from '../sim/sim.mjs';

export const PAWN = {
  maxSteps: 8,       // below 15 fps the race slows down instead of piling up steps
  keyIn: 0.14,       // s from centre to full lock on a key
  keyOut: 0.08,      // s back to centre
  deadZone: 0.08,    // stick, on top of the browser's own
  idleHandover: 8,   // s without input before the test driver takes over again
  handoverTime: 1.5, // s over which it blends in
};

export { DT, TUNE };

// RacerSim::resetToSample: the game's sim has it, sim.mjs does not.
export function resetToSample(T, st) {
  const i = ((Math.floor(st.s / T.step) % T.count) + T.count) % T.count;
  st.progress -= st.s - i * T.step;
  let da = Math.atan2(T.ty[i], T.tx[i]) - st.yaw;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  st.yaw += da;
  st.x = T.x[i]; st.y = T.y[i]; st.z = T.z[i] + TUNE.hover;
  st.vx = st.vy = st.vz = st.yawRate = 0;
  st.roll = st.pitch = st.speed = st.wall = 0;
  st.i = i; st.s = i * T.step; st.d = 0;
  st.surfZ = undefined; // hasSurfZ = false
  return st;
}

export const emptyHuman = () => ({ throttle: 0, brake: 0, keySteer: 0, padSteer: 0, drift: false, reset: false, active: false });

// Combines the input devices into the pawn's FHumanInput (ReadPlayerInput). keys: Set of KeyboardEvent.code;
// pad: { lt, rt, lx, a } or null; touch: { steer -1..1 (left +), throttle, brake } or null; reset: R pressed this frame.
export function readHuman(keys, pad, touch, reset) {
  const h = emptyHuman();
  const down = (...c) => c.some((k) => keys.has(k));
  h.throttle = Math.max(down('KeyW', 'ArrowUp') ? 1 : 0, pad ? pad.rt : 0, touch ? touch.throttle : 0);
  h.brake = Math.max(down('KeyS', 'ArrowDown') ? 1 : 0, pad ? pad.lt : 0, touch ? touch.brake : 0);
  // the sim steers positive to the left; a stick reads positive to the right
  h.keySteer = (down('KeyA', 'ArrowLeft') ? 1 : 0) - (down('KeyD', 'ArrowRight') ? 1 : 0);
  const sx = pad ? pad.lx : 0;
  h.padSteer = Math.abs(sx) > PAWN.deadZone ? -sx : 0;
  if (touch && touch.steer) h.padSteer = Math.max(-1, Math.min(1, h.padSteer + touch.steer));
  h.drift = down('Space', 'ShiftLeft', 'ShiftRight') || !!(pad && pad.a) || !!(touch && touch.drift);
  h.reset = !!reset;
  h.active = h.throttle > 0.05 || h.brake > 0.05 || h.keySteer !== 0 || h.padSteer !== 0 || h.drift || h.reset;
  return h;
}

const copy = (s) => Object.assign({}, s);

export class Pawn {
  constructor(T, { attract = true } = {}) {
    this.T = T;
    this.now = makeState(T);
    this.prev = copy(this.now);
    this.acc = 0;
    this.keySteer = 0;
    this.autoBlend = attract ? 1 : 0; // 1 = the test driver drives
    this.idle = 0;
    this.human = emptyHuman();
    this.lastInput = { throttle: 0, brake: 0, steer: 0, drift: 0 };
    this.frame = { wall: 0, laps: 0, lapTime: 0, hitSide: 0, wallHit: false, steps: 0 };
    this.onStep = null; // (pawn, input) after every sim step: timing, effects history, recording
    this.steps = 0;
  }

  // RacerPawn::Tick without the drawing: returns the interpolation alpha for this frame
  tick(dt, human = this.human) {
    if (!this.source) this.human = human;
    const F = this.frame;
    this.firstStep = true;
    if (!this.source && human.reset) {
      resetToSample(this.T, this.now);
      this.prev = copy(this.now); // a teleport: nothing to interpolate across
      this.keySteer = 0;
    }
    F.wall = 0; F.laps = 0; F.hitSide = 0; F.wallHit = false;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= DT && steps < PAWN.maxSteps) {
      this.prev = copy(this.now);
      this.stepSim();
      this.acc -= DT;
      ++steps;
    }
    if (this.acc >= DT) this.acc = this.acc % DT; // FMath::Fmod
    if (steps === 0) F.wall = this.now.wall;     // a frame shorter than a step still shows the contact
    F.steps = steps;
    return this.acc / DT;
  }

  // RacerPawn::StepSim. With a `source` (stepIndex -> human input) the input is read per step instead of per frame:
  // a recorded stream then replays to the same race at any frame rate (a reset in it applies before its step).
  stepSim() {
    if (this.source) {
      this.human = this.source(this.steps);
      if (this.human.reset) { resetToSample(this.T, this.now); this.prev = copy(this.now); this.keySteer = 0; }
    }
    const h = this.human, F = this.frame;
    const towardLock = h.keySteer !== 0 && this.keySteer * h.keySteer >= 0;
    const maxMove = DT / (towardLock ? PAWN.keyIn : PAWN.keyOut);
    this.keySteer += Math.max(-maxMove, Math.min(maxMove, h.keySteer - this.keySteer));
    if (h.active) { this.idle = 0; this.autoBlend = 0; }
    else if ((this.idle += DT) > PAWN.idleHandover) this.autoBlend = Math.min(1, this.autoBlend + DT / PAWN.handoverTime);

    const In = { throttle: h.throttle, brake: h.brake, steer: Math.max(-1, Math.min(1, this.keySteer + h.padSteer)), drift: h.drift ? 1 : 0 };
    if (this.autoBlend > 0) {
      const A = autopilot(this.T, this.now), B = this.autoBlend;
      In.throttle += (A.throttle - In.throttle) * B;
      In.brake += (A.brake - In.brake) * B;
      In.steer += (A.steer - In.steer) * B;
      In.drift = B < 0.5 ? In.drift : A.drift;
    }
    const hitsBefore = this.now.wallHits, lapBefore = this.now.lap;
    step(this.T, this.now, In);
    this.lastInput = In;
    this.steps++;
    if (Math.abs(this.now.wall) > Math.abs(F.wall)) F.wall = this.now.wall;
    if (this.now.wallHits > hitsBefore) { F.wallHit = true; F.hitSide = this.now.wall; }
    if (this.now.lap > lapBefore) { F.laps++; F.lapTime = this.now.lastLap; }
    if (this.onStep) this.onStep(this, In);
    this.firstStep = false;
  }

  // what this step read, as a replayable record (a frame's reset belongs to its first step only)
  stepRecord() { return { ...this.human, reset: !!(this.human.reset && this.firstStep) }; }

  get autopilot() { return this.autoBlend >= 0.5; }

  // back to the grid: the start state of the sim, the test driver off, nothing to interpolate
  regrid(attract = false) {
    this.now = makeState(this.T);
    this.prev = copy(this.now);
    this.acc = 0; this.keySteer = 0; this.idle = 0;
    this.autoBlend = attract ? 1 : 0;
  }
}

// Linear interpolation of the drawn pose between the last two sim states (RacerPawn::UpdateVisuals). Yaw is never
// wrapped by the sim, so neither is this.
export function lerpPose(a, b, t, out = {}) {
  const L = (k) => a[k] + (b[k] - a[k]) * t;
  out.x = L('x'); out.y = L('y'); out.z = L('z'); out.yaw = L('yaw'); out.pitch = L('pitch'); out.roll = L('roll');
  out.speed = L('speed'); out.s = b.s; out.d = L('d'); out.i = b.i;
  return out;
}

// --------------------------------------------------------------------------------------------- reference laps
// Station of a point: nearest sample from a hint index (local search), then along its tangent (as sim.mjs locate()).
export function stationOf(T, x, y, hint = -1) {
  let i = 0, best = Infinity;
  if (hint < 0) { for (let k = 0; k < T.count; k++) { const dx = x - T.x[k], dy = y - T.y[k], d2 = dx * dx + dy * dy; if (d2 < best) { best = d2; i = k; } } }
  else for (let j = -8; j <= 8; j++) {
    const k = ((hint + j) % T.count + T.count) % T.count, dx = x - T.x[k], dy = y - T.y[k], d2 = dx * dx + dy * dy;
    if (d2 < best) { best = d2; i = k; }
  }
  const dx = x - T.x[i], dy = y - T.y[i];
  return { i, s: i * T.step + dx * T.tx[i] + dy * T.ty[i], d: -dx * T.ty[i] + dy * T.tx[i] };
}

// The standing reference lap (lap 0 of the test driver from the grid) and the step parity of the flying lap in
// replay.json: replay.json records lap 1 at 60 Hz (every second step after the line), so its first frame is either 0
// or 1/120 s into the lap. Both come from running the unchanged sim once (deterministic, ~8,000 steps).
export function referenceLaps(T, replay) {
  const st = makeState(T), len = T.count * T.step;
  const standing = { poses: [], times: [], stations: [], t0: DT, lapTime: 0 };
  let n = 0, crossN = -1, firstFrame = null, flyingTime = 0;
  while (st.lap < 2 && n < 120 * 200) {
    const lapBefore = st.lap;
    step(T, st, autopilot(T, st, 1));
    if (st.lap === 0 && n % 2 === 0) standing.poses.push([st.x, st.y, st.z, st.yaw, st.pitch, st.roll, st.speed]);
    if (st.lap === 0) { standing.times.push(st.lapTime); standing.stations.push(st.progress); }
    if (st.lap === 1 && lapBefore === 0) { crossN = n; standing.lapTime = st.lastLap; }
    if (st.lap === 2 && lapBefore === 1) flyingTime = st.lastLap;
    if (st.lap === 1 && n % 2 === 0 && !firstFrame) firstFrame = { n, lapTime: st.lapTime, x: st.x, y: st.y };
    n++;
  }
  // flying lap table from replay.json: time of each frame and its station along the lap
  const fr = replay.frames, t0 = firstFrame ? firstFrame.lapTime : 0;
  const flying = { poses: fr, times: [], stations: [], t0, lapTime: flyingTime };
  let hint = -1, prevS = 0, wrap = 0;
  for (let k = 0; k < fr.length; k++) {
    const p = stationOf(T, fr[k][0], fr[k][1], hint); hint = p.i;
    let s = p.s;
    if (k > 0 && s + wrap < prevS - len / 2) wrap += len;
    s += wrap; if (k === 0 && s > len / 2) s -= len;
    flying.times.push(t0 + k / 60); flying.stations.push(s); prevS = s;
  }
  // both tables end on the line at the lap time the sim measured
  standing.stations.push(len); standing.times.push(standing.lapTime);
  flying.stations.push(len); flying.times.push(flyingTime);
  const check = firstFrame ? Math.hypot(firstFrame.x - fr[0][0], firstFrame.y - fr[0][1]) : NaN;
  return { standing, flying, crossStep: crossN, replayOffsetCheck: check, lapLength: len };
}

// time of a reference lap at a distance along the lap (monotonic table, binary search + lerp)
export function refTimeAt(table, progress) {
  const S = table.stations, Tm = table.times;
  if (!S.length) return NaN;
  if (progress <= S[0]) return Tm[0] * (progress / Math.max(1e-6, S[0]));
  if (progress >= S[S.length - 1]) return Tm[Tm.length - 1];
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= progress) lo = m; else hi = m; }
  return Tm[lo] + (Tm[hi] - Tm[lo]) * (progress - S[lo]) / Math.max(1e-9, S[hi] - S[lo]);
}

// pose of a reference lap at a lap time (60 Hz poses, linear; yaw unwrapped within a lap)
export function refPoseAt(table, t, out = {}) {
  const P = table.poses, t0 = table.t0 || 0;
  const f = Math.max(0, Math.min(P.length - 1.0001, (t - t0) * 60)), k = Math.floor(f), a = P[k], b = P[k + 1] || P[k], u = f - k;
  const L = (j) => a[j] + (b[j] - a[j]) * u;
  out.x = L(0); out.y = L(1); out.z = L(2); out.yaw = L(3); out.pitch = L(4); out.roll = L(5); out.speed = L(6);
  out.throttle = a.length > 7 ? L(7) : 1; out.brake = a.length > 8 ? L(8) : 0;
  return out;
}

// --------------------------------------------------------------------------------------------- time trial
// Lap, sectors (thirds of the lap), best and the delta to the reference, all from the sim's own progress and lap
// clock, never from the wall clock. Call after every sim step.
export class TimeTrial {
  constructor(T, refs) {
    this.T = T; this.refs = refs; this.len = T.count * T.step;
    this.reset();
  }
  reset() {
    this.lap = 0; this.splits = [null, null, null]; this.lastSplits = null; this.bestSplits = [null, null, null];
    this.best = 0; this.last = 0; this.laps = []; this.delta = 0; this.events = [];
  }
  ref(lap) { return lap === 0 ? this.refs.standing : this.refs.flying; }
  // reference time of a lap at progress p metres into it (both tables count from the line)
  refAt(lap, p) { return refTimeAt(this.ref(lap), p); }
  afterStep(st) {
    const into = st.progress - st.lap * this.len;
    if (st.lap > this.lap) {           // the sim closed a lap this step
      const done = this.lap;
      this.splits[2] = st.lastLap;
      this.lastSplits = this.splits.slice();
      this.last = st.lastLap;
      const isBest = !this.best || st.lastLap < this.best;
      if (isBest) { this.best = st.lastLap; this.bestSplits = this.splits.slice(); }
      this.laps.push(st.lastLap);
      this.events.push({ kind: 'lap', lap: done, time: st.lastLap, best: isBest, delta: st.lastLap - this.refLapTime(done) });
      this.lap = st.lap; this.splits = [null, null, null];
    }
    for (let k = 0; k < 2; k++) if (this.splits[k] === null && into >= (k + 1) * this.len / 3) {
      this.splits[k] = st.lapTime;
      this.events.push({ kind: 'sector', lap: this.lap, sector: k, time: st.lapTime, delta: st.lapTime - this.refAt(this.lap, (k + 1) * this.len / 3) });
    }
    this.delta = st.lapTime - this.refAt(this.lap, Math.max(0, into));
  }
  refLapTime(lap) { return this.ref(lap).lapTime; }
}
