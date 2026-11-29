// Cameras. The chase camera is RacerPawn::UpdateCamera in metres and radians: 6.8 m behind (+1.8 m at top speed),
// 2.1 m above the racer, aiming 14 m ahead along its heading and 0.6 m up; heading follows at 4/s, height at 6/s,
// 30 % of the hull's roll at 4/s; horizontal FOV 68 -> 92 deg with speed at 3/s. Exponential following, so the feel is
// frame-rate independent. On top of the game's camera (each term is exactly zero for a racer at rest, so the page's
// last frame on the grid stays the drive's first):
//   look into the corner  the aim leads toward the lateral acceleration (yaw rate x speed), the eye swings out a little
//   acceleration          the camera drops back and the FOV opens with thrust, closes in under braking (damped)
//   shake                 a wall hit kicks once (decays in about 150 ms), a rumble on speed squared from 100 km/h,
//                         a faint floor while scraping (reference spec 4.1)
// Inspection presets (cam=close|front|side|top|road|tunnel|proof) are placed relative to the racer, snapped. Cinematic
// cameras (crane-in, finish, orbit, TV replay) are in CineCam below.
import * as THREE from 'three';
import { toThree, surfacePoint } from '../core/frame.js';
import { TUNE, stationOf } from '../core/loop.js';

// Framing (reference spec 4.1 and its checklist): the racer 0.13-0.15 W wide at cruise, its lower edge at 0.78-0.82 H,
// the horizon at 0.41-0.45 H; vertical FOV 58 deg at rest to 66 deg at 390 km/h on speed squared (horizontal 89 -> 98
// at 16:9). That is a higher and longer chase than the first tuning (6.8 m behind, 2.1 m up, 68 -> 92 deg horizontal):
// 12.6 m behind the hull's centre, 3.8 m above it, aiming 34 m ahead. The first tuning stays in GAME_CAM.
export const GAME_CAM = { distance: 6.8, distanceAtSpeed: 1.8, height: 2.1, lookAhead: 14, lookHeight: 0.6, fovMin: 68, fovMax: 92 };
export const CAM = {
  distance: 12.6, distanceAtSpeed: 0.2, height: 3.8, lookAhead: 34, lookHeight: 0.6,
  yawRate: 7, heightRate: 6, rollShare: 0.3, rollRate: 4, fovMin: 89.1, fovMax: 98.1, fovRate: 3, fovTop: 108,
  // added
  lookLat: 0.035, lookLatMax: 1.6, lookRate: 2.6, eyeSwing: 0.3,
  accelRate: 3.2, fovAccel: 0.16, fovAccelMax: 5.5, pullAccel: 0.028, pullMin: -0.45, pullMax: 0.75,
  // shake (reference spec 4.1, the premium sims' 0.5-0.9 px RMS at 1080p): a rumble of about 0.8 px RMS at top speed,
  // 5-8 Hz, on speed squared from 100 km/h; a wall hit = one kick of about 8 px decaying in 150 ms; a faint floor while
  // scraping. The HUD never shakes.
  trauma: { decay: 1.6, pitchDeg: 0.45, yawDeg: 0.3, rollDeg: 0.2, freq: 22, tau: 0.05, scrape: 0.08, scrapeFreq: 7 },
  rumbleDeg: 0.11, rumbleFreq: 6.5, rumbleFrom: 27.8,
  // a launch or boost: +6 deg horizontal (about +4 vertical), 120 ms attack, 0.8 s release
  boostFov: 5.5, boostAttack: 0.04, boostRelease: 0.8,
};
const DEG = Math.PI / 180;
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const vfovOf = (hfovDeg, aspect) => 2 * Math.atan(Math.tan(hfovDeg * DEG / 2) / aspect) / DEG;

// smooth 1D value noise, -1..1 (deterministic: a function of t and a seed)
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
export function noise1(t, seed = 0) { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return hash(i + seed * 57.3) * (1 - u) + hash(i + 1 + seed * 57.3) * u; }

export class ChaseRig {
  constructor() { this.ready = false; this.shakeTime = 0; this.wallShake = 0; this.kick = 0; this.trauma = 0; this.reduced = false; }

