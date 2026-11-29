// UI motion on the drive's own clock: every value is advanced by tick(dt) from the drive's frame (or a film step), never
// by CSS transitions, so a filmed or frozen frame shows exactly the state of that instant. Durations, easings and
// distances come from tokens.js.
import { DUR, EASE, DIST, reducedMotion } from './tokens.js';

// cubic-bezier(x1, y1, x2, y2) as a function of t (Newton on x, then bisection)
export function bezier([x1, y1, x2, y2]) {
  if (x1 === y1 && x2 === y2) return (t) => t;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) { const e = X(t) - x, d = dX(t); if (Math.abs(e) < 1e-6) return Y(t); if (Math.abs(d) < 1e-6) break; t -= e / d; }
    let lo = 0, hi = 1; t = x;
    for (let i = 0; i < 24; i++) { const v = X(t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return Y(t);
  };
}
const EASES = Object.fromEntries(Object.entries(EASE).map(([k, v]) => [k, bezier(v)]));
export const ease = (name) => EASES[name] || EASES.out;

export const M = { reduced: reducedMotion() };   // the drive sets M.reduced from the media query (and tests may)
const dur = (d) => (M.reduced ? Math.min(d, DUR.xs) : d);
const dist = (d) => (M.reduced ? 0 : d);

// one animated number: set(target, duration, easing, delay) starts from wherever it is now
export class Value {
  constructor(v = 0) { this.v = v; this.from = v; this.to = v; this.t = 0; this.d = 0; this.e = EASES.out; }
  set(to, d = DUR.m, e = 'out', delay = 0) {
    if (to === this.to) return this;
    this.from = this.v; this.to = to; this.t = -delay; this.d = dur(d); this.e = ease(e);
    if (this.d <= 0 && delay <= 0) this.v = to;
    return this;
  }
  jump(v) { this.v = this.from = this.to = v; this.t = 0; this.d = 0; return this; }
  tick(dt) {
    if (this.v === this.to) return false;
    this.t += dt;
    if (this.t < 0) return false;
    const k = this.d > 0 ? this.t / this.d : 1;
    this.v = k >= 1 ? this.to : this.from + (this.to - this.from) * this.e(k);
    return true;
  }
  get busy() { return this.v !== this.to; }
}

// an element's opacity, position (in --drv-u units) and scale
export class Box {
  constructor(el, { o = 0, x = 0, y = 0, s = 1, display = '' } = {}) {
    this.el = el; this.o = new Value(o); this.x = new Value(x); this.y = new Value(y); this.s = new Value(s);
    this.display = display; this.on = o > 0;
    this.write();
  }
  // in from a side: 'below' | 'above' | 'left' | 'right' | 'none'
  enter({ from = 'below', d = DUR.s, delay = 0, by = DIST.s, scale = 1, e = 'fade' } = {}) {
    const m = dist(by);
    if (!this.on) {
      this.x.jump(from === 'left' ? -m : from === 'right' ? m : 0); this.y.jump(from === 'below' ? m : from === 'above' ? -m : 0);
      this.s.jump(M.reduced ? 1 : scale); this.o.jump(0);
    }
    this.on = true;
    this.o.set(1, d, e, delay); this.x.set(0, d, e, delay); this.y.set(0, d, e, delay); this.s.set(1, d, e, delay);
    return this;
  }
  exit({ to = 'above', d = DUR.xs, delay = 0, by = DIST.xs } = {}) {
    if (!this.on && !this.o.busy) return this;
    this.on = false;
    const m = dist(by);
    this.o.set(0, d, 'in', delay);
    if (to === 'above') this.y.set(-m, d, 'in', delay); else if (to === 'below') this.y.set(m, d, 'in', delay);
    else if (to === 'left') this.x.set(-m, d, 'in', delay); else if (to === 'right') this.x.set(m, d, 'in', delay);
    return this;
  }
  show(v) { return v ? this.enter() : this.exit(); }
  now(on) { this.on = on; this.o.jump(on ? 1 : 0); this.x.jump(0); this.y.jump(0); this.s.jump(1); this.write(); return this; }
  tick(dt) { let c = this.o.tick(dt); c = this.x.tick(dt) || c; c = this.y.tick(dt) || c; c = this.s.tick(dt) || c; if (c) this.write(); return c; }
  get visible() { return this.o.v > 0.001; }
  write() {
    const st = this.el.style, o = this.o.v;
    st.opacity = o >= 0.999 ? '' : o.toFixed(3);
    const x = this.x.v, y = this.y.v, s = this.s.v;
    st.transform = x || y || s !== 1 ? `translate3d(calc(var(--drv-u,9px) * ${x.toFixed(3)}), calc(var(--drv-u,9px) * ${y.toFixed(3)}), 0)${s !== 1 ? ` scale(${s.toFixed(4)})` : ''}` : '';
    st.visibility = o <= 0.001 ? 'hidden' : '';
  }
}

