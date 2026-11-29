// The circuit as drawn: track.glb with its materials by slot and atlas, the night sky, and the racer and its ghost.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildTrackMaterials, buildRacerMaterial } from './materials.js';
import { LAYER_ROAD } from './reflect.js';

const ROAD_SLOTS = new Set(['road_asphalt', 'road_paint', 'kerb', 'kerb_white', 'ground', 'water']);
const FILM_SLOTS = new Set(['road_asphalt', 'road_paint', 'kerb', 'kerb_white']);

// station of every film vertex (nearest track sample, then along its tangent, as the bake) -> wet 0 in the
// covered section with a 6 m fade inside each portal
function wetAttribute(geo, T, covered) {
  const pos = geo.attributes.position, n = pos.count, wet = new Float32Array(n);
  const cell = 24, grid = new Map(), key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
  for (let i = 0; i < T.count; i++) { const k = key(T.x[i], T.y[i]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  const [a, b] = covered;
  for (let v = 0; v < n; v++) {
    const x = pos.getX(v), y = -pos.getZ(v);                      // three (X, Y, Z) -> sim (X, -Z, Y)
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    let best = Infinity, bi = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const list = grid.get((cx + dx) + ',' + (cy + dy));
      if (list) for (const i of list) { const ex = x - T.x[i], ey = y - T.y[i], d2 = ex * ex + ey * ey; if (d2 < best) { best = d2; bi = i; } }
    }
    const st = bi * T.step + (x - T.x[bi]) * T.tx[bi] + (y - T.y[bi]) * T.ty[bi];
    wet[v] = best === Infinity ? 1 : Math.min(1, Math.max(0, Math.max(a + 3 - st, st - (b - 3)) / 6));
  }
  geo.setAttribute('wet', new THREE.BufferAttribute(wet, 1));
}

export function buildTrack(A, S, env, opts) {
  const root = A.trackGltf.scene;
  const mats = buildTrackMaterials(A.trackGltf, A, S, env, opts);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) {
    const atlas = m.userData.lightmap ?? m.parent?.userData?.lightmap ?? -1;
    const name = m.material.name;
    m.material.dispose();
    m.material = mats.get(name, atlas);
    if (FILM_SLOTS.has(name)) wetAttribute(m.geometry, A.track, A.probes.covered_section);
    if (ROAD_SLOTS.has(name)) m.layers.set(LAYER_ROAD);
    if (name === 'road_paint' || name === 'kerb' || name === 'kerb_white') {
      m.material.polygonOffset = true; m.material.polygonOffsetFactor = -1; m.material.polygonOffsetUnits = -2;
    }
    m.frustumCulled = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
  }
  root.updateMatrixWorld(true);
  root.matrixAutoUpdate = false;
  return { root, mats, meshes };
}

