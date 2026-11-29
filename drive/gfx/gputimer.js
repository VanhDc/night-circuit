// Per-pass GPU time with EXT_disjoint_timer_query_webgl2 (inspection only: ?gputime=1). Results arrive a few frames
// late; medians over the last 240 frames per pass. Returns null where the extension is not exposed.
export class GpuTimer {
  constructor(gl) {
    this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.pending = []; this.samples = {}; this.open = null;
  }
  begin(name) {
    if (!this.ext || this.open) return;
    const q = this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open = { name, q };
  }
  end() {
    if (!this.open) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.open); this.open = null;
  }
  poll() {
    if (!this.ext) return;
    const gl = this.gl, disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.pending.length) {
      const p = this.pending[0];
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(p.q, gl.QUERY_RESULT);
      gl.deleteQuery(p.q); this.pending.shift();
      if (disjoint) continue;
      const a = this.samples[p.name] || (this.samples[p.name] = []);
      a.push(ns / 1e6); if (a.length > 240) a.shift();
    }
  }
  report() {
    if (!this.ext) return null;
    const out = {};
    for (const [k, a] of Object.entries(this.samples)) { const s = a.slice().sort((x, y) => x - y); out[k] = { median: +s[s.length >> 1].toFixed(3), p95: +s[Math.floor(s.length * 0.95)].toFixed(3) }; }
    return out;
  }
}
