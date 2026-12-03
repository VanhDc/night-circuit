// Your pass, the picture (r13h): the pass as a solid standing in the harbour circuit's pit lane at night, a small racer in
// the chosen livery on the wet ground beside it, and, as the footer comes, the game's name standing on the same ground.
//
//   the pit lane  the path-traced plate (landings/pit-wall.webp) laid on its own depth (pit-wall-depth.webp: a mesh of
//                 its points seen from its camera, 50 mm, 2.6 m up), so it parts by depth as the camera moves; the camera
//                 here is that camera, so the plate's ground is this scene's ground (y 0)
//   the ground    where the plate has none (nearer than its foot) a dark wet floor of the plate's colour; over all of it
//                 the reflections of what stands here (the mirror of src/sections/set.js) and their soft shadows
//   the pass      src/sections/pass-card.js at 4.9 m wide, hovering, tilting and turning (the section drives it); lit by
//                 still lights and a small room of the pit lane's lights for its reflections: only the tilt changes light
//   the name      the page's name on a plane standing on the ground, lit from above as the footer comes
// The camera: the plate's camera with the pointer's parallax; u 0..1 (the footer coming) lowers it and tilts it down to
// the name, a little back, in one move.
import * as THREE from 'three';
import { portraitK } from './portrait.js';
import { CARD, TEXT_L, cardGeometry, makeEngraver, typeKit, code128, cardMaterial } from './pass-card.js';
import { carbonWeave, CARBON } from './pass-maps.js';
import { createBrushTexture, createFrostTexture } from '../pass/card-maps.js';
import { faces } from '../pass/faces.js';
import { makeMirror, floorUniforms, NOISE, REFL_GLSL } from './set.js';
import { makeRacer, liveryOf } from './racer.js';
import { Post } from '../../drive/gfx/post.js';
import { ver } from '../media.js';
import { makePouch } from './pouch.js';

// (r19) the pass in a quiet studio: no pit-lane picture, no racer beside it, no haze; the wet floor and its reflections stay
const PLAIN = true;
const DISP_REF = 10;   // (disparity 1 at 10 m: nearer than the plate's foot)
export const PIT = { url: 'landings/pit-wall.webp', depth: 'landings/pit-wall-depth.webp', h: 2.6, pitch: -0.89, hfov: 2 * Math.atan(18 / 50), vfov: 2 * Math.atan(10.125 / 50), near: 0.1, far: 1000 };
const DEG = Math.PI / 180;
const CARD_W = 5.3, S = CARD_W / CARD.w;             // metres per mm (r17: the subject, larger: 4.9 m before)
const CARD_AT = new THREE.Vector3(0.0, 0.012 + (CARD.h * S) / 2, -17);   // (r17: stands just off the floor, its reflection meets it)
const SHIFT = 0.004, DROP = -0.023;   // (r17: on a wide screen the pass stands left of centre and a little low by these shares of the frame, clear of the words above and the making at the right)
const RACER_AT = [-5.6, -22.5, -62 * DEG, 1.9];         // x, z, yaw, length (m): (r17) secondary: smaller, further back at the pass's left, out of
// its silhouette and the key's pool, facing us
// (placed by projecting both at the pass's tilt extremes and the pointer's camera moves: 45 px of air or more and 30 px
// inside the frame's left edge, at 1920 x 1080 and 1440 x 900)
const NAME_AT = { x: 0.0, z: -18.5, fill: 0.86 };       // (where the pass stood: it rises away and the name is there, 86 % of the frame wide)
const CAM = { pitch0: -1.9, fov0: (2 * Math.atan(10.125 / 50) / DEG) * 0.9, pitch1: -6.8, pitch1P: -4.5, fov1: 15 };   // (r17: the closing frame tilts further down on a landscape screen, so the name stands in its middle and less of the dark hall is above it; a portrait screen keeps -4.5)   // (both frames inside the plate's)
const CALM = [0.85, 2.6, 0.55, 2.6];   // (r17: soft mix, its mip, saturation, highlight fold)
export const PASS_LOOK = { exposure: 1.1, bloom: 0.12, threshold: 3.0, knee: 2.0, contrast: 1.14, vignette: 0.3, near: 0.1, far: 2000 };

const load = (src) => new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = rej; i.src = new URL(src, document.baseURI).href; });

// the plate and its depth: the colour (sRGB, mipmapped) and the depth as disparity (1 / planar distance, 8 bits, mipmapped:
// a blurred disparity gives a smooth parallax field, with no edges to tear at)
async function plateMaps(colorImg, depthImg) {
  const bmp = await createImageBitmap(depthImg, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close?.();
  const D = g.getImageData(0, 0, c.width, c.height).data, DW = c.width, DH = c.height;
  const disp = new Uint8Array(DW * DH), L = Math.log(PIT.far / PIT.near);
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    const k = (y * DW + x) * 4, q = D[k] * 256 + D[k + 1];
    const z = q >= 65535 ? 1e4 : PIT.near * Math.exp((q / 65535) * L);
    disp[(DH - 1 - y) * DW + x] = Math.round(Math.min(1, DISP_REF / z) * 255);   // (rows bottom up, as the colour's flipY)
  }
  const dt = new THREE.DataTexture(disp, DW, DH, THREE.RedFormat, THREE.UnsignedByteType);
  dt.generateMipmaps = true; dt.minFilter = THREE.LinearMipmapLinearFilter; dt.magFilter = THREE.LinearFilter; dt.colorSpace = THREE.NoColorSpace; dt.unpackAlignment = 1; dt.needsUpdate = true;
  const tex = new THREE.Texture(colorImg); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 4; tex.needsUpdate = true;
  // the plate's own foot: its mean colour along the bottom rows (the dark wet floor nearer than it takes this colour)
  const cc = document.createElement('canvas'); cc.width = 64; cc.height = 4; const cg = cc.getContext('2d', { willReadFrequently: true });
  cg.drawImage(colorImg, 0, colorImg.height * 0.94, colorImg.width, colorImg.height * 0.06, 0, 0, 64, 4);
  const fd = cg.getImageData(0, 0, 64, 4).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < fd.length; i += 4) { r += fd[i]; gg += fd[i + 1]; b += fd[i + 2]; }
  const n = fd.length / 4, lin = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return { tex, disp: dt, foot: new THREE.Color(lin(r / n), lin(gg / n), lin(b / n)) };
}

