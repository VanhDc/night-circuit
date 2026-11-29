// The ghost as a light trace, not a translucent copy: two thin lines of light from its thrusters drawn back along the
// path it flew over the last second (sampled from the reference table, so no state: a frame is a function of the lap
// time), fading with age; the hull itself only a faint steel outline that fades out when it is close to the player
// (at the start both sit on the grid), never a bright silhouette. Bone-white head, steel tail.
import * as THREE from 'three';
import { refPoseAt } from '../../core/loop.js';
import { toThree } from '../../core/frame.js';

const N = 48, SPAN = 1.1;   // samples along the trace, seconds of path

const VS = /* glsl */`
attribute float aAge; attribute float aSide; attribute vec3 aDir;
uniform float uW;
varying float vAge; varying float vS;
void main() {
  vec3 toCam = normalize( cameraPosition - position );
  vec3 side = normalize( cross( aDir, toCam ) );
  float dist = length( cameraPosition - position );
  float w = max( uW * ( 1.0 - 0.6 * aAge ), dist * 0.0012 );
  vec3 p = position + side * aSide * w;
  vAge = aAge; vS = aSide;
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`;
const FS = /* glsl */`
uniform vec3 uHead; uniform vec3 uTail; uniform float uI;
varying float vAge; varying float vS;
void main() {
  float a = pow( 1.0 - vAge, 1.7 ) * ( 1.0 - smoothstep( 0.4, 1.0, abs( vS ) ) );
  gl_FragColor = vec4( mix( uHead, uTail, smoothstep( 0.0, 0.5, vAge ) ) * a * uI, 1.0 );
}`;

export class GhostTrace {
  constructor(info) {
    const P = info.points;
    this.pts = [P.thruster_l.position, P.thruster_r.position].map((p) => [p[0] - 0.2, p[1], p[2]]);
    const n = 2 * N * 2;
    this.pos = new Float32Array(n * 3); this.dir = new Float32Array(n * 3);
    const age = new Float32Array(n), side = new Float32Array(n), idx = [];
    for (let l = 0; l < 2; l++) for (let i = 0; i < N; i++) { const v = (l * N + i) * 2; age[v] = age[v + 1] = i / (N - 1); side[v] = -1; side[v + 1] = 1; }
    for (let l = 0; l < 2; l++) for (let i = 0; i < N - 1; i++) { const a = (l * N + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3); this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aDir = new THREE.BufferAttribute(this.dir, 3); this.aDir.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aDir', this.aDir);
    g.setAttribute('aAge', new THREE.BufferAttribute(age, 1)); g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uW: { value: 0.035 }, uHead: { value: new THREE.Color(2.4, 2.25, 2.0) }, uTail: { value: new THREE.Color(0.32, 0.34, 0.38) }, uI: { value: 0 } },
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.layers.set(3);
    this.mesh.visible = false;
    this._p = {};
  }
  // table: the reference lap being chased; t: its lap time now; I: 0..1 (fades by distance to the player)
  update(table, t, I) {
    this.mesh.visible = I > 0.002;
    this.mat.uniforms.uI.value = I;
    if (!this.mesh.visible) return;
    const P = this.pos, D = this.dir, q = this._p, w = [0, 0, 0];
    let prev = null;
    for (let i = 0; i < N; i++) {
      refPoseAt(table, Math.max(0, t - (i / (N - 1)) * SPAN), q);
      const c = Math.cos(q.yaw), s = Math.sin(q.yaw);
      for (let l = 0; l < 2; l++) {
        const [fx, ly, uz] = this.pts[l];
        toThree(q.x + c * fx - s * ly, q.y + s * fx + c * ly, q.z - 0.17 + uz, w);   // hull origin = sim point - 0.17 m
        const v = (l * N + i) * 2 * 3;
        P[v] = P[v + 3] = w[0]; P[v + 1] = P[v + 4] = w[1]; P[v + 2] = P[v + 5] = w[2];
      }
      prev = i;
    }
    for (let l = 0; l < 2; l++) for (let i = 0; i < N; i++) {
      const a = (l * N + Math.max(0, i - 1)) * 6, b = (l * N + Math.min(N - 1, i + 1)) * 6, v = (l * N + i) * 6;
      let dx = P[a] - P[b], dy = P[a + 1] - P[b + 1], dz = P[a + 2] - P[b + 2];
      const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
      D[v] = D[v + 3] = dx; D[v + 1] = D[v + 4] = dy; D[v + 2] = D[v + 5] = dz;
    }
    void prev;
    this.aPos.needsUpdate = true; this.aDir.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}
