// Garage notes' scene (r13d; the section is src/sections/notes.js): the three notes' pictures as lit plates standing in
// depth in the dark hall, on the wet floor, the newest largest and nearest; the camera drifts past them with the scroll,
// slowly, each plate coming to the middle in turn while a band of light crosses it, the pointer shifting the view a
// little. The floor gives them back (src/sections/set.js); the hall behind is the hangar out of focus, darker still.
import * as THREE from 'three';
import { portraitK } from './portrait.js';
import { patchFloor, BACK_V, BACK_F, makeMirror, floorUniforms, backUniforms } from './set.js';

const PLATE_V = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// a picture lit from within, cover-fitted to its plate (uFit: its share of the picture, uOff: where that share sits), the
// band of light crossing it on a slant, the plate dimmer while it is not the one in front
const PLATE_F = `uniform sampler2D tPic; uniform vec2 uFit, uOff; uniform float uK, uBand, uGain, uA; varying vec2 vUv;
vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main(){
  vec2 uv = uOff + vUv * uFit;
  vec3 c = lin(texture2D(tPic, vec2(uv.x, 1.0 - uv.y)).rgb);
  float x = vUv.x + (vUv.y - 0.5) * 0.18;
  float b = exp(-pow((x - uBand) / 0.07, 2.0)) + 0.3 * exp(-pow((x - uBand + 0.12) / 0.16, 2.0));
  c *= uGain * mix(0.32, 1.0, uK);
  c += c * b * 1.8 + vec3(1.0, 0.86, 0.66) * b * 0.04 * uK;
  // (its edge a hair darker: the plate's own frame of shadow, no drawn border)
  vec2 e = min(vUv, 1.0 - vUv);
  c *= 0.82 + 0.18 * smoothstep(0.0, 0.012, min(e.x, e.y));
  // (r13h audit #23: the plate's edge feathered over a pixel of its own footprint, so a tilted plate has no steps)
  vec2 eg = min(vUv, 1.0 - vUv) / max(fwidth(vUv), vec2(1e-5)); float edge = clamp(min(eg.x, eg.y) - 0.25, 0.0, 1.0);
  gl_FragColor = vec4(c * uA * edge, uA * edge);   // (premultiplied: a waiting plate is not there until the camera turns to it)
}`;

// the plates: width, height (m), place on the floor (x, z), turn (deg)
// (r13e: one size for all three, alternating a little either side of the camera's line, turned only slightly; each is
// featured in turn from the same distance, filling the left or the right two thirds of the frame)
const PW = 5.0, PH = 3.15, GAP = 13;   // (r13f: narrower, so the text beside it has real room)
const PLATES = [
  { w: PW, h: PH, x: -1.6, z: 0, yaw: 6 },
  { w: PW, h: PH, x: 1.6, z: -GAP, yaw: -6 },
  { w: PW, h: PH, x: -1.6, z: -2 * GAP, yaw: 6 },
];
export const FOCUS = [0.12, 0.5, 0.88];   // (where each plate is the one featured, in the section's progress)
export const SIDE = PLATES.map((P) => (P.x < 0 ? 'right' : 'left'));   // (the copy's third: opposite its plate)
const LIFT = 0.32;   // (the plates stand a little off the floor, on their own shadow)

