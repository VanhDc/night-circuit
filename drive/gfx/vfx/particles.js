// GPU particles from a ring buffer of emission events: each event (a point, a velocity, a strength, a time and four
// kind-specific numbers) spawns `per` particles whose motion is a closed-form function of their age, evaluated in the
// vertex shader. Nothing is simulated on the CPU, so a frame is a pure function of the clock and the events: frozen
// frames repeat exactly and the cost does not depend on the frame rate.
//   spark   wall contact: hot streaks thrown off the hull's side into the track, gravity, one bounce on the road,
//           cooling white -> sodium -> red; a share are slower embers
//   mist    water off the wet road: mode 0 the rooster tail between the pods, 1 the side mist, 2 the pads' downwash
//           at low speed (a ring of spray pushed out under each pad); lit by the four lamps that light the hull
// A baked flipbook can replace the procedural sprite of a kind: atlas { texture, cols, rows, frames } (frame by age).
import * as THREE from 'three';

const hash = /* glsl */`
float h1( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
vec3 h3( float n ) { return fract( sin( vec3( n * 12.9898, n * 78.233, n * 37.719 ) ) * vec3( 43758.5453, 22578.1459, 19642.3490 ) ); }
`;
const fetchEv = /* glsl */`
uniform sampler2D uEv; uniform float uTime; uniform float uPer;
attribute vec2 idx;
vec4 evA; vec4 evB; vec4 evC; float age; float seed;
void fetchEvent() {
  evA = texelFetch( uEv, ivec2( int( idx.x ), 0 ), 0 );   // p.xyz, t
  evB = texelFetch( uEv, ivec2( int( idx.x ), 1 ), 0 );   // v.xyz, k
  evC = texelFetch( uEv, ivec2( int( idx.x ), 2 ), 0 );   // kind data
  age = uTime - evA.w;
  seed = idx.x * 37.0 + idx.y * 1.618 + floor( evA.w * 120.0 + 0.5 ) * 0.137;
}
`;
const atlasFs = /* glsl */`
uniform sampler2D uAtlas; uniform vec4 uAtlasGrid;   // cols, rows, frames, on
vec4 atlasTap( vec2 q, float life01 ) {
  float f = min( floor( life01 * uAtlasGrid.z ), uAtlasGrid.z - 1.0 );
  vec2 cell = vec2( mod( f, uAtlasGrid.x ), floor( f / uAtlasGrid.x ) );
  vec2 uv = ( cell + ( q * 0.5 + 0.5 ) ) / uAtlasGrid.xy;
  uv.y = 1.0 - uv.y;
  return texture2D( uAtlas, uv );
}
`;