  reset() { this.ready = false; this.shakeTime = 0; this.wallShake = 0; this.trauma = 0; this.kick = 0; this.kin = 0; this.boostHold = 0; }   // frozen frames must not depend on earlier ones

  // a hit (0..1): trauma adds, capped at 1
  hit(k) { this.trauma = Math.max(this.trauma, Math.min(1, k)); this.kickPhase = this.shakeTime; }

  // pose: drawn racer {x,y,z,yaw,pitch,roll,speed} in the sim frame; wall: |contact| this frame; dt: frame seconds;
  // ext (optional): { accel m/s^2 along the nose, yawRate rad/s, kick 0..1 (a launch: FOV punch) }
  update(pose, wall, dt, snap = false, ext = null) {
    const speedShare = Math.min(1, Math.max(0, pose.speed / TUNE.vMax));
    const accel = ext?.accel || 0, yawRate = ext?.yawRate || 0;
    if (!this.ready || snap) {
      this.yaw = pose.yaw; this.z = pose.z; this.roll = pose.roll * CAM.rollShare;
      const vf0 = Math.min(1, pose.speed / CAM.fovTop);
      this.fov = snap ? CAM.fovMin + (CAM.fovMax - CAM.fovMin) * vf0 * vf0 : CAM.fovMin;
      this.lat = snap ? clamp(yawRate * pose.speed * CAM.lookLat, -CAM.lookLatMax, CAM.lookLatMax) : 0;
      this.acc = snap ? accel : 0;
      this.ready = true;
    }
    const follow = (v, target, rate) => v + (target - v) * (1 - Math.exp(-rate * dt));
    this.yaw = follow(this.yaw, pose.yaw, CAM.yawRate);
    this.z = follow(this.z, pose.z, CAM.heightRate);
    this.roll = follow(this.roll, pose.roll * CAM.rollShare, CAM.rollRate);
    this.lat = follow(this.lat, clamp(yawRate * pose.speed * CAM.lookLat, -CAM.lookLatMax, CAM.lookLatMax), CAM.lookRate);
    this.acc = follow(this.acc, accel, CAM.accelRate);
    // boost: attack while the launch kick is fresh, then an exponential release
    const kin = ext?.kick || 0, rising = kin > (this.kin || 0) + 1e-3; this.kin = kin;
    if (rising) this.boostHold = 0.12;
    this.boostHold = Math.max(0, (this.boostHold || 0) - dt);
    this.kick = this.boostHold > 0 ? this.kick + (1 - this.kick) * (1 - Math.exp(-dt / CAM.boostAttack)) : this.kick * Math.exp(-dt / CAM.boostRelease);
    const vf = Math.min(1, pose.speed / CAM.fovTop), fovT = CAM.fovMin + (CAM.fovMax - CAM.fovMin) * vf * vf;   // felt late
    this.fov = follow(this.fov, fovT, CAM.fovRate);
    const fovAdd = clamp(this.acc * CAM.fovAccel, -CAM.fovAccelMax * 0.5, CAM.fovAccelMax) + CAM.boostFov * this.kick;
    // shake: trauma^2 through noise, a speed rumble, a floor while scraping
    this.shakeTime += dt;
    const TR = CAM.trauma;
    this.trauma *= Math.exp(-dt / TR.tau);   // a hit: one kick, gone in about 150 ms
    this.wallShake = Math.max(this.wallShake * Math.exp(-7 * dt), Math.abs(wall));
    const a = this.reduced ? 0 : this.trauma, t = this.shakeTime, sc = this.reduced ? 0 : TR.scrape * this.wallShake;
    const vs = clamp((pose.speed - CAM.rumbleFrom) / (TUNE.vMax - CAM.rumbleFrom), 0, 1);
    const rum = this.reduced ? 0 : CAM.rumbleDeg * vs * vs;
    this.shakePitch = a * TR.pitchDeg * noise1(t * TR.freq, 1) + rum * noise1(t * CAM.rumbleFreq, 4) + sc * noise1(t * TR.scrapeFreq, 6);
    this.shakeYaw = a * TR.yawDeg * noise1(t * TR.freq, 2) + rum * 0.4 * noise1(t * CAM.rumbleFreq, 5);
    this.shakeRoll = a * TR.rollDeg * DEG * noise1(t * TR.freq * 0.7, 3);
    const pull = clamp(this.acc * CAM.pullAccel, CAM.pullMin, CAM.pullMax) + 0.4 * this.kick;
    const back = CAM.distance + CAM.distanceAtSpeed * speedShare + pull;
    const lx = -Math.sin(pose.yaw), ly = Math.cos(pose.yaw);   // left of the nose
    const sw = -this.lat * CAM.eyeSwing;
    const eye = [pose.x - Math.cos(this.yaw) * back + lx * sw, pose.y - Math.sin(this.yaw) * back + ly * sw, this.z + CAM.height];
    const aim = [pose.x + Math.cos(pose.yaw) * CAM.lookAhead + lx * this.lat, pose.y + Math.sin(pose.yaw) * CAM.lookAhead + ly * this.lat, pose.z + CAM.lookHeight];
    return { eye, aim, roll: this.roll + this.shakeRoll, hfov: this.fov + fovAdd, shakePitch: this.shakePitch, shakeYaw: this.shakeYaw };
  }
}

