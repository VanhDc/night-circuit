// From the sim's frame to three.js's. Pure math, tested in Node.
//
// Sim (track.json, sim.mjs): metres; x forward, y left, z up; right-handed.
//   yaw   positive = nose turns left (counter-clockwise seen from above)
//   pitch positive = nose up
//   roll  positive = right side down (left side up)
// three.js / glTF (track.glb and racer.glb, Y up): a point maps as (x, y, z)sim -> (x, z, -y)three.
// That is a proper rotation (-90 deg about x), so handedness and every angle keep their physical meaning:
//   sim up z -> three +Y, sim left y -> three -Z, sim forward x -> three +X.
// The hull's orientation in the sim frame is R = Rz(yaw) * Ry(-pitch) * Rx(roll) (roll first, then pitch, then yaw, as
// the game's rotator and the pawn's actor/hull split). Conjugated into three.js: Ry(yaw) * Rz(pitch) * Rx(roll),
// i.e. Euler(x = roll, y = yaw, z = pitch, order 'YZX'). The racer GLB's own axes are the same map of its hero frame
// (nose +X, up +Y, left -Z), so the mesh takes that Euler as is.
// Checked: the nose is (cos yaw, sin(pitch)..., -sin yaw), the left pad of a racer at roll = -bank on a positive bank
// sits lower, and both pads stand equally high above surface().
export const toThree = (x, y, z, out = [0, 0, 0]) => { out[0] = x; out[1] = z; out[2] = -y; return out; };
export const fromThree = (X, Y, Z, out = [0, 0, 0]) => { out[0] = X; out[1] = -Z; out[2] = Y; return out; };
export const EULER_ORDER = 'YZX';
export const eulerOf = (yaw, pitch, roll) => [roll, yaw, pitch]; // (x, y, z) components for order 'YZX'

// The racer's mesh origin (its underside plane) against the sim's reference point (0.42 m above the surface):
// the game places it 0.17 m below; the reference frames place it at the point.
export const HULL_OFFSET_GAME = -0.17;
export const HULL_OFFSET_PROOF = 0.0;

// 3x3 rotation of the hull in three.js space as a row-major array (for tests without three.js)
export function hullMatrix(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cz = Math.cos(pitch), sz = Math.sin(pitch), cx = Math.cos(roll), sx = Math.sin(roll);
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy], Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1], Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  return mul3(mul3(Ry, Rz), Rx);
}
export function mul3(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
export const apply3 = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

// a point on the road surface (as the circuit is built): station s, lateral d (left +), h above the surface
export function surfacePoint(T, s, d = 0, h = 0, out = [0, 0, 0]) {
  const len = T.count * T.step, q = (((s % len) + len) % len) / T.step;
  const i = Math.floor(q) % T.count, j = (i + 1) % T.count, f = q - Math.floor(q);
  const ax = T.x[i] - T.ty[i] * d, ay = T.y[i] + T.tx[i] * d, az = T.z[i] - d * Math.sin(T.bank[i]);
  const bx = T.x[j] - T.ty[j] * d, by = T.y[j] + T.tx[j] * d, bz = T.z[j] - d * Math.sin(T.bank[j]);
  out[0] = ax + (bx - ax) * f; out[1] = ay + (by - ay) * f; out[2] = az + (bz - az) * f + h;
  return out;
}

// surface frame at (s, d): forward, left and up unit vectors in the sim frame
export function surfaceFrame(T, s, d = 0) {
  const a = surfacePoint(T, s + 1, d), b = surfacePoint(T, s - 1, d), l = surfacePoint(T, s, d + 1), r = surfacePoint(T, s, d - 1);
  const f = norm([a[0] - b[0], a[1] - b[1], a[2] - b[2]]), side = norm([l[0] - r[0], l[1] - r[1], l[2] - r[2]]);
  const up = norm(cross(f, side)), left = norm(cross(up, f));
  return { f, left, up, p: surfacePoint(T, s, d) };
}
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// yaw/pitch/roll of a hull lying flat on the surface frame (for placed inspection poses)
export function attitudeOf(fr) {
  const yaw = Math.atan2(fr.f[1], fr.f[0]);
  const pitch = Math.asin(Math.max(-1, Math.min(1, fr.f[2])));
  // roll: angle of the left axis below the horizontal plane through the nose (positive = right side down = left up)
  const hl = norm(cross([0, 0, 1], fr.f)); // horizontal left
  const roll = Math.atan2(dot(fr.left, [0, 0, 1]) / Math.cos(pitch), dot(fr.left, hl));
  return { yaw, pitch, roll };
}
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