const KINDS = {
  spark: {
    vs: /* glsl */`
      varying float vA; varying float vU; varying float vHeat; varying float vV;
      void main() {
        fetchEvent();
        vec3 r = h3( seed ) - 0.5, r2 = h3( seed + 7.31 ) - 0.5;
        bool ember = h1( seed + 2.2 ) < 0.25;
        float life = ember ? 0.4 + 0.1 * h1( seed + 4.1 ) : 0.25 + 0.2 * h1( seed + 9.3 );   // 15-30 frames (reference)
        vec3 N = evC.xyz;                                    // into the track from the wall (unit, horizontal)
        vec3 T = normalize( evB.xyz + vec3( 1e-4, 0.0, 0.0 ) );
        float sp = length( evB.xyz );
        // thrown off the contact at a share of the hull's speed, out into the track and up: they fall behind the hull and
        // fan out, so the chase camera sees them as streaks across the frame, not end-on along its own line of sight
        vec3 v0 = evB.xyz * ( 0.3 + 0.35 * r.x ) + N * ( 3.0 + 8.0 * ( r.y + 0.5 ) ) * ( ember ? 0.4 : 1.0 )
                + vec3( 0.0, 2.0 + 5.0 * ( r.z + 0.5 ), 0.0 ) + T * r2.x * 6.0 + N * r2.y * 2.0;
        // drag on the light streaks (hot metal flakes slow fast), little on the embers' fall
        float c = ember ? 0.8 : 3.5;
        float t = max( age, 0.0 );
        vec3 p0 = evA.xyz;
        float g = evC.w;                                     // road height under the contact
        // first bounce on the road: solve y(t1) = g with gravity only on y
        float vy = v0.y, y0 = p0.y - g;
        float t1 = ( vy + sqrt( max( vy * vy + 19.62 * y0, 0.0 ) ) ) / 9.81;
        vec3 vh = vec3( v0.x, 0.0, v0.z );
        float e1 = ( 1.0 - exp( -c * min( t, t1 ) ) ) / c;
        vec3 p = p0 + vh * e1 + vec3( 0.0, vy * min( t, t1 ) - 4.905 * min( t, t1 ) * min( t, t1 ), 0.0 );
        vec3 vel = vh * exp( -c * min( t, t1 ) ) + vec3( 0.0, vy - 9.81 * min( t, t1 ), 0.0 );
        if ( t > t1 ) {
          float u = t - t1;
          vec3 vb = vec3( vel.x * 0.55, -vel.y * 0.32, vel.z * 0.55 );
          p = vec3( p.x, g, p.z ) + vec3( vb.x, 0.0, vb.z ) * u + vec3( 0.0, vb.y * u - 4.905 * u * u, 0.0 );
          p.y = max( p.y, g + 0.01 );
          vel = vb + vec3( 0.0, -9.81 * u, 0.0 );
        }
        // a streak over a 1/20 s exposure (a camera at race distance sees a scrape as lines, not dots) and a minimum length
        float L = length( vel ) / 20.0 * ( ember ? 0.6 : 1.2 ) + 0.08;
        vec3 d = normalize( vel + 1e-4 );
        vec3 toCam = normalize( cameraPosition - p );
        vec3 side = normalize( cross( d, toCam ) );
        float dist = length( cameraPosition - p );
        float w = max( ember ? 0.05 : 0.035, dist * 0.0032 );   // about 3 px at the chase distance
        vec3 wp = p - d * position.x * L + side * position.y * w;
        vU = position.x; vV = position.y * 2.0;
        float k = clamp( age / life, 0.0, 1.0 );
        vHeat = 1.0 - k;
        vA = evB.w * step( 0.0, age ) * step( age, life ) * ( 1.0 - k * k ) * ( ember ? 0.35 : 1.0 ) * ( 0.035 / w ) * smoothstep( 0.6, 2.0, dist );
        gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
        if ( vA < 0.0005 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fs: /* glsl */`
      uniform float uGain; varying float vA; varying float vU; varying float vHeat; varying float vV;
      void main() {
        // white-hot head, sodium body, red tail; cooler with age
        vec3 hot = vec3( 56.0, 36.0, 15.0 ), mid = vec3( 24.0, 9.5, 1.9 ), cold = vec3( 5.5, 0.95, 0.2 );
        float h = clamp( vHeat * ( 1.0 - 0.6 * vU ), 0.0, 1.0 );
        vec3 c = h > 0.5 ? mix( mid, hot, ( h - 0.5 ) * 2.0 ) : mix( cold, mid, h * 2.0 );
        float edge = 1.0 - smoothstep( 0.4, 1.0, abs( vV ) );
        gl_FragColor = vec4( c * vA * edge * uGain, 1.0 );
      }`,
  },
  mist: {
    vs: /* glsl */`
      uniform vec3 uLP[ 4 ]; uniform vec3 uLC[ 4 ]; uniform vec3 uAmb; uniform vec3 uThrCol; uniform float uThr; uniform vec3 uTailP; uniform vec3 uTailC; uniform vec3 uTP; uniform vec3 uTC;
      varying vec2 vQ; varying float vA; varying vec3 vC; varying float vL;
      void main() {
        fetchEvent();
        vec3 r = h3( seed ) - 0.5, r2 = h3( seed + 3.7 ) - 0.5;
        float mode = evC.x;                 // 0 rooster, 1 side, 2 pad downwash
        vec3 V = evB.xyz;
        vec3 fwd = normalize( V + vec3( 1e-4, 0.0, 0.0 ) );
        if ( mode > 1.5 ) fwd = normalize( vec3( evC.z, 0.0, evC.w ) );   // pads: the hull's nose (V may be ~0)
        vec3 lat = normalize( cross( vec3( 0.0, 1.0, 0.0 ), fwd ) );
        float sp = length( V );
        float life, drag, size0, size1, lift;
        vec3 v0;
        if ( mode < 0.5 ) {        // rooster tail: two sheets thrown up and back off the pods (evC.y: the pod's side)
          // water left behind at about half the hull's speed, thrown up 2-5 m/s and a little outward, falling again:
          // under a racer height at its top and about two racer lengths long (reference); the lamps and tail lamps light it
          float sgn = evC.y, s01 = min( 1.0, sp / 60.0 );
          life = 0.42 + 0.34 * h1( seed + 1.3 ); drag = 1.3; size0 = 0.12; size1 = 0.5 + 0.4 * h1( seed + 5.1 ); lift = 0.0;
          v0 = V * ( 0.42 + 0.16 * r.x ) + lat * sgn * ( 1.0 + 2.5 * ( r.y + 0.5 ) ) * s01 + vec3( 0.0, ( 2.6 + 3.2 * ( r.z + 0.5 ) ) * s01, 0.0 );
        } else if ( mode < 1.5 ) { // side mist off the pods: low and wide
          float sgn = evC.y;
          life = 0.22 + 0.18 * h1( seed + 1.9 ); drag = 2.8; size0 = 0.25; size1 = 0.8 + 0.5 * h1( seed + 6.2 ); lift = 0.05;
          v0 = V * ( 0.6 + 0.12 * r.x ) + lat * sgn * ( 1.2 + 3.0 * ( r.y + 0.5 ) ) * min( 1.0, sp / 40.0 ) + vec3( 0.0, 0.3 + 0.7 * ( r.z + 0.5 ), 0.0 );
        } else {                   // the pads' downwash: a ring pushed out from under each pad
          life = 0.45 + 0.4 * h1( seed + 2.6 ); drag = 3.2; size0 = 0.12; size1 = 0.55 + 0.4 * h1( seed + 8.8 ); lift = 0.12;
          float a = 6.2831 * h1( seed + 0.7 );
          v0 = ( lat * cos( a ) + fwd * sin( a ) ) * ( 1.6 + 2.4 * h1( seed + 4.4 ) ) + V * 0.5 + vec3( 0.0, 0.25 + 0.5 * h1( seed + 9.9 ), 0.0 );
        }
        float t = max( age, 0.0 );
        vec3 p = evA.xyz + v0 * ( 1.0 - exp( -drag * t ) ) / drag + vec3( 0.0, lift * t, 0.0 );
        if ( mode < 0.5 ) p.y -= 2.9 * t * t;   // the spray falls back (drops, not smoke)
        float k = clamp( age / life, 0.0, 1.0 );
        float size = mix( size0, size1, sqrt( k ) );
        vec4 mv = viewMatrix * vec4( p, 1.0 );
        float a2 = 6.2831 * h1( seed + 11.0 ) + t * ( r2.x * 1.5 );
        vec2 q = vec2( cos( a2 ) * position.x - sin( a2 ) * position.y, sin( a2 ) * position.x + cos( a2 ) * position.y );
        mv.xy += q * size;
        vQ = position.xy; vL = k;
        // light: the four lamps that light the hull, the ambient, and the thrusters' glow near the nozzles (fresh spray)
        vec3 L = uAmb;
        for ( int i = 0; i < 4; i++ ) { vec3 d = uLP[ i ] - p; L += uLC[ i ] / ( dot( d, d ) + 9.0 ); }
        L += uThrCol * uThr * ( 1.0 - smoothstep( 0.0, 0.3, k ) ) * ( mode < 1.5 ? 1.0 : 0.3 );
        { vec3 d = uTailP - p; L += uTailC / ( dot( d, d ) + 1.2 ); }   // the tail lamps, red, brighter under braking
        { vec3 d = uTP - p; L += uTC * 0.15 / ( dot( d, d ) + 4.0 ); }      // a little of the thrusters' glow (more read as exhaust, not water)
        vC = L;
        float near = smoothstep( 2.2, 5.0, -mv.z );
        vA = evB.w * step( 0.0, age ) * step( age, life ) * ( 1.0 - k ) * ( 1.0 - k ) * smoothstep( 0.0, 0.08, age ) * near / ( 0.4 + size );
        gl_Position = projectionMatrix * mv;
        if ( vA < 0.0005 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fs: /* glsl */`
      uniform float uGain; varying vec2 vQ; varying float vA; varying vec3 vC; varying float vL;
      void main() {
        float m;
        if ( uAtlasGrid.w > 0.5 ) m = atlasTap( vQ, vL ).r;
        else {
          float d = dot( vQ, vQ );
          // a soft lobe with a little structure (two offset lobes), never a hard disc
          float n = 0.75 + 0.25 * sin( vQ.x * 5.1 + vL * 3.0 ) * sin( vQ.y * 4.3 - vL * 2.0 );
          m = exp( -d * 3.0 ) * ( 1.0 - smoothstep( 0.55, 1.0, d ) ) * n;
        }
        gl_FragColor = vec4( vC * m * vA * uGain, 1.0 );
      }`,
  },
};

export class Burst {
  // kind: 'spark' | 'mist'; events in the ring; per: particles per event
  constructor(kind, { events = 64, per = 12, uniforms = {}, layer = 3, order = 7, atlas = null, gain = 1 } = {}) {
    this.kind = kind; this.events = events; this.per = per;
    this.data = new Float32Array(events * 3 * 4);
    this.tex = new THREE.DataTexture(this.data, events, 3, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.head = 0; this.clear();
    const n = events * per;
    const g = new THREE.InstancedBufferGeometry();
    const quad = kind === 'spark' ? [0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0] : [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0];
    g.setAttribute('position', new THREE.Float32BufferAttribute(quad, 3));
    const idx = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { idx[i * 2] = Math.floor(i / per); idx[i * 2 + 1] = i % per; }
    g.setAttribute('idx', new THREE.InstancedBufferAttribute(idx, 2));
    g.instanceCount = n;
    const K = KINDS[kind];
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uEv: { value: this.tex }, uTime: { value: 0 }, uPer: { value: per }, uGain: { value: gain },
        uAtlas: { value: atlas?.texture ?? null }, uAtlasGrid: { value: new THREE.Vector4(atlas?.cols ?? 1, atlas?.rows ?? 1, atlas?.frames ?? 1, atlas ? 1 : 0) },
        ...uniforms,
      },
      vertexShader: hash + fetchEv + K.vs,
      fragmentShader: atlasFs + K.fs,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = order;
    this.mesh.layers.set(layer);
    this.dirty = false;
  }
  clear() { this.data.fill(0); for (let i = 0; i < this.events; i++) this.data[i * 4 + 3] = -1e6; this.head = 0; this.tex.needsUpdate = true; }
  // p, v: THREE.Vector3 (three.js world); k strength; c: [4] kind data
  emit(t, p, v, k, c) {
    const i = this.head, E = this.events, D = this.data;
    const a = i * 4, b = (E + i) * 4, d = (2 * E + i) * 4;
    D[a] = p.x; D[a + 1] = p.y; D[a + 2] = p.z; D[a + 3] = t;
    D[b] = v.x; D[b + 1] = v.y; D[b + 2] = v.z; D[b + 3] = k;
    D[d] = c[0]; D[d + 1] = c[1]; D[d + 2] = c[2]; D[d + 3] = c[3];
    this.head = (i + 1) % E; this.dirty = true;
  }
  update(t) { this.mat.uniforms.uTime.value = t; if (this.dirty) { this.tex.needsUpdate = true; this.dirty = false; } }
  setAtlas(atlas) { const u = this.mat.uniforms; u.uAtlas.value = atlas?.texture ?? null; u.uAtlasGrid.value.set(atlas?.cols ?? 1, atlas?.rows ?? 1, atlas?.frames ?? 1, atlas ? 1 : 0); }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.tex.dispose(); }
}

// an optional baked flipbook (JSON { image, cols, rows, frames, fps }) next to the drive's assets
export async function loadAtlas(url) {
  const meta = await (await fetch(url)).json();
  const tex = await new THREE.TextureLoader().loadAsync(new URL(meta.image, new URL(url, location.href)).href);
  tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  return { texture: tex, cols: meta.cols, rows: meta.rows, frames: meta.frames ?? meta.cols * meta.rows, fps: meta.fps ?? 30 };
}
