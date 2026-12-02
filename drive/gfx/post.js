// HDR pipeline: the scene into a half-float MSAA target, a mip-chain bloom, then one composite pass:
// speed blur (radial, not on the racer), bloom, exposure, AgX with a contrast look (the reference frames use an
// "AgX - Medium High Contrast"), vignette and dither. One WebGL2 context, no EffectComposer.
import * as THREE from 'three';

const VS = `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// 13-tap downsample (Jimenez 2014); the first level applies exposure and a soft threshold
const DOWN_FS = `precision highp float;
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uPrefilter; uniform float uThreshold; uniform float uKnee; uniform float uExposure;
in vec2 vUv; out vec4 o;
vec3 s(vec2 d) { return texture(tSrc, vUv + d * uTexel).rgb; }
void main() {
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2)), d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2)), j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 r = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  if (uPrefilter > 0.5) {
    // a single non-finite pixel must not bloom into a disc
    if (any(isnan(r)) || any(isinf(r))) r = vec3(0.0);
    r = clamp(r * uExposure, vec3(0.0), vec3(4000.0));
    float br = max(r.r, max(r.g, r.b));
    float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    rq = rq * rq / (4.0 * uKnee + 1e-4);
    r *= max(rq, br - uThreshold) / max(br, 1e-4);
  }
  o = vec4(r, 1.0);
}`;
// 9-tap tent upsample, added onto the finer level
const UP_FS = `precision highp float;
uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 uTexel; uniform float uRadius;
in vec2 vUv; out vec4 o;
void main() {
  vec2 d = uTexel * uRadius;
  vec3 r = texture(tSrc, vUv).rgb * 4.0;
  r += (texture(tSrc, vUv + vec2(-d.x, 0)).rgb + texture(tSrc, vUv + vec2(d.x, 0)).rgb + texture(tSrc, vUv + vec2(0, -d.y)).rgb + texture(tSrc, vUv + vec2(0, d.y)).rgb) * 2.0;
  r += texture(tSrc, vUv + vec2(-d.x, -d.y)).rgb + texture(tSrc, vUv + vec2(d.x, -d.y)).rgb + texture(tSrc, vUv + vec2(-d.x, d.y)).rgb + texture(tSrc, vUv + vec2(d.x, d.y)).rgb;
  o = vec4(texture(tBase, vUv).rgb + r / 16.0, 1.0);
}`;

const COMP_FS = `precision highp float;
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tDepth;
uniform float uExposure; uniform float uBloom; uniform float uBlur; uniform vec2 uCenter; uniform float uAspect; uniform vec3 uWB;
uniform float uNear; uniform float uFar; uniform float uContrast; uniform float uPivot; uniform float uSat;
uniform float uVignette; uniform float uTime; uniform int uMode; uniform float uFlash; uniform vec3 uFlashCol; uniform int uCurve;
// an optional page look (0 = the drive's own): split tone toward warm highlights and cool shadows, and film grain
uniform float uLook; uniform vec3 uWarm; uniform vec3 uCool; uniform float uGrain;

in vec2 vUv; out vec4 o;
float viewZ(float d) { return uNear * uFar / (uFar - d * (uFar - uNear)); }
// AgX (Sobotka; the Filament fit three.js uses) with a log-space contrast look around a pivot
vec3 contrastApprox(vec3 x) {
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 agx(vec3 color) {
  const mat3 toRec2020 = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956);
  const mat3 toSRGB = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  const mat3 inset = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
  const mat3 outset = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
  const float minEv = -12.47393, maxEv = 4.026069;
  color = toRec2020 * color;
  color = inset * color;
  color = max(color, 1e-10);
  color = (log2(color) - minEv) / (maxEv - minEv);
  color = (color - uPivot) * uContrast + uPivot;
  color = clamp(color, 0.0, 1.0);
  color = contrastApprox(color);
  color = outset * color;
  color = pow(max(vec3(0.0), color), vec3(2.2));
  color = toSRGB * color;
  float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(l), color, uSat);
  return clamp(color, 0.0, 1.0);
}
// (r13i: the curve the path-traced plates were fitted to, three.js's ACES filmic (Narkowicz/Hill), for the sections' racers
// lit by the path-traced environment maps: exposure as three's toneMappingExposure)
vec3 aces(vec3 color) {
  const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = inM * (color / 0.6);
  vec3 a = color * (color + 0.0245786) - 0.000090537, b = color * (0.983729 * color + 0.4329510) + 0.238081;
  color = outM * (a / b);
  float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(l), color, uSat);
  return clamp(color, 0.0, 1.0);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float ign(vec2 p) { return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }
