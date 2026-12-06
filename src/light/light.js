// Stage 3: the pointer light, in the hero only. The visitor's pointer is a work lamp over the hero's wide view: the
// lamp relights that exact frame from the render's passes (landings/W/, src/light/relight.js) after the hero's entrance
// (src/light/entrance.js: several fronts of light sweep the dark hall and reveal the racer in passes, then settle).
// The lamp follows the pointer with a short lag, runs its own slow path when the pointer rests, and focuses while held
// (the pointer or Space); Enter plays the entrance again; the left and right arrow keys move it. Leaving the hero it goes
// back to the render's own lamp (the hero's anchor is J1's first frame, so the seam into the journey is exact) and stops:
// the clips and the landings after it are the renders as they are. One WebGL2 context.
// Variants (?enter=, ?lamp=): enter=wave (default: the sweeps) or enter=banks (the hangar's banks strike one after
// another); lamp=swing (the hero lamp hangs on a cable: drag to swing it).
import { createRelight } from './relight.js';
import { picBox } from '../journey/framing.js';
import { createGround } from './ground.js';
import { strike, entrance, wave as waveAt, WAVE, ignition } from './entrance.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// the hero's set (public/landings/W/) and where its lamp rests: the hero's still was made with the lamp there, so the
// relight starts on the same picture
import LANDINGS from '../journey/landings.json';
import { ver } from '../media.js';
const REST = { W: LANDINGS.W?.rest ? { u: 0.30, v: 0.60, lift: 120, gain: 1, radius: 15, ...LANDINGS.W.rest } : { u: 0.30, v: 0.60, lift: 120, gain: 1.8, radius: 20 } };
// The garage's lights come on as the visitor leaves the hero. The parts (landings/W/flicker.json): the 16 tubes stutter one by one (two blinks, then on: three flashes in 0.8 s at
// most, each tube a few per cent of the room's light), the fixture groups strike in turn (one dip each), then the rest of
// the room's light rises: the room opens. Every weight at 1 is the lit render, the first frame of J1.
const TUBE_ORDER = [5, 12, 1, 9, 14, 3, 7, 0, 11, 15, 4, 8, 2, 13, 6, 10];   // a fixed shuffle of the 16 tubes
const FLICKER_END = 2.4;
function tubeBlink(x) {
  if (x <= 0) return 0;
  if (x < 0.07) return 0.9;
  if (x < 0.3) return 0.04;
  if (x < 0.36) return 0.7;
  if (x < 0.6) return 0.02;
  if (x < 0.8) { const k = (x - 0.6) / 0.2; return k * k * (3 - 2 * k); }
  return 1;
}
function flickWeights(parts, tf, reduced) {
  const ssr = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  if (reduced) { const k = ssr(0, 0.6, tf); return { w: parts.map(() => k), rest: k }; }
  const at = { g_panel: 0.95, g_sign: 1.1, g_neon: 1.2 };
  const w = parts.map((n, i) => {
    if (n.startsWith('tube_')) return tubeBlink(tf - (0.06 + 0.055 * TUBE_ORDER.indexOf(i % 16)));
    if (n === 'g_padstrip') return ssr(1.35, 1.8, tf);
    return strike(tf - (at[n] ?? 1.0));
  });
  return { w, rest: ssr(1.5, FLICKER_END, tf) };
}
// the lamp in the visitor's hand: a bare bulb at the size and gain the hero was drawn with
const HAND = { gain: 1, radius: 15, gamma: 1 };
// the plates' contrast-adaptive sharpen in the hero (they are 1920 wide, drawn up to 2560)
const SHARP = 0.4;
// the lamp's job in the hero: it goes where the pointer goes
const JOBS = { W: (P) => ({ u: P.x, v: P.y, lift: 120 }) };
const lerp3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

