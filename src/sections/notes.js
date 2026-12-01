// Garage notes (r13c; r13d on the stage: markup src/sections/markup.js notes(), styles css/notes.css, the scene
// notes-scene.js). Three dated entries, the racer only. On the stage the pictures are lit plates standing in depth in the
// dark hall, the newest largest and nearest; the section holds for two screens while the camera drifts past them, each
// plate coming to the front in turn with a band of light crossing it, the pointer shifting the view a little. Each date
// (a big narrow figure) and its line stand in the dark beside their plate, never on it, and are strongest while it is
// in front. Without the stage: the three pictures in a row, the newest twice as wide, each opening as it comes up.
// Capture: __tpl.set({ at: 'notes:<p>', px, py, t }) (freeze=1).
import { box, pinBox, pinned, inPin } from './scroll.js';
import { portraitK } from './portrait.js';
import { ver } from '../media.js';

const clamp = (x) => Math.min(1, Math.max(0, x));
const io2 = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const out3 = (x) => 1 - Math.pow(1 - x, 3);

export function notesSection(ctx, el) {
  const { reduced } = ctx;
  const pin = el.querySelector('.notes__pin');
  const head = el.querySelector('.notes__head');
  const items = [...el.querySelectorAll('.note')].map((n) => ({ el: n, pic: n.querySelector('.note__pic'), copy: n.querySelector('.note__copy'), src: ver(n.dataset.img), last: '', size: null }));
  let scene = null, live = false, lastH = '';

  // without the stage: each picture's window opens as it comes up the screen
  function tick() {
    if (live) return;
    const vh = innerHeight;
    const hr = inPin(el, pin, head);
    const h = reduced ? '1' : out3(clamp((vh * 0.92 - hr.top) / (vh * 0.3))).toFixed(3);
    if (h !== lastH) { lastH = h; pin.style.setProperty('--nh', h); }
    items.forEach((it, i) => {
      const r = inPin(el, pin, it.pic);
      if (r.bottom < -50 || r.top > vh + 50) return;
      const k = reduced ? 1 : clamp((vh * 0.95 - r.top) / (vh * 0.5) - (i ? 0.1 + 0.08 * i : 0));
      const v = `${io2(clamp(k / 0.85)).toFixed(3)} ${out3(clamp((k - 0.5) / 0.45)).toFixed(3)}`;
      if (v === it.last) return;
      it.last = v; const [w, tx] = v.split(' ');
      it.el.style.setProperty('--nw', w); it.el.style.setProperty('--nt', tx);
    });
  }
  tick();

  return {
    id: 'notes', el, tick: () => tick(),
    async build(engine) {
      const env = await engine.env();
      const mod = await import('./notes-scene.js');
      scene = await mod.makeNotesScene(engine.stage, env, items.map((it) => it.src));
      items.forEach((it, i) => { it.copy.dataset.side = mod.SIDE[i]; });
      this.scene = scene;
      await engine.compile(scene.scene, scene.camera);
    },
    warm(engine) {
      const info = { ...engine.stage.size, T: 0 };
      scene.update({ p: 0, px: 0.5, py: 0.5, T: 0, frameTop: 0 }, info);
      engine.stage.warmScene('3d', (r, t) => scene.render(r, t), info);
    },
    ready() { live = true; el.classList.add('live'); for (const it of items) { it.el.style.removeProperty('--nw'); it.el.style.removeProperty('--nt'); } },
    dropped() { live = false; el.classList.remove('live'); },
    item(t, dt, P, info) {
      const r = box(el);
      if (!scene || r.bottom <= 0 || r.top >= innerHeight) return null;
      const pr = pinBox(el, pin), p = pinned(el), vh = innerHeight, vw = innerWidth;
      const boxes = scene.update({ p, px: P.x, py: P.y, T: t, frameTop: pr.top }, info);
      // the headline rises as the section comes up (as without the stage)
      // (and gives way as the drift begins, before the plates pass under it)
      const hh = reduced ? '1' : (out3(clamp((vh * 0.92 - (pr.top + 104)) / (vh * 0.3))) * (1 - clamp((p - 0.12) / 0.12))).toFixed(3);
      if (hh !== lastH) { lastH = hh; pin.style.setProperty('--nh', hh); }
      // each date and line in the open third beside its plate, a fixed gutter from the plate's edge on screen (measured
      // from the plate itself every frame, so no window shape can bring them together), shown while its plate is featured
      const G = 56, m = 64, pk = portraitK(vw / vh), mm = Math.min(64, Math.max(24, vw * 0.034));
      items.forEach((it, i) => {
        const b = boxes[i];
        if (pk > 0.5) {   // (a portrait screen: the date and line over the plate in the dark of the hall, across the screen; under it they sat on its reflection)
          const ka = Math.min(1, Math.max(0, (b.f - 0.42) / 0.3)), a = b.behind ? 0 : ka * ka * (3 - 2 * ka), w = Math.min(560, vw - 2 * mm);
          const v = `p ${b.y0.toFixed(0)} ${w.toFixed(0)} ${a.toFixed(3)}`;
          if (v === it.last) return;
          it.last = v;
          Object.assign(it.copy.style, { left: '0px', top: `${(b.y0 - 28).toFixed(0)}px`, bottom: 'auto', width: `${w.toFixed(0)}px`, opacity: a.toFixed(3), transform: `translate3d(${mm.toFixed(0)}px, calc(-100% + ${((1 - a) * 16).toFixed(1)}px), 0)` });
          return;
        }
        if (it.copy.style.top) { it.copy.style.top = ''; it.copy.style.bottom = ''; }
        const right = it.copy.dataset.side !== 'left';
        const x0 = right ? Math.max(b.x1 + G, vw * 0.62) : m, x1 = right ? vw - m : Math.min(b.x0 - G, vw * 0.38);
        const w = Math.min(384, x1 - x0);
        const ka = Math.min(1, Math.max(0, (b.f - 0.42) / 0.3));   // (r13h: each caption arrives with its plate)
        const a = b.behind || w < 220 ? 0 : ka * ka * (3 - 2 * ka);   // (only while its plate has settled, and only with room)
        const v = `${x0.toFixed(0)} ${w.toFixed(0)} ${a.toFixed(3)}`;
        if (v === it.last) return;
        it.last = v;
        it.copy.style.left = '0px'; it.copy.style.width = `${Math.max(220, w).toFixed(0)}px`;
        it.copy.style.opacity = a.toFixed(3); it.copy.style.transform = `translate3d(${(right ? x0 : x1 - Math.max(220, w)).toFixed(0)}px, ${((1 - a) * 16).toFixed(1)}px, 0)`;
      });
      return {
        kind: '3d', top: r.top, bottom: r.bottom, share: Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / vh,
        feather: [r.top > 0 ? vh * 0.2 : 0, r.bottom < vh ? vh * 0.2 : 0], line: [r.top + vh * 0.1, r.top > 0 ? 0.4 * Math.sin(Math.PI * Math.min(1, r.top / vh)) : 0],
        post: { curve: 'aces', exposure: 0.754 * 1.3, bloom: 0.2, threshold: 3.0, knee: 1.5, contrast: 1.12, vignette: 0.36, near: 0.1, far: 200, look: { amount: 0.15, warm: [1.14, 0.93, 0.68], cool: [0.84, 0.9, 1.06], grain: 0.03 } },   // (r13i: the same curve as its neighbours)
        render: (renderer, target) => scene.render(renderer, target),
      };
    },
    set() { tick(); },
    state: () => ({ ready: !!scene }),
  };
}
