// Weather and the racer's own effects, all on the GPU and all pure functions of (time, the racer's recent path,
// a fixed seed): the same t gives the same frame, so frozen captures and the flicker check are deterministic.
//   Rain     streaks fixed in world space, wrapped in a box round the camera, stretched by their speed relative
//            to the camera (a 1/60 s exposure), so at 400 km/h they fly past as lines.
//   Spray    mist kicked off the wet road by the hull's downwash, emitted from the last 1.2 s of the racer's path
//            (a history texture), drifting with part of its speed, rising and spreading; dry in the covered section.
//   Sparks   on wall contact, from the hull's side at the wall, with gravity, as short hot streaks.
//   Plumes   the two thrusters: an additive core with shock diamonds and a flicker, scaled by throttle.
import * as THREE from 'three';

const HIST = 72;          // path samples kept (60 Hz -> 1.2 s)
const SPRAY_PER = 6;      // particles per path sample
const SPARK_EVENTS = 24, SPARK_PER = 14;

const hash = `
float h1( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
vec3 h3( float n ) { return fract( vec3( 0.1031, 0.1030, 0.0973 ) * n * vec3( 17.13, 31.71, 47.37 ) + vec3( n * 0.618, n * 0.414, n * 0.732 ) ); }
`;

export class Rain {
  constructor(count, S) {
    this.count = count;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0], 3));
    const seed = new Float32Array(count * 3);
    let s = 1234567;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < count; i++) { seed[i * 3] = rnd(); seed[i * 3 + 1] = rnd(); seed[i * 3 + 2] = rnd(); }
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 3));
    g.instanceCount = count;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uCamVel: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(36, 22, 36) }, uFwd: { value: new THREE.Vector3(1, 0, 0) },
        uLight: { value: new THREE.Color(0.5, 0.55, 0.62) }, uAmount: { value: 1 }, uFog: { value: S.fog.color }, uDry: { value: 0 },
      },
      vertexShader: `uniform float uTime; uniform vec3 uCam; uniform vec3 uCamVel; uniform vec3 uBox; uniform float uAmount; uniform vec3 uFwd;
        attribute vec3 seed; varying float vA; varying float vU;
        void main() {
          vec3 vRain = vec3( 1.2, -9.5, 0.6 ) * ( 0.85 + 0.3 * seed.z );
          vec3 base = seed * uBox;
          vec3 p = base + vRain * uTime;
          vec3 o = uCam + uFwd * 13.0 - uBox * vec3( 0.5, 0.4, 0.5 );   // the box sits ahead of the camera: drops behind it are never seen
          p = mod( p - o, uBox ) + o;
          vec3 rel = vRain - uCamVel;
          float L = length( rel ) / 60.0 + 0.05;
          vec3 d = normalize( rel );
          vec3 toCam = normalize( cameraPosition - p );
          vec3 side = normalize( cross( d, toCam ) );
          float dist = length( cameraPosition - p );
          float w = 0.006 + dist * 0.0009;
          vec3 wp = p + d * ( position.x - 0.5 ) * L + side * position.y * w;
          vU = position.x;
          vA = uAmount * smoothstep( 0.6, 3.0, dist ) * ( 1.0 - smoothstep( 22.0, 38.0, dist ) ) * ( 0.006 / w ) * step( seed.z, 0.999 );
          gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
        }`,
      fragmentShader: `uniform vec3 uLight; uniform float uDry; varying float vA; varying float vU;
        void main() { float e = sin( vU * 3.14159 ); gl_FragColor = vec4( uLight * vA * e * ( 1.0 - uDry ), 1.0 ); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
  }
  update(t, camPos, camVel, light, dry, fwd) {
    const u = this.mat.uniforms;
    u.uTime.value = t; u.uCam.value.copy(camPos); u.uCamVel.value.copy(camVel); u.uLight.value.copy(light); u.uDry.value = dry;
    if (fwd) u.uFwd.value.copy(fwd);
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// history texture: per sample (pos.xyz, time) and (vel.xyz, emit strength)
export class PathHistory {
  constructor() {
    this.data = new Float32Array(HIST * 2 * 4);
    this.tex = new THREE.DataTexture(this.data, HIST, 2, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.needsUpdate = true;
    this.clear();
  }
  clear() { this.data.fill(0); for (let i = 0; i < HIST; i++) this.data[i * 4 + 3] = -1e6; this.head = 0; this.count = 0; this.tex.needsUpdate = true; }
  // p, v in three.js world space; t seconds; k strength 0..1
  push(t, p, v, k) {
    const i = this.head, a = i * 4, b = (HIST + i) * 4, D = this.data;
    D[a] = p.x; D[a + 1] = p.y; D[a + 2] = p.z; D[a + 3] = t;
    D[b] = v.x; D[b + 1] = v.y; D[b + 2] = v.z; D[b + 3] = k;
    this.head = (i + 1) % HIST; this.count = Math.min(HIST, this.count + 1);
    this.tex.needsUpdate = true;
  }
}

export class Spray {
  constructor(S, history) {
    const n = HIST * SPRAY_PER;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    const idx = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { idx[i * 2] = Math.floor(i / SPRAY_PER); idx[i * 2 + 1] = i % SPRAY_PER; }
    g.setAttribute('idx', new THREE.InstancedBufferAttribute(idx, 2));
    g.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uHist: { value: history.tex }, uTime: { value: 0 }, uLight: { value: new THREE.Color(0.4, 0.45, 0.55) }, uAmount: { value: 1 }, uThr: { value: new THREE.Color(1.0, 0.6, 0.28) } },   // sodium: the spray takes the light that hits it (no blue on the site)
      vertexShader: `uniform sampler2D uHist; uniform float uTime; uniform float uAmount; ${hash}
        attribute vec2 idx; varying vec2 vQ; varying float vA; varying float vAge;
        void main() {
          vec4 P = texelFetch( uHist, ivec2( int( idx.x ), 0 ), 0 );
          vec4 V = texelFetch( uHist, ivec2( int( idx.x ), 1 ), 0 );
          float age = uTime - P.w;
          float n = idx.x * 7.0 + idx.y + floor( P.w * 60.0 + 0.5 ) * 131.0;
          vec3 r = h3( n + 0.5 ) - 0.5;
          float life = 0.7 + 0.5 * h1( n + 3.1 );
          vAge = age / life;
          // emitted under the rear of the hull (P is the hull's rear centre on the road), side by side under the pods
          vec3 fwd = normalize( V.xyz + vec3( 1e-4, 0.0, 0.0 ) );
          vec3 side = normalize( cross( vec3( 0.0, 1.0, 0.0 ), fwd ) );
          float sgn = idx.y < 3.0 ? 1.0 : -1.0;
          vec3 v0 = V.xyz * ( 0.42 + 0.16 * r.x ) + side * sgn * ( 2.0 + 4.0 * r.y ) * length( V.xyz ) * 0.025 + vec3( 0.0, 1.2 + 2.2 * r.z, 0.0 );
          float drag = 2.6;
          vec3 p = P.xyz + side * sgn * ( 0.9 + 0.4 * r.x ) + v0 * ( 1.0 - exp( -drag * age ) ) / drag + vec3( 0.0, 0.25 * age, 0.0 );
          float size = 0.3 + 1.7 * sqrt( max( age, 0.0 ) ) * ( 0.7 + 0.6 * r.y );
          vec4 mv = viewMatrix * vec4( p, 1.0 );
          mv.xy += position.xy * size;
          vQ = position.xy;
          float alive = step( 0.0, age ) * step( age, life );
          vA = alive * V.w * uAmount * ( 1.0 - vAge ) * ( 1.0 - vAge ) * smoothstep( 0.0, 0.06, age ) * smoothstep( 3.0, 9.0, -mv.z );
          gl_Position = projectionMatrix * mv;
          if ( vA < 0.001 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        }`,
      fragmentShader: `uniform vec3 uLight; uniform vec3 uThr; varying vec2 vQ; varying float vA; varying float vAge;
        void main() {
          float d = dot( vQ, vQ );
          float m = exp( -d * 3.2 ) * ( 1.0 - smoothstep( 0.7, 1.0, d ) );
          vec3 c = uLight + uThr * 1.6 * ( 1.0 - smoothstep( 0.0, 0.25, clamp( vAge, 0.0, 1.0 ) ) );
          gl_FragColor = vec4( c * m * vA * 0.012, 1.0 );
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
  }
  update(t, light) { this.mat.uniforms.uTime.value = t; this.mat.uniforms.uLight.value.copy(light); }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}

