// A look-dev view (r13i, ?refshot=1 only, never on the page): the live racer alone in the traced reference's camera
// (the traced reference still's own camera: (5.2, 1.5, 3.9) to (0, 0.5, 0), 32.27 degrees vertical, 16:9), lit
// and surrounded by the hangar map only, in the reference's paint, through ACES at the plates' exposure: to compare with
// the path-traced still side by side.
import * as THREE from 'three';
import { makeRacer } from './racer.js';
import { racerLook, envMap, TONE, MAP_LOOK } from './look.js';

const Q = new URLSearchParams(location.search);   // (look-dev: rex= exposure scale, rwb= r,g,b white balance)
export async function makeRefShot(engine, { map = 'hangar' } = {}) {
  const [data, look, ibl] = await Promise.all([engine.racer(), racerLook(), envMap(engine.stage.renderer, map)]);
  const scene = new THREE.Scene(); scene.environment = ibl.texture; scene.background = ibl.equirect;
  const racer = makeRacer(data, ibl.texture, { envIntensity: +(Q.get('rei') ?? MAP_LOOK[map].racer), look });
  const P = (n) => { const m = look.materials[n].three_js.MeshPhysicalMaterial; return [...m.color, m.metalness, m.roughness]; };
  racer.setPaint(P('paint_main'), P('paint_accent'));
  scene.add(racer.mesh);
  // (the reference stands on the turntable's dark floor: a floor here hides the map's own light pool under the racer, which
  // the map was captured over with the racer away)
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 96), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.012, 0.011, 0.01), metalness: 0.0, roughness: 0.55, envMap: ibl.texture, envMapIntensity: 1 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const cam = new THREE.PerspectiveCamera(32.269, 16 / 9, 0.05, 300); cam.position.set(5.2, 1.5, 3.9); cam.lookAt(0, 0.5, 0);
  await engine.compile(scene, cam);
  return {
    item(info) {
      return { kind: '3d', top: 0, bottom: info.cssH, share: 1, feather: [0, 0], line: [0, 0],
        post: { curve: 'aces', exposure: TONE[map] * (+(Q.get('rex') ?? 1)), wb: (Q.get('rwb') ?? '1,1,1').split(',').map(Number), bloom: 0.12, threshold: 3.0, knee: 2.0, contrast: 1, saturation: 1, vignette: 0, near: 0.05, far: 300, look: { amount: 0, grain: 0 } },
        render: (r, t) => { cam.aspect = info.cssW / info.cssH; cam.updateProjectionMatrix(); r.setRenderTarget(t); r.render(scene, cam); } };
    },
  };
}
