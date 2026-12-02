// r09t: the thrusters' blast at landing T. Over the landing's resting picture (the render with the garage lit, J3's
// last frame) one WebGL2 canvas draws the render's own blast and the section's words in the same pass:
//   the plume: a 1.6 s loop of the plume alone (rendered as its own pass in the hangar, public/landings/T/plume.*.mp4),
//   its light on the bell and the floor (light.webp: the render with the plume's lights less the render without them),
//   the hot air: a refraction of the picture, the light and the words that flows out along the plume through a soft
//   mask (haze.webp, from the plume's own mean light), falling off with distance from it,
//   the words: drawn from the page's own layout (each word where the page sets it, the page's fonts), crisp away from the
//   plume; near it they shimmer, drift a little downstream, warm from white toward amber with a glow and split their
//   colours a hair.
// The DOM words stay in the page (read, selected, measured by the gates) and are made transparent only while the canvas
// draws them; without WebGL2 (or with gltype=0) they are the page's words as everywhere else. Reduced motion: no loop,
// no shimmer, the blast held and the words' warm glow still.
// Spool with scroll (r12a): the level is a function of where the visitor is in the landing's stretch, 0 at both of its
// ends: it lights as the camera lands, idles, rises to the full blast, and in the stretch's last part spools down (the
// plume shortens back into the nozzle and fades, its light leaves the floor, the hot air settles) to 0 before the camera
// moves on; scrolling back spools it up again. Time only smooths a rise; a fall follows the scroll exactly, so a fast
// scroll can never carry the jet past the stretch's end. At level 0 the canvas is the picture under it, and only then is
// it taken away.
// Switches: blast=0..1 (hold the level) gltype=0 haze=0
// Ideas only, no code taken: the heat-distortion and type-warping effects shown by Codrops (HeatDistortionEffect) and
// Blotter; the shaders here are our own (CREDITS.md).
import { clamp, mix } from '../motion.js';
import { picBox } from '../journey/framing.js';
import { ver } from '../media.js';

const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const DIR = 'landings/T/';
// the blast's layout (written beside this file with the blast's pictures): bundled, so a page without the blast's
// layers asks for nothing
const META = Object.values(import.meta.glob('./blast.json', { eager: true, import: 'default' }))[0] ?? null;

