// The drive's gameplay effects, one rig over the shared renderer (added to its scene by the drive only, so the page's
// circuit views that share gfx/renderer.js stay as they were). Everything is driven by the sim's state:
//   simTick(st)   at the sim's 60 Hz effect cadence (every second 120 Hz step, and the replay's 60 Hz poses): emissions
//   frame(dt, s)  every drawn frame and every step of a frozen re-run: the integrated states (spool, heat, springs,
//                 lens wetness, hit pulse)
//   draw(c)       uniforms before the scene pass;  finish(post, p)  the composite and the lens pass
// Groups, each behind a flag (off = the r04 behaviour, for before/after frames and the cost table):
//   thrusters  cores, halos, jets, nozzle and heat-metal glow, the road's thruster light (r04: the plume cones)
//   pads       pad light from ride height, downwash spray and ripples under the pads at low speed
//   spray      rooster tail and side mist from speed and standing water (r04: the path-history spray)
//   rain       lamp-lit rain with a near layer (r04: ambient-lit streaks)
//   contact    sparks with a bounce, scrape marks of light, hull flash (r04: sparks without bounce)
//   lens       heat haze, drops on the lens, lamp streaks at speed, hit pull, speed vignette (one extra pass)
//   speed      radial blur from 30 m/s and with the launch (r04: from 55 m/s)
//   racer      secondary hull motion, tail-lamp flare, head lamps
//   ghost      the reference lap as a light trace (r04: a bright additive silhouette)
import * as THREE from 'three';
import { Burst } from './particles.js';
import { LitRain } from './rain.js';
import { RacerFx } from './racer.js';
import { ScrapeMarks, Ripples } from './marks.js';
import { Lens } from './lens.js';
import { GhostTrace } from './ghost.js';
import { toThree, surfacePoint } from '../../core/frame.js';
import { TUNE } from '../../core/loop.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const GROUPS = ['thrusters', 'pads', 'spray', 'rain', 'contact', 'lens', 'speed', 'racer', 'ghost'];
export const VFX_QUALITY = {
  high: { flags: Object.fromEntries(GROUPS.map((g) => [g, true])), rain: 14000, near: 420, mistPer: 10, sidePer: 7, kickPer: 6, sparkPer: 2 },
  low: { flags: { ...Object.fromEntries(GROUPS.map((g) => [g, true])), lens: false }, rain: 6000, near: 160, mistPer: 6, sidePer: 4, kickPer: 4, sparkPer: 2 },
};

