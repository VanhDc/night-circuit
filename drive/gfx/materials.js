// Every surface of the track and the racer, built from the slot names of the GLBs.
// The shading model is the one the reference frames render:
//   diffuse  = albedo x (1 - metallic) x decoded lightmap      (track; the racer takes the probes' irradiance x its AO)
//   specular = Fresnel x blended probe reflection               (+ a clear coat on the racer paint)
//   emissive = colour x strength (track-light.json)
// plus what the proofs leave out and the page builds: a water film on the road with puddles, a planar reflection where
// it is valid, a dry covered section, the chain-link mask, mist and the racer's contact shadow.
import * as THREE from 'three';

const RACER_EMIT = { emit_thruster: 4.0, emit_pad: 8.0, emit_light_front: 20.0, emit_light_rear: 12.0, screen: 2.0 };
const RACER_COAT = { paint_main: [1.0, 0.03], paint_accent: [1.0, 0.04], carbon: [0.7, 0.12] };
// surface maps by slot: tex/textures.json "slots" when the assets list them (set, repeat, tint, normal scale), else these
const TEX_SLOTS = { road_asphalt: { set: 'road', repeat: 1.5 }, barrier_concrete: { set: 'concrete', repeat: 1.5, normalScale: 0.8 } };
const FILM = { road_asphalt: 1.0, road_paint: 0.85, kerb: 0.85, kerb_white: 0.85 };
// single-sided where every triangle's winding agrees with its normals (checked: 100 %) and the
// the game's materials are single-sided too; the chain-link cards, the walls (98.8 %) and emissive faces stay two-sided
const TWO_SIDED = new Set(['fence', 'building_wall']);

// assert every patch: a string replace that misses is silent otherwise
function rep(src, find, repl, tag) {
  if (!src.includes(find)) throw new Error(`drive shader patch "${tag}": ${find.slice(0, 48)} not found`);
  return src.replace(find, repl);
}

const BAR_DIST = 'uniform vec3 uBarP; uniform vec3 uBarQ;\nfloat barDist( vec3 w ) { vec3 ba = uBarQ - uBarP; float h = clamp( dot( w - uBarP, ba ) / max( dot( ba, ba ), 1e-4 ), 0.0, 1.0 ); return length( w - uBarP - ba * h ); }\n';
const FOG_VERT = `#ifdef USE_FOG
  vFogDepth = length( mvPosition.xyz );
#endif`;
// mist as the proofs composite it: mix toward the fog colour by 0.4 x ((d - 60) / 1100)^2 (quadratic mist)
const FOG_FRAG = `#ifdef USE_FOG
  float mistT = clamp( ( vFogDepth - fogNear ) / ( fogFar - fogNear ), 0.0, 1.0 );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, uMist * mistT * mistT );
#endif`;

// the lightmap term of track-light.json: v = v0 (exp2(y K) - 1), irradiance = pi v; no env-map diffuse on top
const LM_MAPS = () => rep(rep(THREE.ShaderChunk.lights_fragment_maps,
  'vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;',
  // an optional night curve (uLmGamma > 1 crushes the even fill and keeps the pools of the lamps; 1 = as baked)
  'vec3 lmv = lmV0 * ( exp2( lightMapTexel.rgb * lmK ) - 1.0 );\n    lmv = uLmGain * uLmPivot * pow( max( lmv / uLmPivot, vec3( 0.0 ) ), vec3( uLmGamma ) );\n    vec3 lightMapIrradiance = lmv * lightMapIntensity;\n    if ( uLmTint != vec3( 1.0 ) ) lightMapIrradiance *= mix( vec3( 1.0 ), uLmTint, 1.0 - smoothstep( uBarR - 10.0, uBarR + 10.0, barDist( vLmW ) ) );', 'lm decode'),
  'iblIrradiance += getIBLIrradiance( geometryNormal );', '', 'no ibl diffuse');