export async function mount(ctx) {
  const { html, freeze, reduced, Q, report } = ctx;
  html.classList.add('light');
  const IGN0 = Q.get('ign') === '0';   // (current hero + ignition: ?ign=0 plays the entrance without the ignition)
  const VARIANT = { enter: Q.get('enter') === 'banks' ? 'banks' : 'wave', lamp: Q.get('lamp') ?? 'follow' };
  const LAMPX = clamp(Number(Q.get('lampx') ?? 6), 0.2, 10);   // the work lamp brighter, so it shows more of the set (owner, 12-05; ?lampx=1: as before)
  html.classList.add(`enter-${VARIANT.enter}`);
  // without WebGL2 (or with gl=0) the stills stay and there is no lamp
  const GLOK = Q.get('gl') !== '0' && (() => { try { const c = document.createElement('canvas').getContext('webgl2'); c?.getExtension('WEBGL_lose_context')?.loseContext(); return !!c; } catch { return false; } })();
  html.classList.toggle('nogl', !GLOK);
  if (GLOK && VARIANT.enter === 'wave') ctx.setLanding?.('hero', 'stills/hero-dark.webp');   // the hero opens black (r18: the dark plate with the harbour grade, as the relight draws it)
  const stack = ctx.stack;
  if (!stack) throw new Error('light: the journey (stage 2) is needed');

  // ---- layers in the stack: the banks of the entrance and the lamp's canvas ------------------------------------------
  const banks = document.createElement('div'); banks.className = 'stack__banks';
  banks.innerHTML = [0, 1, 2, 'all'].map((b) => `<i class="stack__bank" data-bank="${b}"></i>`).join('');
  const canvas = document.createElement('canvas'); canvas.className = 'stack__light';
  // E33's own light: the render's practical pass (the pads' glow) added to the landing's frame in linear light
  // (stills/P-lit.webp); it strikes once on arrival, the lamp stays in the hero
  const glow = Object.assign(new Image(), { className: 'stack__glow', alt: '', decoding: 'async' });
  stack.append(canvas, banks, glow);
  let glowT0 = null, glowK = 0;
  function padsGlow(v, dt) {
    // r12a: the glow belongs to the landing: it strikes once the camera has landed, and goes (or comes back) with the
    // landing's own picture over the holds next to it, by the scroll (v.landing: src/journey/journey.js)
    const lop = v.landing?.id === 'pads' && !v.past ? v.landing.op : 0;
    const on = v.section === 'pads' && v.landed && !v.past;
    if (on && !glow.src) glow.src = ver('stills/P-lit.webp');
    if (on && glowT0 == null) glowT0 = freeze ? 0 : T;   // a frozen capture: t is the time since the arrival
    if (!lop) glowT0 = null;
    // one strike (one dip, flash-safe), then held
    glowK = glowT0 == null ? 0 : (reduced ? 1 : strike(T - glowT0 - 0.2)) * lop;
    const o = glow.complete && glow.naturalWidth ? glowK : 0;
    if (glow.style.opacity !== o.toFixed(3)) glow.style.opacity = o.toFixed(3);
  }
  const bankEls = [...banks.children];
  // r13b: the ground under everything after the journey (src/light/ground.js), drawn by this canvas's own context: past
  // the race start's landing the canvas moves out of the stack into a fixed layer under the page (it is hidden between
  // the hero and there, so the move never shows), and back into the stack for the hero
  const groundEl = document.createElement('div'); groundEl.className = 'ground'; groundEl.setAttribute('aria-hidden', 'true');
  document.body.prepend(groundEl);
  let ground = null, groundOn = false;
  const GROUND = {
    // (r18, cold harbour: a blue-black ink, the cold field up and the sodium haze down to a low glow near the floor;
    // was ink 0.035 0.035 0.04, warm 0.16 0.085 0.03, cold 0.03 0.05 0.08)
    base: { ink: [0.03, 0.04, 0.058], warm: [0.07, 0.04, 0.016], cold: [0.04, 0.07, 0.11], routeCol: [0.35, 0.82, 0.86], haze: 0.9, pools: 0.55, streak: 0.3, shaft: 0.1, grain: 0.045, route: 0, cast: 0 },
    // the harbour lap: the harbour's cold light; the drawn line in the harbour signal in the haze and on the wet ground
    lap: { ink: [0.026, 0.036, 0.052], warm: [0.05, 0.03, 0.012], cold: [0.04, 0.085, 0.14], routeCol: [0.35, 0.82, 0.86], haze: 1, pools: 0.5, streak: 0.3, shaft: 0.09, grain: 0.045, route: 0.5, cast: 0.25 },
  };
  const mixP = (a, b, k) => Object.fromEntries(Object.keys(a).map((n) => [n, Array.isArray(a[n]) ? a[n].map((x, i) => x + (b[n][i] - x) * k) : a[n] + (b[n] - a[n]) * k]));
  const lapEl = document.getElementById('lap');
  let lapBox = null; new ResizeObserver(() => { lapBox = null; }).observe(document.body);
  // the picture before the ground: the race start's landing, whose bottom rows the ground goes on from
  let fromAsked = false, groundTick = 0;
  const makeGround = () => { if (ground == null && gl) { try { ground = createGround(gl.gl); } catch (e) { ground = false; report(`ground: ${e.message || e}`); } } };
  // (its program is compiled early, a few seconds after the page is up, so it is ready long before the race start)
  if (!freeze) ctx.afterReady.then(() => setTimeout(makeGround, 2500));
  const GDBG = Q.get('gk') ? Object.fromEntries(Q.get('gk').split(',').map((kv) => { const [a, b] = kv.split(':'); return [a, +b]; })) : null;   // (look-dev: gk=pools:0.3,streak:0.5)
  function groundFrame(v) {
    const want = !!gl && !!v.past && v.past > 0;
    if (!want) {
      if (groundOn) { groundOn = false; banks.before(cv); hideCanvas(); gl?.invalidate(); }
      return false;
    }
    makeGround();
    try { if (!ground || !ground.ready(freeze)) return false; } catch (e) { ground = false; report(`ground: ${e.message || e}`); return false; }
    if (!fromAsked) {
      fromAsked = true;
      const src = ctx.landingOf?.('circuit');
      if (src && !src.startsWith('clip:')) { const img = new Image(); img.src = src; img.decode().then(() => ground && ground.from(img)).catch(() => {}); }
    }
    if (!groundOn) { groundOn = true; groundEl.append(cv); cv.style.transform = ''; cv.style.display = ''; cv.style.opacity = '1'; canvasOn = 1; }
    // the lap's share of the screen sets the light: the harbour's cold and the ribbon's sodium under it
    let k = 0;
    if (lapEl) {   // (the lap's place read on resize only, with the journey's smoothed position)
      if (!lapBox) { const r = lapEl.getBoundingClientRect(); lapBox = [r.top + scrollY, r.bottom + scrollY]; }
      const y = ctx.scroll?.y ?? scrollY, top = lapBox[0] - y, bottom = lapBox[1] - y;
      k = clamp((Math.min(bottom, innerHeight) - Math.max(top, 0)) / innerHeight); k = k * k * (3 - 2 * k);
    }
    const P = mixP(GROUND.base, GROUND.lap, k);
    P.route = GROUND.lap.route;   // (the ribbon keeps its light while any of it is on screen: the map is black otherwise)
    if (GDBG) Object.assign(P, GDBG);
    if (ctx.lapLight) ground.upload(ctx.lapLight(ground.m2, ground.map.width, ground.map.height, frameBox));
    // the race start's picture scrolls away up the screen: its lower edge (in the canvas's uv, y up) and how much its
    // light still carries on the ground under it
    const pv = v.past / innerHeight;
    // r13d: away from the lap and the race start's edge the ground only drifts (its haze moves a few px a second): it is
    // drawn every third frame there (it cost about 12 ms a frame in a software-composited browser, mostly its readback)
    const busy = k > 0.02 || pv < 2.6 || Math.abs(ctx.scroll?.v ?? 0) > 20 || !!GDBG;   // (r13g: every frame while the page moves, so its scroll drift never steps)
    if (!busy && (groundTick = (groundTick + 1) % 3) !== 0) { state = { ground: true, lap: +k.toFixed(3), rest: true }; return true; }
    ground.draw({ ...P, T, drift: (ctx.scroll?.y ?? scrollY) / innerHeight * 0.12, edge: (pv * innerHeight - frameBox.y) / frameBox.h, fromK: 1 - ss(1.2, 2.6, pv) });
    state = { ground: true, lap: +k.toFixed(3) };
    return true;
  }

  let gl = null, cv = canvas;
  const make = () => { if (!GLOK) return; try { gl = createRelight(cv, { low: Q.get('q') === 'low', freeze, report }); } catch (e) { gl = null; report(`light: ${e.message || e}`); } };
  make();
  const ready = new Set(), missing = new Set();
  // the drive takes the GPU: the lamp gives up its context and gets a fresh one afterwards (two contexts at most)
  // (r19: and so does the thrusters' blast, src/light/blast.js, whose canvas lives near landing T only, where the lamp
  // draws nothing: the page there kept three, the lamp's idle one, the sections' stage made ahead, the blast's. The lamp
  // gives its context up to whoever asks and comes back once nobody holds it: away holds who asked, 'drive' or 'blast')
  const away = new Set();
  const letGo = () => { if (!gl) return; if (groundOn) { groundOn = false; banks.before(cv); } ground = null; fromAsked = false; if (t3) { t3.dispose(); t3 = null; t3Asked = null; html.classList.remove('title3d'); } gl.dispose(); gl = null; ready.clear(); };
  // (coming back is deferred, frame(): the context is made again in a quiet moment, or at once where the lamp's canvas
  // is about to be needed (the hero and the nose, back up the page; the circuit and after, for the ground); its set is
  // loaded in a quiet moment or near the hero, and the ground's program in a quiet moment. Made at once as the blast let go, its set's
  // uploads fell on the pads' landing as the words faded in, and stepped them: nocut, r19)
  let backDue = false, groundDue = false, wAsked = false;
  const comeBack = () => {
    backDue = false;
    if (gl) return;
    const fresh = cv.cloneNode(false); cv.replaceWith(fresh); cv = fresh; make(); size();
    groundDue = true; wAsked = false;
  };
  const yieldTo = (who) => { away.add(who); backDue = false; letGo(); };
  const backFrom = (who) => { if (!away.delete(who) || away.size) return; backDue = true; };
  // a quiet moment: the page has not moved for 0.6 s and no landing arrived in the last 2 s (its light event and words)
  let lastMove = 0, lastLand = 0, wasLanded = false;
  addEventListener('scroll', () => { lastMove = performance.now(); }, { passive: true });
  const quietNow = (v) => {
    const now = performance.now();
    if (v.landed && !wasLanded) lastLand = now;
    wasLanded = !!v.landed;
    return now - lastMove > 600 && now - lastLand > 2000 && Math.abs(ctx.scroll?.v ?? 0) < 40;
  };
  function comingBack(v) {
    const quiet = quietNow(v);
    const nearHero = !v.past && (v.section === 'hero' || v.section === 'nose');
    if (backDue && !gl && (quiet || nearHero || v.section === 'circuit' || v.past > 0)) comeBack();
    // (and in a quiet moment anywhere, so a jump back to the top by the bar finds the hall lit; asked once per context)
    if (gl && (nearHero || quiet) && !wAsked && !ready.has('W') && !missing.has('W')) { wAsked = true; want('W'); }
    if (gl && groundDue && (quiet || v.past > 0)) { groundDue = false; makeGround(); }
  }
  ctx.dropLight = () => yieldTo('drive');
  ctx.restoreLight = () => backFrom('drive');
  ctx.lampYield = { to: yieldTo, back: backFrom };
  const FLK = GLOK ? await fetch(new URL(ver('landings/W/flicker.json'), document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
  // inspection (r09b1): flick=tubes|mid holds a partial state of the lights coming on, the same states rendered for real
  // as the reference (every tube on; every tube with the ceiling panels and the floor strips)
  const LAMP0 = Q.get('lamp') === '0';   // inspection: no work lamp at all (the hall's own lights only)
  const FORCE = { tubes: (ps) => ({ w: ps.map((n) => (n.startsWith('tube_') ? 1 : 0)), rest: 0 }),
    mid: (ps) => ({ w: ps.map((n) => (n.startsWith('tube_') || n === 'g_panel' || n === 'g_padstrip' ? 1 : 0)), rest: 0 }) }[Q.get('flick')] ?? null;
  const want = (set) => {
    if (!gl || ready.has(set) || missing.has(set)) return null;
    // the hero's anchor: J1's first frame with the garage dark, set into the wide view; the
    // render's lamp in it is what the transfer carries. (r09b1: the hero's still, stills/hero.webp, is the lit garage:
    // J1 opens with the lights on.)
    const anchor = LANDINGS.W?.source === 'final' && LANDINGS.W.anchor ? 'stills/hero-anchor.webp' : null;
    return gl.load(`landings/${set}/`, { lit: true, anchor, shares: FLK?.images ?? 0, curve: FLK?.curve ?? null, sharesAfter: freeze ? null : ctx.afterReady }).then(() => ready.add(set)).catch(() => missing.add(set));
  };
  const first = want('W');
  if (freeze) await first;
  function size() {
    // the canvas covers the screen like the stills (16:9, cover): drawn at the device size of that box
    const dpr = Math.min(devicePixelRatio || 1, Q.get('q') === 'low' ? 1 : 2);
    const w = Math.max(innerWidth, (innerHeight * 16) / 9), h = (w * 9) / 16;
    const W = Math.min(+(Q.get('cap') ?? 4096), Math.round(w * dpr)), H = Math.round((W * 9) / 16);   // (cap=: a test switch, r09b2; r13g1: at the device's ratio up to 2, it was held to 2560)
    gl?.resize(W, H);
    frameBox = { w, h, x: (innerWidth - w) / 2, y: (innerHeight - h) / 2 };
  }
  let frameBox = { w: innerWidth, h: innerHeight, x: 0, y: 0 };
  size(); addEventListener('resize', size);

  // ---- pointer, keys, hold --------------------------------------------------------------------------------------------
  const P = { x: Q.has('px') ? +Q.get('px') : 0.5, y: Q.has('py') ? +Q.get('py') : 0.55, moved: Q.has('px'), at: -1e9 };
  let T = freeze ? +(Q.get('t') ?? 6) : 0, hold = 0, holding = false, swing = { th: 0.5, w: 0, drag: false };
  // (the picture's box on screen: framed on portrait screens, the hero there a band, src/journey/framing.js)
  const toFrame = (cx, cy) => { const b = picBox(innerWidth, innerHeight); return { x: (cx - b.x) / b.w, y: (cy - b.y) / b.h }; };
  addEventListener('pointermove', (e) => {
    if (freeze) return;
    const f = toFrame(e.clientX, e.clientY); P.x = f.x; P.y = f.y; P.moved = true; P.at = T;
    if (swing.drag) swing.w += e.movementX * 0.0009;
  }, { passive: true });
  addEventListener('pointerdown', (e) => {
    if (e.target.closest('a, button, input, label, .nav')) return;
    holding = true; swing.drag = VARIANT.lamp === 'swing';
  });
  addEventListener('pointerup', () => { holding = false; swing.drag = false; });
  // keys, in the hero only (elsewhere Space and the arrows scroll the journey, src/journey/journey.js)
  ctx.lampHolds = () => here;
  addEventListener('keydown', (e) => {
    if (!here || e.defaultPrevented || e.target.closest?.('input, textarea')) return;
    const step = 0.03;
    if (e.key === 'ArrowLeft') { P.x -= step; P.moved = true; P.at = T; }
    else if (e.key === 'ArrowRight') { P.x += step; P.moved = true; P.at = T; }
    else if (e.key === ' ' && !e.target.closest?.('button, a')) { holding = true; e.preventDefault(); }
    else if (e.key === 'Enter' && !e.target.closest?.('button, a, form')) replay();
    P.x = clamp(P.x, 0.02, 0.98); P.y = clamp(P.y, 0.05, 0.95);
  });
  addEventListener('keyup', (e) => { if (e.key === ' ') holding = false; });

  // ---- the entrance ---------------------------------------------------------------------------------------------
  // on the page clock from load; Enter plays it again (at most every 2 s)
  // r13b: the push (src/light/relight.js 'push'): near things start this much smaller; the racer's and the name's share
  // (a dolly through the hall while the light comes up: slow in, slow out, from 0.3 s to 6.6 s; the name rises in its last third)
  const PUSH = { amount: 0.025, t0: 0.3, dur: 6.3, at: [0.48, 0.48], racer: 0.95, name: 0.62 };
  let pushNow = 0;
  let heroT0 = freeze ? 0 : null, lastReplay = -10, here = true;
  let flickT0 = null, flickOut = 0, flickLast = null, flickFT = null;   // the garage's lights (see flickWeights)
  ctx.heroClock = () => (heroT0 == null ? null : T - heroT0);
  function replay() { if (T - lastReplay < 2) return; lastReplay = T; heroT0 = T; }

  // ---- per frame ----------------------------------------------------------------------------------------------------
  let canvasOn = 0, lampK = 0, heroLitAsked = false;
  // the name (2026-11-29): a real sign in the hall, baked into the hero's render passes, so the relight
  // lights it like the rest of the hangar; nothing is drawn for it here. ?t3d=1: r13c's live three.js sign over the
  // plates (src/light/title3d.js, kept for comparison; the plates carry the baked sign too, so restore the plates from
  // be9f0b0f to see it alone); ?t3d=0: r13b's DOM name.
  const T3MODE = Q.get('t3d') ?? 'baked';
  const T3ON = GLOK && T3MODE === '1';
  let t3 = null, t3Asked = null, t3Lamp = null, t3At = -1e9;
  const makeT3 = () => import('./title3d.js')
    .then((m) => m.createTitle3D({ stack, text: document.getElementById('hero-title')?.dataset.name ?? '', base: '', report, low: Q.get('q') === 'low', Q }))
    .then((t) => { t3 = t; t3At = T; html.classList.add('title3d'); })
    .catch((e) => { html.classList.remove('title3d'); report(`title3d: ${e.message || e}`); });
  // (r13f: the DOM name stays hidden from the start where the 3D sign will come, so the name never shows as words first
  // and is then swapped for the sign; it comes back only if the sign fails)
  if (T3MODE !== '0') html.classList.add('title3d');   // (the DOM name stays hidden: the sign is in the plates and in stills/hero.webp, the picture without WebGL too)
  function frame(dt) {
    const v = ctx.view; if (!v) return;
    // from the drive's click on, nothing of the page's lamp is drawn
    if (ctx.drive?.alive || ctx.drive?.starting) { hideCanvas(); return; }
    comingBack(v);
    padsGlow(v, dt);
    if (groundFrame(v)) return;
    // the lamp lives in the hero: its section, and the lens seam out of it into J1 (the relit frame cropped by the lenses'
    // ratio until the clip cuts in); everywhere else the clips and the landings are the renders as they are
    const inSeam = !!gl && v.seamFrom === 'hero' && ready.has('W') && !v.past;
    const inHero = v.section === 'hero' && !v.past;
    here = inHero || inSeam;
    cv.style.transform = inSeam ? `scale(${v.seamZoom})` : '';
    const hasSet = !!gl && ready.has('W') && here;
    // leaving the hero the lamp hands off: it goes back to the render's own lamp at rest (the hero's anchor is J1's first
    // frame, so the seam stays exact) and stops following the pointer
    const leave = inSeam ? 1 : inHero ? ss(0.12, 0.8, v.p ?? 0) : 1;

    // the lamp's target: the pointer, or its own slow path when the pointer rests
    const rest = REST.W;
    const idle = !P.moved || (!freeze && T - P.at > 7);
    lampK = freeze ? (idle ? 0 : 1) : clamp(lampK + (idle ? -dt / 1.6 : dt / 0.5));
    const path = { u: (rest.u ?? 0.5) + 0.16 * Math.sin(T * 0.21 + 0.6), v: (rest.v ?? 0.5) + 0.06 * Math.sin(T * 0.33 + 2.1) };   // (the idle lamp drifts across the racer while the pointer is still; r13f's cut undone 2026-11-29)
    let job = JOBS.W(P, T);
    if (VARIANT.lamp === 'swing') {
      // a lamp on a cable from a point over the racer: drag to swing it; it swings on and slowly stops
      if (!freeze) { swing.w += (-9.0 * Math.sin(swing.th) - 0.35 * swing.w) * dt; swing.th += swing.w * dt; }
      job = { u: 0.42 + 0.34 * Math.sin(swing.th), v: 0.12 + 0.5 * Math.cos(swing.th), lift: 160 };
    }
    const k = (VARIANT.lamp === 'swing' ? 1 : lampK) * (1 - leave);
    let u = mix(path.u, job.u ?? P.x, k), vv = mix(path.v, job.v ?? P.y, k);
    let power = 1, lift = mix(rest.lift ?? 60, job.lift ?? 60, k), backW = 1 - leave;

    // the hero's entrance
    let wave = null, ign = null;
    if (inHero && !gl) {
      heroWords(99, 1);   // no lamp: the hero still and its words, as at stage 2
    } else if (inHero && VARIANT.enter === 'wave') {
      // the sweeps: the lamp waits in the dark until the last front has landed, then strikes at its rest and is handed on
      const t = heroT0 == null ? 0 : T - heroT0;
      wave = reduced ? null : waveAt(t);
      ign = reduced || IGN0 ? null : ignition(t);   // the ignition: the entrance's last beat (?ign=0: without it)
      power = reduced ? 1 : ss(WAVE.lamp[0], WAVE.lamp[1], t);
      const back = reduced ? 1 : ss(WAVE.lamp[1], WAVE.lamp[1] + 0.8, t);
      u = mix(rest.u, u, back); vv = mix(rest.v, vv, back); lift = mix(rest.lift ?? 60, lift, back);
      backW = back * (1 - leave);
      if (wave && wave.done) wave = null;
      // r13b: the hall pushes in slowly through depth while the light comes up (the racer and the near floor most, the far
      // wall not at all), coming to rest on the frame itself; the name rises last, behind the racer, then the line
      const kp = reduced ? 1 : ss(PUSH.t0, PUSH.t0 + PUSH.dur, t);
      pushNow = reduced ? 0 : PUSH.amount * (1 - kp) * (1 - leave);   // (scrolled away mid-push: it eases out with the leave, no step at the seam)
      if (reduced) heroWords(99, 1);
      else heroWords(t - WAVE.words[0], ss(WAVE.words[0] + 1.0, WAVE.words[0] + 1.9, t));
    } else if (inHero) {
      const te = heroT0 == null ? 0 : T - heroT0;
      const E = entrance(te, reduced);
      heroWords(reduced ? 99 : te - 0.8, reduced ? 1 : ss(2.5, 3.3, te));
      bankEls.forEach((b, i) => { b.style.opacity = E.banks[i].toFixed(3); });
      power = E.lamp;
      if (E.pass < 1) { const a = E.pass; u = mix(mix(0.16, 0.74, a), u, ss(0.75, 1, a)); vv = mix(mix(0.46, 0.5, a), vv, ss(0.75, 1, a)); }
    }
    if (!(inHero && VARIANT.enter === 'banks')) bankEls.forEach((b) => { if (b.style.opacity !== '0') b.style.opacity = '0'; });
    // hold (pointer or Space, in the hero): the beam tightens and brightens
    hold = freeze ? (holding && here ? 1 : 0) : clamp(hold + (holding && here ? dt / 0.35 : -dt / 0.5));
    // the render's lamp at rest, the bulb in the hand: size, gain and the tone curve go with the lamp's place
    const wHand = backW * k;
    const radius = mix(mix(rest.radius ?? 15, HAND.radius, wHand), 4, hold), gain = mix(rest.gain ?? 1, HAND.gain * (rest.hand ?? 1), wHand) * (1 + 1.1 * hold);

    // the garage's lights: they come on as the visitor leaves the hero (and are full by the seam however fast the
    // scroll), and go out again when the visitor is back at the hero's top
    let flick = null;
    if (FLK) {
      const leaving = inSeam || (inHero && (v.p ?? 0) > 0.04);
      if (leaving && flickT0 == null) { flickT0 = T; flickOut = 0; if (!heroLitAsked) { heroLitAsked = true; const i = new Image(); i.src = ver('stills/hero.webp'); i.decode?.().catch(() => {}); } }
      if (!leaving && flickT0 != null && (v.p ?? 0) < 0.02) { flickT0 = null; flickOut = 1; }
      if (flickT0 != null) {
        const tf = freeze ? (flickFT ?? FLICKER_END + 1) : Math.max(T - flickT0, FLICKER_END * ss(0.45, 0.85, inSeam ? 1 : v.p ?? 0));
        flick = FORCE ? FORCE(FLK.parts) : flickWeights(FLK.parts, tf, reduced);
        flickLast = flick;
      } else if (flickOut > 0 && flickLast) {
        flickOut = freeze ? 0 : Math.max(0, flickOut - dt / 0.6);
        flick = { w: flickLast.w.map((x) => x * flickOut), rest: flickLast.rest * flickOut };
      }
    }
    const target = hasSet ? 1 : 0;
    canvasOn = freeze || reduced ? target : target ? clamp(canvasOn + dt / 0.3) : 0;
    if (hasSet) {
      gl.use('landings/W/');
      const panel = rest.dir ? { dir: rest.dir, cone: rest.cone, spot: 1 - wHand, col: rest.col } : {};
      // (the hero's anchor feeds the transfer only, so the sweeps stay)
      // the plates' sharpen eases out with the hand-off, so the seam's last frame is J1's first exactly
      const lamp = { exp: mix(1, LAMPX, wHand), ign: inHero ? ign : null, push: inHero ? pushNow : 0, pushAt: PUSH.at, power: LAMP0 ? 0 : power, practical: 0, anchor: 0, radius, gain, gamma: mix(rest.gamma ?? 1, HAND.gamma, wHand), ...panel, sharp: SHARP * (1 - leave), flick,
        rest: !LAMP0 && LANDINGS.W?.source === 'final' && LANDINGS.W.anchor ? rest : null };   // the render's own lamp, for the transfer
      // in the set's own frame: the render's lamp at rest (rest.P, cm) and its slow drift about it, the pointer's lamp
      // placed off the surface under the pointer; at rest the frame is the render's exactly (the hero's anchor)
      let lampP = null;
      if (rest.P) {
        const pathP = rest.P.map((c, i) => c + [40 * Math.sin(T * 0.21 + 0.6), 30 * Math.sin(T * 0.33 + 2.1), 12 * Math.sin(T * 0.27)][i]);
        const jobP = gl.place(job.u ?? P.x, job.v ?? P.y, job.lift ?? 120);
        lampP = jobP ? lerp3(rest.P, lerp3(pathP, jobP, k), backW) : rest.P;
      }
      gl.draw(lampP ? { P: lampP, ...lamp } : { u, v: vv, lift, ...lamp }, T, dt, wave);
      t3Lamp = lampP;
    }
    // r09b1: through the lens seam the relit hall hands over to the hero's still (stills/hero.webp: J1's lit first frame
    // set into the wide view), so the clip cuts in on its own frame exactly
    const seamOut = inSeam ? ss(0, 0.9, v.seam ?? 0) : 0;   // (r12a: over 0 to 0.9 of the seam, not 0.1 to 0.8: no step over 0.25 at 10 px)
    if (inSeam && !heroLitAsked) { heroLitAsked = true; const i = new Image(); i.src = ver('stills/hero.webp'); i.decode?.().catch(() => {}); }
    cv.style.opacity = (canvasOn * (1 - seamOut)).toFixed(3);
    // r13c: the name as 3D type in the hall (src/light/title3d.js), made the first time the hero's set is up
    if (hasSet && T3ON && !t3Asked) { t3Asked = freeze ? makeT3() : ctx.afterReady.then(makeT3); }   // (after the page is up: three.js stays out of the first load)
    if (t3) {
      // (r13f: the sign's drop starts at the later of its time in the entrance and the moment the module is up, so a sign
      // that arrives late is lowered whole, never seen already part-way down)
      const tw = VARIANT.enter === 'wave' && !reduced ? (heroT0 == null ? -1 : T - Math.max(heroT0 + WAVE.words[0], freeze ? -1e9 : t3At)) : 99;
      const out = v.words?.id === 'hero' ? v.words.out : here ? 0 : 1;
      // (r13e: through the hand-over and J1's first frames the sign is drawn with J1's own camera)
      // (r13f: the frame on screen or the one asked for, whichever is further: scrolled back fast, the picture can still be
      // a later frame than the scroll's, and the sign must not come back over a close racer)
      const j1 = v.section === 'nose' && v.clip === 'J1' && !v.past ? Math.max(v.fx ?? 0, v.shown ?? 0) : null;
      const camF = inHero || inSeam ? 0 : j1;
      t3.frame({ on: camF != null && camF < 30 && (canvasOn > 0 || j1 != null), tn: tw, out, lampP: t3Lamp, power: LAMP0 ? 0 : power * (1 - leave), push: inHero ? pushNow : 0, pushAt: PUSH.at, T, cam: camF ?? 0, hoist: reduced, lit: j1 != null ? 1 : flick ? flick.rest : 0 });
    }
    // the canvas leaves the page's layers outside the hero (a WebGL canvas in the stack stops Chrome's own key scrolling)
    cv.style.display = canvasOn > 0 ? '' : 'none';
    // the lamp on screen (the links' light)
    const pb = picBox(innerWidth, innerHeight); frameBox.x = pb.x;
    const sx = pb.x + u * pb.w, sy = pb.y + vv * pb.h;
    const L = hasSet && gl.lampScreen ? { x: pb.x + gl.lampScreen.x * pb.w, y: pb.y + gl.lampScreen.y * pb.h } : { x: sx, y: sy };
    html.style.setProperty('--lx', `${L.x.toFixed(1)}px`); html.style.setProperty('--ly', `${L.y.toFixed(1)}px`);
    ctx.lampScreen = { x: +L.x.toFixed(1), y: +L.y.toFixed(1), power: +power.toFixed(3) };
    // r13b: the lamp's light on the name (css/layout.css: --nx, --ny in each word's box, --np its power); the boxes are
    // read once the words have risen, and again after a resize
    if (here && nameWords.length) {
      if (!wBox) wBox = nameWords.map((w) => w.parentElement.getBoundingClientRect());   // (the words' wrappers do not move as the words rise)
      if (wBox) {
        const np = (hasSet ? power * (1 - leave) : 0).toFixed(2);
        const nk = `${L.x.toFixed(0)},${L.y.toFixed(0)},${np}`;
        if (nk !== nKey) {
          nKey = nk;
          nameWords.forEach((w, i) => { w.style.setProperty('--nx', `${(L.x - wBox[i].left).toFixed(0)}px`); w.style.setProperty('--ny', `${(L.y - wBox[i].top).toFixed(0)}px`); w.style.setProperty('--np', np); });
        }
      }
    }
    state = { set: hasSet ? 'W' : null, relit: !!hasSet, here, lights: flick ? +(flick.w.reduce((a, b) => a + b, 0) / flick.w.length).toFixed(3) : 0, open: flick ? +flick.rest.toFixed(3) : 0, power: +power.toFixed(3), u: +u.toFixed(3), v: +vv.toFixed(3), hold: +hold.toFixed(2), ign: ign ? +ign.k.toFixed(3) : 0, wave: wave ? +wave.R.toFixed(0) : null, fronts: wave ? wave.fronts.length : 0, variant: VARIANT };
  }
  function hideCanvas() {
    if (cv.style.opacity !== '0') cv.style.opacity = '0';
    cv.style.display = 'none';
    canvasOn = 0;
  }
  // the hero's words on the entrance's clock (the same at any frame rate and in a frozen capture). r13b: the name stands
  // behind the racer (.hero__behind, cut by the racer's matte, landings/W/behind.png): the matte moves with the racer
  // through the push, the name's plane with a depth between the racer's and the wall's; it rises 30 px as it comes
  const heroCopy = document.querySelector('#hero .sec__copy');
  const heroTitle = heroCopy.querySelector('.title');
  const nameWords = [...heroTitle.querySelectorAll('.title__w > span')];
  let wBox = null, nKey = '';
  addEventListener('resize', () => { wBox = null; });
  const behind = heroCopy.querySelector('.hero__behind');
  // tn: seconds since the name began to rise (each word rises out of the dark at its foot, the second 0.14 s after the
  // first, 1.3 s on expo out; its own light in the haze comes with it)
  const expoOut = (k) => (k >= 1 ? 1 : (1 - Math.pow(2, -10 * k)) / (1 - Math.pow(2, -10)));
  function heroWords(tn, kl) {
    const title = heroTitle;
    title.classList.remove('waved');
    if (behind) {
      const mr = 1 - pushNow * PUSH.racer, mn = 1 - pushNow * PUSH.name;
      behind.style.setProperty('--mr', mr.toFixed(5)); behind.style.setProperty('--mn', (mn / mr).toFixed(5));
    }
    nameWords.forEach((w, i) => { const v = expoOut(clamp((tn - 0.14 * i) / 1.3)).toFixed(4); if (w.style.getPropertyValue('--r') !== v) w.style.setProperty('--r', v); });
    title.style.opacity = '1'; title.style.transform = 'none';
    const hk = ss(0.2, 1.6, tn).toFixed(3); if (title.style.getPropertyValue('--hk') !== hk) title.style.setProperty('--hk', hk);
    // (the line and the hero's call arrive together)
    // (r13b: leaving, the line and the call fade and sink with the section's --out; the name sinks back behind its foot
    // line in css/layout.css, at full light, so it never hangs half-transparent over the hall as its lights come on)
    const out = ctx.view?.words?.id === 'hero' ? ctx.view.words.out : 0;
    for (const el of heroCopy.querySelectorAll('.line, .hero__call')) { el.style.opacity = (kl * (1 - out)).toFixed(3); el.style.transform = kl < 1 ? `translate3d(0, ${((1 - kl) * 16).toFixed(1)}px, 0)` : 'none'; }
  }
  // the footer: when it comes into view the name's light comes up where it is (0.6 s; r13f: no strip of light crossing
  // it any more), then stays lit (the pointer's lamp lives in the hero only). One overlay copy of the name.
  const footName = document.querySelector('.foot__name');
  const footLit = footName && Object.assign(document.createElement('span'), { className: 'foot__lit', textContent: footName.textContent.trim() });
  if (footLit) { footLit.setAttribute('aria-hidden', 'true'); footName.appendChild(footLit); html.classList.add('foot-lamp'); }
  let footT0 = null, footSeen = false;
  const STRIP = 0.6;
  // the footer's boxes are read only while it is on screen (reading them every frame forced a layout per frame)
  if (footLit) new IntersectionObserver((es) => { footSeen = es.some((e) => e.isIntersecting); }).observe(footName.closest('footer'));
  function footer() {
    if (!footLit) return;
    if (!footSeen && !freeze) { footT0 = null; return; }
    const r = footName.getBoundingClientRect(), fr = footName.closest('footer').getBoundingClientRect();
    if (fr.top > innerHeight || r.bottom < 0) { footT0 = null; return; }
    if (footT0 == null && fr.top < innerHeight * 0.3) footT0 = freeze ? 0 : T;
    const ts = footT0 == null ? -1 : T - footT0;
    footName.style.setProperty('--fa', (ts < 0 ? 0 : reduced ? 1 : ss(0, STRIP, ts)).toFixed(3));
  }
  let state = {};
  ctx.heroFirst = first;   // (r19: the loading screen counts the hero's lit frame)
  if (!freeze) first?.then(() => ctx.loaded).then(() => { heroT0 = T; });   // (r19: the entrance plays once the loading screen has gone)
  return {
    backend: gl ? 'webgl2' : 'none',
    frame(dt) { T += dt; frame(dt); footer(); },
    async set(o = {}) {
      if (o.t != null) T = +o.t;
      if (o.px != null) { P.x = +o.px; P.moved = true; P.at = T; }
      if (o.py != null) { P.y = +o.py; P.moved = true; P.at = T; }
      if (o.hold != null) holding = !!o.hold;
      await want('W');
      if (o.ft != null) flickFT = +o.ft;
      if (freeze && T3ON && GLOK) { if (!t3Asked) t3Asked = makeT3(); await t3Asked; }   // a frozen capture of the lights coming on: seconds since they started
      if (freeze && FLK && gl) await gl.sharesReady('landings/W/');
      // a frozen capture at E33 waits for its glow picture
      const v = ctx.view;
      if (v?.section === 'pads' && v.landed) { if (!glow.src) glow.src = ver('stills/P-lit.webp'); await glow.decode().catch(() => {}); }
      if (freeze) footT0 = null;
      frame(0); footer();
    },
    state: () => ({ light: state }),
  };
}
