// Handling model of the anti-gravity racer: plain arithmetic on track.json, no engine, no raycasts.
// The game's pawn, the browser builds and the tests all step this at DT.
// Frame: metres, x forward, y left, z up; yaw counter-clockwise from +x; left turns have positive curvature.
// Deterministic: same inputs give the same state (plain IEEE doubles, fixed step, no Math.random).
export const DT = 1 / 120;

export const TUNE = {
  vMax: 118,          // m/s on the flat, full throttle
  accel: 34,          // m/s^2 at standstill, falls linearly to 0 at vMax
  brake: 46,          // m/s^2
  drag: 0.22,         // m/s^2 rolling loss, off throttle
  airDrag: 0.0011,    // 1/m, off-throttle coast (v^2)
  grip: 7.5,          // 1/s: how fast sideways speed dies
  gripDrift: 1.9,     // 1/s with the airbrake held on one side
  yawMax: 1.55,       // rad/s at low speed, full lock
  yawFalloff: 0.0105, // per m/s: steering authority at speed = yawMax / (1 + yawFalloff * v)
  yawTau: 0.11,       // s, steering response
  driftYaw: 1.45,     // multiplier on yaw rate while drifting
  hover: 0.42,        // m, ride height of the hull's reference point above the surface
  hoverK: 240,        // 1/s^2 spring
  hoverC: 24,         // 1/s damper
  halfWidth: 1.32,    // m, hull half width for the wall
  wallBounce: 0.25,   // restitution of the speed into the wall
  wallAlign: 3.2,     // 1/s: a hull held against a wall is turned along it, so nobody is parked nose-in
  wallScrub: 0.72,    // share of speed along the wall kept per second of contact (applied per step)
  g: 9.81,
};

export function makeState(T, s0 = 0) {
  const i = Math.round(s0 / T.step) % T.count;
  return { x: T.x[i], y: T.y[i], z: T.z[i] + TUNE.hover, yaw: Math.atan2(T.ty[i], T.tx[i]), vx: 0, vy: 0, vz: 0, yawRate: 0,
    i, s: i * T.step, d: 0, lap: 0, lapTime: 0, lastLap: 0, bestLap: 0, time: 0, progress: 0,
    roll: 0, pitch: 0, speed: 0, wall: 0, wallHits: 0, drift: 0, thrust: 0 };
}

// nearest sample: local search from the last index (the racer cannot jump far in one step)
function locate(T, st) {
  let i = st.i, best = Infinity;
  for (let j = -6; j <= 6; j++) {
    const k = ((st.i + j) % T.count + T.count) % T.count;
    const dx = st.x - T.x[k], dy = st.y - T.y[k], d2 = dx * dx + dy * dy;
    if (d2 < best) { best = d2; i = k; }
  }
  const dx = st.x - T.x[i], dy = st.y - T.y[i];
  const along = dx * T.tx[i] + dy * T.ty[i];            // metres past sample i along its tangent
  const d = -dx * T.ty[i] + dy * T.tx[i];               // metres to the left of the centreline
  return { i, along, d };
}

// surface under a point: height, bank and slope interpolated between samples
export function surface(T, i, along, d) {
  const j = along >= 0 ? (i + 1) % T.count : (i + T.count - 1) % T.count, f = Math.min(1, Math.abs(along) / T.step);
  const lerp = (a) => a[i] + (a[j] - a[i]) * f;
  const bank = lerp(T.bank), z = lerp(T.z), slope = lerp(T.slope), k = lerp(T.k);
  return { z: z - d * Math.sin(bank), bank, slope, k };  // the outside of a turn is the high side
}

