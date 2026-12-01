// The paint shop's scene (r13c; the section is src/sections/paint.js): the racer on the hangar's turntable, on the wet
// floor, under the hangar's light.
//   racer     the drive's model in the chosen livery (src/sections/racer.js); a livery change is a front of new paint
//             running from the nose to the tail with a band of hot light riding it, and a lamp travelling with the band
//             lights the floor and the room as it passes
//   turntable a dark metal deck with fine grooves, its ring of light at the rim, turning toward the pointer and swinging
//             slowly on its own
//   floor     dark concrete with standing water: a planar reflection (the scene from a mirrored camera, half size, its
//             mips for the damp patches) rippled, mixed by Fresnel; the racer's contact shadow and the key light's shadow
//   light     the hangar's prefiltered room (src/sections/hangar.js) for reflections and the soft background, a key spot
//             from the roof with shadows, a cold rim from behind, the ring's sodium bounce under the hull (tinted toward
//             the livery, subtly), haze in the air behind
//   camera    on an orbit driven by the scroll through the section: from the front three-quarter round the side to the
//             rear three-quarter, rising a little; the frame moves with the section's pin box on screen
import * as THREE from 'three';
import { fitFov, portraitK } from './portrait.js';
import { makeRacer, liveryOf } from './racer.js';

import { NOISE, patchFloor, HAZE_V, HAZE_F, BACK_V, BACK_F, shadowTex, makeMirror, floorUniforms, backUniforms } from './set.js';

