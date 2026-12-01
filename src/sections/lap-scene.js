// The harbour lap in relief (r17; the section is src/sections/lap3d.js, the words and cards src/lap.js). The circuit built
// from the game's own centreline (public/drive/track.json: every 2 m, its height, its banking, 16 m wall to wall) and lit
// by the game's own lamps (public/drive/fixtures.json: the posts, masts, crane floods, gantries, tunnel bars, garage and
// grandstand lights, where the game has them). Seen from the plan's camera (tools/gamesite/lap-plan.mjs: yaw -118.8,
// pitch -38, fitted into the 1600 x 900 view box), so it lies exactly under the plan's SVG, its cards and the copy zone.
//   relief    a dark wet road on a low deck, its barriers, kerbs on the corners, the start line; the viaduct on piers,
//             the tunnel's roof with its light slots, the bridge's two arch ribs over a channel of the harbour
//   the light the scroll drives the racer's light along the lap (the tip: a hot point and a pool on the road ahead of
//             it); every lamp the racer has passed is on, so the lap is drawn in the circuit's own light, and the places
//             light up as it reaches them (the viaduct's piers lit from below, the tunnel's roof slots, the arch ribs)
//   ground    the quay, unlit but for the lamps' pools: everything away from the lap falls into the dark
// Lighting is done in one shader (a loop over the lamps in a float texture), in linear HDR for the stage's Post.
import * as THREE from 'three';

const GROUND = -2.2;   // (the quay, m: under the lowest stretch of road; the track's heights are -2.0 to 16.1)
const DECK = 1.4;      // (the viaduct's deck)
const VX = 3.0;        // (r17-5: a stylised scale model: heights x3 over the quay; the centreline's path is the game's)
const WS = 1.9;        // (r17-5: the deck x1.9 wide, its markings in real metres (aInfo carries the real offset), so the road reads as a road at 1080)
const PH = 1.8;        // (r17-5: the lamps x1.8 their real height over the road)
const HALF = 8;        // (half the road: 16 m wall to wall)

// the plan's camera, as tools/gamesite/lap-plan.mjs fits it into the view box (the same numbers, the same order)
export function planCamera(T) {
  const W = 1600, H = 900, YAW = -118.8, PITCH = -38, FIT = { x0: 250, y0: 64, x1: 1552, y1: 744 };
  const p = (PITCH * Math.PI) / 180, y = (YAW * Math.PI) / 180;
  const F = [Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), Math.sin(p)];
  const R = [-Math.sin(y), Math.cos(y), 0];
  const U = [-Math.sin(p) * Math.cos(y), -Math.sin(p) * Math.sin(y), Math.cos(p)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cx = T.x.reduce((a, b) => a + b) / T.count, cy = T.y.reduce((a, b) => a + b) / T.count;
  const cam = [cx - F[0] * 1400, -cy - F[1] * 1400, -F[2] * 1400];
  const view = (x, yy, z) => { const Q = [x - cam[0], -yy - cam[1], z - cam[2]], d = dot(Q, F); return [dot(Q, R) / d, -dot(Q, U) / d]; };
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (let i = 0; i < T.count; i++) { const [a, b] = view(T.x[i], T.y[i], T.z[i]); bx0 = Math.min(bx0, a); bx1 = Math.max(bx1, a); by0 = Math.min(by0, b); by1 = Math.max(by1, b); }
  const bw = bx1 - bx0, bh = by1 - by0;
  const k = Math.min((FIT.x1 - FIT.x0) / bw, (FIT.y1 - FIT.y0) / bh);
  const ox = (FIT.x0 + FIT.x1) / 2 - k * (bx0 + bw / 2), oy = (FIT.y0 + FIT.y1) / 2 - k * (by0 + bh / 2);
  // the view matrix in three's world (x, height, -y of the track): the plan's space is (x, -y, z)
  const c = cam, view4 = new THREE.Matrix4().set(
    R[0], R[2], R[1], -dot(R, c),
    U[0], U[2], U[1], -dot(U, c),
    -F[0], -F[2], -F[1], dot(F, c),
    0, 0, 0, 1);
  return { k, ox, oy, view4, toBox: (x, yy, z) => { const [a, b] = view(x, yy, z); return [a * k + ox, b * k + oy]; } };
}

