// Reflection captures round the lap (probes.json): one PMREM per probe at load, and per frame the 2-3 weighted ones
// are summed texel by texel into a single CubeUV target that every material uses as its only env map.
// Weights follow probes.json "blend" (as the bake weights them): by station along the lap,
// within the zone ("covered" inside stations 1298-1432, "open" outside), smoothstep across a portal over +-8 m.
// Never by straight-line distance: the tunnel probe is 30x brighter than the open air beside it.
import * as THREE from 'three';

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export function probeWeights(s, probes, covered, lap, fade = 8) {
  const [a, b] = covered;
  s = ((s % lap) + lap) % lap;
  const wCov = smooth(a - fade, a + fade, s) * (1 - smooth(b - fade, b + fade, s));
  const out = new Map();
  for (const [zone, wz] of [['covered', wCov], ['open', 1 - wCov]]) {
    const zp = probes.map((p, i) => ({ ...p, i })).filter((p) => p.zone === zone).sort((p, q) => p.station - q.station);
    if (wz <= 1e-6 || !zp.length) continue;
    if (zp.length === 1) { out.set(zp[0].i, (out.get(zp[0].i) || 0) + wz); continue; }
    let prev = null, next = null;
    for (const p of zp) { if (p.station <= s && (!prev || p.station > prev.station)) prev = p; if (p.station > s && (!next || p.station < next.station)) next = p; }
    if (!prev) prev = zp[zp.length - 1];
    if (!next) next = zp[0];
    const d0 = ((s - prev.station) % lap + lap) % lap, d1 = ((next.station - s) % lap + lap) % lap, t = d0 / Math.max(d0 + d1, 1e-6);
    out.set(prev.i, (out.get(prev.i) || 0) + wz * (1 - t));
    out.set(next.i, (out.get(next.i) || 0) + wz * t);
  }
  return { list: [...out.entries()].filter(([, w]) => w > 1e-4).sort((p, q) => q[1] - p[1]), covered: wCov };
}

const BLEND_VS = `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const BLEND_FS = `precision highp float;
uniform sampler2D p0, p1, p2; uniform vec3 w;
out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 r = texelFetch(p0, c, 0).rgb * w.x;
  if (w.y > 0.0) r += texelFetch(p1, c, 0).rgb * w.y;
  if (w.z > 0.0) r += texelFetch(p2, c, 0).rgb * w.z;
  o = vec4(r, 1.0);
}`;

export class ProbeSet {
  constructor(renderer, meta, data, covered, lapLength) {
    this.renderer = renderer; this.meta = meta; this.data = data; this.covered = covered; this.lap = lapLength;
    this.build();
  }

  makePMREM(data) {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const t = data.map((d) => pm.fromEquirectangular(d.texture));
    pm.dispose();
    return t;
  }

  // after a lost-and-restored context: new PMREMs, the same blend target object (materials keep their env map)
  rebuild(data) {
    for (const t of this.targets) t.dispose();
    this.targets = this.makePMREM(data);
    for (const d of data) { d.texture.dispose(); d.texture.image = null; }
    this.key = '';
  }

  build() {
    this.targets = this.makePMREM(this.data);
    const src = this.targets[0];
    this.target = new THREE.WebGLRenderTarget(src.width, src.height, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
      generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.LinearSRGBColorSpace,
    });
    this.target.texture.mapping = THREE.CubeUVReflectionMapping;
    this.target.texture.name = 'probe-blend';
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: BLEND_VS, fragmentShader: BLEND_FS, depthTest: false, depthWrite: false,
      uniforms: { p0: { value: null }, p1: { value: null }, p2: { value: null }, w: { value: new THREE.Vector3() } },
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.mat); this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera();
    this.key = '';
  }

  // blend for a station; returns the zone weight (1 = fully inside the covered section) and the adaptation luminance
  update(s) {
    const { list, covered } = probeWeights(s, this.meta, this.covered, this.lap);
    const use = list.slice(0, 3), tot = use.reduce((a, [, w]) => a + w, 0) || 1;
    const key = use.map(([i, w]) => i + ':' + (w / tot)).join(',');   // exact: a frozen frame must not depend on the frame before it
    let lum = 0;
    for (const [i, w] of use) lum += this.data[i].horizonLum * w / tot;
    if (key !== this.key) {
      this.key = key;
      const u = this.mat.uniforms;
      u.p0.value = this.targets[use[0][0]].texture; u.p1.value = (use[1] ? this.targets[use[1][0]] : this.targets[use[0][0]]).texture;
      u.p2.value = (use[2] ? this.targets[use[2][0]] : this.targets[use[0][0]]).texture;
      u.w.value.set(use[0][1] / tot, use[1] ? use[1][1] / tot : 0, use[2] ? use[2][1] / tot : 0);
      const r = this.renderer, prev = r.getRenderTarget();
      r.setRenderTarget(this.target);
      r.render(this.quad, this.cam);
      r.setRenderTarget(prev);
    }
    this.weights = use;
    return { covered, lum };
  }

  dispose() {
    for (const t of this.targets || []) t.dispose();
    this.target?.dispose(); this.mat?.dispose(); this.quad?.geometry.dispose();
  }
}
