// The editions, three on the plinth (r13c; markup src/sections/markup.js editions(), styles css/editions.css, the scene
// editions-scene.js). Three racers on three plinths in the dark hangar, each under its own light from the roof, the
// edition's name, price, three lines and Pre-order at the foot of its column. As the section arrives the three lamps strike
// one after another (by the scroll, so it runs back the same way); the edition under the pointer (or holding the focus)
// takes the light and its racer turns a little toward its side, the others dim. Pre-order keeps the choice in this
// browser only ('Saved on this device. Nothing is sent.'): no form, no payment, nothing leaves the device.
// Capture: __tpl.set({ at: 'editions:<p>', ed: 'standard' | 'owl' | 'hangar' | null, px, py, t }) (freeze=1).
import { arriving, box, pinBox, pinned } from './scroll.js';
import { EDITIONS } from '../content.js';
import { LOOK } from '../look.js';

const KEY = 'nc.preorder', PLAT = 'nc.platform';

export function editionsSection(ctx, el) {
  const { freeze, reduced } = ctx;
  const cols = [...el.querySelectorAll('.ed')];
  const ids = cols.map((c) => c.dataset.ed);
  // (r18: the Pre-order buttons, the note and the platform picker are in the store under the line-up)
  const store = document.getElementById('store');
  const cards = [...(store?.querySelectorAll('.sc') ?? [])];
  const note = store?.querySelector('[data-ed-note]');
  const segs = [...(store?.querySelectorAll('[data-plat]') ?? [])];
  let scene = null, hover = null, focus = null, forced, noteT = null, strikeK = null;
  // (a phone: one edition at a time, by the scroll through the pin; the camera glides to it: css/phone.css)
  const phone = matchMedia('(max-width: 720px)');
  let camX = 0;
  // (a tapped Pre-order keeps the focus on a phone: only a keyboard's focus holds the edition there)
  const keyFocus = () => focus != null && !!document.activeElement?.matches?.(':focus-visible');
  // (the edition in turn follows the scroll by itself, before the stage is up and without it: the rows never show all three)
  const stepNow = () => {
    if (!phone.matches) { if (el.dataset.step) delete el.dataset.step; return; }
    if (keyFocus() || forced !== undefined) return;
    const s = String(Math.min(2, Math.floor(pinned(el) * 3)));
    if (el.dataset.step !== s) el.dataset.step = s;
  };
  // (the section's place follows the page's smoothed scroll, which lags a jump: read again a frame and a moment later)
  let stepT = null;
  const onScroll = () => { stepNow(); requestAnimationFrame(stepNow); clearTimeout(stepT); stepT = setTimeout(stepNow, 300); };
  addEventListener('scroll', onScroll, { passive: true }); phone.addEventListener?.('change', stepNow); stepNow();
  let kept = null;
  try { kept = localStorage.getItem(KEY); } catch { /* private window */ }
  const mark = () => cards.forEach((c) => { const b = c.querySelector('[data-ed-go]'), on = c.dataset.ed === kept; b.setAttribute('aria-pressed', String(on)); b.textContent = on ? b.dataset.chosen : b.dataset.call; c.classList.toggle('chosen', on); });
  mark();
  const first = note?.textContent ?? '';
  cards.forEach((c) => {
    c.querySelector('[data-ed-go]').addEventListener('click', () => {
      kept = c.dataset.ed;
      try { localStorage.setItem(KEY, kept); } catch { /* private window: kept for this visit only */ }
      mark();
      note.textContent = note.dataset.saved; note.classList.add('on');
      clearTimeout(noteT); noteT = setTimeout(() => { note.classList.remove('on'); note.textContent = first; }, 4200);
    });
  });
  cols.forEach((c, i) => { c.addEventListener('focusin', () => { focus = i; }); c.addEventListener('focusout', () => { focus = null; }); });
  // the platform picker: a radio group (arrows move the choice), kept on this device; every card says which it is for
  let plat = segs[0]?.dataset.plat;
  try { const p = localStorage.getItem(PLAT); if (segs.some((s) => s.dataset.plat === p)) plat = p; } catch { /* private window */ }
  const showPlat = () => { segs.forEach((s) => { const on = s.dataset.plat === plat; s.setAttribute('aria-checked', String(on)); s.tabIndex = on ? 0 : -1; }); store?.querySelectorAll('[data-plat-now]').forEach((n) => { n.textContent = plat; }); };
  const pick = (p, focusIt) => { plat = p; try { localStorage.setItem(PLAT, p); } catch {} showPlat(); if (focusIt) segs.find((s) => s.dataset.plat === p)?.focus(); };
  segs.forEach((s, i) => {
    s.addEventListener('click', () => pick(s.dataset.plat));
    s.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); pick(segs[(i + d + segs.length) % segs.length].dataset.plat, true); });
  });
  showPlat();
  // the column under the pointer (the screen in thirds)
  addEventListener('pointermove', (e) => {
    if (freeze || phone.matches) return;
    const r = pinBox(el, el.firstElementChild);
    hover = e.clientY < r.top || e.clientY > r.bottom ? null : Math.min(2, Math.floor((e.clientX / r.w) * 3));
  }, { passive: true });

  let colX = null; addEventListener('resize', () => { colX = null; });
  return {
    id: 'editions', el,
    async build(engine) {
      const mod = await import('./editions-scene.js');
      const { makeEditionsScene } = mod; strikeK = mod.strike;
      const [data, env, ibl, look] = await Promise.all([engine.racer(), engine.env(), engine.ibl('hangar-dark'), engine.look()]);
      scene = makeEditionsScene(engine.stage, data, env, EDITIONS.items, { ibl, look });
      this.scene = scene;
      await engine.compile(scene.scene, scene.camera);
    },
    warm(engine) {
      const info = { ...engine.stage.size, T: 0 };
      scene.update({ lit: [1, 1, 1], focus: null, px: 0.5, py: 0.5, T: 0, dt: 0, frameTop: 0 }, info);
      engine.stage.warmScene('3d', (r, t) => scene.render(r, t), info);
    },
    item(t, dt, P, info) {
      const r = box(el);
      const step = Math.min(2, Math.floor(pinned(el) * 3)), one = phone.matches;
      if (!scene || r.bottom <= 0 || r.top >= innerHeight) return null;
      const pin = pinBox(el, el.firstElementChild);
      // the lamps strike as the section comes up: each in its own stretch of the scroll
      const a = arriving(el);
      const lit = [0, 1, 2].map((i) => (reduced ? 1 : strikeK((a - (0.42 + i * 0.1)) / 0.22)));
      const chosen = kept ? cols.findIndex((c) => c.dataset.ed === kept) : -1;   // (r13h: the chosen one keeps the light)
      let f = forced !== undefined ? forced : focus ?? hover ?? (chosen >= 0 ? chosen : null);
      if (one) {
        f = forced !== undefined ? forced : keyFocus() ? focus : step;
        if (el.dataset.step !== String(f ?? step)) el.dataset.step = String(f ?? step);
        const to = (f ?? step) - 1;
        camX = freeze || reduced || !dt ? to : to + (camX - to) * Math.exp(-dt / 0.35);
      } else if (el.dataset.step) { delete el.dataset.step; camX = 0; }
      if (!colX) colX = cols.map((c) => { const q = c.getBoundingClientRect(); return (q.left + q.right) / 2 / innerWidth; });   // (r17: each racer over its column)
      scene.update({ lit, focus: f, px: P.x, py: P.y, T: t, dt, frameTop: pin.top, one, camX, cols: colX }, info);
      el.style.setProperty('--lit', Math.min(...lit).toFixed(3));
      cols.forEach((c, i) => c.classList.toggle('dim', f != null && f !== i));
      const vh = innerHeight;
      return {
        kind: '3d', top: r.top, bottom: r.bottom, share: Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / vh,
        feather: [r.top > 0 ? vh * 0.2 : 0, 0], line: [0, 0],
        post: { curve: 'aces', exposure: 0.754 * 1.2, bloom: 0.3, threshold: 2.6, contrast: 1.2, vignette: 0.4, near: 0.1, far: 200, look: { ...LOOK, amount: 0.2 } },   // (r13i: the plates' curve)
        render: (renderer, target) => scene.render(renderer, target),
      };
    },
    set(o) { if ('ed' in o) forced = o.ed == null ? undefined : ids.indexOf(o.ed); },
    state: () => ({ kept, plat, ready: !!scene }),
  };
}