// digits that roll: each character in its own slot; a changed character slides up out and the new one up in
export class Roller {
  constructor(el, { d = DUR.s } = {}) {
    this.el = el; this.d = d; this.slots = []; this.text = null;
    el.classList.add('dui-roll');
  }
  set(text, animate = true) {
    if (text === this.text) return;
    const old = this.text ?? '';
    this.text = text;
    while (this.slots.length < text.length) {
      const s = document.createElement('span'); s.className = 'dui-slot';
      const a = document.createElement('i'), b = document.createElement('i'); a.className = 'p'; b.className = 'c';
      s.append(a, b); this.el.appendChild(s);
      this.slots.push({ el: s, prev: a, cur: b, ch: '', p: new Value(1) });
    }
    while (this.slots.length > text.length) this.slots.pop().el.remove();
    // align from the right (times grow on the left)
    for (let i = 0; i < text.length; i++) {
      const sl = this.slots[i], ch = text[i], was = old.length === text.length ? old[i] : sl.ch;
      if (ch === sl.ch) continue;
      sl.prev.textContent = was || ''; sl.cur.textContent = ch; sl.ch = ch;
      sl.el.classList.toggle('sep', !/[0-9]/.test(ch));
      if (animate && !M.reduced && was && /[0-9]/.test(ch)) sl.p.jump(0).set(1, this.d, 'out', (text.length - 1 - i) * 0.012);
      else sl.p.jump(1);
      this.write(sl);
    }
  }
  tick(dt) { for (const sl of this.slots) if (sl.p.tick(dt)) this.write(sl); }
  write(sl) {
    const p = sl.p.v;
    sl.cur.style.transform = p >= 1 ? '' : `translate3d(0, ${((1 - p) * 100).toFixed(2)}%, 0)`;
    sl.prev.style.transform = `translate3d(0, ${(-p * 100).toFixed(2)}%, 0)`;
    sl.prev.style.opacity = p >= 1 ? '0' : (1 - p).toFixed(3);
  }
}

// a number that counts toward its target (results, totals): format(v) writes the text
export class Counter {
  constructor(el, format, { d = DUR.l } = {}) { this.el = el; this.format = format; this.d = d; this.v = new Value(0); this.txt = null; }
  set(v, animate = true, delay = 0) { if (animate && !M.reduced) this.v.set(v, this.d, 'count', delay); else this.v.jump(v); this.write(); }
  from(v) { this.v.jump(v); this.write(); return this; }
  tick(dt) { if (this.v.tick(dt)) this.write(); }
  write() { const t = this.format(this.v.v); if (t !== this.txt) { this.txt = t; this.el.textContent = t; } }
}

// a pool of things to tick
export class Motion {
  constructor() { this.items = new Set(); }
  add(x) { this.items.add(x); return x; }
  remove(x) { this.items.delete(x); }
  tick(dt) { for (const x of this.items) x.tick(dt); }
}