// racer: baked AO in COLOR_0 occludes the indirect light (diffuse and specular), not the albedo
const RACER_AO = `{
  float ambientOcclusion = vColor.r;
  reflectedLight.indirectDiffuse *= ambientOcclusion;
  reflectedLight.indirectSpecular *= uRacerEnv;   // 1 except at a page's hand-over (its render's reflections)
  #if defined( USE_CLEARCOAT )
    clearcoatSpecularIndirect *= mix( 1.0, ambientOcclusion, 0.6 ) * uRacerEnv;
  #endif
  float dotNVao = saturate( dot( geometryNormal, geometryViewDir ) );
  reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVao, ambientOcclusion, material.roughness );
}`;

// the wet film over the road: Fresnel (F0 0.02) x (planar reflection where valid, else the probe), puddles mirror,
// damp elsewhere, dry in the covered section (vWet), the racer's contact shadow and the light of its pads
const FILM_PARS = `
uniform float lmK; uniform float lmV0;
uniform float uFilm;
uniform sampler2D uPuddle;
uniform sampler2D uRefl; uniform sampler2D uReflBlur; uniform mat4 uReflMatrix; uniform float uReflOn; uniform vec3 uPlaneP; uniform vec3 uPlaneN;
uniform vec3 uRacerP; uniform vec3 uRacerF; uniform vec3 uRacerR; uniform vec3 uRacerU; uniform float uShadow;
uniform vec3 uPadCol; uniform float uPadI; uniform vec3 uThrCol; uniform float uThrI; uniform vec3 uTailCol; uniform float uTailI;
uniform float uTime; uniform float uRain; uniform int uDbg; uniform float uWetGain; uniform float uStreak; uniform float uWetFloor; uniform float uPudBias;
varying vec3 vWorldPos; varying float vWet;
vec3 planarTap( vec2 uv, float rough ) {
  // sharp (puddles: the full-resolution target, a little mip blur), damp (the separable blur, streaked vertically)
  vec3 sharp = textureLod( uRefl, uv, clamp( rough * 40.0, 0.0, 1.5 ) ).rgb;
  float st = ( 0.006 + rough * 0.05 ) * uStreak;
  // the streak: 7 taps along the screen's vertical (a lamp on wet asphalt draws a line toward the viewer)
  vec3 damp = vec3( 0.0 );
  for ( int k = -3; k <= 3; k++ ) { float f = float( k ) / 3.0; damp += texture2D( uReflBlur, uv + vec2( 0.0, st * f ) ).rgb * ( 1.0 - 0.5 * abs( f ) ); }
  damp /= 5.0;
  return mix( sharp, damp, max( 0.22, smoothstep( 0.02, 0.09, rough ) ) );
}
// rain hitting standing water: rings expanding in jittered 0.4 m cells, as a normal offset (xz, world)
vec2 ripples( vec2 p, float t ) {
  vec2 g = vec2( 0.0 );
  for ( int k = 0; k < 2; k++ ) {
    vec2 q = p * ( k == 0 ? 2.6 : 3.7 ) + float( k ) * 17.3;
    vec2 c = floor( q ), f = fract( q ) - 0.5;
    vec2 h = fract( sin( vec2( dot( c, vec2( 127.1, 311.7 ) ), dot( c, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 );
    vec2 d = f - ( h - 0.5 ) * 0.5;
    float ph = fract( t * 1.3 + h.x * 7.0 );
    float r = length( d ), R = ph * 0.45;
    float w = ( 1.0 - ph ) * ( 1.0 - ph ) * exp( -abs( r - R ) * 26.0 ) * sin( ( r - R ) * 55.0 );
    g += d / max( r, 1e-3 ) * w;
  }
  return g;
}
float racerShadow( vec3 p ) {
  vec3 rp = p - uRacerP;
  float h = max( 0.0, dot( -rp, uRacerU ) );
  vec2 q = vec2( dot( rp, uRacerF ) + 0.15, dot( rp, uRacerR ) ) / vec2( 3.3 + h * 0.9, 1.45 + h * 0.9 );
  float e = q.x * q.x * q.x * q.x + q.y * q.y * q.y * q.y;
  return uShadow * exp( -e * 1.6 ) * smoothstep( 3.5, 0.2, h );
}
vec3 padLight( vec3 p ) {
  vec3 rp = p - uRacerP;
  float fx = dot( rp, uRacerF ), rz = dot( rp, uRacerR ), h = max( 0.05, dot( -rp, uRacerU ) );
  vec3 o = vec3( 0.0 );
  for ( int k = 0; k < 4; k++ ) {
    vec2 c = vec2( k < 2 ? 0.95 : -1.85, ( k == 0 || k == 2 ) ? 1.0 : -1.0 );
    vec2 d = vec2( fx, rz ) - c;
    float hh = h + 0.27;
    o += uPadCol * uPadI * hh / pow( dot( d, d ) + hh * hh, 1.5 );
  }
  for ( int k = 0; k < 2; k++ ) {
    vec2 d = vec2( fx + 4.2, rz - ( k == 0 ? 1.0 : -1.0 ) );
    float hh = h + 0.5;
    o += uThrCol * uThrI * hh / pow( dot( d, d ) * 0.6 + hh * hh, 1.5 );
  }
  for ( int k = 0; k < 2; k++ ) {   // the tail lamps' red on the wet road just behind the hull
    vec2 d = vec2( fx + 3.6, rz - ( k == 0 ? 0.8 : -0.8 ) );
    float hh = h + 0.35;
    o += uTailCol * uTailI * hh / pow( dot( d, d ) * 0.9 + hh * hh, 1.5 );
  }
  return o;
}
`;

