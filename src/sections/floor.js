// The footer, the name on the wet floor (r13c; markup src/sections/markup.js floorFooter(), styles css/floor.css, the
// picture floor-scene.js). The stage draws the page's name where the page's text stands (the text stays in the page,
// transparent, for reading and selection), standing on the floor line with its reflection under it, rippling where the
// pointer crosses the floor (rings spread from it) and on a click. As the footer arrives the name lights from the roof and
// a strip of light crosses it once. The row at the floor's edge: what this is, the sign-up (kept on this device only, and
// it says so), the legal links.
// Capture: __tpl.set({ at: 'footer:0', t, drop: [x, y] (css px, a ring at that point, t seconds old), strip: 0..1 }).
import { box } from './scroll.js';

const KEY = 'nc.signup';
const clamp = (x) => Math.min(1, Math.max(0, x));

export function floorSection(ctx, el) {
  const { freeze, reduced, report } = ctx;
  const nameP = el.querySelector('.foot__name'), name = nameP.querySelector('span');
  // the sign-up: an address kept in this browser only; nothing is sent
  const form = el.querySelector('[data-sign]'), email = el.querySelector('[data-sign-email]'), note = el.querySelector('[data-sign-note]');
  try { const kept = localStorage.getItem(KEY); if (kept) { email.value = kept; note.textContent = note.dataset.saved; } } catch { /* private window */ }
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { note.textContent = note.dataset.bad; email.focus(); return; }
    try { localStorage.setItem(KEY, v); } catch { /* private window: kept for this visit only */ }
    note.textContent = note.dataset.saved;
  });

  // the baseline of the page's name (a zero-size mark on it)
  const mark = document.createElement('i'); mark.setAttribute('aria-hidden', 'true');
  Object.assign(mark.style, { display: 'inline-block', width: '0', height: '0', verticalAlign: 'baseline' });
  name.append(mark);

  let scene = null, tex = null, texKey = '', T = 0, t0 = null, frozenStrip = null;
  const drops = Array.from({ length: 6 }, () => ({ x: 0, y: 0, t: -99, k: 0 }));
  let di = 0, lastDrop = { x: -1e4, y: -1e4, t: -99 }, lamp = { x: -1e4, y: -1e4 }, floorY = 0;
  const drop = (x, y, k) => { const d = drops[di++ % drops.length]; d.x = x; d.y = y; d.t = T; d.k = k; lastDrop = { x, y, t: T }; };
  addEventListener('pointermove', (e) => {
    if (freeze) return;
    const r = box(el);
    if (e.clientY < r.top || e.clientY > r.bottom) { lamp = { x: -1e4, y: -1e4 }; return; }
    lamp = { x: e.clientX, y: e.clientY };
    if (reduced || e.clientY < floorY + 6) return;
    if (Math.hypot(e.clientX - lastDrop.x, e.clientY - lastDrop.y) > 110 || T - lastDrop.t > 0.6) drop(e.clientX, e.clientY, 0.6);
  }, { passive: true });
  el.addEventListener('pointerdown', (e) => { if (!reduced && e.clientY > floorY) drop(e.clientX, e.clientY, 1); });

  // the name drawn once into a texture in the page's face, at twice its size on screen; again on a resize
  async function makeTex(mod) {
    const cs = getComputedStyle(name), px = parseFloat(cs.fontSize);
    const key = `${px.toFixed(1)}`;
    if (key === texKey && tex) return;
    await document.fonts?.ready;
    const sc = Math.min(2, 4000 / Math.max(1, name.getBoundingClientRect().width));
    const T2 = mod.nameTexture(name.textContent.toUpperCase(), { font: cs.fontFamily, px: px * sc, pad: Math.round(px * sc * 0.32) });
    if (tex) tex.texture.dispose();
    tex = { ...T2, sc }; texKey = key;
    scene.U.tName.value = tex.texture;
  }

  return {
    id: 'footer', el,
    async build(engine) {
      const mod = await import('./floor-scene.js');
      scene = mod.makeFloorScene();
      this.scene = scene;
      await makeTex(mod);
      addEventListener('resize', () => makeTex(mod).catch((e) => report(`floor: ${e.message || e}`)));
      await engine.compile(scene.scene, scene.camera);
    },
    ready() { el.classList.add('live'); },
    dropped() { el.classList.remove('live'); },
    warm(engine) { const info = { ...engine.stage.size, T: 0 }; engine.stage.warmScene('2d', (r) => scene.render(r, info), info); },
    item(t, dt, P, info) {
      T = t;
      const r = box(el);
      if (!scene || !tex || r.bottom <= 0 || r.top >= innerHeight) { if (r.top > innerHeight) t0 = null; return null; }
      const nr = box(name), base = box(mark).top;
      floorY = base;
      const s = 1 / tex.sc;   // css px per texture px
      const U = scene.U;
      // (the texture's text starts at its pad; the page's text at the span's left)
      U.uBox.value.set(nr.left - (tex.w * s - tex.ink * s) / 2, base - tex.asc * s, tex.w * s, tex.h * s);
      U.uFloor.value = base; U.uT.value = t;
      U.uLamp.value.set(lamp.x, lamp.y);
      // arriving: lit from the roof as the footer comes up; the strip crosses the name once (1.4 s)
      const arr = clamp((innerHeight - r.top) / (innerHeight * 0.7));
      U.uLit.value = reduced ? 1 : 0.35 + 0.65 * arr * arr;
      U.uStrip.value = -1;   // (r13f: no strip of light crosses the name; it lights from the roof in place as it arrives)
      drops.forEach((d, i) => { const age = t - d.t; U.uDrop.value[i].set(d.x, d.y, age, age < 3 ? d.k : 0); });
      const vh = innerHeight;
      return { kind: '2d', top: r.top, bottom: r.bottom, share: Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / vh, feather: [0, 0], line: [0, 0], render: (renderer) => scene.render(renderer, info) };
    },
    set(o) {
      if (o.t != null) T = +o.t;
      if (o.strip != null) frozenStrip = +o.strip;
      if (o.drop) { const d = drops[0]; d.x = o.drop[0]; d.y = o.drop[1]; d.t = T - (o.drop[2] ?? 0.4); d.k = 1; }
      if (o.lamp) lamp = { x: o.lamp[0], y: o.lamp[1] };
    },
    state: () => ({ ready: !!scene }),
  };
}
