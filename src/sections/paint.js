// The paint shop (r13c; markup src/sections/markup.js paint(), styles css/paint.css, the scene paint-scene.js). The
// racer live on the hangar's turntable; six small racers on a rail at the right are the picker. Choosing one repaints the
// body: a front of new paint runs from the nose to the tail with a band of hot light riding it and a lamp travelling with
// it, while the livery's name changes at the frame's foot (the old name sinks, the new one rises letter by letter) and the
// ring's bounce under the hull and the air behind take a little of the colour (sodium stays the base). The choice is kept
// on this device for the browser drive (drive/game/looks.js saveLivery: the drive opens in it). The section pins for three
// screens: the scroll takes the camera round the racer, from the front three-quarter to the rear.
// Capture: __tpl.set({ at: 'paint:<p>', livery, wipe: 0..1, t, px, py }) (freeze=1: deterministic).
import { pinned, box, pinBox } from './scroll.js';
import { LOOK } from '../look.js';

const PAINT_LOOK = { ...LOOK, amount: 0.32 };

const KEY = 'drive.livery';   // (the drive's own key, drive/game/looks.js)
const SWEEP = 1.25;

export function paintSection(ctx, el) {
  const { freeze, reduced } = ctx;
  const chips = [...el.querySelectorAll('[data-livery]')];
  const nameEl = el.querySelector('[data-paint-name]');
  const note = el.querySelector('[data-paint-note]');
  const zoneEls = [el.querySelector('.paint__copy'), nameEl, el.querySelector('.paint__pick'), note];   // (the words: no lamp near them)
  const ids = chips.map((c) => c.dataset.livery);
  const names = Object.fromEntries(chips.map((c) => [c.dataset.livery, c.dataset.name]));
  let kept = null;
  try { kept = localStorage.getItem(KEY); } catch { /* private window */ }
  let cur = ids.includes(kept) ? kept : el.dataset.first || ids[0];
  let scene = null, sweepT0 = null, T = 0, frozenWipe = null, noteT = null;

  // the name at the frame's foot: one span per letter; on a change the old letters sink into the floor line at its foot
  // and the new ones rise out of it, one after another, on the sweep's clock (so a frozen frame shows the same)
  let nameAnim = null;   // { old, next, t0 }
  const ease = { in: (x) => x * x * x, out: (x) => 1 - Math.pow(1 - x, 3) };
  function putName(id, animate) {
    const word = (names[id] || id).toUpperCase();
    const next = document.createElement('span'); next.className = 'paint__word';
    next.innerHTML = [...word].map((ch) => `<span>${ch === ' ' ? '&nbsp;' : ch}</span>`).join('');
    if (nameAnim) { nameAnim.old?.remove(); nameAnim = null; }
    const old = nameEl.querySelector('.paint__word');
    if (!animate || reduced) { nameEl.replaceChildren(next); return; }
    nameEl.append(next);
    nameAnim = { old, next, t0: T };
    nameStep(0);
  }
  function nameStep(k) {
    if (!nameAnim) return;
    const { old, next } = nameAnim;
    if (old) [...old.children].forEach((sp, i) => { const e = ease.in(Math.min(1, Math.max(0, (k - i * 0.025) / 0.42))); sp.style.translate = `0 ${(e * 1.02).toFixed(4)}em`; sp.style.opacity = (1 - 0.7 * e).toFixed(3); });
    [...next.children].forEach((sp, i) => { const e = ease.out(Math.min(1, Math.max(0, (k - 0.16 - i * 0.05) / 0.85))); sp.style.translate = e >= 1 ? '' : `0 ${((1 - e) * 1.02).toFixed(4)}em`; sp.style.opacity = e >= 1 ? '' : Math.min(1, e * 2.5).toFixed(3); });
    if (k >= 0.16 + next.children.length * 0.05 + 0.85) { old?.remove(); nameAnim = null; }
  }
  function mark() { for (const c of chips) { const on = c.dataset.livery === cur; c.setAttribute('aria-checked', String(on)); c.tabIndex = on ? 0 : -1; }   // (one stop for the Tab key: the arrows move within)
    el.style.setProperty('--chip', chips.find((c) => c.dataset.livery === cur)?.style.getPropertyValue('--c') || ''); }
  function choose(id, { save = true, animate = true } = {}) {
    if (!ids.includes(id) || id === cur) return;
    cur = id; mark(); putName(id, animate);
    if (save) {
      try { localStorage.setItem(KEY, id); } catch { /* private window: chosen for this visit only */ }
      dispatchEvent(new CustomEvent('nc:livery', { detail: id }));   // (r13i: the pass takes it too)
      if (note) { note.textContent = note.dataset.kept; note.classList.add('on'); clearTimeout(noteT); noteT = setTimeout(() => note.classList.remove('on'), 2600); }
    }
    if (scene) { if (animate && !reduced) { scene.begin(id); sweepT0 = T; } else scene.set(id); }
    if (nameAnim) nameAnim.t0 = T;
  }
  chips.forEach((c, i) => {
    c.addEventListener('click', () => choose(c.dataset.livery));
    c.addEventListener('keydown', (e) => {   // a radio group: the arrows move the choice
      const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return; e.preventDefault();
      const n = chips[(i + d + chips.length) % chips.length]; n.focus(); choose(n.dataset.livery);
    });
  });
  mark(); putName(cur, false);

  const api = {
    id: 'paint', el,
    async build(engine, step = async () => {}) {
      const { makePaintScene } = await import('./paint-scene.js');
      const [data, env, ibl, look] = await Promise.all([engine.racer(), engine.env(), engine.ibl('hangar'), engine.look()]);
      scene = makePaintScene(engine.stage, data, env, { livery: cur, ibl, look });
      this.scene = scene;
      if (ctx.Q.has('dev')) window.__paint = scene;   // (look-dev: the scene in the console)
      // the small racers for the rail, one a frame once the scene is up
      const thumbs = async () => {
        for (const c of chips) {
          if (!this.scene) return;
          try { const cv = scene.thumb(c.dataset.livery); cv.setAttribute('aria-hidden', 'true'); c.querySelector('canvas')?.remove(); c.prepend(cv); } catch (e) { ctx.report(`paint: ${e.message || e}`); return; }
          await step();
        }
      };
      await engine.compile(scene.scene, scene.camera);
      await thumbs();
    },
    // drawn once into one pixel ahead of its first frame (src/sections/index.js)
    warm(engine) {
      const info = { ...engine.stage.size, T: 0 };
      scene.update({ p: 0, px: 0.5, py: 0.5, T: 0, dt: 0, sweep: null, frameTop: 0 }, info);
      engine.stage.warmScene('3d', (r, t) => scene.render(r, t), info);
    },
    // what the stage draws this frame, or null when off screen
    item(t, dt, P, info) {
      T = t;
      const r = box(el);
      if (!scene || r.bottom <= 0 || r.top >= innerHeight) return null;
      const p = pinned(el);
      let sweep = null;
      if (nameAnim) nameStep(frozenWipe != null ? frozenWipe * SWEEP : t - nameAnim.t0);
      if (frozenWipe != null) sweep = frozenWipe;
      else if (sweepT0 != null) { sweep = (t - sweepT0) / SWEEP; if (sweep >= 1) { sweep = 1; sweepT0 = null; } }
      const pin = pinBox(el, el.firstElementChild);
      scene.update({ p, px: P.x, py: P.y, T: t, dt, sweep, frameTop: pin.top, zones: zoneEls.map((z) => z.getBoundingClientRect()) }, info);
      if (sweep === 1 && frozenWipe == null) { /* (the change is done: the body is all the new paint) */ }
      const vh = innerHeight, top = r.top, enter = top > 0 ? Math.sin(Math.PI * Math.min(1, top / vh)) : 0;
      return {
        kind: '3d', top, bottom: r.bottom, share: Math.max(0, Math.min(r.bottom, vh) - Math.max(top, 0)) / vh,
        feather: [top > 0 ? vh * 0.24 : 0, r.bottom < vh ? vh * 0.2 : 0], line: [top + vh * 0.12, 0.55 * enter],
        // (the page's grade with less of its colour removed: the liveries are the point here)
        // (r13i: the plates' curve, ACES at their exposure, for the racer lit by the hangar map: src/sections/look.js)
        post: { curve: 'aces', exposure: 0.754 * 1.15, saturation: 0.9, bloom: 0.13, threshold: 4.0, knee: 2.0, contrast: 1.16, vignette: 0.34, near: 0.1, far: 200, look: { ...PAINT_LOOK, amount: 0.12 } },
        render: (r2, target) => scene.render(r2, target),
      };
    },
    set(o) {
      if (o.livery && ids.includes(o.livery)) {
        const was = cur, changed = cur !== o.livery || !!o.from; cur = o.livery; mark();
        if (o.wipe != null && o.wipe < 1) { if (changed || !nameAnim) { nameEl.replaceChildren(); const w = document.createElement('span'); w.className = 'paint__word'; w.innerHTML = [...(names[o.from && ids.includes(o.from) ? o.from : was] || '').toUpperCase()].map((ch) => `<span>${ch === ' ' ? '&nbsp;' : ch}</span>`).join(''); nameEl.append(w); putName(cur, true); } }
        else putName(cur, false);
        if (scene) {
          if (o.wipe != null && o.wipe < 1) { scene.set(o.from && ids.includes(o.from) ? o.from : was); scene.begin(cur); }
          else scene.set(cur);
        }
      }
      frozenWipe = o.wipe != null && o.wipe < 1 ? Math.max(0, +o.wipe) : null;
    },
    state: () => ({ livery: cur, ready: !!scene, lamps: scene?.lampView() }),
  };
  // (r13h: a livery chosen on the pass is the paint shop's too)
  addEventListener('nc:livery', (e) => { if (e.detail !== cur && ids.includes(e.detail)) api.set({ livery: e.detail }); });
  return api;
}
