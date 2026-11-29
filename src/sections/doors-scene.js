// The two doors' picture (r13c; the section is src/sections/doors.js): one shader pass over the section's box on the
// stage, straight into the canvas (the stills are graded already).
//   doors    the screen split by one seam slanted as the name's italic; each door shows its still, centred on the door, so
//            the door opening wider reveals more of it
//   depth    no depth pass exists for these stills: the lower part of each is nearer (both are views down onto the ground),
//            so the pointer moves the lower rows more than the upper (a tilt in depth)
//   seam     a bar of glass along the cut: the pictures bend through its bevel, colour split a little at its edge, and a
//            line of sodium light runs in it, brighter while the seam moves
//   doors    the door under the pointer at full light, the other dimmed and cooler
//   arrival  the section opens from the seam: first only the line of light, then the pictures light outward from it
import * as THREE from 'three';

const VS = `in vec3 position; void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FS = `precision highp float;
uniform sampler2D tA, tB; uniform vec2 uRes, uImg; uniform float uDpr, uTop, uH, uSeam, uSlant, uOpenA, uOpenB, uReveal, uT, uVel, uOn;
uniform vec3 uFrA, uFrB;   // (each door's picture: lift, zoom, gain; src/content.js MODES frame)
uniform vec2 uPtr; uniform vec4 uFade;
out vec4 o;
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// a door's picture: cover the frame, centred on the door's centre cx, scaled up a little for the tilt
vec3 pic(sampler2D t, vec2 q, float cx, vec2 off, float zoom){
  float W = uRes.x / uDpr;
  float fa = W / uH, ia = uImg.x / uImg.y;
  vec2 s = fa > ia ? vec2(1.0, ia / fa) : vec2(fa / ia, 1.0);   // the picture's share of the frame (cover)
  vec2 uv = vec2(0.5 + (q.x - cx) * s.x, 0.5 + (q.y - 0.5) * s.y) / 1.0;
  uv = 0.5 + (uv - 0.5) / zoom + off;
  float depth = mix(0.2, 1.0, smoothstep(0.25, 1.0, q.y));
  uv += (uPtr - 0.5) * vec2(-0.028, -0.016) * depth;
  // (flipY off: v 0 is the picture's top row; past the picture's edge, black, not its last row drawn out)
  float inside = smoothstep(1.02, 0.97, uv.y) * smoothstep(-0.02, 0.03, uv.y);
  return texture(t, uv).rgb * inside;
}
void main(){
  float W = uRes.x / uDpr;
  vec2 fc = gl_FragCoord.xy / uDpr;
  float y = uRes.y / uDpr - fc.y;
  vec2 q = vec2(fc.x / W, (y - uTop) / uH);           // the frame (the section's pin box), y down
  float sx = uSeam + uSlant * (0.5 - q.y);            // the seam's x on this row
  float slPx = uSlant * W / uH;
  float dn = (q.x - sx) * W / sqrt(1.0 + slPx * slPx);   // distance from the seam, px, + to the right
  float side = step(0.0, dn);
  // the glass bar along the seam: the picture behind it bent toward its middle, the colours split a little
  float bev = 30.0;
  float b = clamp(1.0 - abs(dn) / bev, 0.0, 1.0);
  vec2 nrm = vec2(1.0, slPx) / sqrt(1.0 + slPx * slPx);
  vec2 bend = nrm * sign(dn) * b * b * 22.0 / vec2(W, uH);
  float cA = 0.5 * (uSeam + uSlant * 0.0), cB = 0.5 * (1.0 + uSeam);
  vec3 c;
  if (side < 0.5) {
    // (the race start: its racer low in the middle too, so the same lift and a little more light)
    vec2 upA = vec2(0.0, uFrA.x);
    c = vec3(pic(tA, q, cA, bend * 1.0 + upA, uFrA.y).r, pic(tA, q, cA, bend * 1.18 + upA, uFrA.y).g, pic(tA, q, cA, bend * 1.36 + upA, uFrA.y).b) * uFrA.z;
    float k = uOpenA; c = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))) * vec3(0.92, 0.97, 1.05), c, k) * mix(0.34, 1.0, k);
  } else {
    // (the drive's frame: its racer low in the middle, so the picture sits higher in its door, clear of the word at its foot)
    vec2 up = vec2(0.0, uFrB.x);
    c = vec3(pic(tB, q, cB, -bend * 1.0 + up, uFrB.y).r, pic(tB, q, cB, -bend * 1.18 + up, uFrB.y).g, pic(tB, q, cB, -bend * 1.36 + up, uFrB.y).b) * uFrB.z;
    float k = uOpenB; c = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))) * vec3(0.92, 0.97, 1.05), c, k) * mix(0.34, 1.0, k);
  }
  // the bevel's own light: a bright rim on each side of the cut
  c += vec3(1.0, 0.86, 0.66) * pow(b, 6.0) * 0.12;
  // the arrival: lit outward from the seam
  float lit = uReveal * uReveal * (3.0 - 2.0 * uReveal);   // (r13f: the pictures fade in in place, nothing spreads across them)
  // the words' ground at each door's foot
  c *= mix(0.42, 1.0, smoothstep(1.0, 0.6, q.y));
  // the line of light in the seam: a hot core and a glow, a pulse running down it, brighter while it moves
  float li = 0.6 * uOn;   // (r13f: a still, quiet seam: no pulse running down it, no flare while it moves)
  vec3 sod = vec3(1.0, 0.72, 0.4);
  c += (hh(gl_FragCoord.xy + fract(uT * 24.0) * 91.0) - 0.5) * 0.028;   // grain, as the renders'
  c = max(c, 0.0) * lit;
  // (premultiplied: the seam's light is added over whatever is under it, lit or not)
  c += sod * li * (exp(-dn * dn / 1.4) * 1.1 + exp(-dn * dn / 90.0) * 0.28 + exp(-abs(dn) / 140.0) * 0.07);
  // (r13h: at a seam with the section above or below, faded over it: in from uFade.xy, out over uFade.zw, css px y down)
  float yc = (uRes.y - gl_FragCoord.y) / uDpr;
  float fk = (uFade.y > uFade.x ? smoothstep(uFade.x, uFade.y, yc) : 1.0) * (uFade.w > uFade.z ? 1.0 - smoothstep(uFade.z, uFade.w, yc) : 1.0);
  o = vec4(c, lit) * fk;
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