export function makePaintScene(stage, data, env, { livery = 'bone', ibl = null, look = null } = {}) {
  const { renderer } = stage;
  const scene = new THREE.Scene();
  scene.background = null;
  scene.fog = new THREE.FogExp2(new THREE.Color(0.02, 0.0125, 0.0065), 0.018);   // (the haze's colour: the far floor and the wall meet in it)
  const camera = new THREE.PerspectiveCamera(24, 16 / 9, 0.1, 200);
  const disposables = [];

  // the turntable: deck, ring, the racer and its contact shadow turn together
  const table = new THREE.Group(); scene.add(table);
  // (r13i: lit by the traced hangar's map with the traced materials, src/sections/look.js; the paint the brightest thing)
  const racer = ibl ? makeRacer(data, ibl.texture, { envIntensity: 1.6, look }) : makeRacer(data, env.texture, { envIntensity: 1.6 });
  racer.setLivery(livery);
  racer.mesh.position.y = 0.16; table.add(racer.mesh);
  const U = floorUniforms(); U.uSharp.value = 0.35; U.uWarp.value = 0.7;   // (r13g4c: the floor round the turntable a little crisper)
  // (r13g4c: the room's light on the deck only a trace: at this gloss the small light probe magnifies into steps and a milky
  // veil over the reflection; the deck's reflection is the mirror's)
  const deckM = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.03, 0.029, 0.028), metalness: 0.9, roughness: 0.26, envMap: env.texture, envMapIntensity: 0.06 });
  patchFloor(deckM, U, true);
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.16, 0.07, 160, 1), deckM);
  deck.position.y = 0.035; deck.receiveShadow = true; table.add(deck);
  // (r13g4c: the ring's light falls off toward its outline, so its edge is soft on screen and in the water, not a bright
  // step the samples cannot smooth)
  const ringM = new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(1.0, 0.74, 0.44).multiplyScalar(2.2) } },
    vertexShader: 'varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uC; varying vec3 vN, vV; void main(){ float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uC * smoothstep(0.0, 0.75, f) * (0.35 + 0.65 * f), 1.0); }' });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.13, 0.022, 8, 220), ringM);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.068; table.add(ring);
  const sTex = shadowTex();
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 3.9), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: sTex, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.072; table.add(blob);
  disposables.push(deckM, deck.geometry, ringM, ring.geometry, sTex, blob.geometry, blob.material);

  // the hangar out of focus behind
  const backM = new THREE.ShaderMaterial({ vertexShader: BACK_V, fragmentShader: BACK_F, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: backUniforms(env, U, env.hall.paint) });
  const back = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 18, 96, 1, true), backM);
  back.position.y = 9; back.renderOrder = -1; back.visible = !!env.plate; scene.add(back);
  disposables.push(backM, back.geometry);

  // (r13g4) the hall's depth: two still shells of haze between the racer and the far wall (patchy, warm low, cooler high,
  // nothing at the floor line so no edge shows there), and far lamps as still points with a soft glow, mirrored by the
  // wet floor; the shells and the lamps stand at different distances, so they part as the camera orbits
  const SHELL_V = `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const SHELL_F = `uniform float uK, uSeed; uniform vec3 uWarm, uCool; varying vec3 vP;` + NOISE + `
  void main(){
    float az = atan(vP.z, vP.x), h = vP.y;
    float n = fbm(vec2(az * 2.2 + uSeed, h * 0.18 + uSeed * 0.3)) * 0.7 + fbm(vec2(az * 6.0 - uSeed, h * 0.5)) * 0.3;
    float band = smoothstep(0.0, 1.6, h) * exp(-max(h - 2.5, 0.0) / 4.5);
    vec3 c = mix(uWarm, uCool, smoothstep(1.5, 8.0, h)) * band * smoothstep(0.35, 0.8, n) * uK;
    gl_FragColor = vec4(c, 1.0);
  }`;
  const depth = [];   // (the haze and the far lamps: left out of the small racers on the rail)
  const shells = [[19, 0.6, 1.3], [26, 0.45, 4.1]].map(([r, k, seed]) => {
    const m = new THREE.ShaderMaterial({ vertexShader: SHELL_V, fragmentShader: SHELL_F, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uK: { value: k }, uSeed: { value: seed }, uWarm: { value: new THREE.Vector3(0.05, 0.03, 0.014) }, uCool: { value: new THREE.Vector3(0.016, 0.02, 0.028) } } });
    const g = new THREE.CylinderGeometry(r, r, 12, 96, 1, true); g.translate(0, 6, 0);
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 1; mesh.rotation.y = Math.PI / 2;   // (the noise's seam (local -x) turned to +z, behind the orbit)
    scene.add(mesh); disposables.push(m, g); depth.push(mesh);
    return mesh;
  });
  // (the glow: a hot point and a soft halo that falls to nothing, no disc edge)
  const glowTex = (() => { const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); const im = g.createImageData(N, N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const d = Math.hypot((i + 0.5) / N * 2 - 1, (j + 0.5) / N * 2 - 1), e = Math.max(0, 1 - d * d);
      const v = (0.85 * Math.exp(-((d / 0.045) ** 2)) + 0.2 * Math.exp(-((d / 0.18) ** 2)) + 0.05 * Math.exp(-((d / 0.42) ** 2))) * e * e;
      const k = (j * N + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = 255; im.data[k + 3] = Math.round(255 * Math.min(1, v));
    }
    g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t; })();
  disposables.push(glowTex);
  // two rows of lamps at two distances (they part as the camera goes round), low on the far side the orbit looks at;
  // each lamp's reflection is a still streak on the wet floor, broken where the floor is dry, laid where the mirror puts it
  // (placed so that none stands behind the words at the arrival)
  const LAMPS = [[31, 2.8, 2.0, 1], [31, 3.5, 4.2, 0], [31, 3.95, 2.0, 1], [31, 4.4, 3.1, 1], [31, 4.85, 2.3, 0], [31, 5.25, 3.8, 1], [31, 5.65, 2.1, 1], [31, 6.1, 3.3, 1], [31, 0.5, 2.8, 1], [31, 1.6, 2.2, 0],
    [24, 3.62, 1.2, 1], [24, 4.15, 1.0, 1], [24, 4.95, 1.5, 0], [24, 5.8, 1.1, 1]];
  const STREAK_V = `varying vec3 vL, vW; void main(){ vL = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const STREAK_F = `uniform vec3 uC; uniform float uA; varying vec3 vL, vW;` + NOISE + `
  void main(){
    float x = vL.x * 2.0, z = vL.z;
    float a = exp(-x * x * 7.0) * (1.0 - x * x) * (z < 0.0 ? exp(z / 0.07) : exp(-z / 0.22)) * smoothstep(0.75, 0.55, z) * smoothstep(-0.25, -0.15, z);
    float n = fbm(vW.xz * 0.34) * 0.7 + fbm(vW.xz * 1.4 + 3.1) * 0.3;
    a *= mix(0.2, 1.0, smoothstep(0.34, 0.6, n));
    float ang = cameraPosition.y / max(length(cameraPosition - vW), 1e-3);
    a *= mix(0.3, 1.0, smoothstep(0.015, 0.15, ang));
    gl_FragColor = vec4(uC * a * uA, 1.0);
  }`;
  const streakG = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.25); disposables.push(streakG);
  const lamps = [], streaks = [];
  for (const [rad, a, y, warm] of LAMPS) {
    const col = warm ? new THREE.Color(1.0, 0.62, 0.3) : new THREE.Color(0.75, 0.85, 1.0);
    const sm = new THREE.SpriteMaterial({ map: glowTex, color: col.clone().multiplyScalar(2.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const sp = new THREE.Sprite(sm); sp.position.set(rad * Math.cos(a), y, rad * Math.sin(a)); sp.scale.setScalar(rad > 30 ? 1.6 : 1.25); scene.add(sp); disposables.push(sm); depth.push(sp); lamps.push(sp);
    const stM = new THREE.ShaderMaterial({ vertexShader: STREAK_V, fragmentShader: STREAK_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uC: { value: col.clone().multiplyScalar(0.3) }, uA: { value: 1 } } });   // (r15: 0.55 -> 0.3, a lamp's streak dimmer than the lamp)
    const st = new THREE.Mesh(streakG, stM); st.renderOrder = 2; scene.add(st); disposables.push(stM); depth.push(st); streaks.push(st);
  }
  // (where the camera sees each lamp in the floor: on the line to its mirror image, long toward the camera)
  const placeStreaks = () => {
    const C = camera.position;
    lamps.forEach((sp, i) => {
      const L = sp.position, t = C.y / (C.y + L.y), st = streaks[i];
      st.position.set(C.x + (L.x - C.x) * t, 0.012, C.z + (L.z - C.z) * t);
      const dx = C.x - st.position.x, dz = C.z - st.position.z, dist = Math.hypot(dx, dz, C.y);
      st.rotation.y = Math.atan2(dx, dz);
      st.scale.set(0.012 * dist, 1, 0.16 * dist);
    });
  };
  // (r13g4b) the words stay on dark: a lamp, its halo or its streak fades out before it comes near the headline and its
  // line, the livery name, the rail or the note (their boxes on screen this frame, measured from the page), so none stands
  // behind or beside them anywhere on the orbit
  const GAP = 40, FADE = 120, _v = new THREE.Vector3(), lampView = [];
  const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const away = (x, y, zs) => { let d = 1e9; for (const r of zs) d = Math.min(d, Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))); return d; };
  const onScreen = (v, info) => { _v.copy(v).applyMatrix4(camera.matrixWorldInverse); const z = -_v.z; if (z <= 0.1) return null;
    _v.copy(v).project(camera); return { x: (_v.x + 1) / 2 * info.cssW, y: (1 - _v.y) / 2 * info.cssH, z }; };
  const maskLamps = (zones, info) => {
    lampView.length = 0;
    // (and the floor's reflections of the hall fade near the words too: their boxes in drawing-buffer px for the floor)
    U.uZoneN.value = Math.min(4, (zones || []).length);
    (zones || []).slice(0, 4).forEach((r, i) => U.uZone.value[i].set(r.left * info.dpr, (info.cssH - r.bottom) * info.dpr, r.right * info.dpr, (info.cssH - r.top) * info.dpr));
    U.uZoneF.value.set(24 * info.dpr, 150 * info.dpr);
    const zs = zones || [], tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), w = new THREE.Vector3();
    lamps.forEach((sp, i) => {
      const st = streaks[i], q = onScreen(sp.position, info);
      const halo = q ? 0.3 * sp.scale.x / (q.z * 2 * tanH) * info.cssH : 0;
      const a = q && zs.length ? ease(GAP + halo, GAP + halo + FADE, away(q.x, q.y, zs)) : 1;
      let d = 1e9;
      if (zs.length) for (let k = 0; k <= 8; k++) {
        const s = -0.25 + k / 8, len = st.scale.z;
        w.set(st.position.x + Math.sin(st.rotation.y) * s * len, 0, st.position.z + Math.cos(st.rotation.y) * s * len);
        const e = onScreen(w, info); if (e) d = Math.min(d, away(e.x, e.y, zs));
      }
      const sa = zs.length ? ease(GAP + 12, GAP + 12 + FADE, d) * a : 1;
      sp.material.opacity = a; st.material.uniforms.uA.value = sa;
      lampView.push([q ? Math.round(q.x) : null, q ? Math.round(q.y) : null, +a.toFixed(3), +sa.toFixed(3), Math.round(halo)]);
    });
  };

  // the wet floor
  const floorM = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.014, 0.013, 0.012), metalness: 0, roughness: 0.6, envMap: env.texture, envMapIntensity: 0.14 });
  patchFloor(floorM, U, false);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(34, 128), floorM);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  disposables.push(floorM, floor.geometry);

  // the air: a wide sheet of haze far behind the racer, facing the camera
  const hazeM = new THREE.ShaderMaterial({ vertexShader: HAZE_V, fragmentShader: HAZE_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uT: { value: 0 }, uK: { value: 1 }, uWarm: { value: new THREE.Vector3(0.09, 0.045, 0.014) }, uCast: { value: new THREE.Vector3(0.09, 0.045, 0.014) } } });
  // (r13c2: off. Added light above the floor line but hidden below it by the floor, it drew the horizon as a line; the
  // air is the wall's haze now, which the far floor fades into, and the livery's cast goes into that haze)
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(90, 28), hazeM); haze.visible = false;
  disposables.push(hazeM, haze.geometry);

  // lights
  // (sodium-warm, wide and soft; low: a point light's highlight on the clear coat and the bare metal is a pin of light the
  // bloom turns into a flare, so the shaped highlights come from the room's panels and this light lays the pool and the shadow)
  const key = new THREE.SpotLight(new THREE.Color(1.0, 0.76, 0.5), 300, 30, 0.55, 1.0, 2);
  key.position.set(4.2, 9.5, 5.2); key.target.position.set(0, 0.4, 0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 4; key.shadow.camera.far = 22; key.shadow.bias = -0.0003; key.shadow.normalBias = 0.02; key.shadow.radius = 3;
  const rim = new THREE.SpotLight(new THREE.Color(0.66, 0.78, 1.0), 520, 30, 0.5, 0.9, 2);
  rim.position.set(-6.5, 6.5, -6.0); rim.target.position.set(0, 0.6, 0);
  const under = [new THREE.PointLight(0xffffff, 3, 7, 2), new THREE.PointLight(0xffffff, 3, 7, 2)];
  under[0].position.set(3.6, 0.3, 2.2); under[1].position.set(-3.4, 0.3, -2.4);
  const sweepL = new THREE.PointLight(new THREE.Color(1.0, 0.8, 0.56), 0, 9, 2);
  scene.add(key, key.target, rim, rim.target, ...under, sweepL);

  // the reflection: the scene from the camera mirrored in the floor (src/sections/set.js)
  const mirror = makeMirror(renderer, scene, camera, U, { hide: [floor, deck, blob, haze, ...lamps, ...streaks], shadowLight: key });

  const S = { yaw: 0, cast: new THREE.Color(), castTo: new THREE.Color() };
  const castOf = (id) => { const L = liveryOf(id); const c = new THREE.Color(L.main[0], L.main[1], L.main[2]); const m = Math.max(c.r, c.g, c.b, 1e-3); return c.multiplyScalar(1 / m); };
  S.cast.copy(castOf(livery)); S.castTo.copy(S.cast);
  const SOD = new THREE.Color(1.0, 0.58, 0.24);

  // the camera's orbit by the scroll (p 0..1 through the section), the pointer's pull, and the frame on screen
  function pose(p, px, py, frameTop, info) {
    const e = p * p * (3 - 2 * p);
    // (r13h audit #9: from the front three-quarter in to the intake and its stripe, out to the side profile; low all the way)
    const th = THREE.MathUtils.degToRad(30 + 60 * e + (px - 0.5) * 6);
    const el = THREE.MathUtils.degToRad(7 + 2.5 * Math.sin(Math.PI * e) + (0.5 - py) * 3);
    const nw = Math.min(1, Math.max(0, (1.78 - info.cssW / info.cssH) / 0.18));   // (a narrower window: a shallower dolly)
    const d = 16.2 + 1.8 * nw - (2.6 - 1.6 * nw) * Math.pow(Math.sin(Math.PI * e), 1.4);   // (and the racer a little smaller there)
    const tgt = new THREE.Vector3(0.15 - 0.6 * Math.sin(Math.PI * e), 0.62, 0);
    camera.position.set(tgt.x + d * Math.cos(el) * Math.cos(th), tgt.y + d * Math.sin(el), tgt.z + d * Math.cos(el) * Math.sin(th));
    camera.lookAt(tgt);
    camera.aspect = info.cssW / info.cssH;
    camera.fov = fitFov(24, camera.aspect, 16 / 9, 0.62);   // (portrait: the racer whole, src/sections/portrait.js)
    const pk = portraitK(camera.aspect);
    // the racer a little right of the middle (the words take the left); the frame follows the section's pin on screen
    const narrow = Math.min(1, Math.max(0, (1.78 - info.cssW / info.cssH) / 0.18));   // (r13i: on a narrower window further right, clear of the words)
    camera.setViewOffset(info.cssW, info.cssH, -info.cssW * (0.035 + 0.025 * narrow) * (1 - pk), -frameTop + info.cssH * (0.045 - 0.02 * pk), info.cssW, info.cssH);   // (a little high: the name at the foot stays clear of the ring)
    camera.updateProjectionMatrix();
    haze.position.copy(tgt).addScaledVector(camera.position.clone().sub(tgt).setY(0).normalize(), -26); haze.position.y = 6;
    haze.lookAt(camera.position.x, 6, camera.position.z);
    placeStreaks();
  }

  // the small racers for the rail: the racer alone in one livery, side on, lit as in the room, on clear ground (alpha),
  // drawn into a small target and read back once per livery
  const TW = 480, TH = 184;
  let thumbRT = null, ldrRT = null, tmMat = null, tmQuad = null;
  const tmCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tcam = new THREE.PerspectiveCamera(18, TW / TH, 0.5, 80);
  function thumb(id) {
    thumbRT ??= new THREE.WebGLRenderTarget(TW, TH, { type: THREE.HalfFloatType, samples: 4 });
    ldrRT ??= new THREE.WebGLRenderTarget(TW, TH, { type: THREE.UnsignedByteType });
    tmMat ??= new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { t: { value: null } },
      vertexShader: 'in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float; uniform sampler2D t; in vec2 vUv; out vec4 o;
        void main(){ vec4 c = texture(t, vUv); vec3 x = c.rgb * 2.3; x = x / (1.0 + x) * 1.08; x = pow(max(x, 0.0), vec3(1.0 / 2.2)); o = vec4(x * c.a, c.a); }` });
    if (!tmQuad) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); tmQuad = new THREE.Mesh(g, tmMat); tmQuad.frustumCulled = false; }
    const keep = { yaw: table.rotation.y, fog: scene.fog, shown: racer.livery };
    floor.visible = deck.visible = ring.visible = blob.visible = back.visible = haze.visible = false; for (const d of depth) d.visible = false; table.rotation.y = 0;
    racer.setLivery(id);
    const th = THREE.MathUtils.degToRad(66), el = THREE.MathUtils.degToRad(10), d = 9.4;
    tcam.position.set(d * Math.cos(el) * Math.cos(th), 0.65 + d * Math.sin(el), d * Math.cos(el) * Math.sin(th)); tcam.lookAt(0.05, 0.62, 0); tcam.updateMatrixWorld();
    renderer.setRenderTarget(thumbRT); renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false);
    renderer.render(scene, tcam);   // (shadows drawn as usual: without a shadow map yet the receivers' draws would fail)
    tmMat.uniforms.t.value = thumbRT.texture;
    renderer.setRenderTarget(ldrRT); renderer.setClearColor(0x000000, 0); renderer.clear(true, false, false); renderer.render(tmQuad, tmCam);
    const px = new Uint8Array(TW * TH * 4);
    renderer.readRenderTargetPixels(ldrRT, 0, 0, TW, TH, px);
    renderer.setRenderTarget(null);
    floor.visible = deck.visible = ring.visible = blob.visible = true; back.visible = !!env.plate; for (const d of depth) d.visible = true; table.rotation.y = keep.yaw;
    racer.setLivery(keep.shown);
    const c = document.createElement('canvas'); c.width = TW; c.height = TH;
    const img = new ImageData(TW, TH);
    for (let y = 0; y < TH; y++) {   // (rows flipped; straight alpha for the 2D canvas)
      for (let x = 0; x < TW; x++) {
        const s = ((TH - 1 - y) * TW + x) * 4, t = (y * TW + x) * 4, a = px[s + 3] / 255;
        img.data[t] = a > 0 ? Math.min(255, px[s] / a) : 0; img.data[t + 1] = a > 0 ? Math.min(255, px[s + 1] / a) : 0; img.data[t + 2] = a > 0 ? Math.min(255, px[s + 2] / a) : 0; img.data[t + 3] = px[s + 3];
      }
    }
    c.getContext('2d').putImageData(img, 0, 0);
    return c;
  }

  return {
    lampView: () => lampView.map((l) => l.slice()),
    scene, camera, racer, thumb, U,
    // a change of livery begins (the sweep is driven by update's k)
    begin(id) { racer.begin(id); S.castTo.copy(castOf(id)); },
    set(id) { racer.setLivery(id); S.cast.copy(castOf(id)); S.castTo.copy(S.cast); },
    // state: { p, px, py, T, dt, yawTo, sweep (0..1 or null), frameTop }
    update(st, info) {
      const dt = st.dt ?? 0;
      const kY = dt > 0 ? 1 - Math.exp(-dt / 0.9) : 1;
      const yawTo = (st.px - 0.5) * 0.7 + 0.14 * Math.sin(st.T * 0.13);
      S.yaw += (yawTo - S.yaw) * kY;
      table.rotation.y = S.yaw;
      const kC = dt > 0 ? 1 - Math.exp(-dt / 0.8) : 1;
      S.cast.lerp(S.castTo, kC);
      // the sweep: the front of new paint and its lamp along the body
      const sw = st.sweep;
      if (sw != null) {
        racer.sweep(sw);
        const e = sw * sw * (3 - 2 * sw);
        const xLocal = 3.5 - 7.0 * e;
        const v = new THREE.Vector3(xLocal, 1.7, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), S.yaw);
        sweepL.position.copy(v); sweepL.intensity = 0;   // (r13f: no lamp travels with the change)
      } else sweepL.intensity = 0;
      // the ring's sodium bounce under the hull, pulled toward the livery a little; the air behind the same
      const bounce = SOD.clone().lerp(S.cast, 0.28);
      for (const u of under) { u.color.copy(bounce); u.intensity = 4.5; }
      hazeM.uniforms.uCast.value.set(bounce.r * 0.09, bounce.g * 0.06, bounce.b * 0.05);
      U.uHaze.value.set(0.02, 0.0125, 0.0065).lerp(new THREE.Vector3(bounce.r * 0.022, bounce.g * 0.016, bounce.b * 0.012), 0.35);
      backM.uniforms.uCast.value.set(S.cast.r - 0.5, S.cast.g - 0.5, S.cast.b - 0.5).multiplyScalar(0.25);
      hazeM.uniforms.uT.value = st.T; U.uT.value = st.T;
      pose(st.p, st.px, st.py, st.frameTop, info);
      camera.updateMatrixWorld(); maskLamps(st.zones, info);
    },
    render(r, target) {
      // (the floor mirrors the wall as it was: the brighter, sharper top is for the eye, not a bright bar in the water)
      const bu = backM.uniforms, tg = bu.uTopGain.value, lt = bu.uLodTop.value;
      bu.uTopGain.value = 1; bu.uLodTop.value = bu.uLod.value;
      mirror.render(target);
      bu.uTopGain.value = tg; bu.uLodTop.value = lt;
      r.setRenderTarget(target);
      r.render(scene, camera);
    },
    dispose() { mirror.dispose(); thumbRT?.dispose(); ldrRT?.dispose(); tmMat?.dispose(); tmQuad?.geometry.dispose(); racer.dispose(); for (const d of disposables) d.dispose?.(); key.shadow.map?.dispose(); },
  };
}
