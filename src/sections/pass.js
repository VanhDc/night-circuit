// Your pass (r13h; markup src/sections/markup.js passLive(), styles css/pass3d.css, the picture pass-scene.js) and the
// footer after it, as one place: the pass stands in the pit lane, made as the visitor types (callsign, a racing number,
// a livery: the paint shop's choice by default and written back to it), turning under the pointer with inertia, turned
// over by a click, a drag or its button; Download saves the pass as shown, front up, as a picture made on this device.
// As the footer comes up the camera lowers and tilts down the wet ground to the game's name standing on it, the sign-up
// at the floor's edge. Nothing on either is sent anywhere; the choices are kept on this device.
// Capture: __tpl.set({ at: 'pass:0', callsign, number, livery, side: 0|1, tilt: [x, y], t, pouch: 0..1 }) (?pouch= too: the film, 0 sealed, 1 gone); rel: ['pass', 0..1] for
// the move to the footer (at: 'footer:0' is its end).
import { box } from './scroll.js';
import { LOOK } from '../look.js';
import { GAME, PASS, EDITIONS } from '../content.js';

const KEY = 'nc.pass', LIV = 'drive.livery', SIGN = 'nc.signup';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const clean = (s) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z .-]/g, '').replace(/\s+/g, ' ').trimStart().slice(0, 12);
const two = (n) => String(((Math.round(+n) % 100) + 100) % 100).padStart(2, '0');
const DEG = Math.PI / 180;
const REST = [9 * DEG, -2 * DEG];   // (at rest a little turned, so its edge and its bevel catch the light)
const POST = { curve: 'aces', exposure: 0.622 * 1.6, bloom: 0.14, threshold: 3.0, knee: 2.0, contrast: 1.14, vignette: 0.3, near: 0.1, far: 2000, look: { ...LOOK, amount: 0.12 } };   // (the section's grade, and its picture's)
const GIVES = EDITIONS.items.find((e) => e.id === 'owl')?.lines ?? [];   // (what the pass comes with: the Night Owl edition)

