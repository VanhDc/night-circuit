// Race flow of the time trial: the session's phases, the lap count, the player's own lap recordings (for the delta to
// the best lap and the replay), sector and lap verdicts in the HUD's three tones, the final-lap and finish beats, the
// finish slow motion (a time scale on the frame time fed to the sim: same steps, same lap times), launch and wrong-way
// detection. Pure: no DOM, no three.js. The drive feeds it sim steps and frame times and drains its events.
//
// phases: title (on the grid, menu) -> grid (lights) -> race -> finish (slow motion, the racer coasts) -> results
//         playback (the best lap with TV cameras) returns to results; attract (the test driver laps) returns to title
import { refTimeAt } from '../core/loop.js';

export const RACE = {
  laps: 3, lapChoices: [1, 3, 5],
  lights: { count: 5, interval: 0.8, hold: [0.6, 2.0] },  // one light every 0.8 s, all out together 0.6-2.0 s after the fifth (seeded)
  launch: { window: 0.4, throttle: 0.85 },                // thrust held at lights-out (or within 0.4 s): a launch
  finish: { slow: 0.25, hold: 0.6, back: 0.8, results: 2.0 },   // real seconds after the line (results at 2.0 s: reference)
  wrongWay: { speed: 4, on: 1.5, off: 0.5 },
  titleIdle: 30,                                           // s on the title with no input before the attract laps
};
const smooth = (x) => x * x * (3 - 2 * x);

export class Director {
  constructor(T, lapLen) { this.T = T; this.len = lapLen; this.laps = RACE.laps; this.reset(); }

  reset() {
    this.phase = 'title'; this.t = 0; this.realT = 0;
    this.events = [];
    // lap 1 starts standing on the grid: it is compared with the standing reference only; the flying laps (2 on) with
    // the best flying lap so far, else the flying reference (a standing lap is two seconds slower and would flatter them)
    this.lapsDone = 0; this.records = []; this.best = null; this.bestAny = null; this.bestSectors = [null, null, null]; this.bestSectors0 = [null, null, null];
    this.rec = null; this.recLap = -1;
    this.deltaBest = null; this.compare = 'ref';
    this.wrong = false; this.wrongT = 0;
    this.launched = false; this.goT = -1;
    this.scale = 1; this.finishT = 0; this.summary = null;
  }
  setLaps(n) { this.laps = n; }
  go(phase) { this.phase = phase; this.t = 0; this.realT = 0; this.events.push({ kind: 'phase', phase }); }
  emit(e) { this.events.push(e); }
  drain() { return this.events.splice(0); }

  // a new trial from the grid (lights): keeps nothing from the last one but the lap count
  grid() {
    const laps = this.laps; this.reset(); this.laps = laps;
    // the hold after the fifth light is random, as at a real start, from a seed that counts the starts (deterministic
    // for a given sequence of starts: frozen frames and filmed clips repeat)
    this.starts = (this.starts || 0) + 1;
    const r = Math.sin(this.starts * 12.9898 + 78.233) * 43758.5453, H = RACE.lights.hold;
    this.hold = H[0] + (H[1] - H[0]) * (r - Math.floor(r));
    this.go('grid'); this.lit = 0;
  }
  // grid phase: the lights by the phase clock (real time); returns true at lights-out
  tickGrid(dt) {
    const L = RACE.lights;
    this.t += dt;
    const lit = Math.min(L.count, Math.floor(this.t / L.interval));
    if (lit !== this.lit) { this.lit = lit; if (lit > 0) this.emit({ kind: 'light', n: lit }); }
    if (this.t >= L.count * L.interval + (this.hold ?? 0.7)) { this.go('race'); this.goT = 0; this.emit({ kind: 'go' }); return true; }
    return false;
  }

  // every frame (real dt): time scale of the finish, wrong way, the launch window
  frame(dt, st, input) {
    this.realT += dt;
    if (this.phase === 'race' && this.goT >= 0) {
      this.goT += dt;
      if (!this.launched && this.goT <= RACE.launch.window && input && input.throttle >= RACE.launch.throttle) { this.launched = true; this.emit({ kind: 'launch' }); }
    }
    if (this.phase === 'finish') {
      const F = RACE.finish, t = this.realT;
      this.scale = t < F.hold ? F.slow : t < F.hold + F.back ? F.slow + (1 - F.slow) * smooth((t - F.hold) / F.back) : 1;
      if (t >= F.results) { this.scale = 1; this.go('results'); this.emit({ kind: 'results', summary: this.summary }); }
    } else this.scale = 1;
    if (this.phase === 'race' && st) this.wrongWay(st, dt);
    else if (this.wrong) { this.wrong = false; this.emit({ kind: 'wrongway', on: false }); }
  }

  wrongWay(st, dt) {
    const T = this.T, i = st.i, tx = T.tx[i], ty = T.ty[i];
    const along = st.vx * tx + st.vy * ty, nose = Math.cos(st.yaw) * tx + Math.sin(st.yaw) * ty;
    const back = along < -RACE.wrongWay.speed || (st.speed < 2 && nose < -0.5);
    this.wrongT = back === this.wrong ? 0 : this.wrongT + dt;
    if (this.wrongT >= (back ? RACE.wrongWay.on : RACE.wrongWay.off)) { this.wrong = back; this.wrongT = 0; this.emit({ kind: 'wrongway', on: back }); }
  }

