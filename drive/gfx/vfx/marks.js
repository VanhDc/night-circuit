// Marks of light left behind, from ring buffers of events (pure functions of the clock, like the particles):
//   scrape   where the hull's side ran along a wall, a strip on the wall face glowing white -> sodium -> deep red over
//            1.6 s (the metal cooling), as long as the distance covered in that tick
//   ripples  rings spreading on standing water under the pads while the hull hovers slowly over the wet road
import * as THREE from 'three';

const VS_HEAD = /* glsl */`
uniform sampler2D uEv; uniform float uTime; uniform float uN;
attribute float aI;
vec4 A; vec4 B; vec4 C; float age;
void fetchEv() { A = texelFetch( uEv, ivec2( int( aI ), 0 ), 0 ); B = texelFetch( uEv, ivec2( int( aI ), 1 ), 0 ); C = texelFetch( uEv, ivec2( int( aI ), 2 ), 0 ); age = uTime - A.w; }
`;

const SCRAPE = {
  vs: VS_HEAD + /* glsl */`
    varying vec2 vQ; varying float vA; varying float vHeat;
    void main() {
      fetchEv();
      // A: point on the wall face, t; B: along the wall (unit) * length, strength; C: into the track (unit), height
      vec3 along = B.xyz, n = C.xyz;
      vec3 up = vec3( 0.0, 1.0, 0.0 );
      vec3 p = A.xyz + along * ( position.x - 0.5 ) + up * position.y * C.w + n * 0.04;
      float life = 1.3, k = clamp( age / life, 0.0, 1.0 );
      vHeat = 1.0 - k; vQ = position.xy;
      vA = B.w * step( 0.0, age ) * step( age, life );
      gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
      if ( vA < 0.001 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    }`,
  fs: /* glsl */`
    varying vec2 vQ; varying float vA; varying float vHeat;
    void main() {
      float h = vHeat * vHeat;
      vec3 c = h > 0.45 ? mix( vec3( 6.0, 1.7, 0.35 ), vec3( 22.0, 13.0, 5.0 ), ( h - 0.45 ) / 0.55 ) : mix( vec3( 0.5, 0.06, 0.02 ), vec3( 6.0, 1.7, 0.35 ), h / 0.45 );
      float y = vQ.y * 2.0;                        // -1..1 across the strip
      float line = exp( -y * y * ( 5.0 + 20.0 * vHeat ) );
      float ends = smoothstep( 0.0, 0.2, vQ.x ) * smoothstep( 1.0, 0.8, vQ.x );
      gl_FragColor = vec4( c * line * ends * vA * vHeat * 0.22, 1.0 );
    }`,
};
const RIPPLE = {
  vs: VS_HEAD + /* glsl */`
    uniform vec3 uLight;
    varying vec2 vQ; varying float vA; varying float vK;
    void main() {
      fetchEv();
      // A: centre on the water, t; B: up (unit), strength; C: radius, life
      float life = C.y, k = clamp( age / life, 0.0, 1.0 );
      float R = C.x * ( 0.25 + 0.75 * sqrt( k ) );
      vec3 up = normalize( B.xyz );
      vec3 t1 = normalize( cross( up, vec3( 0.0, 0.0, 1.0 ) ) ), t2 = cross( up, t1 );
      vec3 p = A.xyz + ( t1 * position.x + t2 * position.y ) * R + up * 0.015;
      vQ = position.xy; vK = k;
      vA = B.w * step( 0.0, age ) * step( age, life ) * ( 1.0 - k ) * ( 1.0 - k );
      gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
      if ( vA < 0.001 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    }`,
  fs: /* glsl */`
    uniform vec3 uLight; varying vec2 vQ; varying float vA; varying float vK;
    void main() {
      float r = length( vQ );
      float ring = exp( -pow( ( r - 0.86 ) * 14.0, 2.0 ) ) + 0.35 * exp( -pow( ( r - 0.62 ) * 18.0, 2.0 ) ) * ( 1.0 - vK );
      gl_FragColor = vec4( uLight * ring * vA, 1.0 );
    }`,
};

class Marks {
  constructor(def, events, uniforms = {}, layer = 3) {
    this.events = events; this.head = 0;
    this.data = new Float32Array(events * 3 * 4);
    this.tex = new THREE.DataTexture(this.data, events, 3, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.clear();
    const g = new THREE.BufferGeometry();
    const p = [], ai = [];
    for (let i = 0; i < events; i++) { p.push(0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0); for (let q = 0; q < 6; q++) ai.push(i); }
    if (def === RIPPLE) for (let i = 0; i < p.length; i += 3) { p[i] = p[i] * 2 - 1; p[i + 1] *= 2; }   // -1..1 squares
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aI', new THREE.Float32BufferAttribute(ai, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uEv: { value: this.tex }, uTime: { value: 0 }, uN: { value: events }, ...uniforms },
      vertexShader: def.vs, fragmentShader: def.fs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.layers.set(layer);
  }
  clear() { this.data.fill(0); for (let i = 0; i < this.events; i++) this.data[i * 4 + 3] = -1e6; this.head = 0; this.tex.needsUpdate = true; }
  push(a, b, c) {
    const i = this.head, E = this.events, D = this.data;
    D.set(a, i * 4); D.set(b, (E + i) * 4); D.set(c, (2 * E + i) * 4);
    this.head = (i + 1) % E; this.dirty = true;
  }
  update(t) { this.mat.uniforms.uTime.value = t; if (this.dirty) { this.tex.needsUpdate = true; this.dirty = false; } }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.tex.dispose(); }
}

export class ScrapeMarks extends Marks {
  constructor() { super(SCRAPE, 120); }
  // p: point on the wall face (three), along: unit along the wall, len m, n: into the track, h: strip height, k strength
  add(t, p, along, len, n, h, k) { this.push([p.x, p.y, p.z, t], [along.x * len, along.y * len, along.z * len, k], [n.x, n.y, n.z, h]); }
}
export class Ripples extends Marks {
  constructor() { super(RIPPLE, 96, { uLight: { value: new THREE.Color(0.2, 0.17, 0.13) } }); }
  add(t, p, up, k, radius = 0.9, life = 0.7) { this.push([p.x, p.y, p.z, t], [up.x, up.y, up.z, k], [radius, life, 0, 0]); }
}
