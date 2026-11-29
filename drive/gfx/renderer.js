// The frame: probes blended for the station, the road's planar reflection, the scene into the HDR target, post.
import * as THREE from 'three';
import { Post } from './post.js';
import { PlanarReflection } from './reflect.js';
import { ProbeSet } from './probes.js';
import { makeShared, puddleTexture } from './materials.js';
import { buildTrack, buildSky, buildRacer, Halos } from './world.js';
import { Rain, Spray, Sparks, Plumes, PathHistory } from './fx.js';
import { makeCamera } from './camera.js';

export const QUALITY = {
  high: { samples: 4, reflScale: 0.5, rain: 16000, bloomLevels: 6, maxPixels: 2560 * 1440, shadow: true, blur: true },
  low: { samples: 0, reflScale: 0.3, rain: 7000, bloomLevels: 5, maxPixels: 1280 * 720, shadow: true, blur: false },
};

export class SceneRenderer {
  // `shared`: an existing WebGLRenderer (a page that draws the circuit on its own canvas); it is left as it is and not
  // disposed with this renderer
  constructor(canvas, quality = 'high', shared = null) {
    this.q = QUALITY[quality] || QUALITY.high;
    this.qName = quality;
    this.shared = !!shared;
    this.renderer = shared ?? new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!shared) {
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the composite writes display-encoded values itself
      this.renderer.autoClear = true;
      this.renderer.setClearColor(0x000000, 1);
    }
    this.gl = this.renderer.getContext();
    const dbg = this.gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = dbg ? this.gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    this.scene = new THREE.Scene();
    this.fog = new THREE.Fog(new THREE.Color(0.012, 0.015, 0.024), 60, 1160);
    this.scene.fog = this.fog;
    this.camera = makeCamera();
    this.S = makeShared(this.fog);
  }

  build(A) {
    const r = this.renderer, q = this.q;
    const lap = A.track.count * A.track.step;
    this.probes = new ProbeSet(r, A.probes.probes, A.probeData, A.probes.covered_section, lap);
    const env = this.probes.target.texture;
    this.S.uPuddle.value = puddleTexture();
    const pal = this.palette ?? null;   // optional page palette (see materials.js); null = the game's own colours
    this.track = buildTrack(A, this.S, env, { msaa: q.samples > 0, palette: pal });
    this.scene.add(this.track.root);
    this.sky = buildSky(this.S, pal?.sky);
    this.scene.add(this.sky);
    this.racer = buildRacer(A, this.S, env, pal);
    if (pal?.pad) this.S.uPadCol.value.setRGB(...pal.pad);
    if (pal?.thruster) this.S.uThrCol.value.setRGB(...pal.thruster);
    this.scene.add(this.racer.hull);
    this.scene.add(this.racer.ghost);
    this.racer.ghost.visible = false;
    // effects
    const P = A.racerInfo.points;
    const local = (p) => new THREE.Vector3(p[0], p[2], -p[1]);
    this.plumes = new Plumes([local(P.thruster_l.position), local(P.thruster_r.position)]);
    this.racer.model.add(this.plumes.group);
    if (pal?.plume) for (const o of this.plumes.group.children) o.material.uniforms?.uCol?.value.setRGB(...pal.plume);
    // a page's night: the baked light on a curve (the even fill falls away, the lamps' pools stay) and a haze
    if (pal?.night) {
      const n = pal.night, S = this.S;
      S.uLmGain.value = n.gain ?? 1; S.uLmGamma.value = n.gamma ?? 1; S.uLmPivot.value = n.pivot ?? 1;
      if (n.fog) this.fog.color.setRGB(...n.fog);
      if (n.near != null) this.fog.near = n.near;
      if (n.far != null) this.fog.far = n.far;
      if (n.mist != null) S.uMist.value = n.mist;
      // the probes light what the bake does not (the tunnel, the boxes): at night they give less
      if (n.env != null) for (const m of this.track.mats.materials) if (m.envMap && !m.lightMap) m.envMapIntensity = n.env;
      if (n.envAll != null) for (const m of this.track.mats.materials) if (m.envMap) m.envMapIntensity *= n.envAll;
    }
    this.history = new PathHistory();
    this.spray = new Spray(this.S, this.history);
    this.sparks = new Sparks();
    this.rain = new Rain(q.rain, this.S);
    this.scene.add(this.spray.mesh, this.sparks.mesh, this.rain.mesh);
    // the lamps' glow in the wet air (a palette asks for it): on layer 0, so the road's reflection streaks it
    if (pal?.halo && A.fixtures?.fixtures?.length) { this.halos = new Halos(A.fixtures.fixtures, pal.halo); this.scene.add(this.halos.mesh); }
    if (pal?.wet) { const w = pal.wet, S = this.S; S.uWetGain.value = w.gain ?? 1; S.uStreak.value = w.streak ?? 1; S.uWetFloor.value = w.floor ?? 0; S.uPudBias.value = w.puddles ?? 0; }
    // additive effects stay out of the planar reflection (layer 3): they add little there (the road shader already
    // lights the wet surface under the pods and behind the thrusters) and cost a pass of overdraw
    for (const o of [this.spray.mesh, this.sparks.mesh, this.rain.mesh, ...this.plumes.group.children]) o.layers.set(3);
    this.post = new Post(r, { samples: q.samples, bloomLevels: q.bloomLevels });
    this.post.grade = pal?.grade ?? null;   // the palette's grade for this view (over the page's look)
    this.refl = new PlanarReflection(r, { scale: q.reflScale });
    // static scene: upload every texture now, not on the first frame
    for (const lm of Object.values(A.lightmaps)) r.initTexture(lm.texture);
    for (const set of Object.values(A.tex)) for (const t of Object.values(set)) r.initTexture(t);
    this.probeLum = A.probeData.map((d) => d.horizonLum);
    const open = A.probes.probes.map((p, i) => [p.zone, this.probeLum[i]]).filter(([z]) => z === 'open').map(([, l]) => l).sort((a, b) => a - b);
    this.lumOpen = open[open.length >> 1];
    for (const d of A.probeData) { d.texture.dispose(); d.texture.image = null; }
    A.probeData = null;
  }

  async compile() {
    const r = this.renderer;
    if (!this.post.hdr) this.setSize(Math.max(64, r.domElement.clientWidth || 640), Math.max(36, r.domElement.clientHeight || 360));
    this.camera.position.set(0, 2, 5); this.camera.lookAt(10, 1, 0); this.camera.updateMatrixWorld();
    r.setRenderTarget(this.post.hdr);
    await r.compileAsync(this.scene, this.camera);
    r.setRenderTarget(null);
  }

  setSize(w, h, dpr = 1) {
    const r = this.renderer;
    r.setPixelRatio(1);
    const W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    r.setSize(W, H, false);
    this.post.setSize(W, H);
    this.refl.setSize(W, H);
    this.width = W; this.height = H;
  }

  dispose() {
    this.post?.dispose(); this.refl?.dispose(); this.probes?.dispose();
    this.rain?.dispose(); this.spray?.dispose(); this.sparks?.dispose(); this.plumes?.dispose(); this.halos?.dispose();
    this.history?.tex.dispose();
    this.S.uPuddle.value?.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) { for (const k of ['map', 'roughnessMap', 'normalMap', 'lightMap']) m[k]?.dispose?.(); m.dispose(); }
    });
    this.track?.mats.chain.dispose();
    if (this.shared) return;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