const FILM_APPLY = `
{
  // puddles: low-frequency world-space breakup (tens of metres), finer patches, the asphalt's own smooth spots
  vec2 pw = vWorldPos.xz;
  float n1 = texture2D( uPuddle, pw * ( 1.0 / 46.0 ) ).r;
  float n2 = texture2D( uPuddle, pw * ( 1.0 / 11.0 ) + vec2( 0.37, 0.71 ) ).g;
  float pud = smoothstep( 0.55 - uPudBias, 0.7 - uPudBias, n1 * 0.72 + n2 * 0.28 + ( 0.3 - roughnessFactor ) * 0.25 ) * vWet;
  float film = uFilm * mix( 0.12, 1.0, vWet );
  vec3 Ng = nonPerturbedNormal;
  vec3 Nv = normalize( mix( normal, Ng, 0.55 + 0.43 * pud ) );
  if ( pud > 0.05 && uRain > 0.0 ) {
    vec2 rp = ripples( vWorldPos.xz, uTime ) * 0.22 * pud * uRain;
    Nv = normalize( Nv + ( viewMatrix * vec4( rp.x, 0.0, rp.y, 0.0 ) ).xyz );
  }
  float NdV = saturate( dot( Nv, geometryViewDir ) );
  float F = 0.02 + 0.98 * pow( 1.0 - NdV, 5.0 );
  F = mix( F, 1.0, uWetFloor * vWet );   // a palette's floor: standing water reads as a mirror even looking down
  float rough = mix( roughnessFactor * 0.32 + 0.045, 0.012, pud );
  // planar reflection (valid near the fitted plane), else the blended probe
  vec4 pc = uReflMatrix * vec4( vWorldPos, 1.0 );
  vec2 ruv = pc.xy / pc.w + ( Nv.xy - Ng.xy ) * ( 0.012 + 0.018 * ( 1.0 - pud ) );
  float planeD = abs( dot( vWorldPos - uPlaneP, uPlaneN ) );
  float edge = smoothstep( 0.0, 0.04, ruv.x ) * smoothstep( 1.0, 0.96, ruv.x ) * smoothstep( 0.0, 0.03, ruv.y ) * smoothstep( 1.0, 0.97, ruv.y );
  float valid = uReflOn * ( 1.0 - smoothstep( 0.7, 2.6, planeD ) ) * edge;
  vec3 Rv = reflect( - geometryViewDir, Nv );
  vec3 Rw = transformDirectionByInverseViewMatrix( Rv, viewMatrix );
  vec3 probe = textureCubeUV( envMap, envMapRotation * Rw, clamp( rough * 1.6, 0.0, 1.0 ) ).rgb;
  vec3 refl = probe;
  if ( valid > 0.001 ) refl = mix( probe, planarTap( ruv, rough ), valid );
  float sh = racerShadow( vWorldPos );
  outgoingLight *= ( 1.0 - 0.88 * sh );
  refl *= mix( 1.0, 1.0 - 0.6 * sh, 1.0 - valid );
  // uWetGain > 1: a thicker film than the plain Fresnel of water (the page's wet look: the lamps streak down the road)
  outgoingLight = outgoingLight * ( 1.0 - min( 1.0, F * film * uWetGain ) ) + refl * F * film * uWetGain;
  // the hull's pads and thrusters light the wet surface under it (a diffuse pool plus its glossy share)
  outgoingLight += padLight( vWorldPos ) * ( diffuseColor.rgb * 0.6 + 0.012 + 0.05 * pud ) * ( 1.0 - 0.5 * sh );
  if ( uDbg == 1 ) outgoingLight = vec3( valid, clamp( planeD / 3.0, 0.0, 1.0 ), pud ) * 0.3;
  if ( uDbg == 2 ) outgoingLight = probe * F;
  if ( uDbg == 3 ) outgoingLight = planarTap( ruv, rough ) * F;
}
`;

