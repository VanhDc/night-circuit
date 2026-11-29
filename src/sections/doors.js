// The modes as two doors (r13c; markup src/sections/markup.js doors(), styles css/doors.css, the picture doors-scene.js).
// The screen split by one seam slanted as the name's italic: Race at the left, the time trial at the right. The door under
// the pointer (or holding the focus) opens to 62 % of the width while the other closes to 38 % and dims; the seam is a bar
// of glass with a line of sodium light in it. Each door's word stands in the name's cut at its foot, scaled to the door's
// width as it opens and closes (never cut), one line under it. The section pins for a screen and a half: it arrives as a
// line of light, and the pictures light outward from the seam. Without the stage the two pictures stand side by side.
// Capture: __tpl.set({ at: 'modes:<p>', door: 'race' | 'trial' | null, px, py, t }) (freeze=1).
import { arriving, box, pinBox } from './scroll.js';

const SLANT = 0.12;   // (the seam's lean: x per unit of height, in the frame's width; about the italic's 12 degrees at 16:9)
const damp = (c, t, tau, dt) => (dt > 0 ? t + (c - t) * Math.exp(-dt / tau) : t);

export function doorsSection(ctx, el) {
  const { freeze, reduced } = ctx;
  const pin = el.firstElementChild;
  const doors = [...el.querySelectorAll('.door')].map((d) => ({ el: d, id: d.dataset.door, word: d.querySelector('.door__word > span'), foot: d.querySelector('.door__foot'), w0: 0 }));
  let scene = null, hover = null, focus = null, forced, seam = 0.5, vel = 0, oa = 0.8, ob = 0.8, last = '';
  // which door the pointer is over (the seam's x at the pointer's row)
  addEventListener('pointermove', (e) => {
    if (freeze) return;
    const r = pinBox(el, pin);
    if (e.clientY < r.top || e.clientY > r.bottom || r.bottom < 0 || r.top > innerHeight) { hover = null; return; }
    const qy = (e.clientY - r.top) / r.h, sx = seam + SLANT * (0.5 - qy);
    hover = e.clientX / r.w < sx ? 0 : 1;
  }, { passive: true });
  el.addEventListener('pointerleave', () => { hover = null; });
  doors.forEach((d, i) => { d.el.addEventListener('focusin', () => { focus = i; }); d.el.addEventListener('focusout', () => { focus = null; }); });

  // each word's width at its set size, measured once the faces are in
  const measure = () => { for (const d of doors) { d.word.style.scale = '1'; d.w0 = d.word.getBoundingClientRect().width; } };
  document.fonts?.ready.then(measure); measure();
  addEventListener('resize', measure);

  function layout(dt) {
    const want = forced !== undefined ? forced : focus ?? hover;
    const to = want === 0 ? 0.62 : want === 1 ? 0.38 : 0.5;
    const prev = seam;
    seam = reduced ? to : damp(seam, to, 0.42, dt);
    vel = dt > 0 ? (seam - prev) / dt : 0;
    oa = damp(oa, want === 1 ? 0 : want === 0 ? 1 : 0.82, 0.35, dt);
    ob = damp(ob, want === 0 ? 0 : want === 1 ? 1 : 0.82, 0.35, dt);
    // the words: each scaled to fit its door at the foot (the seam's x there), from its outer edge
    const W = pin.clientWidth, m = parseFloat(getComputedStyle(el).getPropertyValue('--m')) || 64;
    const sxFoot = seam + SLANT * (0.5 - 0.9);
    const room = [sxFoot * W - m * 1.6, (1 - sxFoot) * W - m * 1.6 - SLANT * 0.2 * W];
    const v = doors.map((d, i) => Math.min(1, room[i] / Math.max(1, d.w0)).toFixed(3)).join(' ') + ` ${oa.toFixed(2)} ${ob.toFixed(2)}`;
    if (v !== last) {
      last = v; const p = v.split(' ');
      doors.forEach((d, i) => { d.word.style.scale = p[i]; d.el.style.setProperty('--open', p[2 + i]); });
      el.style.setProperty('--seam', seam.toFixed(4));
    }
  }

  return {
    id: 'modes', el,
    async build(engine) {
      const { makeDoorsScene } = await import('./doors-scene.js');
      const imgs = [...el.querySelectorAll('.door__pic img')].map((i) => new URL(i.getAttribute('src'), document.baseURI).href);
      const fr = doors.map((d) => { try { return JSON.parse(d.el.dataset.frame || '{}'); } catch { return {}; } });
      scene = await makeDoorsScene(engine.stage, { a: imgs[0], b: imgs[1], fa: fr[0], fb: fr[1] });
      this.scene = scene;
      if (ctx.Q.has('dev')) window.__doors = scene;   // (look-dev)
      await engine.compile(scene.scene, scene.camera);
    },
    ready() { el.classList.add('live'); },
    dropped() { el.classList.remove('live'); },
    warm(engine) { const info = { ...engine.stage.size, T: 0 }; engine.stage.warmScene('2d', (r) => scene.render(r, info), info); },
    item(t, dt, P, info) {
      layout(dt);
      const r = box(el);
      if (!scene || r.bottom <= 0 || r.top >= innerHeight) return null;
      const pr = pinBox(el, pin), U = scene.U;
      const arr = arriving(el);
      U.uTop.value = pr.top; U.uH.value = pr.h; U.uSeam.value = seam; U.uSlant.value = SLANT;
      U.uOpenA.value = oa; U.uOpenB.value = ob; U.uT.value = t; U.uVel.value = vel; U.uPtr.value.set(P.x, P.y);
      U.uReveal.value = reduced ? 1 : Math.min(1, Math.max(0, (arr - 0.38) / 0.55));
      U.uOn.value = Math.min(1, arr / 0.3);
      const vh = innerHeight;
      return {
        kind: '2d', top: r.top, bottom: r.bottom, share: Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / vh,
        feather: [r.top > 0 ? vh * 0.16 : 0, 0], line: [0, 0],
        render: (renderer, t, inf) => scene.render(renderer, inf ?? info),
      };
    },
    set(o) { if ('door' in o) forced = o.door == null ? undefined : doors.findIndex((d) => d.id === o.door); if (freeze && o.dt == null) { seam = forced === 0 ? 0.62 : forced === 1 ? 0.38 : 0.5; oa = forced === 1 ? 0 : forced === 0 ? 1 : 0.82; ob = forced === 0 ? 0 : forced === 1 ? 1 : 0.82; layout(0); } },
    state: () => ({ seam: +seam.toFixed(3), ready: !!scene }),
  };
}
