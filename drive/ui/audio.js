// Sound, synthesized live with WebAudio (no samples), started by the player's first key press or touch. One graph:
//   game bus  turbine (fundamental 70-160 Hz over the speed, harmonics 2 and 4, a whine at 8x, a roar band, a rumble; pitch
//             and filter from the thrusters' spool, the same lagged value the effects use; a cockpit mix with no
//             Doppler), the afterburn as brightness (+6 dB above 4 kHz, about +2 dB in all, on the visual's own curve),
//             lift-off sputter, airbrake and brake hiss, wind, the rain bed 2-8 kHz well under the engine (muffled under
//             the roof), wall scrape with a metal ring, hits (a low thump by strength); slow motion lowers the pitch and
//             closes a filter over the whole bus
//   ui bus    short high ticks (focus, confirm, back, a lamp, a checkpoint; two for a lap), a low thump at lights-out and
//             at the finish; no beeps (levels and events from the gameplay spec, sound)
//   master    volume and mute -> a limiter (fast compressor) -> a soft clipper -> the output
// While paused the game bus is ducked to silence (the menu still ticks); the context suspends only while the tab is
// hidden, and closes on dispose. The same graph renders in an OfflineAudioContext (start(ctx)) for a level check.
import { TUNE } from '../core/loop.js';

const KEY = 'drive.sound.muted';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const GAIN = 0.6;

export class Sound {
  constructor({ enabled = true } = {}) {
    this.enabled = enabled; this.started = false; this.spool = 0.12; this.volume = 0.8; this.on = true;
    try { this.muted = localStorage.getItem(KEY) === '1'; } catch { this.muted = false; }
  }