export function makeShared(fog) {
  return {
    uMist: { value: 0.4 },
    uLmGain: { value: 1 }, uLmGamma: { value: 1 }, uLmPivot: { value: 1 }, uLmTint: { value: new THREE.Vector3(1, 1, 1) }, uRacerEnv: { value: new THREE.Vector3(1, 1, 1) },   // a page's hand-over
    uFilm: { value: 1 }, uWetGain: { value: 1 }, uStreak: { value: 1 }, uWetFloor: { value: 0 }, uPudBias: { value: 0 },
    uPuddle: { value: null },
    uRefl: { value: null }, uReflBlur: { value: null }, uReflMatrix: { value: new THREE.Matrix4() }, uReflOn: { value: 0 },
    uPlaneP: { value: new THREE.Vector3() }, uPlaneN: { value: new THREE.Vector3(0, 1, 0) },
    uRacerP: { value: new THREE.Vector3(0, -1000, 0) }, uRacerF: { value: new THREE.Vector3(1, 0, 0) },
    uRacerR: { value: new THREE.Vector3(0, 0, 1) }, uRacerU: { value: new THREE.Vector3(0, 1, 0) }, uShadow: { value: 0.9 },
    uPadCol: { value: new THREE.Color(1.0, 0.78, 0.5) }, uPadI: { value: 0 },        // warm (the site has no blue)
    uThrCol: { value: new THREE.Color(1.0, 0.6, 0.28) }, uThrI: { value: 0 },
    uTailCol: { value: new THREE.Color(1.0, 0.16, 0.05) }, uTailI: { value: 0 },
    uTP: { value: new THREE.Vector3(0, -1000, 0) }, uTC: { value: new THREE.Vector3() }, uKP: { value: new THREE.Vector3(0, -1000, 0) }, uKC: { value: new THREE.Vector3() },
    uTime: { value: 0 }, uRain: { value: 1 }, uDbg: { value: 0 },
    uBarP: { value: new THREE.Vector3(0, -1000, 0) }, uBarQ: { value: new THREE.Vector3(0, -1000, 0) }, uBarK: { value: 0 }, uBarTint: { value: new THREE.Vector3(1, 0.54, 0.16) }, uBarDim: { value: 0.15 }, uBarR: { value: 60 },
    uLP: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -1000, 0)) }, uLC: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    fog,
  };
}

// one patch function per variant, with its own program cache key
function patchCommon(mat, S, key, extra) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uMist = S.uMist;
    sh.vertexShader = rep(sh.vertexShader, '#include <fog_vertex>', FOG_VERT, 'fog vert');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <fog_fragment>', FOG_FRAG, 'fog frag');
    sh.fragmentShader = 'uniform float uMist;\n' + sh.fragmentShader;
    extra?.(sh);
  };
  mat.customProgramCacheKey = () => 'drive:' + key;
}

