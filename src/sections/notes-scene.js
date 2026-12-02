// Build notes' scene (r19; the section is src/sections/notes.js): a slotted glass sphere hanging before the note's
// gameplay frame. The sphere is no mesh: its own shader marches a distance field (a thick shell cut with rows of rounded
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
  vec3 c = frameAt(uv, hit, 3.0);   // (the frame out of focus behind: the sphere is where it is sharp)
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
varying vec3 vW;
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
  vec3 col = vec3(0.0); float trans = 1.0, inGlass = 0.0; bool any = false; bool inside = false;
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
  // out of the glass, on to the frame: the bent ray and the straight one; the colours spread along their difference
  vec3 roF = uC + uRot * (ro * uR), rdF = normalize(uRot * rd), h1, h0;
  vec2 uv = planeUv(roF, rdF, h1), uv0 = planeUv(roW, rdW, h0), dv = uv - uv0;
  vec3 bg;
  bg.r = frameAt(uv0 + dv * 1.035, h1, 0.2).r;
  bg.g = frameAt(uv, h1, 0.2).g;
  bg.b = frameAt(uv0 + dv * 0.965, h1, 0.2).b;
  vec3 tint = exp(-inGlass * vec3(0.5, 0.32, 0.26) * 0.6);   // (the glass's body: a little cool where it is thick)
  col += trans * bg * tint * 1.35;   // (through the glass the frame is lit and sharp: a window into the dim world)
  gl_FragColor = vec4(col, 1.0);
}`;

export async function makeNotesScene(stage, env, srcs, focus = []) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.1, 200);
  const disposables = [];
  const load = (src) => new Promise((res, rej) => { const img = new Image(); img.decoding = 'async'; img.onload = () => res(img); img.onerror = rej; img.src = new URL(src, document.baseURI).href; });
  const imgs = await Promise.all(srcs.map(load));
  const tex = imgs.map((img) => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.flipY = true; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.needsUpdate = true; disposables.push(t); return t; });
  // (each picture brought to one level: its mean measured on a small copy)
  const meanOf = (img) => { const c = document.createElement('canvas'); c.width = 40; c.height = 25; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 40, 25); const d = g.getImageData(0, 0, 40, 25).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return s / (d.length / 4); };
  const means = imgs.map(meanOf), mid = [...means].sort((a, b) => a - b)[1] ?? means[0];
  const gains = means.map((m) => Math.min(2.2, Math.max(0.8, Math.pow(mid / Math.max(1, m), 1.6))));

  const U = {
    tA: { value: tex[0] }, tB: { value: tex[0] }, uFitA: { value: new THREE.Vector2(1, 1) }, uOffA: { value: new THREE.Vector2() }, uFitB: { value: new THREE.Vector2(1, 1) }, uOffB: { value: new THREE.Vector2() },
    uPZ: { value: -30 }, uPR: { value: new THREE.Vector4() }, uWipe: { value: new THREE.Vector3(0, 0, -1) }, uDim: { value: 0.26 }, uGainA: { value: 1 }, uGainB: { value: 1 },
    uRot: { value: new THREE.Matrix3() }, uRotInv: { value: new THREE.Matrix3() }, uC: { value: new THREE.Vector3() }, uR: { value: 1 }, uL: { value: new THREE.Vector3() },
    uLight: { value: new THREE.Vector2(1.1, 0.03) }, uLeft: { value: 0.04 }, uPortrait: { value: 0 }, uSteps: { value: 80 },
  };
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: PLANE_F, depthWrite: false }));
  plane.renderOrder = -2; plane.frustumCulled = false; scene.add(plane);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: GLASS_F }));
  glass.frustumCulled = false; scene.add(glass);
  disposables.push(plane.geometry, plane.material, glass.geometry, glass.material);

  // (cover-fitted; with a note's focus [x, y, zoom] (picture coordinates from its top left) that point stands behind the
  // sphere, the picture that much larger: its subject is what the glass looks at)
  const fit = (i, aspect, at) => {
    const img = imgs[i], ia = img.width / img.height, f = focus[i];
    let fw = ia > aspect ? aspect / ia : 1, fh = ia > aspect ? 1 : ia / aspect;
    if (!f) return [fw, fh, (1 - fw) / 2, (1 - fh) / 2];
    fw /= f[2]; fh /= f[2];
    return [fw, fh, f[0] - at.x * fw, (1 - f[1]) - at.y * fh];
  };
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
      const at = { x: (U.uC.value.x * (PZ / Z) + wp) / (2 * wp), y: (U.uC.value.y * (PZ / Z) + hp) / (2 * hp) };   // (the sphere's place on the frame, 0..1)
      const fa = fit(s.a, aspect, at), fb = fit(s.b, aspect, at);
      U.tA.value = tex[s.a]; U.tB.value = tex[s.b]; U.uFitA.value.set(fa[0], fa[1]); U.uOffA.value.set(fa[2], fa[3]); U.uFitB.value.set(fb[0], fb[1]); U.uOffB.value.set(fb[2], fb[3]);
      U.uGainA.value = gains[s.a]; U.uGainB.value = gains[s.b];
      // the opening: from the sphere's place on the frame, out past the farthest corner
      const ox = U.uC.value.x * (PZ / Z), oy = U.uC.value.y * (PZ / Z);
      const far = Math.hypot(wp + Math.abs(ox), hp + Math.abs(oy)) + 1;
      const e = s.w * s.w * (3 - 2 * s.w);
      U.uWipe.value.set(ox, oy, s.w <= 0 ? -1 : e * far);
      // the light: in front of the sphere, high at the left
      U.uL.value.set(U.uC.value.x - R * 1.6, U.uC.value.y + R * 1.3, Z + R * 5.2);
      U.uSteps.value = s.q < 0.5 ? 48 : 80;
      // on screen
      _v.copy(U.uC.value).project(camera);
      st.cx = (_v.x * 0.5 + 0.5) * info.cssW; st.cy = (-_v.y * 0.5 + 0.5) * info.cssH + s.frameTop;
      _v.set(U.uC.value.x + R * 1.13, U.uC.value.y, Z).project(camera); st.r = Math.abs((_v.x * 0.5 + 0.5) * info.cssW - st.cx);
      return { ...st };
    },
    render(r, target) { r.setRenderTarget(target); r.render(scene, camera); },
    dispose() { for (const d of disposables) d.dispose?.(); },
  };
}
