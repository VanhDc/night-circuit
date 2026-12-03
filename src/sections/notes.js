// Build notes (r19; markup src/sections/markup.js notes(), styles css/notes.css, the scene notes-scene.js): the latest
// from the game's build, three dated notes, around a slotted glass sphere that hangs before the note's gameplay frame.
// The section holds for three screens; the scroll walks the notes: the sphere turns with it, and at each change it spins
// and the next frame opens outward from it like a lens. The pointer drags the sphere round (it keeps turning, slowing);
// a note in the list, clicked, travels there. The notes' dates and lines are the page's words, at the left, the newest
// first; the one shown is lit, its line open. Without the stage: the first frame stands behind the list, dim.
// Capture: __tpl.set({ at: 'notes:<p>', px, py, t }) (freeze=1): note, opening and turn are functions of p and t.
import { box, pinned } from './scroll.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const HW = 0.14;   // (half the width of a change, in notes)

export function notesSection(ctx, el) {
  const { reduced, freeze } = ctx;
  const items = [...el.querySelectorAll('.nt')];
  const srcs = items.map((n) => n.dataset.reel), focus = items.map((n) => (n.dataset.focus ? n.dataset.focus.split(' ').map(Number) : null));
  const N = items.length;
  let scene = null, live = false, shown = -1, circle = null;
  // where the notes stand in the section's progress: note i's own stretch, the changes between
  const at = (p) => {
    const f = clamp(p * N, 0, N - 1e-4);
    for (let k = 1; k < N; k++) { const w = (f - (k - HW)) / (2 * HW); if (w > 0 && w < 1) return { f, a: k - 1, b: k, w, cur: w < 0.5 ? k - 1 : k }; }
    const c = Math.floor(f); return { f, a: c, b: c, w: 0, cur: c };
  };
  const mark = (i) => { if (i === shown) return; shown = i; items.forEach((n, k) => { n.classList.toggle('on', k === i); n.querySelector('.nt__b')?.setAttribute('aria-current', k === i ? 'true' : 'false'); }); };
  // a note in the list travels to its stretch
  items.forEach((n, i) => n.querySelector('.nt__b')?.addEventListener('click', () => {
    const r = el.getBoundingClientRect(), span = r.height - innerHeight, y = r.top + scrollY + span * ((i + 0.5) / N);
    if (ctx.lenis && !reduced) ctx.lenis.scrollTo(y, { duration: 1.1 }); else scrollTo(0, y);
  }));
  // the drag: round the sphere, with weight (live only)
  const D = { on: false, x: 0, v: 0, yaw: 0, t: 0 };
  el.addEventListener('pointerdown', (e) => {
    if (freeze || !circle || !live) return;
    if (Math.hypot(e.clientX - circle.cx, e.clientY - circle.cy) > circle.r) return;
    D.on = true; D.x = e.clientX; D.t = performance.now(); el.setPointerCapture?.(e.pointerId); el.classList.add('held');
  });
  el.addEventListener('pointermove', (e) => {
    if (circle && live && !freeze) el.classList.toggle('over', Math.hypot(e.clientX - circle.cx, e.clientY - circle.cy) < circle.r);
    if (!D.on) return;
    const dx = e.clientX - D.x, now = performance.now(), dt = Math.max(1, now - D.t) / 1000;
    const dyaw = (dx / Math.max(120, circle.r)) * 1.4;
    D.yaw += dyaw; D.v = dyaw / dt; D.x = e.clientX; D.t = now;
  });
  const up = () => { if (!D.on) return; D.on = false; el.classList.remove('held'); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);

  // the stand-in: the first note's frame placed as the stage places it (its focus behind where the sphere hangs), so the
  // live scene takes over on the same picture
  const stand = el.querySelector('.notes__stand img');
  const placeStand = () => {
    if (!stand) return;
    const W = innerWidth, H = innerHeight, portrait = W / H < 0.9, r = portrait ? Math.min(H * 0.2, W * 0.42) : H * 0.316;
    const cx = portrait ? W * 0.5 : W * 0.67, cy = portrait ? H * 0.33 : H * 0.53;
    Object.assign(stand.style, { position: 'absolute', width: `${2 * r}px`, height: `${2 * r}px`, left: `${cx - r}px`, top: `${cy - r}px`, objectFit: 'cover', borderRadius: '50%', maxWidth: 'none' });
  };
  if (stand) { stand.complete ? placeStand() : stand.addEventListener('load', placeStand, { once: true }); addEventListener('resize', placeStand); }
  function tick() { mark(at(pinned(el)).cur); }
  tick();

  return {
    id: 'notes', el, tick: () => { if (!live) tick(); },
    async build(engine) {
      const env = await engine.env();
      const mod = await import('./notes-scene.js');
      scene = await mod.makeNotesScene(engine.stage, env, srcs, focus);
      if (freeze) await scene.loadRest();   // (captures: every reel there before the first frame)
      this.scene = scene;
      await engine.compile(scene.scene, scene.camera);
    },
    warm(engine) {
      const info = { ...engine.stage.size, T: 0 };
      scene.update({ a: 0, b: 0, w: 0, frame: 0, phase: 0, yaw: 0, pitch: 0.3, px: 0.5, py: 0.5, frameTop: 0, q: 1 }, info);
      engine.stage.warmScene('3d', (r, t) => scene.render(r, t), info);
    },
    ready() { live = true; el.classList.add('live'); scene?.loadRest?.(); },
    dropped() { live = false; el.classList.remove('live'); },
    item(t, dt, P, info) {
      const r = box(el), vh = innerHeight;
      if (!scene || r.bottom <= 0 || r.top >= vh) return null;
      const p = pinned(el), s = at(p);
      mark(s.cur);
      // the turn: slow with the clock, with the scroll, a spin at each change, and the visitor's drag with its weight
      if (!D.on && dt) { D.yaw += D.v * dt; D.v *= Math.exp(-dt / 0.9); }
      const spins = [1, 2].reduce((a, k) => { const w = clamp((s.f - (k - HW)) / (2 * HW)); return a + w * w * (3 - 2 * w); }, 0);
      const yaw = (reduced ? 0 : t * 0.22) + s.f * Math.PI * 2.2 + spins * Math.PI * 0.85 + D.yaw;
      // the zoetrope: each slot's turn (eleven round the middle) is the next frame; the reel also runs by itself, slowly
      const turns = (yaw * 11) / (2 * Math.PI), frame = (((Math.floor(turns + (reduced ? 0 : t * 8)) % 24) + 24) % 24), phase = turns - Math.floor(turns);
      const pitch = 0.32 + (P.y - 0.5) * 0.25;
      // (the pin's top on screen: the section's while it comes, 0 while it holds, its bottom's less a screen as it goes)
      const frameTop = r.top > 0 ? r.top : Math.min(0, r.bottom - vh);
      circle = scene.update({ a: s.a, b: s.b, w: s.w, frame, phase, yaw, pitch, px: P.x, py: P.y, frameTop, q: info.q ?? 1 }, info);
      return {
        kind: '3d', top: r.top, bottom: r.bottom, share: Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / vh,
        feather: [r.top > 0 ? vh * 0.2 : 0, r.bottom < vh ? vh * 0.2 : 0], line: [0, 0],
        post: { curve: 'aces', exposure: 0.754 * 1.35, bloom: 0.34, threshold: 1.6, knee: 1.2, contrast: 1.12, vignette: 0.36, near: 0.1, far: 200, look: { amount: 0.15, warm: [1.14, 0.93, 0.68], cool: [0.84, 0.9, 1.06], grain: 0.03 } },
        render: (renderer, target) => scene.render(renderer, target),
      };
    },
    set() { tick(); },
    state: () => ({ ready: !!scene, note: shown, circle: circle ? { cx: Math.round(circle.cx), cy: Math.round(circle.cy), r: Math.round(circle.r) } : null }),
  };
}
