// The pass's own material maps (r17), made in code at load (no files): a 2x2 twill carbon weave, seamless.
//
// carbonWeave(): a 4 x 4 cell tile (one twill repeat), each cell one tow wide. Per texel:
//   R, G  the surface slope across x and y (signed, scaled by SLOPE), from a height field of round tows that dip where
//         they pass under the crossing tow, with fine fibres along each tow
//   B     the height (0 in the gaps between tows, 1 on a tow's crown): the shader darkens the gaps with it
//   A     the tow's direction: 0 along y (warp), 1 along x (weft); the shader turns the anisotropic lobe with it
// Seeded, so the same weave comes out every time.
import * as THREE from 'three';

export const CARBON = { tileMm: 5.4, slope: 3.0 };   // (4 tows of 1.3 mm: a fine 1K twill as on a card; SLOPE: the slope that maps to 1)

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function carbonWeave({ size = 512, seed = 3301, anisotropy = 8 } = {}) {
  const N = size, C = N / 4, rnd = mulberry32(seed);
  // per tow: a brightness and a fibre phase; per fibre row (48 across a tow): a small height
  const towK = Float32Array.from({ length: 8 }, () => 0.85 + 0.3 * rnd());
  const fib = Float32Array.from({ length: 4 * 48 * 2 }, () => rnd());   // (fibre rows: hairlines along each tow)
  const H = new Float32Array(N * N), D = new Uint8Array(N * N);
  const md = (a, m) => ((a % m) + m) % m;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = Math.floor(x / C), j = Math.floor(y / C);
    const warpOver = md(i - j, 4) < 2;   // (2/2 twill: the warp floats over two cells, then the weft)
    // the tow on top: weft runs along x (across coordinate y), warp along y (across coordinate x)
    const across = warpOver ? (x % C) / C : (y % C) / C;
    // where in its float of two cells: 0 where it comes up, 1 where it goes under
    const s = warpOver ? (md(i - j, 4) * C + (y % C)) / (2 * C) : ((md(i - j, 4) - 2) * C + (x % C)) / (2 * C);
    const v = 2 * across - 1;
    const crown = Math.sqrt(Math.max(0, 1 - v * v));                 // (a round tow: its sheen runs along it as a lens)
    const along = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s))), 0.45);
    const row = Math.floor(across * 48), towId = warpOver ? i : 4 + j;
    const f = fib[(towId % 4) * 96 + (warpOver ? 0 : 48) + row] - 0.5;
    H[y * N + x] = (0.45 + 0.55 * crown * along) * towK[towId] + 0.06 * f * crown;   // (tows packed tight: no gap shows)
    D[y * N + x] = warpOver ? 0 : 255;
  }
  const data = new Uint8Array(N * N * 4), px = CARBON.tileMm / N, k = 1 / CARBON.slope;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const h = (xx, yy) => H[md(yy, N) * N + md(xx, N)];
    // heights in mm: a tow's crown ~0.06 mm over its sides
    const gx = ((h(x + 1, y) - h(x - 1, y)) * 0.06) / (2 * px), gy = ((h(x, y + 1) - h(x, y - 1)) * 0.06) / (2 * px);
    const o = (y * N + x) * 4;
    data[o] = Math.round(Math.min(1, Math.max(0, 0.5 + 0.5 * gx * k)) * 255);
    data[o + 1] = Math.round(Math.min(1, Math.max(0, 0.5 + 0.5 * gy * k)) * 255);   // (row 0 at v 0: the slope along v)
    data[o + 2] = Math.round(Math.min(1, Math.max(0, H[y * N + x])) * 255);
    data[o + 3] = D[y * N + x];
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.flipY = false;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = anisotropy; tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