vec3 fin(vec3 v) { return (any(isnan(v)) || any(isinf(v))) ? vec3(0.0) : max(v, vec3(0.0)); }
void main() {
  vec3 c = fin(texture(tScene, vUv).rgb);
  if (uBlur > 0.001) {
    vec2 dir = vUv - uCenter;
    float r = length(dir * vec2(uAspect, 1.0));
    float z0 = viewZ(texture(tDepth, vUv).r);
    float m = smoothstep(0.1, 0.55, r) * smoothstep(11.0, 22.0, z0);
    if (m > 0.01) {
      // samples weighted by 1 / (1 + luminance) (a Karis average): a lamp far above 1 streaks instead of smearing into a
      // cloud over its neighbours (its trail is dimmer than a plain average would draw it; the lamp itself keeps its bloom)
      float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float w0 = 1.0 / (1.0 + l0);
      vec3 acc = c * w0; float ws = w0;
      float j = ign(gl_FragCoord.xy + uTime * 37.0);
      for (int i = 1; i < 8; i++) {
        float t = (float(i) + j - 0.5) / 7.0;
        vec2 suv = vUv - dir * (uBlur * m * t * 0.09);
        vec3 s = fin(texture(tScene, suv).rgb);
        float w = (1.0 - 0.6 * t) * step(11.0, viewZ(texture(tDepth, suv).r));
        float k = w / (1.0 + dot(s, vec3(0.2126, 0.7152, 0.0722)));
        acc += s * k; ws += k;
      }
      c = acc / ws;
    }
  }
  c += texture(tBloom, vUv).rgb * uBloom;
  c *= uExposure * uWB;   // white balance: 1 except at a page's hand-over (its render's grade)
  c += uFlashCol * uFlash;
  if (uMode == 1) { o = vec4(c, 1.0); return; }
  c = uCurve == 1 ? aces(c) : agx(c);
  vec2 v = (vUv - 0.5) * vec2(uAspect, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.35, 1.1, length(v));
  if (uLook > 0.0) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(c, l * mix(uCool, uWarm, smoothstep(0.0, 0.35, l)), uLook);
  }
  c = srgb(c);
  c += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  if (uGrain > 0.0) {
    vec3 q = fract(vec3(gl_FragCoord.xyx + uTime * 61.7) * 0.1031); q += dot(q, q.yzx + 33.33);
    float g = fract((q.x + q.y) * q.z) - 0.5, l2 = dot(c, vec3(0.299, 0.587, 0.114));
    c += g * uGrain * (0.35 + 0.65 * smoothstep(0.0, 0.4, l2) * (1.0 - smoothstep(0.6, 1.0, l2)));
  }
  o = vec4(c, 1.0);
}`;

// a picture (display-encoded) over the finished frame at weight uK, fitted as CSS 'cover' (a page's still at the hand-over)
const STILL_FS = `precision highp float;
uniform sampler2D tStill; uniform float uK; uniform vec2 uScale;
in vec2 vUv; out vec4 o;
void main() { o = vec4(texture(tStill, (vUv - 0.5) * uScale + 0.5).rgb, uK); }`;
function tri() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}

export class Post {
  constructor(renderer, { samples = 4, bloomLevels = 6 } = {}) {
    this.r = renderer; this.samples = samples; this.levels = bloomLevels;
    this.cam = new THREE.OrthographicCamera();
    this.geo = tri();
    const mk = (fs, uniforms) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
    this.down = mk(DOWN_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uPrefilter: { value: 0 }, uThreshold: { value: 2.0 }, uKnee: { value: 1.0 }, uExposure: { value: 1 } });
    this.up = mk(UP_FS, { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.0 } });
    this.comp = mk(COMP_FS, {
      tScene: { value: null }, tBloom: { value: null }, tDepth: { value: null }, uExposure: { value: 1 }, uWB: { value: new THREE.Vector3(1, 1, 1) }, uBloom: { value: 0.28 },
      uBlur: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 16 / 9 }, uNear: { value: 0.1 }, uFar: { value: 4000 },
      uContrast: { value: 1.2 }, uPivot: { value: 0.606 }, uSat: { value: 1.0 }, uVignette: { value: 0.32 }, uTime: { value: 0 }, uMode: { value: 0 }, uCurve: { value: 0 },
      uFlash: { value: 0 }, uFlashCol: { value: new THREE.Color(1, 0.6, 0.3) },
      uLook: { value: 0 }, uWarm: { value: new THREE.Vector3(1, 1, 1) }, uCool: { value: new THREE.Vector3(1, 1, 1) }, uGrain: { value: 0 },
    });
    this.look = null; // { amount, warm: [r,g,b], cool: [r,g,b], grain } set by a page that wants its own grade
    // a view's grade over whatever the caller asks for (the circuit and the drive in a page's palette): exposure and bloom
    // multipliers, threshold, saturation, contrast and its own split tone; null = as asked
    this.grade = null;
    this.quad = new THREE.Mesh(this.geo, this.comp); this.quad.frustumCulled = false;
    this.w = 0; this.h = 0;
  }

  setSize(w, h) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.dispose(true);
    const opt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.hdr = new THREE.WebGLRenderTarget(w, h, { ...opt, samples: this.samples, depthBuffer: true, depthTexture });
    this.bloom = [];
    let bw = Math.max(1, w >> 1), bh = Math.max(1, h >> 1);
    for (let i = 0; i < this.levels; i++) {
      this.bloom.push(new THREE.WebGLRenderTarget(bw, bh, { ...opt, depthBuffer: false }));
      this.bloom.push(new THREE.WebGLRenderTarget(bw, bh, { ...opt, depthBuffer: false }));
      bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
    }
    this.comp.uniforms.uAspect.value = w / h;
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.quad, this.cam);
  }

  // after the scene was rendered into this.hdr
  finish(p) {
    const G = this.grade;
    // a soft ceiling on the graded exposure (expoKnee .. expoMax): the views that need the lift keep it, the brightest
    // asks (the race's opened-up eye, the aerial's height lift) are compressed instead of veiling the frame
    const lim = (x) => (G?.expoMax && x > G.expoKnee ? G.expoKnee + (x - G.expoKnee) / (1 + (x - G.expoKnee) / (G.expoMax - G.expoKnee)) : x);
    if (G) p = { ...p, exposure: lim(p.exposure * (G.exposure ?? 1)), bloom: (p.bloom ?? 0.28) * (G.bloom ?? 1), threshold: G.threshold ?? p.threshold,
      knee: G.knee ?? p.knee, saturation: G.saturation ?? p.saturation, contrast: G.contrast ?? p.contrast, look: G.look ?? p.look,
      bloomRadius: G.bloomRadius ?? p.bloomRadius, vignette: G.vignette ?? p.vignette };
    // a page's hand-over eases saturation, contrast and the split tone's amount from the grade's toward its render's
    const H = p.handoff;
    if (H?.k > 0) {
      const mix = (a, t) => (t == null ? a : a + (t - a) * H.k), lk = p.look ?? this.look;
      p = { ...p, saturation: mix(p.saturation ?? 1, H.sat), contrast: mix(p.contrast ?? 1.2, H.contrast), look: lk && H.tone != null ? { ...lk, amount: mix(lk.amount ?? 1, H.tone) } : lk };
    }
    const D = this.down.uniforms, U = this.up.uniforms, L = this.levels;
    // down: level i into bloom[2i]
    let src = this.hdr.texture, sw = this.w, sh = this.h;
    for (let i = 0; i < L; i++) {
      D.tSrc.value = src; D.uTexel.value.set(1 / sw, 1 / sh); D.uPrefilter.value = i === 0 ? 1 : 0;
      D.uThreshold.value = p.threshold ?? 2.0; D.uKnee.value = p.knee ?? 1.0; D.uExposure.value = p.exposure;
      const t = this.bloom[2 * i];
      this.pass(this.down, t);
      src = t.texture; sw = t.width; sh = t.height;
    }
    // up: from the smallest, tent-filtered and added onto the next finer level (into bloom[2i+1])
    let up = this.bloom[2 * (L - 1)].texture;
    for (let i = L - 2; i >= 0; i--) {
      const base = this.bloom[2 * i], out = this.bloom[2 * i + 1], lower = this.bloom[2 * (i + 1)];
      U.tSrc.value = up; U.tBase.value = base.texture; U.uTexel.value.set(1 / lower.width, 1 / lower.height); U.uRadius.value = p.bloomRadius ?? 1.0;
      this.pass(this.up, out);
      up = out.texture;
    }
    const C = this.comp.uniforms;
    C.tScene.value = p.debugTex || this.hdr.texture; C.tBloom.value = up; C.tDepth.value = this.hdr.depthTexture;
    C.uExposure.value = p.exposure; C.uBloom.value = (p.bloom ?? 0.28) / L; C.uWB.value.fromArray(p.wb ?? [1, 1, 1]);
    C.uBlur.value = p.blur || 0; C.uCenter.value.copy(p.center || C.uCenter.value);
    C.uNear.value = p.near; C.uFar.value = p.far; C.uTime.value = p.time || 0; C.uMode.value = p.linear ? 1 : 0; C.uCurve.value = p.curve === 'aces' ? 1 : 0;
    C.uContrast.value = p.contrast ?? 1.2; C.uPivot.value = p.pivot ?? 0.606; C.uSat.value = p.saturation ?? 1.0;
    C.uVignette.value = p.vignette ?? 0.32; C.uFlash.value = p.flash || 0;
    const lk = p.look ?? this.look;
    C.uLook.value = lk ? lk.amount ?? 1 : 0; C.uGrain.value = lk ? lk.grain ?? 0 : 0;
    if (lk) { C.uWarm.value.fromArray(lk.warm ?? [1, 1, 1]); C.uCool.value.fromArray(lk.cool ?? [1, 1, 1]); }
    this.pass(this.comp, p.target ?? null);
  }

  // the picture over the canvas as it stands (no clear), its alpha kept
  drawStill(tex, k) {
    const m = (this.stillMat ||= new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: STILL_FS,
      uniforms: { tStill: { value: null }, uK: { value: 1 }, uScale: { value: new THREE.Vector2(1, 1) } }, depthTest: false, depthWrite: false,
      transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
    const a = this.w / this.h, s = tex.image.width / tex.image.height;
    m.uniforms.uScale.value.set(a < s ? a / s : 1, a < s ? 1 : s / a);
    m.uniforms.tStill.value = tex; m.uniforms.uK.value = k;
    const ac = this.r.autoClear; this.r.autoClear = false;
    this.pass(m, null);
    this.r.autoClear = ac;
  }

  dispose(keepMaterials = false) {
    this.hdr?.depthTexture?.dispose(); this.hdr?.dispose();
    for (const b of this.bloom || []) b.dispose();
    this.hdr = null; this.bloom = [];
    if (!keepMaterials) { this.down.dispose(); this.up.dispose(); this.comp.dispose(); this.geo.dispose(); this.stillMat?.dispose(); }
  }
}
