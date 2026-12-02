// The pass arrives sealed (r19): a sheer chrome-knit film vacuum-tight round the card, crimped fins at its top and
// bottom. When the visitor has arrived at the pass, the film loosens, the bottom fin lets go and the top fin draws it
// up off the card and out of the frame. The motion is our own cloth simulation (tools/gamesite/pouch/pouch.py),
// baked to frames: stills/pouch.json (counts) and stills/pouch.bin (gzip: the triangles, then every frame's positions
// as int16 in card millimetres, each frame after the first as its change from the one before).
// The film is a child of the card, so it tilts and turns with it, and the card's engraving reads through it.
// set(q): 0 sealed .. 1 gone (hidden). Two draws of one geometry, its inside first, so the sheer layers composite.
import * as THREE from 'three';
import { ver } from '../media.js';

const KNIT = 0.45;     // mm: one stitch's width (a course is 0.8 of it)

export async function makePouch({ envMap, glints = [] }) {
  const [J, buf] = await Promise.all([
    fetch(ver('stills/pouch.json')).then((r) => { if (!r.ok) throw new Error(`pouch ${r.status}`); return r.json(); }),
    fetch(ver('stills/pouch.bin')).then((r) => { if (!r.ok) throw new Error(`pouch ${r.status}`); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }),
  ]);
  const { n, frames: F, nu, nv, lim, nIdx, finV, circ, height } = J;
  const idx = new Uint16Array(buf, 0, nIdx);
  const raw = new Int16Array(buf, nIdx * 2, F * n * 3);
  // undo the frame deltas once, to floats in millimetres
  const P = new Float32Array(F * n * 3), k = lim / 32767;
  const acc = new Int32Array(n * 3);
  for (let f = 0; f < F; f++) {
    const o = f * n * 3;
    for (let i = 0; i < n * 3; i++) { acc[i] = f ? ((acc[i] + raw[o + i]) << 16) >> 16 : raw[o + i]; P[o + i] = acc[i] * k; }
  }
  // the drawn mesh: the simulated points plus a copy of the first column, so the stitches close round the tube
  const N = n + nv;
  const pos = new Float32Array(N * 3), uv = new Float32Array(N * 2);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) { const v = j * nu + i; uv[v * 2] = (i / nu) * circ; uv[v * 2 + 1] = (j / (nv - 1)) * height; }
    const d = n + j; uv[d * 2] = circ; uv[d * 2 + 1] = (j / (nv - 1)) * height;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));

  const U = { uFin: { value: finV * height }, uH: { value: height }, uKnit: { value: KNIT },
    // (the studio's lights as glints on the film alone: [direction from the pass, sharpness, strength] each)
    uGD: { value: [0, 1].map((i) => new THREE.Vector3(...(glints[i]?.[0] ?? [0, 1, 0])).normalize()) }, uGS: { value: new THREE.Vector2(glints[0]?.[1] ?? 1, glints[1]?.[1] ?? 1) }, uGK: { value: new THREE.Vector2(glints[0]?.[2] ?? 0, glints[1]?.[2] ?? 0) } };
  const mat = (side) => {
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0.17, 0.17, 0.19), metalness: 0.96, roughness: 0.15, envMap, envMapIntensity: 2.2,
      iridescence: 0.35, iridescenceIOR: 1.32, iridescenceThicknessRange: [300, 760],
      transparent: true, depthWrite: false, side, opacity: 1,
    });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCloth;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCloth = uv;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vCloth; uniform float uFin, uH, uKnit; uniform vec3 uGD[2]; uniform vec2 uGS, uGK;
