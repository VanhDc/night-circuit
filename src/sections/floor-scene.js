// The footer's name on the wet floor (r13c; the section is src/sections/floor.js): one shader pass over the footer's box
// on the stage. The name (drawn once into a texture in the page's own face, exactly where the page's text stands) stands
// on the floor line, lit from the roof and warmer where the pointer's lamp is near, its own glow in the haze behind; under
// the line the floor gives it back: flipped, fading and softening with depth, rippled by a slow swell and by rings that
// spread from where the pointer crosses the floor. As the footer arrives a strip of light crosses the name once.
// Premultiplied: where there is no name and no reflection the ground shows.
import * as THREE from 'three';

const VS = `in vec3 position; void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FS = `precision highp float;
uniform sampler2D tName; uniform vec2 uRes; uniform float uDpr, uT, uStrip, uLit;
uniform vec4 uBox;       // the name's texture box on screen (css px): x, y (top), w, h
uniform float uFloor;    // the floor line (css px, y down)
uniform vec2 uLamp;      // the pointer (css px)
uniform vec4 uDrop[6];   // ripples: x, y (css px), age (s), strength
out vec4 o;
float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec4 nameAt(vec2 p, float lod){ vec2 uv = (p - uBox.xy) / uBox.zw; if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0); return textureLod(tName, uv, lod); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec3 c = vec3(0.0); float a = 0.0;
  // the name's light: from the roof (brighter at its top), the lamp near it, the strip crossing it
  float v = clamp((p.y - uBox.y) / uBox.w, 0.0, 1.0);
  vec3 roof = mix(vec3(0.97, 0.94, 0.89), vec3(0.6, 0.56, 0.5), smoothstep(0.25, 1.0, (p.y - uBox.y) / uBox.w));
  float ld = length((p - uLamp) / vec2(1.0, 0.8));
  vec3 lamp = vec3(1.0, 0.8, 0.55) * 0.55 * exp(-ld * ld / 90000.0);
  float sx = (p.x - uBox.x) / uBox.z - (p.y - uBox.y) / uBox.w * 0.12;
  float strip = uStrip >= 0.0 ? exp(-pow((sx - uStrip) / 0.05, 2.0)) : 0.0;
  vec3 lit = (roof + lamp + vec3(1.0, 0.86, 0.66) * strip * 1.2) * uLit;
  if (p.y <= uFloor) {
    vec4 n = nameAt(p, 0.0);
    float glow = textureLod(tName, (p - uBox.xy) / uBox.zw, 5.5).a;
    c = lit * n.a; a = n.a;
    // its own glow in the haze behind it
    vec3 halo = vec3(1.0, 0.66, 0.36) * 0.16 * glow * uLit * (0.6 + 0.6 * strip);
    c += halo * (1.0 - a);
  } else {
    // the floor: the name flipped about the line, rippled, fading and softening with depth
    float dy = p.y - uFloor;
    vec2 q = vec2(p.x, uFloor - dy);
    float sw = sin(dy * 0.09 - uT * 1.4) * 2.0 * (0.3 + dy / 160.0) + sin(p.x * 0.012 + dy * 0.05 + uT * 0.7) * 1.5;
    vec2 off = vec2(sw, 0.0);
    for (int i = 0; i < 6; i++){
      vec4 d = uDrop[i];
      if (d.w <= 0.0) continue;
      vec2 r = (p - d.xy) * vec2(1.0, 3.2);   // (rings on the floor seen at a low angle: flattened ellipses)
      float dist = length(r), front = d.z * 420.0;
      float wave = sin((dist - front) * 0.06) * exp(-abs(dist - front) / 70.0) * exp(-d.z * 1.3) * d.w;
      off += normalize(r + 0.001) * wave * 9.0;
    }
    q += off;
    // (r15: a damp floor's reflection, not a mirror's: a twentieth of the name's light, letting go over a shorter run below
    // the line and softening from the line on: 0.42, 150 px and dy / 70 were a second name)
    float fade = exp(-dy / 90.0);
    float lod = clamp(1.6 + dy / 22.0, 0.0, 5.0);
    vec4 n = nameAt(q, lod);
    vec3 lq = mix(vec3(0.97, 0.94, 0.89), vec3(0.6, 0.56, 0.5), smoothstep(0.25, 1.0, (q.y - uBox.y) / uBox.w));
    float sxq = (q.x - uBox.x) / uBox.z - (q.y - uBox.y) / uBox.w * 0.12;
    float stq = uStrip >= 0.0 ? exp(-pow((sxq - uStrip) / 0.05, 2.0)) : 0.0;
    vec3 ref = (lq + lamp + vec3(1.0, 0.86, 0.66) * stq * 1.2) * uLit * vec3(0.95, 0.88, 0.78);
    float k = 0.05 * fade;   // (linear light: 5 % reads as a dim sheen, 42 % was a second name)
    c = ref * n.a * k; a = n.a * k;
    // the line itself: a thin wet edge of light where the name meets the floor
    float edge = exp(-dy * dy / 2.0) * nameAt(vec2(p.x, uFloor - 2.0), 0.0).a;
    c += vec3(1.0, 0.82, 0.6) * edge * 0.6 * uLit;
  }
  c += (hh(gl_FragCoord.xy + fract(uT * 24.0) * 91.0) - 0.5) * 0.02 * a;
  o = vec4(max(c, 0.0), clamp(a, 0.0, 1.0));
}`;

// the name in the page's own face, white on clear, its baseline at the texture's foot (pad below it)
export function nameTexture(text, { font, px, pad }) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const setFont = () => { g.font = `italic 800 ${px}px ${font}`; try { g.fontStretch = 'expanded'; } catch { /* (no fontStretch: the face's default width) */ } g.letterSpacing = `${(-0.014 * px).toFixed(2)}px`; };
  setFont();
  const m = g.measureText(text);
  const w = Math.ceil(m.width + pad * 2), asc = Math.ceil(m.actualBoundingBoxAscent + pad), h = asc + pad;
  c.width = w; c.height = h;
  setFont();
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.fillText(text, pad, asc);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = true;   // (v 0: the canvas's top row) t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
  return { texture: t, w, h, asc, ink: m.width, left: m.actualBoundingBoxLeft };
}

export function makeFloorScene() {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const U = {
    tName: { value: null }, uRes: { value: new THREE.Vector2() }, uDpr: { value: 1 }, uT: { value: 0 }, uStrip: { value: -1 }, uLit: { value: 1 },
    uBox: { value: new THREE.Vector4() }, uFloor: { value: 0 }, uLamp: { value: new THREE.Vector2(-9999, -9999) },
    uDrop: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  };
  // (premultiplied output written as it is: the stage cleared the box to clear)
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, uniforms: U, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(g, mat); quad.frustumCulled = false;
  const cam = new THREE.OrthographicCamera();
  const scene = new THREE.Scene(); scene.add(quad);
  return {
    scene, camera: cam, U,
    render(renderer, info) { U.uRes.value.set(info.W, info.H); U.uDpr.value = info.dpr; renderer.setRenderTarget(null); renderer.render(quad, cam); },
    dispose() { U.tName.value?.dispose(); mat.dispose(); g.dispose(); },
  };
}
