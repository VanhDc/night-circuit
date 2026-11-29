// Downloads and decodes everything the drive draws. Nothing here runs until mount() calls load().
// Bytes: the files listed in manifest.json plus the JSON tables (track, replay, materials); ~16.5 MB.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { applyTrackDelta } from './delta.js';

const RAW = { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'none' };

// shared: { base, files } fetches those files from another look's folder (the bytes are identical there)
// delta: the look's track is the shared track.glb plus track-delta.json/.bin from its own folder (gfx/delta.js)
// ver: the page's own URL versioning (a file's content hash as a query, so a re-exported asset is a new URL); identity
// where the drive runs on its own
export async function loadAssets(base, { signal, onProgress, quality = 'high', shared = null, delta = false, total = 16.6e6, ver = (u) => u } = {}) {
  const url = (p) => ver((shared?.files?.includes(p) ? shared.base : base) + p);
  let bytes = 0, done = 0;
  const tick = (n) => { bytes += n; onProgress?.(Math.min(1, bytes / total)); };
  const fetchBuf = async (p) => {
    const r = await fetch(url(p), { signal });
    if (!r.ok) throw new Error(`drive: ${p} ${r.status}`);
    const b = await r.arrayBuffer();
    tick(b.byteLength); done++;
    return b;
  };
  const fetchJson = async (p) => JSON.parse(new TextDecoder().decode(await fetchBuf(p)));
  const bitmap = async (p) => createImageBitmap(new Blob([await fetchBuf(p)]), RAW);

  const [track, replay, light, probes, racerInfo, texInfo, world, fixtures] = await Promise.all([
    fetchJson('track.json'), fetchJson('replay.json'), fetchJson('track-light.json'), fetchJson('probes.json'),
    fetchJson('racer.json'), fetchJson('tex/textures.json'), fetchJson('world-materials.json'), fetchJson('fixtures.json'),
  ]);

  await MeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const glb = async (p) => { const b = await fetchBuf(p); return new Promise((res, rej) => loader.parse(b, '', res, rej)); };

  const lmFiles = Object.entries(light.atlases).map(([k, a]) => [Number(k), a]);
  const texSets = Object.keys(texInfo.sets);   // the surface sets the assets ship (road and concrete at least)
  const [trackGltf, racerGltf, lmBitmaps, probeBitmaps, texBitmaps, trackDelta] = await Promise.all([
    glb('track.glb'), glb('racer.glb'),
    Promise.all(lmFiles.map(([, a]) => bitmap(a.file))),
    Promise.all(probes.probes.map((p) => bitmap(p.file))),
    Promise.all(texSets.flatMap((s) => ['albedo', 'roughness', 'normal'].map((k) => bitmap(texInfo.sets[s].files[k].file)))),
    delta ? Promise.all([fetchJson('track-delta.json'), fetchBuf('track-delta.bin')]) : null,
  ]);
  if (trackDelta) applyTrackDelta(trackGltf.scene, trackDelta[0], new Uint8Array(trackDelta[1]), MeshoptDecoder);

  // lightmaps: raw log-encoded bytes, decoded in the shader (track-light.json "decode")
  const lightmaps = {};
  lmFiles.forEach(([k, a], n) => {
    const t = new THREE.Texture(lmBitmaps[n]);
    t.flipY = false; t.channel = 1; t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = quality === 'low' ? 4 : 8; t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    lightmaps[k] = { texture: t, K: a.K, v0: a.v0, vmax: a.vmax };
  });

  // surface maps (UV0, 1 unit = 4 m; the repeat per slot is set by the materials, tex/textures.json "slots")
  const tex = {};
  texSets.forEach((s, si) => {
    tex[s] = {};
    ['albedo', 'roughness', 'normal'].forEach((k, ki) => {
      const t = new THREE.Texture(texBitmaps[si * 3 + ki]);
      t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = k === 'albedo' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = quality === 'low' ? 4 : 16; t.needsUpdate = true;
      tex[s][k] = t;
    });
  });

  // probes: decoded on the CPU to half-float radiance (rows flipped: a DataTexture's first row is v = 0, the bottom)
  const probeData = probes.probes.map((p, n) => decodeProbe(probeBitmaps[n], p));
  probeBitmaps.forEach((b) => b.close?.());
  return { track, replay, light, probes, probeData, fixtures, racerInfo, texInfo, world, trackGltf, racerGltf, lightmaps, tex, bytes, files: done };
}

// the probes again (WebGL context restored: their PMREM targets died with the context); HTTP-cached
export async function loadProbeData(base, probes, signal, ver = (u) => u) {
  const bm = await Promise.all(probes.probes.map(async (p) => { const r = await fetch(ver(base + p.file), { signal }); return createImageBitmap(await r.blob(), RAW); }));
  const out = probes.probes.map((p, n) => decodeProbe(bm[n], p));
  bm.forEach((b) => b.close?.());
  return out;
}

function pixels(bmp) {
  const w = bmp.width, h = bmp.height;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const cx = cv.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  cx.drawImage(bmp, 0, 0);
  return { data: cx.getImageData(0, 0, w, h).data, w, h };
}

// radiance = v0 * (exp2(y * K) - 1), y = byte / 255 (probes.json "decode"); a 256-entry table of half floats
function decodeProbe(bmp, p) {
  const { data, w, h } = pixels(bmp);
  const lut = new Uint16Array(256), lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) { lin[i] = p.v0 * (Math.pow(2, (i / 255) * p.K) - 1); lut[i] = THREE.DataUtils.toHalfFloat(lin[i]); }
  const out = new Uint16Array(w * h * 4), one = THREE.DataUtils.toHalfFloat(1);
  let sum = 0, sumLow = 0, nLow = 0;
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4, dst = y * w * 4;
    const lat = Math.cos(((h - 1 - y + 0.5) / h - 0.5) * Math.PI); // solid-angle weight of the row (image top = up)
    for (let x = 0; x < w; x++) {
      const a = src + x * 4, b = dst + x * 4;
      out[b] = lut[data[a]]; out[b + 1] = lut[data[a + 1]]; out[b + 2] = lut[data[a + 2]]; out[b + 3] = one;
      const L = 0.2126 * lin[data[a]] + 0.7152 * lin[data[a + 1]] + 0.0722 * lin[data[a + 2]];
      sum += L * lat;
      if (y > h * 0.3 && y < h * 0.62) { sumLow += L * lat; nLow += lat; }   // around the horizon: what the eye adapts to
    }
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
  t.needsUpdate = true;
  return { texture: t, meanLum: sum / (w * h * 2 / Math.PI), horizonLum: sumLow / Math.max(1, nLow) };
}