// the knit in the film's own millimetres, set a few degrees off the card: a jersey face, columns of stitches, each a V
// of two round legs leaning in; every stitch's yarn a little thicker or thinner. h its height, cover 1 on the yarn
float knitHash(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
float knitH(vec2 p, out float cover) {
  vec2 q = p / vec2(uKnit, uKnit * 0.8), c = floor(q), f = fract(q);
  float w = 0.16 * (0.86 + 0.28 * knitHash(c));
  float leg = abs(abs(f.x - 0.5) - (0.27 - 0.16 * f.y));
  float aa = max(fwidth(leg), 1e-4);
  float yarn = 1.0 - smoothstep(w * 0.5 - aa, w + aa, leg);
  cover = yarn;
  return yarn * (0.55 + 0.45 * sin(f.y * 3.1416)) * (1.0 - leg / max(w, 1e-3) * 0.6);
}
float finK() { return 1.0 - smoothstep(uFin - 0.25, uFin + 0.25, vCloth.y) * smoothstep(uH - uFin + 0.25, uH - uFin - 0.25, vCloth.y); }`)
        .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
  // the knit and the fins' crimp; both fade to flat where a stitch is smaller than about two pixels (they mip to the
  // film's even sheer, no moire)
  float cover; float hk = knitH(vCloth, cover); float roughnessFactor_knit = 0.0;
  vec2 gk = fwidth(vCloth / uKnit); float kAA = smoothstep(3.0, 8.0, 1.0 / max(max(gk.x, gk.y), 1e-4));   // (pixels a stitch: the knit shows from about 8)
  float fin = finK();
  float hc = sin(vCloth.x * 6.2831 / 1.2) * 0.5;                // (the crimp: ribs across the seal)
  {
    // the seal's pinked cut edge: small teeth along both ends
    float tq = vCloth.x / 1.1, tk = 0.6 + 0.8 * knitHash(vec2(floor(tq), 7.0));
    float edge = min(vCloth.y, uH - vCloth.y), zig = 0.5 * tk * abs(fract(tq) - 0.5) * 2.0;
    if (edge < zig) discard;
    // sheer: dark yarn over the card, open between stitches, near a mirror where the film is seen edge on; the seals
    // opaque chrome
    float c = mix(0.27, mix(0.24, 0.31, cover), kAA);
    float fr = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
    roughnessFactor_knit = mix(0.0, 0.12 * (1.0 - cover), kAA);
    diffuseColor.a = mix(clamp(c + (1.0 - c) * fr * 0.85, 0.0, 1.0), 0.99, fin);
    diffuseColor.rgb *= mix(1.0, 3.6 + 0.6 * hc, fin);
  }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  // (specular anti-aliasing: where the surface turns faster than a pixel can hold, the highlight spreads instead of
  // sparkling; the knit lives here, a little rougher between the yarns)
  roughnessFactor = max(roughnessFactor, clamp(length(fwidth(vNormal)) * 3.0, 0.0, 0.55)) + roughnessFactor_knit;
  roughnessFactor = mix(roughnessFactor, 0.06, fin);   // (the seals: near-mirror chrome)`)
        .replace('#include <opaque_fragment>', `{
    vec3 V = normalize(vViewPosition), Rr = reflect(-V, normal); float gs = 0.0;
    for (int i = 0; i < 2; i++) { float d = max(dot(Rr, normalize((viewMatrix * vec4(uGD[i], 0.0)).xyz)), 0.0); gs += pow(d, uGS[i]) * uGK[i]; }
    outgoingLight += gs * vec3(0.93, 0.95, 1.0);
    diffuseColor.a = max(diffuseColor.a, min(1.0, gs * 0.7));
  }
  #include <opaque_fragment>`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    float hgt = mix(hk * 0.035 * kAA, hc * 0.16 * kAA, fin);
    vec2 dH = vec2(dFdx(hgt), dFdy(hgt));
    vec3 vSigmaX = normalize(dFdx(-vViewPosition)), vSigmaY = normalize(dFdy(-vViewPosition));
    vec3 R1 = cross(vSigmaY, normal), R2 = cross(normal, vSigmaX); float fDet = dot(vSigmaX, R1) * faceDirection;
    vec3 vGrad = sign(fDet) * (dH.x * R1 + dH.y * R2); normal = normalize(abs(fDet) * normal - vGrad);
  }`);
    };
    return m;
  };
  const inside = new THREE.Mesh(geo, mat(THREE.BackSide)), outside = new THREE.Mesh(geo, mat(THREE.FrontSide));
  inside.renderOrder = 2; outside.renderOrder = 3;
  for (const m of [inside, outside]) m.frustumCulled = false;
  const group = new THREE.Group(); group.add(inside, outside); group.name = 'pouch';

  let shown = -1;
  const nrm = geo.attributes.normal;
  function at(fk) {
    const f0 = Math.floor(fk), f1 = Math.min(F - 1, f0 + 1), w = fk - f0, a = f0 * n * 3, b = f1 * n * 3;
    for (let i = 0; i < n * 3; i++) pos[i] = P[a + i] + (P[b + i] - P[a + i]) * w;
    for (let j = 0; j < nv; j++) { const s = j * nu * 3, d = (n + j) * 3; pos[d] = pos[s]; pos[d + 1] = pos[s + 1]; pos[d + 2] = pos[s + 2]; }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
    // (the seam's copies take the normals of the column they copy, so the shading has no line there)
    for (let j = 0; j < nv; j++) { const s = j * nu, d = n + j; nrm.setXYZ(d, nrm.getX(s), nrm.getY(s), nrm.getZ(s)); }
    nrm.needsUpdate = true;
  }
  at(0);
  return {
    group, frames: F, fps: J.fps,
    set(q) {
      const qq = Math.min(1, Math.max(0, q));
      group.visible = qq < 1;
      if (qq >= 1) return;
      const fk = qq * (F - 1);
      if (Math.abs(fk - shown) < 1e-4) return;
      shown = fk; at(fk);
    },
    // (a check: how many of the film's points, as shown, fall inside each of the given screen rectangles; css px)
    hits(mw, camera, info, rects) {
      const out = rects.map(() => 0); if (!group.visible) return out;
      const v = new THREE.Vector3();
      for (let i = 0; i < N; i += 2) {
        v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(mw).project(camera);
        const x = ((v.x + 1) / 2) * info.cssW, y = ((1 - v.y) / 2) * info.cssH;
        rects.forEach((r, k) => { if (x > r.left && x < r.right && y > r.top && y < r.bottom) out[k]++; });
      }
      return out;
    },
    dispose() { geo.dispose(); inside.material.dispose(); outside.material.dispose(); },
  };
}