  start(ctx = null) {
    if (this.started || !this.enabled) return;
    let c = ctx;
    if (!c) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; c = new AC({ latencyHint: 'interactive' }); }
    this.ctx = c; this.started = true; this.offline = !!ctx;
    const master = this.master = c.createGain(); master.gain.value = this.level();
    const lim = this.limiter = c.createDynamicsCompressor();
    lim.threshold.value = -8; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
    const clip = c.createWaveShaper(); const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(1.4 * x) / Math.tanh(1.4); }
    clip.curve = curve; clip.oversample = '2x';
    master.connect(lim); lim.connect(clip); clip.connect(c.destination);
    this.game = c.createGain(); this.game.gain.value = 1;
    this.slowF = c.createBiquadFilter(); this.slowF.type = 'lowpass'; this.slowF.frequency.value = 18000; this.slowF.Q.value = 0.5;
    this.game.connect(this.slowF); this.slowF.connect(master);
    this.uiBus = c.createGain(); this.uiBus.gain.value = 0.9; this.uiBus.connect(master);
    const len = Math.floor(c.sampleRate * 2), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let s = 987654321; for (let i = 0; i < len; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = s / 2147483648 - 1; }
    this.noiseBuf = buf;
    const noise = () => { const b = c.createBufferSource(); b.buffer = buf; b.loop = true; b.start(); return b; };
    const filt = (type, f, q = 0.7) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
    const gain = (v = 0) => { const g = c.createGain(); g.gain.value = v; return g; };
    const G = this.game;
    // turbine whine: fundamental, two inharmonic partials and a sub
    this.tg = gain(0); this.tlp = filt('lowpass', 1800, 0.8); this.tg.connect(this.tlp); this.tlp.connect(G);
    // fundamental 70-160 Hz over the speed range, harmonics 2 and 4, a whine partial at 8x (reference spec 4.7)
    this.osc = [[1, 'sawtooth', 0.16], [2, 'sine', 0.14], [4.01, 'sine', 0.07], [8.03, 'sine', 0.05]].map(([mul, type, g]) => {
      const o = c.createOscillator(); o.type = type; const og = gain(g); o.connect(og); og.connect(this.tg); o.start(); return { o, mul };
    });
    this.rn = noise(); this.rbp = filt('bandpass', 700, 0.9); this.rg = gain(0); this.rn.connect(this.rbp); this.rbp.connect(this.rg); this.rg.connect(G);
    this.un = noise(); this.ulp = filt('lowpass', 90, 1.2); this.ug = gain(0); this.un.connect(this.ulp); this.ulp.connect(this.ug); this.ug.connect(G);
    // wind
    this.wn = noise(); this.whp = filt('highpass', 300); this.wlp = filt('lowpass', 1500, 0.5); this.wg = gain(0);
    this.wn.connect(this.whp); this.whp.connect(this.wlp); this.wlp.connect(this.wg); this.wg.connect(G);
    // airbrake / brake hiss
    this.bn = noise(); this.bbp = filt('bandpass', 3200, 1.4); this.bg = gain(0); this.bn.connect(this.bbp); this.bbp.connect(this.bg); this.bg.connect(G);
    // brightness on the afterburn: +6 dB above 4 kHz, about +2 dB full band (reference spec 4.7), the visual's own curve
    this.hn = noise(); this.hhp = filt('highpass', 4200, 0.7); this.hg = gain(0); this.hn.connect(this.hhp); this.hhp.connect(this.hg); this.hg.connect(G);
    // rain bed: 2-8 kHz, at least 24 dB under the engine
    this.an = noise(); this.ahp = filt('highpass', 2000); this.alp = filt('lowpass', 8000); this.ag = gain(0.014);
    this.an.connect(this.ahp); this.ahp.connect(this.alp); this.alp.connect(this.ag); this.ag.connect(G);
    // scrape: grinding noise and a metal ring
    this.sn = noise(); this.sbp = filt('bandpass', 2600, 3.5); this.sb2 = filt('bandpass', 4150, 9); this.sg = gain(0);
    this.sn.connect(this.sbp); this.sn.connect(this.sb2); this.sbp.connect(this.sg); this.sb2.connect(this.sg); this.sg.connect(G);
    this.hidden = typeof document !== 'undefined' && document.hidden;
    if (!this.offline) c.resume?.();
  }
  level() { return this.muted || !this.on ? 0 : GAIN * this.volume; }

  // s: { speed, spool, burst, lift, brake, drift, wall, covered, scale, dt }
  update({ speed = 0, spool = null, throttle = 0, burst = 0, lift = 0, brake = 0, drift = 0, wall = 0, covered = 0, scale = 1, dt = 1 / 60 } = {}, at = null) {
    if (!this.started || !this.ctx || (!this.offline && this.ctx.state !== 'running')) return;
    const t = at ?? this.ctx.currentTime, k = 0.05, v = clamp(speed / TUNE.vMax, 0, 1.1);
    if (spool === null) { this.spool += ((0.12 + 0.88 * throttle) - this.spool) * (1 - Math.exp(-dt * 2)); spool = this.spool; }
    const sp = clamp(spool + 0.35 * burst, 0, 1.4);
    const pitch = Math.sqrt(clamp(scale, 0.2, 1));
    const sput = lift > 0 ? 1 - 0.5 * lift * (0.5 + 0.5 * Math.sin(t * 61) * Math.sin(t * 23)) : 1;
    const f = (70 + 90 * Math.min(1, v) + 12 * spool) * pitch;
    for (const { o, mul } of this.osc) o.frequency.setTargetAtTime(f * mul, t, 0.04);
    this.tlp.frequency.setTargetAtTime((600 + 2400 * sp + 1600 * v + 2500 * burst) * pitch, t, k);
    this.tg.gain.setTargetAtTime((0.06 + 0.11 * sp) * sput * (1 + 0.25 * burst), t, k);
    this.hg.gain.setTargetAtTime(0.06 * burst * (0.6 + 0.4 * v), t, burst > (this.lastBurst ?? 0) ? 0.027 : 0.27);   // 80 ms in, 0.8 s out
    this.lastBurst = burst;
    this.rbp.frequency.setTargetAtTime((380 + 900 * sp + 600 * v) * pitch, t, k);
    this.rg.gain.setTargetAtTime((0.06 + 0.22 * sp * (0.4 + 0.6 * v) + 0.12 * burst) * sput, t, k);
    this.ug.gain.setTargetAtTime(0.16 * sp + 0.05 + 0.2 * burst, t, k);
    this.wlp.frequency.setTargetAtTime(700 + 2400 * v, t, k);
    this.wg.gain.setTargetAtTime(0.3 * v * v + 0.05 * drift * v, t, k);
    this.bg.gain.setTargetAtTime((0.1 * brake + 0.14 * drift) * v, t, 0.04);
    this.bbp.frequency.setTargetAtTime(2200 + 1800 * v, t, k);
    this.ag.gain.setTargetAtTime(0.014 * (1 - 0.8 * covered), t, 0.3);
    this.alp.frequency.setTargetAtTime(covered > 0.5 ? 3000 : 8000, t, 0.3);
    this.sg.gain.setTargetAtTime(clamp(wall, 0, 1) * 0.45 * (0.3 + v), t, 0.02);
    this.slowF.frequency.setTargetAtTime(scale < 0.99 ? 900 + 9000 * scale * scale : 18000, t, 0.06);
  }

  // ---------------------------------------------------------------------------------------------- one-shots
  note(freq, dur, g = 0.1, type = 'sine', when = 0, bus = this.uiBus, glide = 0) {
    if (!this.started || !this.ctx) return;
    const c = this.ctx, t = c.currentTime + when, o = c.createOscillator(), e = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + dur);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(e); e.connect(bus); o.start(t); o.stop(t + dur + 0.05);
  }
  burstNoise(dur, g, type, f0, f1, q = 1, when = 0, bus = this.game) {
    if (!this.started || !this.ctx) return;
    const c = this.ctx, t = c.currentTime + when, b = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain();
    b.buffer = this.noiseBuf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.01); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    b.connect(f); f.connect(e); e.connect(bus); b.start(t, Math.random() * 1.5); b.stop(t + dur + 0.05);
  }
  // a wall hit: a low thump (63 Hz octave, 300-600 ms by the impact) and a short metal ring under it
  hit(k) {
    k = clamp(k, 0.15, 1);
    this.burstNoise(0.3 + 0.3 * k, 0.9 * k, 'lowpass', 260, 60, 0.9);
    this.note(58, 0.3 + 0.3 * k, 0.32 * k, 'sine', 0, this.game, 0.8);
    for (const [f, g] of [[612, 0.025], [1377, 0.018]]) this.note(f * (0.97 + 0.06 * Math.random()), 0.35, g * k, 'sine', 0, this.game);
  }
  ui(kind) {
    switch (kind) {
      // UI ticks: 40-60 ms, 2.5-8 kHz, well under the game (reference spec 4.7)
      case 'tick': this.note(2800, 0.045, 0.022); break;
      case 'confirm': this.note(2600, 0.05, 0.026); this.note(3900, 0.055, 0.02, 'sine', 0.045); break;
      case 'back': this.note(3400, 0.05, 0.022); this.note(2500, 0.055, 0.018, 'sine', 0.045); break;
      case 'open': this.burstNoise(0.22, 0.05, 'bandpass', 900, 3000, 0.8, 0, this.uiBus); break;
      case 'close': this.burstNoise(0.2, 0.045, 'bandpass', 2800, 800, 0.8, 0, this.uiBus); break;
      default: break;
    }
  }
  event(e) {
    switch (e.kind) {
      // start: a soft tick per lamp (45 ms, about 2.5 kHz); lamps out: a low thump (63 Hz, 300 ms); no beeps
      case 'light': this.note(2500, 0.045, 0.02); break;
      case 'go': this.note(63, 0.3, 0.22, 'sine', 0, this.uiBus, 0.85); break;
      case 'launch': break;   // the afterburn is heard as brightness on the thrusters' own curve (update)
      // checkpoints: a 60 ms tick; a lap: two ticks 90 ms apart
      case 'sector': this.note(3000, 0.06, 0.024); break;
      case 'lap': this.note(3000, 0.06, 0.024); this.note(3000, 0.06, 0.024, 'sine', 0.09); break;
      case 'finalLap': this.note(2400, 0.06, 0.022); this.note(3200, 0.06, 0.022, 'sine', 0.09); break;
      case 'finish': this.note(3000, 0.06, 0.026); this.note(3000, 0.06, 0.026, 'sine', 0.09); this.note(63, 0.5, 0.18, 'sine', 0.02, this.uiBus, 0.85); break;
      case 'wrongway': if (e.on) { this.note(233, 0.18, 0.08, 'triangle'); this.note(233, 0.18, 0.08, 'triangle', 0.26); } break;
      case 'reset': this.burstNoise(0.35, 0.12, 'bandpass', 2400, 400, 1.0); break;
      case 'results': this.ui('open'); break;
      default: break;
    }
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* private window */ }
    this.applyLevel();
  }
  setOn(on) { this.on = on; this.applyLevel(); }
  setVolume(v) { this.volume = clamp(v, 0, 1); this.applyLevel(); }
  applyLevel() { if (this.master) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.05); }
  duck(paused) { if (this.game) this.game.gain.setTargetAtTime(paused ? 0 : 1, this.ctx.currentTime, paused ? 0.05 : 0.15); }
  suspend() { if (!this.offline) this.ctx?.suspend?.(); }
  resume() { if (!this.offline && (typeof document === 'undefined' || !document.hidden)) this.ctx?.resume?.(); }
  dispose() { try { if (!this.offline) this.ctx?.close(); } catch { /* closed */ } this.ctx = null; this.started = false; }
}
