// Planar reflection for the wet road: the scene mirrored in a plane fitted to the road under the racer, rendered at
// reduced resolution into a half-float target with mips (the road blurs it by roughness). Probes treat the world as
// infinitely far, so on the road their reflections of things 8 m away (the barrier LED strips) land in the wrong
// place; this puts them where they belong. The road samples it only near the plane and falls back to the probe.
import * as THREE from 'three';

export const LAYER_ROAD = 2; // road, kerbs, paint, ground, water: never drawn into their own reflection

// separable Gaussian at a quarter of the reflection's size; the vertical pass is stretched (wet asphalt streaks the
// reflection of a light toward the viewer)
const BLUR_FS = `precision highp float;
uniform sampler2D tSrc; uniform vec2 uDir; in vec2 vUv; out vec4 o;
void main() {
  vec3 c = texture(tSrc, vUv).rgb * 0.1964825501511404;
  c += (texture(tSrc, vUv + uDir * 1.411764705882353).rgb + texture(tSrc, vUv - uDir * 1.411764705882353).rgb) * 0.2969069646728344;
  c += (texture(tSrc, vUv + uDir * 3.2941176470588234).rgb + texture(tSrc, vUv - uDir * 3.2941176470588234).rgb) * 0.09447039785044732;
  c += (texture(tSrc, vUv + uDir * 5.176470588235294).rgb + texture(tSrc, vUv - uDir * 5.176470588235294).rgb) * 0.010381362401148057;
  o = vec4(c, 1.0);
}`;
const BLUR_VS = `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class PlanarReflection {
  constructor(renderer, { scale = 0.5 } = {}) {
    this.r = renderer; this.scale = scale;
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.set(0);
    this.matrix = new THREE.Matrix4();
    this.plane = new THREE.Plane();
    this._v = new THREE.Vector3(); this._t = new THREE.Vector3(); this._la = new THREE.Vector3(); this._rot = new THREE.Matrix4();
    this._cp = new THREE.Vector4(); this._q = new THREE.Vector4(); this._cw = new THREE.Vector3(); this._n = new THREE.Vector3(); this._p = new THREE.Vector3();
    this.w = 0; this.h = 0;
    this.blurMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: BLUR_VS, fragmentShader: BLUR_FS, depthTest: false, depthWrite: false,
      uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } } });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.blurMat); this.quad.frustumCulled = false;
    this.qcam = new THREE.OrthographicCamera();
  }

  setSize(w, h) {
    const W = Math.max(64, Math.round(w * this.scale)), H = Math.max(64, Math.round(h * this.scale));
    if (W === this.w && H === this.h) return;
    this.w = W; this.h = H;
    this.target?.dispose();
    this.target = new THREE.WebGLRenderTarget(W, H, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace, depthBuffer: true,
      generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    this.blurA?.dispose(); this.blurB?.dispose();
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.blurA = new THREE.WebGLRenderTarget(Math.max(16, W >> 2), Math.max(16, H >> 2), o);
    this.blurB = new THREE.WebGLRenderTarget(Math.max(16, W >> 2), Math.max(16, H >> 2), o);
  }

  blur() {
    const u = this.blurMat.uniforms, r = this.r, bw = this.blurA.width, bh = this.blurA.height;
    const pass = (src, dst, dx, dy) => { u.tSrc.value = src; u.uDir.value.set(dx / bw, dy / bh); r.setRenderTarget(dst); r.render(this.quad, this.qcam); };
    pass(this.target.texture, this.blurA, 1.6, 0);   // the mips of the target feed the first pass (a 4x downsample)
    pass(this.blurA.texture, this.blurB, 0, 2.6);
    pass(this.blurB.texture, this.blurA, 0.9, 0);
    pass(this.blurA.texture, this.blurB, 0, 1.8);
  }

  // point/normal in three.js world space; returns false when the camera is under the plane (nothing to show)
  render(scene, camera, point, normal) {
    const n = this._n.copy(normal).normalize(), p = this._p.copy(point);
    camera.updateMatrixWorld();
    const cw = this._cw.setFromMatrixPosition(camera.matrixWorld);
    const view = this._v.subVectors(p, cw);
    if (view.dot(n) > 0) return false;
    view.reflect(n).negate().add(p);
    this._rot.extractRotation(camera.matrixWorld);
    const la = this._la.set(0, 0, -1).applyMatrix4(this._rot).add(cw);
    const tgt = this._t.subVectors(p, la).reflect(n).negate().add(p);
    const vc = this.cam;
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(n);
    vc.lookAt(tgt);
    vc.near = camera.near; vc.far = camera.far; vc.fov = camera.fov; vc.aspect = camera.aspect;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // oblique near plane: clip everything under the mirror (Lengyel)
    this.plane.setFromNormalAndCoplanarPoint(n, p).applyMatrix4(vc.matrixWorldInverse);
    const cp = this._cp.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const P = vc.projectionMatrix.elements, q = this._q;
    q.x = (Math.sign(cp.x) + P[8]) / P[0]; q.y = (Math.sign(cp.y) + P[9]) / P[5]; q.z = -1; q.w = (1 + P[10]) / P[14];
    cp.multiplyScalar(2 / cp.dot(q));
    P[2] = cp.x; P[6] = cp.y; P[10] = cp.z + 1 - 0.003; P[14] = cp.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();
    const prev = this.r.getRenderTarget();
    this.r.setRenderTarget(this.target);
    this.r.clear();
    this.r.render(scene, vc);
    this.blur();
    this.r.setRenderTarget(prev);
    return true;
  }

  dispose() { this.target?.dispose(); this.blurA?.dispose(); this.blurB?.dispose(); this.blurMat.dispose(); this.quad.geometry.dispose(); }
}