// the pass's studio (r17): what its metal, carbon and foil reflect. Near black, with a designed set of soft lights round
// the pass as a product photographer would place them: a large warm-white key softbox high at the front left, a tall
// cool strip at each side behind (rims for the edge), a long strip overhead, a soft bounce card low in front, and the
// wall behind the camera as a dim gradient (what the face shows head-on, so it reads as metal, never as a hole); a
// faint sodium glow low at the far sides keeps it in the pit lane. Directions from the pass; prefiltered once.
export const STUDIO = {
  key: { dir: [-0.55, 0.68, 0.48], size: [8, 5], k: 1.3, col: [0.95, 0.97, 1.0] },   // (high and wide of every reflection a tilt can reach: the face shows its falloff, never the box itself)
  // (r17, judged round 4: large panels round the card's sides and over it, so its bevel, chip, type walls and foil
  // shoulders catch a continuous light at every tilt; the face itself still sees only the graded wall and the key's falloff)
  rimL: { dir: [-0.9, 0.15, -0.35], size: [4.5, 11], k: 2.6, col: [0.84, 0.9, 1.0] },
  rimR: { dir: [0.92, 0.18, -0.3], size: [4.5, 11], k: 2.2, col: [0.88, 0.92, 1.0] },
  top: { dir: [0.0, 0.97, -0.22], size: [16, 9], k: 1.7, col: [1.0, 0.98, 0.95] },
  side: { dir: [1.0, 0.05, 0.0], size: [6, 12], k: 1.6, col: [0.92, 0.95, 1.0] },   // (square to the right bevel: its 45 degree face sends the eye here)
  sideL: { dir: [-1.0, 0.05, 0.0], size: [6, 12], k: 1.4, col: [0.9, 0.94, 1.0] },   // (and the left's)
  under: { dir: [0.0, -1.0, 0.08], size: [12, 5], k: 0.7, col: [0.95, 0.95, 1.0] },   // (a white sweep under it: the foot's bevel a fine line)
  fill: { dir: [0.3, 0.06, 0.95], size: [10, 6], k: 0.42, col: [0.9, 0.93, 1.0], soft: true },   // (what the face mirrors at rest: its broad sheen, upper middle)
  bounce: { dir: [0.0, -0.45, 0.9], size: [12, 2.2], k: 0.22, col: [1.0, 0.92, 0.82] },
};
function studioRoom(renderer, at) {
  const sc = new THREE.Scene(), dis = [];
  const mat = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...c).multiplyScalar(k), side: THREE.DoubleSide, toneMapped: false });
  const add = (geo, m, set) => { const o = new THREE.Mesh(geo, m); set(o); sc.add(o); dis.push(geo, m); return o; };
  add(new THREE.SphereGeometry(60, 32, 16), mat([0.0028, 0.0026, 0.0026], 1), () => {});
  // the softboxes: each a panel 10 m out along its direction, facing the pass, its light falling off to its edges
  const soft = (L, dist = 10) => {
    const g = new THREE.PlaneGeometry(L.size[0], L.size[1], 24, 24), n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.abs(g.attributes.position.getX(i)) / (L.size[0] / 2), v = Math.abs(g.attributes.position.getY(i)) / (L.size[1] / 2);
      const f = L.soft ? Math.exp(-3.2 * (u * u + v * v)) : (1 - Math.pow(u, 6)) * (1 - Math.pow(v, 6)) * (0.8 + 0.2 * (1 - v));
      c[i * 3] = L.col[0] * L.k * f; c[i * 3 + 1] = L.col[1] * L.k * f; c[i * 3 + 2] = L.col[2] * L.k * f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
    const d = new THREE.Vector3(...L.dir).normalize();
    add(g, m, (o) => { o.position.copy(at).addScaledVector(d, dist); o.lookAt(at); });
  };
  for (const k of ['key', 'rimL', 'rimR', 'top', 'side', 'sideL', 'under', 'fill', 'bounce']) soft(STUDIO[k]);
  // the wall behind the camera: a vertical gradient, brighter high, feathered at its sides
  {
    const g = new THREE.PlaneGeometry(30, 14, 30, 14), n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = g.attributes.position.getX(i) / 15, y = (g.attributes.position.getY(i) + 7) / 14;
      const band = Math.exp(-Math.pow(0.55 * x + (y - 0.62), 2) / 0.02);   // (a soft diagonal band: the face's sheen across its upper middle)
      const k = (0.06 + 0.42 * Math.pow(y, 1.3) * (1 - 0.55 * Math.abs(x + 0.15)) + 0.22 * band) * (1 - Math.pow(Math.abs(x), 3));   // (brighter high and to the left: the face's gradient)
      c[i * 3] = k; c[i * 3 + 1] = k * 0.96; c[i * 3 + 2] = k * 0.92;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    add(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }), (o) => { o.position.copy(at).add(new THREE.Vector3(0, 2, 16)); o.lookAt(at); });
  }
  // the pit lane, far and low at the sides: a faint sodium glow
  for (const sx of [-1, 1]) add(new THREE.PlaneGeometry(14, 2.5), mat([1.0, 0.62, 0.3], 0.05), (o) => { o.position.copy(at).add(new THREE.Vector3(sx * 13, -0.5, -6)); o.lookAt(at); });
  add(new THREE.PlaneGeometry(80, 80), mat([0.006, 0.005, 0.0045], 1), (o) => { o.rotation.x = -Math.PI / 2; o.position.y = at.y - 12; });   // (below the sweep and the bounce card, or it hides them)
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(sc, 0.02, 0.1, 100, { size: 256, position: at.clone() });
  pm.dispose(); for (const d of dis) d.dispose();
  return rt;
}

// a small room of the pit lane's lights for the reflections of the pass and the racer (prefiltered once)
function pitRoom(renderer) {
  const sc = new THREE.Scene(), dis = [];
  const add = (geo, color, k, set) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...color).multiplyScalar(k), side: THREE.DoubleSide, toneMapped: false })); set(m); sc.add(m); dis.push(geo, m.material); };
  add(new THREE.SphereGeometry(60, 32, 16), [0.006, 0.0062, 0.008], 1, () => {});
  // the garages' lamp bands on the left, long and warm; the gantry's bars over the right, cooler; the lit building far
  for (const y of [3.2, 5.6]) add(new THREE.BoxGeometry(0.25, 0.08, 46), [1.0, 0.72, 0.42], 7, (m) => m.position.set(-11, y, -6));
  for (const z of [-14, -6, 2]) add(new THREE.BoxGeometry(5, 0.1, 0.3), [0.85, 0.9, 1.0], 4, (m) => m.position.set(7, 9, z));
  add(new THREE.PlaneGeometry(16, 4), [1.0, 0.8, 0.55], 1.6, (m) => { m.position.set(-3, 3, -55); });
  // behind the viewer: a dim, warm-lit wall and one soft panel overhead, what the face of the pass reflects head-on
  add(new THREE.PlaneGeometry(40, 10), [0.9, 0.75, 0.6], 0.1, (m) => { m.position.set(0, 4, 24); });
  add(new THREE.PlaneGeometry(10, 3.5), [1.0, 0.86, 0.7], 0.85, (m) => { m.position.set(-3, 10, 6); m.rotation.x = Math.PI / 2 + 0.5; });
  add(new THREE.PlaneGeometry(3, 6), [0.75, 0.85, 1.0], 0.45, (m) => { m.position.set(14, 4, 4); m.lookAt(0, 2, -15); });
  add(new THREE.PlaneGeometry(80, 80), [0.01, 0.009, 0.008], 1, (m) => { m.rotation.x = -Math.PI / 2; });
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(sc, 0.02, 0.1, 100, { size: 256, position: new THREE.Vector3(0, 2, -15) });
  pm.dispose(); for (const d of dis) d.dispose();
  return rt;
}

