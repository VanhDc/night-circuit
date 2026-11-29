// The lens: one full-screen pass after the drive's own composite (Post.finish renders into this pass's target instead
// of the screen). Only what a camera on the hull would see on its glass and in the air right in front of it:
//   heat     the air behind each nozzle refracts (animated noise, strength from the thrusters' heat and spool)
//   drops    rain on the lens: a few beads that show the world through them (flipped), gather and slide down at low
//            speed and are dragged outward into streaks by the air at speed; they dry off under the roof
//   streaks  at speed the lamps' bloom smears outward from the point the racer is heading for (the eye's motion streak)
//   hit      a short dark-warm pull at the edges on a hard hit; a speed vignette
// No chromatic aberration, no film effects. Skipped on the low tier (Post.finish then draws to the screen as before).
import * as THREE from 'three';

const VS = `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FS = /* glsl */`precision highp float;
uniform sampler2D tSrc; uniform sampler2D tBloom;
uniform vec2 uRes; uniform float uAspect; uniform float uTime;
uniform vec4 uHeat[ 2 ];          // xy uv, strength, radius (uv of the screen height)
uniform float uDrops; uniform float uSpeed; uniform float uSlide; uniform vec2 uCenter;
uniform float uStreak; uniform float uHit; uniform float uVig; uniform vec3 uTint; uniform float uDropLight;
in vec2 vUv; out vec4 o;
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
vec2 h22( vec2 p ) { float n = h21( p ); return vec2( n, h21( p + n ) ); }
float vnoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), u.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), u.x ), u.y ); }

// one layer of drops: refraction offset (xy), coverage (z), rim and highlight packed in w (rim < 0, light > 0)
vec4 drops( vec2 uv, float cells, float seed, float density ) {
  vec2 asp = vec2( uAspect, 1.0 );
  vec2 p = uv * asp * cells;
  // at rest the drops stay put; above 150 km/h (a third of top speed) the air drags them outward (references)
  vec2 out_ = normalize( ( uv - uCenter ) * asp + 1e-4 );
  float fast = smoothstep( 0.3, 0.45, uSpeed );
  vec2 flow = out_ * 0.7 + vec2( 0.0, 0.2 );
  p -= flow * uTime * cells * 0.6 * fast;
  vec2 c = floor( p ), f = fract( p ) - 0.5;
  vec2 r = h22( c + seed );
  float life = fract( uTime * ( 0.04 + 1.5 * fast ) + r.x * 7.0 );   // each drop forms, sits and goes; at speed gone in 0.8 s
  float on = step( 1.0 - density, r.y ) * smoothstep( 0.0, 0.1, life ) * ( 1.0 - smoothstep( 0.7, 1.0, life ) );
  if ( on <= 0.0 ) return vec4( 0.0 );
  vec2 d = f - ( h22( c + seed + 1.7 ) - 0.5 ) * 0.4;
  // stretched along the flow at speed (a streak), round at rest
  vec2 fl = normalize( flow + 1e-4 );
  float st = 1.0 + 3.0 * fast;
  vec2 q = vec2( dot( d, fl ) / st, dot( d, vec2( -fl.y, fl.x ) ) );
  float rad = ( 0.06 + 0.08 * h21( c + seed + 3.3 ) ) * ( 1.0 - 0.3 * fast );   // 2-5 % H across
  float l = length( q ) / rad;
  float m = ( 1.0 - smoothstep( 0.8, 1.0, l ) ) * on;
  if ( m <= 0.0 ) return vec4( 0.0 );
  vec2 n = q / rad;                                 // a bead's normal (xy): it shows the world through it, flipped
  float rim = smoothstep( 0.55, 1.0, l ) * m;
  float hl = smoothstep( 0.35, 0.0, length( n - vec2( -0.3, 0.42 ) ) ) * m;
  return vec4( -n * 0.07 / cells * m, m, hl - 0.5 * rim );
}

