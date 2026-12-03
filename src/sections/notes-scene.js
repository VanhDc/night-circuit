// Build notes' scene (r19; the section is src/sections/notes.js): a slotted glass sphere that is a zoetrope: the note's
// reel of gameplay frames plays on a screen inside it, seen through its slots, each slot's turn the next frame (the
// first moving pictures were drums with slits). Before r19's zoetrope it hung before the note's frame; the notes below
// describe the glass, still the same. The sphere is no mesh: its own shader marches a distance field (a thick shell cut with rows of rounded
// capsule slots, their edges filleted) and follows each ray in and out of the glass, through the near wall and the far
// one, to the frame behind it, which it bends, splits a little by colour and brings into focus; through the slots the
// frame is seen straight. A light in front of the sphere throws its slots onto the frame as moving capsules of light
// (the same field, tested along each ray to the light). Between notes the next frame opens outward from the sphere like
// a lens. All of it is a function of the section's progress, the clock and the pointer; captures are exact.
import * as THREE from 'three';

// ---- the sphere's field, in its own unit space (radius 1); shared by the glass and the frame's light
const FIELD = /* glsl */ `
const float T = 0.13;          // (the shell's thickness)
const float NR = 7.0;          // (rings of slots, pole to pole)
const float DLAT = 0.37;       // (the rings' spacing, radians)
const float N0 = 11.0;         // (slots round the equator)
const float RR = 0.088;        // (a slot's half height, its ends' radius)
const float CAP = 0.2;         // (the round openings at the poles)
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smax(float a, float b, float k){ return -smin(-a, -b, k); }
float slots(vec3 p){
  float r = length(p); vec3 u = p / max(r, 1e-4);
  float lat = asin(clamp(u.y, -1.0, 1.0)), lon = atan(u.z, u.x), cl = cos(lat);
  float best = 1e3, kf = floor(lat / DLAT + (NR - 1.0) * 0.5 + 0.5);
  for (int dk = -1; dk <= 1; dk++) {
    float k = kf + float(dk);
    if (k < 0.0 || k > NR - 1.0) continue;
    float lk = (k - (NR - 1.0) * 0.5) * DLAT;
    float nk = max(4.0, floor(N0 * cos(lk) + 0.5)), st = 6.2831853 / nk, off = mod(k, 2.0) * 0.5 * st;
    float lc = off + floor((lon - off) / st + 0.5) * st;
    float hl = max(0.0, 0.34 * st * cos(lk) - RR);
    vec2 q = vec2(max(abs((lon - lc) * cl) - hl, 0.0), lat - lk);
    best = min(best, length(q) - RR);
  }
  best = min(best, (1.5707963 - abs(lat)) - CAP);
  return best * r;
}
float shell(vec3 p){ return abs(length(p) - 1.0) - T * 0.5; }
float field(vec3 p){ return smax(shell(p), -slots(p), 0.04); }
`;

// ---- the frame behind: where a world ray meets its plane, the picture there (cover-fitted), the next note opening
// from the sphere
const BACK = /* glsl */ `
uniform sampler2D tA, tB; uniform vec2 uFitA, uOffA, uFitB, uOffB;
uniform float uPZ; uniform vec4 uPR;     // (the plane's z; its rectangle x0, y0, w, h in world units)
uniform vec3 uWipe;                      // (the opening's centre x, y on the plane, and its radius)
uniform float uDim, uGainA, uGainB;
vec2 planeUv(vec3 ro, vec3 rd, out vec3 hit){ float t = (uPZ - ro.z) / rd.z; hit = ro + rd * t; return (hit.xy - uPR.xy) / uPR.zw; }
vec3 picA(vec2 uv, float lod){ return textureLod(tA, clamp(uOffA + uv * uFitA, 0.0, 1.0), lod).rgb; }
vec3 picB(vec2 uv, float lod){ return textureLod(tB, clamp(uOffB + uv * uFitB, 0.0, 1.0), lod).rgb; }
vec3 frameAt(vec2 uv, vec3 hit, float lod){
  float k = smoothstep(uWipe.z - 0.35, uWipe.z + 0.35, distance(hit.xy, uWipe.xy));
  return mix(picB(uv, lod) * uGainB, picA(uv, lod) * uGainA, k);
}
`;

