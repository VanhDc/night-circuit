// The ground (r13b): the light the page stands in after the camera journey, so no section sits on flat black. One more
// program in the light canvas's own WebGL2 context (src/light/relight.js), never a context of its own; written for this
// page (studied for the ideas, no code taken: webgl-noise and glsl-film-grain, MIT; Paper Shaders' god rays, Apache-2.0;
// gamesite/CREDITS.md). In display light over the ink:
//   haze     the air of a wet harbour at night: sodium low and warm, the harbour high and cold, two slow soft fields
//   pools    a few lamps far off behind the haze, breathing very slowly
//   streaks  the wet floor's reflections of those lamps: long, soft, broken by ripples
//   shafts   faint light falling from above the frame
//   grain    the renders' own grain, so the live ground and the pictures read as one
// and two lights of the page's own:
//   from     the picture before (tFrom: its bottom rows, a strip): the ground starts at that colour under the picture's
//            edge (edge: where it is on screen) and spreads down as the picture's light on a wet floor, then lets go
//   route    a soft map of what a section draws in light (tRoute: r the line, g its near glow, b its wide glow; the
//            harbour lap's ribbon, src/lap.js): it lights the haze round it and lays a wet streak under it
const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform vec2 res;
uniform float T, drift;
uniform vec3 warm, cold, ink, routeCol;
uniform float haze, pools, streak, shaft, grain, route, castK;
uniform sampler2D tRoute, tFrom;
uniform vec2 edge;   // x: the picture's lower edge in uv (y up; 0 = gone below, 1 = at the top), y: its strength
// an integer hash: the two lattice coordinates folded together, then mixed as in Chris Wellons' lowbias32 (public domain)
float hu(uvec2 v){ uint h = v.x * 0x9E3779B9u ^ (v.y + 0x7F4A7C15u) * 0x85EBCA6Bu; h ^= h >> 16u; h *= 0x7FEB352Du; h ^= h >> 15u; h *= 0x846CA68Bu; h ^= h >> 16u; return float(h) / 4294967295.0; }
float h21(vec2 p){ return hu(uvec2(ivec2(floor(p)))); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 w = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), w.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), w.x), w.y);
}
float fbm3(vec2 p){ float s = 0.0, a = 0.55; for (int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.07 + vec2(11.3, 7.9); a *= 0.45; } return s / 0.9; }
float gauss(float x, float w){ return exp(-(x * x) / (w * w)); }
// the far lamps behind the haze (x, height above the floor line, size, warmth)
// (x, height over the floor line, strength, warmth: 1 sodium, 0 the harbour's cold white); kept clear of the words' zone at the lower left
const vec4 LAMP[6] = vec4[6](vec4(0.38, 0.004, 0.7, 1.0), vec4(0.47, 0.012, 0.45, 0.2), vec4(0.61, 0.006, 0.8, 1.0), vec4(0.74, 0.016, 0.5, 0.9), vec4(0.86, 0.008, 0.65, 0.15), vec4(0.965, 0.01, 0.75, 1.0));
void main(){
  float ar = res.x / res.y;
  vec2 q = vec2(uv.x * ar, uv.y);
  float horizon = 0.30;   // the floor line: the wet floor below, the air above
  // haze: a soft warm field low, a cold one high, slowly drifting (the scroll moves it a little too)
  float nw = fbm3(q * 0.9 + vec2(T * 0.010, drift * 0.5));
  float nc = fbm3(q * 1.3 + vec2(-T * 0.008, drift * 0.35 + 4.7));
  float lowW = smoothstep(1.05, 0.0, uv.y);
  float highC = smoothstep(0.15, 1.0, uv.y);
  vec3 c = ink;
  c += warm * haze * lowW * lowW * (0.55 + 0.75 * nw);
  c += cold * haze * highC * (0.45 + 0.8 * nc);
  // far lamps on the floor line (the harbour's lights across the wet ground): small soft points with a halo in the haze
  // (pools), and their reflections (streaks): thin, long, broken into bands by the ripples, swaying a little
  vec3 lampC = vec3(0.0), reflC = vec3(0.0);
  for (int i = 0; i < 6; i++){
    vec4 L = LAMP[i];
    float fi = float(i);
    float br = 0.8 + 0.2 * sin(T * (0.13 + 0.04 * fi) + fi * 1.7);
    vec3 col = mix(vec3(0.55, 0.75, 1.0), vec3(1.0, 0.62, 0.24), L.w);
    vec2 d = vec2((uv.x - L.x) * ar, uv.y - (horizon + L.y));
    float r2 = dot(d, d);
    lampC += col * br * L.z * (exp(-r2 / 0.000018) + 0.22 * exp(-r2 / 0.0011) + 0.06 * exp(-r2 / 0.012));
    float fy = horizon + L.y - uv.y;   // distance below the lamp
    if (fy > 0.0){
      float sway = 0.0007 * sin(uv.y * 38.0 + T * 0.8 + fi * 2.0) + 0.0009 * (vnoise(vec2(uv.y * 140.0, T * 0.9 + fi * 9.0)) - 0.5);
      float dx = (uv.x - L.x + sway) * ar;
      float core = gauss(dx, 0.0013 + 0.0035 * fy) + 0.3 * gauss(dx, 0.006 + 0.014 * fy);
      float bands = smoothstep(0.36, 0.68, vnoise(vec2(fi * 7.3, fy * 150.0 - T * 0.35 + drift * 8.0))) * smoothstep(0.2, 0.5, vnoise(vec2(fi * 3.1 + 40.0, fy * 31.0 - T * 0.12)));   // (the lamps' reflections drift down the wet ground; r13f's still bands undone 2026-11-29)
      reflC += col * br * L.z * core * (0.12 + 0.88 * bands) * exp(-fy * 2.6) * smoothstep(0.0, 0.015, fy);
    }
  }
  c += lampC * pools + reflC * streak;
  // shafts: two broad wedges of light slanting down from openings above the frame, faint in the haze
  float sh = 0.0;
  for (int i = 0; i < 2; i++){
    float fi = float(i);
    vec2 src = vec2(0.18 + 0.42 * fi, 1.35);
    vec2 dv = vec2((uv.x - src.x) * ar, src.y - uv.y);
    float ang = atan(dv.x, dv.y) - (0.32 - 0.12 * fi);
    float beam = gauss(ang, 0.10) * smoothstep(-0.2, 1.0, uv.y) * (0.6 + 0.4 * fbm3(vec2(ang * 5.0, T * 0.03 + fi * 3.0)));
    sh += beam;
  }
  c += mix(vec3(0.45, 0.55, 0.75), vec3(1.0, 0.74, 0.45), 0.35) * shaft * sh * (0.55 + 0.45 * nc);
  // the picture before: its bottom rows go on under its edge as its light on the wet ground, then let go
  if (edge.y > 0.0){
    float below = edge.x - uv.y;   // how far under the picture's edge (uv)
    if (below > -0.25){   // (and under the picture's faded edge, css/journey.css)
      float rip = 0.004 * (vnoise(vec2(uv.y * 40.0, T * 0.4)) - 0.5);
      vec3 pc = textureLod(tFrom, vec2(uv.x + rip, 0.5), 0.0).rgb;
      vec3 pw = textureLod(tFrom, vec2(uv.x, 0.5), 3.0).rgb;   // (wider: the floor takes the picture's light softly)
      float fall = exp(-max(below, 0.0) * 4.2);
      float sharp = exp(-max(below, 0.0) * 30.0);
      c = mix(c, c + mix(pw, pc, sharp) * 0.45, edge.y * fall);   // (r15: 0.7 -> 0.45, the picture on the wet ground dimmer than the picture)
    }
  }
  // the page's own light: the ribbon's glow in the haze, and its streak on the wet ground under it
  if (route > 0.0){
    vec3 m = textureLod(tRoute, uv, 0.0).rgb;
    float wideMore = textureLod(tRoute, uv, 2.5).b;
    float under = 0.0, w = 1.0, wsum = 0.0;
    for (int i = 1; i <= 12; i++){
      float fi = float(i);
      float rip = 0.003 * (vnoise(vec2(uv.y * 46.0 + fi, T * 0.6)) - 0.5) + 0.0015 * sin(uv.y * 160.0 + T * 1.8);
      under += textureLod(tRoute, uv + vec2(rip, fi * 0.011), 1.0).g * w; wsum += w; w *= 0.84;
    }
    under /= wsum;
    float glow = 0.35 * m.g + 0.9 * m.b + 1.6 * wideMore;
    c += routeCol * route * (glow * (0.75 + 0.5 * nw) + 1.1 * under * (0.6 + 0.4 * nw));
    c = mix(c, c * (1.0 + 0.9 * routeCol), castK * clamp(wideMore * 4.0, 0.0, 1.0));
  }
  // grain (signed, a little stronger in the light, as film)
  float g = hu(uvec2(gl_FragCoord.xy) + uvec2(uint(T * 24.0) * 7919u, uint(T * 24.0) * 104729u)) - 0.5;   // (a new grain 24 times a second, as film)
  c += g * grain * (0.5 + 1.2 * dot(c, vec3(0.3, 0.5, 0.2)));
  o = vec4(max(c, vec3(0.0)), 1.0);
}`;

// gl: the light canvas's WebGL2 context; returns draw(params), the route map's canvas (the caller draws into it) and
// from(img): the picture before
export function createGround(gl) {
  // (compiled off the main thread where the browser can, KHR_parallel_shader_compile: on Windows the first link took
  // 2.8 s on the main thread, a freeze at the race start; the page starts it early and draws once it is done)
  const par = gl.getExtension('KHR_parallel_shader_compile');
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
  gl.attachShader(prog, vs); gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog);
  let linked = false;
  const ready = (wait = false) => {
    if (linked) return true;
    if (par && !wait && !gl.getProgramParameter(prog, par.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(prog));
    linked = true; return true;
  };
  const U = {}; const u = (n) => (U[n] ??= gl.getUniformLocation(prog, n));
  const UNIT = 20, FROM = 21;   // (relight uses 0 to 16)
  const tex = (unit) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t;
  };
  const routeTex = tex(UNIT), fromTex = tex(FROM);
  const map = document.createElement('canvas'); map.width = 512; map.height = 288;
  const m2 = map.getContext('2d');
  let mapKey = '', uploaded = false, fromOk = false;
  const put = (unit, t, src) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  };
  return {
    map, m2, ready,
    // the route map changed (key: what was drawn): upload it with its mips
    upload(key) { if (key === mapKey) return; mapKey = key; put(UNIT, routeTex, map); uploaded = true; },
    // the picture before: its bottom rows, averaged down each column into a strip (64 wide)
    from(img) {
      try {
        const c = document.createElement('canvas'); c.width = 64; c.height = 1;
        const x = c.getContext('2d');
        const h = img.naturalHeight, w = img.naturalWidth;
        x.drawImage(img, 0, Math.round(h * 0.9), w, Math.round(h * 0.1), 0, 0, 64, 1);
        put(FROM, fromTex, c); fromOk = true;
      } catch { fromOk = false; }
    },
    draw(P) {
      const cv = gl.canvas;
      gl.useProgram(prog);
      gl.viewport(0, 0, cv.width, cv.height);
      gl.activeTexture(gl.TEXTURE0 + UNIT); gl.bindTexture(gl.TEXTURE_2D, routeTex);
      gl.activeTexture(gl.TEXTURE0 + FROM); gl.bindTexture(gl.TEXTURE_2D, fromTex);
      gl.uniform1i(u('tRoute'), UNIT); gl.uniform1i(u('tFrom'), FROM);
      gl.uniform2f(u('res'), cv.width, cv.height);
      gl.uniform1f(u('T'), P.T); gl.uniform1f(u('drift'), P.drift ?? 0);
      gl.uniform3fv(u('warm'), P.warm); gl.uniform3fv(u('cold'), P.cold); gl.uniform3fv(u('ink'), P.ink); gl.uniform3fv(u('routeCol'), P.routeCol ?? [1, 0.6, 0.2]);
      gl.uniform1f(u('haze'), P.haze); gl.uniform1f(u('pools'), P.pools ?? 0); gl.uniform1f(u('streak'), P.streak); gl.uniform1f(u('shaft'), P.shaft); gl.uniform1f(u('grain'), P.grain);
      gl.uniform1f(u('route'), uploaded ? P.route ?? 0 : 0); gl.uniform1f(u('castK'), P.cast ?? 0);
      gl.uniform2f(u('edge'), P.edge ?? 0, fromOk ? P.fromK ?? 0 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
