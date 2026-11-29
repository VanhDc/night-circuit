// A look's track as a delta on another look's geometry (tools/gamesite-drive/neon-delta.mjs writes it): the neon look
// loads the sodium track.glb (the same vertices) and this file gives it its own lightmap UVs and, in the meshes where
// its bake gave faces other material slots or kept more buildings, its own triangles over the shared vertices.
//   meshes[]: { name, mode: 'uv1' | 'gather', prims[]: { mat, count, uv1, source?, gather?, index?, own? } }
// Every stream is meshopt-encoded ({ offset, length, count, stride, mode } into the .bin).
import * as THREE from 'three';

export function applyTrackDelta(scene, delta, bin, decoder) {
  const dec = (r, Arr) => {
    const out = new Uint8Array(r.count * r.stride);
    decoder.decodeGltfBuffer(out, r.count, r.stride, bin.subarray(r.offset, r.offset + r.length), r.mode);
    return Arr ? new Arr(out.buffer) : out;
  };
  // a component of an attribute as stored (normalized integers stay integers; interleaved or not)
  const raw = (a) => (a.isInterleavedBufferAttribute
    ? { arr: a.data.array, stride: a.data.stride, off: a.offset, size: a.itemSize }
    : { arr: a.array, stride: a.itemSize, off: 0, size: a.itemSize });
  for (const m of delta.meshes) {
    const node = scene.getObjectByName(m.name);
    if (!node) throw new Error(`track delta: no mesh ${m.name}`);
    const parts = node.isMesh ? [node] : node.children.filter((c) => c.isMesh);   // in primitive order
    if (m.mode === 'uv1') {
      for (const p of m.prims) {
        const part = parts[p.source];
        if (!part || part.material.name !== p.mat) throw new Error(`track delta: ${m.name}/${p.mat} does not match`);
        part.geometry.setAttribute('uv1', new THREE.BufferAttribute(dec(p.uv1, Uint16Array), 2, true));
      }
      continue;
    }
    // gather: new primitives over the source mesh's vertices (plus the vertices only this look has)
    const src = parts.map((part) => ({ position: raw(part.geometry.attributes.position), normal: raw(part.geometry.attributes.normal), uv: raw(part.geometry.attributes.uv) }));
    const types = { position: parts[0].geometry.attributes.position, normal: parts[0].geometry.attributes.normal, uv: parts[0].geometry.attributes.uv };
    const built = m.prims.map((p) => {
      const g = dec(p.gather, Uint32Array), n = p.count;
      const own = p.own ? { position: { arr: dec(p.own.position, Float32Array), stride: 3 }, normal: { arr: new Int8Array(dec(p.own.normal).buffer), stride: 4 }, uv: { arr: dec(p.own.uv, Float32Array), stride: 2 } } : null;
      const geo = new THREE.BufferGeometry();
      for (const key of ['position', 'normal', 'uv']) {
        const t = types[key], size = t.itemSize, Arr = (t.isInterleavedBufferAttribute ? t.data.array : t.array).constructor;
        const out = new Arr(n * size);
        for (let v = 0; v < n; v++) {
          const s = g[v], pi = s >>> 24, vi = s & 0xffffff;
          if (pi === 0xff) { const o = own[key]; for (let c = 0; c < size; c++) out[v * size + c] = o.arr[vi * o.stride + c]; }
          else { const r = src[pi][key]; for (let c = 0; c < size; c++) out[v * size + c] = r.arr[vi * r.stride + r.off + c]; }
        }
        geo.setAttribute(key, new THREE.BufferAttribute(out, size, t.normalized));
      }
      geo.setAttribute('uv1', new THREE.BufferAttribute(dec(p.uv1, Uint16Array), 2, true));
      geo.setIndex(new THREE.BufferAttribute(dec(p.index, p.index.type === 'u16' ? Uint16Array : Uint32Array), 1));
      return { geo, mat: p.mat };
    });
    // swap them in: the node's own geometry (a single-primitive node) or its children
    if (node.isMesh) {
      node.geometry.dispose(); node.geometry = built[0].geo; node.material.name = built[0].mat;
      for (const b of built.slice(1)) node.add(new THREE.Mesh(b.geo, new THREE.MeshStandardMaterial({ name: b.mat })));
    } else {
      for (const part of parts) { part.geometry.dispose(); part.material.dispose?.(); node.remove(part); }
      for (const b of built) node.add(new THREE.Mesh(b.geo, new THREE.MeshStandardMaterial({ name: b.mat })));
    }
  }
}
