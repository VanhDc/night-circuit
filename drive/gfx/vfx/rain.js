// Rain as the eye sees it at night: streaks are only visible where a lamp catches them. Drops fall in world space in a
// box that travels ahead of the camera (wrapped, so they never pop), each one stretched along its velocity relative to
// the camera over a 1/60 s exposure (a slant that grows with speed: at 400 km/h they fly past as lines) and lit by the
// eight track lamps nearest the view (their colour, power and cone from fixtures.json) plus a dim ambient. A near
// layer of fewer, larger, defocused drops sits within a few metres of the lens. Dry under the roof (the probes' covered
// share). Pure function of the clock and the camera: frozen frames repeat exactly.
import * as THREE from 'three';

const N_LAMPS = 8;

function streaks(count, seed0) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0], 3));
  const seed = new Float32Array(count * 3);
  let s = seed0 >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < count; i++) { seed[i * 3] = rnd(); seed[i * 3 + 1] = rnd(); seed[i * 3 + 2] = rnd(); }
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 3));
  g.instanceCount = count;
  return g;
}

const VS = /* glsl */`
uniform float uTime; uniform vec3 uCam; uniform vec3 uCamVel; uniform vec3 uBox; uniform vec3 uFwd; uniform float uAhead;
uniform float uAmount; uniform float uWidth; uniform float uNear; uniform float uFar; uniform float uShutter;
uniform vec4 uLampP[ ${N_LAMPS} ]; uniform vec3 uLampC[ ${N_LAMPS} ]; uniform vec4 uLampD[ ${N_LAMPS} ]; uniform vec3 uAmb; uniform float uGain;
attribute vec3 seed; varying float vA; varying float vU; varying float vV; varying vec3 vC;
void main() {
  vec3 vRain = vec3( 1.1, -9.0, 0.5 ) * ( 0.8 + 0.4 * seed.z );
  vec3 base = seed * uBox;
  vec3 p = base + vRain * uTime;
  vec3 o = uCam + uFwd * uAhead - uBox * vec3( 0.5, 0.45, 0.5 );
  p = mod( p - o, uBox ) + o;
  vec3 rel = vRain - uCamVel;
  float L = min( 0.2, length( rel ) * uShutter + 0.04 );    // streaks 1-2 % H long at mid distance; speed tilts them
  vec3 d = normalize( rel );
  vec3 toCam = normalize( cameraPosition - p );
  vec3 side = normalize( cross( d, toCam ) );
  float dist = length( cameraPosition - p );
  float w = uWidth + dist * 0.0007;
  vec3 wp = p + d * ( position.x - 0.5 ) * L + side * position.y * w;
  vU = position.x; vV = position.y * 2.0;
  // light: the nearest lamps (cone and falloff), a dim ambient
  vec3 c = uAmb;
  for ( int i = 0; i < ${N_LAMPS}; i++ ) {
    vec3 lv = p - uLampP[ i ].xyz;
    float d2 = dot( lv, lv );
    float cone = uLampD[ i ].w < -1.5 ? 1.0 : smoothstep( uLampD[ i ].w, uLampD[ i ].w + 0.12, dot( lv * inversesqrt( d2 + 1e-4 ), uLampD[ i ].xyz ) );
    // a drop in front of a lamp glows (forward scattering): backlit rain, dim from the side
    float fwd = max( 0.0, dot( normalize( p - cameraPosition ), -lv * inversesqrt( d2 + 1e-4 ) ) );
    c += uLampC[ i ] * cone / ( d2 + uLampP[ i ].w ) * ( 0.35 + 3.0 * pow( fwd, 6.0 ) );
  }
  vC = c * uGain;
  vA = uAmount * smoothstep( uNear, uNear * 2.5, dist ) * ( 1.0 - smoothstep( uFar * 0.6, uFar, dist ) ) * ( uWidth / w );
  gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
  if ( vA < 0.0005 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`;
const FS = /* glsl */`
uniform float uDry; uniform float uSoft; varying float vA; varying float vU; varying float vV; varying vec3 vC;
void main() {
  float e = sin( vU * 3.14159 );
  float x = 1.0 - smoothstep( 1.0 - uSoft, 1.0, abs( vV ) );
  gl_FragColor = vec4( vC * vA * e * x * ( 1.0 - uDry ), 1.0 );
}`;

