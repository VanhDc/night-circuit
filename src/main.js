// The page: boot and the page contract. What runs depends on the stage (site.config.js, written onto <html> at build
// time): stage 0 is plain HTML and CSS; each later stage adds its module here.
//   1 fit.js (the name fills its width)   2 journey/ (the camera journey)   3 light/ (the pointer light)
//   5 pass/ (the pass you make)           6 drive.js (the drive behind its click)
// Page contract for captures: window.__tpl = { ready, frames, errors, stage, set({ at, y, p, t, px, py }), state() }.
// URL switches: freeze=1 t= at=<section>:<0..1> px= py= motion=reduce gl=0 ui=0 stage=<n> (dev only: an earlier stage)
//   blast=0..1|off gltype=0 haze=0 (the thrusters' blast, src/light/blast.js)
//   avif=0 stills=0 (the journey's stills, src/journey/journey.js)
const html = document.documentElement;
const Q = new URLSearchParams(location.search);
const BUILT = +(html.dataset.stage ?? 0);
const STAGE = import.meta.env.DEV && Q.has('stage') ? Math.min(BUILT, +Q.get('stage')) : BUILT;
if (STAGE < BUILT) for (const l of document.querySelectorAll('link[data-stage]')) l.disabled = +l.dataset.stage > STAGE;
const FREEZE = Q.get('freeze') === '1';
const REDUCED = Q.get('motion') === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;
html.classList.toggle('freeze', FREEZE);
html.classList.toggle('reduced', REDUCED);
html.classList.toggle('ui0', Q.get('ui') === '0');

const tpl = (window.__tpl = { ready: false, frames: 0, errors: [], backend: 'none', stage: STAGE, set: async (o) => set(o), state: () => state(),
  // for the reference tools: the camera's progress in the current section and the lamp on screen (px)
  get debug() { return { cam: ctx.view ? { section: ctx.view.section, p: ctx.view.p, frame: ctx.view.shown ?? null } : null, lamp: ctx.lampScreen ?? null }; } });
addEventListener('error', (e) => tpl.errors.push(String(e.message || e)));
addEventListener('unhandledrejection', (e) => tpl.errors.push(String(e.reason?.message || e.reason)));
const report = (m) => { tpl.errors.push(String(m)); console.error(m); };

const ctx = { stage: STAGE, freeze: FREEZE, reduced: REDUCED, report, html, Q, mods: [] };
// (r19) the loading screen (src/loader.js): for a visitor, not for captures or test browsers; ctx.loaded resolves when it
// has gone (at once without it), and the hero's entrance waits for it
ctx.loaderOn = !FREEZE && STAGE >= 3 && Q.get('loader') !== '0' && (!navigator.webdriver || Q.get('loader') === '1');
html.classList.toggle('noloader', !ctx.loaderOn);
ctx.loaded = ctx.loaderOn ? new Promise((r) => { ctx.loadedNow = r; }) : Promise.resolve();
// what can wait for the page to be up (the hero's flicker data): resolved once __tpl.ready is set
ctx.afterReady = new Promise((r) => { ctx.readyNow = r; });

function gotoAt(at) {
  const [id, k] = at.split(':');
  const el = document.getElementById(id); if (!el) return;
  const m = ctx.mods.find((x) => x.yAt);
  // (r18: a section taller than the screen may name the part its landing shows, data-land: that part's top a margin
  // under the bar, whatever the progress asked; the store lands on its covers)
  const land = el.dataset.land && el.querySelector(el.dataset.land);
  if (land) { const bar = document.querySelector('.nav')?.getBoundingClientRect().bottom ?? 0; scrollTo(0, Math.max(0, Math.round(land.getBoundingClientRect().top + scrollY - bar - 32))); return; }
  const y = m?.yAt(id, +(k ?? 0)) ?? el.getBoundingClientRect().top + scrollY + (+(k ?? 0)) * Math.max(0, el.offsetHeight - innerHeight);
  scrollTo(0, Math.max(0, y));
}
async function set(o = {}) {
  if (o.at) gotoAt(o.at); else if (o.y != null) scrollTo(0, +o.y); else if (o.p != null) scrollTo(0, +o.p * (document.documentElement.scrollHeight - innerHeight));
  for (const m of ctx.mods) await m.set?.(o);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return state();
}
function state() { return Object.assign({ y: scrollY, stage: STAGE }, ...ctx.mods.map((m) => m.state?.() ?? {})); }

async function boot() {
  await document.fonts?.ready;
  if (STAGE >= 1) {
    const { fit } = await import('./fit.js');
    fit(); addEventListener('resize', fit);
  }
  if (STAGE >= 2) ctx.mods.push(await import('./journey/journey.js').then((m) => m.mount(ctx)));
  if (STAGE >= 2) ctx.mods.push(await import('./journey/framing.js').then((m) => m.mount(ctx)));   // (the picture's box on portrait screens)
  if (STAGE >= 2) ctx.mods.push(await import('./nav.js').then((m) => m.mount(ctx)));   // the bar's sections and Wishlist (r12d)
  if (STAGE >= 3) ctx.mods.push(await import('./light/light.js').then((m) => m.mount(ctx)));
  if (STAGE >= 3) ctx.mods.push(await import('./light/blast.js').then((m) => m.mount(ctx)));   // the thrusters' blast (r09t)
  if (STAGE >= 2) ctx.mods.push(await import('./lap.js').then((m) => m.mount(ctx)));           // the harbour circuit's lap (r12e)
  if (STAGE >= 3) ctx.mods.push(await import('./sections/index.js').then((m) => m.mount(ctx)));   // the sections after the lap on one stage (r13c)
  if (STAGE >= 3) ctx.mods.push(await import('./sections/trailer.js').then((m) => m.trailerSection(ctx)));   // the trailer (r18)
  // (r13h: the pass is made on the sections' stage, src/sections/pass.js; src/pass/ is no longer mounted)
  if (STAGE >= 6) ctx.mods.push(await import('./drive.js').then((m) => m.mount(ctx)));
  for (const m of ctx.mods) if (m.backend) tpl.backend = m.backend;
  if (Q.has('at')) gotoAt(Q.get('at'));
  await set({});
  // one clock for every module (stage 2 on); a frozen page draws only when set() asks
  if (ctx.mods.length && !FREEZE) {
    let last = performance.now();
    // (?prof=1: each module's time per frame, the slow frames kept in window.__prof for a measurement)
    const PROF = Q.has('prof') ? (window.__prof = []) : null, names = ctx.mods.map((m, i) => m.name ?? Object.keys(m.state?.() ?? {})[0] ?? i);
    const loop = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (PROF) { const t = []; for (const m of ctx.mods) { const a = performance.now(); m.frame?.(dt, now / 1000); t.push(performance.now() - a); } const sum = t.reduce((x, y) => x + y, 0); if (sum > 8) PROF.push({ at: Math.round(now), y: Math.round(scrollY), ms: t.map((x, i) => `${names[i]} ${x.toFixed(1)}`).filter((x) => +x.split(' ')[1] > 1).join(', ') }); }
      else for (const m of ctx.mods) m.frame?.(dt, now / 1000);
      tpl.frames++; requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  if (ctx.loaderOn) import('./loader.js').then((m) => m.run(ctx)).catch(() => { document.getElementById('loader')?.remove(); ctx.loadedNow(); });
  html.classList.add('booted');
  tpl.ready = true;
  tpl.readyAt = performance.now();   // (what the first load is: everything asked for before this moment)
  ctx.readyNow();
}
boot().catch((e) => { report(`boot: ${e.message || e}`); tpl.ready = true; });
