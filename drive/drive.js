// The drive: game loop (core/loop.js, the game pawn's), time trial, race flow (game/director.js), ghost, cameras,
// effects (gfx/vfx/), the game UI and sound, drawn by gfx/. One instance per mount; everything it creates is freed by
// dispose().
import * as THREE from 'three';
import { Pawn, TimeTrial, referenceLaps, refPoseAt, refTimeAt, readHuman, emptyHuman, lerpPose, DT, TUNE } from './core/loop.js';
import { toThree, eulerOf, EULER_ORDER, HULL_OFFSET_GAME, HULL_OFFSET_PROOF, surfaceFrame, attitudeOf } from './core/frame.js';
import { autopilot } from './sim/sim.mjs';
import { loadAssets, loadProbeData } from './gfx/assets.js';
import { SceneRenderer } from './gfx/renderer.js';
import { GpuTimer } from './gfx/gputimer.js';
import { ChaseRig, CineCam, blendView, applyView, presetView, proofView, polarOf } from './gfx/camera.js';
import { Vfx, VFX_QUALITY } from './gfx/vfx/index.js';
import { Director, RACE } from './game/director.js';
import { Hud } from './ui/hud.js';
import { Input } from './ui/input.js';
import { Sound } from './ui/audio.js';
import { M } from './ui/motion.js';
import { reducedMotion } from './ui/tokens.js';
import { LOOKS, liveryById, savedLivery, saveLivery } from './game/looks.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const CRANE = 3.6;          // s: the crane-in on a restart (within the lights' 4.7 s)
// the page's hand-over (mounted with { handoff }): the journey's racer, its grid look and how much of it the drive copies
const HANDOFF = {
  livery: 'graphite',                          // the dark hull with the bone accent, as rendered (a kept livery still wins)
  raceExposure: 0.62,                          // the page's race exposure (src/drive.js); the render is 2^ev under it
  bars: { on: 1, dim: 0.15, radius: 60, ahead: 120 },   // the white bars within 60 m of the racer and of the straight 120 m ahead, at 0.15 and 2200 K (the render's)
  rain: 0.0,                                   // the rain at the hand-over (the clip's is out by its last frame)
  // the render's grid look over the drive's own, each at the hand-over's weight (1 on the title, 0 once the crane lands):
  // fit and wb the exposure against the render's at the same EV and the share of its white balance; mist, fog, sky and
  // skyCol the haze (the render's air is thin, its sky one neutral near-black); lm the light baked within the bars' reach
  // (r, g, b: their white light out, the sodium left); slots the albedo or emissive colour by slot (the render's road at
  // 0.09 and barriers at 0.07 of the trailer's, its barrier strips amber); wetGain, wetFloor, puddles, streak the road's
  // film (a dark mirror); env the hull's reflections (r, g, b); halo the lamps' glow cards; lamps the racer's lamp glints
  // (off at idle); barDim the bars' faces; sat, contrast, tone the composite's saturation, contrast and split tone (null:
  // the look's own). Render values ported, the rest fitted on 16 px block means against the page's frame, the exposure
  // held at G's EV. barDim 0: at 0.15 the render's bar faces do not show, only their light (which lm takes out)
  look: { fit: 1.0, wb: 1.0, mist: 0, fog: 0.3, sky: 1, skyCol: [0.003, 0.003, 0.0035], lm: [0.3, 0.15, 0.06],
    wetGain: 2.5, wetFloor: null, puddles: null, streak: null, env: [3, 1.8, 0.8], halo: 0.3, lamps: 0, barDim: 0,
    slots: { road_asphalt: 0.05, barrier_concrete: 0.25, barrier_light: [1.35, 0.59, 0.15], road_paint: 1.2 },
    sat: 1.0, contrast: 1.7, tone: 0.1 },
};
// the page's still (handoff.still) over the drive's first frames: held, then eased out (s); the same camera under it
const STILL = { hold: 0.1, blend: 0.3 };   // 0.4 s in all (the page's own .35 s canvas fade runs alongside)
function loadStill(url) {
  return new Promise((res) => {
    const im = new Image(); im.decoding = 'async'; im.crossOrigin = 'anonymous';
    im.onload = () => { const t = new THREE.Texture(im); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; res(t); };   // display-encoded values, drawn as they are
    im.onerror = () => res(null);
    im.src = url;
  });
}
const ioEase = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const _hb = [0, 0, 0], _hv = new THREE.Vector3();
const FINISH_CAM = 1.5;     // s (real): chase -> the front three-quarter finish camera (reference spec 4.5)

export class Drive {
  constructor(container, o = {}) {
    this.container = container;
    this.o = {
      quality: 'high', attract: true, ghost: true, hud: true, sound: true, base: '/drive/', freeze: false,
      cam: 'chase', auto: false, replay: false, s: null, d: null, t: 0, dpr: null, linear: false, exposure: 1.25,
      laps: RACE.laps, film: false, onExit: null, circuit: 'sodium', livery: null, ...o,
    };
    this.o.laps = Number(this.o.laps) || RACE.laps;
    this.state = { phase: 'loading', progress: 0, speed: 0, kmh: 0, lap: 1, lapTime: 0, best: 0, last: 0, delta: 0, autopilot: true, station: 0 };
    this.listeners = [];
    this.running = false; this.paused = false; this.disposed = false;
    this.clock = 0; this.frames = 0; this.errors = [];
    this.abort = new AbortController();
    this.perf = { cpu: [], dt: [] };
    M.reduced = reducedMotion();
  }

  on(target, type, fn, opt) { target.addEventListener(type, fn, opt); this.listeners.push([target, type, fn, opt]); }