function lightmapped(mat, lm, S, key, extra) {
  mat.lightMap = lm.texture;
  mat.lightMapIntensity = Math.PI;
  patchCommon(mat, S, key, (sh) => {
    sh.uniforms.lmK = { value: lm.K }; sh.uniforms.lmV0 = { value: lm.v0 };
    sh.uniforms.uLmGain = S.uLmGain; sh.uniforms.uLmGamma = S.uLmGamma; sh.uniforms.uLmPivot = S.uLmPivot; sh.uniforms.uLmTint = S.uLmTint; sh.uniforms.uBarP = S.uBarP; sh.uniforms.uBarQ = S.uBarQ; sh.uniforms.uBarR = S.uBarR;
    // the hand-over's tint (1 otherwise) on the light baked within the grid bars' reach (their own light, dimmed with them)
    sh.vertexShader = 'varying vec3 vLmW;\n' + rep(sh.vertexShader, '#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vLmW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;', 'lm world');
    if (!sh.fragmentShader.includes('uniform float lmK;')) sh.fragmentShader = 'uniform float lmK;\nuniform float lmV0;\n' + sh.fragmentShader;
    sh.fragmentShader = 'uniform float uLmGain;\nuniform float uLmGamma;\nuniform float uLmPivot;\nuniform vec3 uLmTint;\nuniform float uBarR;\nvarying vec3 vLmW;\n' + BAR_DIST + sh.fragmentShader;
    sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_maps>', LM_MAPS(), 'lightmap');
    extra?.(sh);
  });
}

// chain-link: 50 mm diamonds of 8 mm wire from UV0 (1 unit = 4 m), as baked; a mipped tile keeps coverage
// at distance and alpha-to-coverage (MSAA) dithers it without shimmer; up close the edge is sharpened by fwidth
export function chainlinkTexture() {
  const N = 64, data = new Uint8Array(N * N * 4), SS = 4;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let cov = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const u = (x + (sx + 0.5) / SS) / N, v = (y + (sy + 0.5) / SS) / N;
      const wire = (a) => { const f = a - Math.floor(a); return Math.abs(f - 0.5) < 0.08; };
      cov += wire(u + v) || wire(u - v) ? 1 : 0;
    }
    const i = (y * N + x) * 4; data[i] = data[i + 1] = data[i + 2] = 255; data[i + 3] = Math.round(255 * cov / (SS * SS));
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// tiling value-noise fBm for the puddle field (R: broad, G: patches); seeded, no Math.random
export function puddleTexture() {
  const N = 256, out = new Uint8Array(N * N * 4);
  const hash = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const noise = (x, y, P, s) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const g = (a, b) => hash(((a % P) + P) % P, ((b % P) + P) % P, s);
    return (g(xi, yi) * (1 - u) + g(xi + 1, yi) * u) * (1 - v) + (g(xi, yi + 1) * (1 - u) + g(xi + 1, yi + 1) * u) * v;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let a = 0, b = 0, amp = 0.5, P = 4;
    for (let o = 0; o < 5; o++) { a += amp * noise(x / N * P, y / N * P, P, 7 + o); b += amp * noise(x / N * P * 2, y / N * P * 2, P * 2, 31 + o); amp *= 0.5; P *= 2; }
    const i = (y * N + x) * 4; out[i] = Math.round(a / 0.97 * 255); out[i + 1] = Math.round(b / 0.97 * 255); out[i + 2] = 0; out[i + 3] = 255;
  }
  const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// the white bars (gantries over the grid, the garages): a page's hand-over dims and warms those near the racer and along
// the straight ahead of it (within uBarR of the stretch uBarP..uBarQ), and the light they put in the bake there
const BAR_SLOTS = new Set(['light_white']);

