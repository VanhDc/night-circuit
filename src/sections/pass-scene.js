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
import { CARD, cardGeometry, makeEngraver, typeKit, code128, cardMaterial } from './pass-card.js';
import { createBrushTexture, createFrostTexture } from '../pass/card-maps.js';
import { faces } from '../pass/faces.js';
import { makeMirror, floorUniforms, NOISE } from './set.js';
import { makeRacer, liveryOf } from './racer.js';
import { Post } from '../../drive/gfx/post.js';
import { ver } from '../media.js';

const DISP_REF = 10;   // (disparity 1 at 10 m: nearer than the plate's foot)
export const PIT = { url: 'landings/pit-wall.webp', depth: 'landings/pit-wall-depth.webp', h: 2.6, pitch: -0.89, hfov: 2 * Math.atan(18 / 50), vfov: 2 * Math.atan(10.125 / 50), near: 0.1, far: 1000 };
const DEG = Math.PI / 180;
const CARD_W = 4.9, S = CARD_W / CARD.w;              // metres per mm
const CARD_AT = new THREE.Vector3(0.0, 0.2 + (CARD.h * S) / 2, -17);
const RACER_AT = [-3.55, -16.8, -70 * DEG, 2.5];        // x, z, yaw, length (m): beside the pass's lower left, facing us, clear of it
// (placed by projecting both at the pass's tilt extremes and the pointer's camera moves: 45 px of air or more and 30 px
// inside the frame's left edge, at 1920 x 1080 and 1440 x 900)
const NAME_AT = { x: 0.0, z: -18.5, fill: 0.86 };       // (where the pass stood: it rises away and the name is there, 86 % of the frame wide)
const CAM = { pitch0: -1.9, fov0: (2 * Math.atan(10.125 / 50) / DEG) * 0.9, pitch1: -4.5, fov1: 15 };   // (both frames inside the plate's)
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

  // ---- the pit lane: the plate seen from this camera. Each pixel's ray is looked up in the plate's camera (a turn of the
  // camera is exact, the tilt to the footer is a crop of the plate), and the camera's small sideways moves shift it by the
  // plate's disparity, blurred and clamped, so near things part from far ones without any edge opening. The words' zones
  // are calmed: the plate darker and softer under them
  const plateM = new THREE.ShaderMaterial({ depthWrite: false, depthTest: false,
    uniforms: { tPlate: { value: plate.tex }, tDisp: { value: plate.disp }, uGain: { value: 1.35 }, uInvProj: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() },
      uT: { value: new THREE.Vector3() }, uTan: { value: new THREE.Vector2(Math.tan(PIT.hfov / 2), Math.tan(PIT.vfov / 2)) }, uPitch: { value: PIT.pitch * DEG },
      uZone: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uZoneK: { value: new THREE.Vector2() }, uDpr: { value: 1 } },
    vertexShader: 'varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `uniform sampler2D tPlate, tDisp; uniform float uGain, uPitch, uDpr; uniform mat4 uInvProj; uniform mat3 uCamRot; uniform vec3 uT; uniform vec2 uTan, uZoneK; uniform vec4 uZone[2]; varying vec2 vNdc;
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
      vec3 col = texture2D(tPlate, uv).rgb;
      // under the words: darker and softer, faded in from well outside their boxes (no edge)
      float z = max(uZoneK.x * zone(uZone[0], 220.0 * uDpr), uZoneK.y * zone(uZone[1], 260.0 * uDpr));
      if (z > 0.001) col = mix(col, textureLod(tPlate, uv, 4.0).rgb * 0.3, z);
      gl_FragColor = vec4(col * uGain, 1.0);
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
  const U = floorUniforms();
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
  const G = { uCard: { value: new THREE.Vector4() }, uCardR: { value: new THREE.Vector2(0.5, 0.6) }, uRacer: { value: new THREE.Vector4() }, uSharp: { value: 0.45 }, uPool: { value: new THREE.Vector4(0, -16.4, 3.6, 0.05) }, uDrop: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -99, 0)) } };
  const wetM = new THREE.ShaderMaterial({ transparent: true, depthWrite: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { ...U, ...G },
    vertexShader: 'uniform mat4 uTexMat; varying vec3 vW; varying vec4 vRefl; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vRefl = uTexMat * w; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D tRefl, tReflBlur; uniform float uT, uSharp; uniform vec4 uCard, uRacer, uPool, uDrop[4]; uniform vec2 uCardR; varying vec3 vW; varying vec4 vRefl;` + NOISE + `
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
      vec4 R = mix(textureLod(tReflBlur, ruv, 0.0), textureLod(tRefl, ruv, 0.0), max(uSharp, smoothstep(0.85, 1.0, wet)));
      float near = 1.0 - smoothstep(30.0, 60.0, length(vW.xz - uCard.xy));
      float k = mix(0.1, 0.62, F) * wet * near;
      // soft shadows: the pass over its footprint (a segment, softer with its height), the racer over its length
      float sc = 1.0 - smoothstep(0.0, uCardR.y, seg(vW.xz, uCard.xy - uCard.zw, uCard.xy + uCard.zw) - uCardR.x);
      float sr = 1.0 - smoothstep(0.0, 0.5, seg(vW.xz, uRacer.xy - uRacer.zw, uRacer.xy + uRacer.zw) - 0.32);
      float a = clamp(0.55 * sc + 0.7 * sr, 0.0, 0.85);
      // the key light's pool on the wet ground under the pass (still), the pass's shadow cut into it
      vec2 pd = (vW.xz - uPool.xy) / uPool.z; float pool = exp(-dot(pd, pd) * 1.6) * uPool.w * (1.0 - sc) * (1.0 - sr) * (0.6 + 0.4 * wet);
      gl_FragColor = vec4(R.rgb * k + vec3(1.0, 0.78, 0.52) * pool, a);
    }` });
  const wet = new THREE.Mesh(new THREE.CircleGeometry(160, 96), wetM); wet.rotation.x = -Math.PI / 2; wet.renderOrder = -5; scene.add(wet); disposables.push(wetM, wet.geometry);

  // ---- light: still; the pass's light changes only as it tilts
  const key = new THREE.SpotLight(new THREE.Color(1.0, 0.8, 0.58), 9, 0, 0.42, 1.0, 0);
  key.position.set(-9, 11, -6); key.target.position.copy(CARD_AT); scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(new THREE.Color(0.7, 0.8, 1.0), 1.4); rim.position.set(9, 7, -32); rim.target.position.copy(CARD_AT); scene.add(rim, rim.target);
  const fill = new THREE.HemisphereLight(new THREE.Color(0.25, 0.28, 0.35), new THREE.Color(0.06, 0.045, 0.03), 0.25); scene.add(fill);

  // ---- the pass
  const brush = createBrushTexture({ width: 256, height: 2048, seed: 1729, anisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()) });
  const frost = createFrostTexture({ size: 128, seed: 4099, anisotropy: 8 });
  const engF = makeEngraver(renderer, { width: 2048 }), engB = makeEngraver(renderer, { width: 2048 });
  const { mat: cardM, U: CU } = cardMaterial({ engF: engF.texture, engB: engB.texture, brush, frost });
  cardM.envMap = envRT.texture; cardM.envMapIntensity = 1.0;
  const cardGeo = cardGeometry();
  const pivot = new THREE.Group(); pivot.position.copy(CARD_AT); scene.add(pivot);
  const card = new THREE.Mesh(cardGeo, cardM); card.scale.setScalar(S); card.frustumCulled = false; pivot.add(card);
  disposables.push(brush, frost, engF, engB, cardM, cardGeo);

  // ---- the small racer in the livery chosen, on the ground in front of the pass
  const racer = ibl ? makeRacer(racerData, ibl.texture, { envIntensity: 2.0, look, circuit: true }) : makeRacer(racerData, envRT.texture, { envIntensity: 1.1 });   // (r13i: the traced pit lane's map)
  const rbox = new THREE.Box3().setFromObject(racer.mesh), rlen = rbox.max.x - rbox.min.x;
  const rs = RACER_AT[3] / Math.max(0.1, rlen);
  const rg = new THREE.Group(); rg.position.set(RACER_AT[0], 0, RACER_AT[1]); rg.rotation.y = RACER_AT[2]; rg.scale.setScalar(rs); rg.add(racer.mesh); scene.add(rg);
  for (const o of racer.mesh.children) { o.castShadow = false; o.receiveShadow = false; }
  {
    const half = RACER_AT[3] * 0.38, dx = Math.cos(RACER_AT[2]) * half, dz = -Math.sin(RACER_AT[2]) * half;
    G.uRacer.value.set(RACER_AT[0], RACER_AT[1], dx, dz);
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
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uK: { value: k * 0.035 }, uC: { value: new THREE.Vector3(1.0, 0.78, 0.55) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: HAZE_F });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(0, h * 0.4, -z); p.renderOrder = -4; scene.add(p); disposables.push(m, p.geometry);
    return p;
  });

  const camera = new THREE.PerspectiveCamera(PIT.vfov / DEG * 0.9, 16 / 9, 0.1, 2000);
  const mirror = makeMirror(renderer, scene, camera, U, { hide: [pit, base, wet, ...hazes], blur: 2.5 });

  // ---- the engravings
  const kit = (g) => typeKit(g);
  const keep = (fn) => { const rt = renderer.getRenderTarget(); fn(); renderer.setRenderTarget(rt); };
  function engraveFront({ callsign, number, livery }) {
    keep(() => engF.engrave((g, k) => {
      const t = kit(g), L = 16, R = CARD.w - 6.2;
      t('NIGHT CIRCUIT', { x: L, base: 9.2, capMm: 2.3, k, fam: 'name', style: 'italic', weight: 800, stretch: 'expanded', track: 0.06 });
      t('PIT PASS', { x: R, base: 9.2, capMm: 1.55, k, weight: 600, track: 0.12, align: 'right' });
      t(number, { x: R + 0.6, base: 39.4, capMm: 25, k, weight: 700, stretch: 'extra-condensed', track: -0.01, align: 'right' });
      t(liveryOf(livery).label.toUpperCase(), { x: L, base: 39.4, capMm: 1.7, k, weight: 600, track: 0.14 });
      t(callsign || ' ', { x: L, base: CARD.h - 6.2, capMm: 5.6, k, fam: 'name', style: 'italic', weight: 800, stretch: 'expanded', track: 0.01, maxMm: R - L });
    }));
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
    const pitch = (CAM.pitch0 + (CAM.pitch1 - CAM.pitch0) * e) * DEG;
    tgt.set(camera.position.x * 0.5, camera.position.y + Math.tan(pitch) * 17, -17);
    camera.lookAt(tgt);
    camera.aspect = info.cssW / info.cssH;
    camera.fov = CAM.fov0 + (CAM.fov1 - CAM.fov0) * e;
    // (the name as wide as the closing frame asks)
    const fw = 2 * Math.tan((CAM.fov1 / 2) * DEG) * camera.aspect * Math.hypot(NAME_AT.z, PIT.h);
    if (nameAspect) { const w = NAME_AT.fill * fw; nameMesh.scale.set(w, w * nameAspect, 1); nameMesh.position.set(NAME_AT.x, w * nameAspect * nameFoot - (w * nameAspect) / 2, NAME_AT.z); }
    // (on a narrower window the pass sits a little left, clear of the making beside it)
    const aspect = info.cssW / info.cssH, sx = info.cssW * 0.04 * Math.min(1, Math.max(0, (1.78 - aspect) / 0.18)) * (1 - e);
    camera.setViewOffset(info.cssW, info.cssH, sx, -frameTop, info.cssW, info.cssH);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }
  function placeCard() {
    card.rotation.set(st.pitch, st.yaw, 0, 'YXZ');
    // (as the footer comes the pass rises away out of the frame, its reflection going with it; the name is where it stood)
    const rise = st.u < 0.04 ? 0 : Math.pow(Math.min(1, (st.u - 0.04) / 0.6), 1.35);
    pivot.position.copy(CARD_AT); pivot.position.y += 0.06 * Math.sin(st.T * 0.6) + 5.2 * rise;
    pivot.updateMatrixWorld(true);
    // its shadow: the footprint as a segment along the card's own x (turned by its yaw), softer with its height
    tmp.set(1, 0, 0).applyQuaternion(card.getWorldQuaternion(q)); tmp.y = 0;
    const half = (CARD_W / 2) * Math.max(0.12, Math.hypot(tmp.x, tmp.z));
    tmp.normalize().multiplyScalar(half - 0.4);
    G.uCard.value.set(CARD_AT.x, CARD_AT.z, tmp.x, tmp.z); G.uCardR.value.set(0.35, 1.1);
  }

  return {
    scene, camera, racer, nameReady: drawName('NIGHT CIRCUIT'),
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
      // (as the footer comes the racer backs away out of the frame's left: the name is the closing frame's one subject)
      const off = 10 * Math.pow(Math.min(1, Math.max(0, (st.u - 0.02) / 0.4)), 1.5), nz = rg.userData.nose;
      rg.position.set(RACER_AT[0] - nz.x * off, 0, RACER_AT[1] - nz.y * off);
      G.uRacer.value.x = rg.position.x; G.uRacer.value.y = rg.position.z;
      // the words' zones for the plate (css px, y down, to drawing px, y up)
      const Z = plateM.uniforms, dpr = info.dpr ?? 1;
      (s.zones || []).slice(0, 2).forEach((r, i) => Z.uZone.value[i].set(r.left * dpr, (info.cssH - r.bottom) * dpr, r.right * dpr, (info.cssH - r.top) * dpr));
      Z.uZoneK.value.set(s.zones?.[0] ? 0.82 : 0, s.zones?.[1] ? 0.45 : 0);
    },
    render(r, target) {
      CU.uMir.value = 1 - Math.min(1, Math.max(0, (st.u - 0.08) / 0.4));
      mirror.render(target);
      CU.uMir.value = 1;
      r.setRenderTarget(target);
      r.render(scene, camera);
    },
    // the pass as shown, front up, as a picture: the section's view at the pass (no footer), through the page's post
    async picture(width, height, grade = PASS_LOOK) {
      const keepS = { ...st }; let restoreZ = () => {};
      const was = renderer.getRenderTarget();
      const post = new Post(renderer, { samples: 4, bloomLevels: 6 }); post.setSize(width, height);
      const ldr = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false, colorSpace: THREE.NoColorSpace });
      try {
        const zk = plateM.uniforms.uZoneK.value.clone(); plateM.uniforms.uZoneK.value.set(0, 0); restoreZ = () => plateM.uniforms.uZoneK.value.copy(zk);   // (no words on the picture)
        st.u = 0; st.frameTop = 0; st.yaw = ((st.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); if (Math.abs(st.yaw - Math.PI) < Math.PI / 2) st.yaw -= Math.PI;
        const info = { cssW: width, cssH: height };
        pose(info, { u: 0, frameTop: 0, px: st.px, py: st.py }); placeCard();
        const hdr = post.hdr; hdr.scissorTest = false;
        renderer.setRenderTarget(hdr); renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
        mirror.render(hdr);
        renderer.setRenderTarget(hdr); renderer.render(scene, camera);
        post.finish({ exposure: 1, bloom: 0.3, threshold: 2.2, knee: 1, contrast: 1.2, pivot: 0.606, saturation: 1, vignette: 0.28, ...grade, time: 0, target: ldr });
        const px = new Uint8Array(width * height * 4); renderer.readRenderTargetPixels(ldr, 0, 0, width, height, px);
        const c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d'); const im = g.createImageData(width, height), row = width * 4;
        for (let y = 0; y < height; y++) im.data.set(px.subarray((height - 1 - y) * row, (height - y) * row), y * row);
        g.putImageData(im, 0, 0);
        return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('pass: the picture could not be made'))), 'image/png'));
      } finally {
        restoreZ(); Object.assign(st, keepS); post.dispose(); ldr.dispose(); renderer.setRenderTarget(was);
      }
    },
    dispose() { mirror.dispose(); racer.dispose?.(); for (const d of disposables) d.dispose?.(); },
  };
}