  async init() {
    const c = this.container, o = this.o;
    c.classList.add('drive-root');
    // mounted from the page: the journey's last frame is the drive's first (camera, racer, grade, lights); the page's still
    // shows until the first frame is drawn (the page fades the canvas in over it)
    this.ho = o.handoff?.camera ? o.handoff : null; this.hoDone = !this.ho;
    if (this.ho?.still) Object.assign(c.style, { backgroundImage: `url("${new URL(this.ho.still, document.baseURI).href}")`, backgroundSize: 'cover', backgroundPosition: 'center' });
    if (getComputedStyle(c).position === 'static') c.style.position = 'relative';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'drive-canvas';
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', touchAction: 'none' });
    c.appendChild(this.canvas);
    this.hud = new Hud(c, { visible: o.hud, onAction: (n, v) => this.onAction(n, v), exit: !!o.onExit, laps: o.laps, name: o.name || undefined, fonts: o.fonts, still: !!this.ho?.still, settings: { effects: o.quality === 'low' ? 'low' : 'high' } });
    this.hud.loading(0);
    const t0 = performance.now();
    // the circuit's looks: the sodium night renders with what the mount was given (the page's palette, grade, exposure);
    // the neon night with the game's own (game/looks.js)
    this.looks = {
      sodium: { ...LOOKS.sodium, base: o.base, render: { palette: o.palette ?? null, grade: o.look ?? null, exposure: o.exposure, contrast: o.contrast } },
      neon: { ...LOOKS.neon, base: o.base + LOOKS.neon.dir, render: { ...LOOKS.neon.render } },
    };
    this.lookId = this.looks[o.circuit] ? o.circuit : 'sodium';
    if (this.lookId !== 'sodium') this.hoDone = true;   // the journey's frame is the sodium circuit's (its racer stays)
    this.liveryId = liveryById(o.livery || savedLivery() || (this.ho ? HANDOFF.livery : LOOKS[this.lookId].livery)).id;   // a kept livery, else the journey's racer (mounted from the page) or the look's own
    const L = this.looks[this.lookId];
    this.o.exposure = L.render.exposure ?? this.o.exposure; if (L.render.contrast != null) this.o.contrast = L.render.contrast;
    this.gfx = new SceneRenderer(this.canvas, o.quality);
    this.gfx.palette = L.render.palette;   // a page's colours for the lights (null: the game's own)
    const still = this.ho?.still && !o.freeze ? loadStill(new URL(this.ho.still, document.baseURI).href) : null;   // the page's picture (cached there)
    const A = await loadAssets(L.base, { signal: this.abort.signal, quality: o.quality, ver: o.ver, shared: L.shared ? { base: o.base, files: L.shared } : null, delta: !!L.delta, onProgress: (p) => { this.state.progress = p; this.hud.loading(p); this.emit(); } });
    this.stillTex = still ? await still : null; this.stillT = 0;
    if (this.disposed) { this.stillTex?.dispose(); return; }
    this.A = A; this.T = A.track; this.lapLen = A.track.count * A.track.step;
    this.loadBytes = A.bytes;
    this.gfx.build(A);
    this.gfx.post.look = L.render.grade;   // a page's grade over the drive's own look (null: none)
    // the gameplay effects: on the drive's scene only (the page's views share gfx/renderer.js and stay as they were)
    this.vfx = new Vfx(this.gfx, A, { quality: o.quality, palette: L.render.palette, presence: o.freeze ? 1 : 0 });
    if (o.vfx) for (const k of String(o.vfx).split(',')) { const [g, v] = k.split(':'); if (g in this.vfx.flags) this.vfx.flags[g] = v !== '0'; }
    this.vfx.setStyle(L.fx, liveryById(this.liveryId), false);
    this.hud.setStyle({ accent: L.accent, circuit: this.lookId, livery: this.liveryId });
    this.refs = referenceLaps(this.T, A.replay);
    this.trial = new TimeTrial(this.T, this.refs);
    this.director = new Director(this.T, this.lapLen); this.director.setLaps(o.laps);
    this.pawn = new Pawn(this.T, { attract: o.attract || o.auto });
    this.pawn.onStep = (p, In) => this.afterStep(p, In);
    this.chase = new ChaseRig(); this.chase.reduced = M.reduced;
    this.cine = new CineCam(this.T, A.probes.covered_section);
    this.pose = {}; this.ghostPose = {};
    this.hud.setTrack(this.T);
    this.resize();
    await this.gfx.compile();
    if (this.stillTex) this.gfx.renderer.initTexture(this.stillTex);
    this.loadMs = performance.now() - t0;
    this.input = new Input(c, { onKey: (code, down) => this.onKey(code, down), onNav: (dir) => this.onNav(dir) });
    this.input.menuOpen = () => this.o.hud && !!this.hud.menu;
    this.sound = new Sound({ enabled: o.sound && !o.film });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(c);
    this.on(document, 'visibilitychange', () => { if (document.hidden) this.sound.suspend(); else if (this.running) this.sound.resume(); });
    this.on(this.canvas, 'webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.hud.toast({ k: 'Graphics context lost. Restoring' }); });
    this.on(this.canvas, 'webglcontextrestored', () => this.restoreContext());
    // phase
    if (o.replay || o.s !== null) this.phase = 'replay';
    else if (o.auto || o.attract) this.phase = 'attract';
    else this.phase = 'title';
    if (o.replay || o.s !== null) this.replayT = o.s !== null ? refTimeAt(this.refs.flying, Number(o.s)) : Number(o.t) || 0;
    this.state.phase = this.phase;
    this.hud.loading(1);
    this.ready = true;
    if (o.freeze) this.renderAt(Number(o.t) || 0);
  }

  // ------------------------------------------------------------------------------------------------ public
  start() {
    if (!this.ready || this.running) return;
    this.running = true; this.paused = false;
    this.input.enabled = true;
    this.last = performance.now();
    if (this.phase === 'title') this.toTitle(true);
    else if (this.phase === 'attract') this.hud.phase('attract');
    else if (this.phase === 'replay') this.hud.phase('race');   // the reference lap played back (inspection, cost runs)
    else if (this.phase === 'grid') this.beginGrid();
    if (this.o.film) return;   // frames come from step()
    const loop = (now) => {
      if (!this.running || this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.tickFrame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  tickFrame(dt) {
    if (!this.paused && !this.contextLost) this.frame(dt);
    else if (this.paused) {
      const pad = this.input.pad();
      for (const d of this.input.padNav(dt, pad)) this.onNav(d);
      if (pad && pad.start && !this.padStartHeld) this.resume();
      this.padStartHeld = !!(pad && pad.start);
    }
    this.hud.tick(dt);
  }
  // film: one frame of exactly dt with these keys held (and menu directions), for frame-exact captures
  step(dt, keys = [], nav = []) {
    this.filmKeys = new Set(keys);
    for (const d of nav) this.onNav(d);
    for (const k of keys) if (!this.filmPrev?.has(k)) this.onKey(k, true);
    this.filmPrev = this.filmKeys;
    this.tickFrame(dt);
  }
  pause() {
    if (!this.running || this.paused) return;
    if (!['grid', 'race', 'finish', 'attract'].includes(this.phase)) return;
    this.paused = true; this.state.paused = true; this.sound?.duck(true); this.sound?.ui('open');
    this.hud.paused(true);
    this.emit();
  }
  resume() {
    if (!this.paused) return;
    this.paused = false; this.state.paused = false; this.last = performance.now();
    this.sound?.duck(false); this.sound?.ui('close');
    this.hud.paused(false);
    this.emit();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.running = false;
    if (this.input) this.input.enabled = false;
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    for (const [t, ty, fn, op] of this.listeners) if (t.removeEventListener) t.removeEventListener(ty, fn, op);
    this.ro?.disconnect();
    this.input?.dispose(); this.sound?.dispose(); this.hud?.dispose();
    this.vfx?.dispose();
    this.gfx?.dispose(); this.stillTex?.dispose();
    this.canvas?.remove();
    this.container.classList.remove('drive-root');
  }

  toggleFullscreen() {
    const el = this.container;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: 'hide' })?.catch?.(() => {});
  }
  toggleMute() { this.sound.setMuted(!this.sound.muted); this.hud.setSetting('sound', !this.sound.muted); }

  // ------------------------------------------------------------------------------------------------ phases
  resetRun() {
    this.trial.reset(); this.hud.resetTrial();
    this.chase.reset(); this.gfx.history.clear(); this.gfx.sparks.clear(); this.vfx.reset(); this.flash = 0;
  }
  toTitle(first = false) {
    if (this.paused) { this.sound?.duck(false); this.state.paused = false; }
    this.phase = 'title'; this.titleT = 0; this.paused = false;
    if (!first || this.pawn.autoBlend > 0) { this.pawn = new Pawn(this.T, { attract: false }); this.pawn.onStep = (p, In) => this.afterStep(p, In); }
    this.director.reset(); this.director.setLaps(this.o.laps);
    this.resetRun();
    this.craneT = -1;
    this.hud.phase('title');
    if (!first) this.hud.dip(0.1);
  }
  startAttract() {
    this.phase = 'attract';
    this.pawn = new Pawn(this.T, { attract: true }); this.pawn.onStep = (p, In) => this.afterStep(p, In);
    this.resetRun(); this.hud.phase('attract'); this.hud.dip(0.1);
  }
  beginGrid({ crane = false } = {}) {
    if (this.lookBusy) return;   // a circuit is loading behind the veil
    this.phase = 'grid';
    this.pawn.regrid(false);
    this.director.grid();
    this.resetRun();
    const fromHand = !!this.ho && !this.hoDone;   // the first start from the page: out of the journey's camera
    this.craneFrom = fromHand ? 'handoff' : 'crane';
    this.craneT = (crane || fromHand) && !this.o.freeze ? 0 : -1;
    this.hud.phase('grid', { settle: this.craneT >= 0 ? CRANE : 0 });   // the HUD comes 500 ms after the camera settles
    if (crane && !fromHand) this.hud.dip(0.12);
  }
  // the journey's last camera (the page's handoff.camera: the racer's frame in cm, nose +X, +Y its right, Z up; the racer at
  // the origin on the road) placed at the drive's grid racer; the vertical field of view kept, the horizontal from the aspect
  handoffView(P, aspect) {
    const C = this.ho.camera, c = Math.cos(P.yaw), s = Math.sin(P.yaw), rz = P.z - TUNE.hover;
    const loc = (v) => [v[0] / 100, -v[1] / 100, v[2] / 100], R = ([x, y, z]) => [c * x - s * y, s * x + c * y, z];
    const e = R(loc(C.pos)), f = R([C.forward[0], -C.forward[1], C.forward[2]]);
    const eye = [P.x + e[0], P.y + e[1], rz + e[2]];
    const hfov = 2 * Math.atan((C.tanHalfY ?? 0.3794) * aspect) * 180 / Math.PI;
    return { eye, aim: [eye[0] + f[0] * 20, eye[1] + f[1] * 20, eye[2] + f[2] * 20], roll: 0, hfov };
  }
  // the render's exposure: the drive's race exposure x 2^ev (handoff.grade.ev), fitted once against the page's frame
  handoffExposure() { return (this.o.raceExposure ?? HANDOFF.raceExposure) * Math.pow(2, this.ho.grade?.ev ?? 0) * this.hoLook().fit; }
  // the hand-over's look (handoffLook: an inspection option over HANDOFF.look, read every frame)
  hoLook() { return this.o.handoffLook ? { ...HANDOFF.look, ...this.o.handoffLook } : HANDOFF.look; }
  // the render's grid look over the scene at weight k (0 puts back the look's own values, kept on first use per scene)
  applyHandoffLook(k) {
    const g = this.gfx, S = g.S, L = this.hoLook();
    const b = (g.hoBase ||= { mist: S.uMist.value, fog: g.fog.color.clone(), hz: g.sky.material.uniforms.uHz.value.clone(), zt: g.sky.material.uniforms.uZt.value.clone(),
      wetGain: S.uWetGain.value, wetFloor: S.uWetFloor.value, puddles: S.uPudBias.value, streak: S.uStreak.value, halo: g.halos?.mat.uniforms.uGain.value ?? 1 });
    const mix = (a, t) => (t == null ? a : a + (t - a) * k);
    S.uMist.value = mix(b.mist, L.mist);
    g.fog.color.copy(b.fog).multiplyScalar(mix(1, L.fog));
    const U = g.sky.material.uniforms, sk = mix(1, L.sky);
    U.uHz.value.copy(b.hz).multiplyScalar(sk); U.uZt.value.copy(b.zt).multiplyScalar(sk);
    if (L.skyCol) { _hv.fromArray(L.skyCol); U.uHz.value.lerp(_hv, k); U.uZt.value.lerp(_hv, k); }   // the render's sky: one neutral colour
    const v3 = (u, t) => { const c = typeof t === 'number' ? [t, t, t] : t; u.value.set(mix(1, c?.[0]), mix(1, c?.[1]), mix(1, c?.[2])); };
    v3(S.uLmTint, L.lm); v3(S.uRacerEnv, L.env);
    S.uWetGain.value = mix(b.wetGain, L.wetGain); S.uWetFloor.value = mix(b.wetFloor, L.wetFloor); S.uPudBias.value = mix(b.puddles, L.puddles); S.uStreak.value = mix(b.streak, L.streak);
    if (g.halos) g.halos.mat.uniforms.uGain.value = b.halo * mix(1, L.halo);
    // the render's surfaces by slot: albedo (lit slots) or colour (emissive ones) times the slot's tint
    b.mats ||= g.track.mats.materials.map((m) => [m, m.name.split('@')[0], m.color.clone()]);
    for (const [m, slot, c0] of b.mats) {
      const t = L.slots?.[slot], c = typeof t === 'number' ? [t, t, t] : t;
      m.color.setRGB(c0.r * mix(1, c?.[0]), c0.g * mix(1, c?.[1]), c0.b * mix(1, c?.[2]));
    }
  }
  restart() { if (this.paused) { this.paused = false; this.state.paused = false; this.sound?.duck(false); this.hud.paused(false); } this.beginGrid({ crane: true }); }
  startPlayback() {
    const tb = this.director.replayTable; if (!tb) return;
    this.playTable = tb; this.replayT = tb.t0; this.phase = 'playback';
    this.vfx.reset(); this.chase.reset(); this._lastPose = null;
    this.hud.phase('playback', { lap: tb.lap, time: tb.lapTime }); this.hud.dip(0.12);
  }
  endPlayback() { this.phase = 'results'; this.hud.phase('results'); this.hud.dip(0.08); this.chase.reset(); }

  onAction(name, v) {
    const S = this.sound;
    this.titleT = 0;
    if (name !== 'tick' && name !== 'confirm' && name !== 'back') this.startSound();   // a mouse-only player gets sound too
    if (this.lookBusy && !['tick', 'confirm', 'back'].includes(name)) return;
    switch (name) {
      case 'tick': case 'confirm': case 'back': S?.ui(name); break;
      case 'menu': if (this.paused) this.resume(); else this.pause(); break;
      case 'start': this.beginGrid({ crane: false }); break;
      case 'resume': this.resume(); break;
      case 'restart': case 'again': this.restart(); break;
      case 'laps': this.o.laps = v; this.director.setLaps(v); this.hud.setLaps(v); break;
      case 'effects': { const Q = VFX_QUALITY[v] || VFX_QUALITY.high; Object.assign(this.vfx.flags, Q.flags); this.vfx.lowFx = v === 'low'; break; }
      case 'sound': S?.setOn(v); break;
      case 'volume': S?.setVolume(v); break;
      case 'shake': this.chase.reduced = !v || M.reduced; break;
      case 'fullscreen': this.toggleFullscreen(); break;
      case 'replay': this.startPlayback(); break;
      case 'exit': if (this.o.onExit) this.o.onExit(); else this.toTitle(); break;
      case 'title': this.toTitle(); break;
      case 'circuit': this.setCircuit(v); break;
      case 'livery-preview': this.previewLivery(v); break;
      case 'livery': this.liveryId = v; saveLivery(v); this.hud.setStyle({ livery: v }); if (this.liveryShown !== v) this.previewLivery(v); break;
      case 'livery-revert': if (this.liveryShown && this.liveryShown !== this.liveryId) this.previewLivery(this.liveryId); break;
      default: break;
    }
  }
  // the racer in another livery, swapped in over 0.6 s (the menu's preview; kept with 'livery')
  previewLivery(id) { this.liveryShown = id; this.vfx.setStyle(this.looks[this.lookId].fx, liveryById(id), true); }

  // the other circuit look: loaded on demand behind the HUD's ink veil, built into a new scene on the same WebGL context
  // (the old scene is freed first; never two contexts), the effects rebuilt in that look's colours
  async setCircuit(id) {
    if (id === this.lookId || this.lookBusy || !this.looks[id] || !this.ready) return;
    this.lookBusy = true;
    this.hoDone = true;   // the hand-over belongs to the page's circuit: another look opens on its own camera
    const L = this.looks[id], prevId = this.lookId, P = this.looks[prevId], o = this.o;
    P.render.exposure = o.exposure; P.render.contrast = o.contrast;   // keep what the page set for its look (its race exposure)
    this.hud.lookLoading(0, L.label);
    try {
      const A = await loadAssets(L.base, { signal: this.abort.signal, quality: o.quality, ver: o.ver, total: L.shared ? 12e6 : 16e6,
        shared: L.shared ? { base: o.base, files: L.shared } : null, delta: !!L.delta, onProgress: (p) => this.hud.lookLoading(p * 0.9) });
      if (this.disposed) return;
      const old = this.gfx, oldV = this.vfx, flags = { ...oldV.flags };
      oldV.dispose(); old.shared = true; old.dispose();
      const g = new SceneRenderer(this.canvas, o.quality, old.renderer);
      g.shared = false;   // the new scene owns the context from here on
      g.palette = L.render.palette; g.build(A); g.post.look = L.render.grade;
      this.gfx = g; this.A = A; this.timer = null;
      this.vfx = new Vfx(g, A, { quality: o.quality, palette: L.render.palette, presence: 1 });
      Object.assign(this.vfx.flags, flags); this.vfx.lowFx = oldV.lowFx;
      this.vfx.setStyle(L.fx, liveryById(this.liveryId), false);
      this.lookId = id; o.exposure = L.render.exposure; if (L.render.contrast != null) o.contrast = L.render.contrast;
      this.exposure = undefined;
      this.resize(); await g.compile();
      this.chase.reset();
      this.hud.setStyle({ accent: L.accent, circuit: id });
    } catch (e) {
      this.errors.push(String(e?.stack || e)); this.hud.setStyle({ circuit: prevId }); this.hud.toast({ k: 'The circuit could not be loaded' });
    }
    this.hud.lookLoading(null);
    this.lookBusy = false;
  }

  startSound() { if (!this.sound.started && this.o.sound && !this.o.film) { this.sound.start(); this.hud.setSetting('sound', !this.sound.muted); } }
  onNav(dir) {
    this.startSound();
    if (this.hud.menuKey(dir)) return;
    if (dir === 'back' && this.phase === 'title' && this.o.onExit) this.o.onExit();
  }
  onKey(code, down) {
    if (!down) return;
    this.startSound();
    if (code === 'Touch') { if (!this.touchHints) { this.touchHints = true; this.hud.touchMode(true); } if (this.phase === 'title') this.beginGrid(); }
    if (code === 'KeyF') { this.toggleFullscreen(); return; }
    if (code === 'KeyM') { this.toggleMute(); return; }
    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playback') this.endPlayback();
      else if (this.phase === 'attract' && !this.o.auto) this.toTitle();
      else if (this.paused) this.resume(); else this.pause();
      return;
    }
    if (this.paused) return;
    if (this.phase === 'attract' && !this.o.auto && Input.isDriveKey(code)) { this.toTitle(); return; }
    if (this.phase === 'title' && (code === 'KeyW' || code === 'Enter')) { this.beginGrid(); return; }
    if (code === 'KeyT' && (this.phase === 'race' || this.phase === 'grid' || this.phase === 'finish')) this.restart();
  }

  // ------------------------------------------------------------------------------------------------ sim side
  afterStep(p, In) {
    const st = p.now;
    if (this.phase === 'race' || this.phase === 'attract') {
      this.trial.afterStep(st);
      for (const e of this.trial.events.splice(0)) {
        if (this.phase === 'race') this.director.trialEvent(e, this.trial);
      }
      this.director.afterStep(st, In, p.steps, this.trial.lap);
    }
    // effects at 60 Hz: the r04 history (spray, sparks) and the new rig's emissions
    if ((p.steps & 1) === 0) {
      this.pushHistory(st, st.time);
      if (st.wall !== 0) this.pushSparks(st, st.time);
      this.vfx.simTick(st, st.time, this.wetAt(st.s));
    }
  }

  pushHistory(st, t) {
    const v = new THREE.Vector3(st.vx, 0, -st.vy);
    const c = Math.cos(st.yaw), s = Math.sin(st.yaw);
    const rear = toThree(st.x - c * 2.6, st.y - s * 2.6, st.z - TUNE.hover);
    const wet = this.wetAt(st.s);
    const k = smooth(8, 70, st.speed) * wet;
    this.gfx.history.push(t, new THREE.Vector3(rear[0], rear[1], rear[2]), v, k);
  }
  pushSparks(st, t) {
    const side = Math.sign(st.wall), c = Math.cos(st.yaw), s = Math.sin(st.yaw);
    const px = st.x - s * side * 1.3 - c * 0.6, py = st.y + c * side * 1.3 - s * 0.6;
    const p = toThree(px, py, st.z - 0.1);
    this.gfx.sparks.emit(t, new THREE.Vector3(p[0], p[1], p[2]), new THREE.Vector3(st.vx, 0, -st.vy), Math.min(1, Math.abs(st.wall) * 1.2));
  }
  wetAt(s) {
    const [a, b] = this.A.probes.covered_section;
    s = ((s % this.lapLen) + this.lapLen) % this.lapLen;
    return Math.min(1, Math.max(0, Math.max(a + 3 - s, s - (b - 3)) / 6));
  }

  // one live frame
  frame(dt) {
    const t0 = performance.now();
    this.pollDevices(dt);
    this.update(dt);
    this.draw(dt);
    this.perf.cpu.push(performance.now() - t0); if (this.perf.cpu.length > 600) this.perf.cpu.shift();
    this.perf.dt.push(dt * 1000); if (this.perf.dt.length > 600) this.perf.dt.shift();
    this.adaptResolution(dt);
  }

  pollDevices(dt = 1 / 60) {
    const pad = this.o.film ? null : this.input.pad();
    const keys = this.o.film ? (this.filmKeys || new Set()) : this.input.keys;
    this.human = this.o.auto ? emptyHuman() : readHuman(keys, pad, this.o.film ? null : this.input.touch(), this.o.film ? false : this.input.takeReset());
    if (this.o.film && this.filmKeys?.has('KeyR') && !this.filmResetHeld) this.human.reset = true;
    this.filmResetHeld = !!this.filmKeys?.has('KeyR');
    if (pad && pad.start && !this.padStartHeld) { if (this.phase === 'playback') this.endPlayback(); else if (this.paused) this.resume(); else this.pause(); }
    this.padStartHeld = !!(pad && pad.start);
    if (this.hud.menu) for (const d of this.input.padNav(dt, pad)) this.onNav(d);
    else this.input.padNav(dt, pad);
    if (this.phase === 'attract' && !this.o.auto && this.human.active && !this.human.reset) this.toTitle();
    if (this.phase === 'title' && pad && pad.rt > 0.5) this.beginGrid();
  }

  // the synthetic driver after the line: off the thrust, a steady brake, the test driver's steering
  coastInput() {
    const A = autopilot(this.T, this.pawn.now);
    return { throttle: 0, brake: 0.3, keySteer: 0, padSteer: A.steer, drift: false, reset: false, active: true };
  }

  update(dt) {
    const D = this.director;
    D.frame(dt, this.pawn.now, this.pawn.lastInput);
    const scale = D.scale;
    this.clock += dt * scale;
    this.drainEvents();
    let hit = 0;
    if (this.phase === 'replay' || this.phase === 'playback') {
      this.replayT += dt;
      if (this.phase === 'replay') { if (this.replayT > this.refs.flying.lapTime) this.replayT -= this.refs.flying.lapTime; this.posePlaced(this.replayT); if (!this.o.freeze) this.emitPlaced(this.replayT); }
      else { if (this.replayT > this.playTable.lapTime) this.replayT = this.playTable.t0; this.posePlayback(this.replayT); }
      this.wall = this.pose.wall || 0;
    } else if (this.phase === 'grid' || this.phase === 'title') {
      if (this.phase === 'grid') { if (this.craneT >= 0) this.craneT += dt; D.tickGrid(dt); this.drainEvents(); }
      if (this.phase === 'title') {
        // the attract laps start after 30 s with no input on the title itself (not on a sub-page, not while a circuit loads)
        if (this.hud.cur.page !== 'main' || this.lookBusy || this.hud.idleT < 0.25 || this.human?.active) this.titleT = 0; else this.titleT += dt;
        if (this.titleT > RACE.titleIdle && this.o.hud && !this.o.freeze && !this.o.film) this.startAttract();
      }
      this.alpha = 0;
      lerpPose(this.pawn.prev, this.pawn.now, 0, this.pose);
      this.wall = 0;
    } else {
      const coast = this.phase === 'finish' || this.phase === 'results';
      this.alpha = this.pawn.tick(dt * scale, coast ? this.coastInput() : (this.human || emptyHuman()));
      lerpPose(this.pawn.prev, this.pawn.now, this.alpha, this.pose);
      this.wall = this.pawn.frame.wall;
      if (this.pawn.frame.wallHit) { hit = Math.min(1, 0.25 + 0.75 * Math.abs(this.pawn.frame.hitSide)); this.sound.hit?.(Math.abs(this.pawn.frame.hitSide)); this.chase.hit(0.22 + 0.55 * hit); }
      if (this.human?.reset && this.phase === 'race') { this.hud.event({ kind: 'reset' }); this.sound.event({ kind: 'reset' }); }
      this.drainEvents();
    }
    // the integrated states of the effects (also stepped by the frozen re-run)
    const thrust = this.thrustInput();
    this.vfx.frame(dt * scale, { speed: this.pose.speed || 0, throttle: thrust, brake: this.brakeInput(), pose: this.pose, hit, launch: this.launchNow, covered: this.coveredNow ?? 0 });
    this.launchNow = false;
    if (this.autoWas !== undefined && this.phase === 'race' && this.pawn.autopilot !== this.autoWas) this.hud.event({ kind: 'autopilot', on: this.pawn.autopilot });
    this.autoWas = this.pawn.autopilot;
  }
  thrustInput() {
    if (this.phase === 'replay' || this.phase === 'playback') return this.pose.throttle ?? 1;
    if (this.phase === 'grid') return Math.min(0.75, 0.1 + 0.65 * (this.human?.throttle || 0));   // revs on the grid
    if (this.phase === 'title') return 0;
    return this.pawn.lastInput.throttle;
  }
  brakeInput() { return this.phase === 'replay' || this.phase === 'playback' ? this.pose.brake || 0 : this.phase === 'grid' || this.phase === 'title' ? 0 : this.pawn.lastInput.brake; }

  // the director's events to the UI, the sound and the effects
  drainEvents() {
    for (const e of this.director.drain()) {
      if (e.kind === 'phase') {
        if (e.phase === 'finish') { this.phase = 'finish'; this.finishT = 0; this.finishFrom = null; this.finishSide = null; this.evLift = 1; this.hud.phase('finish'); }
        else if (e.phase === 'results') { this.phase = 'results'; this.orbitT = 0; this.hud.phase('results'); }
        else if (e.phase === 'race' && this.phase === 'grid') { this.phase = 'race'; this.hud.phase('race'); }
        continue;
      }
      if (e.kind === 'launch') this.launchNow = true;
      this.hud.event(e);
      this.sound.event?.(e);
    }
  }

  // replay / placed: the reference lap's pose at lap time t (60 Hz table, interpolated)
  posePlaced(t) {
    refPoseAt(this.refs.flying, t, this.pose);
    this.pose.s = this.stationOfTime(t);
    this.pose.wall = 0;
    if (this.o.d !== null && this.o.d !== undefined) {
      const fr = surfaceFrame(this.T, this.o.s !== null ? Number(this.o.s) : this.pose.s, Number(this.o.d));
      const at = attitudeOf(fr);
      this.pose.x = fr.p[0] + fr.up[0] * TUNE.hover; this.pose.y = fr.p[1] + fr.up[1] * TUNE.hover; this.pose.z = fr.p[2] + fr.up[2] * TUNE.hover;
      this.pose.yaw = at.yaw; this.pose.pitch = at.pitch; this.pose.roll = at.roll;
      this.placedFrame = fr;
    } else this.placedFrame = null;
  }
  // the player's best lap (director's recording: [x, y, z, yaw, pitch, roll, speed, throttle, brake, wall])
  posePlayback(t) {
    const tb = this.playTable;
    refPoseAt(tb, t, this.pose);
    const P = tb.poses, f = Math.max(0, Math.min(P.length - 1, Math.round((t - tb.t0) * 60)));
    this.pose.wall = P[f][9] || 0;
    const S = tb.stations, Tm = tb.times; let lo = 0, hi = Tm.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Tm[m] <= t) lo = m; else hi = m; }
    this.pose.s = ((S[lo] % this.lapLen) + this.lapLen) % this.lapLen;
    this.placedFrame = null;
    this.emitPlaced(t);
  }
  // a placed pose (a replay) has no sim state: the effects take the motion from the last pose and emit at 60 Hz of its clock
  emitPlaced(t) {
    const prev = this._lastPose, k = Math.floor(t * 60);
    if (prev && k !== prev.k && t > prev.t) {
      const dtp = Math.max(1 / 240, t - prev.t), st = { ...this.pose, vx: (this.pose.x - prev.x) / dtp, vy: (this.pose.y - prev.y) / dtp, vz: 0, i: Math.round(this.pose.s / this.T.step) % this.T.count };
      this.vfx.simTick(st, t, this.wetAt(this.pose.s));
    }
    if (!prev || k !== prev.k) this._lastPose = { x: this.pose.x, y: this.pose.y, t, k };
  }
  stationOfTime(t) {
    const S = this.refs.flying.stations, Tm = this.refs.flying.times;
    let lo = 0, hi = Tm.length - 1;
    if (t <= Tm[0]) return S[0];
    if (t >= Tm[hi]) return S[hi];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Tm[m] <= t) lo = m; else hi = m; }
    return S[lo] + (S[hi] - S[lo]) * (t - Tm[lo]) / (Tm[hi] - Tm[lo]);
  }

  // ------------------------------------------------------------------------------------------------ drawing
  draw(dt, snap = false) {
    const g = this.gfx, S = g.S, o = this.o, P = this.pose, V = this.vfx;
    const placed = this.phase === 'replay' || this.phase === 'playback';
    const st = placed ? null : this.pawn.now;
    const speed = P.speed || 0;
    const station = placed ? P.s : st.s;
    const realDt = dt, sdt = dt * this.director.scale;
    // racer transform (hull origin = underside plane; the sim point rides 0.42 m above the surface); the effects add
    // the hull's secondary motion to the sim's attitude (zero at rest)
    const off = this.placedFrame && o.cam === 'proof' ? HULL_OFFSET_PROOF : HULL_OFFSET_GAME;
    const att = V.flags.racer && !this.placedFrame ? V.racer.attitude(P) : P;
    const e = eulerOf(att.yaw, att.pitch, att.roll);
    const hull = g.racer.hull;
    hull.rotation.set(e[0], e[1], e[2], EULER_ORDER);
    hull.updateMatrix();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(hull.quaternion);
    const p3 = toThree(P.x, P.y, P.z);
    hull.position.set(p3[0], p3[1], p3[2]).addScaledVector(up, off);
    hull.updateMatrixWorld(true);
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(hull.quaternion), right = new THREE.Vector3(0, 0, 1).applyQuaternion(hull.quaternion);
    S.uRacerP.value.copy(hull.position); S.uRacerF.value.copy(fwd); S.uRacerR.value.copy(right); S.uRacerU.value.copy(up);
    const thrust = this.thrustInput();
    this.thrustSm = this.thrustSm === undefined || snap ? thrust : this.thrustSm + (thrust - this.thrustSm) * (1 - Math.exp(-sdt * 8));
    S.uPadI.value = 0.55; S.uThrI.value = 0.35 + 1.4 * this.thrustSm;
    g.plumes.update(this.clock, this.thrustSm, speed);
    // ghost: the line being chased at the same lap time (the reference lap, or the player's best once there is one)
    const gh = g.racer.ghost;
    gh.visible = !!(o.ghost && this.phase === 'race');
    let ghostTrace = null;
    if (gh.visible) {
      const lapT = st.lapTime + (this.alpha || 0) * DT + (Number(o.ghostLead) || 0);
      const ref = this.trial.lap > 0 && this.director.best ? this.director.best : this.trial.lap === 0 ? this.refs.standing : this.refs.flying;
      refPoseAt(ref, lapT, this.ghostPose);
      const ge = eulerOf(this.ghostPose.yaw, this.ghostPose.pitch, this.ghostPose.roll);
      gh.rotation.set(ge[0], ge[1], ge[2], EULER_ORDER);
      const gp = toThree(this.ghostPose.x, this.ghostPose.y, this.ghostPose.z);
      gh.updateMatrix();
      const gu = new THREE.Vector3(0, 1, 0).applyQuaternion(gh.quaternion);
      gh.position.set(gp[0], gp[1], gp[2]).addScaledVector(gu, HULL_OFFSET_GAME);
      const dx = this.ghostPose.x - P.x, dy = this.ghostPose.y - P.y, dist = Math.hypot(dx, dy);
      if (V.flags.ghost) {
        // a faint steel outline only once it is clear of the player; the trace carries it
        gh.material.uniforms.uAlpha.value = 0.12 * smooth(7, 18, dist);
        gh.material.uniforms.uCol.value.setRGB(...(this.looks[this.lookId].fx.ghostHull));
        ghostTrace = { table: ref, t: lapT, I: smooth(4, 12, dist) };
      } else {
        gh.material.uniforms.uAlpha.value = 0.25 + 0.75 * smooth(4, 14, dist);
        if (o.palette?.ghost) gh.material.uniforms.uCol.value.setRGB(...o.palette.ghost);
      }
    }
    this.racerLights(hull.position);
    // camera
    const cam = g.camera, aspect = g.width / g.height;
    const yawRate = st ? st.yawRate : 0;
    const ext = { accel: V.accel, yawRate, kick: V.kickCam };
    let view;
    if (o.cam === 'proof' && this.placedFrame) view = proofView(this.T, Number(o.s), Number(o.d));
    else view = presetView(o.cam, P, this.T);
    if (!view) {
      const chase = this.chase.update(P, this.wall, sdt, snap, ext);
      view = chase;
      if (this.phase === 'grid' && this.craneT >= 0 && this.craneT < CRANE) view = this.craneFrom === 'handoff' ? blendView(this.handoffView(P, aspect), chase, ioEase(this.craneT / CRANE)) : this.cine.crane(P, chase, this.craneT / CRANE);
      else if (this.phase === 'title' && this.ho && !this.hoDone) view = this.handoffView(P, aspect);   // held while the title menu is up
      else if (this.phase === 'finish') {
        this.finishT += realDt;
        view = this.cine.finish(P, chase, smooth(0, FINISH_CAM, this.finishT) * 0.85, this.finishSide ?? (this.finishSide = this.cine.roomSide(P)));   // round by the side with room
        this.finishFrom = polarOf(P, view.eye);
      } else if (this.phase === 'results') {
        this.orbitT = (this.orbitT || 0) + realDt;
        view = this.cine.orbit(P, this.orbitT, this.finishFrom ?? null);   // carries on round the racer from the finish camera
      } else if ((this.phase === 'attract' && !o.auto) || this.phase === 'playback') {   // (auto: the measuring runs keep the chase view)
        const tv = this.cine.tv(P, station, this.T);
        if (tv) view = tv;
      }
    }
    // the livery page turns the camera round the racer (eased in and out of whatever view was there)
    const turn = this.hud.cur.page === 'livery' ? 1 : 0;
    this.turnK = (this.turnK || 0) + (turn - (this.turnK || 0)) * (1 - Math.exp(-realDt * 2.6));
    if (this.turnK > 0.002) { this.turnT = turn ? (this.turnT || 0) + realDt : this.turnT; const k = this.turnK; view = blendView(view, this.cine.turntable(P, this.turnT || 0), k * k * (3 - 2 * k)); }
    else this.turnT = 0;
    applyView(cam, view, aspect);
    // probes and exposure by station (racer's), tunnel rule
    const pr = g.probes.update(station);
    this.coveredNow = pr.covered;
    const lumOpen = g.lumOpen;
    // eye adaptation by the probes' horizon luminance: only places much brighter than the open circuit (the tunnel, the
    // grandstand straight) are dimmed, partially, so the tunnel reads bright but not blown
    // the hand-over's weight: 1 on the title (the journey's frame), easing to 0 over the first crane-in; then done
    const hoK = this.ho && !this.hoDone ? (this.phase === 'title' ? 1 : this.phase === 'grid' && this.craneFrom === 'handoff' && this.craneT >= 0 ? 1 - ioEase(Math.min(1, this.craneT / CRANE)) : 0) : 0;
    if (this.ho && !this.hoDone && (this.phase === 'race' || (this.phase === 'grid' && this.craneT >= CRANE))) this.hoDone = true;
    this.hoK = hoK;
    if (this.ho && (hoK > 0 || this.hoLookOn)) { this.applyHandoffLook(hoK); this.hoLookOn = hoK > 0; }
    S.uBarK.value = hoK * (this.hoLook().bars ?? HANDOFF.bars.on); S.uBarDim.value = this.hoLook().barDim ?? HANDOFF.bars.dim; S.uBarR.value = this.hoLook().radius ?? HANDOFF.bars.radius;
    if (hoK > 0) {   // the racer and the straight ahead of it (the render dims the bars along the pit straight)
      toThree(P.x, P.y, P.z, _hb); S.uBarP.value.set(_hb[0], _hb[1], _hb[2]);
      const q = surfaceFrame(this.T, station + (this.hoLook().ahead ?? HANDOFF.bars.ahead), 0).p;
      toThree(q[0], q[1], q[2], _hb); S.uBarQ.value.set(_hb[0], _hb[1], _hb[2]);
    }
    const tun = this.looks?.[this.lookId]?.tunnel ?? 1;   // a look's extra exposure under the roof (neon: its white tunnel)
    let target = this.o.exposure * (this.o.adapt === false ? 1 : Math.min(1, Math.max(0.4, Math.pow(1.8 * lumOpen / Math.max(1e-4, pr.lum), 0.25)))) * (1 - (1 - tun) * (pr.covered || 0));
    if (hoK > 0) target = target + (this.handoffExposure() - target) * hoK;   // the render's exposure at the hand-over
    this.exposure = this.exposure === undefined || snap || hoK > 0 ? target : this.exposure + (target - this.exposure) * (1 - Math.exp(-dt * 1.6));
    // effects
    const camVel = new THREE.Vector3(Math.cos(P.yaw) * speed, 0, -Math.sin(P.yaw) * speed);
    const amb = new THREE.Color(0.55, 0.6, 0.7).multiplyScalar(Math.min(4, pr.lum / lumOpen));
    const camFwd = cam.getWorldDirection(new THREE.Vector3());
    g.rain.update(this.clock, cam.position, camVel, amb, pr.covered, camFwd);
    g.spray.update(this.simTime(), amb);
    g.sparks.update(this.simTime());
    g.sky.position.copy(cam.position);
    const ride = st ? st.z - (st.surfZ ?? (st.z - TUNE.hover)) - TUNE.hover : 0;
    V.presence = o.freeze ? 1 : Math.min(1, V.presence + realDt / 1.4);
    V.draw({ time: this.simTime(), clock: this.clock, cam, camVel, fwd: camFwd, amb, covered: pr.covered, ride, ghost: ghostTrace, rain: 1 - hoK * (1 - HANDOFF.rain), lampK: 1 - hoK * (1 - (this.hoLook().lamps ?? 1)) });
    if (o.dbg === 'probebg' || o.dbg === 'probegeo') {
      const bg = o.dbg === 'probebg';
      g.track.root.visible = !bg; g.racer.hull.visible = false; g.sky.visible = !bg;
      g.scene.background = bg ? g.probes.target.texture : null;
      const pb = this.A.probes.probes.find((q) => Math.abs(q.station - station) < 30) || this.A.probes.probes[0];
      cam.position.set(...pb.position_threejs); cam.updateMatrixWorld();
    }
    if (o.dbg === 'nolm' && !this.nolmSet) { this.nolmSet = true; for (const m of g.track.mats.materials) if (m.lightMap) m.lightMapIntensity = 0; }
    if (o.dbg && o.dbg.startsWith('hide:')) for (const k of o.dbg.slice(5).split(',')) { const m = { rain: g.rain.mesh, spray: g.spray.mesh, sparks: g.sparks.mesh, plumes: g.plumes.group, racer: g.racer.hull }[k]; if (m) m.visible = false; }
    if (o.dbg === 'nofx' || o.dbg === 'nolm' || o.dbg === 'probebg' || o.dbg === 'probegeo') { g.rain.mesh.visible = g.spray.mesh.visible = g.sparks.mesh.visible = g.plumes.group.visible = false; }
    // road reflection plane: the surface 12 m ahead of the racer
    const rs = station + 12;
    const fr = surfaceFrame(this.T, rs, placed ? 0 : st.d * 0.5);
    const pp = toThree(fr.p[0], fr.p[1], fr.p[2]), pn = toThree(fr.up[0], fr.up[1], fr.up[2]);
    S.uPlaneP.value.set(pp[0], pp[1], pp[2]); S.uPlaneN.value.set(pn[0], pn[1], pn[2]);
    g.racer.ghost.visible = gh.visible;
    const T = this.o.gputime ? (this.timer ||= new GpuTimer(g.gl)) : null;
    T?.poll();
    T?.begin('reflection');
    const okRefl = g.refl.render(g.scene, cam, S.uPlaneP.value, S.uPlaneN.value);
    T?.end();
    S.uRefl.value = g.refl.target.texture; S.uReflBlur.value = g.refl.blurB.texture; S.uReflMatrix.value.copy(g.refl.matrix); S.uReflOn.value = okRefl ? 1 : 0;
    S.uTime.value = this.clock;
    S.uDbg.value = { valid: 1, probe: 2, planar: 3 }[o.dbg] || 0;
    // main pass
    const r = g.renderer;
    T?.begin('scene');
    r.setRenderTarget(g.post.hdr);
    r.clear();
    r.render(g.scene, cam);
    T?.end();
    // post: the composite, then the lens pass (vfx)
    const ndc = new THREE.Vector3(...toThree(P.x + Math.cos(P.yaw) * 60, P.y + Math.sin(P.yaw) * 60, P.z + 1)).project(cam);
    this.flash = Math.max(0, (this.flash || 0) - dt * 4);
    this.evLift = (this.evLift || 0) * Math.exp(-realDt / 0.1);
    if (!placed && this.pawn.frame.wallHit && !V.flags.contact) this.flash = Math.min(0.6, Math.abs(this.pawn.frame.hitSide) * 0.6);   // r04 only: the new contact group lights the contact, not the screen
    T?.begin('post');
    const chaseCam = o.cam === 'chase' && (this.phase === 'race' || this.phase === 'grid' || this.phase === 'finish' || this.phase === 'replay');
    // the speed blur and the lamp streaks belong to the chase view: they fade out as the finish camera swings round and
    // in as the crane lands (a side-on or TV view at 300 km/h would smear about a point it is not looking at)
    const chaseK = !chaseCam ? 0 : this.phase === 'finish' ? 1 - smooth(0, FINISH_CAM * 0.5, this.finishT)
      : this.phase === 'grid' && this.craneT >= 0 && this.craneT < CRANE ? smooth(CRANE * 0.6, CRANE, this.craneT) : 1;
    V.finish(g.post, {
      debugTex: o.dbg === 'refl' ? g.refl.target.texture : null,
      exposure: this.exposure * Math.pow(2, 0.3 * (this.evLift || 0)), near: cam.near, far: cam.far, time: this.clock, linear: o.linear,   // the line: +0.3 EV for a frame, gone in 300 ms
      blur: V.blur(speed, g.q.blur && chaseCam) * chaseK,
      center: new THREE.Vector2(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5),
      bloom: o.bloom ?? 0.7, threshold: o.threshold ?? 2.0, contrast: o.contrast ?? 1.2, pivot: o.pivot ?? 0.606,   // fitted to the reference frames
      wb: hoK > 0 && this.ho.grade?.wb_gain ? this.ho.grade.wb_gain.map((g) => 1 + (g - 1) * this.hoLook().wb * hoK) : null,
      handoff: hoK > 0 ? { k: hoK, sat: this.hoLook().sat, contrast: this.hoLook().contrast, tone: this.hoLook().tone } : null,
      flash: this.flash * 0.04,
    }, { clock: this.clock, cam, rainOn: (!pr.covered || pr.covered < 0.5) && hoK < 0.999, lensK: 1 - hoK, covered: pr.covered || 0, chase: chaseK });
    T?.end();
    // the page's still is the first thing drawn; after a short hold the live frame (the same view) takes over from it
    if (this.stillTex) {
      this.stillT += this.frames > 0 ? realDt : 0;
      const k = 1 - ioEase(Math.min(1, Math.max(0, (this.stillT - STILL.hold) / STILL.blend)));
      if (k > 0) g.post.drawStill(this.stillTex, k);
      else { this.stillTex.dispose(); this.stillTex = null; }
    }
    this.frames++;
    // state for the page and the HUD
    const s = this.state;
    s.phase = this.phase; s.speed = speed; s.kmh = speed * 3.6; s.station = station; s.progress = station / this.lapLen;
    if (st) {
      s.lap = this.trial.lap + 1; s.lapTime = this.phase === 'race' || this.phase === 'attract' || this.phase === 'finish' ? st.lapTime : 0; s.best = this.trial.best; s.last = this.trial.last;
      const db = this.director.deltaBest;
      s.delta = this.phase === 'race' && st.lapTime > 0.5 ? (db ?? this.trial.delta) : null; s.vs = db !== null ? 'best' : 'ref';
      s.autopilot = this.pawn.autopilot; s.splits = this.trial.splits;
      s.bestSplits = this.trial.bestSplits; s.wall = this.wall;
      const into = Math.max(0, st.progress - this.trial.lap * this.lapLen), third = this.lapLen / 3;
      s.sector = Math.min(2, Math.floor(into / third)); s.sectorP = (into - s.sector * third) / third;
    }
    if (!st) { s.lapTime = this.replayT; s.lap = 1; s.delta = null; s.splits = null; }
    s.laps = this.director.laps;
    s.ghostProgress = gh.visible ? (this.stationOfPose(this.ghostPose) / this.lapLen) : null;
    s.exposure = this.exposure; s.paused = this.paused;
    s.spool = V.racer.spool; s.burst = V.racer.burst;
    s.menu = this.container.dataset.menu || '';
    this.hud.update(s, realDt);
    const th = V.thr || {};
    this.sound.update?.({ speed, spool: V.racer.spool, burst: V.racer.burst, lift: V.racer.lift, brake: this.brakeInput(), drift: placed ? 0 : this.pawn.lastInput.drift, wall: Math.abs(this.wall), covered: pr.covered, scale: this.director.scale, dt: realDt });
    void th;
    this.emit();
  }
  // the four fixtures that light the hull most right now (power / (d^2 + 4), spot cones), into the racer's uniforms
  racerLights(p) {
    const F = this.A.fixtures.fixtures, S = this.gfx.S, best = [];
    for (const f of F) {
      const dx = f[3] - p.x, dy = f[4] - p.y, dz = f[5] - p.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 160 * 160) continue;
      let cone = 1;
      if (f[2] > 0) { const d = Math.sqrt(d2), c = -(dx * f[6] + dy * f[7] + dz * f[8]) / d, c0 = Math.cos(f[2] * Math.PI / 180); cone = Math.min(1, Math.max(0, (c - c0) / (1 - c0) * 3)); }
      else if (dy < 0) cone = 0;   // bars face down
      const w = cone * f[1] / (d2 + 4);
      if (w > 0.02) best.push([w, f, cone]);
    }
    best.sort((a, b) => b[0] - a[0]);
    for (let k = 0; k < 4; k++) {
      const e = best[k];
      if (!e) { S.uLC.value[k].set(0, 0, 0); continue; }
      const f = e[1], fade = best[4] ? Math.min(1, (e[0] - best[4][0]) / Math.max(1e-3, best[4][0] * 0.5)) : 1;   // no pop when a fifth overtakes
      S.uLP.value[k].set(f[3], f[4], f[5]);
      S.uLC.value[k].set(f[9], f[10], f[11]).multiplyScalar(f[1] * e[2] * fade * (this.o.racerLights ?? 1.1));
    }
  }
  stationOfPose(p) { const q = this.T; let best = Infinity, bi = 0; const i0 = Math.round((this.state.station || 0) / q.step); for (let j = -60; j <= 60; j++) { const k = ((i0 + j) % q.count + q.count) % q.count, dx = p.x - q.x[k], dy = p.y - q.y[k], d = dx * dx + dy * dy; if (d < best) { best = d; bi = k; } } return bi * q.step; }
  simTime() { return this.phase === 'replay' || this.phase === 'playback' ? this.replayT : this.pawn.now.time; }

  emit() { this.o.onState?.(this.state); }

  // ------------------------------------------------------------------------------------------------ frozen frames
  // deterministic: the same URL and t give the same frame. Replay/placed: the reference lap at t, the 2 s before it
  // stepped at 60 Hz to settle the camera and fill the effect history. Sim (auto, attract): run the sim from the grid.
  // input: { keys: [...] } held throughout, or { script: [[t, [keys]], ...] } (the keys of the last entry at or before t)
  renderAt(t, input = null) {
    this.clock = 0;
    this.vfx.reset(); this.vfx.presence = 1;
    if (this.phase === 'replay') {
      const t1 = this.o.s !== null ? refTimeAt(this.refs.flying, Number(this.o.s)) : t;
      const from = Math.max(0, t1 - 2);
      this.gfx.history.clear(); this.gfx.sparks.clear(); this.chase.reset();
      for (let k = 0, n = Math.round((t1 - from) * 60); k <= n; k++) {
        const tk = from + k / 60;
        this.posePlaced(tk);
        this.clock = tk;
        this.replayT = tk;
        this.pushHistoryPose(tk);
        this.vfx.frame(1 / 60, { speed: this.pose.speed || 0, throttle: this.pose.throttle ?? 1, brake: this.pose.brake || 0, pose: this.pose, hit: 0, covered: 0 });
        if (k < n) this.chase.update(this.pose, 0, 1 / 60, false, { accel: this.vfx.accel, yawRate: 0 });
      }
      this.replayT = t1; this.clock = t1;
      this.posePlaced(t1);
      this.exposure = undefined; this.thrustSm = undefined;
      this.frozenHud();
      this.draw(1 / 60, false);
      return;
    }
    // sim from the grid at 60 Hz frames
    this.pawn = new Pawn(this.T, { attract: this.o.attract || this.o.auto });
    this.pawn.onStep = (p, In) => this.afterStep(p, In);
    this.trial.reset(); this.hud.resetTrial(); this.chase.reset(); this.gfx.history.clear(); this.gfx.sparks.clear(); this.flash = 0;
    if (this.phase === 'grid' || this.phase === 'race' || this.phase === 'title' || this.o.trial) { this.phase = 'race'; this.director.grid(); this.director.go('race'); this.director.drain(); }
    const n = Math.round(t * 60);
    const keysAt = (tt) => { if (!input) return []; if (input.keys) return input.keys; let k = []; for (const [t0, ks] of input.script || []) if (t0 <= tt) k = ks; return k; };
    if (n === 0) lerpPose(this.pawn.prev, this.pawn.now, 0, this.pose);   // t = 0: the grid, not the last drawn pose
    for (let k = 0; k < n; k++) {
      this.human = input ? readHuman(new Set(keysAt(k / 60)), null, null, false) : emptyHuman();
      this.update(1 / 60);
      const P = this.pose;
      if (k < n - 1) this.chase.update(P, this.wall, 1 / 60, false, { accel: this.vfx.accel, yawRate: this.pawn.now.yawRate, kick: this.vfx.kickCam });
    }
    this.exposure = undefined; this.thrustSm = undefined;
    this.frozenHud();
    this.draw(1 / 60, false);
  }
  // a frozen frame shows the race HUD at rest (every entrance finished)
  frozenHud() { if (this.hud.cur.phase !== 'race') this.hud.phase('race'); this.hud.tick(5); this.hud.snapNext = true; }
  pushHistoryPose(t) {
    const P = this.pose, c = Math.cos(P.yaw), s = Math.sin(P.yaw);
    const rear = toThree(P.x - c * 2.6, P.y - s * 2.6, P.z - TUNE.hover);
    const prev = this._lastPose;
    const v = prev ? new THREE.Vector3((P.x - prev.x) * 60, 0, -(P.y - prev.y) * 60) : new THREE.Vector3(c * P.speed, 0, -s * P.speed);
    this._lastPose = { x: P.x, y: P.y };
    this.gfx.history.push(t, new THREE.Vector3(rear[0], rear[1], rear[2]), v, smooth(8, 70, P.speed) * this.wetAt(P.s));
    const st = { ...P, vx: v.x, vy: -v.z, vz: 0, i: Math.round(P.s / this.T.step) % this.T.count };
    this.vfx.simTick(st, t, this.wetAt(P.s));
  }

  // ------------------------------------------------------------------------------------------------ sizing
  resize() {
    if (!this.gfx?.post) return;
    const w = Math.max(2, this.container.clientWidth), h = Math.max(2, this.container.clientHeight);
    const dev = this.o.dpr ? Number(this.o.dpr) : Math.min(window.devicePixelRatio || 1, 2);
    const cap = Math.sqrt(this.gfx.q.maxPixels / (w * h));
    this.dprMax = this.o.dpr ? dev : Math.min(dev, cap);   // an explicit dpr (captures) is taken as is
    if (this.dprScale === undefined) this.dprScale = 1;
    this.gfx.setSize(w, h, this.dprMax * (this.o.freeze ? 1 : this.dprScale));
    this.hud.resize(w, h);
    if (this.o.freeze && this.ready) this.renderAt(Number(this.o.t) || 0);
  }
  // dynamic resolution: if frames run long for 2 s, render fewer pixels (down to 60 %); back up when there is headroom
  adaptResolution(dt) {
    if (this.o.freeze || this.o.dpr || this.o.film) return;
    this.adaptT = (this.adaptT || 0) + dt;
    if (this.adaptT < 2) return;
    this.adaptT = 0;
    const d = this.perf.dt.slice(-90).sort((a, b) => a - b), med = d[d.length >> 1] || 16;
    let s = this.dprScale;
    if (med > 19 && s > 0.6) s = Math.max(0.6, s - 0.1);
    else if (med < 15 && s < 1) s = Math.min(1, s + 0.05);
    if (s !== this.dprScale) { this.dprScale = s; this.resize(); }
  }

  async restoreContext() {
    // three.js restores its own state (it listened first) and re-uploads geometry and textures from memory on the next
    // draw; only the probes' PMREM targets need their data again (the decoded probes were freed after the first build)
    try {
      const data = await loadProbeData(this.looks[this.lookId].base, this.A.probes, this.abort.signal, this.o.ver);
      this.gfx.probes.rebuild(data);
      this.contextLost = false;
      this.restored = (this.restored || 0) + 1;
      if (this.o.freeze) this.renderAt(Number(this.o.t) || 0);
    } catch (e) { this.errors.push(String(e)); this.hud.toast({ k: 'Graphics context lost. Reload the page to drive on', hold: 30 }); }
  }

}
