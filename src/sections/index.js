// The sections after the journey (r13c): the paint shop and the sections after it. Their DOM is in the markup from the
// start (src/sections/markup.js); their 3D and shaders share one stage (src/sections/stage.js, one WebGL2 context) that is
// loaded only when the first of them comes near (as the harbour lap comes up) and given back while the drive runs (the
// drive's two contexts at most). Every module here is free of three.js until then (main.js waits for this mount).
// Capture contract: __tpl.set({ at, t, px, py, livery, wipe }) draws a frozen frame (freeze=1) once the stage is ready.
import { paintSection } from './paint.js';
import { doorsSection } from './doors.js';
import { editionsSection } from './editions.js';   // (r19: the line-up of three racers back, the store under it)
import { storeSection } from './store.js';
import { passSection } from './pass.js';   // (r13h: the pass and the footer after it as one place; floor.js unhooked)
import { lapSection } from './lap3d.js';   // (r17: the harbour lap in relief)
import { box } from './scroll.js';
import { kinetic } from './kinetic.js';

export async function mount(ctx) {
  const { freeze, Q, report } = ctx;
  const secs = [];
  const add = (id, make) => { const el = document.getElementById(id); if (el) secs.push(make(ctx, el)); };
  add('lap', lapSection);   // (r17: first, so it is made first: it is the first of them to come near)
  add('paint', paintSection);
  add('modes', doorsSection);
  add('editions', editionsSection);
  add('store', storeSection);
  add('pass', passSection);
  if (!secs.length) return {};
  // the headlines' words rising and the sections' words after them, as each section comes (src/sections/kinetic.js)
  const byId = (id) => document.getElementById(id);
  const words = kinetic(ctx, [
    { el: byId('paint'), heads: ['.paint__copy .hd'], reveals: ['.paint__copy .ui-eyebrow', '.paint__copy .line'], start: 0.68 },   // (after the lap's words and line have gone)
    { el: byId('modes'), heads: ['.door__word > span'], reveals: ['.door__line', '.door__call'] },
    { el: byId('editions'), heads: ['.eds__head'], reveals: ['.eds__eyebrow', '.ed__top', '.ed__go', '.ed__for'] },
    { el: byId('trailer'), heads: ['.tr__title'], reveals: ['.tr__over .ui-eyebrow', '.tr__len'] },
    { el: byId('store'), heads: [], reveals: ['.cmpx__side', '.cmp'] },
    { el: byId('pass'), heads: ['.pz__head .hd'], reveals: ['.pz__head .line', '.pz__row', '.pz__acts'] },
    { el: byId('footer'), reveals: ['.foot__sign', '.foot__links', '.foot__band'] },
  ].filter((x) => x.el));
  const GLOK = Q.get('gl') !== '0' && (() => { try { const c = document.createElement('canvas').getContext('webgl2'); c?.getExtension('WEBGL_lose_context')?.loseContext(); return !!c; } catch { return false; } })();
  ctx.html.classList.toggle('stage-gl', GLOK);
  // the pointer, damped (0..1 over the window); frozen: from the capture
  const P = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
  addEventListener('pointermove', (e) => { if (!freeze) { P.tx = e.clientX / innerWidth; P.ty = e.clientY / innerHeight; } }, { passive: true });

  let droveAway = false;
  let engine = null, loading = null, failed = false, T = freeze ? +(Q.get('t') ?? 8) : 0;
  const low = Q.get('q') === 'low';
  // The stage is made ahead, in small steps, each in an idle moment while the page is not being scrolled (the context,
  // the programs compiled off the main thread, the room of light, the racer decoded in workers, each scene drawn once
  // into one pixel, the small racers): it starts a few seconds after the page is up and draws only once all of it is
  // done, so no frame on screen carries its making. A frozen capture makes it at once.
  const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 1200 }) : setTimeout(r, 50)));
  // (r18: also not while the page moved in the last half second, by any means (a jump moves it without speed), nor in
  // the 1.9 s after a landing, while its light event plays: the page is shorter, so the making now falls in the
  // journey's first landings, where a long step showed as a hitch in the words' arrival)
  let lastScroll = 0, lastLand = 0, wasLanded = false;
  addEventListener('scroll', () => { lastScroll = performance.now(); }, { passive: true });
  const landWatch = () => { const l = !!ctx.view?.landed; if (l && !wasLanded) lastLand = performance.now(); wasLanded = l; };
  const quiet = async () => {
    for (let i = 0; i < 60; i++) {
      await idle();
      landWatch(); const now = performance.now();
      if (Math.abs(ctx.scroll?.v ?? 0) < 40 && now - lastScroll > 500 && now - lastLand > 1900) return;
      await new Promise((r) => setTimeout(r, 160));
    }
  };
  const hurry = async () => {};
  // (the drive takes the GPU: a making in progress stops at its next step and gives its context back, so the page never
  // holds a third context; it starts again, from the beginning, once the drive has closed and a section is near)
  const driving = () => !!(ctx.drive?.starting || ctx.drive?.alive);
  class Stop extends Error {}
  let stepsDone = 0; const STEPS = 6 + secs.length * 2 + 6;   // (about how many steps a making takes, for the loading screen)
  function load(rush = freeze) {
    if (loading || failed || !GLOK || driving()) return loading;
    const step0 = rush ? hurry : quiet;
    let e = null;
    // (?prof=1: each step's main-thread time, in window.__stageSteps)
    const PROF = Q.has('prof') ? (window.__stageSteps = []) : null;
    let t0 = 0, label = 'start';
    const step = async (next = '') => { stepsDone++; if (PROF && t0) PROF.push([label, Math.round(performance.now() - t0)]); await step0(); if (driving()) throw new Stop(); t0 = performance.now(); label = next; };
    loading = (async () => {
      await step('import');
      const { createEngine } = await import('./engine.js');
      await step('engine');
      e = createEngine({ low });
      e.racer();   // (fetched and decoded in workers meanwhile)
      await step('stage.warm'); await e.stage.warm();
      await step('env'); await e.env();
      for (const s of secs) {
        await step(`build ${s.id}`); await s.build(e, step);
        if (s.warm) { await step(`warm ${s.id}`); s.warm(e); }
      }
      await step('done');
      if (driving()) throw new Stop();
      engine = e;
      for (const s of secs) s.ready?.();   // (from now the stage draws them: their page stand-ins step aside)
    })().catch((err) => {
      if (err instanceof Stop) { for (const s of secs) s.scene = null; try { e?.dispose(); } catch { /* (already gone) */ } loading = null; return; }
      failed = true; report(`sections: ${err.message || err}`);
    });
    return loading;
  }
  // (r19: behind the loading screen the stage is made at once, at full speed, its steps counted for the screen's hairline;
  // without the screen, as before: in quiet moments after the hero's entrance)
  if (ctx.loaderOn && GLOK) { ctx.stageProgress = () => Math.min(1, stepsDone / STEPS); ctx.stageDone = ctx.afterReady.then(() => load(true)); }
  else if (ctx.loaderOn) ctx.stageDone = Promise.resolve();
  else if (!freeze && GLOK) ctx.afterReady?.then(() => setTimeout(() => load(), 9000));   // (after the hero's entrance and its push)
  // near: the lap (the section before the paint shop) coming up, or any of ours within a screen and a half
  const lapEl = document.getElementById('lap');
  const near = () => {
    const vh = innerHeight;
    if (lapEl) { const r = box(lapEl); if (r.top < vh * 1.5 && r.bottom > -vh * 4) return true; }
    return secs.some((s) => { const r = box(s.el); return r.top < vh * 2.5 && r.bottom > -vh; });
  };
  const drop = () => { if (!engine) return; for (const s of secs) s.scene = null; engine.dispose(); engine = null; loading = null; for (const s of secs) s.dropped?.(); };

  // (?refshot=1: the look-dev view of the racer in the traced reference's camera, alone on the stage: src/sections/refshot.js)
  let ref = null;
  if (Q.has('refshot')) document.documentElement.classList.add('refshot');
  function draw(dt) {
    if (!engine) return;
    const info = { ...engine.stage.size, T };
    if (Q.has('refshot')) { if (!ref) { ref = 'loading'; import('./refshot.js').then((m) => m.makeRefShot(engine, { map: Q.get('refshot') === 'pit' ? 'pit' : 'hangar' })).then((r) => { ref = r; }).catch((e) => report(`refshot: ${e.message || e}`)); } if (ref && ref !== 'loading') engine.stage.frame([ref.item(info)], { T }); return; }
    const items = [];
    for (const s of secs) { const it = s.item(T, dt, P, info); if (it) items.push(it); }
    engine.stage.frame(Q.get('sdraw') === '0' ? [] : items, { T });   // (?sdraw=0: everything but the stage's drawing, for a measurement)
  }

  return {
    name: 'sections',
    frame(dt) {
      landWatch();
      if (ctx.drive?.starting || ctx.drive?.alive) { drop(); droveAway = true; return; }
      // (r19: once the drive has given the GPU back, the stage is made again at once, in the same quiet steps, as it was
      // made ahead after the first load: not only when a section comes near, so a visitor who goes on from the circuit
      // finds the lap, the paint shop and the pass live, not their stand-ins while it is made)
      if (droveAway) { droveAway = false; if (!engine) load(); }
      T += dt;
      words.tick(T);
      const k = 1 - Math.exp(-dt / 0.35);
      P.x += (P.tx - P.x) * k; P.y += (P.ty - P.y) * k;
      for (const s of secs) s.tick?.(T, dt);   // (the sections drawn by the page alone)
      if (!engine) { if (near()) load(); return; }   // (a visitor already there, a drive given back: the same steps)
      draw(dt);
    },
    async set(o = {}) {
      if (!freeze) { for (const s of secs) s.set?.(o); return; }
      if (o.t != null) T = +o.t;
      if (o.px != null) P.x = P.tx = +o.px;
      if (o.py != null) P.y = P.ty = +o.py;
      if (near() || o.load) await load(true);
      for (const s of secs) s.set?.(o);
      // (dt: a frame-stepped film's step, so what eases between frames eases; none for a single frame)
      const dt = o.dt != null ? +o.dt : 0;
      if (dt > 0) { T += 0; for (const s of secs) s.tick?.(T, dt); }
      draw(dt);
    },
    state: () => ({ sections: { gl: GLOK, ready: !!engine, ...Object.fromEntries(secs.map((s) => [s.id, s.state?.() ?? {}])) } }),
  };
}
