// The hero's name as 3D type standing in the hangar (r13c). three.js on a canvas of its own in the stack, over the relit
// plate and under the page's words, made in the hero only and given up further on (one context at most).
//   camera   the hero render's own (landings/W/view.json: its position, axes and 28 mm lens, in the set's cm, z up), so
//            the type stands where the render's camera sees it, whatever picture the plate is
//   depth    the plate's depth pass (landings/W/depth.webp): the type is hidden wherever the hangar stands in front of it
//            (the racer, a gantry post), with a soft edge; its reflection only where the plate shows the floor
//   light    the hall's air (cold above, sodium below), a roof light, and the work lamp in the visitor's hand
//   type     the page's name in Archivo Italic at the name's cut (public/fonts/ar-name.typeface.json, from the page's own
//            subset by tools/gamesite/typeface.py; OFL), kerned, extruded and bevelled: a painted face on brushed steel
//   motion   each letter rises out of the wet floor in turn; leaving, the letters sink back into it
// r13f (the owner: "the title should be far behind so that it doesnt interfere with the scrolling and car model"): the sign
// hangs high at the far end of the open hall, 17.5 m out (the racer stands 6 to 11 m out), above the racer and smaller,
// clear of it at the hero and through J1 until it has faded into the hall's dark; no reflection (?tr=1 brings it back).
// Look-dev switches: td=<cm> (depth of the type), tw=<0..1> (its share of the frame's width), tc=<0..1> (the cap band's
// centre down the frame), tx=<-0.5..0.5> (its centre across the frame), tb=<cm> (its foot above the floor), tyaw=<deg> (turn about the vertical), tr=1 (reflection).
import * as THREE from 'three';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import J1 from '../journey/j1cam.json';
import PATHS from '../journey/paths.json';
import { ver } from '../media.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const expoOut = (k) => (k >= 1 ? 1 : k <= 0 ? 0 : (1 - Math.pow(2, -10 * k)) / (1 - Math.pow(2, -10)));

// the depth pass, decoded in the shader as src/light/relight.js does (16 bits in red and green, log between near and far)
const DEPTH_GLSL = /* glsl */ `
uniform sampler2D tDepth; uniform vec2 dRes; uniform vec2 dNF;
float plateDepth(vec2 uv){
  vec3 c = texture2D(tDepth, uv).rgb;
  float q = floor(c.r * 255.0 + 0.5) * 256.0 + floor(c.g * 255.0 + 0.5);
  if (q >= 65535.0) return dNF.y * 4.0;
  return dNF.x * exp2(q / 65535.0 * log2(dNF.y / dNF.x));
}
// the share of a fragment at planar depth z the plate leaves in view, over the four texels round it (a soft edge)
float seen(vec2 uv, float z){
  vec2 px = 1.0 / dRes; float s = 0.0;
  s += step(z - 4.0, plateDepth(uv + vec2(-0.5, -0.5) * px));
  s += step(z - 4.0, plateDepth(uv + vec2(0.5, -0.5) * px));
  s += step(z - 4.0, plateDepth(uv + vec2(-0.5, 0.5) * px));
  s += step(z - 4.0, plateDepth(uv + vec2(0.5, 0.5) * px));
  return s * 0.25;
}`;

