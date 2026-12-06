// The lamp: the visitor's pointer is a work lamp on a landing frame of the journey. One small WebGL2 program shades the
// lamp's light onto the frame from the render's passes (contract in public/landings/<id>/view.json): base colour, world normal,
// planar depth (16 bit in R and G, log2 between near and far), AO / roughness / metallic. Diffuse and GGX specular
// (sphere-light widened), a screen-space shadow marched through the depth pass, light scattered in the room's haze
// along each view ray (occluded by the depth), the lamp's own bulb and its glare, film grain. With the lamp at power 0 the
// canvas equals the `dark` frame exactly, so it can sit over the <img> from the first frame.
import { clamp } from '../motion.js';
import { ver } from '../media.js';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D tDark, tBase, tNormal, tDepth, tOrm, tLit, tPractical, tAnchor;
// the garage's lights coming on: each part's share of the lit render's light (three parts per image: the 16 tubes
// with their own glow, the fixture groups) and its weight now; the rest of the lit light comes with restW. With every
// weight at 1 the frame is the lit render.
uniform sampler2D tSh0, tSh1, tSh2, tSh3, tSh4, tSh5, tSh6;
uniform vec3 shW[7];
uniform float flickOn, restW;
// the shares are taken in scene-linear light, and the lights add up there before one curve fitted to the renders:
// tCurve row 0 maps display (0..1) to scene-linear per channel, row 1 maps log2 scene-linear (curveLog.x .. curveLog.y)
// back to display
uniform sampler2D tCurve;
uniform float curveOn;
uniform vec2 curveLog;
vec3 cInv(vec3 d){
  vec3 x = clamp(d, 0.0, 1.0) * (511.0 / 512.0) + 0.5 / 512.0;
  return vec3(texture(tCurve, vec2(x.r, 0.25)).r, texture(tCurve, vec2(x.g, 0.25)).g, texture(tCurve, vec2(x.b, 0.25)).b);
}
vec3 cFwd(vec3 s){
  vec3 x = clamp((log2(max(s, vec3(1e-9))) - curveLog.x) / (curveLog.y - curveLog.x), 0.0, 1.0) * (511.0 / 512.0) + 0.5 / 512.0;
  return vec3(texture(tCurve, vec2(x.r, 0.75)).r, texture(tCurve, vec2(x.g, 0.75)).g, texture(tCurve, vec2(x.b, 0.75)).b);
}
uniform float practicalK;          // the landing's practical (its own lamps: front lights, a screen, a nozzle core), 0..1
uniform vec3 camPos, camF, camR, camU;
uniform vec2 tanHalf, texSize;
uniform float near, far;
uniform vec3 lampPos, lampCol;
uniform float lampPow, lampRad, bulbRad, haze, glare, grain, seed, shadowOn, shade, lampExp;   // lampExp: the lamp's light on the surfaces, after its tone curve (owner 12-05: brighter, more of the set shows)
// the work lamp is a panel with barn doors (the render's rect light): it throws light along lampDir, cos-weighted and cut
// between the cone's inner and outer angle (cosines); lampSpot 0 is a bare bulb, 1 the panel
uniform vec3 lampDir;
uniform float lampSpot;
uniform vec2 lampCone;
// the anchor (tAnchor): the clip's own last frame (at the hero, J1's first frame set into the wide view), the lamp's light in it scaled by anchorPow; anchorK mixes
// from the relit frame to it, so the hand-off from the clip is exact and the relight takes over as the lamp moves
uniform float anchorK, anchorPow;
uniform float lampGamma;
// the render's lamp at rest (the landing's anchor was rendered with it): the transfer carries the render's response
uniform float transferOn, restRad, restPow, restGamma;
uniform vec3 restPos, restDir, restCol;
uniform vec2 restCone;
// the hero's entrance: up to NW fronts of light, each a sphere about wF0 of radius wR and soft width wW travelling
// through the hall, with a light wL riding just ahead of it (real shading from the passes). A sweep (wKeep 0) reveals the
// room as it passes and leaves it dark; the last front (wKeep 1) leaves the room at its dark state and the lamp
#define NW 3
uniform float waveOn, waveDecay, hasLit, waveBreath;
uniform float wR[NW], wW[NW], wPow[NW], wKeep[NW], wHaze[NW], wShaft[NW], wGlow[NW], wEarly[NW], wNear[NW];
uniform vec3 wF0[NW], wL[NW];
uniform vec2 wSeed[NW];           // each front's origin on screen (uv, y up)
// a beam (wType 1) instead of a front: a searchlight at wF0 swinging along wDir, its cone between the cosines wCone
// (inner, outer): a hard travelling edge on the racer and the floor, its own light with screen-space shadows, a shaft
uniform float wType[NW];
uniform vec3 wDir[NW];
uniform vec2 wCone[NW];
const float PI = 3.14159265;
vec3 toLin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
// the plates are drawn up to twice their size: a light contrast-adaptive sharpen on the picture-bearing plates
// (the dark frame, the lit frame, the anchor), limited to the local range so no edge gets a halo
uniform float sharpK;
uniform vec3 push;
vec3 sharpAt(sampler2D t, vec2 ti){
  vec2 px = 1.0 / vec2(textureSize(t, 0));   // (the picture plates may be sharper than the data passes)
  vec3 c = texture(t, ti).rgb, n = texture(t, ti + vec2(0.0, px.y)).rgb, s = texture(t, ti - vec2(0.0, px.y)).rgb;
  vec3 e = texture(t, ti + vec2(px.x, 0.0)).rgb, w = texture(t, ti - vec2(px.x, 0.0)).rgb;
  vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
  // stronger where the local contrast is low (fine texture), weaker on hard edges
  vec3 amt = sharpK * sqrt(clamp(min(lo, 1.0 - hi) / max(hi, 1e-3), 0.0, 1.0));
  return clamp(c + (c - 0.25 * (n + s + e + w)) * amt, lo, hi);
}
float depthAt(vec2 t){
  vec2 rg = texelFetch(tDepth, ivec2(clamp(t, 0.0, 0.99999) * texSize), 0).rg;
  float q = floor(rg.r * 255.0 + 0.5) * 256.0 + floor(rg.g * 255.0 + 0.5);
  if (q >= 65535.0) return far * 4.0;
  return near * exp2(q / 65535.0 * log2(far / near));
}
vec3 worldAt(vec2 u, float d){ vec2 n = u * 2.0 - 1.0; return camPos + (camF + camR * n.x * tanHalf.x + camU * n.y * tanHalf.y) * d; }
vec3 project(vec3 P){ vec3 d = P - camPos; float z = dot(d, camF); return vec3(vec2(dot(d, camR) / (z * tanHalf.x), dot(d, camU) / (z * tanHalf.y)) * 0.5 + 0.5, z); }
float ign(vec2 p){ return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// light scattered toward the camera by a thin haze along the ray [0, tmax] from a point lamp (closed form)
float inscatter(vec3 ro, vec3 rd, float tmax, vec3 lp){
  vec3 q = lp - ro; float s0 = dot(q, rd); float h = max(length(q - rd * s0), 1.0);
  // a thin haze: the glow stays near the lamp (the falloff with the ray's distance to it is steeper than 1/h)
  return (atan((tmax - s0) / h) - atan(-s0 / h)) / h * exp(-h / 160.0);
}
// diffuse + GGX from a sphere light of radius lrad at lp (no shadow)
vec3 shadeAt(vec3 P, vec3 N, vec3 V, vec3 base, float rough, float metal, vec3 lp, float lrad){
  vec3 Lv = lp - P; float r2 = dot(Lv, Lv), r = sqrt(r2); vec3 L = Lv / r;
  float NoL = dot(N, L); if (NoL <= 0.0) return vec3(0.0);
  vec3 H = normalize(L + V);
  float NoV = max(dot(N, V), 1e-3), NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  float a = rough * rough, as = clamp(a + lrad / (2.0 * r), 0.0, 1.0), norm = (a / as) * (a / as);
  float as2 = as * as, dd = NoH * NoH * (as2 - 1.0) + 1.0;
  float D = as2 / (PI * dd * dd);
  float a2 = a * a;
  float Vis = 0.5 / max(NoL * sqrt(NoV * NoV * (1.0 - a2) + a2) + NoV * sqrt(NoL * NoL * (1.0 - a2) + a2), 1e-5);
  vec3 F0 = mix(vec3(0.04), base, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
  return ((1.0 - metal) * base / PI * (1.0 - F) + D * Vis * F * norm) * NoL / (r2 + lrad * lrad);
}
// the lamp's light at a surface point (diffuse + GGX from a sphere light, a panel's cone, a screen-space shadow
// marched through the depth pass), before the tone curve: kd times a base colour, plus ks
void lampLight(vec3 P, vec3 N, vec3 V, vec3 base, vec3 orm, float d, vec3 lp, vec3 ldir, float lspot, vec2 lcone, float lrad, float lpow, vec3 lcol, out vec3 kd, out vec3 ks){
  kd = vec3(0.0); ks = vec3(0.0);
  float ao = orm.r, rough = max(orm.g, 0.045), metal = orm.b;
  vec3 Lv = lp - P; float r2 = dot(Lv, Lv), r = sqrt(r2); vec3 L = Lv / r;
  float NoL = dot(N, L);
  if (NoL <= 0.0) return;
  vec3 H = normalize(L + V);
  float NoV = max(dot(N, V), 1e-3), NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  float a = rough * rough, as = clamp(a + lrad / (2.0 * r), 0.0, 1.0), norm = (a / as) * (a / as);
  float as2 = as * as, dd = NoH * NoH * (as2 - 1.0) + 1.0;
  float D = as2 / (PI * dd * dd);
  float a2 = a * a;
  float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2), gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  float Vis = 0.5 / max(gv + gl, 1e-5);
  vec3 F0 = mix(vec3(0.04), base, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
  vec3 spec = D * Vis * F * norm;
  vec3 diff = (1.0 - metal) / PI * (1.0 - F);
  float sh = 1.0;
  if (shadowOn > 0.5) {
    float span = min(r - lrad * 1.5, 520.0);
    float j = ign(gl_FragCoord.xy + seed * 7.0);
    vec3 S0 = P + N * (1.5 + 0.004 * d);
    for (int i = 0; i < 40; i++) {
      float k = (float(i) + j) / 40.0;
      float t = span * k * k;
      vec3 S = S0 + L * t;
      vec3 sp = project(S);
      if (sp.x < 0.0 || sp.x > 1.0 || sp.y < 0.0 || sp.y > 1.0) break;
      float ds = depthAt(vec2(sp.x, 1.0 - sp.y));
      float dz = sp.z - ds;
      float thick = 6.0 + 0.012 * sp.z;
      if (dz > thick && dz < 160.0) { sh -= 0.16 * smoothstep(thick, thick * 2.5, dz); if (sh <= 0.0) break; }
    }
    sh = clamp(sh, 0.0, 1.0);
  }
  float cE = dot(-L, ldir);
  float emit = mix(1.0, max(cE, 0.0) * smoothstep(lcone.y, lcone.x, cE), lspot);
  vec3 rad = lcol * lpow * emit / (r2 + lrad * lrad);
  vec3 k = NoL * rad * sh * mix(1.0, ao, 0.6);
  kd = diff * k; ks = spec * k;
}
// r18 "cold harbour, sodium lamps": the same grade as every other rendered picture on the page (the GLSL twin of
// tools/gamesite/harbour_grade.py, its defaults; change both together), after the display curve, so the hero hands over to
// the graded journey frames with no seam. ?harbour=0 leaves it out (for comparisons).
uniform float harbour;
float hss(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
vec3 htn(vec3 t){ return t / dot(t, vec3(0.2126, 0.7152, 0.0722)); }
vec3 harbourGrade(vec3 a){
  const vec3 L = vec3(0.2126, 0.7152, 0.0722);
  float V = max(a.r, max(a.g, a.b)), S = (V - min(a.r, min(a.g, a.b))) / max(V, 1e-6), Y = dot(a, L);
  float y2 = 0.012 + 0.988 * pow(max(Y, 0.0), 1.22);
  y2 = y2 > 0.62 ? 0.62 + (y2 - 0.62) * 0.80 : y2;
  vec3 tint = mix(mix(htn(vec3(0.58, 1.0, 1.34)), htn(vec3(0.68, 1.0, 1.12)), hss(0.0, 0.16, y2)), htn(vec3(0.92, 1.0, 1.04)), hss(0.26, 0.58, y2));
  vec3 sh = y2 * tint + 0.06 * (a - Y);
  float sv = hss(0.70, 0.92, V) * (a.r > a.b ? 1.0 : 0.0);
  vec3 sod = a; sod.g = a.b + (a.g - a.b) * (1.0 - 0.20 * sv);
  vec3 chroma = (sod - dot(sod, L)) * (1.0 + 0.12 * sv);
  float ck = (0.12 + 0.88 * hss(0.26, 0.50, S)) * (0.50 + 0.50 * hss(0.40, 0.85, V));
  vec3 hi = y2 * htn(vec3(1.01, 1.0, 0.97)) + chroma * ck;
  return clamp(mix(sh, hi, hss(0.30, 0.85, V)), 0.0, 1.0);
}

// ---- the ignition (current hero + ignition): the entrance's last beat. The racer's rear thrusters spool, burn and wind
// down; the burn lights the name warm, the hover pads glow teal under the hull and the wet floor carries the fire.
// Added light in linear (before the grade), from the render's passes; zero while igOn is 0.
uniform float igOn, igK, igBurst, igPilot, igFlen, igPad, igTime, igK2, igBurst2, igFlen2;   // ..2: the right (far) thruster, a beat behind
uniform vec3 igNoz[2], igDir, igUp, igKey;
uniform vec2 igNozS[2], igTipS[2];
uniform vec3 igPuck[6];
float igH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float igN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(igH(i), igH(i + vec2(1.0, 0.0)), f.x), mix(igH(i + vec2(0.0, 1.0)), igH(i + vec2(1.0, 1.0)), f.x), f.y); }
float igF(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * igN(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float igBx(vec2 p, vec4 b){ vec2 a = smoothstep(b.xy - 6.0, b.xy, p) * smoothstep(b.zw + 6.0, b.zw, p); return a.x * a.y; }
void igClosest(vec3 rd, vec3 A, vec3 D, float L, out float t, out float s, out float h){
  vec3 w = camPos - A; float b = dot(rd, D), d = dot(rd, w), e = dot(D, w), den = max(1.0 - b * b, 1e-4);
  s = clamp((e - b * d) / den, 0.0, L); t = max(dot(A + D * s - camPos, rd), 0.0);
  h = length(camPos + rd * t - (A + D * s));
}
// diffuse + GGX of a sphere light at lp (intensity I, colour lcol)
vec3 igShade(vec3 P, vec3 N, vec3 V, vec3 base, vec3 orm, vec3 lp, vec3 lcol, float I, float lrad){
  vec3 Lv = lp - P; float r2 = dot(Lv, Lv), r = sqrt(r2); vec3 L = Lv / r;
  float NoL = dot(N, L); if (NoL <= 0.0) return vec3(0.0);
  float ao = orm.r, rough = max(orm.g, 0.2), metal = orm.b;
  vec3 H = normalize(L + V);
  float NoV = max(dot(N, V), 1e-3), NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  float a = rough * rough, as = clamp(a + lrad / (2.0 * r), 0.0, 1.0), nrm = (a / as) * (a / as);
  float as2 = as * as, dd = NoH * NoH * (as2 - 1.0) + 1.0, D = as2 / (PI * dd * dd), a2 = a * a;
  float Vis = 0.5 / max(NoL * sqrt(NoV * NoV * (1.0 - a2) + a2) + NoV * sqrt(NoL * NoL * (1.0 - a2) + a2), 1e-5);
  vec3 F0 = mix(vec3(0.04), base, metal), F = F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
  vec3 b = mix(base, vec3(dot(base, vec3(0.2126, 0.7152, 0.0722))), 0.5);
  vec3 f = (1.0 - metal) * b / PI * (1.0 - F) + D * Vis * F * nrm;
  return f * NoL * lcol * I * 1e4 / (r2 + lrad * lrad) * mix(1.0, ao, 0.6);
}
float igShadow(vec3 P, vec3 N, float d, vec3 lp, float lrad){
  vec3 Lv = lp - P; float r = length(Lv); vec3 L = Lv / r;
  float span = min(r - lrad * 1.5, 600.0), sh = 1.0, j = ign(gl_FragCoord.xy + igTime * 60.0);
  vec3 S0 = P + N * (1.5 + 0.004 * d);
  for (int i = 0; i < 14; i++){
    float k = (float(i) + j) / 14.0, t = span * k * k;
    vec3 sp = project(S0 + L * t);
    if (sp.x < 0.0 || sp.x > 1.0 || sp.y < 0.0 || sp.y > 1.0) break;
    float ds = depthAt(vec2(sp.x, 1.0 - sp.y)), dz = sp.z - ds, thick = 6.0 + 0.012 * sp.z;
    if (dz > thick && dz < 160.0) { sh -= 0.2 * smoothstep(thick, thick * 2.5, dz); if (sh <= 0.0) break; }
  }
  return clamp(sh, 0.0, 1.0);
}
float igScatter(vec3 ro, vec3 rd, float tmax, vec3 lp, float fall){
  vec3 q = lp - ro; float s0 = dot(q, rd); float h = max(length(q - rd * s0), 1.0);
  return (atan((tmax - s0) / h) - atan(-s0 / h)) / h * exp(-h / fall);
}
// the jet: a white-hot core, a ragged orange body licked thin at its edge, a wisp of a tail
vec3 igFlame(vec3 rd, float sceneT, vec3 A, float i, float bw){
  float k = i < 0.5 ? igK : igK2, flen = i < 0.5 ? igFlen : igFlen2, time = igTime, bst = i < 0.5 ? igBurst : igBurst2;
  float t, s, h; igClosest(rd, A - vec3(0.0, 0.0, 1.0), igDir, flen * 1.3, t, s, h);
  float sn = clamp(s / max(flen, 1.0), 0.0, 1.3);
  float tc, sc, hc; igClosest(rd, A - vec3(0.0, 0.0, 9.0), igDir, flen * 1.15, tc, sc, hc);
  float snc = clamp(sc / max(flen, 1.0), 0.0, 1.15);
  float r = 23.0 * bw * (1.0 + 0.35 * sn) * (1.0 - 0.72 * smoothstep(0.35, 1.0, sn)) * (0.75 + 0.25 * k);
  float occ = smoothstep(-25.0, 5.0, sceneT - t);
  float n = igF(vec2(s * 0.03 - time * 6.0 + i * 13.0, h / r * 1.6 + time * 1.7));
  float n2 = igF(vec2(s * 0.08 - time * 11.0 + i * 7.0, h / r * 3.0 - time * 2.3));
  float n3 = igF(vec2(s * 0.16 - time * 15.0 + i * 3.0, h / r * 4.5 - time * 3.0));
  float body = exp(-pow(h / (r * (0.85 + 0.35 * n)), 2.6)) * smoothstep(0.0, 0.06, sn) * (1.0 - smoothstep(0.80, 1.08, sn));
  body *= smoothstep(0.0, 0.35, body - 0.3 * (n3 - 0.45) * smoothstep(0.35, 0.9, h / r));
  float wisp = exp(-pow((h - 1.0) / (3.2 + 2.0 * n2), 2.0)) * smoothstep(0.62, 0.9, sn) * (1.0 - smoothstep(1.02, 1.26, sn + 0.12 * (n - 0.5)));
  float core = exp(-pow(hc / (r * (0.34 + 0.12 * n2)), 2.0)) * exp(-snc * 1.4) * smoothstep(0.85, 0.42, snc + 0.3 * (n - 0.5));
  float tongues = smoothstep(0.45, 0.75, n2) * exp(-pow(h / (r * 1.25), 4.0)) * smoothstep(0.25, 0.7, sn);
  float tip = 1.0 - smoothstep(0.78, 1.18, sn + 0.3 * (n - 0.5));
  float hot = pow(max(1.0 - sn, 0.0), 1.2);
  float hr = clamp(h / r, 0.0, 1.0);
  vec3 c = core * vec3(1.0, 0.9, 0.58) * 2.4 + wisp * vec3(1.0, 0.56, 0.28) * 0.42
         + body * mix(mix(vec3(1.0, 0.62, 0.16), vec3(1.0, 0.26, 0.04), smoothstep(0.35, 0.9, hr)), vec3(1.0, 0.7, 0.3), hot * 0.5) * (1.1 + 1.4 * n) * tip * 1.3
         + tongues * vec3(1.0, 0.36, 0.06) * 2.2 * tip * (1.0 - smoothstep(0.7, 1.0, sn))
         + exp(-pow(h / (r * 0.4), 2.0)) * exp(-sn * 14.0) * vec3(0.35, 0.55, 1.0) * 1.5 * (1.0 - k);
  return c * occ * (k * 1.3 + bst * 0.35 + igPilot * 0.05 * step(0.001, k + bst));
}
vec3 ignition(vec2 ti, vec2 uv, vec3 rd, float d, float tHit){
  float k = igK, burst = igBurst, pilot = igPilot, time = igTime, fk = k + 0.5 * burst;
  vec2 pp = ti * vec2(1920.0, 1080.0);
  vec3 warm = vec3(1.0, 0.40, 0.12), o = vec3(0.0), fo = vec3(0.0);   // fo: the light on the floor (held under the copy); fire is deep orange
  float flick = 1.0 + 0.1 * (2.0 * igF(vec2(time * 6.0, 3.1)) - 1.0);   // a flicker of 10 %
  if (d < far) {
    vec3 P = worldAt(uv, d), V = -rd;
    vec3 N = normalize(texture(tNormal, ti).rgb * 2.0 - 1.0); if (any(isnan(N))) N = vec3(0.0, 0.0, 1.0);
    vec3 orm = texture(tOrm, ti).rgb, base = toLin(texture(tBase, ti).rgb);
    float isFloor = smoothstep(0.90, 0.97, N.z) * (1.0 - smoothstep(4.0, 14.0, P.z));
    if (isFloor > 0.0) { vec3 nb = textureLod(tNormal, ti, 3.0).rgb * 2.0 - 1.0; if (length(nb) > 0.2) N = normalize(mix(N, normalize(nb), isFloor)); orm.g = mix(orm.g, max(textureLod(tOrm, ti, 4.0).g, 0.34), isFloor); }
    float letters = smoothstep(880.0, 940.0, d) * smoothstep(1450.0, 1380.0, d) * smoothstep(70.0, 110.0, P.z) * (1.0 - smoothstep(230.0, 250.0, P.z));
    float I = (k * 33.0 + burst * 24.0 + pilot * 1.2) * flick;
    // the fire's own light, two points along each jet, with a short shadow march; it dies fast with distance (the far
    // walls stay night); on the wet floor it is a rippled orange column under the jet
    float rip = 0.15 + 1.5 * smoothstep(0.4, 0.62, igF(pp / vec2(mix(60.0, 22.0, smoothstep(820.0, 980.0, pp.y)), 3.0) + vec2(time * 0.15, 0.0)));
    vec3 fl = 0.15 * (1.0 - 0.25 * smoothstep(740.0, 800.0, pp.y) - 0.2 * smoothstep(850.0, 950.0, pp.y)) * mix(vec3(0.9, 0.70, 0.52), vec3(1.0, 0.38, 0.14), smoothstep(780.0, 930.0, pp.y)) * rip
            * (1.0 + 1.5 * exp(-pow((pp.x - 470.0) / 50.0, 2.0)) * smoothstep(700.0, 780.0, pp.y));
    for (int i = 0; i < 2; i++){
      float ki = i == 0 ? k : igK2, bi = i == 0 ? burst : igBurst2, fli = i == 0 ? igFlen : igFlen2;
      float fki = 1.0 + 0.1 * (2.0 * igF(vec2(time * 6.0 + float(i) * 3.7, 3.1 + float(i) * 5.3)) - 1.0), Ii = (ki * 33.0 + bi * 24.0 + pilot * 1.2 * step(0.001, ki + bi)) * fki;
      vec3 l1 = igNoz[i] + igDir * (24.0 + fli * 0.15), l2 = igNoz[i] + igDir * (40.0 + fli * 0.45);
      float sh = igShadow(P, N, d, l1, 20.0);
      vec3 c = (igShade(P, N, V, base, orm, l1, warm, Ii * 0.6, 18.0) + igShade(P, N, V, base, orm, l2, warm * vec3(1.0, 0.8, 0.7), Ii * 0.8, 60.0)) * (0.2 + 0.8 * sh) * (i == 0 ? 1.0 : 0.95);
      float ff = mix(exp(-max(length(P - l2) - 500.0, 0.0) / 260.0), 1.0, isFloor);
      o += c * (1.0 - isFloor) * ff; fo += c * fl * isFloor;
    }
    // the name keyed by the burn: a broad peach light low in front of the letters, strongest by the jet
    vec3 kp = camPos + camF * igKey.x + camR * igKey.y + camU * igKey.z;
    float nearK = (1.0 - isFloor) * (1.0 - smoothstep(1350.0, 1500.0, d));
    vec2 hq = (pp - vec2(560.0, 470.0)) / 420.0;   // the hot spot at the foot of the G and H, reaching on to the T; CIRCUIT fades out
    vec2 tq = (pp - vec2(797.0, 381.0)) / 16.0; float smudge = 1.0 - exp(-dot(tq, tq));
    o += igShade(P, N, V, base, orm, kp, vec3(1.0, 0.46, 0.2), 80.0 * (k + 0.4 * burst) * flick, 160.0) * max(letters, 0.3 * nearK) * mix(0.8, 1.0, smoothstep(330.0, 420.0, pp.x)) * (1.0 + 0.5 * exp(-dot(hq, hq))) * (1.0 - smoothstep(760.0, 1500.0, pp.x)) * smudge;
    o += base * vec3(0.9, 0.34, 0.09) * 0.32 * fk * flick * letters * (1.0 + 0.6 * exp(-dot(hq, hq))) * (1.0 - smoothstep(820.0, 1300.0, pp.x)) * smudge;   // the letter faces   // the fire is far left: the name's right half stays silver
    // the exhaust's light reaching the foot of the name and the floor round the racer
    vec3 up = igShade(P, N, V, base, orm, igUp, vec3(1.0, 0.32, 0.09), (k * 60.0 + burst * 40.0) * flick, 120.0) * mix(exp(-max(length(P - igUp) - 450.0, 0.0) / 220.0), 1.0, isFloor);
    o += up * (1.0 - isFloor); fo += up * 0.4 * vec3(0.9, 0.55, 0.32) * isFloor;
    // near the viewer the column breaks into thin ripple glints; its core under the flame
    float gl = smoothstep(0.5, 0.78, igF(pp / vec2(26.0, 2.2))) * exp(-pow((pp.x - 470.0) / 80.0, 2.0)) * smoothstep(890.0, 1040.0, pp.y);
    float rc = 0.2 + 1.4 * smoothstep(0.4, 0.62, igF(pp / vec2(60.0, 3.0) + vec2(time * 0.15, 0.0)));
    fo += (vec3(1.0, 0.38, 0.14) * 0.22 * gl + vec3(1.0, 0.55, 0.28) * 0.06 * rc * exp(-pow((pp.x - 470.0) / 48.0, 2.0)) * smoothstep(700.0, 750.0, pp.y) * (1.0 - smoothstep(880.0, 980.0, pp.y))) * isFloor * fk;
    // the fin over the nozzle and the platform under the flame take the fire; the reflection runs up to the platform's lip
    { vec2 fq = (pp - vec2(755.0, 490.0)) / vec2(45.0, 28.0); o += vec3(0.020, 0.011, 0.007) * fk * exp(-dot(fq, fq)) * (1.0 - isFloor); }
    { vec2 pq = (pp - vec2(450.0, 660.0)) / vec2(260.0, 34.0); o += vec3(0.2, 0.085, 0.035) * exp(-pow(dot(pq, pq), 1.5)) * (1.0 - 0.75 * smoothstep(0.6, 0.64, igF(pp / vec2(60.0, 9.0) + 2.0))) * fk; }
    { vec2 lq = (pp - vec2(500.0, 682.0)) / vec2(95.0, 9.0); o += vec3(0.47, 0.22, 0.10) * exp(-dot(lq, lq)) * (0.6 + 0.8 * smoothstep(0.3, 0.7, igF(pp / vec2(60.0, 3.0)))) * fk; }
    // the flame's reflection on the wet floor past the lip: stretched down, broken by the puddles (held a little under the copy)
    { float sx = exp(-pow((pp.x - 545.0) / 95.0, 2.0)) * (0.45 + 0.85 * smoothstep(0.35, 0.7, igF(pp / vec2(40.0, 6.0) + vec2(0.0, time * 0.4))));
      float sy = smoothstep(684.0, 702.0, pp.y) * (1.0 - smoothstep(850.0, 920.0, pp.y));
      float left = mix(1.0, smoothstep(430.0, 470.0, pp.x), smoothstep(810.0, 840.0, pp.y));   // clear of the copy and its buttons below 830
      o += vec3(0.30, 0.095, 0.022) * sx * sy * fk * flick * left; }
    // the rear of the hull warmed by its own fire
    { vec2 nq = (pp - vec2(645.0, 555.0)) / vec2(115.0, 40.0); o += vec3(0.16, 0.04, 0.008) * fk * flick * exp(-dot(nq, nq)) * (1.0 - isFloor); }
  }
  // the copy keeps 4.5 to 1: the fire's light on the floor under the tagline held down, softly
  float tm = smoothstep(0.0, 70.0, pp.x) * smoothstep(620.0, 540.0, pp.x) * smoothstep(700.0, 760.0, pp.y) * smoothstep(890.0, 835.0, pp.y);
  o += fo * (1.0 - 0.6 * tm);
  // the flames themselves, the glow round them in the air, the licks over and under the nozzle
  for (int i = 0; i < 2; i++){
    vec2 fa = igNozS[i] * vec2(1920.0, 1080.0), fab = igTipS[i] * vec2(1920.0, 1080.0) - fa;
    float fu = dot(pp - fa, fab) / max(dot(fab, fab), 1.0), fw = dot(pp - fa, normalize(vec2(-fab.y, fab.x) + 1e-5));
    float bw = 0.72 + 0.62 * igF(vec2(fu * 3.5 - time * 4.5 + float(i) * 5.0, fw * 0.05 + time * 0.8));
    o += igFlame(rd, tHit, igNoz[i], float(i), bw) * (i == 0 ? 1.0 : 0.95);
    float ki = i == 0 ? k : igK2, bi = i == 0 ? burst : igBurst2, fli = i == 0 ? igFlen : igFlen2, lit = step(0.001, ki + bi);
    float fki = 1.0 + 0.1 * (2.0 * igF(vec2(time * 6.0 + float(i) * 3.7, 3.1 + float(i) * 5.3)) - 1.0);   // each engine flickers on its own
    o += warm * igScatter(camPos, rd, tHit, igNoz[i] + igDir * 30.0, 55.0) * (ki * 2.0 + bi * 3.5 + pilot * 0.3 * lit) * 0.15;
    // the far thruster sits behind the near pod from this camera: its fire shows as the haze it lights round and above the racer
    if (i == 1) o += warm * igScatter(camPos, rd, tHit, igNoz[i] + igDir * 45.0 + vec3(0.0, 0.0, 25.0), 150.0) * (ki * 2.0 + bi * 3.5 + pilot * 0.3 * lit) * 2.4 * fki;
    // one plume: a near-white core for the first stretch from the nozzle, licks rising off it toward the G, the nozzle's hot rim
    float fk3 = ki + 0.6 * bi, sideW = 1.0;
    if (i == 1) { float jt, js, jh; igClosest(rd, igNoz[i], igDir, fli, jt, js, jh); sideW = smoothstep(-20.0, 4.0, tHit - jt); }   // the far nozzle: the same burn, hidden by depth where the near pod or the hull is in front
    float cw = 8.0 * max(1.0 - fu / 0.85, 0.0) + 0.5;
    o += vec3(1.0, 0.9, 0.62) * 1.2 * fk3 * exp(-fw * fw / (2.0 * cw * cw)) * smoothstep(-0.02, 0.04, fu) * (1.0 - smoothstep(0.6, 0.85, fu)) * sideW;
    float lk = smoothstep(0.52, 0.85, igF(vec2(pp.x * 0.045 + float(i) * 3.0, pp.y * 0.03 + time * 3.2)));
    o += vec3(1.0, 0.32, 0.06) * 1.3 * fk3 * lk * smoothstep(-0.05, 0.12, fu) * (1.0 - smoothstep(0.6, 0.95, fu)) * smoothstep(10.0, 22.0, fw) * exp(-max(fw - 20.0, 0.0) / 55.0) * sideW;
    o += vec3(0.05, 0.028, 0.016) * fk3 * smoothstep(0.45, 0.8, igF(vec2(pp.x * 0.012, pp.y * 0.02 + time * 0.9))) * smoothstep(40.0, 90.0, fw) * exp(-max(fw - 90.0, 0.0) / 90.0) * (1.0 - smoothstep(0.5, 1.1, fu)) * sideW;
    { float rr = length(pp - fa); o += vec3(1.0, 0.35, 0.08) * 0.6 * exp(-pow((rr - 11.0) / 3.5, 2.0)) * (fk3 + 0.4 * smoothstep(0.75, 0.95, igPad) * (1.0 - ki)) * sideW; }
  }
  { float fk2 = k + 0.6 * burst;
    float na = igF(vec2(pp.x * 0.06, pp.y * 0.035) + vec2(time * 2.0, time * 6.0));
    vec2 a = (pp - vec2(590.0, 514.0) + vec2(0.0, 8.0 * (na - 0.5))) / vec2(36.0, 19.0), b = (pp - vec2(600.0, 605.0)) / vec2(28.0, 13.0);
    float puff = exp(-dot(a, a) * 1.6) * (0.65 + 0.35 * smoothstep(0.30, 0.62, na + 0.25 * smoothstep(525.0, 490.0, pp.y)));
    float tng = exp(-dot(b, b) * (1.6 - 1.2 * igF(pp * 0.09 + vec2(-time * 5.0, time * 3.0))));
    float fl2 = 0.8 + 0.4 * igF(vec2(time * 7.0, 1.7));
    float py = clamp((550.0 - pp.y) / 120.0, 0.0, 1.0);   // the plume: up from the nozzle behind the H, narrowing, its edges licking
    float pw = mix(30.0, 16.0, py) * (0.8 + 0.5 * igF(vec2(pp.y * 0.05 - time * 4.0, 2.0)));
    float plume = exp(-pow((pp.x - 580.0 - 14.0 * sin(pp.y * 0.05 - time * 5.0) * py) / pw, 2.0)) * smoothstep(430.0, 480.0, pp.y) * smoothstep(565.0, 545.0, pp.y)
                * smoothstep(0.3, 0.7, igF(vec2(pp.x * 0.04, pp.y * 0.03 + time * 3.5)) + 0.35 * (1.0 - py));
    float dw = exp(-pow((pp.x - 585.0 + 10.0 * sin(pp.y * 0.08 - time * 6.0)) / mix(18.0, 30.0, clamp((pp.y - 560.0) / 80.0, 0.0, 1.0)), 2.0)) * smoothstep(555.0, 575.0, pp.y) * smoothstep(645.0, 620.0, pp.y)
             * (0.5 + 0.7 * smoothstep(0.35, 0.75, igF(vec2(pp.x * 0.05 + time * 2.0, pp.y * 0.06 - time * 4.0))));
    o += (plume * mix(vec3(1.0, 0.62, 0.18), vec3(1.0, 0.3, 0.06), py) * 1.6 + dw * vec3(1.0, 0.45, 0.12) * 1.2) * fk2 * fl2 * 0.9; }
  // the hover pads: compact pads on the legs, a side light on the hull, a flat teal pool on the floor under each
  for (int i = 0; i < 6; i++) {
    vec2 dp = pp - igPuck[i].xy;
    o += vec3(0.08, 0.90, 0.86) * (exp(-dot(dp * vec2(0.085, 0.17), dp * vec2(0.085, 0.17))) * 1.8 + exp(-dot(dp * vec2(0.05, 0.08), dp * vec2(0.05, 0.08))) * 0.03) * igPad * igPuck[i].z;
  }
  for (int i = 0; i < 4; i++) {
    vec4 pb = i == 0 ? vec4(711.0, 641.0, 48.0, 6.0) : i == 1 ? vec4(858.0, 652.0, 52.0, 7.0) : i == 2 ? vec4(986.0, 631.0, 42.0, 5.0) : vec4(1168.0, 640.0, 46.0, 6.0);
    float ik = i == 0 ? 0.45 : i == 2 ? 0.9 : i == 3 ? 0.42 : 0.66;
    vec2 dq = (pp - pb.xy) / (pb.zw * 1.6);
    float nf = 0.7 + 0.6 * igF(pp / vec2(12.0, 5.0) + float(i) * 5.0);
    float ell = exp(-pow(dot(dq, dq), 1.6));
    float vy = dq.y / 2.6, vw = 1.0 - 0.85 * clamp(vy, 0.0, 1.0);
    float fan = ell * 1.4 + 0.3 * smoothstep(1.0, 0.35, abs(dq.x) / vw) * smoothstep(-0.1, 0.3, vy) * smoothstep(1.0, 0.45, vy);
    o += vec3(0.006, 0.55, 0.53) * igPad * 1.15 * fan * 1.35 * nf * ik;
  }
  return o * igOn;
}
void main(){
  vec2 ti = vec2(uv.x, 1.0 - uv.y);
  // r13b: the hero's slow push through depth: near things drawn smaller by push.x (the racer and the near floor most,
  // the far wall not at all), about push.yz; at 0 the frame is itself exactly
  if (push.x > 0.0) {
    vec2 pc = push.yz;
    float pn = clamp((2600.0 - depthAt(ti)) / 1800.0, 0.0, 1.0);
    vec2 t1 = clamp(pc + (ti - pc) / (1.0 - push.x * pn), vec2(0.0), vec2(1.0));
    pn = clamp((2600.0 - depthAt(t1)) / 1800.0, 0.0, 1.0);
    ti = clamp(pc + (ti - pc) / (1.0 - push.x * pn), vec2(0.0), vec2(1.0));
  }
  vec3 dark0 = toLin(sharpAt(tDark, ti)), dark = dark0;
  if (practicalK > 0.0) dark += toLin(texture(tPractical, ti).rgb) * practicalK;
  if (flickOn > 0.5) {
    vec3 s0 = texture(tSh0, ti).rgb, s1 = texture(tSh1, ti).rgb, s2 = texture(tSh2, ti).rgb, s3 = texture(tSh3, ti).rgb;
    // share6 is at the plates' full size and read texel by texel: its blue is the claim map (1 + the part that takes a
    // pixel whole: a fixture's own glow and its reflection; 0 elsewhere), so the edge between a fixture and the rest is
    // sharp
    vec4 t6 = texelFetch(tSh6, clamp(ivec2(ti * vec2(textureSize(tSh6, 0))), ivec2(0), textureSize(tSh6, 0) - 1), 0);
    vec3 s4 = texture(tSh4, ti).rgb, s5 = texture(tSh5, ti).rgb, s6 = vec3(t6.rg, 0.0);
    float own = floor(t6.b * 255.0 + 0.5);
    float on = dot(s0, shW[0]) + dot(s1, shW[1]) + dot(s2, shW[2]) + dot(s3, shW[3]) + dot(s4, shW[4]) + dot(s5, shW[5]) + dot(s6, shW[6]);
    float parts = dot(s0 + s1 + s2 + s3 + s4 + s5 + s6, vec3(1.0));
    on += restW * max(0.0, 1.0 - parts);
    if (own > 0.5) { int k = int(own) - 1; on = shW[k / 3][k - (k / 3) * 3]; }
    vec3 litD = toLin(sharpAt(tLit, ti));
    // (all on is the lit plate itself, not its trip through the tables)
    if (curveOn > 0.5) { vec3 sd = cInv(dark0), sl = cInv(litD); dark += mix(cFwd(sd + max(sl - sd, 0.0) * on) - dark0, max(litD - dark0, 0.0), smoothstep(0.97, 1.0, on)); }
    else dark += max(litD - dark0, 0.0) * on;
  }
  vec3 add = vec3(0.0), surf = vec3(0.0);   // surf: the lamp's light on the surfaces when it is carried by the render
  float d = depthAt(ti);
  vec3 ray = camF + camR * (uv.x * 2.0 - 1.0) * tanHalf.x + camU * (uv.y * 2.0 - 1.0) * tanHalf.y;
  float rl = length(ray); vec3 rd = ray / rl;
  float tHit = min(d, far) * rl;
  if (lampPow > 0.0) {
    if (d < far) {
      vec3 P = worldAt(uv, d);
      vec3 N = normalize(texture(tNormal, ti).rgb * 2.0 - 1.0);
      vec3 orm = texture(tOrm, ti).rgb;
      vec3 base = toLin(texture(tBase, ti).rgb);
      vec3 V = -rd;
      // the lamp where it is, from the passes; the base colour taken toward grey (the base pass reads bluer than the
      // render's clear-coated paint: a navy hull under the lamp)
      vec3 kd, ks, rkd, rks;
      lampLight(P, N, V, base, orm, d, lampPos, lampDir, lampSpot, lampCone, lampRad, lampPow, lampCol, kd, ks);
      vec3 grey = kd * mix(base, vec3(dot(base, vec3(0.2126, 0.7152, 0.0722))), 0.75) + ks;
      if (transferOn > 0.5) {
        // an added light on top of the render: the render's own response to its lamp at rest (its last frame minus the
        // dark frame), carried per pixel by how this lamp differs from that one in the model, so the hull keeps its warm
        // black, the canopy its glass and the bell its bounce; where the rest lamp did not reach, the model alone
        lampLight(P, N, V, base, orm, d, restPos, restDir, 1.0, restCone, restRad, restPow, restCol, rkd, rks);
        vec3 gbase = mix(base, vec3(dot(base, vec3(0.2126, 0.7152, 0.0722))), 0.75);
        const vec3 Y = vec3(0.2126, 0.7152, 0.0722);
        vec3 rest = rkd * base + rks, here = kd * base + ks;
        vec3 restT = pow(rest / (1.0 + 0.55 * rest), vec3(restGamma));
        vec3 hereT = pow(here / (1.0 + 0.55 * here), vec3(lampGamma));
        // the share of each picture's light that is the lamp's reflection (specular) rather than its diffuse light
        float fsR = dot(rks, Y) / max(dot(rest, Y), 1e-6), fsH = dot(ks, Y) / max(dot(here, Y), 1e-6);
        vec3 restD = restT * (1.0 - fsR), restS = restT * fsR, hereD = hereT * (1.0 - fsH), hereS = hereT * fsH;
        vec3 resp = max(toLin(sharpAt(tAnchor, ti)) - dark0, 0.0);
        // the render's light, its diffuse and its reflection each scaled by the model's change (exactly the render with
        // the lamp at rest: an old highlight fades as the lamp leaves), plus the model's own light where the lamp now
        // reaches what the rest lamp did not (a new highlight, a newly lit face; diffuse with the base taken toward grey)
        vec3 gd = clamp((hereD + 0.003) / (restD + 0.003), 0.0, 6.0), gs = clamp((hereS + 0.003) / (restS + 0.003), 0.0, 6.0);
        vec3 greyD = kd * gbase, restGreyD = rkd * gbase;
        vec3 greyDT = pow(greyD / (1.0 + 0.55 * greyD), vec3(lampGamma)), restGreyDT = pow(restGreyD / (1.0 + 0.55 * restGreyD), vec3(restGamma));
        float coveredD = smoothstep(0.004, 0.04, dot(restD, Y)), coveredS = smoothstep(0.004, 0.04, dot(restS, Y));
        // what the model's diffuse at rest explains, and the render's soft light beyond it (the bell's bounce, the glass),
        // follow the lamp like diffuse light; the render's bright excess is a reflection of the lamp the model does not
        // hold (a highlight on clear coat or polished metal): it fades as the lamp leaves its rest
        vec3 respD = min(resp, restD), respX = resp - respD;
        vec3 respSoft = respX * min(1.0, 0.05 / max(dot(respX, Y), 1e-4)), respHi = respX - respSoft;   // capped by brightness, colour kept
        float fade = exp(-length(lampPos - restPos) / 70.0);
        surf = (respD + respSoft) * gd + respHi * fade
             + max(greyDT - restGreyDT, 0.0) * (1.0 - coveredD) + max(hereS - restS, 0.0) * (1.0 - coveredS);
      } else add += kd * base + ks;
    } else if (transferOn > 0.5) {
      // (r13b1) no surface in the passes (the roof fan's grille onto the sky): the render's own air there as it is, as on
      // the surfaces round it; without it the grille stood black against the lamp's glow, a dark fan over the roof lamp
      surf = max(toLin(sharpAt(tAnchor, ti)) - dark0, 0.0) * exp(-length(lampPos - restPos) / 250.0);
    }
    // the room's haze lit by the lamp (occluded by whatever the ray hits), and the bulb's glare
    float sc = inscatter(camPos, rd, tHit, lampPos);
    add += lampCol * lampPow * haze * sc;
    vec3 lp = project(lampPos);
    if (lp.z > 0.0) {
      vec2 dl = (uv - lp.xy) * vec2(tanHalf.x / tanHalf.y, 1.0);
      float r2s = dot(dl, dl);
      float vis = step(lp.z, depthAt(vec2(lp.x, 1.0 - lp.y)) + 4.0) * mix(1.0, max(dot(normalize(camPos - lampPos), lampDir), 0.0), lampSpot);
      float px = bulbRad / (lp.z * tanHalf.y * 2.0);   // bulb radius in screen units
      add += lampCol * vis * glare * (smoothstep(px * 1.15, px * 0.6, sqrt(r2s)) * 9.0 + exp(-r2s / (px * px * 12.0)) * 0.6 + exp(-r2s / 0.004) * 0.025);
    }
    add = add / (1.0 + 0.55 * add);
    // the render's tone curve: its dim light sits lower and its bright light higher than a straight add (lamp-match fits it)
    add = pow(add, vec3(lampGamma));
    { // the lamp brighter (owner 12-05, 'raise way more'): the full factor where its light is faint (it reaches further and
      // shows the darker parts of the set), rolling off where it is already bright so the letters and the paint keep detail
      float Ls = dot(surf, vec3(0.2126, 0.7152, 0.0722));
      add += surf * lampExp / (1.0 + (lampExp - 1.0) * Ls / 0.45); }
  }
  // the entrance: ahead of the fronts the hall is black; at a front the lit room and a travelling light show through a
  // soft, grainy band; specks (the room's own lamps, rivets and puddles) ignite just ahead of it; the lamps it passes glow
  // a moment; a sweep leaves the room dark behind it, the last front leaves it at its dark state (and the lamp)
  float bandG = 0.0;
  if (waveOn > 0.5) {
    // (r13d: a pixel with no surface in the passes, the roof fan's grille onto the sky, stands where the wall round it
    // does, so the fronts pass it with the wall: placed at the far end it was never reached and stayed black, a dark fan)
    vec3 Pw = d < far ? worldAt(uv, d) : camPos + rd * 2600.0;
    vec3 lit = hasLit > 0.5 ? toLin(sharpAt(tLit, ti)) : dark * 6.0;
    float lum = dot(lit, vec3(0.2126, 0.7152, 0.0722));
    float fixture = smoothstep(0.18, 0.75, lum);
    vec3 orm = texture(tOrm, ti).rgb;
    vec3 N = normalize(texture(tNormal, ti).rgb * 2.0 - 1.0);
    float floorness = smoothstep(0.82, 0.97, N.z);  // the wet floor takes a front as highlights, not as a wash
    float glossy = 1.0 - smoothstep(0.08, 0.35, orm.g);
    vec3 base = toLin(texture(tBase, ti).rgb);
    vec3 reveal = max(lit - dark, 0.0) * mix(1.0, 0.22, floorness);
    float n = hash(floor(gl_FragCoord.xy * 0.5) + 31.7);
    float j = ign(gl_FragCoord.xy + seed * 5.0);
    float tEnd = min(tHit, 4500.0);
    vec3 wave = vec3(0.0);
    float keepPassed = 0.0;
    for (int k = 0; k < NW; k++) {
      if (wR[k] < -1e5) continue;
      if (wType[k] > 0.5) {
        // a beam: the room inside its cone (the lit render) and its own light on the surfaces, shadowed
        if (d < far && wPow[k] > 0.0) {
          vec3 kdB, ksB;
          lampLight(Pw, N, -rd, base, orm, d, wF0[k], wDir[k], 1.0, wCone[k], 30.0, wPow[k], vec3(1.0, 0.86, 0.68), kdB, ksB);
          float inB = smoothstep(wCone[k].y, wCone[k].x, dot(normalize(Pw - wF0[k]), wDir[k]));
          wave += kdB * mix(base, vec3(dot(base, vec3(0.2126, 0.7152, 0.0722))), 0.4) + ksB;
          wave += reveal * inB * min(1.0, wPow[k] / 3.0e5) * 0.55;
        }
        // its shaft: light scattered toward the camera inside the cone, along the view ray up to the surface
        if (wHaze[k] > 0.0) {
          float sh = 0.0;
          for (int i = 0; i < 20; i++) {
            float t = (float(i) + j) / 20.0 * tEnd;
            vec3 v = camPos + rd * t - wF0[k]; float r = length(v);
            sh += smoothstep(wCone[k].y, wCone[k].x, dot(v / r, wDir[k])) / (1.0 + r * r * 7e-6) * smoothstep(0.0, 200.0, t);
          }
          wave += vec3(1.0, 0.84, 0.62) * sh / 20.0 * tEnd * wHaze[k] * wPow[k] / 3.0e5;
        }
        continue;
      }
      float x = (wR[k] - length(Pw - wF0[k])) / wW[k];   // > 0: the front has passed; < 0: not yet
      float band = exp(-x * x);
      float rim = exp(-pow((x + 0.55) / 0.22, 2.0));       // the leading edge: a thinner, brighter line ahead of the band
      float passed = smoothstep(-0.35, 1.2, x);
      keepPassed = max(keepPassed, passed * wKeep[k]);
      wave += reveal * ((band * 0.8 + rim * 1.1 * wEarly[k]) * wNear[k] + fixture * passed * exp(-max(x, 0.0) / waveDecay) * mix(0.3, 0.9, wKeep[k]));
      if (d < far && wPow[k] > 0.0) {
        vec3 shL = shadeAt(Pw, N, -rd, base, max(orm.g, 0.05), orm.b, wL[k], 140.0) * vec3(1.0, 0.8, 0.58) * wPow[k] * mix(1.0, orm.r, 0.6);
        wave += shL * (mix(0.05, 0.2, wKeep[k]) + band + rim) * mix(1.0, 1.8, floorness);
      }
      // the air catches the front: a curtain of warm haze where each view ray crosses the travelling shell
      if (wHaze[k] > 0.0) {
        float hz = 0.0;
        for (int i = 0; i < 10; i++) {
          float t = (float(i) + j) / 10.0 * tEnd;
          float q = (wR[k] - length(camPos + rd * t - wF0[k])) / (wW[k] * 0.45);
          hz += exp(-q * q) * smoothstep(0.0, 300.0, t);
        }
        wave += vec3(1.0, 0.74, 0.46) * hz / 10.0 * tEnd * wHaze[k];
      }
      // specks: stable per pixel, a thin shell just ahead of the front, mostly the room's lamps and gloss, warm
      float ahead = smoothstep(-2.6, -1.1, x) * (1.0 - smoothstep(-0.9, 0.3, x));
      float speck = step(1.0 - (0.0004 + 0.02 * fixture) * (1.0 - glossy), fract(n + float(k) * 0.37)) * ahead;   // (none on glossy surfaces: on the wet floor they read as glitter)
      wave += speck * vec3(1.0, 0.78, 0.5) * (lum * 2.5 + 0.35);
      // the seed: a glow where the front starts, growing as it leaves
      vec2 ds = (uv - wSeed[k]) * vec2(tanHalf.x / tanHalf.y, 1.0);
      if (wGlow[k] > 0.0) {
        float sr = 0.03 + wR[k] / 9000.0;
        wave += vec3(1.0, 0.72, 0.42) * wGlow[k] * (exp(-dot(ds, ds) / (sr * sr)) * 0.9 + exp(-dot(ds, ds) / (sr * sr * 16.0)) * 0.1);
      }
      // light shafts: from each pixel toward the front's origin, the share of the way that crosses lit space (surfaces
      // inside the sphere the front has reached): open gaps let the light through, the racer and the gantries cast streaks
      if (wShaft[k] > 0.0) {
        float sh = 0.0;
        for (int i = 0; i < 16; i++) {
          vec2 su = mix(uv, wSeed[k], (float(i) + j) / 16.0 * 0.6);
          float dS = depthAt(vec2(su.x, 1.0 - su.y));
          float sS = length(worldAt(su, min(dS, far)) - wF0[k]);
          sh += smoothstep(wW[k] * 0.6, -wW[k] * 0.4, sS - wR[k]);
        }
        float fall = exp(-length(ds) * 1.6);
        wave += vec3(1.0, 0.7, 0.4) * (sh / 16.0) * fall * wShaft[k] * (0.4 + band);
      }
      bandG = max(bandG, band + rim);
    }
    // the fronts' light stays in the warm palette by hue: anything not warm (red >= green >= blue) is set to the same
    // luminance in a warm tint (a teal from a metallic floor, a blue fixture), and the dark state loses its blue cast
    float Yw = dot(wave, vec3(0.2126, 0.7152, 0.0722));
    vec3 warmT = vec3(1.0, 0.76, 0.52) / 0.8091;
    float isWarm = step(wave.g, wave.r) * step(wave.b, wave.g);
    wave = mix(Yw * warmT, wave, isWarm * 0.7);
    dark.b = min(dark.b, dark.g);
    dark *= keepPassed;
    add *= keepPassed;
    add += wave;
    // the last front goes through the camera: one soft breath of exposure, then the dark and the lamp
    add += (dark + lit * 0.35) * waveBreath;
  }
  // the title's ground: the lowest third of the frame is held a little darker, lamp and all
  vec3 col = dark + add;
  if (anchorK > 0.0) col = mix(col, dark + max(toLin(sharpAt(tAnchor, ti)) - dark0, 0.0) * anchorPow, anchorK);
  if (igOn > 0.0) col = col * (1.0 + 0.15 * igBurst * igOn + 0.1 * igBurst2 * igOn) * (1.0 - 0.1 * (igK + 0.3 * igBurst) * igOn * smoothstep(1000.0, 1200.0, ti.x * 1920.0)) + ignition(ti, uv, rd, d, tHit);   // the ignition, the entrance's last beat
  vec3 c = toSrgb(clamp(col * (1.0 - shade * smoothstep(0.36, 0.0, uv.y)), 0.0, 1.0));
  if (harbour > 0.5) c = harbourGrade(c);
  // film grain, finest where the image is mid-grey
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c += (hash(gl_FragCoord.xy + seed * 113.0) - 0.5) * grain * (1.0 + 2.2 * bandG) * (0.35 + 0.65 * smoothstep(0.0, 0.4, l) * (1.0 - smoothstep(0.6, 1.0, l)));
  o = vec4(c, 1.0);
}`;

// One context for every landing. A set is a folder of passes (dark, base, normal, depth, orm, view.json); load() keeps
// two sets on the GPU (the current one and the next); use() switches between loaded sets.
//   const r = createRelight(canvas, { low, freeze, report });
//   await r.load('landings/N/'); r.use('landings/N/'); r.draw({ u, v, power, lift }, T, dt); r.dispose()
const LAMP_COL = [1.0, 0.8, 0.58];
// the ignition's geometry in the hero set's frame (cm): the racer's two thrusters (its model's units x 100, offset 0, 2, 13,
// 8 cm aft), the jet's direction (aft, a little outward and down), the exhaust's light at the foot of the name, the key
// light on the name (camera-relative: forward, right, up), the pads' lights in frame px (x, y, strength)
const IGN = (() => {
  const R2W = (p) => [p[0] * 100 + 8, p[1] * 100 + 2, p[2] * 100 + 13];
  const d = [-1, 0.5, -0.12], l = Math.hypot(...d);
  return { noz: [R2W([-3.105, 1, 0.53]), R2W([-3.105, -1, 0.53])], dir: d.map((v) => v / l), up: [-880, -83, 200], key: [700, -300, -60],
    pucks: [[718, 600, 1.0], [858, 604, 0.9], [990, 600, 0.8], [992, 575, 0.7], [1104, 604, 0.6], [1172, 601, 0.9]] };
})();
const HARBOUR = new URLSearchParams(location.search).get('harbour') === '0' ? 0 : 1;   // r18: the harbour grade (?harbour=0 off)
export function createRelight(canvas, { low = false, freeze = false, report = () => {} } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no WebGL2');
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const U = {}; const u = (n) => (U[n] ??= gl.getUniformLocation(prog, n));
  const NAMES = ['dark', 'base', 'normal', 'depth', 'orm'];
  NAMES.forEach((n, i) => gl.uniform1i(u(`t${n[0].toUpperCase()}${n.slice(1)}`), i));
  gl.uniform1i(u('tLit'), 5); gl.uniform1i(u('tPractical'), 6); gl.uniform1i(u('tAnchor'), 7);
  for (let i = 0; i < 7; i++) gl.uniform1i(u(`tSh${i}`), 10 + i);   // (unit 9 is the upload scratch)
  gl.uniform1i(u('tCurve'), 8);
  gl.uniform3fv(u('lampCol'), LAMP_COL);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!disposed) report('light: WebGL context lost'); });   // giving it up for the drive is not an error

  const url = (f) => new URL(ver(f), document.baseURI);
  const blob = (f) => fetch(url(f)).then((r) => { if (!r.ok) throw new Error(`${f} ${r.status}`); return r.blob(); });
  const bitmap = (b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const pixels = (bm) => { const c = new OffscreenCanvas(bm.width, bm.height); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height).data; };
  const sets = new Map();   // dir -> { meta, tex, W, H, depthPx, normalPx, used }
  let cur = null, disposed = false;

  // lit: the set's lit pass (the hero's wave); anchor: the picture the render's lamp made of this view (the clip's last
  // frame at a landing; at the hero, J1's first frame set into the wide view), on its own unit;
  // practical: the set has a practical layer (from landings.json, so nothing is fetched that is not there)
  // the flicker's curve (flicker.json 'curve': scene-linear knots and the display value per channel at each) as a 512 x 2
  // half-float table: row 0 display -> scene-linear, row 1 log2 scene-linear -> display
  function curveTex(curve) {
    const N = 512, s = curve.s, d = curve.d, lo = Math.log2(s[0]), hi = Math.log2(s[s.length - 1]);
    const at = (x, xs, ys) => { if (x <= xs[0]) return ys[0] * (xs[0] > 0 ? Math.max(0, x) / xs[0] : 1); for (let i = 1; i < xs.length; i++) if (x <= xs[i]) { const k = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1); return ys[i - 1] + (ys[i] - ys[i - 1]) * k; } return ys[ys.length - 1]; };
    const px = new Float32Array(N * 2 * 4);
    for (let c = 0; c < 3; c++) {
      // the inverse stops where the curve's top goes flat (the display clipped): a clipped value maps to the lowest
      // scene-linear value that reaches it, not the highest knot (that blew a clipped fixture up in a partial state)
      const mx = Math.max(...d[c]), k = d[c].findIndex((v) => v >= mx - 1e-6) + 1;
      const ys = d[c].slice(0, k).map((v, i) => v + i * 1e-7), xs = s.slice(0, k);   // strictly increasing
      for (let i = 0; i < N; i++) {
        const dv = i / (N - 1);
        px[i * 4 + c] = at(dv, ys, xs);                              // display -> scene-linear (stored as it is: interpolating its log near black was wrong by percents)
        const sv = 2 ** (lo + ((hi - lo) * i) / (N - 1));
        px[(N + i) * 4 + c] = at(sv, s, d[c]);                      // scene-linear -> display
      }
    }
    for (let i = 0; i < N * 2; i++) px[i * 4 + 3] = 1;
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, N, 2, 0, gl.RGBA, gl.FLOAT, px);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { t, lo, hi };
  }
  async function load(dir, { lit = false, anchor = null, practical = false, shares = 0, curve = null, sharesAfter = null } = {}) {
    if (sets.has(dir)) return sets.get(dir).ready;
    const set = { dir, used: performance.now() };
    sets.set(dir, set);
    set.ready = (async () => {
      const meta = await fetch(url(`${dir}view.json`)).then((r) => r.json());
      const names = lit ? [...NAMES, 'lit'] : NAMES;
      const bms = await Promise.all(names.map((n) => blob(`${dir}${n}.webp`).then(bitmap)));
      const anc = anchor ? await blob(anchor).then(bitmap).catch(() => null) : null;
      // the practical layer, where the landing has one
      const prac = practical ? await blob(`${dir}practical.webp`).then(bitmap).catch(() => null) : null;
      if (disposed) return set;
      // each picture goes up from its own bytes, one per task: an ImageBitmap uploaded with no colour conversion took
      // the slow path on the GPU (2.8 s in one texImage2D at a landing's first arrival); the bytes are read once
      // (depth and normal are needed on the CPU anyway), on a spare unit, so the set being drawn keeps its bindings
      const up = (bm, filter) => {
        const px = pixels(bm), t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bm.width, bm.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
        return { t, px };
      };
      const yieldTask = () => new Promise((r) => setTimeout(r, 0));
      const tex = [];   // the set is usable (use()) only once every picture is up
      for (let i = 0; i < bms.length; i++) {
        const { t, px } = up(bms[i], names[i] === 'depth' ? gl.NEAREST : gl.LINEAR);
        tex.push(t);
        if (names[i] === 'depth') set.depthPx = px;
        if (names[i] === 'normal') set.normalPx = px;
        await yieldTask();
        if (disposed) return set;
      }
      if (prac) { set.practical = up(prac, gl.LINEAR).t; prac.close?.(); }
      if (anc) { set.anchorTex = up(anc, gl.LINEAR).t; anc.close?.(); }

      set.tex = tex;
      set.meta = meta; set.W = bms[3].width; set.H = bms[3].height;
      set.hasLit = !!lit; set.anchor = !!set.anchorTex;
      bms.forEach((b) => b.close?.());
      if (cur) bind(cur);
      // the flicker's share images come after: the hero is usable (and the first load done) before they are fetched
      if (shares) set.sharesReady = (async () => {
        if (sharesAfter) await sharesAfter;   // not part of the first load: they are needed only when the visitor leaves the hero
        const sb = await Promise.all(Array.from({ length: shares }, (_, i) => blob(`${dir}share${i}.webp`).then(bitmap))).catch(() => null);
        if (!sb || disposed) return false;
        const tx = []; for (const b of sb) { tx.push(up(b, gl.LINEAR).t); b.close?.(); await yieldTask(); }
        if (curve?.s && curve?.d) set.curve = curveTex(curve);
        set.shareTex = tx; if (cur === set) bind(set); lastKey = '';
        return true;
      })();
      // two sets on the GPU at most: drop the least recently used one
      const live = [...sets.values()].filter((s) => s.tex && s !== set && s !== cur).sort((a, b) => a.used - b.used);
      while (sets.size > 2 && live.length) { const old = live.shift(); old.tex.forEach((t) => gl.deleteTexture(t)); if (old.practical) gl.deleteTexture(old.practical); if (old.anchorTex) gl.deleteTexture(old.anchorTex); old.shareTex?.forEach((t) => gl.deleteTexture(t)); if (old.curve) gl.deleteTexture(old.curve.t); sets.delete(old.dir); }
      return set;
    })();
    return set.ready;
  }
  function bind(set) {
    set.tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, set.practical ?? null);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, set.anchorTex ?? null);
    for (let i = 0; i < 7; i++) { gl.activeTexture(gl.TEXTURE10 + i); gl.bindTexture(gl.TEXTURE_2D, set.shareTex?.[i] ?? null); }
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, set.curve?.t ?? null);
    gl.uniform1f(u('curveOn'), set.curve ? 1 : 0);
    gl.uniform1f(u('harbour'), HARBOUR);
    if (set.curve) gl.uniform2f(u('curveLog'), set.curve.lo, set.curve.hi);
    const m = set.meta;
    gl.uniform2f(u('texSize'), set.W, set.H);
    gl.uniform3fv(u('camPos'), m.pos); gl.uniform3fv(u('camF'), m.forward); gl.uniform3fv(u('camR'), m.right); gl.uniform3fv(u('camU'), m.up);
    gl.uniform2f(u('tanHalf'), m.tanHalfX, m.tanHalfY);
    gl.uniform1f(u('near'), m.near); gl.uniform1f(u('far'), m.far);
    gl.uniform1f(u('hasLit'), set.hasLit ? 1 : 0);
  }
  function use(dir) {
    const set = sets.get(dir);
    if (!set?.tex) return false;
    set.used = performance.now();
    if (cur !== set) { cur = set; bind(set); lamp.P = null; lastKey = ''; }
    return true;
  }

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function surface(set, su, sv) {
    const { W, H, depthPx, normalPx, meta: m } = set;
    const x = Math.min(W - 1, Math.max(0, Math.floor(su * W))), y = Math.min(H - 1, Math.max(0, Math.floor(sv * H))), i = (y * W + x) * 4;
    const q = depthPx[i] * 256 + depthPx[i + 1];
    const d = q >= 65535 ? m.far : m.near * 2 ** ((q / 65535) * Math.log2(m.far / m.near));
    const nx = su * 2 - 1, ny = 1 - sv * 2;
    const dir = [0, 1, 2].map((k) => m.forward[k] + m.right[k] * nx * m.tanHalfX + m.up[k] * ny * m.tanHalfY);
    let N = [0, 1, 2].map((k) => normalPx[i + k] / 127.5 - 1); const l = Math.hypot(...N) || 1; N = N.map((v) => v / l);
    return { d, dir, N };
  }
  // the lamp: off the surface under the pointer by `lift`, never deeper into the room than MAXD (planar cm)
  const MAXD = 1350, MIND = 220;
  function lampTarget(set, su, sv, lift) {
    const m = set.meta, pos = m.pos, F = m.forward;
    const s = surface(set, clamp(su, 0, 1), clamp(sv, 0, 1));
    const d = Math.min(s.d, MAXD + lift);
    const P = s.dir.map((v, k) => pos[k] + v * d);
    const out = s.d <= MAXD + lift ? P.map((v, k) => v + s.N[k] * lift) : s.dir.map((v, k) => pos[k] + v * MAXD);
    const z = dot(out.map((v, k) => v - pos[k]), F);
    const mind = Math.min(MIND, 0.5 * s.d);
    if (z < mind) for (let k = 0; k < 3; k++) out[k] += F[k] * (mind - z);
    out[2] = Math.max(out[2], 18);
    return out;
  }
  const project = (set, P) => { const m = set.meta, d = P.map((v, k) => v - m.pos[k]); const z = dot(d, m.forward); return { x: (dot(d, m.right) / (z * m.tanHalfX)) * 0.5 + 0.5, y: 0.5 - (dot(d, m.up) / (z * m.tanHalfY)) * 0.5, z }; };

  let lastKey = '';
  const lamp = { P: null };
  function resize(w, h) {
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; lastKey = ''; }
  }

  const api = {
    get set() { return cur?.dir ?? null; },
    get hasPractical() { return !!cur?.practical; },
    get hasShares() { return !!cur?.shareTex; },
    sharesReady(dir) { return sets.get(dir)?.sharesReady ?? Promise.resolve(false); },
    hasPracticalFor(dir) { return !!sets.get(dir)?.practical; },
    lampScreen: null,
    load, use, resize,
    // light: { u, v } in the frame (0..1, y down), power 0..1, lift (cm), radius (cm, the lamp's size); T: page clock
    draw(light, T, dt, wave = null) {
      if (disposed || !cur) return false;
      // a lamp given in the set's own frame (cm) is used as it is; otherwise it is placed off the surface under (u, v)
      const target = light.P ? light.P.slice() : lampTarget(cur, light.u, light.v, light.lift ?? 55);
      if (!lamp.P || freeze || !(dt > 0)) lamp.P = target;
      else { const k = 1 - Math.exp(-dt / 0.11); lamp.P = lamp.P.map((v, i) => v + (target[i] - v) * k); }
      api.lampScreen = project(cur, lamp.P);
      const seed = freeze ? 1 : Math.floor((T ?? 0) * 24) % 64;
      const rad = light.radius ?? 15;
      const gain = light.gain ?? 1, spot = light.dir ? light.spot ?? 1 : 0, anchorK = cur.anchor ? light.anchor ?? 0 : 0;
      const tr = cur.anchor && light.rest?.P ? light.rest : null;   // the render's lamp at rest: carry the render's response
      const key = `${(light.exp ?? 1).toFixed(3)},${cur.dir},${lamp.P.map((v) => v.toFixed(2)).join()},${light.power.toFixed(3)},${rad.toFixed(2)},${gain.toFixed(3)},${spot.toFixed(3)},${(light.gamma ?? 1).toFixed(3)},${anchorK.toFixed(3)},${tr ? 1 : 0},${seed},${canvas.width},${wave ? `${wave.fronts.map((f) => (f.beam ? f.dir.map((v) => v.toFixed(4)).join(':') + 'b' + f.pow.toFixed(0) : `${f.R.toFixed(1)}k${(f.keep ?? 0).toFixed(3)}`)).join('/')},${(wave.breath ?? 0).toFixed(3)}` : '-'},${(light.practical ?? 0).toFixed(3)},${light.flick && cur.shareTex ? light.flick.w.map((v) => v.toFixed(3)).join('') + light.flick.rest.toFixed(3) : '-'}`;
      const ig = light.ign ?? null;
      const pushK = `,${(light.push ?? 0).toFixed(5)}` + (ig ? `,ig${ig.k.toFixed(4)},${(ig.k2 ?? 0).toFixed(4)},${(ig.burst2 ?? 0).toFixed(4)},${ig.burst.toFixed(4)},${ig.pad.toFixed(4)},${ig.time.toFixed(3)}` : '');
      if (key + pushK === lastKey) return false; lastKey = key + pushK;
      gl.useProgram(prog);   // (r13b: the ground draws its own program in this context, src/light/ground.js)
      gl.uniform3f(u('push'), light.push ?? 0, ...(light.pushAt ?? [0.48, 0.48]));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform3fv(u('lampPos'), lamp.P);
      gl.uniform1f(u('lampPow'), 1.15e5 * light.power * gain);
      gl.uniform1f(u('lampRad'), rad); gl.uniform1f(u('lampExp'), light.exp ?? 1);
      const dir = light.dir ?? [0, 0, -1], dl = Math.hypot(...dir) || 1, cone = light.cone ?? [40, 72];
      gl.uniform3fv(u('lampDir'), dir.map((v) => v / dl)); gl.uniform1f(u('lampSpot'), spot);
      gl.uniform2f(u('lampCone'), Math.cos((cone[0] * Math.PI) / 180), Math.cos((cone[1] * Math.PI) / 180));
      gl.uniform3fv(u('lampCol'), light.col ?? LAMP_COL);
      gl.uniform1f(u('anchorK'), anchorK); gl.uniform1f(u('anchorPow'), light.anchorPow ?? light.power);
      gl.uniform1f(u('lampGamma'), light.gamma ?? 1);
      // the room's haze glows at the same level whatever the lamp's gain (the gain matches the render's surfaces)
      gl.uniform1f(u('haze'), tr ? 0 : (light.haze ?? 6e-6) / gain);   // the render's own air is in its frames
      gl.uniform1f(u('transferOn'), tr ? 1 : 0);
      if (tr) {
        const rd = tr.dir ?? [0, 0, -1], rl = Math.hypot(...rd) || 1, rc = tr.cone ?? [40, 72];
        gl.uniform3fv(u('restPos'), tr.P); gl.uniform3fv(u('restDir'), rd.map((v) => v / rl));
        gl.uniform2f(u('restCone'), Math.cos((rc[0] * Math.PI) / 180), Math.cos((rc[1] * Math.PI) / 180));
        gl.uniform1f(u('restRad'), tr.radius ?? 15); gl.uniform1f(u('restPow'), 1.15e5 * (tr.gain ?? 1)); gl.uniform1f(u('restGamma'), tr.gamma ?? 1);
        gl.uniform3fv(u('restCol'), tr.col ?? LAMP_COL);
      }
      gl.uniform1f(u('bulbRad'), 2.4);
      gl.uniform1f(u('shade'), 0.0);
      gl.uniform1f(u('glare'), light.power * (light.glare ?? 1));
      gl.uniform1f(u('grain'), light.grain ?? 0.034);
      gl.uniform1f(u('sharpK'), light.sharp ?? (canvas.width > 2000 ? 0.45 : 0.3));
      gl.uniform1f(u('seed'), seed);
      gl.uniform1f(u('shadowOn'), low ? 0 : 1);
      gl.uniform1f(u('practicalK'), cur.practical ? (light.practical ?? 0) : 0);
      // the garage's lights: one weight per part, three per share image, and the rest of the lit light
      const fl = light.flick && cur.shareTex ? light.flick : null;
      gl.uniform1f(u('flickOn'), fl ? 1 : 0);
      if (fl) {
        gl.uniform3fv(u('shW'), new Float32Array(Array.from({ length: 21 }, (_, i) => fl.w[i] ?? 0)));
        gl.uniform1f(u('restW'), fl.rest);
      }
      gl.uniform1f(u('waveOn'), wave ? 1 : 0);
      if (wave) {
        // up to three fronts (unused slots far behind their origin, so nothing of them shows)
        const F = wave.fronts, A = (f, def) => new Float32Array([0, 1, 2].map((i) => (F[i] ? f(F[i]) : def)));
        gl.uniform1fv(u('wR'), A((f) => f.R, -1e6)); gl.uniform1fv(u('wW'), A((f) => f.W, 1)); gl.uniform1fv(u('wPow'), A((f) => f.pow, 0));
        gl.uniform1fv(u('wKeep'), A((f) => f.keep, 0)); gl.uniform1fv(u('wHaze'), A((f) => f.haze, 0)); gl.uniform1fv(u('wShaft'), A((f) => f.shaft, 0));
        gl.uniform1fv(u('wGlow'), A((f) => f.glow, 0)); gl.uniform1fv(u('wEarly'), A((f) => f.early, 1)); gl.uniform1fv(u('wNear'), A((f) => f.near, 1));
        gl.uniform3fv(u('wF0'), new Float32Array([0, 1, 2].flatMap((i) => F[i]?.F0 ?? [0, 0, 0])));
        gl.uniform3fv(u('wL'), new Float32Array([0, 1, 2].flatMap((i) => F[i]?.L ?? [0, 0, 0])));
        gl.uniform2fv(u('wSeed'), new Float32Array([0, 1, 2].flatMap((i) => { if (!F[i]) return [0, 0]; const sp = project(cur, F[i].F0); return [sp.x, 1 - sp.y]; })));
        gl.uniform1fv(u('wType'), A((f) => (f.beam ? 1 : 0), 0));
        gl.uniform3fv(u('wDir'), new Float32Array([0, 1, 2].flatMap((i) => F[i]?.dir ?? [0, 0, -1])));
        gl.uniform2fv(u('wCone'), new Float32Array([0, 1, 2].flatMap((i) => F[i]?.cone ?? [1, 0.99])));
        gl.uniform1f(u('waveDecay'), wave.decay); gl.uniform1f(u('waveBreath'), wave.breath ?? 0);
      }
      // the ignition (current hero + ignition): the racer's thrusters as the entrance's last beat
      gl.uniform1f(u('igOn'), ig ? 1 : 0);
      if (ig) {
        gl.uniform1f(u('igK'), ig.k); gl.uniform1f(u('igBurst'), ig.burst); gl.uniform1f(u('igPilot'), ig.pilot); gl.uniform1f(u('igFlen'), ig.flen);
        gl.uniform1f(u('igK2'), ig.k2 ?? ig.k); gl.uniform1f(u('igBurst2'), ig.burst2 ?? ig.burst); gl.uniform1f(u('igFlen2'), ig.flen2 ?? ig.flen);
        gl.uniform1f(u('igPad'), ig.pad); gl.uniform1f(u('igTime'), ig.time);
        gl.uniform3fv(u('igNoz'), new Float32Array(IGN.noz.flat())); gl.uniform3fv(u('igDir'), IGN.dir); gl.uniform3fv(u('igUp'), IGN.up); gl.uniform3fv(u('igKey'), IGN.key);
        gl.uniform3fv(u('igPuck'), new Float32Array(IGN.pucks.flat()));
        const ns = IGN.noz.map((n) => project(cur, n)), ts = IGN.noz.map((n, j) => project(cur, n.map((v, i) => v + IGN.dir[i] * (j ? (ig.flen2 ?? ig.flen) : ig.flen))));
        gl.uniform2fv(u('igNozS'), new Float32Array(ns.flatMap((p) => [p.x, p.y]))); gl.uniform2fv(u('igTipS'), new Float32Array(ts.flatMap((p) => [p.x, p.y])));
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
    // a lamp position in the current set's frame (cm): off the surface under (u, v) by lift
    place(u, v, lift = 55) { return cur ? lampTarget(cur, u, v, lift) : null; },
    // the distance (cm) from a point to the surface seen at (su, sv) in the current set (the wave's front on the page)
    distTo(su, sv, F0) {
      if (!cur) return 0;
      const m = cur.meta, sf = surface(cur, clamp(su, 0, 1), clamp(sv, 0, 1));
      const P = sf.dir.map((v, k) => m.pos[k] + v * Math.min(sf.d, m.far));
      return Math.hypot(P[0] - F0[0], P[1] - F0[1], P[2] - F0[2]);
    },
    // the canvas as an image, drawn now (for stills and the pass)
    snapshot(light, type = 'image/png', quality) {
      lastKey = ''; api.draw(light, 0, 0);
      return new Promise((r) => canvas.toBlob(r, type, quality));
    },
    // (r13b) the context, for the ground's program; after the ground has drawn, the next draw draws again
    gl,
    invalidate() { lastKey = ''; },
    dispose() {
      if (disposed) return; disposed = true;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
  return api;
}