export async function makeNotesScene(stage, env, srcs) {
  const { renderer } = stage;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(new THREE.Color(0.012, 0.008, 0.005), 0.022);
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 200);
  const disposables = [];
  const U = floorUniforms(); U.uHaze.value.set(0.012, 0.008, 0.005); U.uSharp.value = 0.75; U.uWarp.value = 0.5;   // (r13g4c: the plates' reflections crisp)
  const load = (src) => new Promise((res, rej) => { const img = new Image(); img.decoding = 'async'; img.onload = () => res(img); img.onerror = rej; img.src = new URL(src, document.baseURI).href; });
  const imgs = await Promise.all(srcs.map(load));
  // (r13g4: each picture brought to the same level when featured: its mean brightness measured on a small copy, a gain
  // toward the middle one's, so a darker picture (the thruster lines) is not a dimmer plate; whites are left to the tone map,
  // which bends the gain down, hence the power: measured on screen, the three plates now read at one level)
  const meanOf = (img) => { const c = document.createElement('canvas'); c.width = 40; c.height = 25; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 40, 25);
    const d = g.getImageData(0, 0, 40, 25).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return s / (d.length / 4); };
  const means = imgs.map(meanOf), mid = [...means].sort((a, b) => a - b)[1] ?? means[0];
  const gains = means.map((m) => Math.min(3.0, Math.max(0.85, Math.pow(mid / Math.max(1, m), 2.3))));
  const plates = PLATES.map((P, i) => {
    const img = imgs[i];
    const t = new THREE.Texture(img); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.needsUpdate = true;
    // cover: the plate's aspect out of the picture's, centred
    const ia = img.naturalWidth / img.naturalHeight, pa = P.w / P.h;
    const fit = pa < ia ? new THREE.Vector2(pa / ia, 1) : new THREE.Vector2(1, ia / pa);
    const m = new THREE.ShaderMaterial({ vertexShader: PLATE_V, fragmentShader: PLATE_F, fog: false, transparent: true, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { tPic: { value: t }, uFit: { value: fit }, uOff: { value: new THREE.Vector2((1 - fit.x) / 2, (1 - fit.y) / 2) }, uK: { value: 0 }, uBand: { value: -1 }, uGain: { value: 1.25 * gains[i] }, uA: { value: 1 } } });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(P.w, P.h), m);
    mesh.position.set(P.x, LIFT + P.h / 2, P.z); mesh.rotation.y = THREE.MathUtils.degToRad(P.yaw);
    scene.add(mesh);
    // its light on the floor in front of it
    const glow = new THREE.PointLight(new THREE.Color(1.0, 0.8, 0.6), 0, 9, 2);
    glow.position.copy(mesh.position).add(new THREE.Vector3(0, -P.h * 0.3, 1.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), mesh.rotation.y));
    scene.add(glow);
    disposables.push(t, m, mesh.geometry);
    return { mesh, m, glow, P, corners: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new THREE.Vector3(a * P.w / 2, b * P.h / 2, 0)) };
  });
  scene.updateMatrixWorld(true);   // (the plates stand still: their corners are projected from these)
  // the wet floor and the hall
  const floorM = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.014, 0.013, 0.012), metalness: 0, roughness: 0.6, envMap: env.texture, envMapIntensity: 0.1 });
  patchFloor(floorM, U, false);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 128), floorM); floor.rotation.x = -Math.PI / 2; floor.position.z = -8; scene.add(floor);
  const backM = new THREE.ShaderMaterial({ vertexShader: BACK_V, fragmentShader: BACK_F, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: backUniforms(env, U, env.hall.notes) });
  const back = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 18, 96, 1, true), backM); back.position.set(0, 9, -8); back.renderOrder = -1; back.visible = !!env.plate; scene.add(back);
  disposables.push(floorM, floor.geometry, backM, back.geometry);
  const fill = new THREE.HemisphereLight(new THREE.Color(0.5, 0.55, 0.65), new THREE.Color(0.3, 0.2, 0.1), 0.15); scene.add(fill);
  const mirror = makeMirror(renderer, scene, camera, U, { hide: [floor] });

  // the camera: straight down the hall, featuring each plate from the same distance (DIST), held a while at each; between
  // two it glides to the side, clear of the plate it passes
  const DIST = 10.4, EYE = LIFT + PH / 2 + 0.05;
  const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _c = new THREE.Vector3();
  const camZ = (i) => PLATES[i].z + DIST;
  const ss = (x) => x * x * (3 - 2 * x);
  const hold = (x) => { const a = 0.36; return x < a ? 0 : x > 1 - a ? 1 : ss((x - a) / (1 - 2 * a)); };   // (still at each end of a leg)
  return {
    scene, camera, plates, U,
    // st: { p (0..1), px, py, T, frameTop }; returns each plate's box on screen (css px) and its weight in front
    update(st, info) {
      const p = Math.min(1, Math.max(0, st.p));
      // (the legs: before the first feature, between the features, after the last; the features sit at FOCUS)
      let z, x = 0, cx = PLATES[0].x;
      if (p <= FOCUS[0]) z = camZ(0) + 2.2 * (1 - p / FOCUS[0]);
      else if (p >= FOCUS[2]) { z = camZ(2) - 1.5 * ((p - FOCUS[2]) / (1 - FOCUS[2])); cx = PLATES[2].x; }
      else {
        const leg = p < FOCUS[1] ? 0 : 1, a = (p - FOCUS[leg]) / (FOCUS[leg + 1] - FOCUS[leg]), k = hold(a);
        z = camZ(leg) + (camZ(leg + 1) - camZ(leg)) * k;
        // (passing a plate on its open side: the one it leaves is on the left for the first leg, on the right for the second)
        x = (leg === 0 ? 1 : -1) * 4.2 * Math.sin(Math.PI * k);
        cx = PLATES[leg].x + (PLATES[leg + 1].x - PLATES[leg].x) * k;
      }
      // (a portrait screen: the camera stands square to the featured plate and the view narrows to it, the date and line
      // under it: src/sections/notes.js)
      const pk = portraitK(info.cssW / info.cssH);
      x = x * (1 - pk) + cx * pk;
      _p.set(x + (st.px - 0.5) * 0.5, EYE + (0.5 - st.py) * 0.22, z);
      _a.set(_p.x, EYE - 0.05, z - 10);
      camera.position.copy(_p); camera.lookAt(_a);
      // (r13f: the frame's width is fixed in the hall, whatever the window's shape: a narrower window sees more above
      // and below, never the plate wider across it)
      camera.aspect = info.cssW / info.cssH;
      camera.fov = (2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(25.5 - 10.5 * pk)) / camera.aspect) * 180) / Math.PI;
      camera.setViewOffset(info.cssW, info.cssH, 0, -st.frameTop - info.cssH * 0.06, info.cssW, info.cssH);   // (a little low: the headline over it)
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      U.uT.value = st.T;
      return plates.map((pl, i) => {
        const f = Math.exp(-Math.pow((p - FOCUS[i]) / 0.2, 2));
        pl.m.uniforms.uK.value = f;
        // (r13e1: only the featured plate and the one being turned to are there: no waiting plate peeks out from behind)
        // (r13h audit #3: all three on stage in depth, the featured one lit, the others there and dimmer)
        // (only the ones ahead: a plate the camera is passing is gone before it would show edge-on)
        const ahead = Math.min(1, Math.max(0, (camera.position.z - pl.mesh.position.z - 3.5) / 3.0));
        // (while another is featured, with its words beside it, a waiting plate stays out of the picture; between features both)
        const other = Math.max(...FOCUS.map((F, j) => (j === i ? 0 : Math.exp(-Math.pow((p - F) / 0.2, 2)))));
        const fa = Math.min(1, Math.max(0, (f - 0.2) / 0.5)), sfa = fa * fa * (3 - 2 * fa);
        pl.m.uniforms.uA.value = Math.max(sfa, 0.4 * Math.min(1, Math.max(0, (0.85 - other) / 0.35))) * ahead; pl.mesh.visible = pl.m.uniforms.uA.value > 0.002;
        // the band crosses the plate as it comes to the front
        const a = Math.min(1, Math.max(0, (p - (FOCUS[i] - 0.2)) / 0.32));
        pl.m.uniforms.uBand.value = -1;   // (r13f: no band of light crosses a plate)
        pl.glow.intensity = 6 * f;
        // the plate's box on screen
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, behind = false;
        for (const c of pl.corners) {
          _c.copy(c).applyMatrix4(pl.mesh.matrixWorld).project(camera);
          if (_c.z > 1) behind = true;
          const sx = (_c.x * 0.5 + 0.5) * info.cssW, sy = (-_c.y * 0.5 + 0.5) * info.cssH + st.frameTop;
          x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
        }
        return { x0, y0, x1, y1, f, behind };
      });
    },
    render(r, target) { mirror.render(target); r.setRenderTarget(target); r.render(scene, camera); },
    dispose() { mirror.dispose(); for (const d of disposables) d.dispose?.(); },
  };
}