  // after every sim step of the player's trial: the lap recording (60 Hz) and the live delta to the best lap
  afterStep(st, input, step, lap) {
    if (this.phase !== 'race') return;
    if (this.recLap !== lap) { this.recLap = lap; this.rec = { poses: [], times: [], stations: [], t0: st.lapTime, lapTime: 0, lap }; }
    const into = st.progress - lap * this.len;
    if ((step & 1) === 0) {
      this.rec.poses.push([st.x, st.y, st.z, st.yaw, st.pitch, st.roll, st.speed, input.throttle, input.brake, st.wall]);
      if (!this.rec.poses.length || this.rec.poses.length === 1) this.rec.t0 = st.lapTime;
    }
    this.rec.times.push(st.lapTime); this.rec.stations.push(into);
    if (this.best && lap >= 1) { this.deltaBest = st.lapTime - refTimeAt(this.best, Math.max(0, into)); this.compare = 'best'; }
    else this.deltaBest = null;
  }

  // the time trial's events (loop.js TimeTrial: sector / lap against the reference), turned into the HUD's verdicts
  trialEvent(e, trial) {
    if (this.phase !== 'race' && this.phase !== 'finish') return;
    if (e.kind === 'sector') {
      const k = e.sector, start = k ? trial.splits[k - 1] : 0, time = e.time - (start || 0), flying = e.lap >= 1, B = flying ? this.bestSectors : this.bestSectors0;
      const cmp = this.best && flying ? this.best.splits[k] - (k ? this.best.splits[k - 1] : 0) : null;
      const delta = cmp !== null ? time - cmp : e.delta;
      const verdict = B[k] !== null && time < B[k] ? 'best' : delta < 0 ? 'ahead' : 'behind';
      if (B[k] === null || time < B[k]) B[k] = time;
      this.emit({ kind: 'sector', sector: k, time, split: e.time, delta, verdict, vs: cmp !== null ? 'best' : 'ref' });
    }
    if (e.kind === 'lap') {
      const splits = trial.lastSplits, time = e.time, flying = e.lap >= 1, B = flying ? this.bestSectors : this.bestSectors0;
      const s3 = time - splits[1];
      const cmp3 = this.best && flying ? this.best.lapTime - this.best.splits[1] : null;
      const refS3 = e.delta - (splits[1] - trial.refAt(e.lap, 2 * this.len / 3));   // the third sector against the reference
      const d3 = cmp3 !== null ? s3 - cmp3 : refS3;
      const v3 = B[2] !== null && s3 < B[2] ? 'best' : d3 < 0 ? 'ahead' : 'behind';
      if (B[2] === null || s3 < B[2]) B[2] = s3;
      this.emit({ kind: 'sector', sector: 2, time: s3, split: time, delta: d3, verdict: v3, vs: cmp3 !== null ? 'best' : 'ref' });
      const prevBest = flying && this.best ? this.best.lapTime : null;
      const rec = this.rec && this.rec.lap === e.lap ? this.rec : null;
      const lapRec = { lap: e.lap, time, splits: splits.slice(), deltaRef: e.delta, table: null };
      if (rec && rec.poses.length > 30) {
        rec.lapTime = time; rec.splits = splits.slice();
        rec.stations.push(this.len); rec.times.push(time);
        lapRec.table = rec;
      }
      this.records.push(lapRec);
      const isBest = flying && (prevBest === null || time < prevBest);
      if (isBest && lapRec.table) this.best = lapRec.table;
      if (lapRec.table && (!this.bestAny || time < this.bestAny.lapTime)) this.bestAny = lapRec.table;
      this.lapsDone++;
      this.emit({ kind: 'lap', lap: e.lap, time, delta: prevBest !== null ? time - prevBest : e.delta, vs: prevBest !== null ? 'best' : 'ref', best: isBest && prevBest !== null, first: prevBest === null, done: this.lapsDone, of: this.laps });
      if (this.lapsDone >= this.laps) this.finish();
      else if (this.lapsDone === this.laps - 1 && this.laps > 1) this.emit({ kind: 'finalLap' });
    }
  }

  finish() {
    const recs = this.records;
    const bestRec = recs.reduce((a, b) => (b.time < a.time ? b : a), recs[0]);
    this.summary = {
      laps: recs.map((r) => ({ lap: r.lap, time: r.time, splits: r.splits, best: r === bestRec })),
      total: recs.reduce((a, r) => a + r.time, 0), best: bestRec.time, bestLap: bestRec.lap,
      bestSectors: this.bestSectors.map((v, k) => v ?? this.bestSectors0[k]), deltaRef: bestRec.deltaRef, replay: !!(bestRec.table),
    };
    this.go('finish'); this.finishT = 0;
    this.emit({ kind: 'finish', summary: this.summary });
  }
  // the best lap's recording as a reference-lap table (poses at 60 Hz, times, stations) for the replay
  get replayTable() { return this.bestAny; }
}
