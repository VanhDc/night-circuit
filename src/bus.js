// A tiny event bus: `section` {id, p, e, el}, `scroll` {y, v, vh}, `speed` {v}, `cue` {name, ...}. Sections and drop-ins
// talk through it. `scroll` and `section` come from the journey once a frame before any other module (src/journey/
// journey.js busFrame): y the smoothed scroll (px), v its speed (px/s); a section's p is its pinned progress (0 as its top
// reaches the screen's top, 1 as its bottom reaches the screen's bottom), e its pass across the screen (0..1).
const map = new Map();
export const bus = {
  on(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); return () => map.get(type).delete(fn); },
  emit(type, data) { const s = map.get(type); if (s) for (const fn of s) fn(data); },
};