export async function createTitle3D({ stack, text, base = '', report = () => {}, low = false, Q = new URLSearchParams() }) {
  const [view, fontJson] = await Promise.all([
    fetch(ver(`${base}landings/W/view.json`)).then((r) => r.json()),
    fetch(ver(`${base}fonts/ar-name.typeface.json`)).then((r) => r.json()),
  ]);
  const [depthTex, matteTex] = await Promise.all([new THREE.TextureLoader().loadAsync(ver(`${base}landings/W/depth.webp`)), new THREE.TextureLoader().loadAsync(ver(`${base}landings/W/racer.png`))]);
  depthTex.colorSpace = THREE.NoColorSpace; depthTex.minFilter = depthTex.magFilter = THREE.NearestFilter; depthTex.generateMipmaps = false;
  matteTex.colorSpace = THREE.NoColorSpace; matteTex.generateMipmaps = false; matteTex.minFilter = THREE.LinearFilter;

  const canvas = document.createElement('canvas'); canvas.className = 'stack__title'; canvas.setAttribute('aria-hidden', 'true');
  canvas.style.display = 'none';
  stack.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, alpha: true, premultipliedAlpha: true, depth: true, stencil: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;   // (the shadows are drawn again only when the letters move)

  // ---- the render's camera ------------------------------------------------------------------------------------------
  // (the set is in the render's left-handed frame, x forward, y right, z up; three's is right-handed: y is flipped
  // everywhere, which gives the render's own picture)
  const V = (a) => new THREE.Vector3(a[0], -a[1], a[2]);
  const camPos = V(view.pos), F = V(view.forward).normalize(), U = V(view.up).normalize(), R = F.clone().cross(U).normalize();
  const camera = new THREE.PerspectiveCamera((2 * Math.atan(view.tanHalfY) * 180) / Math.PI, view.tanHalfX / view.tanHalfY, 20, 60000);
  camera.position.copy(camPos); camera.up.copy(U); camera.lookAt(camPos.clone().add(F)); camera.updateMatrixWorld(true);
  // r13e: leaving, the page's camera is J1's own (j1cam.json: the render's plan, and its 28 to 40 mm crop along its
  // travel), so the sign stays put in the hall and leaves the frame with the camera's own parallax
  const Zup = new THREE.Vector3(0, 0, 1);
  const lensK = (f) => { const t = PATHS.J1, i = Math.max(0, Math.min(t.length - 1, f)); const a = t[Math.floor(i)], b = t[Math.ceil(i)]; return Math.pow(J1.to / J1.focal, (a + (b - a) * (i % 1)) / 10000); };
  function camAt(f) {
    const n = J1.loc.length, i0 = Math.max(0, Math.min(n - 1, Math.floor(f))), i1 = Math.min(n - 1, i0 + 1), w = Math.max(0, Math.min(1, f - i0));
    const L = J1.loc[i0].map((v, k) => v + (J1.loc[i1][k] - v) * w), Rr = J1.rot[i0].map((v, k) => v + (J1.rot[i1][k] - v) * w);
    const p = (Rr[0] * Math.PI) / 180, y = (Rr[1] * Math.PI) / 180;
    const f3 = V([Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), Math.sin(p)]).normalize();
    const r3 = f3.clone().cross(Zup).normalize(), u3 = r3.clone().cross(f3).normalize();
    camera.position.copy(V(L)); camera.up.copy(u3); camera.lookAt(camera.position.clone().add(f3));
    camera.fov = (2 * Math.atan(view.tanHalfY / lensK(f)) * 180) / Math.PI; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  }
  // (the hero's own camera, J1's first frame, for the racer's matte: during the move the matte is carried along by
  // reprojecting it through a plane at the racer's depth, 8.5 m)
  const c0 = { P: camPos.clone(), F: F.clone(), R: R.clone(), U: U.clone() };

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  // (its reflections: a dark hall with lamp strips, sodium overhead and along the sides, one cold strip high at the back,
  // so the steel shows crisp bright lines rather than a blurred picture)
  const envScene = new THREE.Scene();
  const envRoom = new THREE.Mesh(new THREE.BoxGeometry(60, 60, 30), new THREE.MeshBasicMaterial({ color: 0x060504, side: THREE.BackSide }));
  envScene.add(envRoom);
  const strip = (w, h, d, x, y, z, col, k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k) })); m.position.set(x, y, z); envScene.add(m); };
  // (in the hall's own frame, z up: the tubes overhead, the strips along the walls, the cold one high at the back)
  for (let i = -2; i <= 2; i++) strip(0.5, 18, 0.25, i * 6, 0, 13, 0xffa24a, 9);
  strip(22, 0.4, 0.4, 0, -20, 6, 0xffb066, 6); strip(22, 0.4, 0.4, 0, 20, 2, 0xffb066, 4);
  strip(0.4, 0.4, 10, -18, -8, 4, 0xffd9a8, 5); strip(0.4, 0.4, 10, 18, 8, 4, 0xffd9a8, 5);
  strip(0.3, 14, 0.3, 25, 0, 10, 0xb8ccff, 6);
  const envDark = pmrem.fromScene(envScene, 0).texture;
  envRoom.material.color.set(0x4a3a2a);   // (the hall with its lights on: its walls lit, warm)
  const envLit = pmrem.fromScene(envScene, 0).texture;
  scene.environment = envDark;
  scene.environmentIntensity = 0.75;

  // ---- light --------------------------------------------------------------------------------------------------------
  // (the hall's air, dim; a roof light over the sign from the left, falling off down its face; a cold light from the
  // back of the hall catching the bevels' upper edges, so the letters stand off the dark)
  const hemi = new THREE.HemisphereLight(0x3c4a60, 0x1c1108, 0.1); hemi.position.set(0, 0, 1); scene.add(hemi);
  const roof = new THREE.SpotLight(0xffaa5c, 1.4e7, 0, 0.42, 0.9, 2); scene.add(roof, roof.target);   // (the roof's sodium lamp, upper left)
  roof.castShadow = true; roof.shadow.mapSize.set(2048, 2048); roof.shadow.camera.near = 200; roof.shadow.camera.far = 5000; roof.shadow.bias = -0.0004; roof.shadow.radius = 4;
  const rim = new THREE.SpotLight(0xc9d6ff, 1.3e7, 0, 0.6, 0.8, 2); scene.add(rim, rim.target);   // (strong enough to light the top bevels' edges)
  const lamp = new THREE.PointLight(0xffb469, 0, 0, 2); scene.add(lamp);
  // (a cool fill from the camera's left, low: it lights the letters' sides, so the extrusion reads as depth)
  const fill = new THREE.DirectionalLight(0x9fb8e8, 0.9); scene.add(fill, fill.target);   // (the visitor's work lamp: sodium, its highlights run along the bevels as it moves)

  // ---- the type -----------------------------------------------------------------------------------------------------
  const font = new Font(fontJson), upm = fontJson.resolution, cap = fontJson.capHeight / upm;
  // (r13f2, by the plate's depth: the racer stands 6 to 11 m out, the left post 9.6 m and the service arm 8 m; the hook
  // 14.1 m, the mezzanines 18 to 21 m, the lit window 21 to 23 m, the far wall and its rail 24 to 28 m. At 13.5 m the sign
  // hangs in front of everything from the hook back, so it covers those instead of threading between them, and behind the
  // racer and every nearer prop: half the frame's width, high (its cap band at 0.13), between the left post (x 426) and
  // the service arm (x 1481), which it never reaches through J1 either. Only the racer could stand in front of it (its
  // matte, landings/W/racer.png); seen from J1's moving camera the racer rises toward it more slowly than the sign leaves
  // upward, and it has faded out by frame 30)
  const D = +(Q.get('td') ?? 1350), share = +(Q.get('tw') ?? 0.5), band = +(Q.get('tc') ?? 0.13), across = +(Q.get('tx') ?? -0.008), yaw = ((+(Q.get('tyaw') ?? -7)) * Math.PI) / 180;
  const REFL = Q.get('tr') === '1';
  const chars = [...String(text).toUpperCase()];
  // advances in em, kerned, with the page's tracking (-0.014 em)
  let x = 0; const xs = [];
  chars.forEach((ch, i) => { xs.push(x); const g = fontJson.glyphs[ch] ?? fontJson.glyphs[' ']; x += g.ha / upm - 0.014 + (i + 1 < chars.length ? (fontJson.kern[ch + chars[i + 1]] ?? 0) / upm : 0); });
  const widthEm = x + 0.014;
  const em = (share * 2 * view.tanHalfX * D) / widthEm;   // cm per em
  // the type's frame: its foot on the floor at depth D, centred on the camera's line, facing the camera, turned by yaw
  const Fh = new THREE.Vector3(F.x, F.y, 0).normalize(), Rh = new THREE.Vector3(R.x, R.y, 0).normalize(), Z = new THREE.Vector3(0, 0, 1);
  const capCm0 = (fontJson.capHeight / upm) * em;
  const foot = +(Q.get('tb') ?? camPos.z + (0.5 - band) * 2 * view.tanHalfY * D - capCm0 / 2);   // (the cap band's centre on the band)
  const centre = camPos.clone().addScaledVector(Fh, D).addScaledVector(Rh, across * 2 * view.tanHalfX * D); centre.z = foot;   // (r13f2: x 489 to 1437, y 128 to 234 of 1920 x 1080)
  const group = new THREE.Group();
  const basis = new THREE.Matrix4().makeBasis(Rh, Z, Fh.clone().negate());   // (x right, y up, z toward the camera)
  group.quaternion.setFromRotationMatrix(basis); group.rotateY(yaw); group.position.copy(centre);
  scene.add(group);
  // (the key from the roof over the sign's left end, aimed along it: bright at N, falling off toward the T; the rim from
  // behind and above, catching the bevels' tops)
  fill.position.copy(centre).addScaledVector(Rh, -1600).addScaledVector(Fh, -900); fill.position.z = foot + 25; fill.target.position.copy(centre);
  roof.position.copy(centre).addScaledVector(Rh, -900).addScaledVector(Fh, -750); roof.position.z = foot + 1000; roof.target.position.copy(centre).addScaledVector(Rh, 300);
  rim.position.copy(centre).addScaledVector(Fh, 900).addScaledVector(Rh, 400); rim.position.z = foot + 1400; rim.target.position.copy(centre).addScaledVector(Fh, -300);
  // r13f2: the sign's own lamp, a still warm flood from below in front of it that lights its faces evenly
  const flood = new THREE.SpotLight(0xffd2a0, 0, 0, 0.5, 0.9, 2); scene.add(flood, flood.target);
  const FLOOD = +(Q.get('tf') ?? 1.3e7);   // (?tf=: its strength)
  flood.position.copy(centre).addScaledVector(Fh, -650); flood.position.z = foot - 260; flood.target.position.copy(centre); flood.target.position.z = foot + capCm0 * 0.5;

  // brushed steel faces, the brushing along the word (anisotropic), a shade darker than the polished bevels and sides that
  // catch the sodium light
  // brushed steel faces, darker, the brushing along the word (anisotropic streaks of the lamps); polished steel bevels and
  // sides, bright, crisp lines of the sodium lamps running along them
  const face = new THREE.MeshPhysicalMaterial({ color: 0xbbb2a3, roughness: 0.3, metalness: 1, anisotropy: 1, anisotropyRotation: 0 });
  const side = new THREE.MeshPhysicalMaterial({ color: 0xe8e0d4, roughness: 0.22, metalness: 0.6, clearcoat: 0.5, clearcoatRoughness: 0.06 });   // (part diffuse, so the cool fill shows the extrusion)
  const uDepth = { tMatte: { value: matteTex }, capCm: { value: 1 }, gT: { value: 0 }, mAlpha: { value: 1 }, rAlpha: { value: 1 }, c0P: { value: c0.P }, c0F: { value: c0.F }, c0R: { value: c0.R }, c0U: { value: c0.U }, c0T: { value: new THREE.Vector2(view.tanHalfX, view.tanHalfY) }, tDepth: { value: depthTex }, dRes: { value: new THREE.Vector2(view.size[0], view.size[1]) }, dNF: { value: new THREE.Vector2(view.near, view.far) }, cRes: { value: new THREE.Vector2(1, 1) }, floorZ: { value: 0 } };
  // every material of the type: hidden by the plate where the hangar stands in front, clipped at the floor (it rises out
  // of the floor); the reflection's copy: only where the plate is the floor, darker and fading with its distance below it
  const patch = (mat, mirror) => {
    mat.transparent = true; mat.depthWrite = true;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uDepth, { camPos: { value: camPos }, camF: { value: F } });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying float vLy;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vLy = position.y;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vWorld; varying float vLy; uniform vec2 cRes; uniform float floorZ, capCm, gT, mAlpha, rAlpha; uniform vec3 camPos, camF, c0P, c0F, c0R, c0U; uniform vec2 c0T; uniform sampler2D tMatte;${DEPTH_GLSL}
          float th21(vec2 p){ p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
          float tnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(th21(i), th21(i + vec2(1, 0)), f.x), mix(th21(i + vec2(0, 1)), th21(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          ${mirror ? 'if (vWorld.z > floorZ) discard;' : ''}`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          vec2 suv = gl_FragCoord.xy / cRes;
          // the letters' feet darker (the hall's light comes from above)
          gl_FragColor.rgb *= mix(0.3, 1.0, smoothstep(-0.05, 0.9, vLy / capCm));
          // and its far end a little into the hall's haze
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.075, 0.06, 0.05) * gl_FragColor.a, 0.4 * smoothstep(1200.0, 2000.0, vViewPosition.z));
          ${mirror ? `
          // the floor point this reflection is seen in: it shows only where the plate is that floor; broken by the floor's
          // wet and drier patches and its ripples, stretched by its roughness (the mirror is scaled), fading down
          float t = (camPos.z - floorZ) / max(camPos.z - vWorld.z, 1e-3);
          vec3 fp = camPos + (vWorld - camPos) * t;
          float fz = dot(fp - camPos, camF);
          float vis = seen(suv, fz) * (1.0 - step(fz + 60.0, plateDepth(suv)));
          float below = floorZ - vWorld.z;
          float wet = smoothstep(0.25, 0.7, tnoise(fp.xy * 0.006)) * (0.55 + 0.45 * tnoise(vec2(fp.x * 0.02, fp.y * 0.25)));
          vis *= 1.9 * exp(-below / 150.0) * (0.3 + 0.7 * wet);
          // (the racer's own reflection lies in front of it: the racer's matte mirrored about its foot on the floor)
          vis *= mix(0.12, 1.0, texture2D(tMatte, vec2(suv.x, 0.81 - suv.y)).a) * rAlpha * mAlpha;` : `
          // only the racer stands in front (its matte, crisp): seen from J1's moving camera, the matte is the hero's,
          // carried through a plane at the racer's depth (at the hero's camera this is the pixel itself)
          vec3 rdir = normalize(vWorld - cameraPosition);
          float rt = (850.0 - dot(cameraPosition - c0P, c0F)) / max(dot(rdir, c0F), 1e-4);
          vec3 rq = cameraPosition + rdir * rt - c0P; float rz = max(dot(rq, c0F), 1.0);
          vec2 muv = vec2(dot(rq, c0R) / (rz * c0T.x), dot(rq, c0U) / (rz * c0T.y)) * 0.5 + 0.5;
          float vis = (muv.x < 0.0 || muv.x > 1.0 || muv.y < 0.0 || muv.y > 1.0) ? 1.0 : texture2D(tMatte, muv).a;
          vis *= mAlpha;`}
          float g = th21(gl_FragCoord.xy + fract(gT * 13.0) * 97.0) - 0.5;   // (grain, as the plate's)
          gl_FragColor.rgb += g * 0.035 * (0.4 + gl_FragColor.rgb);
          gl_FragColor *= vis;`);
    };
    mat.customProgramCacheKey = () => (mirror ? 'title-mirror' : 'title');
    mat.premultipliedAlpha = true;
    return mat;
  };
  patch(face, false); patch(side, false);
  const faceM = patch(face.clone(), true), sideM = patch(side.clone(), true);
  faceM.color.multiplyScalar(0.85); sideM.color.multiplyScalar(0.85);

  const geoOpts = { depth: 0.44 * em, bevelEnabled: true, bevelThickness: 0.03 * em, bevelSize: 0.02 * em, bevelSegments: 4, curveSegments: low ? 5 : 10 };
  const letters = [], mirror = new THREE.Group();
  mirror.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, -1.22));   // (about the floor plane z = 0, stretched by the wet floor's roughness)
  scene.add(mirror); mirror.visible = REFL;
  const mirrorInner = new THREE.Group(); mirrorInner.quaternion.copy(group.quaternion); mirrorInner.position.copy(group.position); mirror.add(mirrorInner);
  chars.forEach((ch, i) => {
    if (ch === ' ') return;
    const shapes = font.generateShapes(ch, em);
    if (!shapes.length) return;
    const geo = new THREE.ExtrudeGeometry(shapes, geoOpts);
    geo.translate((xs[i] - widthEm / 2) * em, 0, -geoOpts.depth);   // (the face at z = 0, toward the camera; the depth goes back)
    const m = new THREE.Mesh(geo, [face, side]); m.castShadow = m.receiveShadow = true; group.add(m);
    const r = new THREE.Mesh(geo, [faceM, sideM]); mirrorInner.add(r);
    letters.push({ m, r, i, j: letters.length, x0: (xs[i] - widthEm / 2) * em, w: (fontJson.glyphs[ch].ha / upm) * em });
  });
  const capCm = cap * em;
  uDepth.capCm.value = capCm;
  // r13f2: the sign's backlight on the wall behind it: a soft warm glow round the word's box (two falloffs, near and wide),
  // still, coming up once the letters have landed; added to the picture under the canvas (alpha 0), behind the letters
  const halfW = (widthEm * em) / 2;
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { gK: { value: 0 }, hw: { value: halfW }, cap: { value: capCm } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vP; uniform float gK, hw, cap;
      void main(){
        vec2 q = vec2(max(abs(vP.x) - hw, 0.0), max(max(-vP.y, vP.y - cap), 0.0));
        float d = length(q);
        float g = exp(-d / (cap * 0.45)) * 0.7 + exp(-d / (cap * 1.5)) * 0.3;
        g *= 0.82 + 0.18 * (1.0 - abs(vP.x) / (hw + cap));
        gl_FragColor = vec4(vec3(1.0, 0.64, 0.34) * g * gK, 0.0);
      }`,
    transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2 * (halfW + capCm * 4.5), capCm * 10).translate(0, capCm / 2, -geoOpts.depth - 120), glowMat);
  glow.renderOrder = -1; group.add(glow);
  const GLOW = +(Q.get('tg') ?? 0.3);   // (?tg=: the backlight's strength)
  // the cables it hangs from: thin steel, two over each word, from the letters' tops up out of the frame
  const steel = patch(new THREE.MeshStandardMaterial({ color: 0x9a9690, roughness: 0.35, metalness: 1 }), false);
  // (r13h audit #24: the cables start below the bar: faded out over its 64 px and the 86 under it, so they never cut the links)
  const uBarK = { value: 1 };
  { const base = steel.onBeforeCompile; steel.onBeforeCompile = (sh, r) => { base(sh, r); sh.uniforms.uBarK = uBarK;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBarK;').replace(/}\s*$/, '  gl_FragColor.a *= smoothstep(64.0, 150.0, (cRes.y - gl_FragCoord.y) * uBarK);\n}'); };
    steel.customProgramCacheKey = () => 'title-steel-bar'; }
  const cables = [];
  const words = []; { let cur = []; letters.forEach((L) => { if (cur.length && chars[L.i - 1] === ' ') { words.push(cur); cur = []; } cur.push(L); }); if (cur.length) words.push(cur); }
  for (const w of words) for (const L of [w[0], w[w.length - 1]]) {
    const len = 2400, geo = new THREE.CylinderGeometry(0.55, 0.55, len, 6, 1, true);
    geo.translate(L.x0 + L.w * (L === w[0] ? 0.42 : 0.5) + capCm * 0.13, capCm + len / 2, -geoOpts.depth / 2);   // (over the letter's top, leaning with the italic)
    const c = new THREE.Mesh(geo, steel); c.userData.L = L; group.add(c); cables.push(c);
  }

  function size() {
    // (r13g: at the device's full pixel ratio, whatever it is; it was held to 2560 px wide, two thirds of a 2x screen)
    const dpr = low ? 1 : devicePixelRatio || 1;
    const w = Math.max(innerWidth, (innerHeight * 16) / 9);
    const W = Math.min(4096, Math.round(w * dpr)), H = Math.round((W * 9) / 16);
    renderer.setPixelRatio(1); renderer.setSize(W, H, false);
    uDepth.cRes.value.set(W, H);
    uBarK.value = Math.max(innerHeight, innerWidth * 9 / 16) / H;   // (css px per canvas px, the canvas covering the window)
  }
  size(); addEventListener('resize', size);

  let shown = false, key = '', camF0 = 0;
  return {
    capCm, em, D,
    // rise: 0..1 per letter (index in the name), out: 0..1 (the leave), lampP: the work lamp in the set's cm (or null),
    // power: its strength 0..1, push: the hall's push (src/light/light.js) applied as the plate's own at this depth
    frame({ on, tn = 99, out = 0, lampP = null, power = 0, push = 0, pushAt = [0.48, 0.48], T = 0, cam = 0, hoist = false, lit = 0 }) {
      if (!on) { if (shown) { canvas.style.display = 'none'; shown = false; } return; }
      if (!shown) { canvas.style.display = ''; shown = true; }
      // each letter lowered from the roof on its cables in turn (expo out, 1.5 s, 0.06 s apart), settling with a little
      // overshoot; leaving, the sign is hoisted back up out of the frame, the right end first
      // (r13e: the sign stays in the hall as J1's camera moves past it: hoisted out only with reduced motion; it fades into
      // the hall's dark over J1's frames 14 to 30, while the racer's carried matte still holds, its reflection sooner)
      const n = letters.length, lift = hoist ? out * out * (3 - 2 * out) : 0;
      if (cam !== camF0) { camF0 = cam; camAt(cam); }
      uDepth.mAlpha.value = 1 - clamp((cam - 14) / 16); uDepth.rAlpha.value = 1 - clamp((cam - 1) / 8);
      let k = '';
      for (const L of letters) {
        const j = L.j;
        const kr = clamp((tn - 0.06 * j) / 1.5);
        const r = expoOut(kr) + 0.035 * Math.sin(Math.PI * clamp(kr * 1.6 - 0.35)) * (1 - kr);
        const up = Math.max(0, 1 - r) * 1150 + clamp(lift * 1.2 - (0.2 * (n - 1 - j)) / n) * 1150;   // (from above the frame's top, 6 m up at 16 m)
        L.m.position.y = up; L.r.position.y = up;
        k += up.toFixed(1);
      }
      for (const c of cables) c.position.y = c.userData.L.m.position.y;
      // (the backlight comes up where it is once the last letter has landed, and goes with the sign)
      const gk = GLOW * clamp((tn - 1.3 - 0.06 * (n - 1)) / 0.9) * (1 - lift) * uDepth.mAlpha.value;
      glowMat.uniforms.gK.value = gk;
      // (nothing of it before its first letter starts down: no letter waits at the frame's top edge in the dark)
      const vis = tn >= 0 && lift < 1 && cam < 30;
      if (group.visible !== vis) { group.visible = vis; mirror.visible = vis && REFL; key = ''; }
      uDepth.gT.value = T;
      // (the garage's lights come on as the visitor leaves: the sign takes the lit hall's light with them)
      hemi.intensity = 0.14 + 1.6 * lit; scene.environment = lit > 0.5 ? envLit : envDark; scene.environmentIntensity = 1.1 + 0.6 * lit; roof.intensity = 2.2e7 * (1 + 0.8 * lit); rim.intensity = 1.6e7 * (1 + lit); flood.intensity = FLOOD;   // (r13f1: a little brighter, so the far sign reads at a glance)
      if (lampP) lamp.position.set(lampP[0], -lampP[1], lampP[2]);
      lamp.intensity = 3.4e6 * power;
      // the push: near things drawn smaller about pushAt (the plate's own, src/light/relight.js), at this type's depth
      const pn = clamp((2600 - D) / 1800);
      const sc = 1 - push * pn;
      const tf = sc !== 1 ? `scale(${sc.toFixed(5)})` : '';
      if (canvas.style.transform !== tf) { canvas.style.transform = tf; canvas.style.transformOrigin = `${pushAt[0] * 100}% ${pushAt[1] * 100}%`; }
      const nk = `${k}|${lampP ? lampP.map((v) => (Math.round(v / 3) * 3).toFixed(0)).join() : '-'}|${power.toFixed(2)}|${cam.toFixed(3)}|${lit.toFixed(2)}|${gk.toFixed(3)}`;
      if (nk === key) return;   // (nothing moved: the last frame stands)
      if (!key.startsWith(`${k}|`)) renderer.shadowMap.needsUpdate = true;
      key = nk;
      renderer.render(scene, camera);
    },
    dispose() {
      removeEventListener('resize', size);
      scene.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
      [face, side, faceM, sideM, steel, glowMat].forEach((m) => m.dispose()); depthTex.dispose(); matteTex.dispose(); pmrem.dispose();
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    },
  };
}