// the night sky of the reference frames: by the direction's height, (0.035, 0.028, 0.03) at the horizon to
// (0.003, 0.005, 0.012) from 0.16 up (or a palette's horizon and zenith), seen through the mist (toward the fog colour)
export function buildSky(S, skyCol = null) {
  const hz = skyCol?.horizon ?? [0.035, 0.028, 0.03], zt = skyCol?.zenith ?? [0.003, 0.005, 0.012];
  const m = new THREE.ShaderMaterial({
    uniforms: { uFog: { value: S.fog.color }, uMist: S.uMist, uHz: { value: new THREE.Vector3(...hz) }, uZt: { value: new THREE.Vector3(...zt) } },
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize( ( modelMatrix * vec4( position, 0.0 ) ).xyz ); vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 uFog; uniform float uMist; uniform vec3 uHz; uniform vec3 uZt; varying vec3 vDir;
      void main() {
        float h = clamp( normalize( vDir ).y / 0.16, 0.0, 1.0 );
        vec3 c = mix( uHz, uZt, h );
        c = mix( c, uFog, uMist );
        gl_FragColor = vec4( c, 1.0 );
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: true,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), m);
  sky.frustumCulled = false; sky.renderOrder = -10;
  return sky;
}

// the racer: one Group whose origin is the hull's underside plane, nose +X, up +Y (the glTF of the hero frame)
export function buildRacer(A, S, env, palette = null) {
  const src = A.racerGltf.scene;
  const parts = [];
  src.traverse((o) => { if (o.isMesh) parts.push(o); });
  const byName = {};
  for (const p of parts) {
    const old = p.material;
    p.material = buildRacerMaterial(old, S, env, palette);
    byName[old.name] = p.material;
    old.dispose();
    p.frustumCulled = false;
  }
  const hull = new THREE.Group();
  hull.add(src);
  hull.name = 'racer';
  // the ghost: every part merged into one translucent draw
  const geos = parts.map((p) => { const g = p.geometry.clone(); g.applyMatrix4(p.matrixWorld); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; });
  const ghostGeo = mergeGeometries(geos.map((g) => g.index ? g.toNonIndexed() : g), false);
  geos.forEach((g) => g.dispose());
  const ghostMat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: palette?.ghost ? new THREE.Color(...palette.ghost) : new THREE.Color(1.0, 0.1, 0.55) }, uAlpha: { value: 1 }, uFog: { value: S.fog.color } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vD;
      void main() { vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vN = normalize( normalMatrix * normal ); vV = -mv.xyz; vD = length( mv.xyz ); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uCol; uniform float uAlpha; varying vec3 vN; varying vec3 vV; varying float vD;
      void main() {
        float f = clamp( 1.0 - abs( dot( normalize( vN ), normalize( vV ) ) ), 0.0, 1.0 );
        float a = ( 0.05 + 0.95 * pow( f, 2.5 ) ) * uAlpha;
        gl_FragColor = vec4( uCol * a * 3.0, 1.0 );
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const ghost = new THREE.Mesh(ghostGeo, ghostMat);
  ghost.frustumCulled = false; ghost.renderOrder = 5;
  return { hull, model: src, byName, ghost };
}

// the lamps' glow in the wet air. fixtures: [tag, power, coneDeg, x, y, z, dx, dy, dz, r, g, b] (three.js frame).
// Card radius and brightness grow slowly with the lamp's power; the card sits a radius toward the camera (so the road
// and a wall right behind the lamp do not cut it) and fades out close to the camera.
export class Halos {
  constructor(fixtures, { strength = 1, size = 1, tags = {}, high = 0 } = {}) {
    const n = fixtures.length;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    const pos = new Float32Array(n * 4), col = new Float32Array(n * 3);
    fixtures.forEach((f, i) => {
      const P = Math.max(1, f[1]);
      const R = size * Math.min(12, Math.max(2.2, 0.95 * Math.pow(P, 0.25)));
      // a little below the head for floods (the lit air under the lamp), on it for bars
      const down = f[2] > 0 ? 0.25 * R : 0.1 * R;
      pos.set([f[3], f[4] - down, f[5], R], i * 4);
      const k = strength * (tags[f[0]] ?? 1) * 0.075 * Math.pow(P, 0.35);
      col.set([f[9] * k, f[10] * k, f[11] * k], i * 3);
    });
    g.setAttribute('aPos', new THREE.InstancedBufferAttribute(pos, 4));
    g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
    g.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uGain: { value: 1 }, uHigh: { value: high } },
      vertexShader: `attribute vec4 aPos; attribute vec3 aCol; varying vec2 vQ; varying vec3 vC;
        uniform float uGain; uniform float uHigh;
        void main() {
          vec3 toCam = cameraPosition - aPos.xyz;
          float dist = length( toCam );
          float R = aPos.w;
          vec3 c = aPos.xyz + toCam / max( dist, 1e-3 ) * min( R, dist * 0.5 );
          vec4 mv = viewMatrix * vec4( c, 1.0 );
          mv.xy += position.xy * R;
          vQ = position.xy;
          vC = aCol * uGain * smoothstep( R * 1.2, R * 4.0, dist );   // the glow builds up with the air in between
          vC *= 1.0 + uHigh * smoothstep( 40.0, 320.0, cameraPosition.y );   // from far above, the lamps draw the lap
          gl_Position = projectionMatrix * mv;
          if ( dot( vC, vC ) < 1e-8 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC;
        void main() {
          float d2 = dot( vQ, vQ );
          float m = ( 0.6 * exp( -d2 * 6.0 ) + 0.4 * exp( -sqrt( d2 ) * 4.5 ) ) * ( 1.0 - smoothstep( 0.8, 1.0, d2 ) );
          gl_FragColor = vec4( vC * m, 1.0 );
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}