// input: { throttle 0..1, brake 0..1, steer -1..1 (positive = left), drift 0|1 }
export function step(T, st, input, dt = DT) {
  const U = TUNE, th = Math.max(0, Math.min(1, input.throttle || 0)), br = Math.max(0, Math.min(1, input.brake || 0));
  const steer = Math.max(-1, Math.min(1, input.steer || 0)), drifting = input.drift ? 1 : 0;
  const fx = Math.cos(st.yaw), fy = Math.sin(st.yaw);
  let vl = st.vx * fx + st.vy * fy, vs = -st.vx * fy + st.vy * fx;   // along the nose, to the left

  const loc0 = locate(T, st), sf = surface(T, loc0.i, loc0.along, loc0.d);
  // steering
  const want = steer * U.yawMax / (1 + U.yawFalloff * Math.abs(vl)) * (drifting ? U.driftYaw : 1) * Math.min(1, Math.abs(vl) / 6 + 0.25);
  st.yawRate += (want - st.yawRate) * Math.min(1, dt / U.yawTau);
  st.yaw += st.yawRate * dt;
  // thrust, brake, drag
  let a = th * U.accel * Math.max(0, 1 - vl / U.vMax);
  a -= br * U.brake * Math.sign(vl || 1) * (Math.abs(vl) > 0.5 ? 1 : Math.abs(vl) * 2);
  if (th < 0.05) a -= (U.drag + U.airDrag * vl * vl) * Math.sign(vl);
  // gravity along the slope (the track's tangent against the nose) and across the bank
  const tdot = T.tx[loc0.i] * fx + T.ty[loc0.i] * fy;
  a -= U.g * sf.slope * tdot;
  const across = -U.g * Math.sin(sf.bank) * (-(T.ty[loc0.i]) * -fy + T.tx[loc0.i] * fx); // left normal of the track against the left of the hull
  vl += a * dt;
  vs += -across * 0.35 * dt;                               // the hull slides a little down a bank
  const grip = drifting ? U.gripDrift : U.grip;
  const latAcc = -vs * grip;                               // what the grip does this step (for the lean)
  vs += latAcc * dt;
  const nfx = Math.cos(st.yaw), nfy = Math.sin(st.yaw);
  st.vx = vl * nfx - vs * nfy; st.vy = vl * nfy + vs * nfx;
  st.x += st.vx * dt; st.y += st.vy * dt;

  // walls
  const loc = locate(T, st), lim = T.width / 2 - U.halfWidth;
  st.wall = 0;
  if (Math.abs(loc.d) > lim) {
    const side = Math.sign(loc.d), nx = -T.ty[loc.i] * side, ny = T.tx[loc.i] * side;   // outward normal
    const over = Math.abs(loc.d) - lim;
    st.x -= nx * over; st.y -= ny * over;
    const vn = st.vx * nx + st.vy * ny;
    if (vn > 0) {
      st.vx -= nx * vn * (1 + U.wallBounce); st.vy -= ny * vn * (1 + U.wallBounce);
      const keep = Math.pow(U.wallScrub, dt);
      st.vx *= keep; st.vy *= keep;
      if (vn > 2.5) st.wallHits++;
      st.wall = side * Math.min(1, vn / 12 + 0.2);
    }
    // turn the nose along the wall, in the direction of travel round the lap
    let da = Math.atan2(T.ty[loc.i], T.tx[loc.i]) - st.yaw;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    if (Math.sign(da) === -side || Math.abs(da) > 1.2) st.yaw += da * Math.min(1, U.wallAlign * dt);
    loc.d = side * lim;
  }
  // ride height: spring towards hover above the surface under the hull
  const s2 = surface(T, loc.i, loc.along, loc.d), target = s2.z + U.hover;
  if (st.surfZ !== undefined) st.z += (s2.z - st.surfZ) * 0.85;   // the field carries the hull with the surface; the spring handles the rest
  st.surfZ = s2.z;
  st.vz += ((target - st.z) * U.hoverK - st.vz * U.hoverC) * dt;
  st.z += st.vz * dt;
  if (st.z < s2.z + 0.12) { st.z = s2.z + 0.12; if (st.vz < 0) st.vz = 0; }

  // attitude for drawing: bank of the surface seen from the hull, lean into turns, squat and dive
  const speed = Math.hypot(st.vx, st.vy);
  const rollWant = -s2.bank * tdot - st.yawRate * speed * 0.0042 - latAcc * 0.004 + (drifting ? -steer * 0.12 : 0);
  const pitchWant = Math.atan(s2.slope) * tdot + (th * 0.02 - br * 0.035) * Math.min(1, speed / 20) + st.vz * 0.01;
  st.roll += (rollWant - st.roll) * Math.min(1, dt * 7);
  st.pitch += (pitchWant - st.pitch) * Math.min(1, dt * 6);

  // progress and laps
  const sNew = loc.i * T.step + loc.along, len = T.count * T.step;
  let ds = sNew - st.s;
  if (ds > len / 2) ds -= len; else if (ds < -len / 2) ds += len;
  st.progress += ds; st.s = ((sNew % len) + len) % len; st.i = loc.i; st.d = loc.d;
  st.time += dt; st.lapTime += dt;
  if (st.progress >= (st.lap + 1) * len) {
    st.lap++; st.lastLap = st.lapTime; st.bestLap = st.bestLap ? Math.min(st.bestLap, st.lapTime) : st.lapTime; st.lapTime = 0;
  }
  st.speed = speed; st.drift = drifting; st.thrust = th;
  return st;
}

// A driver for tests, attract mode and ghost laps: looks ahead along the centreline, slows for the tightest bend in reach.
export function autopilot(T, st, skill = 1) {
  const v = st.speed, look = 14 + v * 0.42, n = Math.round(look / T.step), j = (st.i + n) % T.count;
  // aim slightly inside the bend ahead
  const kAhead = T.k[j], off = Math.max(-1, Math.min(1, kAhead * 90)) * (T.width / 2 - 3.2) * 0.75;
  const ax = T.x[j] - T.ty[j] * off, ay = T.y[j] + T.tx[j] * off;
  let err = Math.atan2(ay - st.y, ax - st.x) - st.yaw;
  while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
  const steer = Math.max(-1, Math.min(1, err * 2.6 - st.yawRate * 0.12));
  // speed the bends within braking reach allow
  let vT = TUNE.vMax;
  const reach = Math.round((30 + v * v / (2 * TUNE.brake) * 1.25) / T.step);
  for (let q = 0; q <= reach; q += 2) {
    const k = Math.abs(T.k[(st.i + q) % T.count]);
    if (k > 1e-4) {
      const corner = Math.sqrt(26 * skill / k), dist = q * T.step;       // 26 m/s^2 of turning is what the hull holds
      vT = Math.min(vT, Math.sqrt(corner * corner + 2 * TUNE.brake * 0.8 * dist));
    }
  }
  return { steer, throttle: v < vT ? 1 : 0, brake: v > vT + 2 ? Math.min(1, (v - vT) / 8) : 0, drift: 0 };
}