export function passSection(ctx, el) {
  const { freeze, reduced, report } = ctx;
  const foot = document.getElementById('footer');
  const form = el.querySelector('[data-pz-form]'), call = el.querySelector('[data-pz-call]'), num = el.querySelector('[data-pz-num]');
  const chips = [...el.querySelectorAll('[data-pz-liv]')], flipB = el.querySelector('[data-pz-flip]'), note = el.querySelector('[data-pz-note]');
  const hit = el.querySelector('[data-pz-card]'), head = el.querySelector('.pz__head');
  const ids = chips.map((c) => c.value);
  // what was chosen before, on this device
  const S = { callsign: '', number: '07', livery: ids.includes('bone') ? 'bone' : ids[0] };
  try { const k = JSON.parse(localStorage.getItem(KEY) || '{}'); if (k.callsign != null) S.callsign = clean(k.callsign); if (k.number != null) S.number = two(k.number); } catch { /* (none, or a private window) */ }
  try { const l = localStorage.getItem(LIV); if (ids.includes(l)) S.livery = l; } catch { /* private window */ }
  call.value = S.callsign; num.value = S.number;
  const mark = () => chips.forEach((c) => { c.checked = c.value === S.livery; });
  mark();
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ callsign: S.callsign, number: S.number })); } catch { /* private window */ } };
  const shown = () => S.callsign.trim() || PASS.placeholder;

  let scene = null, dirtyF = true, dirtyB = true, lastEng = -1;
  const engrave = () => {
    if (!scene) return;
    const now = performance.now();
    if (!freeze && now - lastEng < 70) return;   // (at most every 70 ms while typing)
    if (dirtyF) { scene.engraveFront({ callsign: shown(), number: S.number, livery: S.livery }); dirtyF = false; lastEng = now; }
    if (dirtyB) { scene.engraveBack({ callsign: shown(), number: S.number, lines: GIVES, date: PASS.from }); dirtyB = false; lastEng = now; }
  };
  const changed = (front = true, back = true) => { dirtyF ||= front; dirtyB ||= back; keep(); };
  call.addEventListener('input', () => { const c = clean(call.value); if (c !== call.value) call.value = c; S.callsign = c; changed(); });
  num.addEventListener('input', () => { const d = num.value.replace(/\D/g, '').slice(0, 2); if (d !== num.value) num.value = d; if (d) { S.number = two(d); changed(); } });
  num.addEventListener('blur', () => { num.value = S.number; });
  num.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); } });
  const step = (d) => { S.number = two(+S.number + d); num.value = S.number; changed(); };
  el.querySelectorAll('[data-pz-step]').forEach((b) => b.addEventListener('click', () => step(+b.dataset.pzStep)));
  const pick = (id, tell = true) => {
    if (!ids.includes(id)) return;
    S.livery = id; mark(); scene?.setLivery(id); changed(true, false);
    if (tell) { try { localStorage.setItem(LIV, id); } catch { /* private window */ } dispatchEvent(new CustomEvent('nc:livery', { detail: id })); }
  };
  chips.forEach((c) => c.addEventListener('change', () => { if (c.checked) pick(c.value); }));
  addEventListener('nc:livery', (e) => { if (e.detail !== S.livery && ids.includes(e.detail)) { S.livery = e.detail; mark(); scene?.setLivery(e.detail); changed(true, false); } });

  // ---- turning: the pointer tilts it (a spring, so it has weight); a drag turns it round, a click or the button turns
  // it over; let go, it settles on the nearer face
  const R = { side: 0, yawT: 0, yaw: REST[0], vyaw: 0, pitch: REST[1], vpitch: 0, tx: 0, ty: 0, drag: null };
  const over = { x: 0, y: 0, on: false };
  // (the rings round the pointer on the pit lane's water: on while the pointer moves over the section, gone a while after it stops)
  const ptr = { at: -1e9, k: 0, set: false };
  addEventListener('pointermove', () => { if (!freeze) ptr.at = performance.now() / 1000; }, { passive: true });
  const turn = () => { R.side = 1 - R.side; R.yawT = Math.round(R.yawT / Math.PI) * Math.PI + Math.PI; flipB.setAttribute('aria-pressed', String(R.side === 1)); };
  flipB.addEventListener('click', turn);
  el.addEventListener('pointermove', (e) => {
    if (freeze) return;
    const r = hit.getBoundingClientRect();
    over.x = clamp((e.clientX - (r.left + r.width / 2)) / (r.width * 0.9), -1, 1); over.y = clamp((e.clientY - (r.top + r.height / 2)) / (r.height * 1.1), -1, 1); over.on = true;
    if (R.drag) { const dx = e.clientX - R.drag.x; R.drag.moved = Math.max(R.drag.moved, Math.abs(dx)); const yaw = R.drag.yaw0 + (dx / Math.max(320, r.width)) * Math.PI * 1.1; R.drag.v = (yaw - R.yawT) / Math.max(1e-3, (performance.now() - R.drag.t) / 1000); R.drag.t = performance.now(); R.yawT = yaw; }
  }, { passive: true });
  el.addEventListener('pointerleave', () => { over.on = false; });
  hit.addEventListener('pointerdown', (e) => { if (freeze) return; R.drag = { x: e.clientX, yaw0: R.yawT, moved: 0, v: 0, t: performance.now() }; hit.setPointerCapture?.(e.pointerId); hit.classList.add('held'); });
  const release = () => {
    if (!R.drag) return;
    const d = R.drag; R.drag = null; hit.classList.remove('held');
    if (d.moved < 6) { turn(); return; }
    const throwTo = R.yawT + clamp(d.v, -12, 12) * 0.12;
    R.yawT = Math.round(throwTo / Math.PI) * Math.PI; R.side = Math.abs(Math.round(R.yawT / Math.PI)) % 2;
    flipB.setAttribute('aria-pressed', String(R.side === 1));
  };
  hit.addEventListener('pointerup', release); hit.addEventListener('pointercancel', release);
  hit.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn(); } });
  const spring = (x, v, to, w, dt) => { const a = -w * w * (x - to) - 2 * w * v; v += a * dt; return [x + v * dt, v]; };
  function tick(dt) {
    if (dt <= 0) return;
    const tx = over.on && !R.drag ? over.x : 0, ty = over.on && !R.drag ? over.y : 0;
    R.tx += (tx - R.tx) * (1 - Math.exp(-dt / 0.25)); R.ty += (ty - R.ty) * (1 - Math.exp(-dt / 0.25));
    const w = reduced ? 14 : 7.5;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < n; i++) {
      [R.yaw, R.vyaw] = spring(R.yaw, R.vyaw, R.yawT + REST[0] + R.tx * 16 * DEG, R.drag ? 22 : w, dt / n);
      [R.pitch, R.vpitch] = spring(R.pitch, R.vpitch, REST[1] + R.ty * 10 * DEG, w, dt / n);
    }
  }

  // ---- Download: the pass as shown, front up, made here
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!scene) return;
    const b = form.querySelector('[data-pz-dl]'); b.disabled = true;
    try {
      dirtyF = dirtyB = true; lastEng = -1; engrave();
      const blob = await scene.picture(1920, 1080, POST);
      const a = document.createElement('a'), slug = shown().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pass';
      a.href = URL.createObjectURL(blob); a.download = `${GAME.name.toLowerCase().replace(/\s+/g, '-')}-pass-${slug}-${S.number}.png`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      note.textContent = PASS.saved;
    } catch (err) { report(`pass: ${err.message || err}`); } finally { b.disabled = false; }
  });

  // ---- the footer's water: rings where the pointer crosses the floor (at most one each 110 px or 0.6 s) and on a press
  let lastDrop = { x: -1e4, y: -1e4, t: -9 }, curU = 0, curInfo = null;
  const dropAt = (x, y, k) => { if (!scene || !curInfo || curU < 0.55 || reduced || freeze) return; scene.drop(x, y, k, curInfo); lastDrop = { x, y, t: performance.now() / 1000 }; };
  addEventListener('pointermove', (e) => { if (e.clientY > innerHeight * 0.55 && (Math.hypot(e.clientX - lastDrop.x, e.clientY - lastDrop.y) > 110 || performance.now() / 1000 - lastDrop.t > 0.6)) dropAt(e.clientX, e.clientY, 0.6); }, { passive: true });
  foot?.addEventListener('pointerdown', (e) => { if (e.clientY > innerHeight * 0.5) dropAt(e.clientX, e.clientY, 1); });
  // ---- the footer's sign-up: an address kept in this browser only; nothing is sent
  const sform = foot?.querySelector('[data-sign]'), email = foot?.querySelector('[data-sign-email]'), snote = foot?.querySelector('[data-sign-note]');
  try { const kept = localStorage.getItem(SIGN); if (kept && email) { email.value = kept; snote.textContent = snote.dataset.saved; } } catch { /* private window */ }
  sform?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { snote.textContent = snote.dataset.bad; email.focus(); return; }
    try { localStorage.setItem(SIGN, v); } catch { /* kept for this visit only */ }
    snote.textContent = snote.dataset.saved;
  });

  // the card's place on screen at rest: where the hit area goes (measured from the picture, again on a resize)
  let placed = '';
  const place = (info) => {
    const k = `${info.cssW}x${info.cssH}`;
    if (k === placed || !scene) return;
    placed = k;
    const r = scene.cardRect(info);
    Object.assign(hit.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    el.style.setProperty('--pz-card-l', `${r.left}px`); el.style.setProperty('--pz-film', `${scene.pouch ? r.width * 0.05 : 0}px`);   // (r19: where the words must end)
  };

  // (r19) the pass arrives sealed: once the section has settled on screen (or the visitor reaches for the card or its
  // making), the film lets go and is drawn up off the card, over the bake's length. Sealed again only on a new visit.
  // Reduced motion, a narrow screen (until the phone pass) and captures without pouch= show the card released.
  const PQ = new URLSearchParams(location.search).get('pouch');
  const POUCH = { q: freeze ? (PQ != null ? clamp(+PQ) : 1) : reduced || innerWidth < 721 ? 1 : 0, at: -1, dur: 2.5 };
  const reach = () => { if (POUCH.q < 1 && POUCH.at < 0) POUCH.at = T + 0.05; };
  // (a visitor who reaches the pass before its live card is made sees the stand-in, a bare card: the live card then
  // comes released too, never sealed after it)
  if (!freeze && POUCH.q < 1) new IntersectionObserver((es, io) => { if (es.some((e) => e.isIntersecting)) { if (!scene) POUCH.q = 1; io.disconnect(); } }).observe(el);
  hit.addEventListener('pointerdown', reach); form.addEventListener('focusin', reach);
  // (the words' own boxes, the text's extent, 6 px round: what the film must never pass over)
  const measure = {};
  const wordEls = () => [...head.children, ...form.querySelectorAll('.pz__row, .pz__acts')];
  const wordRects = () => wordEls().map((e) => {
    const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect();
    // (the headline, one line of capitals: its glyphs' own extent, measured in the same face, not its taller line box)
    let top = r.top, bottom = r.bottom;
    if (e.tagName === 'H2') {
      const cs = getComputedStyle(e), m = (measure.g ||= document.createElement('canvas').getContext('2d'));
      m.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const t = m.measureText(cs.textTransform === 'uppercase' ? e.textContent.toUpperCase() : e.textContent);
      if (t.fontBoundingBoxAscent) { const base = r.top + (r.height - (t.fontBoundingBoxAscent + t.fontBoundingBoxDescent)) / 2 + t.fontBoundingBoxAscent; top = base - t.actualBoundingBoxAscent; bottom = base + t.actualBoundingBoxDescent; }
    }
    return { left: r.left - 6, right: r.right + 6, top: top - 6, bottom: bottom + 6 };
  });
  let T = 0;
  return {
    id: 'pass', el,
    async build(engine) {
      const { makePassScene } = await import('./pass-scene.js');
      const data = await engine.racer();
      const [ibl, look] = await Promise.all([engine.ibl('pit'), engine.look()]);
      scene = await makePassScene(engine.stage.renderer, { racerData: data, ibl, look });
      this.scene = scene;
      scene.setLivery(S.livery);
      await scene.nameReady;
      dirtyF = dirtyB = true; lastEng = -1; engrave();
      await engine.compile(scene.scene, scene.camera);
    },
    ready() { el.classList.add('live'); foot?.classList.add('live'); },
    dropped() { el.classList.remove('live'); foot?.classList.remove('live'); placed = ''; },
    warm(engine) {
      const info = { ...engine.stage.size, T: 0 };
      scene.update({ u: 0, px: 0.5, py: 0.5, frameTop: 0, yaw: 0, pitch: 0, lit: 0, T: 0 }, info);
      engine.stage.warmScene('3d', (r, t) => scene.render(r, t), info);
    },
    item(t, dt, P, info) {
      T = t;
      const r = box(el), f = foot ? box(foot) : r;
      if (!scene || f.bottom <= 0 || r.top >= innerHeight) return null;
      tick(freeze ? 0 : dt);
      ptr.k = reduced ? 0 : freeze ? (ptr.set ? 1 : 0) : clamp(ptr.k + (performance.now() / 1000 - ptr.at < 2.5 ? dt / 0.4 : -dt / 1.2));
      engrave();
      place(info);
      const vh = innerHeight;
      const u = clamp(-r.top / vh), frameTop = Math.max(0, r.top); curU = u; curInfo = info;
      // the name comes up with the footer, lit from above as it settles
      const lit = reduced ? (u > 0.35 ? 1 : 0) : clamp((u - 0.28) / 0.4);
      if (!freeze && POUCH.q < 1 && scene?.pouch) {
        if (POUCH.at < 0 && r.top <= vh * 0.1 && u < 0.3) POUCH.at = t + 0.35;   // (a beat to see it sealed)
        if (POUCH.at >= 0 && t >= POUCH.at) POUCH.q = clamp((t - POUCH.at) / POUCH.dur);
      }
      scene.update({ u, px: P.x, py: P.y, frameTop, yaw: R.yaw, pitch: R.pitch, lit: lit * lit * (3 - 2 * lit), T: freeze ? 0 : t, Tw: t, calm: reduced, ptrK: ptr.k, pouch: POUCH.q, zones: [form.getBoundingClientRect(), head.getBoundingClientRect()] }, info);
      const top = r.top, bottom = Math.max(f.bottom, vh);
      return {
        kind: '3d', top, bottom, share: Math.max(0, Math.min(bottom, vh) - Math.max(top, 0)) / vh,
        feather: [top > 0 ? vh * 0.24 : 0, 0], line: [0, 0],
        post: POST,   // (r13i: the plates' curve)
        render: (r2, target) => scene.render(r2, target),
      };
    },
    set(o) {
      if (o.callsign != null) { S.callsign = clean(o.callsign); call.value = S.callsign; changed(); }
      if (o.number != null) { S.number = two(o.number); num.value = S.number; changed(); }
      if (o.livery && ids.includes(o.livery)) pick(o.livery, false);
      if (o.side != null) { R.side = +o.side ? 1 : 0; R.yawT = R.side * Math.PI; R.yaw = R.yawT + REST[0]; R.pitch = REST[1]; R.vyaw = 0; }
      if (o.tilt) { R.tx = R.ty = 0; R.yaw = R.yawT + REST[0] + o.tilt[0] * 16 * DEG; R.pitch = REST[1] + o.tilt[1] * 10 * DEG; R.vyaw = R.vpitch = 0; }
      if (o.yaw != null) { R.yaw = +o.yaw * DEG; R.vyaw = 0; }   // (a film's frame: the turn as given, in degrees)
      if (o.pitch != null) { R.pitch = +o.pitch * DEG; R.vpitch = 0; }
      if (o.pouch != null) POUCH.q = clamp(+o.pouch);
      if (o.drop && scene && curInfo) scene.drop(o.drop[0], o.drop[1], 1, curInfo, o.drop[2] ?? 0.5);   // (a capture: a ring at a point, that old)
      if (o.dt) tick(+o.dt);
      if (freeze) ptr.set = o.px != null || o.py != null;   // (a capture: rings round the pointer only when it gives one)
      if (freeze) { lastEng = -1; engrave(); }
    },
    state: () => ({ ready: !!scene, callsign: shown(), number: S.number, livery: S.livery, side: R.side, pouch: scene?.pouch ? +POUCH.q.toFixed(3) : null,
      pouchHits: freeze && scene?.pouch && curInfo && POUCH.q > 0 && POUCH.q < 1 ?   // (frozen captures only: the pouch gate)
        Object.fromEntries(scene.pouchHits(wordRects(), curInfo).map((h, i) => [wordEls()[i].className || wordEls()[i].tagName, h]).filter(([, h]) => h)) : null }),
  };
}
