// What the sections' 3D scenes share (r13c): the wet floor (standing water, its planar reflection), the hangar out of
// focus behind, the haze in the air, a contact shadow. Written for this page.
import * as THREE from 'three';

const FLOOR_V = ['uniform mat4 uTexMat; varying vec4 vRefl; varying vec3 vW;', `vec4 nwp = modelMatrix * vec4(transformed, 1.0); vW = nwp.xyz; vRefl = uTexMat * nwp;`];
export const NOISE = `
float fh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), f.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * fn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
`;
// r15 (fewer, realistic reflections): the floor is a dielectric. Its
// reflection is water's Fresnel (2 % looking down, rising toward grazing) times uReflK, sharp only at the contact and in
// standing water, softer and fainter the further the reflected surface is past the floor (the mirror's own depth: how far
// along the ray the reflected point lies beyond this floor point, uContact the distance over which it lets go)
export const REFL_GLSL = `uniform sampler2D tReflDepth; uniform vec2 uReflNF; uniform float uContact, uReflK, uStreak;
float reflBeyond(vec2 ruv, float z, float dist){
  float dd = textureLod(tReflDepth, ruv, 0.0).x;
  if (dd >= 0.99999) return 1e4;
  float zr = (uReflNF.x * uReflNF.y) / (uReflNF.y - (uReflNF.y - uReflNF.x) * dd);
  return max(zr - z, 0.0) * dist / max(z, 1e-4);
}
// the soft reflection drawn out down the screen (a damp floor stretches it in the plane of incidence), len in uv
vec4 reflSoft(sampler2D tB, vec2 ruv, float len){
  vec2 v = vec2(0.0, len / 3.0);
  return textureLod(tB, ruv, 0.0) * 0.2 + (textureLod(tB, ruv + v, 0.0) + textureLod(tB, ruv - v, 0.0)) * 0.18
    + (textureLod(tB, ruv + 2.0 * v, 0.0) + textureLod(tB, ruv - 2.0 * v, 0.0)) * 0.14 + (textureLod(tB, ruv + 3.0 * v, 0.0) + textureLod(tB, ruv - 3.0 * v, 0.0)) * 0.08;
}`;
const FLOOR_PARS = `uniform sampler2D tRefl, tReflBlur; uniform float uReflOn, uT, uDeck, uRot; uniform vec3 uCast, uHaze; uniform vec2 uFade; varying vec4 vRefl; varying vec3 vW;
uniform vec4 uZone[4]; uniform int uZoneN; uniform vec2 uZoneF; uniform float uSharp, uWarp;
` + REFL_GLSL + `
// (how far this pixel is from the words on screen (their boxes, drawing-buffer px): the floor's reflections fade near them)
float zoneK(){ float d = 1e9; for (int i = 0; i < 4; i++){ if (i >= uZoneN) break; vec2 q = max(max(uZone[i].xy - gl_FragCoord.xy, gl_FragCoord.xy - uZone[i].zw), 0.0); d = min(d, length(q)); }
  return smoothstep(uZoneF.x, uZoneF.x + uZoneF.y, d); }` + NOISE;