export async function makePassScene(renderer, { racerData, ibl = null, look = null }) {
  const scene = new THREE.Scene();
  const disposables = [];
  const [img, dimg] = await Promise.all([load(ver(PIT.url)), load(ver(PIT.depth))]);
  const plate = await plateMaps(img, dimg);
  const envRT = pitRoom(renderer); disposables.push(envRT);
  const studioRT = studioRoom(renderer, CARD_AT); disposables.push(studioRT);

  // ---- the pit lane: the plate seen from this camera. Each pixel's ray is looked up in the plate's camera (a turn of the
  // camera is exact, the tilt to the footer is a crop of the plate), and the camera's small sideways moves shift it by the
  // plate's disparity, blurred and clamped, so near things part from far ones without any edge opening. The words' zones
  // are calmed: the plate darker and softer under them
  const plateM = new THREE.ShaderMaterial({ depthWrite: false, depthTest: false,
    uniforms: { tPlate: { value: plate.tex }, tDisp: { value: plate.disp }, uGain: { value: 0.8 }, uInvProj: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() },
      uT: { value: new THREE.Vector3() }, uTan: { value: new THREE.Vector2(Math.tan(PIT.hfov / 2), Math.tan(PIT.vfov / 2)) }, uPitch: { value: PIT.pitch * DEG },
      uZone: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uZoneK: { value: new THREE.Vector2() }, uDpr: { value: 1 }, uCalm: { value: new THREE.Vector4(...CALM) }, uPlain: { value: PLAIN ? 1 : 0 } },
    vertexShader: 'varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `uniform sampler2D tPlate, tDisp; uniform float uGain, uPitch, uDpr; uniform mat4 uInvProj; uniform mat3 uCamRot; uniform vec3 uT; uniform vec2 uTan, uZoneK; uniform float uPlain; uniform vec4 uZone[2], uCalm; varying vec2 vNdc;
    float zone(vec4 r, float soft){ vec2 p = gl_FragCoord.xy, c = (r.xy + r.zw) * 0.5, h = (r.zw - r.xy) * 0.5; vec2 q = max(abs(p - c) - h, 0.0); return 1.0 - smoothstep(0.0, soft, length(q)); }
    void main(){
      vec4 v = uInvProj * vec4(vNdc, 1.0, 1.0);
      vec3 d = normalize(uCamRot * (v.xyz / v.w));
      float c = cos(uPitch), s = sin(uPitch);
      vec3 q = vec3(d.x, d.y * c + d.z * s, -d.y * s + d.z * c);   // (into the plate camera's frame)
      vec2 uv = vec2(q.x / -q.z / uTan.x, q.y / -q.z / uTan.y) * 0.5 + 0.5;
      // the parallax: the camera's offset from the plate's camera, over the distance (smoothed disparity), at most 1 %
      float disp = textureLod(tDisp, uv, 3.0).r * ${(1 / 10).toFixed(3)};
      vec2 sh = vec2(uT.x / (2.0 * uTan.x), uT.y / (2.0 * uTan.y)) * disp;
      float m = length(sh); if (m > 0.01) sh *= 0.01 / m;
      uv = clamp(uv + sh, vec2(0.001), vec2(0.999));
      // (r17, the plate recedes: softer (a blurred mip mixed in), its highlights folded down (the lamp bands no longer
      // shout), less colour, and darker toward the frame's edges and top, so the pass is the one thing that reads)
      vec3 col = mix(texture2D(tPlate, uv).rgb, textureLod(tPlate, uv, uCalm.y).rgb, uCalm.x);
      col = col / (1.0 + col * uCalm.w);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, uCalm.z);
      vec2 e = vNdc * vec2(0.85, 1.0) - vec2(-0.1, -0.05);
      col *= mix(1.0, 0.5, smoothstep(0.35, 1.25, length(e))) * mix(1.0, 0.7, smoothstep(0.2, 1.0, vNdc.y));
      // (the plate's own wet ground, below its horizon, a cooler concrete: the sodium stays in the far lamps)
      col *= mix(vec3(1.0), vec3(0.8, 0.92, 1.14), 0.85 * (1.0 - smoothstep(0.08, 0.42, uv.y)));
      // under the words: darker and softer, faded in from well outside their boxes (no edge)
      float z = max(uZoneK.x * zone(uZone[0], 220.0 * uDpr), uZoneK.y * zone(uZone[1], 260.0 * uDpr));
      if (z > 0.001) col = mix(col, textureLod(tPlate, uv, 4.0).rgb * 0.3, z);
      // (r19: a quiet studio behind the pass instead of the pit lane: near black, a soft pool of light behind the card,
      // a little cooler toward the edges; the wet ground under it is the floor's own)
      vec2 sp = vNdc - vec2(-0.03, 0.12);
      vec3 studio = vec3(0.006, 0.0068, 0.008) + vec3(0.055, 0.05, 0.046) * exp(-dot(sp * vec2(0.9, 1.6), sp * vec2(0.9, 1.6)) * 1.6);
      col = mix(col * uGain, studio, uPlain);
      gl_FragColor = vec4(col, 1.0);
    }` });
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const pit = new THREE.Mesh(tri, plateM); pit.renderOrder = -10; pit.frustumCulled = false; scene.add(pit); disposables.push(tri, plate.tex, plate.disp, plateM);
  const _q = new THREE.Quaternion(), _e = new THREE.Vector3();
  pit.onBeforeRender = (r, sc, cam) => {
    const P = plateM.uniforms;
    P.uInvProj.value.copy(cam.projectionMatrixInverse); P.uCamRot.value.setFromMatrix4(cam.matrixWorld);
    // (the offset in the plate camera's own axes: right and up)
    _e.set(cam.position.x, cam.position.y - PIT.h, cam.position.z).applyQuaternion(_q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -PIT.pitch * DEG));
    P.uT.value.set(_e.x, _e.y, _e.z); P.uDpr.value = r.getPixelRatio();
  };

  // ---- the ground: a dark wet floor (where the plate has none), and over everything the reflections and the shadows
  const U = floorUniforms(); U.uContact.value = 0.3; U.uReflK.value = 1.3; U.uStreak.value = 0.03;   // (r15: the card's reflection sharp only at its foot, fainter: its type never reads twice)
  // (the pit lane's lights in it: the view reflected in the floor, as a direction, looked up in the plate (the far world
  // as the plate's camera saw it), softened by its mips and broken by the water's patches; the plate's own ground has its
  // own reflections, so this floor shows only where the plate has no ground)
  const baseM = new THREE.ShaderMaterial({ depthWrite: false,
    uniforms: { uFoot: { value: plate.foot }, tPlate: { value: plate.tex }, uGain: { value: 1.35 }, uTan: { value: new THREE.Vector2(Math.tan(PIT.hfov / 2), Math.tan(PIT.vfov / 2)) }, uPitch: { value: PIT.pitch * DEG } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uFoot; uniform sampler2D tPlate; uniform float uGain, uPitch; uniform vec2 uTan; varying vec3 vW;` + NOISE + `
    void main(){
      float n = fbm(vW.xz * 0.34) * 0.7 + fbm(vW.xz * 1.4 + 3.1) * 0.3, wet = smoothstep(0.3, 0.62, n);
      vec3 V = normalize(vW - cameraPosition);
      vec3 R = vec3(V.x, -V.y, V.z);
      R.xz += (vec2(fn(vW.xz * 3.1), fn(vW.xz * 3.1 + 7.0)) - 0.5) * 0.02 * (1.4 - wet);
      float c = cos(uPitch), s = sin(uPitch);
      vec3 q = vec3(R.x, R.y * c + R.z * s, -R.y * s + R.z * c);   // (into the plate camera's frame)
      vec3 refl = vec3(0.0);
      if (q.z < -1e-3) {
        vec2 uv = vec2(q.x / -q.z / uTan.x, q.y / -q.z / uTan.y) * 0.5 + 0.5;
        float inside = smoothstep(0.0, 0.04, uv.x) * smoothstep(1.0, 0.96, uv.x) * smoothstep(1.0, 0.96, uv.y) * step(0.0, uv.y);
        refl = texture2D(tPlate, clamp(uv, 0.0, 1.0), 2.5).rgb * uGain * inside;
      }
      float F = 0.04 + 0.96 * pow(1.0 - max(-V.y, 0.0), 5.0);
      gl_FragColor = vec4(uFoot * (0.75 + 0.5 * n) + refl * F * mix(0.25, 0.9, wet), 1.0);
    }` });
  const base = new THREE.Mesh(new THREE.CircleGeometry(160, 96), baseM); base.rotation.x = -Math.PI / 2; base.renderOrder = -20; scene.add(base); disposables.push(baseM, base.geometry);
  const G = { uCard: { value: new THREE.Vector4() }, uCardR: { value: new THREE.Vector2(0.5, 0.6) }, uRacer: { value: new THREE.Vector4() }, uSharp: { value: 0.3 }, uCalm: { value: 0 }, uPool: { value: new THREE.Vector4(0, -16.4, 3.6, 0.05) }, uPtr: { value: new THREE.Vector4(0, 0, 0, 0) }, uDrop: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -99, 0)) } };
  const wetM = new THREE.ShaderMaterial({ transparent: true, depthWrite: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { ...U, ...G },
    vertexShader: 'uniform mat4 uTexMat; varying vec3 vW; varying vec4 vRefl; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vRefl = uTexMat * w; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D tRefl, tReflBlur; uniform float uT, uSharp, uCalm; uniform vec4 uCard, uRacer, uPool, uPtr, uDrop[4]; uniform vec2 uCardR; varying vec3 vW; varying vec4 vRefl;` + NOISE + REFL_GLSL + `
    float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0); return length(pa - ba * h); }
    void main(){
      vec3 V = normalize(cameraPosition - vW);
      float F = 0.03 + 0.97 * pow(1.0 - max(V.y, 0.0), 5.0);
      float n = fbm(vW.xz * 0.34) * 0.7 + fbm(vW.xz * 1.4 + 3.1) * 0.3, wet = 0.55 + 0.45 * smoothstep(0.32, 0.6, n);
      vec2 d = vec2(fn(vW.xz * 2.6 + vec2(uT * 0.21, 0.0)), fn(vW.xz * 2.6 + vec2(4.0, -uT * 0.17))) - 0.5;
      vec2 ruv = vRefl.xy / vRefl.w + d * 0.0016 * (1.2 - wet);
      // (r13i: rings in the water where the pointer crosses the floor or presses, spreading and fading in place)
      for (int i = 0; i < 4; i++) { vec4 dp = uDrop[i]; float age = uT - dp.z; if (dp.w <= 0.0 || age < 0.0 || age > 3.2) continue;
        vec2 v = vW.xz - dp.xy; float r = length(v), fr = 0.4 + age * 2.4;
        float ring = exp(-pow((r - fr) * 1.6, 2.0)) * exp(-age * 1.2) * dp.w;
        ruv += (v / max(r, 1e-3)) * ring * sin((r - fr) * 9.0) * 0.018; }
      // (restored 2026-11-29 from the pass before r13h, src/pass/pass.js reflect(): the floor gives the pass back on a slow
      // swell, stronger with depth in front of it, and rings run out round the pointer where it is over the ground. Both
      // only move what the water reflects, in place round the pass and the pointer: no light crosses the card)
      float dz = max(vW.z - uCard.y, 0.0), dk = 0.3 + min(dz / 6.0, 1.0);
      float nearC = 1.0 - smoothstep(9.0, 16.0, length(vW.xz - uCard.xy));
      ruv.x += (0.0024 * sin(dz * 3.1 - uT * 1.7) * dk + 0.0015 * sin(dz * 0.9 + uT * 0.6)) * nearC * uPtr.w;
      float crest = 0.0;
      if (uPtr.z > 0.001) { vec2 v = vW.xz - uPtr.xy; float r = length(v * vec2(1.0, 1.35));
        float env = exp(-r / 0.8) * uPtr.z, ph = r * 13.0 - uT * 5.0;
        ruv += (v / max(length(v), 1e-3)) * sin(ph) * env * 0.006;
        crest = pow(max(sin(ph), 0.0), 6.0) * env * smoothstep(0.05, 0.35, r); }
      // (r15: sharp only at the contact and in standing water, letting go with the reflected point's distance past the floor;
      // water's Fresnel with no floor under it (it was 10 %), fainter on the damp patches)
      vec4 vp = viewMatrix * vec4(vW, 1.0);
      float beyond = reflBeyond(ruv, -vp.z, length(vp.xyz)), contact = exp(-beyond / uContact);
      // (r17: as the footer comes (uCalm) the name's reflection is the whole word, soft: the streaks shorten to a sixth and the
      // standing water's sharp mirror lets go (it had left a sharp fragment of letters in one patch under a smear) for half the
      // sharp mirror everywhere, so the mirrored word reads whole)
      vec4 R = mix(reflSoft(tReflBlur, ruv, min(uStreak * beyond * (1.0 - 0.83 * uCalm), 0.045)), textureLod(tRefl, ruv, 0.0), max(max(uSharp * contact, smoothstep(0.9, 1.0, wet) * (1.0 - uCalm)), 0.5 * uCalm));
      float near = 1.0 - smoothstep(30.0, 60.0, length(vW.xz - uCard.xy));
      float k = uReflK * F * mix(0.35, 1.0, smoothstep(0.55, 1.0, wet)) * near * mix(0.5, 1.0, exp(-beyond / (4.0 * uContact)));
      // soft shadows: the pass over its footprint (a segment, softer with its height), the racer over its length
      float sc = 1.0 - smoothstep(0.0, uCardR.y, seg(vW.xz, uCard.xy - uCard.zw, uCard.xy + uCard.zw) - uCardR.x);
      float sr = 1.0 - smoothstep(0.0, 0.5, seg(vW.xz, uRacer.xy - uRacer.zw, uRacer.xy + uRacer.zw) - 0.32);
      float a = clamp(0.55 * sc + 0.7 * sr, 0.0, 0.85);
      // the key light's pool on the wet ground under the pass (still), the pass's shadow cut into it
      vec2 pd = (vW.xz - uPool.xy) / uPool.z; float pool = exp(-dot(pd, pd) * 1.6) * uPool.w * (1.0 - sc) * (1.0 - sr) * (0.6 + 0.4 * wet);
      // (the rings' crests catch the pit lane's light a little, so they read on the dark water as well as in a reflection)
      gl_FragColor = vec4(R.rgb * k + vec3(1.0, 0.78, 0.52) * pool + vec3(1.0, 0.84, 0.62) * crest * 0.03 * (0.4 + wet), a);
    }` });
  const wet = new THREE.Mesh(new THREE.CircleGeometry(160, 96), wetM); wet.rotation.x = -Math.PI / 2; wet.renderOrder = -5; scene.add(wet); disposables.push(wetM, wet.geometry);

  // ---- light: still; the pass's light changes only as it tilts
  // (r17: a studio's lights, placed as the studio's softboxes are: the key soft and warm-white from high front left, a
  // cool rim from behind at each side for the edge, a little fill; the reflections come from the studio map)
  const at = (L, d) => new THREE.Vector3(...L.dir).normalize().multiplyScalar(d).add(CARD_AT);
  const key = new THREE.SpotLight(new THREE.Color(...STUDIO.key.col), 7, 0, 0.5, 1.0, 0);
  key.position.copy(at(STUDIO.key, 16)); key.target.position.copy(CARD_AT); scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(new THREE.Color(...STUDIO.rimR.col), 1.6); rim.position.copy(at(STUDIO.rimR, 20)); rim.target.position.copy(CARD_AT); scene.add(rim, rim.target);
  const rimL = new THREE.DirectionalLight(new THREE.Color(...STUDIO.rimL.col), 1.4); rimL.position.copy(at(STUDIO.rimL, 20)); rimL.target.position.copy(CARD_AT); scene.add(rimL, rimL.target);
  const fill = new THREE.HemisphereLight(new THREE.Color(0.22, 0.24, 0.3), new THREE.Color(0.05, 0.04, 0.03), 0.2); scene.add(fill);

  // ---- the pass
  const brush = createBrushTexture({ width: 256, height: 2048, seed: 1729, anisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()) });
  const frost = createFrostTexture({ size: 128, seed: 4099, anisotropy: 8 });
  const engF = makeEngraver(renderer, { width: 2048 }), engB = makeEngraver(renderer, { width: 2048 }), engN = makeEngraver(renderer, { width: 2048, sigma: 1.6 });
  const carbon = carbonWeave({ size: 512, anisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()) });
  const { mat: cardM, U: CU } = cardMaterial({ engF: engF.texture, engB: engB.texture, engN: engN.texture, brush, frost, carbon, carbonMm: CARBON.tileMm });
  cardM.envMap = studioRT.texture; cardM.envMapIntensity = 1.0;
  // the foil's lights: the studio's key, rims and top strip (directions from the pass, strength as the map has them)
  ['key', 'rimL', 'rimR', 'top'].forEach((k, i) => CU.uFL.value[i].set(...STUDIO[k].dir).normalize());
  CU.uFI.value.set(STUDIO.key.k * 0.55, STUDIO.rimL.k * 0.1, STUDIO.rimR.k * 0.1, STUDIO.top.k * 0.25);
  const cardGeo = cardGeometry();
  const pivot = new THREE.Group(); pivot.position.copy(CARD_AT); scene.add(pivot);
  const card = new THREE.Mesh(cardGeo, cardM); card.scale.setScalar(S); card.frustumCulled = false; pivot.add(card);
  disposables.push(brush, frost, carbon, engF, engB, engN, cardM, cardGeo);
  // (r19) the pass arrives sealed in a sheer film (src/sections/pouch.js), a child of the card; without its data the
  // card is simply shown
  let pouch = null;
  try { pouch = await makePouch({ envMap: studioRT.texture, glints: [[STUDIO.fill.dir, 1400, 0.35], [STUDIO.key.dir, 160, 2.0]] }); card.add(pouch.group); disposables.push(pouch); } catch (e) { console.warn('pass: no pouch', e); }

  // ---- the small racer in the livery chosen, on the ground in front of the pass
  const racer = ibl ? makeRacer(racerData, ibl.texture, { envIntensity: 1.15, look, circuit: true }) : makeRacer(racerData, envRT.texture, { envIntensity: 1.1 });   // (r13i: the traced pit lane's map)
  const rbox = new THREE.Box3().setFromObject(racer.mesh), rlen = rbox.max.x - rbox.min.x;
  const rs = RACER_AT[3] / Math.max(0.1, rlen);
  const rg = new THREE.Group(); rg.position.set(RACER_AT[0], 0, RACER_AT[1]); rg.rotation.y = RACER_AT[2]; rg.scale.setScalar(rs); rg.add(racer.mesh);
  // (r17: the pass is the subject; the racer, in the livery chosen, stands back in the dim at its left)
  const RACER_ON = !PLAIN; if (RACER_ON) scene.add(rg);   // (r19: the pass alone: the racer beside it left the frame busy)
  for (const o of racer.mesh.children) { o.castShadow = false; o.receiveShadow = false; }
  {
    const half = RACER_AT[3] * 0.38, dx = Math.cos(RACER_AT[2]) * half, dz = -Math.sin(RACER_AT[2]) * half;
    G.uRacer.value.set(RACER_AT[0], RACER_ON ? RACER_AT[1] : 999, dx, dz);
    rg.userData.nose = new THREE.Vector2(Math.cos(RACER_AT[2]), -Math.sin(RACER_AT[2]));
  }

  // ---- the name, standing on the ground for the footer
  const nameC = document.createElement('canvas');
  const nameTex = new THREE.CanvasTexture(nameC); nameTex.colorSpace = THREE.NoColorSpace; nameTex.generateMipmaps = true; nameTex.minFilter = THREE.LinearMipmapLinearFilter; nameTex.anisotropy = 8;
  const nameM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { tName: { value: nameTex }, uLit: { value: 0 }, uCol: { value: new THREE.Vector3(1.25, 1.18, 1.06) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tName; uniform float uLit; uniform vec3 uCol; varying vec2 vUv; void main(){ float a = texture2D(tName, vUv).a; float top = 0.55 + 0.75 * smoothstep(0.0, 1.0, vUv.y); gl_FragColor = vec4(uCol * top * uLit * a, a * uLit); }' });
  const nameMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), nameM); nameMesh.renderOrder = 2; scene.add(nameMesh); disposables.push(nameM, nameMesh.geometry, nameTex);
  let nameAspect = 0, nameFoot = 0.5;
  async function drawName(text) {
    await document.fonts?.ready;
    const F = faces(), px = 220, g = nameC.getContext('2d');
    const font = `italic 800 ${px}px ${F.name}`;
    g.font = font; try { g.fontStretch = 'expanded'; } catch { /* (older canvas) */ }
    const m = g.measureText(text), pad = Math.round(px * 0.2);
    const asc = m.actualBoundingBoxAscent || px * 0.72, desc = Math.max(0, m.actualBoundingBoxDescent || 0);
    nameC.width = Math.ceil(m.width + 2 * pad); nameC.height = Math.ceil(asc + desc + 2 * pad);
    g.font = font; try { g.fontStretch = 'expanded'; } catch { /* (older canvas) */ }
    g.clearRect(0, 0, nameC.width, nameC.height); g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; g.fillText(text, pad, pad + asc);
    nameTex.needsUpdate = true;
    nameAspect = nameC.height / nameC.width; nameFoot = (pad + asc) / nameC.height;   // (the plane is centred: its baseline goes on y 0)
  }

  // ---- haze in the air between the pass and the pit lane's far end (still, two layers at two depths)
  const HAZE_F = 'uniform float uK; uniform vec3 uC; varying vec2 vUv;' + NOISE + ' void main(){ float n = fbm(vUv * vec2(3.0, 1.6) + 1.7) ; float band = smoothstep(0.0, 0.3, vUv.y) * (1.0 - smoothstep(0.35, 0.9, vUv.y)) * smoothstep(0.0, 0.25, vUv.x) * (1.0 - smoothstep(0.75, 1.0, vUv.x)); gl_FragColor = vec4(uC * uK * band * (0.4 + n), 1.0); }';
  const hazes = [[34, 30, 9, 0.5], [70, 70, 16, 0.35]].map(([z, w, h, k]) => {
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uK: { value: k * 0.018 }, uC: { value: new THREE.Vector3(1.0, 0.78, 0.55) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: HAZE_F });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(0, h * 0.4, -z); p.renderOrder = -4; p.visible = !PLAIN; scene.add(p); disposables.push(m, p.geometry);
    return p;
  });

  const camera = new THREE.PerspectiveCamera(PIT.vfov / DEG * 0.9, 16 / 9, 0.1, 2000);
  const mirror = makeMirror(renderer, scene, camera, U, { hide: [pit, base, wet, ...hazes], blur: 12 });   // (r15: 2.5 -> 12)

  // ---- the engravings
  const kit = (g) => typeKit(g);
  const keep = (fn) => { const rt = renderer.getRenderTarget(); fn(); renderer.setRenderTarget(rt); };
  function engraveFront({ callsign, number, livery }) {
    const L = TEXT_L, R = CARD.w - 6.2;
    keep(() => engF.engrave((g, k) => {
      const t = kit(g);
      t('NIGHT CIRCUIT', { x: L, base: 9.2, capMm: 2.3, k, fam: 'name', style: 'italic', weight: 800, stretch: 'expanded', track: 0.06 });
      t('PIT PASS', { x: R, base: 9.2, capMm: 1.6, k, weight: 700, track: 0.12, align: 'right' });
      t(liveryOf(livery).label.toUpperCase(), { x: L, base: 39.4, capMm: 1.7, k, weight: 600, track: 0.14 });
      t(callsign || ' ', { x: L, base: CARD.h - 6.2, capMm: 7.4, k, fam: 'disp', weight: 800, stretch: 'extra-condensed', track: 0.01, maxMm: R - L });   // (r18: the display face, upright)
    }));
    // (r17) the number: hot-stamped holographic foil, its own height field (raised)
    keep(() => engN.engrave((g, k) => { kit(g)(number, { x: R + 0.6, base: 39.4, capMm: 25, k, weight: 700, stretch: 'extra-condensed', track: -0.01, align: 'right' }); }));
  }
  function engraveBack({ callsign, number, lines, date }) {
    keep(() => engB.engrave((g, k) => {
      const t = kit(g), L = 6.2, R = CARD.w - 6.2;
      t('NIGHT CIRCUIT', { x: L, base: 9.2, capMm: 2.3, k, fam: 'name', style: 'italic', weight: 800, stretch: 'expanded', track: 0.06 });
      t(date, { x: R, base: 9.2, capMm: 1.7, k, weight: 600, track: 0.04, align: 'right' });
      lines.forEach((l, i) => t(l, { x: L, base: 17.4 + i * 4.6, capMm: 2.05, k, weight: 500, track: 0.01 }));
      // the code: a cut panel (light) with the bars left in the coating (dark), quiet zones of ten modules each side
      const code = `${callsign}-${number}`, bars = code128(code), mods = bars.reduce((a, b) => a + b, 0) + 20;
      const x0 = L, x1 = R, y0 = 33.0, y1 = 45.2, mw = (x1 - x0) / mods;
      g.fillStyle = '#fff'; g.fillRect(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k);
      g.fillStyle = '#000';
      let x = x0 + 10 * mw;
      bars.forEach((w, i) => { if (i % 2 === 0) g.fillRect(x * k, (y0 + 1.2) * k, w * mw * k, (y1 - y0 - 2.4) * k); x += w * mw; });
      g.fillStyle = '#fff';
      t(code, { x: (x0 + x1) / 2, base: 49.6, capMm: 1.6, k, weight: 600, track: 0.16, align: 'center' });
    }));
  }

  // ---- state from the section
  const st = { u: 0, px: 0.5, py: 0.5, frameTop: 0, yaw: 0, pitch: 0, lit: 0 };
  const tmp = new THREE.Vector3(), tgt = new THREE.Vector3(), q = new THREE.Quaternion(), rc = new THREE.Raycaster(); let di = 0;
  function pose(info, { u = st.u, px = st.px, py = st.py, frameTop = st.frameTop } = {}) {
    const e = u * u * (3 - 2 * u);
    // (the pointer moves the camera a little, which the plate follows by its depth; as the footer comes the camera only
    // turns down and narrows its view, a crop of the plate, so the plate is never seen from where it was not made)
    const ox = (px - 0.5) * 0.3 * (1 - e), oy = (0.5 - py) * 0.1 * (1 - e);
    camera.position.set(ox, PIT.h + oy, 0);
    const p1 = CAM.pitch1 + (CAM.pitch1P - CAM.pitch1) * portraitK(info.cssW / info.cssH);
    const pitch = (CAM.pitch0 + (p1 - CAM.pitch0) * e) * DEG;
    tgt.set(camera.position.x * 0.5, camera.position.y + Math.tan(pitch) * 17, -17);
    camera.lookAt(tgt);
    camera.aspect = info.cssW / info.cssH;
    camera.fov = (CAM.fov0 + (CAM.fov1 - CAM.fov0) * e) * (info.pic ? 0.84 : 1);   // (the picture: the pass larger in it)
    // (the name as wide as the closing frame asks)
    const fw = 2 * Math.tan((CAM.fov1 / 2) * DEG) * camera.aspect * Math.hypot(NAME_AT.z, PIT.h);
    if (nameAspect) { const w = NAME_AT.fill * fw; nameMesh.scale.set(w, w * nameAspect, 1); nameMesh.position.set(NAME_AT.x, w * nameAspect * nameFoot - (w * nameAspect) / 2, NAME_AT.z); }
    // (on a narrower window the pass sits a little left, clear of the making beside it)
    const aspect = info.cssW / info.cssH, pk = portraitK(aspect), narrow = Math.min(1, Math.max(0, (1.78 - aspect) / 0.18));
    const sx = info.pic ? 0 : info.cssW * (SHIFT + 0.004 * narrow) * (1 - e) * (1 - pk);   // (r19: 0.03 before; 0.004 leaves the film air under the headline as it rises)
    // (a portrait screen: the plate cannot widen (its frame is the view), so the pass is made smaller, at most 80 % (52 % on
    // the narrowest) of the width the camera sees where it stands, and it stands high, the making under it: css/phone.css)
    const seen = 2 * Math.tan((CAM.fov0 / 2) * DEG) * aspect * Math.hypot(CARD_AT.z, PIT.h - CARD_AT.y);
    pivot.scale.setScalar(Math.min(1, ((0.8 - 0.28 * pk) * seen) / CARD_W) * (1 - 0.13 * narrow * (1 - pk)));   // (r17: a 16:10 window keeps the making's column clear; r19: 0.1 -> 0.13, room for the film either side)
    const dy = info.pic ? 0 : -info.cssH * DROP * (1 - e) * (1 - pk);
    camera.setViewOffset(info.cssW, info.cssH, sx, -frameTop + dy + info.cssH * pk * (0.14 * (1 - e) + 0.1 * e), info.cssW, info.cssH);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }
  function placeCard() {
    card.rotation.set(st.pitch, st.yaw, 0, 'YXZ');
    // (as the footer comes the pass rises away out of the frame, its reflection going with it; the name is where it stood)
    const rise = st.u < 0.04 ? 0 : Math.pow(Math.min(1, (st.u - 0.04) / 0.6), 1.35);
    pivot.position.copy(CARD_AT); pivot.position.y += 0.008 * (1 + Math.sin(st.T * 0.6)) + 5.2 * rise;
    pivot.updateMatrixWorld(true);
    // its shadow: the footprint as a segment along the card's own x (turned by its yaw), softer with its height
    tmp.set(1, 0, 0).applyQuaternion(card.getWorldQuaternion(q)); tmp.y = 0;
    const half = (CARD_W / 2) * pivot.scale.x * Math.max(0.12, Math.hypot(tmp.x, tmp.z));
    tmp.normalize().multiplyScalar(half - 0.4);
    G.uCard.value.set(CARD_AT.x, CARD_AT.z, tmp.x, tmp.z); G.uCardR.value.set(0.12, 0.7);   // (r17: it stands on the floor: a tighter contact shadow)
  }

  return {
    scene, camera, racer, nameReady: drawName('NIGHT CIRCUIT'), pouch: !!pouch,
    engraveFront, engraveBack,
    // the pass's box on screen at rest (css px): where the page puts the area that turns it
    cardRect(info) {
      pose(info, { u: 0, px: 0.5, py: 0.5, frameTop: 0 });
      const keepR = card.rotation.clone(); card.rotation.set(0, 0, 0); pivot.position.copy(CARD_AT); pivot.updateMatrixWorld(true);
      let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        tmp.set((x * CARD.w) / 2, (y * CARD.h) / 2, 0).applyMatrix4(card.matrixWorld).project(camera);
        const sx = (tmp.x + 1) / 2 * info.cssW, sy = (1 - tmp.y) / 2 * info.cssH;
        l = Math.min(l, sx); r = Math.max(r, sx); t = Math.min(t, sy); b = Math.max(b, sy);
      }
      card.rotation.copy(keepR);
      return { left: l, top: t, width: r - l, height: b - t };
    },
    pouchHits(rects, info) { if (!pouch) return null; card.updateMatrixWorld(true); return pouch.hits(card.matrixWorld, camera, info, rects); },
    setLivery(id) { racer.setLivery(id); const L = liveryOf(id); CU.uInA.value.set(L.main[0], L.main[1], L.main[2]); CU.uInB.value.set(L.accent[0], L.accent[1], L.accent[2]); },
    // a ring in the water at a point on the screen (css px), k its strength
    drop(x, y, k, info, age = 0) {
      const nx = (x / info.cssW) * 2 - 1, ny = 1 - (y / info.cssH) * 2;
      rc.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const t = rc.ray.direction.y < -1e-4 ? -rc.ray.origin.y / rc.ray.direction.y : -1; if (t <= 0) return;
      const p = rc.ray.origin.clone().addScaledVector(rc.ray.direction, t);
      const dd = G.uDrop.value[di++ % 4]; dd.set(p.x, p.z, U.uT.value - age, k);
    },
    update(s, info) {
      Object.assign(st, s);
      U.uT.value = s.T ?? 0;
      nameM.uniforms.uLit.value = s.lit ?? 0;
      // (the name turns a little toward the pointer as it stands there: a still depth, no light crosses it)
      nameMesh.rotation.y = -((s.px ?? 0.5) - 0.5) * 0.14 * (s.lit ?? 0); nameMesh.rotation.x = ((s.py ?? 0.5) - 0.5) * 0.06 * (s.lit ?? 0);
      pose(info); placeCard();
      if (pouch && s.pouch != null) pouch.set(s.pouch);
      // (as the footer comes the racer backs away out of the frame's left: the name is the closing frame's one subject)
      const off = 10 * Math.pow(Math.min(1, Math.max(0, (st.u - 0.02) / 0.4)), 1.5), nz = rg.userData.nose;
      rg.position.set(RACER_AT[0] - nz.x * off, 0, RACER_AT[1] - nz.y * off);
      if (RACER_ON) { G.uRacer.value.x = rg.position.x; G.uRacer.value.y = rg.position.z; }
      // the water: its clock (runs in captures too), the swell (none for reduced motion), and the pointer's point on the
      // ground for its rings (k from the section: 0 unless the pointer is here; only near the pass, going as the footer comes)
      U.uT.value = s.Tw ?? s.T ?? 0;
      G.uPtr.value.w = s.calm ? 0 : 1;
      { const c = Math.min(1, Math.max(0, ((s.u ?? st.u) - 0.3) / 0.5)); G.uCalm.value = c * c * (3 - 2 * c); }
      let pk = (s.ptrK ?? 0) * (1 - Math.min(1, Math.max(0, st.u / 0.3)));
      if (pk > 0.001) {
        rc.setFromCamera(new THREE.Vector2((s.px ?? 0.5) * 2 - 1, 1 - (s.py ?? 0.5) * 2), camera);
        const t = rc.ray.direction.y < -1e-4 ? -rc.ray.origin.y / rc.ray.direction.y : -1;
        if (t > 0) { const gx = rc.ray.origin.x + rc.ray.direction.x * t, gz = rc.ray.origin.z + rc.ray.direction.z * t; pk *= 1 - Math.min(1, Math.max(0, (Math.hypot(gx - CARD_AT.x, gz - CARD_AT.z) - 8) / 4)); G.uPtr.value.x = gx; G.uPtr.value.y = gz; } else pk = 0;
      }
      G.uPtr.value.z = pk;
      // the words' zones for the plate (css px, y down, to drawing px, y up)
      const Z = plateM.uniforms, dpr = info.dpr ?? 1;
      (s.zones || []).slice(0, 2).forEach((r, i) => Z.uZone.value[i].set(r.left * dpr, (info.cssH - r.bottom) * dpr, r.right * dpr, (info.cssH - r.top) * dpr));
      Z.uZoneK.value.set(s.zones?.[0] ? 0.82 : 0, s.zones?.[1] ? 0.45 : 0);
    },
    render(r, target) {
      CU.uMir.value = 0.55 * (1 - Math.min(1, Math.max(0, (st.u - 0.08) / 0.4)));   // (r17: the bright foil and type give back less: nothing reads twice)
      mirror.render(target);
      CU.uMir.value = 1;
      r.setRenderTarget(target);
      r.render(scene, camera);
    },
    // the pass as shown, front up, as a picture: the section's view at the pass (no footer), through the page's post
    async picture(width, height, grade = PASS_LOOK) {
      const keepS = { ...st }; let restoreZ = () => {};
      const rgOn = rg.visible; rg.visible = false;   // (r17: the picture is the pass alone; the racer would stand cut at its edge)
      const pgOn = pouch ? pouch.group.visible : false; if (pouch) pouch.group.visible = false;   // (r19: and out of its film)
      const was = renderer.getRenderTarget();
      const post = new Post(renderer, { samples: 4, bloomLevels: 6 }); post.setSize(width, height);
      const ldr = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false, colorSpace: THREE.NoColorSpace });
      try {
        const zk = plateM.uniforms.uZoneK.value.clone(); plateM.uniforms.uZoneK.value.set(0, 0); restoreZ = () => plateM.uniforms.uZoneK.value.copy(zk);   // (no words on the picture)
        st.u = 0; st.frameTop = 0; st.yaw = ((st.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); if (Math.abs(st.yaw - Math.PI) < Math.PI / 2) st.yaw -= Math.PI;
        const info = { cssW: width, cssH: height, pic: true };
        pose(info, { u: 0, frameTop: 0, px: st.px, py: st.py }); placeCard();
        const hdr = post.hdr; hdr.scissorTest = false;
        renderer.setRenderTarget(hdr); renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
        CU.uMir.value = 0.55; mirror.render(hdr); CU.uMir.value = 1;
        renderer.setRenderTarget(hdr); renderer.render(scene, camera);
        post.finish({ exposure: 1, bloom: 0.3, threshold: 2.2, knee: 1, contrast: 1.2, pivot: 0.606, saturation: 1, vignette: 0.28, ...grade, time: 0, target: ldr });
        const px = new Uint8Array(width * height * 4); renderer.readRenderTargetPixels(ldr, 0, 0, width, height, px);
        const c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d'); const im = g.createImageData(width, height), row = width * 4;
        for (let y = 0; y < height; y++) im.data.set(px.subarray((height - 1 - y) * row, (height - y) * row), y * row);
        g.putImageData(im, 0, 0);
        return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('pass: the picture could not be made'))), 'image/png'));
      } finally {
        rg.visible = rgOn; if (pouch) pouch.group.visible = pgOn; restoreZ(); Object.assign(st, keepS); post.dispose(); ldr.dispose(); renderer.setRenderTarget(was);
      }
    },
    dispose() { mirror.dispose(); racer.dispose?.(); for (const d of disposables) d.dispose?.(); },
  };
}
