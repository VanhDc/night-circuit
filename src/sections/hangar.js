// The hangar's light for the 3D sections (r13c): no hangar HDR exists (the plates are perspective frames, the drive's
// probes are the outdoor circuit), so a small room of light is built in the hangar's arrangement and prefiltered once
// (PMREM) for reflections and the soft background:
//   - the hangar itself as a band of wall all round: the hall's plate (HALL in src/sections/engine.js),
//     mirrored round the room, its highlights opened up into light;
//   - rows of tubes under the roof (the hangar's 16 tubes) and two long soft panels over the turntable: the long
//     highlights a car's paint shows in a studio;
//   - sodium panels low on the walls and the turntable's ring of light on the floor;
//   - a dark wet floor.
import * as THREE from 'three';

const WALL_VS = `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const WALL_FS = `uniform sampler2D tPlate; uniform float uGain, uTop; uniform vec4 uCrop; varying vec3 vP;
vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main(){
  float az = atan(vP.z, vP.x) / 6.2831853 + 0.5;          // 0..1 round the room
  float u = abs(fract(az * 4.0) * 2.0 - 1.0);              // the plate four times round, mirrored at each seam
  float v = clamp(vP.y / uTop, 0.0, 1.0);                  // floor line to the plate's top
  vec3 c = lin(texture2D(tPlate, vec2(uCrop.x + (uCrop.y - uCrop.x) * u, uCrop.z + (uCrop.w - uCrop.z) * v)).rgb);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= uGain * (0.35 + 60.0 * pow(l, 3.2));                  // its lamps opened up into light
  gl_FragColor = vec4(c, 1.0);
}`;

export async function makeHangarEnv(renderer, { plateUrl, envCrop = [0.04, 0.96, 0.4, 1.0] } = {}) {
  const scene = new THREE.Scene();
  const disposables = [];
  const add = (geo, mat, setup) => { const m = new THREE.Mesh(geo, mat); setup?.(m); scene.add(m); disposables.push(geo, mat); return m; };
  const basic = (rgb, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(rgb[0] * k, rgb[1] * k, rgb[2] * k), side: THREE.DoubleSide, toneMapped: false });
  // the room's dark shell
  add(new THREE.BoxGeometry(44, 16, 44), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.006, 0.0055, 0.005), side: THREE.BackSide }), (m) => { m.position.y = 7.5; });
  // the hangar's walls from its plate
  let plate = null;
  if (plateUrl) {
    try {
      const img = new Image(); img.src = plateUrl; await img.decode();
      plate = new THREE.Texture(img); plate.colorSpace = THREE.NoColorSpace; plate.needsUpdate = true; plate.flipY = true;
      plate.minFilter = THREE.LinearMipmapLinearFilter; plate.generateMipmaps = true;   // (kept: the sections' backdrops blur it by its mips)
      add(new THREE.CylinderGeometry(17, 17, 9, 96, 1, true), new THREE.ShaderMaterial({ vertexShader: WALL_VS, fragmentShader: WALL_FS, side: THREE.BackSide,
        uniforms: { tPlate: { value: plate }, uGain: { value: 0.14 }, uTop: { value: 9 }, uCrop: { value: new THREE.Vector4(...envCrop) } } }), (m) => { m.position.y = 4.5; });
    } catch { /* (the shell and the lights alone) */ }
  }
  // the tubes under the roof: rows across the hangar
  const tube = new THREE.BoxGeometry(0.12, 0.08, 4.2);
  const tubeM = basic([1.0, 0.9, 0.76], 9);
  for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) add(tube.clone(), tubeM, (m) => { m.position.set(i * 4.6, 9.5, j * 6.5); });
  tube.dispose();
  // two long soft panels over the turntable (the long highlights along the hull)
  for (const z of [-1.7, 1.7]) add(new THREE.PlaneGeometry(9, 0.9), basic([1.0, 0.94, 0.86], 3.2), (m) => { m.rotation.x = Math.PI / 2; m.position.set(0, 6.4, z); });
  // a warm work lamp at the front left and a cold door light behind
  add(new THREE.PlaneGeometry(1.4, 1.0), basic([1.0, 0.78, 0.5], 14), (m) => { m.position.set(7.5, 3.2, 6); m.lookAt(0, 1, 0); });
  add(new THREE.PlaneGeometry(4, 2.2), basic([0.55, 0.7, 1.0], 1.4), (m) => { m.position.set(-12, 3, -9); m.lookAt(0, 1, 0); });
  // sodium panels low on the walls
  for (const [x, z] of [[14, -6], [-6, 14], [-14, 4], [6, -14]]) add(new THREE.PlaneGeometry(3, 0.7), basic([1.0, 0.5, 0.14], 4), (m) => { m.position.set(x, 1.6, z); m.lookAt(0, 1.6, 0); });
  // the turntable's ring of light and the wet floor
  add(new THREE.TorusGeometry(4.6, 0.05, 8, 160), basic([1.0, 0.76, 0.46], 10), (m) => { m.rotation.x = Math.PI / 2; m.position.y = 0.05; });
  add(new THREE.PlaneGeometry(44, 44), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.011, 0.01) }), (m) => { m.rotation.x = -Math.PI / 2; });

  // (the room's programs compiled off the main thread first; the prefilter's own two compile with it)
  await renderer.compileAsync(scene, new THREE.PerspectiveCamera(90, 1, 0.1, 100)).catch(() => {});
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.0, 0.1, 100, { position: new THREE.Vector3(0, 1.0, 0) });
  pmrem.dispose();
  for (const d of disposables) d.dispose?.();
  return { texture: rt.texture, plate, dispose: () => { rt.dispose(); plate?.dispose(); } };
}
