// Shared motion: custom easing, segments, damping, per-letter type on/off, counters, cached style writes.
// Everything here is a pure function of its inputs, so a frozen page (freeze=1) gives the same frame for the same state.
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, k) => a + (b - a) * k;
export const seg = (x, a, b) => clamp((x - a) / (b - a));
export const win = (x, a, b, c, d) => seg(x, a, b) * (1 - seg(x, c, d));

// cubic-bezier(x1, y1, x2, y2) as an easing function (Newton with a bisection fallback)
export function bezier(x1, y1, x2, y2) {
  const A = (a, b) => 1 - 3 * b + 3 * a, B = (a, b) => 3 * b - 6 * a, C = (a) => 3 * a;
  const calc = (t, a, b) => ((A(a, b) * t + B(a, b)) * t + C(a)) * t;
  const slope = (t, a, b) => 3 * A(a, b) * t * t + 2 * B(a, b) * t + C(a);
  return (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) { const s = slope(t, x1, x2); if (Math.abs(s) < 1e-6) break; t -= (calc(t, x1, x2) - x) / s; }
    if (t < 0 || t > 1 || Math.abs(calc(t, x1, x2) - x) > 1e-4) { let lo = 0, hi = 1; t = x; for (let i = 0; i < 24; i++) { const v = calc(t, x1, x2); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; } }
    return calc(t, y1, y2);
  };
}
export const E = {
  out: bezier(0.16, 1, 0.3, 1),      // entrances
  in: bezier(0.7, 0, 0.84, 0),       // exits
  inOut: bezier(0.76, 0, 0.24, 1),   // moves that start and land
  soft: bezier(0.33, 1, 0.68, 1),
  snap: bezier(0.2, 0, 0, 1),
};

// framerate-independent damping toward a target (tau in seconds)
export const damp = (cur, target, tau, dt) => (tau <= 0 || dt <= 0 ? target : target + (cur - target) * Math.exp(-dt / tau));

// cached writes: only touch the DOM when a value changes (rounded)
const cache = new WeakMap();
export function setVar(el, name, v, digits = 4) {
  if (!el) return;
  const s = typeof v === 'number' ? (Math.round(v * 10 ** digits) / 10 ** digits).toString() : v;
  let m = cache.get(el); if (!m) cache.set(el, (m = new Map()));
  if (m.get(name) === s) return; m.set(name, s);
  if (name.startsWith('--')) el.style.setProperty(name, s); else el.style[name] = s;
}
export function setText(el, s) {
  if (!el) return; let m = cache.get(el); if (!m) cache.set(el, (m = new Map()));
  if (m.get('#text') === s) return; m.set('#text', s); el.textContent = s;
}

// letters: k 0..1 over the whole set; each letter gets its own window. `dir` 1 = rise in, -1 = rise out.
export function typeOn(chars, k, { stagger = 0.06, span = 0.55, y = 0.55, skew = 0, ease = E.out, from = 0 } = {}) {
  const n = chars.length; if (!n) return;
  const total = span + stagger * (n - 1);
  for (let i = 0; i < n; i++) {
    const a = seg(k * total, from + stagger * i, from + stagger * i + span), e = ease(a);
    const el = chars[i];
    setVar(el, 'transform', e >= 1 ? 'none' : `translate3d(0, ${((1 - e) * y).toFixed(4)}em, 0)${skew ? ` skewX(${((1 - e) * skew).toFixed(2)}deg)` : ''}`);
    setVar(el, 'opacity', Math.min(1, a * 1.6), 3);
  }
}
export function typeOff(chars, k, { stagger = 0.04, span = 0.5, y = -0.5, ease = E.in } = {}) {
  const n = chars.length; if (!n) return;
  const total = span + stagger * (n - 1);
  for (let i = 0; i < n; i++) {
    const a = seg(k * total, stagger * i, stagger * i + span), e = ease(a);
    if (a <= 0) continue;
    setVar(chars[i], 'transform', `translate3d(0, ${(e * y).toFixed(4)}em, 0)`);
    setVar(chars[i], 'opacity', 1 - e, 3);
  }
}

// a figure that counts up and lands: tabular figures keep the width; ease out with a tiny settle
export function count(el, to, k, decimals = 0, grouping = true) {
  const v = to * E.out(clamp(k));
  const s = grouping ? v.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : v.toFixed(decimals);
  setText(el, s);
}

export const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