const VS = `#version 300 es
in vec2 p;
void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D tPlate, tLight, tPlume, tHaze, tType, tCurve;
// the light and the jet are scene-linear (src/light/blast.json space 'scene-linear'):
// the plate goes back through the curve fitted to the landing (tCurve: row 0 display -> scene-linear, row 1 log2
// scene-linear -> display), the layers are added there, and the difference they make through the curve is added to the
// plate (with nothing added the plate is itself exactly)
uniform float linOn, lightA, lightL;
// r12b: the jet takes the light: the hall's own light dims by this share as the jet runs (the jet-dark state of the
// film's shot at this camera: everything but the jet's light goes out); the jet's light and the plume add on top
uniform float dark;
uniform vec2 curveLog;
// one curve on luminance with the hue kept (the render's tone mapping is not per channel: a curve per channel turned
// the bell's light green): display = scene x g(Y) / Y
float lumv(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float yInv(float y){ return texture(tCurve, vec2(clamp(y, 0.0, 1.0) * (511.0 / 512.0) + 0.5 / 512.0, 0.25)).r; }
float yFwd(float s){ return texture(tCurve, vec2(clamp((log2(max(s, 1e-9)) - curveLog.x) / (curveLog.y - curveLog.x), 0.0, 1.0) * (511.0 / 512.0) + 0.5 / 512.0, 0.75)).r; }
vec3 cInv(vec3 d){ float y = lumv(d); return d * (yInv(y) / max(y, 1e-6)); }
// (r12c: for the dimmed hall, the same with the curve's top end held at 0.85: the clipped whites (the light's streak on
// the floor) come down to a plain grey instead of from the curve's steep top)
vec3 cInvC(vec3 d){ float y = lumv(d); return d * (yInv(min(y, 0.85)) / max(y, 1e-6)); }
vec3 cFwd(vec3 s){ float y = lumv(s); return s * (yFwd(y) / max(y, 1e-9)); }
uniform vec2 vp;                 // the canvas in device px
uniform vec4 box;                // the picture's cover box in device px (x, y from the top left, w, h)
uniform float dpr, T, level, lightW, plumeW, hazeW, plumeLen, typeOn, still, grade, plumeOn;
// r17 merge: the stack's floor grade at T (css/journey.css .stack.fl-t::before, a multiply of this amount), drawn into
// the plate (in the picture's uv, as the CSS layer sits on the picture's box) so the canvas at level 0 is the graded stack under it; the jet's light, the plume and the words are not graded
uniform float floorK;
vec3 floorT(vec2 uv){
  float d = length(vec2((uv.x - 0.9) / 0.78, (uv.y - 0.18) / 0.9));
  float m = d <= 0.22 ? 255.0 : d <= 0.52 ? mix(255.0, 190.0, (d - 0.22) / 0.3) : d <= 0.8 ? mix(190.0, 136.0, (d - 0.52) / 0.28) : d <= 1.0 ? mix(136.0, 116.0, (d - 0.8) / 0.2) : 116.0;
  return vec3(m / 255.0);
}
uniform vec2 nozzle, flow;       // the plume's origin and direction on screen (picture uv, y down)
uniform vec4 crop;               // the plume loop's box in the picture (uv: x0, y0, x1, y1)
uniform float lightScale, plumeScale, coreK, lightLod;
// the section's scrim (css/layout.css, the layout's .sec__pic::after), drawn here under the words: side (0 left 1 right
// 2 top 3 bottom), three stops (alpha, position 0..1 from that side)
uniform vec4 scrim; uniform vec3 scrimA; uniform vec3 scrimP;
// the words: up to two blocks (the headline, the line), each its box on screen (device px, padded), its box in the
// atlas (uv), its opacity and colour
uniform vec4 eScr[2], eAtl[2], eCol[2];
uniform float eN;
// the words' reaction (blast.json 'type': shimmer px, split px, drift px, gain on the heat), from the jet's distance
uniform vec4 typeK;
uniform vec2 typeR;   // (the hot air's range over which the words go from crisp to fully stirred; 0,0: the old gain)
vec3 toLin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h12(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
// the hot air's offset at a point of the picture (uv): two noise fields stretched along the plume and carried out along
// it, in picture px at 1080 (x, y)
vec2 heat(vec2 pu, float tt){
  vec2 q = vec2(pu.x * box.z / box.w, pu.y) * 1080.0;
  vec2 fl = normalize(vec2(flow.x * box.z / box.w, flow.y)), pe = vec2(-fl.y, fl.x);
  float a = dot(q, fl), b = dot(q, pe);
  vec2 s1 = vec2(a * 0.010 - tt * 2.6, b * 0.026), s2 = vec2(a * 0.021 - tt * 4.1 + 17.0, b * 0.05 + 5.0);
  float n1 = vn(s1) + 0.5 * vn(s2), n2 = vn(s1 + vec2(31.7, 9.2)) + 0.5 * vn(s2 + vec2(7.3, 41.1));
  vec2 d = vec2(n1, n2) / 1.5 - 0.5;
  return (fl * d.x * 0.6 + pe * d.y) * 2.0;
}
float scrimAt(vec2 px){
  float f = scrim.x < 0.5 ? px.x / vp.x : scrim.x < 1.5 ? 1.0 - px.x / vp.x : scrim.x < 2.5 ? px.y / vp.y : 1.0 - px.y / vp.y;
  if (f <= scrimP.x) return scrimA.x;
  if (f <= scrimP.y) return mix(scrimA.x, scrimA.y, (f - scrimP.x) / max(1e-4, scrimP.y - scrimP.x));
  if (f <= scrimP.z) return mix(scrimA.y, scrimA.z, (f - scrimP.y) / max(1e-4, scrimP.z - scrimP.y));
  return scrimA.z;
}
float typeA(int e, vec2 at, float lod){ return textureLod(tType, at, lod).a; }
void main(){
  vec2 px = vec2(gl_FragCoord.x, vp.y - gl_FragCoord.y);           // device px from the top left
  vec2 pu = (px - box.xy) / box.zw;                                  // the picture's uv
  float hz = texture(tHaze, pu).r;                                   // how much hot air lies here (0..1)
  float tt = still > 0.5 ? 0.0 : T;
  // (only where there is hot air: the noise is the costliest part, and most of the frame has none)
  vec2 d = still > 0.5 || hz * level < 0.004 ? vec2(0.0) : heat(pu, tt) * pow(hz, 0.7) * hazeW * level;   // picture px at 1080
  vec2 du = d / 1080.0 * vec2(box.w / box.z, 1.0);
  vec2 pd = pu + du;
  vec3 plate = toLin(texture(tPlate, pd).rgb);
  if (floorK > 0.0) plate *= toLin(mix(vec3(1.0), clamp(floorT(pu), 0.0, 1.0), floorK));
  // (r12c: away from the nozzle the jet's light is a soft fall-off, but the two renders it is the difference of leave
  // their noise in it, which showed as coloured blotches on the pale floor once the hall dimmed: there it is read from a
  // coarse level of the light, near the nozzle (the bell, the plume's own light) as it is)
  float far = smoothstep(0.1, 0.24, length((pu - nozzle) * vec2(box.z / box.w, 1.0)));
  // (r17: how coarse a level, blast.json lightLod: at 5 the jet's light on the upper pod showed as a blurred block)
  vec3 lt = mix(texture(tLight, pd).rgb, textureLod(tLight, pd, lightLod).rgb, far);
  vec3 add = linOn > 0.5 ? lightA * (exp2(lt * lightL) - 1.0) * lightW : toLin(lt) * lightScale * lightW;
  // r17: away from the jet its light goes amber at the same luminance: through the curve the lamps' orange clipped red
  // first and the spill turned the far concrete salmon-pink
  add = mix(add, vec3(1.0, 0.74, 0.46) * (lumv(add) / 0.7751), far * 0.75);
  // r16: the jet's light on the floor lets go near the words (their boxes, device px): the longer flame's light reached the
  // concrete under the headline and lifted it from a median of 71 to 115 of 255 (the plume itself is untouched)
  if (typeOn > 0.5) {
    float zk = 1.0;
    for (int e = 0; e < 2; e++) {
      if (float(e) >= eN) break;
      vec2 q = max(max(eScr[e].xy - px, px - (eScr[e].xy + eScr[e].zw)), 0.0);
      zk = min(zk, smoothstep(0.0, 180.0 * dpr, length(q)));
    }
    add *= mix(0.3, 1.0, zk);
  }
  if (plumeOn > 0.5) {
    // the plume, shorter toward its nozzle at idle; the hot air ripples it a little too
    vec2 pp = nozzle + (pu + du * 0.5 - nozzle) / plumeLen;
    vec2 cu = (pp - crop.xy) / (crop.zw - crop.xy);
    // (less a hair: the encoder's noise over the loop's black)
    if (all(greaterThan(cu, vec2(0.0))) && all(lessThan(cu, vec2(1.0)))) {
      vec3 pl = toLin(max(texture(tPlume, cu).rgb - 1.5 / 255.0, 0.0));
      // r12d: a continuous core: the loop smeared along the jet's axis (nine taps over about a diamond's spacing) and added
      // under it, so at page scale the shock diamonds read as one stream with its knots, not as separate discs
      if (coreK > 0.0) {
        vec2 fa = normalize(flow) / (crop.zw - crop.xy) * 0.009;
        vec3 st = vec3(0.0);
        for (int i = -4; i <= 4; i++) st += toLin(max(texture(tPlume, cu + fa * float(i)).rgb - 1.5 / 255.0, 0.0));
        pl += st / 9.0 * coreK;
      }
      add += pl * plumeScale * plumeW;
    }
  }
  vec3 c;
  if (linOn > 0.5) {
    // (through the curve only where the layers add something: the plate is itself elsewhere)
    c = plate;
    if (max(add.r, max(add.g, add.b)) > 1e-4 || dark > 1e-4) {
      // the jet added to the plate as it is (with nothing added the plate is itself exactly)
      vec3 s0 = cInv(plate); c = max(plate + cFwd(s0 + add) - cFwd(s0), 0.0);
      // r12c: the dimmed hall, drawn anew from the plate made neutral near white (the still's compression hides colour
      // noise in its clipped whites that showed as coloured speckles once dimmed), taking over within the first 8 % of the
      // dimming, so no step
      if (dark > 1e-4) {
        float yd = lumv(plate);
        vec3 pn = mix(plate, vec3(yd), smoothstep(0.6, 0.95, yd));
        c = mix(c, cFwd(cInvC(pn) * (1.0 - dark) + add), smoothstep(0.0, 0.08, dark));
      }
      c = min(c, vec3(1.0)) + vec3(max(max(c.r, max(c.g, c.b)) - 1.0, 0.0) * 0.35);
    }
  }   // (what passes white spills a little into all three: the film's white)
  else {
    c = plate + add;
    // a soft shoulder above the render's white (the plume and its light add to it)
    c = mix(c, 0.82 + 0.18 * (1.0 - exp(-(c - 0.82) / 0.18)), step(0.82, c));
  }
  vec3 s = toSrgb(clamp(c, 0.0, 1.0));
  // the stack's lens falloff (css/journey.css .stack::after) and the section's scrim, as the page draws them
  vec2 vq = vec2((px.x - 0.5 * vp.x) / (0.78 * vp.x), (px.y - 0.47 * vp.y) / (0.74 * vp.y));
  s *= 1.0 - 0.2 * clamp((length(vq) - 0.58) / 0.42, 0.0, 1.0) * grade;
  if (scrim.y > 0.5) s = mix(s, vec3(10.0, 10.0, 11.0) / 255.0, scrimAt(px));
  // the words
  if (typeOn > 0.5) for (int e = 0; e < 2; e++) {
    if (float(e) >= eN) break;
    vec2 lp = (px - eScr[e].xy) / eScr[e].zw;
    if (any(lessThan(lp, vec2(0.0))) || any(greaterThan(lp, vec2(1.0)))) continue;
    // the heat at the words: the hot air's mask where they are, with the level
    // (from crisp where the hot air thins to fully stirred near the jet, so the far end of the words stays sharp)
    // (r09t2b: the level scales the weight, it does not shift the range: the words stir a little at idle, more as it spools)
    float hw = typeR.y > 0.0 ? smoothstep(typeR.x, typeR.y, hz) * level * min(typeK.w, 1.0) : clamp(hz * level * typeK.w, 0.0, 1.0);
    vec2 sh = still > 0.5 ? vec2(0.0) : heat(pu + vec2(0.0, 0.003), tt * 1.3) * typeK.x * hw * dpr;   // shimmer, device px
    vec2 drift = still > 0.5 ? vec2(0.0) : vec2(flow.x, flow.y - 0.6) * hw * dpr * typeK.z * (0.6 + 0.4 * sin(tt * 1.7 + px.y * 0.013));
    vec2 o2 = (sh + drift) / eScr[e].zw;
    vec2 at = eAtl[e].xy + (lp - o2) * eAtl[e].zw;
    vec2 split = vec2(flow.x, flow.y) * hw * typeK.y * dpr / eScr[e].zw * eAtl[e].zw;
    float a = typeA(e, at, 0.0), aR = typeA(e, at + split, 0.0), aB = typeA(e, at - split, 0.0);
    float glow = 0.5 * typeA(e, at, 2.5 + log2(dpr)) + 0.35 * typeA(e, at, 3.6 + log2(dpr));
    vec3 col = eCol[e].rgb;
    vec3 warm = mix(col, vec3(1.0, 0.76, 0.48) * max(col.r, max(col.g, col.b)), smoothstep(0.0, 1.0, hw));
    float op = eCol[e].a;
    vec3 ink = vec3(warm.r * aR, warm.g * a, warm.b * aB);
    float cov = max(a, max(aR, aB));
    s = s * (1.0 - cov * op) + ink * op;
    s += vec3(1.0, 0.55, 0.22) * glow * hw * 0.55 * op;
  }
  s += (h12(px + fract(T) * 61.0) - 0.5) / 255.0;                    // a dither under the plume's soft gradients
  o = vec4(s, 1.0);
}`;