export function patchFloor(m, U, deck) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uDeck: { value: deck ? 1 : 0 } });
    sh.vertexShader = FLOOR_V[0] + '\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + FLOOR_V[1]);
    let f = FLOOR_PARS + sh.fragmentShader;
    // standing water on the concrete: dark where wet, mirror-smooth in the pools; the deck is wet metal with fine grooves
    f = f.replace('#include <color_fragment>', `#include <color_fragment>
      float wet, groove = 0.0;
      if (uDeck > 0.5) {
        float r = length(vW.xz);
        groove = smoothstep(0.46, 0.5, abs(fract(r * 5.0) - 0.5)) * 0.5;   // (r13c1: a few faint rings, not a record's grooves)
        wet = 0.55 + 0.25 * fn(vW.xz * 1.3);
        diffuseColor.rgb *= 0.98 + 0.05 * groove;
      } else {
        float n = fbm(vW.xz * 0.34) * 0.7 + fbm(vW.xz * 1.4 + 3.1) * 0.3;
        wet = 0.62 + 0.38 * smoothstep(0.34, 0.6, n);
        diffuseColor.rgb *= (0.8 + 0.4 * fn(vW.xz * 0.5)) * mix(1.0, 0.45, wet);
      }`);
    f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = uDeck > 0.5 ? mix(0.22, 0.26, groove) : mix(0.45, 0.03, wet);`);
    f = f.replace('#include <aomap_fragment>', `#include <aomap_fragment>
      {
        float NdV = saturate(dot(geometryNormal, geometryViewDir));
        float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
        vec2 d = vec2(fn(vW.xz * 2.6 + vec2(uT * 0.21, 0.0)), fn(vW.xz * 2.6 + vec2(4.0, -uT * 0.17))) - 0.5;
        d += 0.5 * (vec2(fn(vW.xz * 9.0 + uT * 0.6), fn(vW.xz * 9.0 - uT * 0.5 + 7.0)) - 0.5);
        // (r13g4c: the mirror is drawn at the frame's full size with 4 samples and read at its own size, linear; the blur is
        // a smooth Gaussian at full size beside it, no mips: the turntable's deck all but sharp, still water sharp, the
        // rest of the floor the soft one; the deck's water hardly moves)
        vec2 ruv = vRefl.xy / vRefl.w + d * (uDeck > 0.5 ? 0.0004 : uWarp * mix(0.006, 0.0025, wet));
        vec4 S = textureLod(tRefl, ruv, 0.0);
        // (r15: sharp at the contact, letting go with the reflected surface's distance past the floor; standing water stays
        // sharp; uSharp: how much of the contact is the sharp one)
        float beyond = reflBeyond(ruv, vViewPosition.z, length(vViewPosition)), contact = exp(-beyond / uContact);
        vec4 B = reflSoft(tReflBlur, ruv, min(uStreak * beyond, 0.045));
        vec4 R = uDeck > 0.5 ? mix(S, B, mix(0.35, 0.95, 1.0 - contact)) : mix(B, S, max(uSharp * contact, smoothstep(0.86, 1.0, wet)));
        // (r13i: the deck's reflection a wet deck's, darker and softer: under the traced light the racer is brighter and a crisp
        // full-strength image read as a second racer. r15: no Fresnel floor (it was 30 %): water's own, damp patches a third
        // of the puddles', fading with distance past the floor)
        float fall = mix(0.5, 1.0, exp(-beyond / (4.0 * uContact)));
        float k = uReflOn * fall * (uDeck > 0.5 ? 0.22 * mix(0.18, 1.0, wet) * mix(0.3, 1.0, F) : uReflK * F * mix(0.35, 1.0, smoothstep(0.62, 1.0, wet)) * mix(0.1, 1.0, zoneK()));
        reflectedLight.indirectSpecular *= 1.0 - 0.8 * R.a * k;
        totalEmissiveRadiance += R.rgb * k;
      }`);
    // the far floor goes into the haze as it nears the horizon (by the angle under it: no line where it meets the wall)
    f = f.replace('#include <fog_fragment>', 'if (uDeck < 0.5) { float ang = (cameraPosition.y - vW.y) / max(length(cameraPosition - vW), 1e-3); float fd = smoothstep(uFade.x, uFade.y, ang); gl_FragColor.rgb = mix(uHaze * 1.2, gl_FragColor.rgb, fd); }\n#include <fog_fragment>');
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `nc-floor-${deck ? 'deck' : 'floor'}`;
}

// the air behind the racer: soft light in the haze, sodium low, the livery's cast in it (added)
export const HAZE_V = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const HAZE_F = `uniform float uT, uK; uniform vec3 uWarm, uCast; varying vec2 vUv;` + NOISE + `
void main(){
  vec2 p = vUv - vec2(0.5, 0.18);
  float low = exp(-p.y * p.y / 0.03) * exp(-p.x * p.x / 0.18);
  float n = fbm(vUv * vec2(3.0, 5.0) + vec2(uT * 0.02, -uT * 0.01));
  vec3 c = mix(uWarm, uCast, 0.45) * low * (0.5 + 0.8 * n);
  gl_FragColor = vec4(c * uK, 1.0);
}`;

// the hangar behind, out of focus: the hero's plate round the room on a far wall, blurred by its mips, darker toward the
// floor where the fog takes the far floor
export const BACK_V = `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// (each section its own crop of the hall plate (uCrop: u0, u1, v0, v1), how many times round (uRep) and where it starts
// (uPhase), its own blur and light: the three backdrops are never one picture)
export const BACK_F = `uniform sampler2D tPlate; uniform float uGain, uLod, uLodTop, uTopGain, uTop, uRep, uPhase; uniform vec4 uCrop; uniform vec3 uCast, uHaze; varying vec3 vP;
vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main(){
  float az = atan(vP.z, vP.x) / 6.2831853 + 0.5;
  float u = abs(fract(az * uRep + uPhase) * 2.0 - 1.0);
  float h = clamp(vP.y / uTop + 0.5, 0.0, 1.0);
  // (only the hangar above the racer in the plate: its catwalks, gantries and roof lights; the racer is lower in it)
  // (the upper half a little sharper and brighter where a section asks for it: the hall's structure readable up there)
  float top = smoothstep(0.35, 0.8, h);
  vec3 c = lin(textureLod(tPlate, vec2(uCrop.x + (uCrop.y - uCrop.x) * u, uCrop.z + (uCrop.w - uCrop.z) * h), mix(uLod, uLodTop, top)).rgb);
  c *= mix(1.0, uTopGain, top);
  c *= uGain * mix(0.0, 1.0, smoothstep(0.02, 0.4, h)) * vec3(1.0, 0.86, 0.7) * (1.0 + 0.6 * uCast);
  // the air where the far floor meets the wall: the same haze as the far floor fades into (no line between them)
  c += uHaze * 1.2 * (exp(-h * 5.0) * 0.85 + 0.15);
  gl_FragColor = vec4(c, 1.0);
}`;