export function buildTrackMaterials(gltf, A, S, env, { msaa = true, palette = null } = {}) {
  const look = Object.fromEntries(A.world.materials.map((m) => [m.name, m]));
  const strengths = A.light.emissive_strengths;
  const texSlots = A.texInfo?.slots ?? TEX_SLOTS;
  // one texture per (set, map, repeat): clones share the image and its upload, only the UV transform differs
  const texCache = new Map();
  const texOf = (set, k, rep) => {
    const key = `${set}:${k}:${rep}`;
    if (!texCache.has(key)) { const t = A.tex[set][k].clone(); t.repeat.set(rep, rep); texCache.set(key, t); }
    return texCache.get(key);
  };
  const cache = new Map();
  const chain = chainlinkTexture();
  const made = [];
  const get = (name, atlas) => {
    const key = name + '@' + atlas;
    if (cache.has(key)) return cache.get(key);
    const L = look[name] || { base_colour: [0.5, 0.5, 0.5], metallic: 0, roughness: 0.5 };
    let m;
    if (name in strengths) {
      // emission only, at the stated strength (radiance in the lightmap units)
      const c = L.emissive ? L.emissive.colour : L.base_colour, pc = palette?.track?.[name];   // a page palette replaces colour x strength
      m = new THREE.MeshBasicMaterial({ color: pc ? new THREE.Color(pc[0], pc[1], pc[2]) : new THREE.Color(c[0], c[1], c[2]).multiplyScalar(strengths[name]), side: THREE.DoubleSide });
      // a palette's lift by camera height (palette.high[slot]): thin lights seen from far above cover a fraction of a pixel,
      // so from the aerial the barrier strips are brought up until the lap reads as a line of light; 0 at road level
      const high = palette?.high?.[name] ?? 0;
      const bar = BAR_SLOTS.has(name);
      patchCommon(m, S, bar ? 'emit:bar' : 'emit:track', (sh) => {
        sh.uniforms.uHigh = { value: high };
        sh.fragmentShader = 'uniform float uHigh;\n' + rep(sh.fragmentShader, '#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= 1.0 + uHigh * smoothstep( 40.0, 320.0, cameraPosition.y );', 'emit high');
        if (bar) {   // the bars near uBarP at uBarDim and the uBarTint colour, by uBarK (0: as baked)
          for (const k of ['uBarP', 'uBarQ', 'uBarK', 'uBarTint', 'uBarDim', 'uBarR']) sh.uniforms[k] = S[k];
          sh.vertexShader = 'varying vec3 vBarW;\n' + rep(sh.vertexShader, '#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vBarW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;', 'bar world');
          sh.fragmentShader = 'varying vec3 vBarW;\nuniform float uBarK; uniform vec3 uBarTint; uniform float uBarDim; uniform float uBarR;\n' + BAR_DIST + rep(sh.fragmentShader, '#include <color_fragment>', '#include <color_fragment>\n  if ( uBarK > 0.0 ) diffuseColor.rgb *= mix( vec3( 1.0 ), uBarTint * uBarDim, uBarK * ( 1.0 - smoothstep( uBarR - 5.0, uBarR + 5.0, barDist( vBarW ) ) ) );', 'bar dim');
        }
      });
    } else {
      m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(...L.base_colour), metalness: L.metallic, roughness: L.roughness, side: TWO_SIDED.has(name) ? THREE.DoubleSide : THREE.FrontSide,
        envMap: env, envMapIntensity: 1,
      });
      const ts = texSlots[name], set = ts && A.tex[ts.set] ? ts.set : null;
      if (set) {
        const rep = ts.repeat ?? 1.5;
        m.map = texOf(set, 'albedo', rep); m.roughnessMap = texOf(set, 'roughness', rep); m.normalMap = texOf(set, 'normal', rep);
        m.color.setRGB(...(ts.tint ?? [1, 1, 1])); m.roughness = 1;
        if (ts.normalScale) m.normalScale.set(ts.normalScale, ts.normalScale);
      }
      const lm = atlas >= 0 && name !== 'water' ? A.lightmaps[atlas] : null;
      const film = FILM[name];
      if (film !== undefined) m.envMapIntensity = 0; // the film is the road's only specular (as the proofs)
      const extra = (sh) => {
        if (film !== undefined) {
          sh.uniforms.uFilm = { value: film };
          for (const k of ['uPuddle', 'uRefl', 'uReflBlur', 'uReflMatrix', 'uReflOn', 'uPlaneP', 'uPlaneN', 'uRacerP', 'uRacerF', 'uRacerR', 'uRacerU', 'uShadow', 'uPadCol', 'uPadI', 'uThrCol', 'uThrI', 'uTailCol', 'uTailI', 'uTime', 'uRain', 'uDbg', 'uWetGain', 'uStreak', 'uWetFloor', 'uPudBias']) sh.uniforms[k] = S[k];
          sh.vertexShader = 'attribute float wet;\nvarying vec3 vWorldPos;\nvarying float vWet;\n' + rep(sh.vertexShader, '#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n  vWet = wet;', 'film vert');
          sh.fragmentShader = rep(sh.fragmentShader, 'uniform float lmK;\nuniform float lmV0;\n', FILM_PARS, 'film pars');
          sh.fragmentShader = rep(sh.fragmentShader, '#include <opaque_fragment>', FILM_APPLY + '\n#include <opaque_fragment>', 'film apply');
          if (set === 'road') sh.fragmentShader = rep(sh.fragmentShader, '#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= 0.8;', 'road albedo');
        }
        if (name === 'fence') {
          sh.uniforms.uChain = { value: chain };
          sh.fragmentShader = 'uniform sampler2D uChain;\n' + rep(sh.fragmentShader, '#include <alphamap_fragment>', `
  {
    vec2 cu = vUv * ${(4.0 / 0.05 / Math.SQRT2).toFixed(5)};
    float a = texture2D( uChain, cu ).a;
    vec2 tx = fwidth( cu ) * 64.0;
    float mip = log2( max( max( tx.x, tx.y ), 1e-4 ) );
    float sharp = clamp( ( a - 0.5 ) / max( fwidth( a ), 1e-4 ) + 0.5, 0.0, 1.0 );
    diffuseColor.a = mix( sharp, a, smoothstep( 0.5, 2.0, mip ) );
    #ifndef ALPHA_TO_COVERAGE
      // no MSAA (q=low): an ordered 4x4 dither keeps the mesh's coverage at distance instead of dropping it
      ivec2 bq = ivec2( gl_FragCoord.xy ) & 3;
      int bi = bq.x + bq.y * 4;
      float bayer = ( float( bi == 0 ? 0 : bi == 1 ? 8 : bi == 2 ? 2 : bi == 3 ? 10 : bi == 4 ? 12 : bi == 5 ? 4 : bi == 6 ? 14 : bi == 7 ? 6 : bi == 8 ? 3 : bi == 9 ? 11 : bi == 10 ? 1 : bi == 11 ? 9 : bi == 12 ? 15 : bi == 13 ? 7 : bi == 14 ? 13 : 5 ) + 0.5 ) / 16.0;
      if ( diffuseColor.a < bayer ) discard;
    #endif
  }`, 'chainlink');
          sh.vertexShader = rep(sh.vertexShader, '#include <uv_pars_vertex>', '#include <uv_pars_vertex>\n#ifndef USE_UV\nvarying vec2 vUv;\n#endif', 'uv vary');
          sh.vertexShader = rep(sh.vertexShader, '#include <uv_vertex>', '#include <uv_vertex>\n#ifndef USE_UV\nvUv = uv;\n#endif', 'uv set');
          sh.fragmentShader = rep(sh.fragmentShader, '#include <uv_pars_fragment>', '#include <uv_pars_fragment>\n#ifndef USE_UV\nvarying vec2 vUv;\n#endif', 'uv frag');
        }
      };
      if (lm) lightmapped(m, lm, S, `std:${name}:${atlas >= 0 ? 'lm' : 'nolm'}`, extra);
      else patchCommon(m, S, `std:${name}:nolm`, (sh) => { if (film !== undefined) throw new Error('film without lightmap'); extra(sh); });
      if (name === 'fence') { m.alphaToCoverage = msaa; m.transparent = false; }
    }
    m.name = key;
    cache.set(key, m); made.push(m);
    return m;
  };
  return { get, materials: made, cache, chain };
}

