// The two doors' picture (r13c; r17 as two panels; the section is src/sections/doors.js): one shader pass over the
// section's box on the stage, straight into the canvas (the stills are graded already).
//   panels   two pictures in rounded panels set in from the screen's edges, over the words' foot (uPanel), split by one
//            gap of the page's ink slanted as the name's italic (r17): the words stand on plain ground under them, never on a
//            picture
//   the door the chosen door is wider, at full light and pushed in a little; the other recedes: narrower, darker, its
//            colour drawn out and softened (a coarser level of the picture), so the choice reads at a glance
//   quiet    both pictures are held down (a soft shoulder on their highlights, less contrast) so each reads as one
//            subject; no glass bevel, no line of light in the gap (r17)
//   depth    no depth pass exists for these stills: the lower part of each is nearer (both are views down onto the ground),
//            so the pointer moves the lower rows more than the upper (a tilt in depth)
//   arrival  the panels come in from a little smaller as the section arrives (eased, with a little life), the pictures
//            lighting in place
import * as THREE from 'three';

const VS = `in vec3 position; void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FS = `precision highp float;
uniform sampler2D tA, tB; uniform vec2 uRes, uImg; uniform float uDpr, uTop, uH, uSeam, uSlant, uOpenA, uOpenB, uReveal, uT, uVel, uOn;
uniform vec3 uFrA, uFrB;   // (each door's picture: lift, zoom, gain; src/content.js MODES frame)
uniform vec2 uShift;       // (each door's picture moved across: its frame's shift, a share of the picture's width)
uniform vec4 uPanel;       // (the panels' box in the pin, css px: left, top, right, bottom)
uniform float uGap, uRad, uArr;
uniform vec2 uPtr; uniform vec4 uFade;
out vec4 o;
float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// the exact distance to a convex quad (iq's polygon distance), so every corner, the slanted ones too, rounds the same
float sdQuad(vec2 p, vec2 v0, vec2 v1, vec2 v2, vec2 v3){
  vec2 v[4]; v[0] = v0; v[1] = v1; v[2] = v2; v[3] = v3;
  float d = dot(p - v[0], p - v[0]), s = 1.0;
  for (int i = 0, j = 3; i < 4; j = i, i++){
    vec2 e = v[j] - v[i], w = p - v[i], b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s *= -1.0;
  }
  return s * sqrt(d);
}
const vec3 INK = vec3(0.039, 0.039, 0.043);
// a door's picture, at pixel (x, y) of the pin: the still covers the panel's height (times its zoom), centred on cx
vec3 pic(sampler2D t, vec2 xy, float cx, float cy, float ph, vec3 fr, float sh, float k, float bias){
  float zoom = fr.y * (1.0 + 0.045 * k);   // (the chosen one pushed in)
  float ih = uH * zoom, iw = ih * uImg.x / uImg.y;   // (r17-2: the still at the section's height, as it stood full-bleed: its subject keeps its size in the panel)
  vec2 uv = vec2(0.5 + (xy.x - cx) / iw, 0.5 + (xy.y - cy) / ih) + vec2(sh, fr.x * 0.5);
  float depth = mix(0.2, 1.0, smoothstep(0.25, 1.0, uv.y));
  uv += (uPtr - 0.5) * vec2(-0.022, -0.012) * depth;
  vec3 c = texture(t, uv, bias).rgb * fr.z;
  // held down: a soft shoulder on the highlights (the wet floor's lights, the lamps), a little less contrast
  c = c / (1.0 + 0.55 * c);
  c = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 0.92) * 1.32;
  return c;
}
void main(){
  float W = uRes.x / uDpr;
  vec2 fc = gl_FragCoord.xy / uDpr;
  vec2 xy = vec2(fc.x, uRes.y / uDpr - fc.y - uTop);   // css px in the pin, y down
  // the panels' box, coming in from a little smaller as the section arrives
  float e = uArr;
  vec4 B = uPanel + vec4(1.0, 1.0, -1.0, -1.0) * (1.0 - e) * 28.0;
  float H = uH;
  // the gap: slanted as the name's italic, its middle at the seam
  float sx = (uSeam + uSlant * (0.5 - xy.y / H)) * W;
  float slPx = uSlant * W / H;
  float dn = (xy.x - sx) / sqrt(1.0 + slPx * slPx);   // (px from the gap's middle, + to the right)
  float side = step(0.0, dn);
  // each panel: a quad (the box cut by the gap), shrunk by the radius, its exact distance grown by it: every corner round
  float r = uRad, nl = sqrt(1.0 + slPx * slPx), off = (0.5 * uGap + r) * nl;
  float t0 = B.y + r, t1 = B.w - r;
  float xT = (uSeam + uSlant * (0.5 - t0 / H)) * W, xB = (uSeam + uSlant * (0.5 - t1 / H)) * W;   // (the gap's middle at those rows)
  float sd = side < 0.5
    ? sdQuad(xy, vec2(B.x + r, t0), vec2(xT - off, t0), vec2(xB - off, t1), vec2(B.x + r, t1)) - r
    : sdQuad(xy, vec2(xT + off, t0), vec2(B.z - r, t0), vec2(B.z - r, t1), vec2(xB + off, t1)) - r;
  float inside = 1.0 - smoothstep(-0.7, 0.7, sd);
  // each door's picture, centred in its panel
  float smid = (uSeam + uSlant * (0.5 - 0.5 * (B.y + B.w) / H)) * W;
  float cyP = 0.5 * (B.y + B.w), ph = B.w - B.y;
  vec3 c;
  float k;
  if (side < 0.5) { k = uOpenA; c = pic(tA, xy, 0.5 * (B.x + smid - 0.5 * uGap), cyP, ph, uFrA, uShift.x, k, 0.0); }
  else { k = uOpenB; c = pic(tB, xy, 0.5 * (smid + 0.5 * uGap + B.z), cyP, ph, uFrB, uShift.y, k, 0.0); }
  // the other door recedes: darker, its colour drawn out
  // (r17-2: sharp, never blurred: it recedes by colour and light only, a cool grey with its lights kept)
  c = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))) * vec3(0.92, 0.96, 1.08), c, 0.15 + 0.85 * k) * mix(0.5, 1.0, k);
  c = mix(c * 0.7 + vec3(0.004, 0.005, 0.008), c, k);   // (the receded one: a quiet grey card, its blacks deep, its highlights held)
  float lu = dot(c, vec3(0.3, 0.55, 0.15));
  c += vec3(0.009, 0.007, 0.013) * k * (1.0 - smoothstep(0.0, 0.12, lu));   // (the open one: its shadows kept open, cool, so the roof reads)
  // a soft shade at the panel's foot and its top, so its edge sits on the ground
  float vy = (xy.y - B.y) / max(ph, 1.0);
  c *= mix(0.78, 1.0, smoothstep(1.0, 0.84, vy));
  c += (hh(gl_FragCoord.xy + fract(uT * 24.0) * 91.0) - 0.5) * 0.02;   // grain, as the renders'
  // a hairline of light round the panel, brighter on the open door (its edge catching the room)
  float lit = uReveal * uReveal * (3.0 - 2.0 * uReveal);
  vec3 col = mix(INK, max(c, 0.0) * lit + INK * (1.0 - lit), inside);
  // (r13h: at a seam with the section above or below, faded over it: in from uFade.xy, out over uFade.zw, css px y down)
  float yc = (uRes.y - gl_FragCoord.y) / uDpr;
  float fk = (uFade.y > uFade.x ? smoothstep(uFade.x, uFade.y, yc) : 1.0) * (uFade.w > uFade.z ? 1.0 - smoothstep(uFade.z, uFade.w, yc) : 1.0);
  o = vec4(col, 1.0) * fk * min(1.0, uOn * 3.0);
}`;

async function tex(url) {
  const img = new Image(); img.decoding = 'async'; img.src = url; await img.decode();
  const t = new THREE.Texture(img);
  t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  return t;
}

export async function makeDoorsScene(stage, { a, b, fa = {}, fb = {} }) {
  const [tA, tB] = await Promise.all([tex(a), tex(b)]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const U = {
    tA: { value: tA }, tB: { value: tB }, uRes: { value: new THREE.Vector2() }, uImg: { value: new THREE.Vector2(tA.image.naturalWidth || 1920, tA.image.naturalHeight || 1080) },
    uDpr: { value: 1 }, uTop: { value: 0 }, uH: { value: 1080 }, uSeam: { value: 0.5 }, uSlant: { value: 0.12 }, uOpenA: { value: 0.8 }, uOpenB: { value: 0.8 },
    uReveal: { value: 1 }, uT: { value: 0 }, uVel: { value: 0 }, uOn: { value: 1 }, uPtr: { value: new THREE.Vector2(0.5, 0.5) },
    uFade: { value: new THREE.Vector4() },
    uShift: { value: new THREE.Vector2(fa.shift ?? 0, fb.shift ?? 0) },
    uPanel: { value: new THREE.Vector4(64, 92, 1856, 780) }, uGap: { value: 18 }, uRad: { value: 14 }, uArr: { value: 1 },
    uFrA: { value: new THREE.Vector3(fa.lift ?? 0, fa.zoom ?? 1.1, fa.gain ?? 1) }, uFrB: { value: new THREE.Vector3(fb.lift ?? 0, fb.zoom ?? 1.1, fb.gain ?? 1) },
  };
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, uniforms: U, depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const quad = new THREE.Mesh(g, mat); quad.frustumCulled = false;
  const cam = new THREE.OrthographicCamera();
  const scene = new THREE.Scene(); scene.add(quad);
  return {
    scene, camera: cam, U,
    render(renderer, info) {
      U.uRes.value.set(info.W, info.H); U.uDpr.value = info.dpr;
      U.uFade.value.set(...(info.fade ?? [0, 0, 0, 0]));
      renderer.setRenderTarget(null);
      renderer.render(quad, cam);
    },
    dispose() { tA.dispose(); tB.dispose(); mat.dispose(); g.dispose(); },
  };
}