const VERT = /* glsl */ `varying vec3 vW; varying vec4 vClip; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; vClip = gl_Position; }`;
const PLANE_F = /* glsl */ `
${FIELD}
${BACK}
uniform mat3 uRotInv; uniform vec3 uC; uniform float uR; uniform vec3 uL; uniform vec2 uLight; uniform float uLeft, uPortrait;
varying vec3 vW; varying vec4 vClip;
void main(){
  vec3 hit = vW; vec2 uv = (hit.xy - uPR.xy) / uPR.zw;
  vec3 c = vec3(0.02, 0.021, 0.024);   // (r19 zoetrope: a dark wall behind; the reel is inside the sphere)
  // the light in front of the sphere: a pool round it, the shell's shadow in it, the slots' light through it
  vec3 toL = uL - hit; vec3 d = normalize(toL);
  vec3 o = uRotInv * ((hit - uC) / uR), dd = normalize(uRotInv * d);
  float b = dot(o, dd), q = dot(o, o) - 1.0, h = b * b - q, pass = 1.0;
  if (h > 0.0) {
    h = sqrt(h); vec3 p1 = o + dd * (-b - h), p2 = o + dd * (-b + h);
    float s1 = slots(p1), s2 = slots(p2), w = 0.02;
    pass = mix(0.5, 1.6, smoothstep(w, -w, s1) * smoothstep(w, -w, s2));   // (glass: a light shadow, the slots' light brighter than the pool)
  }
  vec3 sd = normalize(uC - uL); float cone = smoothstep(0.72, 0.99, dot(-d, sd)); cone *= cone * cone;
  float lit = uDim + cone * pass * uLight.x;
  // (the words' side kept dark: the frame falls off toward the left of the screen)
  float sx = vClip.x / vClip.w * 0.5 + 0.5, sy = vClip.y / vClip.w * 0.5 + 0.5;
  // (a portrait screen: the words are at the foot, so the frame falls off downward)
  lit *= mix(uLeft, 1.0, uPortrait > 0.5 ? smoothstep(0.35, 0.7, sy) : smoothstep(0.3, 0.8, sx));
  gl_FragColor = vec4(c * lit + vec3(1.0, 0.78, 0.5) * cone * pass * uLight.y, 1.0);
}`;

const GLASS_F = /* glsl */ `
${FIELD}
${BACK}
uniform mat3 uRot, uRotInv; uniform vec3 uC; uniform float uR; uniform float uSteps;
uniform sampler2D tRA, tRB; uniform vec2 uFrame; uniform float uMixR, uDipR, uStrobe; uniform vec3 uCamR, uCamU;
varying vec3 vW;
// the reel: 24 frames, 4 across and 6 down; the screen inside the sphere faces the viewer, a 16:9 frame as tall as the ball
vec3 reel(sampler2D t, float f, vec2 uv){ uv = clamp(uv, 0.004, 0.996); float c = mod(f, 4.0), r = floor(f / 4.0);
  return textureLod(t, vec2((c + uv.x) / 4.0, 1.0 - (r + 1.0 - uv.y) / 6.0), 0.0).rgb; }
vec3 screenAt(vec3 pw){ vec3 d = pw - uC; vec2 s = vec2(dot(d, uCamR), dot(d, uCamU)) / uR;
  vec2 uv = vec2(s.x * 0.3, s.y * 0.36) + vec2(0.5, 0.42);   // (the frame's lower middle, its track and cars: the night sky cropped away)
  float edge = 1.0 - 0.45 * smoothstep(0.6, 1.0, length(s));   // (darker toward the ball's rim, where the screen curves away)
  return mix(reel(tRA, uFrame.x, uv), reel(tRB, uFrame.y, uv), uMixR) * uDipR * uStrobe * edge; }
vec3 nrm(vec3 p){ const vec2 e = vec2(0.0012, -0.0012); return normalize(e.xyy * field(p + e.xyy) + e.yyx * field(p + e.yyx) + e.yxy * field(p + e.yxy) + e.xxx * field(p + e.xxx)); }
// the room the glass mirrors: the hangar's dark, a warm softbox high at the left, a cool strip at the right, a line of
// light overhead (its highlights draw the slots' rounded edges)
vec3 env(vec3 d){
  vec3 c = mix(vec3(0.004, 0.005, 0.007), vec3(0.03, 0.026, 0.022), d.y * 0.5 + 0.5);
  c += vec3(1.0, 0.82, 0.6) * 9.0 * pow(max(dot(d, normalize(vec3(-0.55, 0.62, 0.56))), 0.0), 90.0);
  c += vec3(0.55, 0.75, 1.0) * 3.2 * pow(max(dot(d, normalize(vec3(0.92, 0.12, -0.2))), 0.0), 40.0);
  c += vec3(1.0) * 2.2 * smoothstep(0.92, 0.97, d.y) * smoothstep(0.35, 0.1, abs(d.x));
  return c;
}
void main(){
  vec3 roW = cameraPosition, rdW = normalize(vW - cameraPosition);
  vec3 ro = uRotInv * ((roW - uC) / uR), rd = normalize(uRotInv * rdW);
  float B = 1.0 + T, b = dot(ro, rd), q = dot(ro, ro) - B * B, h = b * b - q;
  if (h < 0.0) discard;
  h = sqrt(h); float t = max(0.0, -b - h), tEnd = -b + h;
  vec3 col = vec3(0.0); float trans = 1.0, inGlass = 0.0; bool any = false; bool inside = false; bool screen = false;
  for (int pass = 0; pass < 5; pass++) {
    bool hit = false;
    for (int i = 0; i < 80; i++) {
      if (float(i) > uSteps) break;
      float d = field(ro + rd * t); if (inside) d = -d;
      if (d < 0.0007) { hit = true; break; }
      t += max(d * 0.8, 0.0006);
      if (t > tEnd) break;
    }
    if (!hit) break;
    any = true;
    vec3 p = ro + rd * t, n = nrm(p); if (inside) { n = -n; inGlass += t; }
    // (out of the hollow onto the far wall's inside: the reel, seen sharp through a slot, bent through the glass)
    if (!inside && length(p) < 1.0) { col += trans * screenAt(uC + uRot * (p * uR)) * exp(-inGlass * vec3(0.5, 0.32, 0.26) * 0.6) * 1.9; screen = true; break; }
    float ci = clamp(-dot(rd, n), 0.0, 1.0), F = 0.04 + 0.96 * pow(1.0 - ci, 5.0);
    vec3 rl = reflect(rd, n);
    col += trans * F * env(uRot * rl);
    trans *= 1.0 - F;
    vec3 rr = refract(rd, n, inside ? 1.5 : 1.0 / 1.5);
    if (dot(rr, rr) < 1e-6) rr = rl; else inside = !inside;
    rd = normalize(rr); ro = p + rd * 0.003; t = 0.0;
    b = dot(ro, rd); q = dot(ro, ro) - B * B; h = b * b - q; tEnd = h > 0.0 ? -b + sqrt(h) : 0.0;
  }
  if (!any) discard;
  if (!screen) col += trans * vec3(0.006, 0.0065, 0.008);   // (a ray that leaves the ball: the dark room behind)
  gl_FragColor = vec4(col, 1.0);
}`;

