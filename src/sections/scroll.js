// Where the sections after the journey read the scroll (r13c). The scroll itself is the scroll engine's (bus 'scroll'
// {y}, once a frame from src/journey/journey.js before any module; Lenis-smoothed, and the window is at that position),
// and a pinned section's progress its 'section' {id, p} (the same measure as here); a frozen capture reads the window.
// Boxes are measured once (their place in the document) and again only when the page's size changes, so no frame reads
// layout: a box on screen is its place minus the scroll.
import { bus } from '../bus.js';

const clamp = (x) => Math.min(1, Math.max(0, x));
const frozen = () => document.documentElement.classList.contains('freeze');
let busY = null, busYAt = 0, busP = null;
bus.on('scroll', (s) => { if (s && Number.isFinite(s.y)) { busY = s.y; busYAt = performance.now(); } });
bus.on('section', (s) => { if (s && s.id != null && Number.isFinite(s.p)) (busP ??= new Map()).set(s.id, [s.p, performance.now()]); });
export const scrollTop = () => (!frozen() && busY != null && performance.now() - busYAt < 100 ? busY : scrollY);

// places in the document, measured on first use and after any change of the page's size
const geo = new Map();
const forget = () => geo.clear();
addEventListener('resize', forget);
new ResizeObserver(forget).observe(document.body);
document.fonts?.ready.then(forget);
function place(el) {
  let m = geo.get(el);
  if (!m) { const r = el.getBoundingClientRect(); m = { top: r.top + scrollY, h: r.height, left: r.left, w: r.width }; geo.set(el, m); }
  return m;
}
// the element's box on screen (css px, y down)
export function box(el) { const m = place(el), y = scrollTop(); return { top: m.top - y, bottom: m.top + m.h - y, h: m.h, left: m.left, w: m.w }; }
// a sticky pin (top 0) inside its section: where it is on screen
export function pinBox(el, pin) {
  const b = box(el), ph = place(pin).h;
  const top = b.top > 0 ? b.top : Math.min(0, b.bottom - ph);
  return { top, bottom: top + ph, h: ph, left: 0, w: place(pin).w };
}
// an element inside a sticky pin: its place within the pin, measured once, under the pin's box on screen
const rel = new Map();
export function inPin(el, pin, child) {
  let o = rel.get(child);
  if (!o || !geo.has(child)) { const a = child.getBoundingClientRect(), b = pin.getBoundingClientRect(); o = { top: a.top - b.top, h: a.height, left: a.left, w: a.width }; rel.set(child, o); place(child); }
  const p = pinBox(el, pin);
  return { top: p.top + o.top, bottom: p.top + o.top + o.h, h: o.h, left: o.left, w: o.w };
}
// a pinned section's progress: 0 as its top reaches the screen's top, 1 as its bottom reaches the screen's bottom
export function pinned(el) {
  const b = busP?.get(el.id);
  if (b && performance.now() - b[1] < 100 && !frozen()) return b[0];
  const r = box(el);
  return clamp(-r.top / Math.max(1, r.h - innerHeight));
}
// how far the element has come up the screen: 0 with its top at the screen's bottom, 1 with its top at the screen's top
export function arriving(el) { return clamp(1 - box(el).top / innerHeight); }
// its share of the screen (0..1)
export function share(el) { const r = box(el); return clamp((Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / innerHeight); }