// the nearest track fixtures light the hull directly (they are in the lightmaps for the track, but the racer moves):
// four point/spot lights through three.js's own physical BRDF (RE_Direct), so highlights slide over the clear coat
const RACER_LIGHTS = `
{
  for ( int k = 0; k < 4; k++ ) {
    vec3 Lv = ( viewMatrix * vec4( uLP[ k ], 1.0 ) ).xyz - geometryPosition;
    float d2 = dot( Lv, Lv );
    IncidentLight il;
    il.direction = Lv * inversesqrt( d2 );
    il.color = uLC[ k ] / ( d2 + 4.0 );
    il.visible = true;
    RE_Direct( il, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
  // the thrusters' glow on the bodywork and the contact's light on the hull's side (close lights: a tight falloff)
  for ( int k = 0; k < 2; k++ ) {
    vec3 Lv = ( viewMatrix * vec4( k == 0 ? uTP : uKP, 1.0 ) ).xyz - geometryPosition;
    float d2 = dot( Lv, Lv );
    IncidentLight il;
    il.direction = Lv * inversesqrt( d2 );
    il.color = ( k == 0 ? uTC : uKC ) / ( d2 + 0.6 );
    il.visible = true;
    RE_Direct( il, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
}`;

export function buildRacerMaterial(src, S, env, palette = null) {
  const name = src.name;
  if (name in RACER_EMIT) {
    const pc = palette?.racer?.[name];
    const c = pc ? new THREE.Color(pc[0], pc[1], pc[2]) : src.emissive.clone().multiplyScalar(RACER_EMIT[name]);
    const m = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide });
    m.userData.base = c.clone();
    patchCommon(m, S, 'emit');
    m.name = 'racer:' + name;
    return m;
  }
  const coat = RACER_COAT[name];
  const P = {
    color: palette?.racerColor?.[name] ? new THREE.Color(...palette.racerColor[name]) : src.color.clone(), metalness: src.metalness, roughness: src.roughness, side: THREE.DoubleSide, envMap: env, envMapIntensity: 1,
    vertexColors: true,
  };
  let m;
  if (coat) m = new THREE.MeshPhysicalMaterial({ ...P, clearcoat: coat[0], clearcoatRoughness: coat[1] });
  else if (name === 'glass_canopy') m = new THREE.MeshPhysicalMaterial({ ...P, transparent: true, opacity: 0.8, depthWrite: false, roughness: 0.03 });
  else if (name === 'glass_light') m = new THREE.MeshPhysicalMaterial({ ...P, transparent: true, opacity: 0.35, depthWrite: false });
  else m = new THREE.MeshStandardMaterial(P);
  patchCommon(m, S, 'racer:' + (coat ? 'coat' : m.type), (sh) => {
    sh.uniforms.uLP = S.uLP; sh.uniforms.uLC = S.uLC; sh.uniforms.uTP = S.uTP; sh.uniforms.uTC = S.uTC; sh.uniforms.uKP = S.uKP; sh.uniforms.uKC = S.uKC; sh.uniforms.uRacerEnv = S.uRacerEnv;
    sh.fragmentShader = 'uniform vec3 uLP[ 4 ];\nuniform vec3 uLC[ 4 ];\nuniform vec3 uTP; uniform vec3 uTC; uniform vec3 uKP; uniform vec3 uKC; uniform vec3 uRacerEnv;\n' + rep(sh.fragmentShader, '#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + RACER_LIGHTS, 'racer lights');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', '', 'no vcol albedo');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <aomap_fragment>', RACER_AO, 'racer ao');
  });
  m.name = 'racer:' + name;
  return m;
}