export class Vfx {
  constructor(gfx, A, { quality = 'high', palette = null, presence = 1 } = {}) {
    this.g = gfx; this.A = A; this.T = A.track;
    const Q = this.Q = VFX_QUALITY[quality] || VFX_QUALITY.high;
    this.flags = { ...Q.flags }; this.lowFx = quality === 'low';
    this.presence = presence;
    const S = gfx.S;
    this.amb = new THREE.Color(0.05, 0.045, 0.04);
    this.tailP = new THREE.Vector3(0, -1e4, 0); this.tailC = new THREE.Vector3();
    const mistU = () => ({ uLP: S.uLP, uLC: S.uLC, uAmb: { value: this.amb }, uThrCol: S.uThrCol, uThr: { value: 0 }, uTailP: { value: this.tailP }, uTailC: { value: this.tailC }, uTP: S.uTP, uTC: S.uTC });
    this.sparks = new Burst('spark', { events: 80, per: Q.sparkPer, order: 9 });
    // mist gain: the lamps' light per particle is the hull's (uLC / d^2), a share of it scattered by a thin cloud
    this.rooster = new Burst('mist', { events: 128, per: Q.mistPer, uniforms: mistU(), order: 7, gain: 0.45 });   // two sheets: an event per pod each tick
    this.side = new Burst('mist', { events: 144, per: Q.sidePer, uniforms: mistU(), order: 7, gain: 0.018 });
    this.kick = new Burst('mist', { events: 120, per: Q.kickPer, uniforms: mistU(), order: 7, gain: 0.012 });
    this.scrape = new ScrapeMarks();
    this.ripples = new Ripples();
    this.rain = new LitRain(A.fixtures?.fixtures ?? [], { count: Q.rain, near: Q.near });
    this.racer = new RacerFx(gfx.racer, A.racerInfo, S, { palette });
    this.ghost = new GhostTrace(A.racerInfo);
    this.lens = gfx.q.samples > 0 || quality === 'high' ? new Lens(gfx.renderer) : null;
    for (const m of [this.sparks.mesh, this.rooster.mesh, this.side.mesh, this.kick.mesh, this.scrape.mesh, this.ripples.mesh, ...this.rain.meshes, this.ghost.mesh]) gfx.scene.add(m);
    gfx.scene.add(this.racer.jets);
    this.mistLight = [this.rooster, this.side, this.kick];
    // the contact light: one soft warm point where the hull meets the wall; rises in 4 frames, holds 3, gone by frame 17
    // (references: a local light at the contact, never a screen flash)
    const cg = new THREE.PlaneGeometry(2, 2);
    this.contactMat = new THREE.ShaderMaterial({
      uniforms: { uP: { value: new THREE.Vector3(0, -1e4, 0) }, uI: { value: 0 }, uR: { value: 1.0 }, uCol: { value: new THREE.Color(1.0, 0.55, 0.2) } },
      vertexShader: `uniform vec3 uP; uniform float uR; varying vec2 vQ;
        void main() { vQ = position.xy; vec3 c = uP + normalize( cameraPosition - uP ) * uR * 1.1; vec4 mv = viewMatrix * vec4( c, 1.0 ); mv.xy += position.xy * uR; gl_Position = projectionMatrix * mv; }`,   // a radius toward the camera: in front of the wall's plane, so the wall does not cut it
      fragmentShader: `uniform float uI; uniform vec3 uCol; varying vec2 vQ;
        void main() { float r2 = dot( vQ, vQ ); float m = ( exp( -r2 * 22.0 ) + 0.3 * exp( -r2 * 5.0 ) + 0.08 * exp( -r2 * 1.6 ) ) * ( 1.0 - smoothstep( 0.8, 1.0, r2 ) ); gl_FragColor = vec4( uCol * m * uI, 1.0 ); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.contactGlow = new THREE.Mesh(cg, this.contactMat); this.contactGlow.frustumCulled = false; this.contactGlow.renderOrder = 9;
    gfx.scene.add(this.contactGlow);
    this.contactT = -1e6; this.contactK = 0; this.contactP = new THREE.Vector3();
    this._v = new THREE.Vector3(); this._p = new THREE.Vector3(); this._n = new THREE.Vector3(); this._a = new THREE.Vector3(); this._w = [0, 0, 0];
    this.reset();
  }

  reset() {
    for (const b of [this.sparks, this.rooster, this.side, this.kick]) b.clear();
    this.scrape.clear(); this.ripples.clear();
    this.racer.reset();
    this.tick = 0; this.lensWet = 1; this.hitPulse = 0; this.kickCam = 0; this.speedSm = 0; this.accel = 0; this.prevSpeed = null;
    this.contactT = -1e6; this.contactK = 0;
  }

  // ---------------------------------------------------------------------------------------------- 60 Hz emissions
  // st: { x, y, z, yaw, vx, vy, vz, speed, wall, s, i } (sim frame); t: sim seconds; wet 0..1 (standing water)
  simTick(st, t, wet) {
    const F = this.flags, pr = this.presence, T = this.T;
    this.tick++;
    const c = Math.cos(st.yaw), s = Math.sin(st.yaw), w = this._w;
    const at = (f, l, u, out) => { toThree(st.x + c * f - s * l, st.y + s * f + c * l, st.z + u, w); return out.set(w[0], w[1], w[2]); };
    const vel = this._v.set(st.vx, st.vz || 0, -st.vy);
    const sp = st.speed;
    // spray: rooster tail and side mist
    if (F.spray && wet > 0.01) {
      const k = wet * smooth(8, 70, sp) * pr;
      if (k > 0.01) for (const sg of [1, -1]) this.rooster.emit(t, at(-2.6, sg * 1.05, -0.38, this._p), vel, k, [0, sg, 0, 0]);
      const ks = wet * smooth(22, 95, sp) * pr;
      if (ks > 0.01) for (const sg of [1, -1]) this.side.emit(t, at(-1.6, sg * 1.15, -0.38, this._p), vel, ks, [1, sg, 0, 0]);
    }
    // pads: downwash at low speed, ripples on the water
    if (F.pads && wet > 0.01) {
      // the closer the pads ride to the water, the more they push up (the sim's hover spring: ride above 0.42 m)
      const ride = st.surfZ !== undefined ? st.z - st.surfZ - TUNE.hover : 0;
      const k = wet * (1 - smooth(4, 26, sp)) * pr * Math.min(1.5, Math.max(0.2, 1 - ride * 4));
      if (k > 0.01) {
        const pads = [[0.95, 1], [0.95, -1], [-1.85, 1], [-1.85, -1]];
        for (const [f, l] of pads) this.kick.emit(t, at(f, l, -0.38, this._p), vel, k * 0.8, [2, 0, c, -s]);
        if ((this.tick & 3) === 0) {
          const [f, l] = pads[(this.tick >> 2) & 3];
          this.ripples.add(t, at(f, l, -0.41, this._p), this._n.set(0, 1, 0), k, 0.75 + 0.3 * ((this.tick >> 4) & 1), 0.75);
        }
      }
    }
    // contact: sparks and the scrape mark on the wall face
    if (F.contact && st.wall) {
      const side = Math.sign(st.wall), k = Math.min(1, Math.abs(st.wall) * 1.2) * pr;
      const p = at(-0.6, side * 1.3, -0.12, this._p);
      const n = this._n.set(s * side, 0, c * side);   // into the track: -left * side (left in three = (-sin, 0, -cos))
      // sparks: 2 every fifth 60 Hz tick = 24 per second of contact (the references: 15-30), and the contact light
      if (this.tick % 5 === 0) { this.sparks.emit(t, p, vel, k, [n.x, n.y, n.z, w[1] - 0.3]); this.contactAt(t, p, 0.5 + 0.5 * k); }
      const half = T.width / 2, q = surfacePoint(T, st.s, side * (half - 0.04), 0.42);
      toThree(q[0], q[1], q[2], w);
      const i = st.i ?? 0, al = this._a.set(T.tx[i], 0, -T.ty[i]).normalize();
      this.scrape.add(t, this._p.set(w[0], w[1], w[2]), al, sp / 60 * 1.15 + 0.25, n, 0.2 + 0.1 * k, k);
    }
  }

  contactAt(t, p, k) { if (t - this.contactT > 0.1 || k > this.contactK) { this.contactT = t; this.contactK = k; this.contactP.copy(p); } }

  // ---------------------------------------------------------------------------------------------- per frame
  // s: { speed, throttle, brake, pose, hit (0..1 this frame), launch, covered, phase }
  frame(dt, s) {
    const F = this.flags;
    if (this.prevSpeed === null) this.prevSpeed = s.speed;
    const a = dt > 0 ? (s.speed - this.prevSpeed) / dt : 0; this.prevSpeed = s.speed;
    this.accel += (a - this.accel) * (1 - Math.exp(-dt * 6));
    this.speedSm += (s.speed - this.speedSm) * (1 - Math.exp(-dt * 5));
    if (s.launch) { this.racer.kick(); this.kickCam = 1; }
    this.kickCam = Math.max(0, this.kickCam - dt * 1.5);
    if (s.hit > 0) { this.hitPulse = Math.max(this.hitPulse, Math.min(1, 0.3 + s.hit)); if (!F.contact) this.racer.hit(s.hit); }   // (r04 only: the hull flash)
    this.hitPulse = Math.max(0, this.hitPulse - dt * 3.2);
    this.racer.step(dt, { throttle: s.throttle, brake: s.brake, speed: s.speed, pose: s.pose, enabled: F.racer, presence: this.presence });
    // the lens wets in the open and dries under the roof
    const target = s.covered > 0.5 ? 0 : 1;
    this.lensWet += (target - this.lensWet) * (1 - Math.exp(-dt * (target > this.lensWet ? 0.35 : 0.5)));
  }

  // ---------------------------------------------------------------------------------------------- uniforms
  // c: { time (sim), clock, cam, camVel, fwd, amb (THREE.Color), covered, ghost: { table, t, I } | null }
  draw(c) {
    const g = this.g, F = this.flags, pr = this.presence;
    // the r04 effects stand in for a group that is off
    // the menu's Effects: Low drops the lens pass (flag), the near rain, the side mist and the ripples on top of the
    // smaller counts a low-quality mount already has
    g.rain.mesh.visible = !F.rain; this.rain.visible = F.rain; if (this.rain.near) this.rain.near.visible = F.rain && !this.lowFx;
    g.spray.mesh.visible = !F.spray; this.rooster.mesh.visible = F.spray; this.side.mesh.visible = F.spray && !this.lowFx;
    g.sparks.mesh.visible = !F.contact; this.sparks.mesh.visible = this.scrape.mesh.visible = F.contact;
    g.plumes.group.visible = !F.thrusters; this.racer.jets.visible = F.thrusters;
    this.kick.mesh.visible = F.pads; this.ripples.mesh.visible = F.pads && !this.lowFx;
    for (const b of [this.sparks, this.rooster, this.side, this.kick]) b.update(c.time);
    this.scrape.update(c.time); this.ripples.update(c.time);
    // the contact light's envelope from the last contact (sim time): up 4 frames, hold 3, out by frame 17
    const ca = c.time - this.contactT, env = ca < 0 ? 0 : ca < 0.067 ? ca / 0.067 : ca < 0.117 ? 1 : Math.max(0, 1 - (ca - 0.117) / 0.166);
    this.contactGlow.visible = F.contact && env > 0.002;
    this.contactMat.uniforms.uP.value.copy(this.contactP); this.contactMat.uniforms.uI.value = 9.0 * this.contactK * env * pr;
    // the same envelope lights the hull's side and the spray near the contact
    g.S.uKP.value.copy(this.contactP); g.S.uKC.value.set(1.0, 0.5, 0.16).multiplyScalar(F.contact ? 26 * this.contactK * env * pr : 0);
    if (c.amb) this.amb.copy(c.amb).multiplyScalar(0.08);
    const r = this.racer.draw(c.clock, { thrusters: F.thrusters, lamps: F.racer, lampK: c.lampK ?? 1 });
    this.thr = r;
    // the tail lamps light the spray behind the hull (red; under braking much more)
    this.tailP.copy(this.racer.rearMid).applyMatrix4(this.racer.racer.model.matrixWorld);
    const tc = this.racer.tailCol, tk = F.racer ? (0.6 + 5 * this.racer.brake) * this.presence : 0;
    this.tailC.set(tc.r * tk, tc.g * tk, tc.b * tk);
    for (const b of this.mistLight) b.mat.uniforms.uThr.value = r.I * 0.25;
    if (!F.thrusters) g.S.uThrI.value = (0.35 + 1.4 * r.spool) * pr;
    // pads: brighter the closer the hull rides to the surface (the sim's hover spring), dimmer when it lifts
    const ride = c.ride ?? 0;   // m above the hover height (+ up)
    g.S.uPadI.value = F.pads ? 0.55 * pr * Math.min(1.8, Math.max(0.25, 1 - ride * 2.4)) * (0.85 + 0.3 * this.racer.spool) : 0.55;
    const pad = this.racer.mats.emit_pad;
    if (pad?.userData.base) pad.color.copy(pad.userData.base).multiplyScalar(F.pads ? Math.min(1.6, Math.max(0.4, 1 - ride * 2)) * (0.7 + 0.5 * this.racer.spool) : 1);
    if (F.rain) this.rain.update(c.clock, c.cam, c.camVel, c.fwd, { dry: c.covered, amb: this.amb, amount: c.rain ?? 1 });
    if (c.ghost && F.ghost) this.ghost.update(c.ghost.table, c.ghost.t, c.ghost.I); else this.ghost.mesh.visible = false;
  }

  // the active look's effect colours and the livery (game/looks.js): thrusters, pads, ghost trace, lens tint, paint
  setStyle(fx, livery, animate = false) {
    this.fx = fx;
    this.racer.setStyle(fx, livery, animate);
    const G = this.ghost.mat.uniforms; G.uHead.value.setRGB(...fx.ghostHead); G.uTail.value.setRGB(...fx.ghostTail);
    if (this.lens) this.lens.mat.uniforms.uTint.value.setRGB(...fx.lens);
    this.ripples.mat.uniforms.uLight.value.setRGB(...fx.ripple);
    this.g.S.uPadCol.value.setRGB(...fx.pad);
    this.g.S.uThrCol.value.copy(this.racer.warm).lerp(this.racer.hot, 0.55);   // pale warm on the road (an orange patch read as paint)
  }

  // speed blur for the composite (radial, the racer excluded by depth)
  blur(speed, quality) {
    if (!quality) return 0;
    if (!this.flags.speed) return smooth(55, 118, speed) * 0.9;
    return Math.min(1.0, smooth(38, 118, speed) * 0.62 + 0.35 * this.kickCam * this.kickCam);   // bright lamps smear into clouds above ~0.7
  }

  // the composite, then the lens pass (or the composite straight to the screen)
  finish(post, p, c) {
    const F = this.flags, L = this.lens;
    const useLens = L && (F.lens || F.speed);
    if (!useLens) { post.finish(p); return; }
    L.setSize(post.w, post.h);
    post.finish({ ...p, target: L.target });
    const cam = c.cam, heat = [];
    if (F.lens && F.thrusters && this.thr) {
      const vh = 2 * Math.tan(cam.fov * Math.PI / 360);
      for (let k = 0; k < 2; k++) {
        const w = this.racer.nozzleWorld(k, this._p), dist = w.distanceTo(cam.position);
        w.project(cam);
        const on = w.z < 1 && dist > 0.5;
        heat.push(new THREE.Vector4(w.x * 0.5 + 0.5, w.y * 0.5 + 0.5, on ? (0.35 + 0.9 * this.thr.heat * this.racer.spool + 0.8 * this.thr.burst) * this.presence : 0, 0.55 / (dist * vh)));
      }
    }
    const sh = Math.min(1, this.speedSm / TUNE.vMax);
    L.render(post.bloom[1]?.texture ?? null, {
      time: c.clock, drops: F.lens ? this.lensWet * this.presence * (c.rainOn ? 1 : 0) * (c.lensK ?? 1) : 0, speed: sh,
      streak: F.speed ? (smooth(0.42, 1.0, sh) * 0.85 + 0.35 * this.kickCam) * (1 - 0.6 * (c.covered || 0)) * (c.chase ?? 1) : 0,   // under a roof the strip lights are overhead and close: less smear hit: F.lens ? this.hitPulse * this.hitPulse : 0,
      vignette: F.lens ? 0.1 * sh : 0, center: p.center, heat,
    });
  }

  dispose() {
    for (const x of [this.sparks, this.rooster, this.side, this.kick, this.scrape, this.ripples, this.rain, this.racer, this.ghost]) x.dispose();
    this.contactGlow.geometry.dispose(); this.contactMat.dispose(); this.contactGlow.parent?.remove(this.contactGlow);
    for (const m of [this.sparks.mesh, this.rooster.mesh, this.side.mesh, this.kick.mesh, this.scrape.mesh, this.ripples.mesh, ...this.rain.meshes, this.ghost.mesh, this.racer.jets]) m.parent?.remove(m);
    this.lens?.dispose();
  }
}
