// The takes decoded ahead of the scroll (r13c). A <video> scrubbed by seeking showed a new frame on 55 to 84 % of the
// display frames while the camera moved and jumped two or more frames on 18 to 77 % of them (each seek goes through the
// media pipeline, about 30 to 60 ms): the choppy scroll. Here the clip's own file is read as samples (a progressive MP4,
// moov first, no B-frames, a key frame every few frames) and fed to WebCodecs' VideoDecoder one group of pictures at a
// time, the group under the scroll first, then the next ones in the direction of travel; the decoded frames wait in a
// small cache, and the frame the scroll asks for is drawn the moment it exists. Where WebCodecs or the codec is missing,
// the journey keeps its <video>.
//   const f = await Frames.open(arrayBuffer, fps); f.want(frame, dir); f.get(frame) -> VideoFrame | null; f.close()

// ---- a minimal MP4 reader: one video track, its codec box, and every sample's place, size and key flag ----------------
function readMp4(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  const type = (o) => String.fromCharCode(u8[o + 4], u8[o + 5], u8[o + 6], u8[o + 7]);
  function* boxes(off, end) {
    while (off + 8 <= end) {
      let size = dv.getUint32(off), hdr = 8;
      if (size === 1) { size = Number(dv.getBigUint64(off + 8)); hdr = 16; } else if (size === 0) size = end - off;
      yield { t: type(off), off, end: off + size, body: off + hdr };
      off += size;
    }
  }
  const child = (b, t) => { for (const c of boxes(b.body, b.end)) if (c.t === t) return c; return null; };
  const moov = [...boxes(0, buf.byteLength)].find((b) => b.t === 'moov');
  if (!moov) throw new Error('no moov');
  let stbl = null;
  for (const trak of boxes(moov.body, moov.end)) {
    if (trak.t !== 'trak') continue;
    const mdia = child(trak, 'mdia'), hdlr = mdia && child(mdia, 'hdlr');
    if (!hdlr || type(hdlr.body + 4) !== 'vide') continue;
    stbl = child(child(mdia, 'minf'), 'stbl'); break;
  }
  if (!stbl) throw new Error('no video track');
  // the sample entry and its codec box
  const stsd = child(stbl, 'stsd'), entry = { t: type(stsd.body + 8), off: stsd.body + 8, end: stsd.body + 8 + dv.getUint32(stsd.body + 8) };
  const width = dv.getUint16(entry.off + 32), height = dv.getUint16(entry.off + 34);
  let codec = null, description;
  for (const c of boxes(entry.off + 86, entry.end)) {
    const p = u8.subarray(c.body, c.end);
    if (c.t === 'avcC') { codec = `avc1.${[p[1], p[2], p[3]].map((x) => x.toString(16).padStart(2, '0')).join('')}`; description = p.slice(); }
    if (c.t === 'av1C') {
      const profile = p[1] >> 5, level = p[1] & 31, tier = p[2] >> 7, high = (p[2] >> 6) & 1, twelve = (p[2] >> 5) & 1;
      codec = `av01.${profile}.${String(level).padStart(2, '0')}${tier ? 'H' : 'M'}.${high ? (twelve ? '12' : '10') : '08'}`;
    }
  }
  if (!codec) throw new Error(`codec ${entry.t}`);
  // sample sizes, chunk offsets, samples per chunk, key samples
  const stsz = child(stbl, 'stsz'), n = dv.getUint32(stsz.body + 8), fixed = dv.getUint32(stsz.body + 4);
  const size = (i) => (fixed || dv.getUint32(stsz.body + 12 + i * 4));
  const stco = child(stbl, 'stco'), co64 = child(stbl, 'co64');
  const chunks = [];
  if (stco) { const m = dv.getUint32(stco.body + 4); for (let i = 0; i < m; i++) chunks.push(dv.getUint32(stco.body + 8 + i * 4)); }
  else { const m = dv.getUint32(co64.body + 4); for (let i = 0; i < m; i++) chunks.push(Number(dv.getBigUint64(co64.body + 8 + i * 8))); }
  const stsc = child(stbl, 'stsc'), runs = [];
  for (let i = 0, m = dv.getUint32(stsc.body + 4); i < m; i++) runs.push([dv.getUint32(stsc.body + 8 + i * 12), dv.getUint32(stsc.body + 12 + i * 12)]);
  const stss = child(stbl, 'stss'), key = new Uint8Array(n);
  if (stss) for (let i = 0, m = dv.getUint32(stss.body + 4); i < m; i++) key[dv.getUint32(stss.body + 8 + i * 4) - 1] = 1; else key.fill(1);
  const samples = [];
  let s = 0;
  for (let c = 0; c < chunks.length && s < n; c++) {
    let per = runs[0][1]; for (const [first, k] of runs) if (c + 1 >= first) per = k;
    let off = chunks[c];
    for (let j = 0; j < per && s < n; j++, s++) { const z = size(s); samples.push({ off, size: z, key: !!key[s] }); off += z; }
  }
  return { codec, description, width, height, samples, u8 };
}

