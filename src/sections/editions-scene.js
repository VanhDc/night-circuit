// The editions' scene (r13c; the section is src/sections/editions.js): three racers on three plinths in the dark hangar,
// each under its own spotlight from the roof.
//   plinths   low dark drums with a polished top and a ring of light at the rim, on the wet floor (src/sections/set.js)
//   racers    the drive's model in each edition's livery (src/sections/racer.js), nose toward the visitor; the one under
//             the pointer turns a little toward its side
//   light     a spotlight per plinth with its beam in the air (a cone of haze, added); the one under the pointer takes the
//             light, the others dim; as the section arrives the three strike one after another, as the hangar's tubes do
//   room      the hangar out of focus behind and much darker than the paint shop's (a theatre's dark)
import * as THREE from 'three';
import { fitFov, portraitK } from './portrait.js';
import { makeRacer } from './racer.js';
import { NOISE, patchFloor, BACK_V, BACK_F, shadowTex, makeMirror, floorUniforms, backUniforms } from './set.js';

// a beam of light in the air: a cone from the lamp to the floor, brightest in its middle and near the lamp, with dust
const BEAM_V = `varying vec3 vN, vV; varying float vY; uniform float uH;
void main(){ vY = position.y / uH + 0.5; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const BEAM_F = `uniform float uK, uT, uSeed; uniform vec3 uCol; varying vec3 vN, vV; varying float vY;` + NOISE + `
void main(){
  float face = pow(abs(dot(vN, vV)), 2.2);
  float along = smoothstep(0.0, 0.1, vY) * (0.25 + 0.75 * pow(vY, 1.6)) + 0.6 * smoothstep(0.85, 1.0, vY);
  float dust = 0.75 + 0.5 * fbm(vec2(vY * 6.0 + uSeed, uT * 0.05 + atan(vN.x, vN.z) * 1.3));
  gl_FragColor = vec4(uCol * face * along * dust * uK, 1.0);
}`;

export const strike = (x) => {   // a lamp striking: two blinks, then on (x: seconds since, or progress in its window)
  if (x <= 0) return 0;
  if (x < 0.06) return 0.85; if (x < 0.22) return 0.05; if (x < 0.27) return 0.6; if (x < 0.42) return 0.1;
  if (x < 0.62) { const k = (x - 0.42) / 0.2; return k * k * (3 - 2 * k); }
  return 1;
};

export function makeEditionsScene(stage, data, env, items, { ibl = null, look = null } = {}) {
  const { renderer } = stage;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(new THREE.Color(0.007, 0.0048, 0.003), 0.02);
  const camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.1, 200);
  const disposables = [];
  const U = floorUniforms(); U.uHaze.value.set(0.007, 0.0048, 0.003); U.uSharp.value = 0.75; U.uWarp.value = 0.5;   // (r13g4c: the plinths' reflections crisp)
  // (r13c1: each plinth fills its third of the frame: the camera low and close, the racers three-quarter on)
  // (r13h audit #10: a low, frontal line-up on the one wet floor: no plinths, no rings; each racer nose toward us, a little turned)
  // (r17, more spacing between the models: each racer over its own edition's column (st.cols, the
  // columns' centres across the screen) and turned a little more nose-on, so the three keep clear of each other; SPACE stays
  // the phone's spacing, where one edition at a time is in the frame)
  const SPACE = 4.6, PL = { r: 2.3, h: 0.0 }, LAMP = 7.7, SCALE = 1.0, YAW = -82, YAW_PICK = -48;
  const sTex = shadowTex(); disposables.push(sTex);
  const plinthM = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.018, 0.017, 0.016), metalness: 0.3, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, envMap: env.texture, envMapIntensity: 0.5 });
  const sideM = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.012, 0.012, 0.012), metalness: 0.6, roughness: 0.45, envMap: env.texture, envMapIntensity: 0.4 });
  const plinthG = new THREE.CylinderGeometry(PL.r, PL.r + 0.04, PL.h, 128, 1);
  const ringG = new THREE.TorusGeometry(PL.r + 0.005, 0.016, 8, 200);
  const beamG = new THREE.ConeGeometry(2.55, LAMP - PL.h, 64, 1, true);
  const lampG = new THREE.CylinderGeometry(0.34, 0.42, 0.5, 32, 1), lensG = new THREE.CircleGeometry(0.3, 32);
  const lampM = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.02, 0.02), metalness: 0.7, roughness: 0.4, envMap: env.texture, envMapIntensity: 0.5 });
  disposables.push(plinthM, sideM, plinthG, ringG, beamG, lampG, lensG, lampM);
  const stands = items.map((it, i) => {
    const g = new THREE.Group(); g.position.x = (i - 1) * SPACE; scene.add(g);
    const plinth = new THREE.Mesh(plinthG, [sideM, plinthM, sideM]); plinth.position.y = PL.h / 2; plinth.receiveShadow = true; plinth.castShadow = false; plinth.visible = false; g.add(plinth);
    const ringM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.76, 0.46).multiplyScalar(4), toneMapped: false }); disposables.push(ringM);
    const ring = new THREE.Mesh(ringG, ringM); ring.rotation.x = Math.PI / 2; ring.position.y = PL.h; ring.visible = false; g.add(ring);
    const turn = new THREE.Group(); turn.position.y = PL.h; g.add(turn);
    const racer = ibl ? makeRacer(data, ibl.texture, { envIntensity: 2.1, look }) : makeRacer(data, env.texture, { envIntensity: 0.62 }); racer.setLivery(it.livery);   // (r13i: the traced dark hall's map)
    racer.mesh.position.y = 0.0; racer.mesh.scale.setScalar(SCALE); turn.add(racer.mesh);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(7.2 * SCALE, 3.6 * SCALE), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: sTex, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.004; turn.add(blob); disposables.push(blob.geometry, blob.material);
    turn.rotation.y = THREE.MathUtils.degToRad(YAW);
    // the lamp in the roof and its beam
    const spot = new THREE.SpotLight(new THREE.Color(1.0, 0.86, 0.68), 0, 20, 0.38, 0.45, 2);
    spot.position.set(g.position.x, LAMP, 0.3); spot.target.position.set(g.position.x, 0.4, 0);
    spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.camera.near = 3; spot.shadow.camera.far = 12; spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.02; spot.shadow.radius = 2;
    scene.add(spot, spot.target);
    const beamM = new THREE.ShaderMaterial({ vertexShader: BEAM_V, fragmentShader: BEAM_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uK: { value: 0 }, uT: { value: 0 }, uSeed: { value: i * 7.3 }, uH: { value: LAMP - PL.h }, uCol: { value: new THREE.Color(0.16, 0.115, 0.075) } } });
    disposables.push(beamM);
    const beam = new THREE.Mesh(beamG, beamM);
    // (the cone's apex at the lamp, its base on the plinth)
    beam.position.set(g.position.x, (LAMP + PL.h) / 2, 0.3); beam.renderOrder = 2; scene.add(beam);
    // the lamp itself: a dark can with its lens lit
    const can = new THREE.Mesh(lampG, lampM); can.position.set(g.position.x, LAMP + 0.25, 0.3); scene.add(can);
    const lensM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.9, 0.75), toneMapped: false }); disposables.push(lensM);
    const lens = new THREE.Mesh(lensG, lensM); lens.rotation.x = Math.PI / 2; lens.position.set(g.position.x, LAMP - 0.005, 0.3); scene.add(lens);
    return { g, turn, racer, ring, ringM, spot, beam, beamM, lensM, can, lens, k: 0, yaw: THREE.MathUtils.degToRad(YAW), up: 0 };
  });
  // the wet floor and the dark hangar behind
  const floorM = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.03, 0.028, 0.026), metalness: 0, roughness: 0.6, envMap: env.texture, envMapIntensity: 0.25 });
  patchFloor(floorM, U, false);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 128), floorM); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const backM = new THREE.ShaderMaterial({ vertexShader: BACK_V, fragmentShader: BACK_F, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: backUniforms(env, U, env.hall.editions) });
  const back = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 18, 96, 1, true), backM); back.position.y = 9; back.renderOrder = -1; back.visible = !!env.plate; scene.add(back);
  disposables.push(floorM, floor.geometry, backM, back.geometry);
  // a faint fill so the racers' dark sides keep their shape
  const fill = new THREE.HemisphereLight(new THREE.Color(0.55, 0.58, 0.66), new THREE.Color(0.3, 0.19, 0.1), 0.3); scene.add(fill);
  const mirror = makeMirror(renderer, scene, camera, U, { hide: [floor, ...stands.map((s) => s.beam)], shadowLight: stands[0].spot });

  const placeAt = (s, x) => {
    if (s.g.position.x === x) return;
    s.g.position.x = x; s.spot.position.x = x; s.spot.target.position.x = x; s.beam.position.x = x; s.can.position.x = x; s.lens.position.x = x;
    s.spot.target.updateMatrixWorld();
  };
  return {
    scene, camera, stands,
    // st: { lit: [0..1 per stand] (the strike), focus: index or null, px, py, T, dt, frameTop }
    update(st, info) {
      const dt = st.dt ?? 0;
      stands.forEach((s, i) => {
        const want = st.focus == null ? 0.85 : st.focus === i ? 1.15 : 0.62;   // (dimmed, not dark: the body's colour still reads)
        s.k = dt > 0 ? want + (s.k - want) * Math.exp(-dt / 0.28) : want;
        const l = st.lit[i] * s.k;
        s.spot.intensity = 1700 * l;
        s.lensM.color.setRGB(1, 0.9, 0.75).multiplyScalar(0.3 + 12 * l);
        s.beamM.uniforms.uK.value = l; s.beamM.uniforms.uT.value = st.T;
        s.ringM.color.setRGB(1.0, 0.76, 0.46).multiplyScalar(0.4 + 4.2 * l);
        // the pick turns toward its side and rises a little off its plinth
        const yawTo = THREE.MathUtils.degToRad(st.focus === i ? YAW_PICK : YAW) + (st.px - 0.5) * 0.15;
        s.yaw = dt > 0 ? yawTo + (s.yaw - yawTo) * Math.exp(-dt / 0.9) : yawTo;
        const upTo = st.focus === i ? 0.16 : 0;
        s.up = dt > 0 ? upTo + (s.up - upTo) * Math.exp(-dt / 0.5) : upTo;
        s.turn.rotation.y = s.yaw; s.turn.position.y = PL.h + s.up;
      });
      U.uT.value = st.T;
      const cx = (st.camX ?? 0) * SPACE;   // (a phone: the camera at the edition in turn)
      camera.position.set(cx + (st.px - 0.5) * 0.5, 1.45 + (0.5 - st.py) * 0.2, 14.0);
      camera.lookAt(cx, 0.95, 0);
      camera.aspect = info.cssW / info.cssH;
      camera.fov = fitFov(26, camera.aspect, 16 / 9, st.one ? 0.4 : 1.08);   // (portrait: the three in the frame; a phone: the one in turn, src/sections/portrait.js)
      camera.setViewOffset(info.cssW, info.cssH, 0, -st.frameTop + info.cssH * (st.one ? 0.05 : 0.1 + 0.07 * portraitK(camera.aspect)), info.cssW, info.cssH);   // (and above the editions' rows)
      camera.updateProjectionMatrix();
      // each stand under its column: x from the column's centre on screen, at the racers' depth (z 0, the camera 14 m off)
      const xs = !st.one && st.cols?.length === stands.length ? st.cols.map((f) => (f - 0.5) * 2 * 14 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect) : stands.map((_, i) => (i - 1) * SPACE);
      stands.forEach((s, i) => placeAt(s, xs[i]));
      // (where the columns stand closer than the racers are wide, a narrower window, the three a little smaller so a gap stays)
      const gap = xs.length > 1 ? Math.abs(xs[1] - xs[0]) : SPACE, k = Math.max(0.82, Math.min(1, gap / 3.7)) * SCALE;   // (3.7 m: the gap at 1920 x 1080, where the scale is the old one)
      stands.forEach((s) => { if (s.racer.mesh.scale.x !== k) s.racer.mesh.scale.setScalar(k); });
    },
    render(r, target) { mirror.render(target); r.setRenderTarget(target); r.render(scene, camera); },
    dispose() { mirror.dispose(); for (const s of stands) s.racer.dispose(); for (const d of disposables) d.dispose?.(); },
  };
}