// put a three.js camera at a sim-frame eye/aim with roll (the game's: positive = right side down) and shake (degrees)
const _e = [0, 0, 0], _a = [0, 0, 0];
export function applyView(camera, v, aspect) {
  toThree(v.eye[0], v.eye[1], v.eye[2], _e); toThree(v.aim[0], v.aim[1], v.aim[2], _a);
  camera.position.set(_e[0], _e[1], _e[2]);
  camera.up.set(0, 1, 0);
  camera.lookAt(_a[0], _a[1], _a[2]);
  if (v.shakeYaw) camera.rotateY(-v.shakeYaw * DEG);
  if (v.shakePitch) camera.rotateX(v.shakePitch * DEG);
  if (v.roll) camera.rotateZ(-v.roll);
  camera.aspect = aspect;
  // the FOV is horizontal (as in the game) on landscape screens; on a portrait phone that would open the vertical view past
  // 120 deg, so the vertical FOV is held at 0.85 x the horizontal one there
  camera.fov = Math.min(vfovOf(v.hfov, aspect), v.hfov * 0.85);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// inspection views around a pose (sim frame)
export function presetView(name, pose, T) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  const at = (f, l, u) => [pose.x + c * f - s * l, pose.y + s * f + c * l, pose.z + u];
  switch (name) {
    case 'close': return { eye: at(-6.4, 2.6, 1.15), aim: at(-0.4, 0, 0.3), roll: 0, hfov: 44 };
    case 'detail': return { eye: at(-4.2, 0.9, 1.05), aim: at(0.6, 0, 0.35), roll: 0, hfov: 54 };
    case 'front': return { eye: at(9.5, -1.2, 1.1), aim: at(0, 0, 0.45), roll: 0, hfov: 50 };
    case 'side': return { eye: at(0.3, -7.2, 1.0), aim: at(0.3, 0, 0.45), roll: 0, hfov: 52 };
    case 'top': return { eye: at(-0.01, 0, 22), aim: at(0, 0, 0), roll: 0, hfov: 50 };
    case 'road': return { eye: at(-9.0, 2.6, 0.12), aim: at(6, 0.8, 0.5), roll: 0, hfov: 70 };
    case 'rear': return { eye: at(-5.5, -2.4, 0.8), aim: at(0, 0, 0.5), roll: 0, hfov: 50 };
    default: return null;
  }
}

// the reference frames' chase view: racer at station sr and lateral d on the surface, camera
// 7 m behind and 2 m above the road, looking at a point 12 m past the racer, 0.9 m up; 20 mm lens on 36 mm (84 deg)
export function proofView(T, sr, d) {
  return { eye: surfacePoint(T, sr - 7, d, 2.0), aim: surfacePoint(T, sr + 12, d, 0.9), roll: 0, hfov: 2 * Math.atan(18 / 20) / DEG };
}