// ---- decoding ahead ---------------------------------------------------------------------------------------------------
// (every decoded frame made and closed, for a measurement: window.__vf; made - closed is what the caches hold)
const VF = (globalThis.__vf ??= { made: 0, closed: 0 });

export class Frames {
  static async open(buf, fps) {
    if (!('VideoDecoder' in window)) return null;
    let m; try { m = readMp4(buf); } catch { return null; }
    const base = { codec: m.codec, codedWidth: m.width, codedHeight: m.height, optimizeForLatency: true, ...(m.description ? { description: m.description } : {}) };
    // the GPU's decoder where there is one (a desktop Chrome), the browser's own otherwise; the journey keeps its <video>
    // when neither takes the config, and goes back to it if the decoder fails later (onDead)
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
      const config = { ...base, hardwareAcceleration };
      try { const s = await VideoDecoder.isConfigSupported(config); if (s.supported) return new Frames(m, config, fps); } catch {}
    }
    return null;
  }
  constructor(m, config, fps) {
    Object.assign(this, { m, config, fps, n: m.samples.length, w: m.width, h: m.height, hw: config.hardwareAcceleration === 'prefer-hardware' });
    // the groups of pictures: each starts at a key sample
    this.gopOf = new Int32Array(this.n); this.gops = [];
    m.samples.forEach((s, i) => { if (s.key || !this.gops.length) this.gops.push([i, i]); this.gops[this.gops.length - 1][1] = i; this.gopOf[i] = this.gops.length - 1; });
    this.cache = new Map(); this.pending = new Set(); this.pendingKey = new Set(); this.cap = 24; this.ahead = 4; this.target = 0; this.speed = 0; this.onFrame = null; this.onDead = null; this.dead = false;
    this.decoder = new VideoDecoder({
      output: (frame) => {
        VF.made++;
        const i = Math.round((frame.timestamp * this.fps) / 1e6);
        const g = this.gopOf[i];
        if (g != null && this.gops[g][1] === i) this.pending.delete(g);
        if (g != null && this.gops[g][0] === i) this.pendingKey.delete(g);
        this.lastOut = performance.now(); this.stall = 0;
        if (this.dead || this.cache.has(i) || Math.abs(i - this.target) > this.cap) { frame.close(); VF.closed++; return; }
        this.cache.set(i, frame); this.trim(this.cap);
        this.onFrame?.(i);
      },
      error: (e) => { if (this.dead) return; this.dead = true; this.error = e; this.onDead?.(e); },
    });
    this.decoder.configure(config);
  }
  chunk(i, key) {
    this.lastFeed = performance.now();
    const s = this.m.samples[i], us = 1e6 / this.fps;
    this.decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: Math.round(i * us), duration: Math.round(us), data: this.m.u8.subarray(s.off, s.off + s.size) }));
  }
  feed(g) {
    if (this.dead || g < 0 || g >= this.gops.length || this.pending.has(g)) return;
    const [a, b] = this.gops[g];
    let all = true; for (let i = a; i <= b; i++) if (!this.cache.has(i)) { all = false; break; }
    if (all) return;
    this.pending.add(g);
    for (let i = a; i <= b; i++) this.chunk(i, i === a);
  }
  // a group's key frame alone (a fast scroll: the frames between are mixed from the keys either side)
  feedKey(g) {
    if (this.dead || g < 0 || g >= this.gops.length || this.pending.has(g) || this.pendingKey.has(g) || this.cache.has(this.gops[g][0])) return;
    this.pendingKey.add(g); this.chunk(this.gops[g][0], true);
  }
  // the scroll asks for frame f, travelling in direction dir: its group first, then the next ones ahead (about 12
  // frames), one behind. When the scroll outruns the decoder (groups queued that it has already passed), the queue is
  // dropped and the group under the scroll goes first. Faster than about 1.5 frames a display frame only the groups' key
  // frames are decoded (a third of the work), the picture mixed between them.
  want(f, dir = 1) {
    if (this.dead) return;
    f = Math.max(0, Math.min(this.n - 1, Math.round(f)));
    this.speed = this.speed * 0.7 + Math.abs(f - this.target) * 0.3; this.target = f;
    const g = this.gopOf[f], d = dir < 0 ? -1 : 1, fast = this.speed > 1.5;
    const busy = this.pending.size + this.pendingKey.size;
    // a decoder that has work but has given nothing back for 0.6 s (a GPU decoder starved of output buffers by the frames
    // held here, which raises no error): the cache is cut back once, and if it still gives nothing the journey goes back
    // to the <video>
    const now = performance.now();
    if (busy && this.decoder.decodeQueueSize + busy > 0 && now - Math.max(this.lastOut ?? now, this.lastFeed ?? now) > 600) {
      if (!this.stall) { this.stall = now; this.trim(4); this.lastFeed = now; }
      else if (now - this.stall > 900) { this.dead = true; this.error = new Error('no output'); this.onDead?.(); return; }
    }
    // (fast, only the group's key frame is decoded: that is the frame to have, not f)
    const need = fast ? this.gops[g][0] : f;
    if (!this.cache.has(need) && !this.pending.has(g) && !this.pendingKey.has(g) && busy >= 2) {
      try { this.decoder.reset(); this.decoder.configure(this.config); } catch { this.dead = true; this.onDead?.(); return; }
      this.pending.clear(); this.pendingKey.clear();
    }
    if (fast) { for (let k = 0; k <= this.ahead + 2; k++) { if (this.pendingKey.size >= this.ahead + 2 || this.decoder.decodeQueueSize > 4 * this.ahead) break; this.feedKey(g + k * d); } return; }
    this.feed(g);
    for (let k = 1; k <= this.ahead + 1; k++) { if (this.pending.size >= this.ahead + 1 || this.decoder.decodeQueueSize > 4 * this.ahead) break; this.feed(g + (k <= this.ahead ? k * d : -d)); }
  }
  // the decoded frames either side of x (a frame with its fraction), within r frames: [a, b, weight of b]
  around(x, r = 7) {
    let a = null, b = null;
    for (const i of this.cache.keys()) { if (i <= x && x - i <= r && (a == null || i > a)) a = i; if (i >= x && i - x <= r && (b == null || i < b)) b = i; }
    if (a == null && b == null) return null;
    if (a == null) return [b, null, 0];
    if (b == null || b === a) return [a, null, 0];
    return [a, b, (x - a) / (b - a)];
  }
  // the decoded frame to show for f while nothing is near: the nearest one behind it in the direction of travel
  best(f, dir = 1) {
    let b = null, bd = 1e9;
    for (const i of this.cache.keys()) { const dd = (f - i) * (dir < 0 ? -1 : 1); const cost = dd >= 0 ? dd : 4 - dd * 4; if (cost < bd) { bd = cost; b = i; } }
    return bd <= 40 ? b : null;
  }
  get(f) { return this.cache.get(f) ?? null; }
  trim(keep) {
    if (this.cache.size <= keep) return;
    const order = [...this.cache.keys()].sort((x, y) => Math.abs(y - this.target) - Math.abs(x - this.target));
    for (const i of order.slice(0, this.cache.size - keep)) { this.cache.get(i).close(); VF.closed++; this.cache.delete(i); }
  }
  close() { this.dead = true; for (const fr of this.cache.values()) { fr.close(); VF.closed++; } this.cache.clear(); try { this.decoder.close(); } catch {} }
}