export async function makeNotesScene(stage, env, srcs, focus = []) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.1, 200);
  const disposables = [];
  const load = (src) => new Promise((res, rej) => { const img = new Image(); img.decoding = 'async'; img.onload = () => res(img); img.onerror = rej; img.src = new URL(src, document.baseURI).href; });
  // the reels: the first loaded with the scene, the others once the stage is up (loadRest), so the stage is made sooner
  // (no mipmaps: a frame is drawn near its own size)
  const mk = (img) => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.flipY = true; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; disposables.push(t); return t; };
  const tex = srcs.map(() => null); tex[0] = mk(await load(srcs[0]));
  const reelOf = (i) => tex[i] ?? tex[0];
  let resting = null;
  const loadRest = () => (resting ||= Promise.all(srcs.slice(1).map((src, k) => load(src).then((img) => { tex[k + 1] = mk(img); }).catch(() => {}))));

  const U = {
    tA: { value: null }, tB: { value: null }, uFitA: { value: new THREE.Vector2(1, 1) }, uOffA: { value: new THREE.Vector2() }, uFitB: { value: new THREE.Vector2(1, 1) }, uOffB: { value: new THREE.Vector2() },
    uPZ: { value: -30 }, uPR: { value: new THREE.Vector4() }, uWipe: { value: new THREE.Vector3(0, 0, -1) }, uDim: { value: 0.26 }, uGainA: { value: 1 }, uGainB: { value: 1 },
    uRot: { value: new THREE.Matrix3() }, uRotInv: { value: new THREE.Matrix3() }, uC: { value: new THREE.Vector3() }, uR: { value: 1 }, uL: { value: new THREE.Vector3() },
    uLight: { value: new THREE.Vector2(0.7, 0.012) }, tRA: { value: null }, tRB: { value: null }, uFrame: { value: new THREE.Vector2() }, uMixR: { value: 0 }, uDipR: { value: 1 }, uStrobe: { value: 1 }, uCamR: { value: new THREE.Vector3(1, 0, 0) }, uCamU: { value: new THREE.Vector3(0, 1, 0) }, uLeft: { value: 0.04 }, uPortrait: { value: 0 }, uSteps: { value: 80 },
  };
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: PLANE_F, depthWrite: false }));
  plane.renderOrder = -2; plane.frustumCulled = false; scene.add(plane);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: GLASS_F }));
  glass.frustumCulled = false; scene.add(glass);
  disposables.push(plane.geometry, plane.material, glass.geometry, glass.material);

  const rot = new THREE.Matrix4(), _v = new THREE.Vector3(), eu = new THREE.Euler();
  const Z = -12, PZ = -30;   // (the sphere's depth; the frame's, well behind it)
  const st = { cx: 0, cy: 0, r: 0 };
  return {
    scene, camera,
    // s: { a, b (note indices), w (0..1, the opening), yaw, pitch (radians), px, py, frameTop, q (quality 0..1) }
    // returns the sphere's circle on screen (css px)
    update(s, info) {
      const aspect = info.cssW / info.cssH;
      camera.aspect = aspect; camera.fov = 28;
      camera.position.set((s.px - 0.5) * 0.35, (0.5 - s.py) * 0.2, 0); camera.lookAt(camera.position.x * 0.4, camera.position.y * 0.4, -1);
      camera.setViewOffset(info.cssW, info.cssH, 0, -s.frameTop, info.cssW, info.cssH);
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      // the sphere: two thirds across, a little below the middle, its radius 31 % of the height
      const hz = Math.tan((camera.fov * Math.PI) / 360) * -Z, wz = hz * aspect;
      const portrait = aspect < 0.9; U.uPortrait.value = portrait ? 1 : 0;
      const R = portrait ? Math.min(hz * 0.36, wz * 0.74) : hz * 0.56;
      if (portrait) U.uC.value.set(0, hz * 0.34, Z); else U.uC.value.set(wz * (2 * 0.67 - 1), -hz * 0.06, Z);
      U.uR.value = R;
      glass.position.copy(U.uC.value); glass.scale.setScalar(R * 2.5); glass.quaternion.copy(camera.quaternion);
      eu.set(s.pitch, s.yaw, 0.18, 'YXZ'); rot.makeRotationFromEuler(eu);
      U.uRot.value.setFromMatrix4(rot); U.uRotInv.value.copy(U.uRot.value).invert();
      // the frame: the whole view at its depth, a margin round it for the pointer's shift
      const hp = Math.tan((camera.fov * Math.PI) / 360) * -PZ * 1.12, wp = hp * aspect;
      U.uPZ.value = PZ; U.uPR.value.set(-wp, -hp, 2 * wp, 2 * hp);
      plane.position.set(0, 0, PZ); plane.scale.set(2 * wp, 2 * hp, 1);
      // the opening: from the sphere's place on the frame, out past the farthest corner
      const ox = U.uC.value.x * (PZ / Z), oy = U.uC.value.y * (PZ / Z);
      const far = Math.hypot(wp + Math.abs(ox), hp + Math.abs(oy)) + 1;
      const e = s.w * s.w * (3 - 2 * s.w);
      U.uWipe.value.set(ox, oy, s.w <= 0 ? -1 : e * far);
      // the light: in front of the sphere, high at the left
      U.uL.value.set(U.uC.value.x - R * 1.6, U.uC.value.y + R * 1.3, Z + R * 5.2);
      U.uSteps.value = s.q < 0.5 ? 48 : 80;
      // the reel: the frame for the sphere's turn, the next note's reel loaded through a dip, the shutter's flicker
      U.tRA.value = reelOf(s.a); U.tRB.value = reelOf(s.b); U.uFrame.value.set(s.frame, s.frame);
      const w = s.w, k = Math.min(1, Math.max(0, (w - 0.35) / 0.3)); U.uMixR.value = k * k * (3 - 2 * k); U.uDipR.value = 1 - 0.8 * Math.sin(Math.PI * w);
      U.uStrobe.value = 0.86 + 0.14 * Math.cos(2 * Math.PI * (s.phase ?? 0));
      U.uCamR.value.setFromMatrixColumn(camera.matrixWorld, 0); U.uCamU.value.setFromMatrixColumn(camera.matrixWorld, 1);
      // on screen
      _v.copy(U.uC.value).project(camera);
      st.cx = (_v.x * 0.5 + 0.5) * info.cssW; st.cy = (-_v.y * 0.5 + 0.5) * info.cssH + s.frameTop;
      _v.set(U.uC.value.x + R * 1.13, U.uC.value.y, Z).project(camera); st.r = Math.abs((_v.x * 0.5 + 0.5) * info.cssW - st.cx);
      return { ...st };
    },
    render(r, target) { r.setRenderTarget(target); r.render(scene, camera); },
    loadRest,
    dispose() { for (const d of disposables) d.dispose?.(); },
  };
}