export class Sparks {
  constructor() {
    const n = SPARK_EVENTS * SPARK_PER;
    this.data = new Float32Array(SPARK_EVENTS * 2 * 4);
    for (let i = 0; i < SPARK_EVENTS; i++) this.data[i * 4 + 3] = -1e6;
    this.tex = new THREE.DataTexture(this.data, SPARK_EVENTS, 2, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.needsUpdate = true;
    this.head = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0], 3));
    const idx = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { idx[i * 2] = Math.floor(i / SPARK_PER); idx[i * 2 + 1] = i % SPARK_PER; }
    g.setAttribute('idx', new THREE.InstancedBufferAttribute(idx, 2));
    g.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uEv: { value: this.tex }, uTime: { value: 0 } },
      vertexShader: `uniform sampler2D uEv; uniform float uTime; ${hash}
        attribute vec2 idx; varying float vA; varying float vU;
        void main() {
          vec4 P = texelFetch( uEv, ivec2( int( idx.x ), 0 ), 0 );
          vec4 N = texelFetch( uEv, ivec2( int( idx.x ), 1 ), 0 );   // xyz: racer velocity, w: strength
          float age = uTime - P.w;
          float n = idx.x * 31.0 + idx.y + floor( P.w * 120.0 ) * 17.0;
          vec3 r = h3( n + 1.7 ) - 0.5;
          float life = 0.25 + 0.4 * h1( n + 9.3 );
          vec3 v = N.xyz * ( 0.55 + 0.35 * r.x ) + vec3( r.y * 7.0, 2.0 + 6.0 * ( r.z + 0.5 ), r.x * 7.0 );
          vec3 p = P.xyz + v * age + vec3( 0.0, -4.9 * age * age, 0.0 );
          vec3 vel = v + vec3( 0.0, -9.8 * age, 0.0 );
          vec3 rel = vel;
          float L = length( rel ) / 50.0 + 0.04;
          vec3 d = normalize( rel + 1e-4 );
          vec3 side = normalize( cross( d, normalize( cameraPosition - p ) ) );
          vec3 wp = p - d * position.x * L + side * position.y * 0.018;
          vU = position.x;
          vA = N.w * step( 0.0, age ) * step( age, life ) * ( 1.0 - age / life );
          gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
          if ( vA < 0.001 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        }`,
      fragmentShader: `varying float vA; varying float vU;
        void main() { vec3 c = mix( vec3( 30.0, 14.0, 4.0 ), vec3( 8.0, 1.6, 0.25 ), vU ); gl_FragColor = vec4( c * vA, 1.0 ); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 9;
  }
  clear() { for (let i = 0; i < SPARK_EVENTS; i++) this.data[i * 4 + 3] = -1e6; this.tex.needsUpdate = true; }
  emit(t, p, v, k) {
    const i = this.head, a = i * 4, b = (SPARK_EVENTS + i) * 4, D = this.data;
    D[a] = p.x; D[a + 1] = p.y; D[a + 2] = p.z; D[a + 3] = t; D[b] = v.x; D[b + 1] = v.y; D[b + 2] = v.z; D[b + 3] = k;
    this.head = (i + 1) % SPARK_EVENTS; this.tex.needsUpdate = true;
  }
  update(t) { this.mat.uniforms.uTime.value = t; }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.tex.dispose(); }
}

// thruster plumes: a cone along -X from each nozzle (racer local, three axes), additive; plus a soft halo card
export class Plumes {
  constructor(points) {
    this.group = new THREE.Group();
    const cone = new THREE.CylinderGeometry(0.05, 0.3, 1, 24, 12, true);
    cone.rotateZ(Math.PI / 2); cone.translate(-0.5, 0, 0);       // along -X from the nozzle (r 0.3) to the tip (r 0.05), length 1
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uThrust: { value: 0 }, uCol: { value: new THREE.Color(1.0, 0.55, 0.22) } },
      vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV;
        void main() { vP = position; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vN = normalize( normalMatrix * normal ); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime; uniform float uThrust; uniform vec3 uCol; varying vec3 vP; varying vec3 vN; varying vec3 vV;
        void main() {
          float x = clamp( -vP.x, 0.0, 1.0 );     // 0 at the nozzle, 1 at the tip (clamped: MSAA extrapolates varyings)
          float facing = clamp( abs( dot( normalize( vN ), normalize( vV ) ) ), 0.0, 1.0 );
          float core = facing * facing * facing;   // seen end-on from the chase camera the plume all but vanishes (no glass bubble)
          float diamonds = 0.65 + 0.35 * cos( x * 34.0 - uTime * 3.0 ) * ( 1.0 - x );
          float flick = 0.85 + 0.15 * sin( uTime * 61.0 + x * 9.0 ) * sin( uTime * 23.0 );
          float a = core * diamonds * flick * pow( max( 1.0 - x, 0.0 ), 2.2 ) * smoothstep( 0.0, 0.04, x );
          vec3 c = mix( vec3( 2.2, 1.7, 1.15 ), uCol * 1.1, smoothstep( 0.0, 0.35, x ) );   // white-hot to amber (heat), no blue
          gl_FragColor = vec4( c * a * ( 0.15 + 0.9 * uThrust ) * smoothstep( 1.2, 2.6, length( vV ) ), 1.0 );
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.halo = new THREE.ShaderMaterial({
      uniforms: { uThrust: { value: 0 }, uCol: { value: new THREE.Color(1.0, 0.55, 0.22) } },
      vertexShader: `varying vec2 vQ; void main() { vQ = position.xy; vec4 mv = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); mv.xy += position.xy * 0.42; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uThrust; uniform vec3 uCol; varying vec2 vQ;
        void main() { float d = dot( vQ, vQ ); gl_FragColor = vec4( uCol * exp( -d * 9.0 ) * ( 0.2 + 0.8 * uThrust ) * 0.2, 1.0 ); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const quad = new THREE.PlaneGeometry(2, 2);
    this.cones = [];
    for (const pt of points) {
      const m = new THREE.Mesh(cone, this.mat); m.position.copy(pt); m.frustumCulled = false; m.renderOrder = 6;
      this.group.add(m); this.cones.push(m);   // (a halo card read as a glass bubble from behind: the fan's emissive and the bloom glow instead)
    }
    this.geo = [cone, quad];
  }
  update(t, thrust, speed) {
    this.mat.uniforms.uTime.value = t; this.mat.uniforms.uThrust.value = thrust; this.halo.uniforms.uThrust.value = thrust;
    const L = 0.35 + 0.85 * thrust;   // short: the chase camera sits under 2 m behind the tail
    for (const c of this.cones) c.scale.set(L, 1, 1);
  }
  dispose() { for (const g of this.geo) g.dispose(); this.mat.dispose(); this.halo.dispose(); }
}