export async function mount(ctx) {
  const { html, freeze, reduced, Q, report } = ctx;
  const stack = ctx.stack;
  const sec = document.getElementById('thrusters');
  const OK = !!stack && !!sec && Q.get('gl') !== '0' && Q.get('blast') !== 'off';
  if (!OK) return { state: () => ({ blast: null }) };
  if (!META) return { state: () => ({ blast: null }) };
  // (its plate is the landing's resting still, shipped as AVIF only: without AVIF the landing stays the clip's own frame)
  const avif = await new Promise((r) => { const i = new Image(); i.onload = () => r(i.width > 0); i.onerror = () => r(false); i.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQ0MAAAAABNjb2xybmNseAACAAIAAYAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAACVtZGF0EgAKCBgANogQEAwgMg8f8D///8WfhwB8+ErK42A='; });
  if (!avif || Q.get('avif') === '0') return { state: () => ({ blast: null }) };
  const GLTYPE = Q.get('gltype') !== '0';
  const HAZE = Q.get('haze') !== '0';
  const HOLD = Q.has('blast') ? clamp(+Q.get('blast')) : null;
  const CORE = Q.has('core') ? Math.max(0, +Q.get('core')) : META.core ?? 0.9;   // (r12d: the jet's continuous core; core=0 is r12c's)

  let cv = document.createElement('canvas'); cv.className = 'stack__blast';
  cv.style.display = 'none';
  stack.append(cv);
  // the plume's loop, in the stack (a video out of the page can be suspended), never seen itself
  const video = document.createElement('video');
  video.className = 'stack__plume'; video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto'; video.disablePictureInPicture = true;
  video.setAttribute('aria-hidden', 'true');
  stack.append(video);

  let gl = null, prog = null, U = {}, tex = {}, disposed = false;
  const words = [...sec.querySelectorAll('.sec__copy .hd, .sec__copy .line')].slice(0, 2);

  // r13c: the program is compiled off the main thread (KHR_parallel_shader_compile) and the context is used once it has
  // linked (glReady): its first link took 340 ms on the main thread in the middle of the cockpit's move (a frozen frame)
  let glReady = false, par = null, fsh = null;
  function make() {
    // (r19: the hero's lamp gives its context up first and gets it back when this one is given up, release(): the page
    // keeps two at most, here the sections' stage made ahead and this one. A frozen capture keeps all three, as before:
    // its frames are asked for one by one in any order)
    if (!freeze) ctx.lampYield?.to('blast');
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no WebGL2');
    par = gl.getExtension('KHR_parallel_shader_compile'); glReady = false;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, (fsh = sh(gl.FRAGMENT_SHADER, FS)));
    gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog);
  }
  // (wait: a frozen capture waits for the link)
  function linked(wait = false) {
    if (glReady) return true;
    if (!gl || (par && !wait && !gl.getProgramParameter(prog, par.COMPLETION_STATUS_KHR))) return false;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(fsh) || gl.getProgramInfoLog(prog));
    glReady = true;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    U = {};
    ['tPlate', 'tLight', 'tPlume', 'tHaze', 'tType', 'tCurve'].forEach((n, i) => gl.uniform1i(u(n), i));
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!disposed && !e.target._letGo) report('blast: WebGL context lost'); });   // (given up on purpose: not an error)
    tex = {}; typeKey = ''; sizeKey = '';
    size();
    return true;
  }
  const u = (n) => (U[n] ??= gl.getUniformLocation(prog, n));
  const blank = (unit) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t;
  };
  const params = (filter, mip = false) => {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  // the landing's curve (on luminance: 'y') as a 512 x 2 half-float table on unit 5: row 0 display -> scene-linear
  // (stopping where the curve goes flat), row 1 log2 scene-linear -> display (as src/light/relight.js)
  function curveTex(curve) {
    const N = 512, s = curve.s, d = curve.d ?? [curve.y, curve.y, curve.y], lo = Math.log2(s[0]), hi = Math.log2(s[s.length - 1]);
    const at = (x, xs, ys) => { if (x <= xs[0]) return ys[0] * (xs[0] > 0 ? Math.max(0, x) / xs[0] : 1); for (let i = 1; i < xs.length; i++) if (x <= xs[i]) { const k = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1); return ys[i - 1] + (ys[i] - ys[i - 1]) * k; } return ys[ys.length - 1]; };
    const px = new Float32Array(N * 2 * 4);
    for (let c = 0; c < 3; c++) {
      const mx = Math.max(...d[c]), k = d[c].findIndex((v) => v >= mx - 1e-6) + 1;
      const ys = d[c].slice(0, k).map((v, i) => v + i * 1e-7), xs = s.slice(0, k);
      for (let i = 0; i < N; i++) {
        px[i * 4 + c] = at(i / (N - 1), ys, xs);
        px[(N + i) * 4 + c] = at(2 ** (lo + ((hi - lo) * i) / (N - 1)), s, d[c]);
      }
    }
    for (let i = 0; i < N * 2; i++) px[i * 4 + 3] = 1;
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, N, 2, 0, gl.RGBA, gl.FLOAT, px);
    params(gl.LINEAR);
    gl.uniform2f(u('curveLog'), lo, hi);
    return t;
  }
  // pictures go up from their bytes (an ImageBitmap uploaded with no colour conversion took the GPU's slow path,
  // src/light/relight.js), one per task
  const pixels = (bm) => { const c = new OffscreenCanvas(bm.width, bm.height); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height).data; };
  const upload = (unit, bm) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bm.width, bm.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels(bm));
    params(gl.LINEAR);
    return t;
  };
  const url = (f) => new URL(ver(f), document.baseURI);
  const bitmap = (f) => fetch(url(f)).then((r) => { if (!r.ok) throw new Error(`${f} ${r.status}`); return r.blob(); }).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  const yieldTask = () => new Promise((r) => setTimeout(r, 0));

  // ---- the landing's set: plate, light, haze, the loop -----------------------------------------------------------
  const codec = Q.get('codec') ?? (await (async () => {
    try { const r = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: 'video/mp4; codecs="av01.0.08M.08"', width: 1920, height: 1080, bitrate: 1500000, framerate: 30 } }); if (r.supported && r.smooth) return 'av1'; } catch {}
    return 'h264';
  })());
  let loading = null, loaded = false, plumeReady = false, plumeFrame = -1;
  function load() {
    if (loading || !gl) return loading;
    const myGl = gl;
    return (loading = (async () => {
      const plate = META.plate ?? 'stills/J3-rest.avif';
      const [bp, bl, bh] = await Promise.all([bitmap(plate), bitmap(`${DIR}light.webp`), bitmap(`${DIR}haze.webp`)]);
      if (!gl || disposed || myGl !== gl) return;
      // (r12a: the plate is the 3840 resting still drawn at about 1600: mipmapped, so it is minified as the page's own still
      // is and the canvas at level 0 is that still, not an aliased copy of it)
      tex.plate = upload(0, bp); gl.generateMipmap(gl.TEXTURE_2D); params(gl.LINEAR, true); await yieldTask();
      tex.light = upload(1, bl); gl.generateMipmap(gl.TEXTURE_2D); params(gl.LINEAR, true); await yieldTask();
      tex.haze = upload(3, bh);
      if (META.curve) tex.curve = curveTex(META.curve);
      tex.plume = blank(2); params(gl.LINEAR);
      [bp, bl, bh].forEach((b) => b.close?.());
      if (!tex.type) { tex.type = blank(4); params(gl.LINEAR); }
      loaded = true; lastKey = '';
      if (video.src) { fresh = true; return; }   // the loop is already in the page (a context made again)
      // the loop
      const vs = `${DIR}plume.${codec}.mp4`;
      const b = await fetch(url(vs)).then((r) => { if (!r.ok) throw new Error(`${vs} ${r.status}`); return r.blob(); });
      await new Promise((res, rej) => {
        video.addEventListener('loadeddata', res, { once: true });
        video.addEventListener('error', () => rej(new Error(`${vs}: cannot decode`)), { once: true });
        video.src = URL.createObjectURL(b);
      });
      if ('requestVideoFrameCallback' in video) {
        const onFrame = (now, m) => { plumeFrame = Math.round(m.mediaTime * META.fps) % META.frames; fresh = true; video.requestVideoFrameCallback(onFrame); };
        video.requestVideoFrameCallback(onFrame);
      }
      plumeReady = true; fresh = true;
    })().catch((e) => { if (myGl === gl) report(`blast: ${e.message || e}`); }));
  }
  let fresh = false;
  // the context lives near landing T only (the page keeps two at most: r19, here this one and the sections' stage, the
  // hero's lamp lending its own meanwhile): given up further on, made again on a fresh canvas when the visitor comes back
  function release() {
    if (!gl) return;
    cv._letGo = true;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    gl = null; glReady = false; loaded = false; loading = null; tex = {}; active = false; glWords = false;
    sec.classList.remove('gltype');
    const f = cv.cloneNode(false); f.style.display = 'none'; f.style.opacity = '0'; cv.replaceWith(f); cv = f;
    if (!video.paused) video.pause();
    ctx.lampYield?.back('blast');   // (after this context is gone; the lamp comes back unless the drive holds it)
  }
  function upPlume() {
    if (!gl || !loaded || !plumeReady || !fresh || video.readyState < 2) return;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tex.plume);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
    params(gl.LINEAR);
    fresh = false; lastKey = '';
  }
  // a frozen capture: the loop's frame for the page clock
  async function plumeAt(f) {
    if (!plumeReady) return;
    const t = (f + 0.5) / META.fps;
    if (Math.abs(video.currentTime - t) > 0.25 / META.fps || plumeFrame !== f) {
      video.pause();
      await new Promise((res) => {
        const done = () => res();
        if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(done); else video.addEventListener('seeked', done, { once: true });
        video.currentTime = t; setTimeout(done, 3000);
      });
      plumeFrame = f;
    }
    fresh = true; upPlume();
  }

  // ---- the words in the atlas ------------------------------------------------------------------------------------------
  // each word where the page sets it (its range's box), in the page's own font, white; the colour comes in the shader
  const PAD = 40;                     // css px of room round each block for the glow and the shimmer
  let atlas = null, blocks = [], typeKey = '', sizeKey = '';
  const STRETCH = { '50%': 'ultra-condensed', '62.5%': 'extra-condensed', '75%': 'condensed', '87.5%': 'semi-condensed', '100%': 'normal', '112.5%': 'semi-expanded', '125%': 'expanded', '150%': 'extra-expanded', '200%': 'ultra-expanded' };
  let fitted = 0;   // (words the last atlas had to fit to the page's width: state().blast.fitted)
  function rasterType(dpr) {
    const list = []; fitted = 0;
    for (const el of words) {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (!r.width || !r.height) { list.push(null); continue; }
      const runs = [];
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        const re = /\S+/g; let m;
        while ((m = re.exec(n.data))) {
          const rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
          const rr = rg.getClientRects()[0]; if (!rr) continue;
          // (r13b: each run in its own element's font: a headline's leaning word is set in the name's cut)
          const rcs = n.parentElement && n.parentElement !== el ? getComputedStyle(n.parentElement) : cs;
          runs.push({ text: cs.textTransform === 'uppercase' ? m[0].toUpperCase() : m[0], x: rr.left - r.left, y: rr.top - r.top, w: rr.width, h: rr.height, cs: rcs });
        }
      }
      list.push({ el, cs, r, runs, w: Math.ceil((r.width + 2 * PAD) * dpr), h: Math.ceil((r.height + 2 * PAD) * dpr) });
    }
    const W = Math.max(1, ...list.map((b) => b?.w ?? 0)), H = Math.max(1, list.reduce((s, b) => s + (b?.h ?? 0), 0));
    atlas = atlas ?? document.createElement('canvas');
    atlas.width = W; atlas.height = H;
    const g = atlas.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#fff';
    let y0 = 0;
    blocks = list.map((b) => {
      if (!b) return null;
      const { cs } = b, size = parseFloat(cs.fontSize) * dpr;
      // the block is drawn at a whole device pixel (texel to pixel, crisp): its own fraction goes into the words' places
      const fx = b.r.left * dpr - Math.floor(b.r.left * dpr);
      // (r18-fix: the width in the shorthand too: a canvas without fontStretch drew r18's extra-condensed display face at
      // full width into the condensed boxes, the words over each other)
      const font = (c) => { const st = STRETCH[c.fontStretch] ?? 'normal'; g.font = `${c.fontStyle === 'italic' ? 'italic ' : ''}${st !== 'normal' ? st + ' ' : ''}${c.fontWeight} ${parseFloat(c.fontSize) * dpr}px ${c.fontFamily}`; try { g.fontStretch = st; } catch {} };
      font(cs);
      try { g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : `${parseFloat(cs.letterSpacing) * dpr}px`; } catch {}
      g.fontKerning = 'normal'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      for (const w of b.runs) {
        if (w.cs !== cs) font(w.cs); else font(cs);
        const m = g.measureText(w.text);
        // a word's box is its font's content area: the baseline sits the font's ascent below its top
        const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
        const top = y0 + (PAD + w.y) * dpr + (w.h * dpr - (asc + desc)) / 2;
        // (x at the page's own sub-pixel place: rounding it moved each word by up to half a pixel)
        // (r18-fix: each word fitted to the width the page set it at, where the canvas draws it more than 1.5 % off: a
        // browser that sets the face another way can never draw the words into each other)
        const want = w.w * dpr, k = m.width > 0 && want > 0 ? want / m.width : 1;
        if (Math.abs(k - 1) > 0.015) { g.save(); g.translate((PAD + w.x) * dpr + fx, 0); g.scale(k, 1); g.fillText(w.text, 0, Math.round(top + asc)); g.restore(); fitted++; }
        else g.fillText(w.text, (PAD + w.x) * dpr + fx, Math.round(top + asc));
      }
      const blk = { el: b.el, y: y0, w: b.w, h: b.h, cw: b.r.width, ch: b.r.height };
      y0 += b.h;
      return blk;
    });
    gl.activeTexture(gl.TEXTURE4);
    if (!tex.type) tex.type = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex.type);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.generateMipmap(gl.TEXTURE_2D);
    params(gl.LINEAR, true);
    gl.uniform1f(u('eN'), blocks.length);
    lastKey = '';
  }
  // the words' visibility as the page has it (a gate hides one to read the picture behind it): drawn again at once
  const mo = new MutationObserver(() => { if (active) { lastKey = ''; draw(); } });
  words.forEach((el) => mo.observe(el, { attributes: true, attributeFilter: ['style', 'class'] }));

  // ---- the scrim of the section's layout, read from the page ------------------------------------------------------------
  function readScrim() {
    const pic = sec.querySelector('.sec__pic');
    const bg = pic ? getComputedStyle(pic, '::after').backgroundImage : 'none';
    // (the computed value gives the direction as an angle: 270deg is 'to left'; r12a: and leaves out the default, 'to
    // bottom', which Chrome makes of 'to top' with its stops reversed: that case was not read before, and the scrim the
    // canvas drew under its words was none, the whole lower half brighter than the page's own)
    const g = bg.replace(/\s+/g, ' ');
    const m = /linear-gradient\(((?:to \w+(?: \w+)?)|(?:-?[\d.]+deg)),(.*)\)$/.exec(g) ?? (/linear-gradient\((rgba?\(.*)\)$/.test(g) ? [null, 'to bottom', g.replace(/^linear-gradient\(/, '').replace(/\)$/, '')] : null);
    if (!m) { report('blast: the scrim could not be read'); return { side: 0, a: [0, 0, 0], p: [0, 0.5, 1] }; }
    const d = m[1].trim();
    const side = { 'to right': 0, '90deg': 0, 'to left': 1, '270deg': 1, 'to bottom': 2, '180deg': 2, 'to top': 3, '0deg': 3 }[d] ?? 0;
    const stops = [...m[2].matchAll(/rgba?\(([^)]*)\)\s*([\d.]+%)?/g)].map((s) => ({ a: +(s[1].split(',')[3] ?? 1), p: s[2] ? parseFloat(s[2]) / 100 : null }));
    stops.forEach((s, i) => { if (s.p == null) s.p = i === 0 ? 0 : 1; });
    while (stops.length < 3) stops.push({ ...stops[stops.length - 1], p: 1 });
    return { side, a: stops.slice(0, 3).map((s) => s.a), p: stops.slice(0, 3).map((s) => s.p) };
  }

  // ---- size --------------------------------------------------------------------------------------------------------
  let dprNow = 1, boxPx = [0, 0, 1, 1];
  function size() {
    if (!gl) return;
    // (at most 2560 device px wide, as the hero's canvas: a full-screen canvas redrawn every frame cost 20 ms at
    // 3456x2234 in the capture browser even with nothing to draw; at 2560 wide it holds 60 fps at 1728x1117@2)
    // (r12a: the stack's own size, not the window's: with a classic scrollbar the stack is narrower than innerWidth, and
    // a canvas sized to the window was squeezed into it, its picture and words 7 px left of the page's at 1600 wide)
    const sw = stack.clientWidth || innerWidth, sh = stack.clientHeight || innerHeight;
    dprNow = Math.min(devicePixelRatio || 1, Q.get('q') === 'low' ? 1 : 2);   // (r13g1: the device's ratio up to 2, the words with it; it was held to 2560 px wide)
    const W = Math.round(sw * dprNow), H = Math.round(sh * dprNow);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const w = Math.max(sw, (sh * 16) / 9), h = (w * 9) / 16;
    boxPx = [((sw - w) / 2) * dprNow, ((sh - h) / 2) * dprNow, w * dprNow, h * dprNow];
    sizeKey = `${W}x${H}`; typeKey = ''; lastKey = '';
  }
  addEventListener('resize', size);

  // ---- per frame -----------------------------------------------------------------------------------------------------
  let T = freeze ? +(Q.get('t') ?? 6) : 0, level = 0, darkNow = 0, active = false, canvasOn = 0, lastKey = '', state = {};
  // the spool over the landed stretch (k 0..1): lit over its first 5 %, idle, up to the full blast by 30 %, the full blast,
  // then the spool-down over 72 to 96 % (0 from there to the stretch's end, where the next move starts). An envelope
  // (envelope()) that is 0 at both ends bounds it, whatever the hold switch says.
  const SPOOL = { lit: [0, 0.05], up: [0.06, 0.3], down: [0.72, 0.96] };
  // r12b: the hall goes dark as the jet lights (over the stretch's first 8 %) and comes back up before the jet has gone
  // (78 to 94 %), both by the scroll; DARK is how much of the hall's light goes (dark=0..1 holds it, for inspection)
  const DARK = Q.has('dark') ? clamp(+Q.get('dark')) : META.dark ?? 0.9, DARKS = { in: [0, 0.25], out: [0.78, 0.94] };   // (r13h audit #13: the dim over a quarter of the stretch, not a blink)
  const darkOf = (k) => DARK * ss(DARKS.in[0], DARKS.in[1], k) * (1 - ss(DARKS.out[0], DARKS.out[1], k));
  // r12c: the words belong to the dark: they come in as the dimming ends (5 to 15 % of the stretch: at a tenth of their
  // strength the hall is already 86 % dimmed) and are gone before the hall relights on the way out (66 to 76 %; it
  // relights from 78 %), by the scroll both ways (--wa on the section, css/light.css). Without the dimming (no WebGL, no
  // AVIF) they stay up over their scrim.
  const WORDS = { in: [0.16, 0.3], out: [0.66, 0.76] };   // (r13h: moved with the longer dim)
  const wordsOf = (k) => ss(WORDS.in[0], WORDS.in[1], k) * (1 - ss(WORDS.out[0], WORDS.out[1], k));
  let dims = false;   // the dimming can run here (the landing's set has loaded once)
  const kOf = (v) => clamp((v.p - (ctx.moveOf?.('thrusters') ?? 0.62)) / (1 - (ctx.moveOf?.('thrusters') ?? 0.62)));
  // r18: the stretch's schedule in screens (a fade over less scroll than about a tenth of a screen steps between frames),
  // the ins from the stretch's start, the outs before its end; the full blast holds between them. Same order and the same
  // smooth ramps as the shares below (r13h), which they replace once the stretch is measured.
  const SCR = { lit: [0, 0.09], up: [0.05, 0.17], darkIn: [0, 0.12], wordsIn: [0.1, 0.2], wordsOut: [0.28, 0.18], darkOut: [0.17, 0.06], down: [0.2, 0.02] };
  let stretchK = null;
  const measureStretch = () => {
    const mv = ctx.moveOf?.('thrusters') ?? 0.62, ls = ((1 - mv) * sec.offsetHeight) / innerHeight;   // the stretch, in screens
    const a = ([x, y]) => [x / ls, y / ls], e = ([x, y]) => [1 - x / ls, 1 - y / ls];
    stretchK = ls > 0.3 ? { lit: a(SCR.lit), up: a(SCR.up), darkIn: a(SCR.darkIn), wordsIn: a(SCR.wordsIn), wordsOut: e(SCR.wordsOut), darkOut: e(SCR.darkOut), down: e(SCR.down) } : null;
    if (stretchK) { SPOOL.lit = stretchK.lit; SPOOL.up = stretchK.up; SPOOL.down = stretchK.down; DARKS.in = stretchK.darkIn; DARKS.out = stretchK.darkOut; WORDS.in = stretchK.wordsIn; WORDS.out = stretchK.wordsOut; }
  };
  addEventListener('resize', () => { stretchK = null; });
  const envelope = (k) => ss(SPOOL.lit[0], SPOOL.lit[1], k) * (1 - ss(SPOOL.down[0], SPOOL.down[1], k));
  function target(v) {
    const k = kOf(v);
    if (HOLD != null) return HOLD * envelope(k);
    // (r09t3: the idle raised from 0.16 so the jet reads at every frame of the section, not only at its peak)
    return mix(IDLE, 1, ss(SPOOL.up[0], SPOOL.up[1], k)) * envelope(k);
  }
  const IDLE = META.idle ?? 0.16;
  // the idle's flicker: a few soft dips a second at most, deep only at idle (flash-safe)
  const flicker = (t, lv) => {
    const n = Math.sin(t * 7.3) * 0.5 + Math.sin(t * 11.9 + 1.3) * 0.3 + Math.sin(t * 17.1 + 2.1) * 0.2;
    return 1 + n * mix(0.35, 0.05, ss(IDLE, 0.7, lv));
  };
  let glWords = false;   // the canvas draws the words and the scrim (the DOM's are hidden): from the end of its fade in
  function draw() {
    if (!gl || !loaded || !active) return;
    if (!sizeKey) size();
    const typeWant = glWords && words.length > 0;
    const tk = `${sizeKey},${dprNow},${document.fonts?.status}`;
    if (typeWant && tk !== typeKey) { typeKey = tk; rasterType(dprNow); }
    // the blocks where the page has them now (their arrival moves and fades them)
    const cvr = cv.getBoundingClientRect();
    const eScr = [], eAtl = [], eCol = [];
    let shown = 0;
    if (typeWant) blocks.forEach((b) => {
      if (!b) { eScr.push(0, 0, 0, 0); eAtl.push(0, 0, 0, 0); eCol.push(0, 0, 0, 0); return; }
      const r = b.el.getBoundingClientRect(), cs = getComputedStyle(b.el);
      const vis = cs.visibility !== 'hidden' && b.el.style.visibility !== 'hidden';
      const op = vis ? +cs.opacity * +(getComputedStyle(b.el.parentElement).opacity) : 0;
      const k = b.el._dom;   // the block's colour as the page sets it (read before the DOM words were made transparent)
      eScr.push(Math.floor((r.left - cvr.left) * dprNow) - PAD * dprNow, Math.round((r.top - cvr.top - PAD) * dprNow), b.w, b.h);
      eAtl.push(0, b.y / atlas.height, b.w / atlas.width, b.h / atlas.height);
      eCol.push(...(k ?? [1, 1, 1, 1]).slice(0, 3), op * (k?.[3] ?? 1));
      if (op > 0) shown++;
    });
    const fl = reduced ? 1 : flicker(T, level);
    const lv = level;
    const picNow = glWords ? getComputedStyle(sec.querySelector('.sec__pic')).opacity : '';
    const flK = ctx.floor?.t ? ctx.floor.k : 0;
    const key = `${flK.toFixed(3)},${T.toFixed(3)},${lv.toFixed(4)},${darkNow.toFixed(4)},${glWords},${picNow},${eScr.join()},${eCol.map((x) => x.toFixed(3)).join()},${plumeFrame},${cv.width}`;
    if (key === lastKey) return;
    lastKey = key;
    gl.viewport(0, 0, cv.width, cv.height);
    gl.uniform2f(u('vp'), cv.width, cv.height);
    { const sb = picBox(stack.clientWidth || innerWidth, stack.clientHeight || innerHeight); boxPx[0] = sb.x * dprNow; }   // (placed by src/journey/framing.js)
    gl.uniform4f(u('box'), ...boxPx);
    gl.uniform1f(u('dpr'), dprNow);
    gl.uniform1f(u('T'), T);
    gl.uniform1f(u('level'), lv);
    gl.uniform1f(u('lightW'), Math.pow(lv, 1.2) * fl);
    gl.uniform1f(u('dark'), darkNow);
    gl.uniform1f(u('plumeW'), Math.pow(lv, 0.8) * fl);
    gl.uniform1f(u('plumeLen'), mix(0.62, 1, ss(IDLE, 0.9, lv)));
    gl.uniform1f(u('plumeOn'), plumeReady ? 1 : 0);
    gl.uniform1f(u('hazeW'), HAZE ? META.haze ?? 1 : 0);
    gl.uniform1f(u('still'), reduced ? 1 : 0);
    gl.uniform1f(u('grade'), +(getComputedStyle(html).getPropertyValue('--grade') || 0));
    gl.uniform1f(u('floorK'), flK);
    gl.uniform2f(u('nozzle'), ...META.nozzle);
    gl.uniform2f(u('flow'), ...META.flow);
    gl.uniform4f(u('crop'), ...META.crop);
    gl.uniform1f(u('lightScale'), META.lightScale ?? 1);
    gl.uniform1f(u('plumeScale'), META.plumeScale ?? 1);
    gl.uniform1f(u('coreK'), CORE);
    gl.uniform1f(u('lightLod'), META.lightLod ?? 5);
    gl.uniform1f(u('linOn'), tex.curve ? 1 : 0);
    const tk_ = META.type ?? {};
    gl.uniform4f(u('typeK'), tk_.shimmer ?? 2.4, tk_.split ?? 1.2, tk_.drift ?? 2.0, tk_.gain ?? 1.35);
    gl.uniform2f(u('typeR'), tk_.lo ?? 0, tk_.hi ?? 0);
    gl.uniform1f(u('lightA'), META.lightA ?? 0); gl.uniform1f(u('lightL'), META.lightL ?? 0);
    const sc = scrimNow ?? (scrimNow = readScrim());
    // (the scrim as the page has it now: its opacity is the words' arrival and their leaving, css/journey.css --pic)
    const picA = glWords ? +getComputedStyle(sec.querySelector('.sec__pic')).opacity : 0;
    gl.uniform4f(u('scrim'), sc.side, glWords ? 1 : 0, 0, 0); gl.uniform3f(u('scrimA'), ...sc.a.map((x) => x * picA)); gl.uniform3f(u('scrimP'), ...sc.p);
    gl.uniform1f(u('typeOn'), typeWant && blocks.length ? 1 : 0);
    if (typeWant && blocks.length) { gl.uniform4fv(u('eScr'), eScr); gl.uniform4fv(u('eAtl'), eAtl); gl.uniform4fv(u('eCol'), eCol); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    state = { level: +lv.toFixed(4), dark: +darkNow.toFixed(4), flicker: +fl.toFixed(3), frame: plumeFrame, words: shown, codec, shown: +canvasOn.toFixed(3) };
  }
  let scrimNow = null;
  const parseRGBA = (s) => { const m = /rgba?\(([^)]*)\)/.exec(s); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map((x) => +x); return [p[0] / 255, p[1] / 255, p[2] / 255, p[3] ?? 1]; };
  // each block's colour as the page sets it (the DOM words are made transparent while the canvas draws them)
  words.forEach((el) => { el._dom = parseRGBA(getComputedStyle(el).color); });

  function frame(dt) {
    if (!stretchK) measureStretch();
    const v = ctx.view;
    const on = !!v && v.section === 'thrusters' && v.landed && !v.past && !(ctx.drive?.alive || ctx.drive?.starting);
    // the set loads a section ahead
    // (r18: the landings are half a screen now, so these start a landing earlier than before: the set loads from the
    // cockpit's start and the program compiles from the nose's landing, away from the cockpit's words arriving)
    const near = !!v && !v.past && (v.section === 'thrusters' || v.section === 'cockpit' || (v.section === 'pads' && v.p < 0.35));
    const soon = near || (!!v && !v.past && v.section === 'nose' && v.p > 0.62);
    // (r19: not while the page flies past faster than any wheel does, a jump by the bar or a fling: the blast's context
    // would take the lamp's for a landing nobody stops at, and the lamp would reach the hero without its set. Over
    // 4500 px/s it waits; a visitor who stops at T stops the page first)
    const flying = !freeze && Math.abs(ctx.scroll?.v ?? 0) > 4500;
    if (soon && !gl && !dropped && !flying) { try { make(); } catch (e) { gl = null; ctx.lampYield?.back('blast'); report(`blast: ${e.message || e}`); } }
    if (gl && !glReady) { try { linked(); } catch (e) { report(`blast: ${e.message || e}`); release(); dropped = true; } }
    if (near && gl && glReady) load();
    if (!soon && gl) release();
    const tgt = on ? target(v) : 0;
    // a rise eases in over time (the spool); a fall is the scroll's own value at once (never above the target)
    level = freeze || reduced ? (reduced && on ? envelope(kOf(v)) : tgt) : Math.min(tgt, level + (tgt - level) * (1 - Math.exp(-dt / 0.45)));
    if (level < 0.001) level = 0;
    const ready = on && loaded && !!gl && glReady;
    // the canvas is up while it adds anything (level > 0) or draws the words; a canvas that becomes ready while the jet
    // should already be running (it loaded late) fades in over 0.35 s rather than appearing at its level
    darkNow = on ? darkOf(kOf(v)) : 0;
    if (darkNow < 0.001) darkNow = 0;
    if (loaded) dims = true;
    const wa = dims && !dropped ? (v?.section === 'thrusters' ? wordsOf(kOf(v)) : 0) : 1;   // (0 at both ends of the stretch)
    const was = wa.toFixed(3); if (sec.style.getPropertyValue('--wa') !== was) sec.style.setProperty('--wa', was);
    state.words = +wa.toFixed(3);
    const show = ready && (level > 0 || darkNow > 0);
    canvasOn = !show ? 0 : freeze || reduced ? 1 : clamp(canvasOn + dt / 0.35);
    active = show;
    glWords = show && GLTYPE && canvasOn >= 1;
    sec.classList.toggle('gltype', glWords);
    state.shown = show ? +canvasOn.toFixed(3) : 0; state.level = +level.toFixed(4); state.dark = +darkNow.toFixed(4);
    if (!show) { glWords = false; if (cv.style.display !== 'none') { cv.style.display = 'none'; cv.style.opacity = '0'; } if (!video.paused) video.pause(); return; }
    if (cv.style.display === 'none') cv.style.display = '';
    cv.style.opacity = canvasOn.toFixed(3);
    if (!freeze && !reduced && plumeReady && video.paused) video.play().catch(() => {});
    upPlume();
    draw();
  }

  let dropped = false;
  // the drive takes the GPU (src/drive.js asks the page's lamp to let go): the blast lets go too and comes back after
  const prevDrop = ctx.dropLight, prevRestore = ctx.restoreLight;
  ctx.dropLight = () => { prevDrop?.(); release(); dropped = true; };
  ctx.restoreLight = () => { prevRestore?.(); dropped = false; };

  return {
    frame(dt) { T += dt; frame(dt); },
    async set(o = {}) {
      if (o.t != null) T = +o.t;
      const v = ctx.view;
      if (v && (v.section === 'thrusters' || v.section === 'cockpit')) {
        if (!gl && !dropped) { try { make(); linked(true); } catch (e) { gl = null; ctx.lampYield?.back('blast'); report(`blast: ${e.message || e}`); } }
        if (gl && !glReady) linked(true);
        await load();
      }
      if (freeze && plumeReady && gl && loaded) await plumeAt(Math.floor(T * META.fps) % META.frames);
      if (document.fonts) await document.fonts.ready;
      lastKey = '';
      frame(0);
    },
    state: () => ({ blast: { ...state, level: +level.toFixed(4), dark: +darkNow.toFixed(4), shown: active ? +canvasOn.toFixed(3) : 0, on: active, gltype: sec.classList.contains('gltype'), fitted } }),
  };
}
