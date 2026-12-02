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
uniform float lampPow, lampRad, bulbRad, haze, glare, grain, seed, shadowOn, shade;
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
    add += surf;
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
      const key = `${cur.dir},${lamp.P.map((v) => v.toFixed(2)).join()},${light.power.toFixed(3)},${rad.toFixed(2)},${gain.toFixed(3)},${spot.toFixed(3)},${(light.gamma ?? 1).toFixed(3)},${anchorK.toFixed(3)},${tr ? 1 : 0},${seed},${canvas.width},${wave ? `${wave.fronts.map((f) => (f.beam ? f.dir.map((v) => v.toFixed(4)).join(':') + 'b' + f.pow.toFixed(0) : `${f.R.toFixed(1)}k${(f.keep ?? 0).toFixed(3)}`)).join('/')},${(wave.breath ?? 0).toFixed(3)}` : '-'},${(light.practical ?? 0).toFixed(3)},${light.flick && cur.shareTex ? light.flick.w.map((v) => v.toFixed(3)).join('') + light.flick.rest.toFixed(3) : '-'}`;
      const pushK = `,${(light.push ?? 0).toFixed(5)}`;
      if (key + pushK === lastKey) return false; lastKey = key + pushK;
      gl.useProgram(prog);   // (r13b: the ground draws its own program in this context, src/light/ground.js)
      gl.uniform3f(u('push'), light.push ?? 0, ...(light.pushAt ?? [0.48, 0.48]));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform3fv(u('lampPos'), lamp.P);
      gl.uniform1f(u('lampPow'), 1.15e5 * light.power * gain);
      gl.uniform1f(u('lampRad'), rad);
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