const VS = `
in vec4 aInfo; in vec3 aCol;
out vec3 vW; out vec3 vN; out vec4 vInfo; out vec3 vCol;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vInfo = aInfo; vCol = aCol;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = `
precision highp float;
out vec4 oc;
uniform sampler2D tLamp; uniform int uNL; uniform float uM, uL, uT, uGain;
uniform vec3 uTip, uTipDir; uniform float uTipK; uniform vec3 uCamPos;
uniform vec4 uPlace[3];   // (each place: its first and last station, how lit it is (0..1), unused)
uniform vec2 uChanL;      // (how far the channel runs each way from its middle)
uniform vec4 uChan;       // (the harbour's channel under the bridge: centre x, z, the channel's direction angle, half width)
uniform sampler2D tShadow, tStation; uniform vec4 uSlab, uSlabAx;   // (r17-2: the model's shadow and contact dark on its slab, from above the moon)
in vec3 vW; in vec3 vN; in vec4 vInfo; in vec3 vCol;
float fh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), f.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * fn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
const vec3 SOD = vec3(1.0, 0.56, 0.22);
// a lamp's light on this point: diffuse and its glint on the wet (GGX), on as the racer has passed it
void lamp(int j, vec3 P, vec3 N, vec3 V, float rough, float NV, bool water, float sheen, inout vec3 dif, inout vec3 spc){
  vec4 a = texelFetch(tLamp, ivec2(0, j), 0);
  float on = clamp((uM - a.w) / 14.0, 0.0, 1.0);
  if (on <= 0.0) return;
  // (no shadows here: a lamp over the road lights nothing under the road's own level, so the viaduct's lamps stay on its deck)
  if (!water && P.y < texelFetch(tLamp, ivec2(3, j), 0).x) return;
  vec4 c = texelFetch(tLamp, ivec2(2, j), 0);
  vec3 L0 = a.xyz - P; if (dot(L0, L0) > c.w * c.w) return;
  vec4 b = texelFetch(tLamp, ivec2(1, j), 0);
  vec3 L = a.xyz - P; float d2 = dot(L, L);
  float R2 = c.w * c.w; if (d2 > R2) return;
  vec3 l = L * inversesqrt(d2);
  float cone = b.w > -0.5 ? smoothstep(b.w, mix(b.w, 1.0, 0.45), dot(-l, b.xyz)) : 1.0;
  float fall = (1.0 - d2 / R2); fall *= fall;
  vec3 E = c.rgb * on * on * (3.0 - 2.0 * on) * cone * fall / (d2 + 6.0);
  float NL = max(dot(N, l), 0.0);
  dif += E * NL;
  vec3 h = normalize(l + V); float NH = max(dot(N, h), 0.0);
  float a2 = rough * rough; a2 *= a2;
  float dd = NH * NH * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * dd * dd);
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(h, V), 0.0), 5.0);
  spc += E * NL * D * F / max(4.0 * NV * NL, 0.05) * NL;
  if (sheen > 0.0) {   // (r17-8: a broad second lobe: the deck's continuous wet sheen between and along the pools)
    float b2 = 0.42 * 0.42; b2 *= b2; float d2 = NH * NH * (b2 - 1.0) + 1.0;
    spc += E * NL * (b2 / (3.14159 * d2 * d2)) * F * sheen / max(4.0 * NV * NL, 0.05) * NL;
  }
}
void main(){
  int kind = int(vInfo.x + 0.5);
  float d = vInfo.y, s = vInfo.z;
  vec3 N = normalize(vN), P = vW, V = normalize(uCamPos - P);
  if (dot(N, V) < 0.0) N = -N;   // (r17-2: the face toward the eye: winding is not consistent across the parts)
  vec3 alb = vCol; float rough = 0.6, wet = 0.0; vec3 emit = vec3(0.0); vec2 occ = vec2(0.0);
  vec2 su = vec2((dot(P.xz, uSlabAx.xy) - uSlab.x) / (uSlab.y - uSlab.x), (dot(P.xz, uSlabAx.zw) - uSlab.z) / (uSlab.w - uSlab.z));   // (the slab's map coordinates)
  float drawn = step(s, uM) * step(0.5, uM);
  if (kind == 0) {   // the road: wet asphalt, its lines, the kerbs on the corners
    float pud = fbm(P.xz * 0.045 + 3.1);
    rough = mix(0.22, 0.45, smoothstep(0.35, 0.7, pud));   // (r17-5: damp concrete, no metallic banding)
    emit += vec3(0.016, 0.0158, 0.0155);   // (r17-6: a faint fill so the concrete reads between the pools)
    wet = 1.0;
    float ad = abs(d);
    float edge = smoothstep(7.15, 7.3, ad) * (1.0 - smoothstep(7.55, 7.7, ad));
    alb = mix(vec3(0.115, 0.114, 0.112) * (0.8 + 0.4 * fn(P.xz * 0.21)) * (0.85 + 0.3 * fbm(P.xz * 0.6)), vec3(0.42, 0.41, 0.39), edge * 0.3 * (0.7 + 0.3 * fn(P.xz * 1.3)));
    float kerb = 0.0;   // (r17-5: no kerb stripes at this scale: they read as busy red dots)
    float stripe = step(0.5, fract(s / 3.0));
    alb = mix(alb, mix(vec3(0.16, 0.03, 0.022), vec3(0.2, 0.195, 0.185), stripe), kerb);
    rough = mix(rough, 0.3, kerb);
    alb = mix(alb, vec3(0.3, 0.295, 0.28), 0.2 * (1.0 - smoothstep(0.12, 0.22, ad)) * step(0.5, fract(s / 12.0)));   // (the centre dashes, worn)
    // the start line, across the road at the line
    float sl = min(abs(s), abs(s - uL));
    alb = mix(alb, vec3(0.36, 0.355, 0.34), (1.0 - smoothstep(0.9, 1.1, sl)) * step(ad, 7.2));
  } else if (kind == 1) {   // the barriers: concrete, a warm strip along their foot on the road side, lit once passed
    alb = vec3(0.42, 0.41, 0.395) * (0.88 + 0.24 * fn(P.xz * 0.5 + P.y)); rough = 0.8;
    emit += vec3(0.05, 0.049, 0.047) * (0.6 + 0.4 * max(N.y, 0.0));   // (r17-7: pale concrete that outlines the lap)
    float side = vInfo.w;   // (1 on the face toward the road)
    float h = P.y - (vInfo.y);
    emit += SOD * 0.0 * drawn * side;   // (r17-5: no strip: the parapets are concrete, lit by the lamps only)
  } else if (kind == 2 || kind == 3) {   // the deck's sides and the piers: concrete; the viaduct's piers lit from below once passed
    alb = vec3(0.26, 0.255, 0.245) * (0.88 + 0.24 * fn(P.xz * 0.6 + P.y * 0.4)); rough = 0.85;
    emit += vec3(0.02, 0.0195, 0.019);
    if (kind == 3) {
      float up = 1.0 - smoothstep(0.0, 1.0, (P.y - ${GROUND.toFixed(1)}) / max(vInfo.y, 1.0));
      emit += vec3(0.9, 0.88, 0.85) * 0.03 * step(s, uM) * (0.3 + 0.7 * up) * max(dot(N, normalize(vec3(V.x, 0.0, V.z))), 0.25);
      alb = vec3(0.4, 0.39, 0.375) * (0.88 + 0.24 * fn(P.xz * 0.7 + P.y * 0.3));
    }
  } else if (kind == 4) {   // the quay: dark concrete, damp in patches; the harbour's channel cut out of it
    vec2 q = P.xz - uChan.xy; vec2 dir = vec2(cos(uChan.z), sin(uChan.z));
    float along = dot(q, dir), across = dot(q, vec2(-dir.y, dir.x));
    if (abs(across) < uChan.w && along > -uChanL.x && along < uChanL.y) discard;
    float m = fbm(P.xz * 0.012);
    alb = vec3(0.135, 0.135, 0.14) * (0.97 + 0.06 * fn(P.xz * 0.9));
    // the model's shadow on its slab (the moon's) and the dark where it meets it
    occ = texture(tShadow, su).rg;
    rough = 0.75; wet *= 0.5;
    wet = 0.0; rough = 0.6;
  } else if (kind == 5) {   // the tunnel's roof: dark, its slots of light across it, lit as the racer runs under them
    alb = vec3(0.5, 0.49, 0.46) * (0.9 + 0.2 * fn(P.xz * 0.4)); rough = 0.75;
    // its roof slots: short slits across the roof, warm from the lights under it
    float slot = 1.0 - smoothstep(1.4, 1.9, abs(fract(s / 20.0) - 0.5) * 20.0);
    emit += vec3(1.0, 0.48, 0.14) * 0.14 * slot * step(abs(d), 5.0) * step(0.9, N.y) * step(s, uM) * uPlace[1].z;
  } else if (kind == 6) {   // the arch ribs: steel, floodlit once the racer is on the bridge
    alb = vec3(0.46, 0.47, 0.49); rough = 0.4;
    emit += vec3(1.0, 0.86, 0.7) * 0.025 * uPlace[2].z * (0.4 + 0.6 * max(-N.y, 0.0) + 0.3 * max(N.y, 0.0));
  } else if (kind == 9) {   // the lamp posts: galvanised steel
    alb = vec3(0.34, 0.34, 0.33); rough = 0.45;
  } else if (kind == 8) {   // the slab's sides: the model's base, falling into the dark
    alb = vec3(0.02, 0.019, 0.018); rough = 0.9;
    emit += vec3(0.012, 0.013, 0.016) * smoothstep(${GROUND.toFixed(1)} - 2.0, ${GROUND.toFixed(1)}, P.y);
  } else if (kind == 10) {   // the landmarks' concrete (the tunnel shell, the quay walls, the coping): from the model
    alb = vCol * (0.9 + 0.2 * fn(P.xz * 0.35 + P.y * 0.2)); rough = vInfo.w;
    emit += vCol * 0.09;   // (r17-9: pale cast concrete that reads in the dark)
  } else if (kind == 11) {   // the tunnel's vents: their emission from the model, lit as the racer runs under them
    alb = vec3(0.02); rough = 0.6;
    emit += vCol * 0.16 * step(s, uM) * uPlace[1].z;   // (r17-9: the vents glow, warm, not a stripe)
  } else if (kind == 12) {   // the arch's pale steel: from the model, floodlit once the racer is on the bridge
    alb = vCol; rough = vInfo.w;
    emit += vCol * (0.05 + 0.07 * uPlace[2].z);
  } else if (kind == 7) {   // the harbour's water: black, glassy
    alb = vec3(0.004, 0.005, 0.006); rough = 0.14; wet = 0.7;
    N = vec3(0.0, 1.0, 0.0);   // (a still harbour: one smooth dark surface, only the lamps' soft streaks on it)
    emit += vec3(0.0035, 0.0055, 0.0105);   // (r17-8: deep navy, a touch under the slab)
  }
  float NV = max(dot(N, V), 1e-3);
  vec3 dif = vec3(0.0), spc = vec3(0.0);
  // (the quay and the slab's sides are never lamp-lit (each lamp's floor is over the quay): no loop there, most of the screen)
  if (kind != 4 && kind != 8) for (int j = 0; j < 256; j++) { if (j >= uNL) break; lamp(j, P, N, V, rough, NV, kind == 7, kind == 0 ? 3.0 : 0.0, dif, spc); }
  if (kind == 0) spc *= 0.5;   // (the quay beside the road: its spill kept soft, so no pool reads as a blob off the deck)
  // the racer's light: a hot pool round it and its lamps' beam on the road ahead
  {
    vec3 L = uTip - P; float d2 = dot(L, L);
    vec3 l = L * inversesqrt(d2);
    float beam = smoothstep(0.55, 0.92, dot(-l, uTipDir)) * 1.6 + 0.35;
    vec3 E = vec3(1.0, 0.86, 0.68) * uTipK * 5200.0 * beam / (d2 + 12.0) * (1.0 - smoothstep(900.0, 6400.0, d2));
    float NL = max(dot(N, l), 0.0);
    dif += E * NL;
    vec3 h = normalize(l + V); float NH = max(dot(N, h), 0.0); float a2 = rough * rough; a2 *= a2; float dd = NH * NH * (a2 - 1.0) + 1.0;
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(h, V), 0.0), 5.0);
    spc += E * NL * (a2 / (3.14159 * dd * dd)) * F / max(4.0 * NV, 0.05);
  }
  // the night: a faint cool sky over everything (so the relief reads before a lamp is on), its sheen on the wet
  vec3 sky = vec3(0.016, 0.019, 0.027);
  // a faint cool moon from the harbour's side, so the model's relief (deck sides, piers, the slab) reads in the dark
  vec3 moon = vec3(0.18, 0.18, 0.19) * max(dot(N, normalize(vec3(-0.45, 0.75, -0.5))), 0.0) * (1.0 - 0.6 * occ.x);
  vec3 c = alb * (dif + moon + sky * (0.55 + 0.45 * N.y) * (1.0 - 0.7 * occ.y)) + emit;
  if (kind == 4 || kind == 7) {   // (r17-5: the lit deck's soft reflection on the slab and the water, where the racer has passed)
    float st = texture(tStation, su).r * uL;
    float g = texture(tShadow, su).b * smoothstep(st, st + 30.0, uM) * step(0.5, uM);
    c += vec3(1.0, 0.55, 0.22) * g * (kind == 7 ? 0.04 : 0.012);
  }
  if (kind == 7) {   // (the moon's sheen on the water)
    vec3 lm = normalize(vec3(-0.45, 0.75, -0.5)), hm = normalize(lm + V); float r2 = (kind == 7 ? 0.2 : 0.36); r2 = r2 * r2 * r2 * r2;
    float dm = max(dot(N, hm), 0.0) * max(dot(N, hm), 0.0) * (r2 - 1.0) + 1.0;
    c += vec3(0.13, 0.145, 0.185) * 0.03 * (r2 / (3.14159 * dm * dm)) * (kind == 7 ? 1.0 : wet) * (1.0 - 0.85 * occ.x);
  }
  float Fv = 0.02 + 0.98 * pow(1.0 - NV, 5.0);
  c += (spc + sky * 1.6 * Fv) * mix(0.35, 1.0, wet);
  oc = vec4(c * uGain, 1.0);
}`.replace(/HALF_/g, `${(HALF + 0.05).toFixed(2)}`);

// the lamps' heads: a point each, warm and over the bloom's threshold once on
const LVS = `in float aS; in float aSize; in vec3 aC; uniform float uM, uDpr; out vec3 vC; out float vOn;
void main(){ vOn = clamp((uM - aS) / 14.0, 0.0, 1.0); vC = aC; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); gl_PointSize = aSize * uDpr; }`;
const LFS = `precision highp float; out vec4 oc; in vec3 vC; in float vOn; uniform float uGain;
void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard;
  float k = exp(-r * 3.0); vec3 off = vec3(0.03, 0.028, 0.026);
  oc = vec4(mix(off * k, vC * (3.6 * k + 0.6 * (1.0 - r)), vOn * vOn * (3.0 - 2.0 * vOn)) * uGain, 1.0); }`;
// the racer's light: one hot point with a soft core
const TFS = `precision highp float; out vec4 oc; uniform float uK, uGain;
void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard;
  float core = exp(-r * 26.0), halo = exp(-r * 5.0) * (1.0 - r);
  oc = vec4(vec3(1.0, 0.9, 0.75) * (core * 60.0 + halo * 3.5) * uK * uGain, 1.0); }`;
const TVS = `uniform float uDpr, uSize; void main(){ gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); gl_PointSize = uSize * uDpr; }`;

export function makeLapScene(stage, { track: T, fixtures, places, landmarks = null, reduced = false }) {
  const cam = planCamera(T);
  const N = T.count, step = T.step, L = T.length;
  // the centreline in three's world: x, height, -y
  const C = (i) => { i = ((i % N) + N) % N; return [T.x[i], GROUND + (T.z[i] - GROUND) * VX, -T.y[i]]; };
  const tan = (i) => { i = ((i % N) + N) % N; const l = Math.hypot(T.tx[i], T.ty[i]) || 1; return [T.tx[i] / l, 0, -T.ty[i] / l]; };
  const left = (i) => { const t = tan(i); return [t[2], 0, -t[0]]; };   // (the track's left, in three's world)
  // a point across the road: d m to the left (negative: right), on the banked road
  const across = (i, d0) => { const d = d0 * WS, c = C(i), l = left(i), b = T.bank[((i % N) + N) % N]; return [c[0] + l[0] * d * Math.cos(b), c[1] - d * Math.sin(b), c[2] + l[2] * d * Math.cos(b)]; };
  const kAbs = (i) => Math.abs(T.k[((i % N) + N) % N]);

  const P = [], Nn = [], I = [], Cc = [], idx = [];
  const vtx = (p, n, info, col = [0, 0, 0]) => { P.push(...p); Nn.push(...n); I.push(...info); Cc.push(...col); return P.length / 3 - 1; };
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  // the deck's foot: on the quay, or a deck's thickness under the road where it stands on piers
  const foot = (i) => { const z = C(i)[1], h = z - GROUND, u = Math.min(1, Math.max(0, (h - 4) / 2)); return GROUND + (z - DECK - GROUND) * u; };
  // the road (across 9.2 m each side: the kerb's band outside the 8 m), the barriers, the deck's sides
  const W2 = HALF + 1.2;
  const strip = (dA, dB, kind, extra = () => 0) => {   // a ribbon along the lap between two offsets
    const base = P.length / 3;
    for (let i = 0; i <= N; i++) {
      const a = across(i, dA), b = across(i, dB), s = i * step;
      const n = norm(cross(sub(across(i + 1, 0), across(i - 1, 0)), sub(a, b)));
      const up = n[1] < 0 ? n.map((v) => -v) : n;
      vtx(a, up, [kind, dA, s, extra(i)]); vtx(b, up, [kind, dB, s, extra(i)]);
    }
    for (let i = 0; i < N; i++) quad(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
  };
  strip(W2, -W2, 0, (i) => kAbs(i));
  // a wall along the lap at offset d, from the road up h m (barriers) or from the road down to the deck's foot (sides)
  const wall = (d, kind, top, bot, info4) => {
    const base = P.length / 3;
    for (let i = 0; i <= N; i++) {
      const p = across(i, d), l = left(i), s = i * step, sg = Math.sign(d);
      const n = [l[0] * sg, 0, l[2] * sg];
      vtx([p[0], top(i, p), p[2]], n, [kind, p[1], s, info4]); vtx([p[0], bot(i, p), p[2]], n, [kind, p[1], s, info4]);
    }
    for (let i = 0; i < N; i++) quad(base + i * 2, base + i * 2 + 2, base + i * 2 + 3, base + i * 2 + 1);
  };
  for (const sg of [1, -1]) {
    const dIn = sg * (W2 + 0.2), dOut = sg * (W2 + 1.2), h = 3.0;
    wall(dIn, 1, (i, p) => p[1] + h, (i, p) => p[1], 1);              // (its face to the road: the strip of light at its foot)
    wall(dOut, 1, (i, p) => p[1] + h, (i, p) => p[1] - 0.2, 0);       // (its outer face)
    // its top
    const base = P.length / 3;
    for (let i = 0; i <= N; i++) { const a = across(i, dIn), b = across(i, dOut), s = i * step; vtx([a[0], a[1] + h, a[2]], [0, 1, 0], [1, a[1], s, 0]); vtx([b[0], b[1] + h, b[2]], [0, 1, 0], [1, b[1], s, 0]); }
    for (let i = 0; i < N; i++) quad(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
    wall(dOut, 2, (i, p) => p[1] - 0.2, (i) => foot(i), 0);           // (the deck's side, down to its foot)
  }
  // the viaduct's piers: every 16 m where the deck stands clear of the quay
  const box = (cx, cy0, cy1, cz, hx, hz, ang, kind, info) => {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const pt = (x, z, y) => [cx + x * ca - z * sa, y, cz + x * sa + z * ca];
    const faces = [[[1, 0], [hx, -hz], [hx, hz]], [[-1, 0], [-hx, hz], [-hx, -hz]], [[0, 1], [hx, hz], [-hx, hz]], [[0, -1], [-hx, -hz], [hx, -hz]]];
    for (const [[nx, nz], [x0, z0], [x1, z1]] of faces) {
      const n = [nx * ca - nz * sa, 0, nx * sa + nz * ca];
      const a = vtx(pt(x0, z0, cy1), n, info), b = vtx(pt(x1, z1, cy1), n, info), c = vtx(pt(x1, z1, cy0), n, info), d = vtx(pt(x0, z0, cy0), n, info);
      quad(a, b, c, d);
    }
    const a = vtx(pt(-hx, -hz, cy1), [0, 1, 0], info), b = vtx(pt(hx, -hz, cy1), [0, 1, 0], info), c = vtx(pt(hx, hz, cy1), [0, 1, 0], info), d = vtx(pt(-hx, hz, cy1), [0, 1, 0], info);
    quad(a, b, c, d);
    void kind;
  };
  for (let s = 12; s < L; s += 24) {
    const i = Math.round(s / step), z = C(i)[1];
    if (z - DECK - GROUND < 1.5) continue;
    const t = tan(i), ang = Math.atan2(t[2], t[0]), c = C(i);
    const top = z - DECK - (W2 - 1.0) * WS * Math.abs(Math.sin(T.bank[i]));   // (under the banked deck's lower edge)
    box(c[0], GROUND, top - 3.2, c[2], 3.0, 3.0, ang, 3, [3, top - GROUND, s, 0]);
    box(c[0], top - 3.2, top, c[2], 4.0, (W2 - 1.0) * WS, ang, 3, [3, top - GROUND, s, 0]);
  }
  // the tunnel's roof over its stretch: the landmark model (public/lap/landmarks.glb) when it loaded, else this box
  const [ta, tb] = places.tunnel, [ba, bb] = places.bridge;
  if (!landmarks) {
    const i0 = Math.round(ta / step), i1 = Math.round(tb / step), base = P.length / 3;
    for (let i = i0; i <= i1; i++) {
      const s = i * step, a = across(i, W2 + 3.0), b = across(i, -(W2 + 3.0)), y = C(i)[1] + 24;
      vtx([a[0], y, a[2]], [0, 1, 0], [5, W2 + 3.0, s, 0]); vtx([b[0], y, b[2]], [0, 1, 0], [5, -(W2 + 3.0), s, 0]);
    }
    for (let i = 0; i < i1 - i0; i++) quad(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
    // its portals: a lintel over each mouth, the mouth dark under it
    for (const [i, sg] of [[i0, -1], [i1, 1]]) {
      const t = tan(i), n = [t[0] * sg, 0, t[2] * sg], a = across(i, W2 + 3.0), b = across(i, -(W2 + 3.0)), y = C(i)[1];
      quad(vtx([a[0], y + 24, a[2]], n, [5, 99, i * step, 0]), vtx([b[0], y + 24, b[2]], n, [5, 99, i * step, 0]), vtx([b[0], y + 15, b[2]], n, [5, 99, i * step, 0]), vtx([a[0], y + 15, a[2]], n, [5, 99, i * step, 0]));
    }
    // its sides: from the roof down to the road, over the tunnel only
    for (const sg of [1, -1]) {
      const b0 = P.length / 3, l0 = i1 - i0;
      for (let i = i0; i <= i1; i++) {
        const p = across(i, sg * (W2 + 3.0)), l = left(i), s = i * step, y = C(i)[1];
        vtx([p[0], y + 24, p[2]], [l[0] * sg, 0, l[2] * sg], [5, 99, s, 0]); vtx([p[0], y - 0.2, p[2]], [l[0] * sg, 0, l[2] * sg], [5, 99, s, 0]);
      }
      for (let i = 0; i < l0; i++) quad(b0 + i * 2, b0 + i * 2 + 2, b0 + i * 2 + 3, b0 + i * 2 + 1);
    }
  }
  // the bridge's two arch ribs (the fallback for the model's lattice arch)
  if (!landmarks) {
    const i0 = Math.round(ba / step), i1 = Math.round(bb / step);
    for (const sg of [1, -1]) {
      const base = P.length / 3, n = i1 - i0;
      for (let i = i0; i <= i1; i++) {
        const u = (i - i0) / n, s = i * step, h = 64 * Math.sin(Math.PI * u);
        const p = across(i, sg * (W2 + 1.0)), l = left(i);
        for (const [dx, dy] of [[-1.4, 1.8], [1.4, 1.8], [1.4, -1.8], [-1.4, -1.8]]) vtx([p[0] + l[0] * dx * sg, p[1] + h + dy, p[2] + l[2] * dx * sg], norm([l[0] * dx * sg, dy, l[2] * dx * sg]), [6, 0, s, 0]);
      }
      for (let i = 0; i < n; i++) for (let f = 0; f < 4; f++) { const a = base + i * 4, b = base + (i + 1) * 4; quad(a + f, b + f, b + ((f + 1) % 4), a + ((f + 1) % 4)); }
      for (let i = i0 + 8; i < i1; i += 8) {
        const u = (i - i0) / n, h = 64 * Math.sin(Math.PI * u), p = across(i, sg * (W2 + 1.0)), t = tan(i);
        if (sg > 0 && h > 46) { const c0 = C(i); box(c0[0], c0[1] + h - 1.2, c0[1] + h + 1.2, c0[2], 1.2, (W2 + 1.0) * WS, Math.atan2(t[2], t[0]), 6, [6, 0, i * step, 0]); }
        if (h > 1.2) box(p[0], p[1], p[1] + h, p[2], 0.7, 0.7, Math.atan2(t[2], t[0]), 6, [6, 0, i * step, 0]);
      }
    }
  }
  // the quay and the harbour's channel under the bridge
  const im = Math.round((ba + bb) / 2 / step), cm = C(im), tm = tan(im);
  const chanAng = Math.atan2(-tm[0], tm[2]);   // (the channel runs across the bridge: along the road's left)
  const chanHalf = (bb - ba) / 2 - 6;
  let SL = null, chanL = [1e4, 1e4];
  {
    // the model's slab: a box round the lap, square to its main straight, 70 m of quay past the lap on every side, its
    // sides falling 14 m into the dark (the void past it is the page's black)
    const t0 = tan(0), ux = [t0[0], t0[2]], uz = [-t0[2], t0[0]];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let i = 0; i < N; i++) { const c = C(i), u = c[0] * ux[0] + c[2] * ux[1], v = c[0] * uz[0] + c[2] * uz[1]; a0 = Math.min(a0, u); a1 = Math.max(a1, u); b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    const MG = 70; a0 -= MG; a1 += MG; b0 -= MG; b1 += MG;
    SL = { ux, uz, a0, a1, b0, b1 };
    const sp = (u, v, y) => [ux[0] * u + uz[0] * v, y, ux[1] * u + uz[1] * v];
    const a = vtx(sp(a0, b0, GROUND), [0, 1, 0], [4, 0, 0, 0]), b = vtx(sp(a1, b0, GROUND), [0, 1, 0], [4, 0, 0, 0]);
    const c = vtx(sp(a1, b1, GROUND), [0, 1, 0], [4, 0, 0, 0]), d = vtx(sp(a0, b1, GROUND), [0, 1, 0], [4, 0, 0, 0]);
    quad(a, d, c, b);
    const DEEP = GROUND - 14, corners = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
    for (let e = 0; e < 4; e++) {
      const [u0, v0] = corners[e], [u1, v1] = corners[(e + 1) % 4];
      const mu = (u0 + u1) / 2 - (a0 + a1) / 2, mv = (v0 + v1) / 2 - (b0 + b1) / 2, l = Math.hypot(mu, mv) || 1;
      const n = norm([ux[0] * mu / l + uz[0] * mv / l, 0, ux[1] * mu / l + uz[1] * mv / l]);
      quad(vtx(sp(u0, v0, GROUND), n, [8, 0, 0, 0]), vtx(sp(u1, v1, GROUND), n, [8, 0, 0, 0]), vtx(sp(u1, v1, DEEP), n, [8, 0, 0, 0]), vtx(sp(u0, v0, DEEP), n, [8, 0, 0, 0]));
    }
    // the channel, out to the slab's edges both ways
    const dir = [Math.cos(chanAng), Math.sin(chanAng)], nrm = [-dir[1], dir[0]], W = 7.5;
    const cu = cm[0] * ux[0] + cm[2] * ux[1], cv = cm[0] * uz[0] + cm[2] * uz[1], du = dir[0] * ux[0] + dir[1] * ux[1], dv = dir[0] * uz[0] + dir[1] * uz[1];
    const exit = (sg) => Math.min(...[[du, cu, a0, a1], [dv, cv, b0, b1]].map(([dd, c0, lo, hi]) => (Math.abs(dd) < 1e-6 ? 1e5 : ((sg * dd > 0 ? hi : lo) - c0) / (sg * dd))));
    let Lp = exit(1), Ln = exit(-1);
    for (let i = 0; i < N; i++) {
      const sI = i * step; if (sI > ba - 40 && sI < bb + 40) continue;
      const c = C(i), qx = c[0] - cm[0], qz = c[2] - cm[2], u = qx * dir[0] + qz * dir[1], v = qx * nrm[0] + qz * nrm[1];
      if (Math.abs(v) < chanHalf + 16) { if (u > 0) Lp = Math.min(Lp, u - 26); else Ln = Math.min(Ln, -u - 26); }
    }
    chanL = [Ln, Lp];
    const pw = (u, v, y) => [cm[0] + dir[0] * u + nrm[0] * v, y, cm[2] + dir[1] * u + nrm[1] * v];
    const wy = GROUND - W;
    if (!landmarks) {   // (the fallback for the model's quay walls and water)
    const w0 = vtx(pw(-Ln, -chanHalf, wy), [0, 1, 0], [7, 0, 0, 0]), w1 = vtx(pw(Lp, -chanHalf, wy), [0, 1, 0], [7, 0, 0, 0]);
    const w2 = vtx(pw(Lp, chanHalf, wy), [0, 1, 0], [7, 0, 0, 0]), w3 = vtx(pw(-Ln, chanHalf, wy), [0, 1, 0], [7, 0, 0, 0]);
    quad(w0, w3, w2, w1);
    for (const sg of [1, -1]) {   // (the channel's quay walls)
      const n = [nrm[0] * -sg, 0, nrm[1] * -sg];
      const a2 = vtx(pw(-Ln, sg * chanHalf, GROUND), n, [2, 0, 0, 0]), b2 = vtx(pw(Lp, sg * chanHalf, GROUND), n, [2, 0, 0, 0]);
      const c2 = vtx(pw(Lp, sg * chanHalf, wy), n, [2, 0, 0, 0]), d2 = vtx(pw(-Ln, sg * chanHalf, wy), n, [2, 0, 0, 0]);
      quad(a2, b2, c2, d2);
    }
    for (const [u, sg] of [[Lp, 1], [-Ln, -1]]) {   // (its closed ends)
      const n = [-dir[0] * sg, 0, -dir[1] * sg];
      quad(vtx(pw(u, -chanHalf, GROUND), n, [2, 0, 0, 0]), vtx(pw(u, chanHalf, GROUND), n, [2, 0, 0, 0]), vtx(pw(u, chanHalf, wy), n, [2, 0, 0, 0]), vtx(pw(u, -chanHalf, wy), n, [2, 0, 0, 0]));
    }
    }
  }

  // the lamps: the game's fixtures, each at its station on the lap (the nearest point of the centreline); a gantry's six
  // bars as one lamp
  const KIND = { post: [1.5, 24, 1.0], mast: [0.1, 36, 1.6], gantry_bar: [1.3, 22, 1.0], tunnel_bar: [0.4, 16, 0], grandstand_roof: [0.6, 30, 1.3], pitwall_stand: [0.5, 18, 1.0], garage_bar: [0.6, 18, 1.0] };
  const near = (x, z) => { let bi = 0, bd = Infinity; for (let i = 0; i < N; i++) { const d = (T.x[i] - x) ** 2 + (-T.y[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } } return bi * step; };
  const lamps = [];
  const groups = new Map();
  for (const f of fixtures) {
    const [kind, lum, cone, x, y, z, dx, dy, dz, r, g, b] = f;
    if (!KIND[kind]) continue;
    const key = kind === 'gantry_bar' ? `g${Math.round(x / 6)},${Math.round(z / 6)}` : null;
    if (key && groups.has(key)) { const q = groups.get(key); q.n++; q.x += x; q.y += y; q.z += z; continue; }
    const o = { kind, lum, cone, x, y, z, dx, dy, dz, r, g, b, n: 1 };
    if (key) groups.set(key, o);
    lamps.push(o);
  }
  for (const o of lamps) if (o.n > 1) { o.x /= o.n; o.y /= o.n; o.z /= o.n; o.lum *= o.n; }
  for (const o of lamps) {   // (each lamp at its place across the wider deck and PH times its height over the road)
    o.s = near(o.x, o.z); const ri = Math.round(o.s / step) % N, c = C(ri);
    const lf = left(ri); o.shown = o.kind !== 'post' || ((o.x - T.x[ri]) * lf[0] + (o.z + T.y[ri]) * lf[2]) > 0;   // (r17-6: posts drawn on one side only, to declutter)
    o.x = c[0] + (o.x - T.x[ri]) * WS; o.z = c[2] + (o.z + T.y[ri]) * WS; o.y = c[1] + (o.y - T.z[ri]) * PH;
    // (r17-6: a post's light aimed down the middle of the deck: its pool on the road, not on the parapet; pole and head stay at the edge)
    const aim = o.kind === 'post' ? 0.6 : 1; o.lx = c[0] + (o.x - c[0]) * aim; o.lz = c[2] + (o.z - c[2]) * aim;
  }
  const NL = lamps.length;
  const poleBase = P.length / 3;
  for (const o of lamps) {
    if (o.kind !== 'post' || !o.shown) continue;
    const i = Math.round(o.s / step), y0 = Math.min(C(i)[1], o.y - 2) - 0.2, r = o.kind === 'mast' ? 0.6 : 0.45;
    box(o.x, y0, o.y, o.z, r, r, 0, 9, [9, 0, o.s, 0]);
  }
  void poleBase;
  // the landmarks (r17-8, public/lap/landmarks.glb): the tunnel shell and its vents, the lattice arch, the quay
  // walls and the water, modelled on the same stylised track and lit here by the same lamps: each material's
  // base colour, roughness and emission come from the GLB
  if (landmarks) {
    const KINDS = { lm_tunnel_concrete: 10, lm_quay_concrete: 10, lm_quay_coping: 10, lm_tunnel_vent: 11, lm_bridge_steel: 12, lm_harbour_water: 7 };
    const nearIn = (x, z, a, b) => { let bi = a, bd = Infinity; for (let i = a; i <= b; i++) { const c = C(i), d = (c[0] - x) ** 2 + (c[2] - z) ** 2; if (d < bd) { bd = d; bi = i; } } return bi * step; };
    const rT = [Math.round(ta / step) - 3, Math.round(tb / step) + 3], rB = [Math.round(ba / step) - 3, Math.round(bb / step) + 3];
    landmarks.updateMatrixWorld(true);
    landmarks.traverse((m) => {
      if (!m.isMesh) return;
      const kind = KINDS[m.material?.name]; if (kind == null) return;
      const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
      const pos = g.attributes.position, nor = g.attributes.normal, mat = m.material;
      const col = kind === 11 ? mat.emissive.clone().multiplyScalar(mat.emissiveIntensity ?? 1) : mat.color;
      const base = P.length / 3;
      for (let v = 0; v < pos.count; v++) {
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        const s = kind === 11 ? nearIn(x, z, rT[0], rT[1]) : kind === 12 ? nearIn(x, z, rB[0], rB[1]) : 0;
        vtx([x, y, z], [nor.getX(v), nor.getY(v), nor.getZ(v)], [kind, 0, s, mat.roughness ?? 0.7], [col.r, col.g, col.b]);
      }
      const ix = g.index ? g.index.array : null;
      if (ix) for (let k = 0; k < ix.length; k++) idx.push(base + ix[k]);
      else for (let k = 0; k < pos.count; k++) idx.push(base + k);
      g.dispose();
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(I, 4));
  geo.setAttribute('aCol', new THREE.Float32BufferAttribute(Cc, 3));
  geo.setIndex(idx);
  const data = new Float32Array(4 * NL * 4);
  lamps.forEach((o, j) => {
    const [pw, rad] = KIND[o.kind], cosO = o.cone > 1 ? Math.cos(Math.min(o.kind === 'post' ? 60 : 85, o.cone) * Math.PI / 180) : -1;
    const dl = Math.hypot(o.dx, o.dy, o.dz) || 1;
    data.set([o.lx ?? o.x, o.y, o.lz ?? o.z, o.s], (j * 4) * 4);
    const ri = Math.round(o.s / step), floor = Math.max(C(ri)[1] - 1.0 - W2 * WS * Math.abs(Math.sin(T.bank[ri])), GROUND + 0.05);   // (the deck's lowest edge, never under the quay: the quay is never lamp-lit)
    data.set([floor, 0, 0, 0], (j * 4 + 3) * 4);
    data.set([o.dx / dl, o.dy / dl, o.dz / dl, cosO], (j * 4 + 1) * 4);
    const wr = 1.0, wg = o.kind === 'post' ? 0.62 : 0.75 * o.g + 0.25 * 0.62, wb = o.kind === 'post' ? 0.3 : 0.75 * o.b + 0.25 * 0.3;   // (the posts: high-pressure sodium, amber)   // (high-pressure sodium: warmer, whiter than the fixture's own orange)
    data.set([wr * pw * o.lum * 0.55, wg * pw * o.lum * 0.55, wb * pw * o.lum * 0.55, o.kind === 'post' ? 36 : rad + 10], (j * 4 + 2) * 4);   // (r17-6: a short reach: each post its own pool, dark between)
  });
  // the model's shadow on its slab, drawn once (r17-2): the moon's (the deck, its parapets and the piers, each point thrown
  // away from the moon by its height over the quay) in red, and the contact dark round the deck's footprint in green
  const shadowTex = (() => {
    const MW = 1024, MH = Math.max(64, Math.round(MW * (SL.b1 - SL.b0) / (SL.a1 - SL.a0)));
    const cv = document.createElement('canvas'); cv.width = MW; cv.height = MH;
    const g = cv.getContext('2d'), pxm = MW / (SL.a1 - SL.a0);
    const toPx = (x, z) => [((x * SL.ux[0] + z * SL.ux[1]) - SL.a0) * pxm, ((x * SL.uz[0] + z * SL.uz[1]) - SL.b0) * pxm];
    const Lm = norm([-0.45, 0.75, -0.5]), kx = -Lm[0] / Lm[1], kz = -Lm[2] / Lm[1];
    g.fillStyle = '#000'; g.fillRect(0, 0, MW, MH); g.lineCap = 'round'; g.lineJoin = 'round';
    const line = (fn, w, col, blur) => {
      g.filter = `blur(${blur}px)`; g.strokeStyle = col; g.lineWidth = w * pxm; g.beginPath();
      for (let i = 0; i <= N; i++) { const [x, y] = fn(i); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    };
    g.globalCompositeOperation = 'lighter';
    line((i) => { const c = C(i), h = c[1] - GROUND; return toPx(c[0] + kx * h, c[2] + kz * h); }, (2 * W2 + 2.4) * WS, 'rgba(255,0,0,0.9)', 3);
    line((i) => { const c = C(i); return toPx(c[0], c[2]); }, 2 * W2 * WS + 9, 'rgba(0,255,0,0.55)', 9);
    line((i) => { const c = C(i); return toPx(c[0], c[2]); }, 2 * W2 * WS + 14, 'rgba(0,0,255,0.8)', 8);   // (the lit deck's glow on the slab and water)
    g.filter = 'blur(2px)'; g.strokeStyle = 'rgba(255,0,0,0.8)';
    for (let si = 12; si < L; si += 24) {
      const i = Math.round(si / step), c = C(i), h = c[1] - DECK - GROUND; if (h < 1.5) continue;
      const [x0, y0] = toPx(c[0], c[2]), [x1, y1] = toPx(c[0] + kx * h, c[2] + kz * h);
      g.lineWidth = 6 * pxm; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    g.filter = 'none';
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  })();
  // the station under each point of the slab (r17-5), so the deck's glow there comes on as the racer passes: the lap drawn
  // in segments, each its station's share of the lap in red, wide enough to hold the glow, no blur
  const stationTex = (() => {
    const MW = 512, MH = Math.max(32, Math.round(MW * (SL.b1 - SL.b0) / (SL.a1 - SL.a0)));
    const cv = document.createElement('canvas'); cv.width = MW; cv.height = MH;
    const g = cv.getContext('2d'), pxm = MW / (SL.a1 - SL.a0);
    const toPx = (x, z) => [((x * SL.ux[0] + z * SL.ux[1]) - SL.a0) * pxm, ((x * SL.uz[0] + z * SL.uz[1]) - SL.b0) * pxm];
    g.fillStyle = '#fff'; g.fillRect(0, 0, MW, MH); g.lineCap = 'butt'; g.lineJoin = 'round'; g.lineWidth = (2 * W2 * WS + 60) * pxm;
    for (let i = 0; i < N; i += 4) {
      const v = Math.min(255, Math.floor((i * step / L) * 255)); g.strokeStyle = `rgb(${v},0,0)`;
      const a = C(i), b = C(Math.min(N, i + 5)), [x0, y0] = toPx(a[0], a[2]), [x1, y1] = toPx(b[0], b[2]);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
    return t;
  })();
  const tLamp = new THREE.DataTexture(data, 4, NL, THREE.RGBAFormat, THREE.FloatType);
  tLamp.minFilter = tLamp.magFilter = THREE.NearestFilter; tLamp.needsUpdate = true;

  const U = {
    tLamp: { value: tLamp }, uNL: { value: NL }, uM: { value: 0 }, uL: { value: L }, uT: { value: 0 }, uGain: { value: 1 },
    uTip: { value: new THREE.Vector3() }, uTipDir: { value: new THREE.Vector3(1, 0, 0) }, uTipK: { value: 0 }, uCamPos: { value: new THREE.Vector3() },
    uPlace: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uChan: { value: new THREE.Vector4(cm[0], cm[2], chanAng, chanHalf) },
    uChanL: { value: new THREE.Vector2(chanL[0], chanL[1]) }, tShadow: { value: shadowTex }, tStation: { value: stationTex }, uSlab: { value: new THREE.Vector4(SL.a0, SL.a1, SL.b0, SL.b1) }, uSlabAx: { value: new THREE.Vector4(SL.ux[0], SL.ux[1], SL.uz[0], SL.uz[1]) },
  };
  const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, uniforms: U, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;

  // the lamps' heads
  const lg = new THREE.BufferGeometry();
  const SIZE = { post: 3.2, mast: 0, gantry_bar: 2.2, tunnel_bar: 0, grandstand_roof: 0, pitwall_stand: 0, garage_bar: 0 };
  const heads = lamps.filter((o) => SIZE[o.kind] > 0 && o.shown !== false);
  lg.setAttribute('position', new THREE.Float32BufferAttribute(heads.flatMap((o) => [o.x, o.y, o.z]), 3));
  lg.setAttribute('aS', new THREE.Float32BufferAttribute(heads.map((o) => o.s), 1));
  lg.setAttribute('aSize', new THREE.Float32BufferAttribute(heads.map((o) => SIZE[o.kind]), 1));
  lg.setAttribute('aC', new THREE.Float32BufferAttribute(heads.flatMap((o) => [1.0, 0.56, 0.22]), 3));
  const LU = { uM: U.uM, uDpr: { value: 1 }, uGain: U.uGain };
  const lmat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: LVS, fragmentShader: LFS, uniforms: LU, depthWrite: false });
  const pts = new THREE.Points(lg, lmat); pts.frustumCulled = false;
  // the racer's light
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const TU = { uK: { value: 0 }, uDpr: LU.uDpr, uSize: { value: 26 }, uGain: U.uGain };
  const tmat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: TVS, fragmentShader: TFS, uniforms: TU, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true });
  const tip = new THREE.Points(tg, tmat); tip.frustumCulled = false; tip.renderOrder = 2;

  const scene = new THREE.Scene(); scene.add(mesh, pts, tip);
  const camera = new THREE.PerspectiveCamera();
  camera.matrixAutoUpdate = false; camera.matrixWorldAutoUpdate = false;
  camera.matrixWorldInverse.copy(cam.view4); camera.matrixWorld.copy(cam.view4).invert();
  U.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
  const NEAR = 500, FAR = 3200;

  // a station's point on the road (interpolated), and the road's direction there
  const at = (m) => {
    const f = ((m % L) + L) % L / step, i = Math.floor(f), u = f - i;
    const a = C(i), b = C(i + 1), ta = tan(i), tb = tan(i + 1);
    return { p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], t: norm([ta[0] + (tb[0] - ta[0]) * u, 0, ta[2] + (tb[2] - ta[2]) * u]) };
  };
  const pl = [places.viaduct, places.tunnel, places.bridge];
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  return {
    scene, camera, lamps: NL, cam,
    // m: the metres drawn; rect: the plan's view box on screen (css px); info: the stage's size
    update({ m, rect, info, fade = 0 }) {
      const { cssW, cssH, dpr } = info;
      const a = (2 * rect.w * cam.k) / (1600 * cssW), b = (2 * rect.h * cam.k) / (900 * cssH);
      const offX = (2 * (rect.left + (rect.w * cam.ox) / 1600)) / cssW - 1, offY = 1 - (2 * (rect.top + (rect.h * cam.oy) / 900)) / cssH;
      camera.projectionMatrix.set(a, 0, -offX, 0, 0, b, -offY, 0, 0, 0, -(FAR + NEAR) / (FAR - NEAR), (-2 * FAR * NEAR) / (FAR - NEAR), 0, 0, -1, 0);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      U.uM.value = m;
      const t = at(Math.min(m, L - 0.01));
      U.uTip.value.set(t.p[0], t.p[1] + 1.2, t.p[2]); U.uTipDir.value.set(t.t[0], -0.08, t.t[2]).normalize();
      const tk = ss(0, 12, m) * (1 - ss(L - 30, L, m));
      U.uTipK.value = tk; TU.uK.value = tk;
      tip.position.set(t.p[0], t.p[1] + 1.4, t.p[2]); tip.updateMatrixWorld();
      pl.forEach((r, i) => U.uPlace.value[i].set(r[0], r[1], ss(r[0], r[0] + 40, m), 0));
      LU.uDpr.value = dpr; TU.uSize.value = 26 * Math.min(1.4, Math.max(0.7, rect.w / 1800));
      U.uGain.value = 1 - 0.55 * fade;
    },
    render(r, target) { r.setRenderTarget(target); r.render(scene, camera); },
    dispose() { shadowTex.dispose(); stationTex.dispose(); geo.dispose(); mat.dispose(); lg.dispose(); lmat.dispose(); tg.dispose(); tmat.dispose(); tLamp.dispose(); },
  };
}