export class LitRain {
  constructor(fixtures, { count = 14000, near = 900 } = {}) {
    this.fx = fixtures;
    this.lampP = Array.from({ length: N_LAMPS }, () => new THREE.Vector4(0, -1e4, 0, 1));
    this.lampC = Array.from({ length: N_LAMPS }, () => new THREE.Vector3());
    this.lampD = Array.from({ length: N_LAMPS }, () => new THREE.Vector4(0, -1, 0, -2));
    this.amb = new THREE.Vector3(0.02, 0.018, 0.016);
    const mk = (n, seed, o) => {
      const m = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uCamVel: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3(1, 0, 0) },
          uBox: { value: new THREE.Vector3(...o.box) }, uAhead: { value: o.ahead }, uAmount: { value: 1 }, uWidth: { value: o.width }, uNear: { value: o.near }, uFar: { value: o.far },
          uShutter: { value: o.shutter ?? 1 / 60 }, uLampP: { value: this.lampP }, uLampC: { value: this.lampC }, uLampD: { value: this.lampD }, uAmb: { value: this.amb },
          uGain: { value: o.gain }, uDry: { value: 0 }, uSoft: { value: o.soft },
        },
        vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,   // the streak quad faces away from the camera by construction (cross(d, toCam)): never cull it
      });
      const mesh = new THREE.Mesh(streaks(n, seed), m);
      mesh.frustumCulled = false; mesh.renderOrder = 8; mesh.layers.set(3);
      return mesh;
    };
    this.far = mk(count, 1234567, { box: [40, 24, 40], ahead: 15, width: 0.005, near: 0.8, far: 40, gain: 0.12, soft: 0.6, shutter: 1 / 90 });
    this.near = near ? mk(near, 7654321, { box: [7, 6, 7], ahead: 2.6, width: 0.008, near: 0.5, far: 6.5, gain: 0.025, soft: 1.0, shutter: 1 / 120 }) : null;
    this.meshes = [this.far, this.near].filter(Boolean);
    this._p = new THREE.Vector3();
  }

  // the lamps nearest a point a little ahead of the camera (power-weighted, so a flood far off beats a bar close by)
  pickLamps(at) {
    const F = this.fx, best = [];
    for (let i = 0; i < F.length; i++) {
      const f = F[i], dx = f[3] - at.x, dy = f[4] - at.y, dz = f[5] - at.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 90 * 90) continue;
      best.push([f[1] / (d2 + 25), f]);
    }
    best.sort((a, b) => b[0] - a[0]);
    for (let k = 0; k < N_LAMPS; k++) {
      const e = best[k];
      if (!e) { this.lampC[k].set(0, 0, 0); continue; }
      const f = e[1];
      // fade the last slots by their margin over the next candidate: no pop when the set changes
      const nxt = best[N_LAMPS]; const fade = nxt ? Math.min(1, (e[0] - nxt[0]) / Math.max(1e-6, nxt[0] * 0.6)) : 1;
      this.lampP[k].set(f[3], f[4], f[5], 4);
      this.lampC[k].set(f[9], f[10], f[11]).multiplyScalar(f[1] * fade);
      if (f[2] > 0) this.lampD[k].set(f[6], f[7], f[8], Math.cos(Math.min(85, f[2] * 0.62) * Math.PI / 180));
      else this.lampD[k].set(0, -1, 0, Math.cos(70 * Math.PI / 180));   // bars light down and out
    }
  }

  update(t, cam, camVel, fwd, { amount = 1, dry = 0, amb = null } = {}) {
    this._p.copy(cam.position).addScaledVector(fwd, 14);
    this.pickLamps(this._p);
    if (amb) this.amb.set(amb.r, amb.g, amb.b);
    // at speed the rain all but disappears (a camera at 300 km/h sees faint short streaks, not a field of lines rushing
    // past): the gain falls to 60 % between 25 and 85 m/s of camera speed
    const v = camVel.length(), x = Math.min(1, Math.max(0, (v - 25) / 60)), k = 1 - 0.4 * x * x * (3 - 2 * x);
    for (const m of this.meshes) {
      const u = m.material.uniforms;
      u.uGain.value = (m.userData.gain0 ??= u.uGain.value) * k;
      u.uTime.value = t; u.uCam.value.copy(cam.position); u.uCamVel.value.copy(camVel); u.uFwd.value.copy(fwd); u.uDry.value = dry; u.uAmount.value = amount;
    }
  }
  set visible(v) { for (const m of this.meshes) m.visible = v; }
  dispose() { for (const m of this.meshes) { m.geometry.dispose(); m.material.dispose(); } }
}