// a contact shadow under the hull (on the deck, turning with it)
export function shadowTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 128);
  g.translate(128, 64); g.scale(1, 0.42);
  const r = g.createRadialGradient(0, 0, 8, 0, 0, 120);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.55, 'rgba(255,255,255,0.75)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.beginPath(); g.arc(0, 0, 124, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace;
  return t;
}


// the wet floor's reflection: the scene from the camera mirrored in the floor (y 0), at the frame's full size with 4 samples,
// and a smooth Gaussian of it at full size (two passes); the targets are one set shared by the sections' scenes (they draw
// one after another, each reading its mirror before the next draws it). hide: what the mirror does not see (the floor);
// blur: the Gaussian's sigma in CSS px. Returns render(target) and its uniforms for patchFloor
const SHARED = new WeakMap();
const BLUR_F = `uniform sampler2D tSrc; uniform vec2 uStep; uniform float uSigma; uniform int uN; varying vec2 vUv;
float g(float x){ return exp(-0.5 * x * x / (uSigma * uSigma)); }
void main(){
  vec4 c = texture2D(tSrc, vUv); float wsum = 1.0;
  for (int k = 1; k <= 40; k++) {
    if (k > uN) break;
    float o1 = float(2 * k - 1), o2 = float(2 * k), w1 = g(o1), w2 = g(o2), w = w1 + w2, o = (o1 * w1 + o2 * w2) / w;
    c += w * (texture2D(tSrc, vUv + uStep * o) + texture2D(tSrc, vUv - uStep * o)); wsum += 2.0 * w;
  }
  gl_FragColor = c / wsum;
}`;
function shared(renderer) {
  let S = SHARED.get(renderer);
  if (S) { S.users++; return S; }
  const opt = { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  // (r15: its depth kept as a texture too, resolved with the samples: the floor reads how far past it each reflected point is)
  const rt = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const a = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: false }), b = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: false });
  const mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: BLUR_F,
    uniforms: { tSrc: { value: null }, uStep: { value: new THREE.Vector2() }, uSigma: { value: 1 }, uN: { value: 1 } }, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  S = { users: 1, rt, a, b, mat, quad, cam,
    size(W, H) { for (const t of [rt, a, b]) if (t.width !== W || t.height !== H) t.setSize(W, H); },
    // (the Gaussian at full size: horizontal into a, vertical into b, only where the mirror was drawn)
    blur(sigma) {
      const n = Math.min(40, Math.ceil(1.25 * sigma)), sc = rt.scissorTest ? rt.scissor : null;
      mat.uniforms.uSigma.value = Math.max(0.5, sigma); mat.uniforms.uN.value = n;
      const pass = (src, dst, x, y) => {
        mat.uniforms.tSrc.value = src.texture; mat.uniforms.uStep.value.set(x / rt.width, y / rt.height);
        if (sc) { dst.scissor.copy(sc); dst.scissorTest = true; } else dst.scissorTest = false;
        renderer.setRenderTarget(dst); renderer.render(quad, cam);
      };
      pass(rt, a, 1, 0); pass(a, b, 0, 1);
    },
  };
  SHARED.set(renderer, S);
  return S;
}
export function makeMirror(renderer, scene, camera, U, { hide = [], shadowLight = null, blur = 8 } = {}) {   // (r15: blur 3.5 -> 8, a damp floor's spread)
  const S = shared(renderer), rt = S.rt;
  U.tRefl.value = rt.texture; U.tReflBlur.value = S.b.texture; U.tReflDepth.value = rt.depthTexture;
  const vcam = new THREE.PerspectiveCamera();
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _d = new THREE.Vector3();
  return {
    rt,
    render(target) {
      S.size(Math.max(4, target.width), Math.max(4, target.height));   // (the frame's full drawing size)
      camera.updateMatrixWorld();
      _p.setFromMatrixPosition(camera.matrixWorld); camera.getWorldDirection(_d); _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
      vcam.position.set(_p.x, -_p.y, _p.z);
      _t.copy(_p).add(_d); _t.y = -_t.y;
      vcam.up.set(_u.x, -_u.y, _u.z); vcam.lookAt(_t); vcam.updateMatrixWorld();
      vcam.projectionMatrix.copy(camera.projectionMatrix); vcam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      U.uTexMat.value.copy(bias).multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
      U.uReflNF.value.set(camera.near, camera.far);
      const vis = hide.map((o) => o.visible); for (const o of hide) o.visible = false;
      const bg = scene.background; scene.background = null;
      // (the shadow maps are drawn once a frame by the main pass; until there is one, let this pass draw it)
      const au = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = shadowLight ? !shadowLight.shadow.map : au;
      // (only the part of the floor on screen: the section's strip while it arrives or leaves, with a margin for the ripples)
      if (target.scissorTest) { const s = target.scissor, m = 48; rt.scissor.set(Math.max(0, s.x - m), Math.max(0, s.y - m), s.z + 2 * m, s.w + 2 * m); rt.scissorTest = true; }
      else rt.scissorTest = false;
      renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false);
      renderer.render(scene, vcam);
      renderer.shadowMap.autoUpdate = au; scene.background = bg;
      hide.forEach((o, i) => { o.visible = vis[i]; });
      S.blur(blur * renderer.getPixelRatio());
    },
    dispose() { if (--S.users <= 0) { S.rt.dispose(); S.a.dispose(); S.b.dispose(); S.mat.dispose(); S.quad.geometry.dispose(); SHARED.delete(renderer); } },
  };
}
// the uniforms a wet floor shares with its mirror
// a section's backdrop uniforms: its crop of the hall plate, repeats, phase, blur (mip) and light
export const backUniforms = (env, U, { crop, rep, phase, lod, gain, lodTop = lod, topGain = 1 }) => ({ tPlate: { value: env.plate }, uGain: { value: gain }, uLod: { value: lod }, uLodTop: { value: lodTop }, uTopGain: { value: topGain }, uTop: { value: 18 },
  uCrop: { value: new THREE.Vector4(...crop) }, uRep: { value: rep }, uPhase: { value: phase }, uCast: { value: new THREE.Vector3() }, uHaze: U.uHaze });
export const floorUniforms = () => ({ tRefl: { value: null }, tReflBlur: { value: null }, uTexMat: { value: new THREE.Matrix4() }, uReflOn: { value: 1 }, uT: { value: 0 }, uCast: { value: new THREE.Vector3() }, uFade: { value: new THREE.Vector2(0.015, 0.15) }, uHaze: { value: new THREE.Vector3(0.02, 0.0125, 0.0065) },
  uZone: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uZoneN: { value: 0 }, uZoneF: { value: new THREE.Vector2(24, 150) },
  uSharp: { value: 0 }, uWarp: { value: 1 },
  tReflDepth: { value: null }, uReflNF: { value: new THREE.Vector2(0.1, 200) }, uContact: { value: 0.8 }, uReflK: { value: 2.0 }, uStreak: { value: 0.012 } });
