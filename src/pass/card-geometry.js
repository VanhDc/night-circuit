// The pass as a solid: an ID-1 card (85.6 x 54 mm, 0.8 mm, plan corners r 3.18 mm) with a real round on the top and
// bottom edges, built as one swept surface with analytic normals and explicit tangents (no extrude bevel facets).
// Units are millimetres; the card lies in the XY plane, its engraved face towards +Z.
//
// Attributes beside position/normal: tangent (xyz + w; along X on the faces, along the outline on the edge band, the
// brush direction) and aKind (x: 1 on the engraved front face, y: 1 on the edge band). One geometry, one draw.
import * as THREE from 'three';

// round = t/2: a full half-round edge (the widest the 0.8 mm card allows; it is ~3.7 px across at the page's framing).
// The rim still reads as a ~1 px line (grazing reflection) that shows small MSAA steps along near-vertical edges.
export const CARD = { w: 85.6, h: 54, t: 0.8, corner: 3.18, round: 0.4 };

export function createCardGeometry({ cornerSegments = 32, roundSegments = 12 } = {}) {
  const { w, h, t, corner: rc, round: rf } = CARD;
  const hx = w / 2 - rc, hy = h / 2 - rc; // corner centres
  // outline samples: (centre, outward direction); the same parametrisation at any inset s gives c + (rc - s) d
  const ring = [];
  const centres = [[hx, hy, 0], [-hx, hy, Math.PI / 2], [-hx, -hy, Math.PI], [hx, -hy, Math.PI * 1.5]];
  for (const [cx, cy, a0] of centres) {
    for (let i = 0; i <= cornerSegments; i++) {
      const a = a0 + (i / cornerSegments) * (Math.PI / 2);
      ring.push({ cx, cy, dx: Math.cos(a), dy: Math.sin(a) });
    }
  }
  const N = ring.length;

  // edge profile: top round (phi 0..90deg), straight side, bottom round (90..180deg)
  const zc = t / 2 - rf;
  const prof = [];
  for (let i = 0; i <= roundSegments; i++) { const p = (i / roundSegments) * Math.PI / 2; prof.push({ s: rf - rf * Math.sin(p), z: zc + rf * Math.cos(p), nr: Math.sin(p), nz: Math.cos(p) }); }
  for (let i = 0; i <= roundSegments; i++) { const p = Math.PI / 2 + (i / roundSegments) * Math.PI / 2; prof.push({ s: rf - rf * Math.sin(p), z: -zc + rf * Math.cos(p), nr: Math.sin(p), nz: Math.cos(p) }); }
  const M = prof.length;

  const pos = [], nrm = [], tan = [], kind = [], idx = [];
  const vert = (x, y, z, nx, ny, nz, tx, ty, tz, tw, face, edge) => {
    pos.push(x, y, z); nrm.push(nx, ny, nz); tan.push(tx, ty, tz, tw); kind.push(face, edge);
    return pos.length / 3 - 1;
  };

  // edge band
  const base = pos.length / 3;
  for (let j = 0; j < M; j++) {
    const p = prof[j];
    for (let i = 0; i < N; i++) {
      const r = ring[i], rad = rc - p.s;
      // tangent along the outline (counter-clockwise seen from +Z)
      vert(r.cx + rad * r.dx, r.cy + rad * r.dy, p.z, r.dx * p.nr, r.dy * p.nr, p.nz, -r.dy, r.dx, 0, 1, 0, 1);
    }
  }
  for (let j = 0; j < M - 1; j++) {
    for (let i = 0; i < N; i++) {
      const i2 = (i + 1) % N;
      const a = base + j * N + i, b = base + j * N + i2, c = base + (j + 1) * N + i, d = base + (j + 1) * N + i2;
      // outward-facing winding: going down the profile (j+1) and along the outline (i+1)
      idx.push(a, c, b, b, c, d);
    }
  }

  // front face (engraved) at z = t/2, inset by the round
  const front = pos.length / 3;
  vert(0, 0, t / 2, 0, 0, 1, 1, 0, 0, 1, 1, 0);
  for (let i = 0; i < N; i++) { const r = ring[i], rad = rc - rf; vert(r.cx + rad * r.dx, r.cy + rad * r.dy, t / 2, 0, 0, 1, 1, 0, 0, 1, 1, 0); }
  for (let i = 0; i < N; i++) idx.push(front, front + 1 + i, front + 1 + ((i + 1) % N));

  // back face at z = -t/2
  const back = pos.length / 3;
  vert(0, 0, -t / 2, 0, 0, -1, -1, 0, 0, 1, 0, 0);
  for (let i = 0; i < N; i++) { const r = ring[i], rad = rc - rf; vert(r.cx + rad * r.dx, r.cy + rad * r.dy, -t / 2, 0, 0, -1, -1, 0, 0, 1, 0, 0); }
  for (let i = 0; i < N; i++) idx.push(back, back + 1 + ((i + 1) % N), back + 1 + i);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 2));
  g.setIndex(idx);
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}