void main() {
  vec2 uv = vUv;
  vec2 asp = vec2( uAspect, 1.0 );
  // heat haze behind the nozzles
  for ( int i = 0; i < 2; i++ ) {
    vec4 H = uHeat[ i ];
    if ( H.z <= 0.0 ) continue;
    vec2 d = ( uv - H.xy ) * asp;
    d.y *= 0.7;                                     // a little taller than wide (rising)
    float w = exp( -dot( d, d ) / ( H.w * H.w ) );
    vec2 q = uv * vec2( uAspect, 1.0 ) * 38.0 + vec2( 0.0, uTime * 6.0 );
    vec2 g = vec2( vnoise( q ) - 0.5, vnoise( q + 17.1 ) - 0.5 );
    uv += g * H.z * w * 0.012;
  }
  // drops
  vec4 D = vec4( 0.0 );
  if ( uDrops > 0.001 ) {
    // one layer, about four drops on screen (references: at most six), none over a HUD corner
    D = drops( uv, 6.0, 1.7, 0.1 );
    float hud = max( max( step( vUv.x, 0.26 ) * step( 0.82, vUv.y ), step( vUv.x, 0.26 ) * step( vUv.y, 0.18 ) ), max( step( 0.8, vUv.x ) * step( vUv.y, 0.18 ), step( 0.8, vUv.x ) * step( 0.82, vUv.y ) ) );
    D *= uDrops * ( 1.0 - hud );
  }
  vec3 c = texture( tSrc, uv + D.xy ).rgb;
  // a bead: the world through it, a thin darker rim, the light it catches on top
  c *= 1.0 + 0.22 * min( D.w, 0.0 );
  c += ( uTint * 0.6 + c ) * max( D.w, 0.0 ) * uDropLight;
  // lamp streaks at speed: the bloom smeared outward from the heading
  if ( uStreak > 0.001 ) {
    vec2 dir = uv - uCenter;
    vec3 s = vec3( 0.0 ); float ws = 0.0;
    for ( int i = 1; i <= 10; i++ ) {
      float t = float( i ) / 10.0;
      float w = 1.0 - t;
      s += texture( tBloom, uCenter + dir * ( 1.0 - t * 0.28 * uStreak ) ).rgb * w; ws += w;
    }
    s /= ws;
    // only the trail: what the smear adds beyond the lamp's own glow (a lamp does not get brighter, it streaks)
    vec3 b0 = texture( tBloom, uv ).rgb;
    float r = length( dir * asp );
    vec3 add = max( s - b0 * 0.85, vec3( 0.0 ) ) * smoothstep( 0.08, 0.5, r ) * uStreak;
    // screen blend: a streak lifts what is dark and cannot burn a lit area (a tunnel's ceiling, a bright pit wall) to white
    vec3 sm = ( 1.0 - exp( -add * 0.4 ) ) * 0.45;
    c = 1.0 - ( 1.0 - min( c, vec3( 1.0 ) ) ) * ( 1.0 - sm );
  }
  // edges: speed vignette and the hit pull
  float r = length( ( vUv - 0.5 ) * asp );
  c *= 1.0 - ( uVig + uHit * 0.45 ) * smoothstep( 0.35, 1.05, r );
  c = mix( c, c * vec3( 1.0, 0.9, 0.82 ), uHit * 0.6 * smoothstep( 0.4, 1.0, r ) );
  o = vec4( c, 1.0 );
}`;

export class Lens {
  constructor(renderer) {
    this.r = renderer;
    this.target = null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, depthTest: false, depthWrite: false,
      uniforms: {
        tSrc: { value: null }, tBloom: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uAspect: { value: 16 / 9 }, uTime: { value: 0 },
        uHeat: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uDrops: { value: 0 }, uSpeed: { value: 0 }, uSlide: { value: 0.3 }, uCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uStreak: { value: 0 }, uHit: { value: 0 }, uVig: { value: 0 }, uTint: { value: new THREE.Color(1.0, 0.8, 0.55) }, uDropLight: { value: 0.35 },
      },
    });
    this.quad = new THREE.Mesh(g, this.mat); this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera();
  }
  setSize(w, h) {
    if (this.target && this.target.width === w && this.target.height === h) return;
    this.target?.dispose();
    this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.mat.uniforms.uRes.value.set(w, h); this.mat.uniforms.uAspect.value = w / h;
  }
  render(bloomTex, p) {
    const U = this.mat.uniforms;
    U.tSrc.value = this.target.texture; U.tBloom.value = bloomTex;
    U.uTime.value = p.time; U.uDrops.value = p.drops; U.uSpeed.value = p.speed; U.uStreak.value = p.streak; U.uHit.value = p.hit; U.uVig.value = p.vignette;
    if (p.center) U.uCenter.value.copy(p.center);
    for (let k = 0; k < 2; k++) U.uHeat.value[k].copy(p.heat?.[k] ?? new THREE.Vector4());
    this.r.setRenderTarget(null);
    this.r.render(this.quad, this.cam);
  }
  dispose() { this.target?.dispose(); this.mat.dispose(); this.quad.geometry.dispose(); }
}