export function makeCamera() {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.15, 4000);
  cam.layers.enable(2);   // the road (not in its own reflection)
  cam.layers.enable(3);   // additive effects (not in the road reflection)
  return cam;
}

// ------------------------------------------------------------------------------------------------ cinematic cameras
const mixA = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const io = (x) => { x = clamp(x, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export function blendView(a, b, k) {
  if (k <= 0) return a; if (k >= 1) return b;
  return { eye: mixA(a.eye, b.eye, k), aim: mixA(a.aim, b.aim, k), roll: (a.roll || 0) + ((b.roll || 0) - (a.roll || 0)) * k, hfov: a.hfov + (b.hfov - a.hfov) * k,
    shakePitch: (a.shakePitch || 0) * (1 - k) + (b.shakePitch || 0) * k, shakeYaw: (a.shakeYaw || 0) * (1 - k) + (b.shakeYaw || 0) * k };
}
const around = (pose, f, l, u) => { const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw); return [pose.x + c * f - s * l, pose.y + s * f + c * l, pose.z + u]; };

export const CINE = {
  crane: { from: { f: 9.5, l: 3.8, u: 3.2, hfov: 48 }, aimF: 1.2, aimU: 0.5 },   // front 3/4 high, swinging round to the chase
  // results: an ellipse long along the track (11 m ahead/behind, 7 m to the side: the barriers clamp it), 1.8 m up
  orbit: { along: 11, side: 7, height: 1.8, sweep: 12, ease: 1.6, frame: 5.2, offset: 0.32 },
  finish: { f: 9.0, l: 5.2, u: 0.9, hfov: 52 },
  tv: { segment: 150 },
};
// the hull is 6 m long: a cinematic view that comes close widens so the whole racer stays in frame (half the frame's
// width at the racer = half m)
const fitFov = (eye, pose, half, max = 72) => clamp(2 * Math.atan(half / Math.max(0.5, Math.hypot(eye[0] - pose.x, eye[1] - pose.y, eye[2] - pose.z))) * 180 / Math.PI, 28, max);
// the horizontal view that holds the whole hull (its corners, 6.2 x 2.2 m) seen from eye toward aim, with a margin
function fitHull(eye, aim, pose, margin = 1.12, max = 88) {
  const ax = aim[0] - eye[0], ay = aim[1] - eye[1], c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  let need = 0;
  for (const [f, l] of [[3.1, 1.1], [3.1, -1.1], [-3.1, 1.1], [-3.1, -1.1]]) {
    const rx = pose.x + c * f - s * l - eye[0], ry = pose.y + s * f + c * l - eye[1];
    need = Math.max(need, Math.abs(Math.atan2(ax * ry - ay * rx, ax * rx + ay * ry)));
  }
  return clamp(2 * need * margin * 180 / Math.PI, 28, max);
}
// a point's place round the racer in polar terms: angle (0 = ahead), distance in the ground plane, height
export function polarOf(pose, eye) {
  const dx = eye[0] - pose.x, dy = eye[1] - pose.y, c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  const f = dx * c + dy * s, l = -dx * s + dy * c;
  return { a: Math.atan2(l, f), r: Math.hypot(f, l), u: eye[2] - pose.z };
}
const wrapTo = (a, ref) => { while (a - ref > Math.PI) a -= 2 * Math.PI; while (ref - a > Math.PI) a += 2 * Math.PI; return a; };

export class CineCam {
  // T: the track; covered: [from, to] stations under the roof. Every cinematic eye is kept inside the barriers (0.9 m in)
  // and, under the roof, low enough to stay below it; above the surface at least 0.35 m
  constructor(T = null, covered = null) { this.T = T; this.covered = covered; this.hint = -1; }
  clampEye(eye, roof = 3.2) {
    const T = this.T; if (!T) return eye;
    const p = stationOf(T, eye[0], eye[1], -1);   // a full scan: cinematic eyes jump (1,174 samples, cheap)
    const half = T.width / 2 - 0.9, d = clamp(p.d, -half, half);
    const q = surfacePoint(T, p.s, d, 0), len = T.count * T.step, ss = ((p.s % len) + len) % len;
    const under = this.covered && ss > this.covered[0] - 4 && ss < this.covered[1] + 4;
    const h0 = eye[2] - q[2], h = clamp(h0, 0.35, under ? roof : 1e9);
    if (d === p.d && h === h0) return eye;
    return surfacePoint(T, p.s, d, h);
  }
  // the side of the racer with more room to the barrier: 1 = its right, -1 = its left (a cinematic eye goes there)
  roomSide(pose) {
    if (!this.T) return 1;
    const p = stationOf(this.T, pose.x, pose.y, -1), t = this.T, i = p.i;
    const along = Math.cos(pose.yaw) * t.tx[i] + Math.sin(pose.yaw) * t.ty[i];   // racer facing the track's way (+1) or back
    return (p.d >= 0 ? 1 : -1) * (along >= 0 ? 1 : -1);
  }
  // crane-in from a front three-quarter view to the chase view (k 0..1), round by the side with more room; the aim
  // stays on the racer until the eye is behind it (an aim halfway to the chase's 34 m ahead left it at the frame's edge)
  crane(pose, chaseView, k) {
    const C = CINE.crane, e = io(k), side = this.roomSide(pose);
    // swing round the racer in polar terms, so the eye never passes through the hull
    const a0 = Math.atan2(-side * C.from.l, C.from.f), r0 = Math.hypot(C.from.f, C.from.l);
    const b = chaseView.eye, dx = b[0] - pose.x, dy = b[1] - pose.y;
    const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), bf = dx * c + dy * s, bl = -dx * s + dy * c;
    let a1 = Math.atan2(bl, bf); const r1 = Math.hypot(bf, bl);
    if (a1 - a0 > Math.PI) a1 -= 2 * Math.PI; if (a0 - a1 > Math.PI) a1 += 2 * Math.PI;
    const a = a0 + (a1 - a0) * e, r = r0 + (r1 - r0) * e, u = C.from.u + (b[2] - pose.z - C.from.u) * e;
    const eye = this.clampEye(around(pose, Math.cos(a) * r, Math.sin(a) * r, u));
    const aim = mixA(around(pose, C.aimF, 0, C.aimU), chaseView.aim, io(clamp((k - 0.45) / 0.55, 0, 1)));
    return { eye, aim, roll: chaseView.roll * e, hfov: Math.max(fitHull(eye, aim, pose), C.from.hfov + (chaseView.hfov - C.from.hfov) * e) };
  }
  // the results camera: it starts where the finish camera stopped (from: polarOf; in polar terms, so the eye never
  // passes through the hull), eases out onto an ellipse and sweeps along the roomier side, front three-quarter to rear
  // three-quarter and back (12 s a way; the side with less room would put the eye against the racer); the racer sits
  // left of centre (the results are on the right) and the view widens to keep all of it in frame
  orbit(pose, t, from = null) {
    const O = CINE.orbit, side = from ? (from.a < 0 ? 1 : -1) : this.roomSide(pose), c = -side * Math.PI / 2;
    const a0 = from ? from.a : c + side * 0.65, a = c + (a0 - c) * Math.cos(t * Math.PI / O.sweep);
    const ca = Math.cos(a), sa = Math.sin(a), R = O.along * O.side / Math.hypot(O.side * ca, O.along * sa);
    const e = io(t / O.ease), r = from ? from.r + (R - from.r) * e : R, u = (from ? from.u + (O.height - from.u) * e : O.height) + 0.25 * Math.sin(t * 0.31);
    const eye = this.clampEye(around(pose, ca * r, sa * r, u));
    const q = polarOf(pose, eye), rf = -Math.sin(q.a), rl = Math.cos(q.a);   // the camera's right in the racer's (forward, left) plane
    const x = O.offset * O.frame * (from ? e : 1);   // from the finish camera's aim (the racer's centre) to the offset
    const aim = around(pose, (from ? 0 : 0.2) + rf * x, rl * x, 0.5);
    return { eye, aim, roll: 0, hfov: Math.max(fitFov(eye, pose, O.frame), fitHull(eye, aim, pose)) };
  }
  // the livery turntable: a slow sweep along the roomier side of the racer, rear three-quarter to front three-quarter
  // and back (12 s a way; a full turn would pass the barrier side within a few metres of a 6 m hull), the racer framed
  // right of centre (the menu is left)
  turntable(pose, t) {
    const side = this.roomSide(pose), c = -side * Math.PI / 2, a = c - side * 0.8 * Math.cos(t * Math.PI / 12);
    const ca = Math.cos(a), sa = Math.sin(a), R = 9 * 7 / Math.hypot(7 * ca, 9 * sa);
    const ex = ca * R, el = sa * R;
    const eye = this.clampEye(around(pose, ex, el, 1.55));
    // aim: the racer, moved toward the camera's left (so it sits to the right of the menu)
    const r = Math.hypot(ex, el), lf = el / r, ll = -ex / r;   // the camera's left in the racer's (forward, left) plane
    // (at the side of the sweep the eye is 7 m away: a wider view than elsewhere, so the 6 m hull and the offset fit)
    const x = 0.3 * 5.6, aim = around(pose, 0.2 + lf * x, ll * x, 0.4);
    return { eye, aim, roll: 0, hfov: Math.max(fitFov(eye, pose, 5.6, 80), fitHull(eye, aim, pose)) };
  }
  // the finish: from the chase view round to a low front three-quarter view, eased over k (0..1); the eye swings round
  // the racer in polar terms (a straight blend from 12.6 m behind to 9 m ahead passes through the hull) and the aim
  // comes onto the racer first, so it never leaves the frame
  finish(pose, chaseView, k, side = 1) {
    const F = CINE.finish, e = io(k), b = polarOf(pose, chaseView.eye), t = polarOf(pose, around(pose, F.f, -side * F.l, F.u));
    const a = b.a + (wrapTo(t.a, b.a) - b.a) * e, r = b.r + (t.r - b.r) * e, u = b.u + (t.u - b.u) * e;
    const eye = this.clampEye(around(pose, Math.cos(a) * r, Math.sin(a) * r, u));
    const ka = io(Math.min(1, k * 2.2));
    const aim = mixA(chaseView.aim, around(pose, 0, 0, 0.5), ka);
    return { eye, aim, roll: (chaseView.roll || 0) * (1 - e), hfov: Math.max(fitHull(eye, aim, pose), chaseView.hfov + (F.hfov - chaseView.hfov) * e) };
  }
  // TV director for replays and attract laps: a shot per 150 m of the lap, chosen by the segment (deterministic)
  tv(pose, station, T = this.T) {
    const seg = Math.floor(station / CINE.tv.segment), kind = ['side', 'trackside', 'low', 'heli', 'trackside', 'chase'][((seg % 6) + 6) % 6];
    const s0 = seg * CINE.tv.segment;
    const half = T.width / 2;
    switch (kind) {
      case 'trackside': {   // a marshal-post camera inside the barrier, panning with the racer
        const side = seg & 1 ? 1 : -1;
        const eye = this.clampEye(surfacePoint(T, s0 + 118, side * (half - 1.0), 2.6));
        const d = Math.hypot(eye[0] - pose.x, eye[1] - pose.y);
        return { eye, aim: [pose.x, pose.y, pose.z + 0.4], roll: 0, hfov: clamp(10 + 900 / Math.max(8, d), 14, 58), kind };
      }
      case 'low': return { eye: this.clampEye(around(pose, -5.2, 1.4, 0.45)), aim: around(pose, 8, 0.4, 0.6), roll: 0, hfov: 66, kind };
      case 'heli': return { eye: this.clampEye(around(pose, -15, -2.5, 9.5)), aim: around(pose, 6, 0, 0), roll: 0, hfov: 50, kind };
      case 'side': { const eye = this.clampEye(around(pose, 1.0, -7.0 * this.roomSide(pose), 1.4)); return { eye, aim: around(pose, 1.0, 0, 0.45), roll: 0, hfov: fitFov(eye, pose, 4.6), kind }; }
      default: return null;   // the chase view
    }
  }
}
