// The modes as two doors (r13c; markup src/sections/markup.js doors(), styles css/doors.css, the picture doors-scene.js).
// r17: two panels set in from the screen's edges over the words, split by one gap slanted as the name's italic: Race at
// the left, the time trial at the right. The door under the pointer (or holding the focus; else the scroll: Race over the
// pin's first half, the time trial over its second) opens to 62 % of the width while the other closes to 38 %, recedes
// and dims. Each door's word stands in the name's cut at its foot, scaled to the door's
// width as it opens and closes (never cut), one line under it. The section pins for a screen and a half: it arrives as a
// line of light, and the pictures light outward from the seam. Without the stage the two pictures stand side by side.
// Capture: __tpl.set({ at: 'modes:<p>', door: 'race' | 'trial' | null, px, py, t }) (freeze=1).
import { arriving, box, pinBox, pinned } from './scroll.js';

const SLANT = 0.12;   // (the seam's lean: x per unit of height, in the frame's width; about the italic's 12 degrees at 16:9)
const damp = (c, t, tau, dt) => (dt > 0 ? t + (c - t) * Math.exp(-dt / tau) : t);

export function doorsSection(ctx, el) {
  const { freeze, reduced } = ctx;
  const pin = el.firstElementChild;
  const doors = [...el.querySelectorAll('.door')].map((d) => ({ el: d, id: d.dataset.door, word: d.querySelector('.door__word > span'), foot: d.querySelector('.door__foot'), w0: 0 }));
  let scene = null, hover = null, focus = null, forced, seam = 0.5, vel = 0, oa = 0.8, ob = 0.8, last = '', tapped = null;
  // (a phone: the scroll through the pin opens Race, then the time trial, the open door's words across the screen; a tap
  // on a door opens it on any touch screen: css/phone.css)
  const phone = matchMedia('(max-width: 720px)');
  // which door the pointer is over (the seam's x at the pointer's row)
  const doorAt = (e) => {
    const r = pinBox(el, pin);
    if (e.clientY < r.top || e.clientY > r.bottom || r.bottom < 0 || r.top > innerHeight) return null;
    const qy = (e.clientY - r.top) / r.h, sx = seam + SLANT * (0.5 - qy);
    return e.clientX / r.w < sx ? 0 : 1;
  };
  addEventListener('pointermove', (e) => {
    if (freeze || e.pointerType === 'touch') return;
    hover = doorAt(e);
  }, { passive: true });
  el.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') hover = null; });
  // (a tap, not the start of a swipe: click never fires after a scroll)
  let tapY = 0;
  el.addEventListener('click', (e) => { if (e.pointerType === 'touch' && !e.target.closest('a, button')) { tapped = doorAt(e); tapY = scrollY; } });
  // (scrolling on a quarter of a screen hands the doors back to the scroll)
  addEventListener('scroll', () => { if (tapped != null && Math.abs(scrollY - tapY) > innerHeight * 0.25) tapped = null; }, { passive: true });
  doors.forEach((d, i) => { d.el.addEventListener('focusin', () => { focus = i; }); d.el.addEventListener('focusout', () => { focus = null; }); });

  // each word's width at its set size, measured once the faces are in; and the panels' box over the words (r17): set in by
  // the page's margin, from under the bar to 28 px over the highest of the words (their layout, not their scale)
  const panel = { l: 64, t: 92, r: 1856, b: 780 };
  let marg = 64;
  const measure = () => {
    // (the words' layout boxes, free of their scale and of the reveal's transforms: the open door's word grows to its full
    // size, its ink about 13 px under its box's top, so the panels stop 12 px over the box: clear of the ink at any size)
    const tops = [];
    for (const d of doors) { d.word.style.scale = '1'; d.w0 = d.word.getBoundingClientRect().width; const y = d.foot.offsetTop + d.word.offsetTop; if (d.foot.offsetHeight > 0) tops.push(y); }
    // (--m is a clamp(): its resolved value is the race foot's left, set to var(--m))
    const cs = getComputedStyle(el), m = doors[0]?.foot.offsetLeft || 64, bar = parseFloat(cs.getPropertyValue('--bar')) || 64;
    marg = m;
    panel.l = m; panel.r = innerWidth - m; panel.t = bar + (phone.matches ? 16 : 40);   // (the canvas's width: the same margin both sides of the window)
    panel.b = Math.max(panel.t + 160, (tops.length ? Math.min(...tops) : pin.clientHeight * 0.72) - (phone.matches ? 16 : 12));
  };
  document.fonts?.ready.then(measure); measure();
  addEventListener('resize', measure);

  function layout(dt) {
    const one = phone.matches;
    const want = forced !== undefined ? forced : focus ?? (one ? tapped ?? (pinned(el) < 0.5 ? 0 : 1) : hover ?? tapped ?? (pinned(el) < 0.5 ? 0 : 1));
    const open = one ? 0.74 : 0.62;
    const to = want === 0 ? open : want === 1 ? 1 - open : 0.5;
    if (one && el.dataset.open !== String(want)) el.dataset.open = String(want); else if (!one && el.dataset.open) delete el.dataset.open;
    const prev = seam;
    seam = reduced ? to : damp(seam, to, 0.42, dt);
    vel = dt > 0 ? (seam - prev) / dt : 0;
    oa = damp(oa, want === 1 ? 0 : want === 0 ? 1 : 0.82, 0.35, dt);
    ob = damp(ob, want === 0 ? 0 : want === 1 ? 1 : 0.82, 0.35, dt);
    // the words: each scaled to fit its door at the foot (the seam's x there), from its outer edge
    const W = pin.clientWidth, m = marg;
    const sxFoot = seam + SLANT * (0.5 - 0.9);
    const room = one ? [W - m * 2, W - m * 2] : [sxFoot * W - m * 1.6, (1 - sxFoot) * W - m * 1.6 - SLANT * 0.2 * W];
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
      U.uReveal.value = reduced ? 1 : Math.min(1, Math.max(0, (arr - 0.3) / 0.5));
      U.uOn.value = Math.min(1, arr / 0.3);
      // the panels come in as the section arrives: eased in, a little past their place, settling (r17)
      const a = reduced ? 1 : Math.min(1, Math.max(0, (arr - 0.25) / 0.6)), s0 = a * a * (3 - 2 * a), c1 = 0.9;
      U.uArr.value = a >= 1 ? 1 : 1 + (c1 + 1) * Math.pow(s0 - 1, 3) + c1 * Math.pow(s0 - 1, 2);
      U.uPanel.value.set(panel.l, panel.t, panel.r, panel.b);
      U.uGap.value = phone.matches ? 14 : 32; U.uRad.value = phone.matches ? 14 : 26;
      const vh = innerHeight;
      return {
        kind: '2d', top: r.top, bottom: r.bottom, share: Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / vh,
        feather: [r.top > 0 ? vh * 0.16 : 0, 0], line: [0, 0],
        render: (renderer, t, inf) => scene.render(renderer, inf ?? info),
      };
    },
    set(o) { if ('door' in o) forced = o.door == null ? undefined : doors.findIndex((d) => d.id === o.door); if (freeze && o.dt == null) { const w = forced !== undefined ? forced : pinned(el) < 0.5 ? 0 : 1; seam = w === 0 ? 0.62 : 0.38; oa = w === 1 ? 0 : 1; ob = w === 0 ? 0 : 1; layout(0); } },
    state: () => ({ seam: +seam.toFixed(3), ready: !!scene }),
  };
}
