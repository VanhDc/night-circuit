// Stage 5: the pass you make. A brushed metal card (src/pass/card.js) on its own canvas in the pass section, the
// visitor's callsign engraved into it as they type, lit by the pointer lamp and tilting toward it. One field, one
// button: the download is a PNG made on the device. Nothing is sent anywhere. Without WebGL the flat drawing of the
// card stands in and downloads the same way. The canvas is made when the pass comes near and dropped while driving.
import { faces } from './faces.js';
import { GAME, PASS } from '../content.js';
import { LOOK } from '../look.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const damp = (cur, target, tau, dt) => (dt > 0 ? target + (cur - target) * Math.exp(-dt / tau) : target);
const PASS_FOOT = 0.16;   // (r13c: where the card's lower edge stands in its box, from the box's foot: the floor line)
const clean = (s) => s.toUpperCase().replace(/[^0-9A-Z .-]/g, '').replace(/\s+/g, ' ').trimStart().slice(0, 12);

export async function mount(ctx) {
  const { html, freeze, reduced, Q, report } = ctx;
  const el = document.getElementById('pass');
  const view = el.querySelector('[data-pass-view]'), name = el.querySelector('[data-pass-name]'), form = el.querySelector('[data-pass-form]'), flat = el.querySelector('.pass__flat');
  const callsign = () => (name?.value || '').trim() || PASS.placeholder;
  const gl = Q.get('gl') !== '0' && (() => { try { const c = document.createElement('canvas').getContext('webgl2'); c?.getExtension('WEBGL_lose_context')?.loseContext(); return !!c; } catch { return false; } })();
  html.classList.toggle('nogl', !gl);
  const tilt = { x: 0, y: 0 }, lamp = { x: 0.3, y: 0.3 }, P = { x: 0.5, y: 0.5, moved: false, at: -1e9 };
  let T = freeze ? +(Q.get('t') ?? 6) : 0, follow = 0, stage = null, loading = null, stillSince = null;
  // the pass's light event: when it is a third in view, a lamp sweeps across the card once (1.2 s), then the pointer
  // has it; once per visit (it plays again only after the pass has left the screen)
  let sweepT0 = null;
  const SWEEP = 1.2;
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  addEventListener('pointermove', (e) => { if (!freeze) { P.x = e.clientX; P.y = e.clientY; P.moved = true; P.at = T; } }, { passive: true });

  name?.addEventListener('input', () => { const c = clean(name.value); if (c !== name.value) name.value = c; drawFlat(); });
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const slug = callsign().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pass';
    let blob = null;
    try { if (stage) blob = await stage.card.exportPNG({ callsign: callsign(), width: 1080, height: 1350, post: { look: LOOK } }); } catch (err) { report(`pass: ${err.message || err}`); }
    if (!blob) { drawFlat(true); blob = await new Promise((r) => flat.toBlob(r, 'image/png')); }
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${GAME.name.toLowerCase().replace(/\s+/g, '-')}-pass-${slug}.png`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    ctx.passDownloads = (ctx.passDownloads ?? 0) + 1;
  });

  // the flat stand-in: the card drawn in 2D (no WebGL)
  function drawFlat(force = false) {
    if (!flat || (gl && !force)) return;
    const g = flat.getContext('2d'), W = flat.width, H = flat.height;
    g.clearRect(0, 0, W, H);
    g.beginPath(); g.roundRect(0, 0, W, H, 46); g.fillStyle = '#1b1b1d'; g.fill();
    const lg = g.createLinearGradient(0, 0, W, H); lg.addColorStop(0, 'rgba(255,255,255,0.06)'); lg.addColorStop(0.5, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(255,255,255,0.04)');
    g.fillStyle = lg; g.fill();
    g.fillStyle = '#bdb8ae';
    const F = faces();
    g.font = `800 34px ${F.name}`; try { g.fontStretch = 'extra-expanded'; } catch {}
    g.fillText(GAME.name, 64, 96);
    let size = 120; g.font = `800 ${size}px ${F.name}`; const w = g.measureText(callsign()).width; if (w > W - 128) { size = Math.floor((size * (W - 128)) / w); g.font = `800 ${size}px ${F.name}`; }
    g.fillText(callsign(), 62, H - 92);
    try { g.fontStretch = 'normal'; } catch {}
    g.font = `400 26px ${F.text}`; g.fillStyle = '#8b8d91'; g.textAlign = 'right'; g.fillText(GAME.kind, W - 64, 96); g.textAlign = 'left';
  }
  if (!gl) document.fonts?.ready.then(() => drawFlat());

  // the card's own WebGL canvas, made when the pass is near
  function load() {
    if (!gl || stage || loading || ctx.drive?.alive) return loading;
    return (loading = import('./card-stage.js').then((m) => m.createCardStage(el, view, { low: Q.get('q') === 'low' }))
      .then((s) => { stage = s; swap = 'pending'; }).catch((e) => report(`pass: ${e.message || e}`)).finally(() => { loading = null; }));
  }
  ctx.dropPass = () => { if (stage) { stage.dispose(); stage = null; swap = null; view.classList.remove('live', 'fading'); } mirror?.remove(); mirror = null; };
  // r13c, under the lamp: the card stands on the wet floor and the floor gives it back (src/pass/pass.js only): a canvas
  // under the card's box takes the band of the card's own canvas just above the floor line, flipped, row by row, fading
  // with depth and rippled (a slow swell, and rings round the pointer when it is over the floor). Drawn in the same frame
  // as the card, straight from its drawing buffer.
  let mirror = null, snap = null;
  function reflect() {
    const glc = el.querySelector('.pass__gl'); if (!glc) return;
    if (!mirror) { mirror = document.createElement('canvas'); mirror.className = 'pass__mirror'; mirror.setAttribute('aria-hidden', 'true'); view.after(mirror); }
    const mr = mirror.getBoundingClientRect(), vr = view.getBoundingClientRect(), sr = el.getBoundingClientRect();
    if (mr.width < 2 || mr.height < 2) return;
    const W = Math.round(mr.width), H = Math.round(mr.height);
    if (mirror.width !== W || mirror.height !== H) { mirror.width = W; mirror.height = H; }
    const g = mirror.getContext('2d');
    g.clearRect(0, 0, W, H);
    const k = glc.width / Math.max(1, sr.width);   // the card canvas's device px per css px
    const sx = (vr.left - sr.left) * k, sw = vr.width * k, base = (vr.bottom - sr.top) * k - PASS_FOOT * vr.height * k;
    // (the card's canvas is read once a frame, the band above the floor line at half size; the rows come from that copy)
    snap ??= document.createElement('canvas');
    const SW = Math.max(2, W), SH = Math.max(2, H);   // (r13g: full size)
    if (snap.width !== SW || snap.height !== SH) { snap.width = SW; snap.height = SH; }
    const sg = snap.getContext('2d');
    sg.clearRect(0, 0, SW, SH);
    sg.drawImage(glc, sx, base - H * k, sw, H * k, 0, 0, SW, SH);
    const rows = 30, rh = H / rows;
    const px = P.x - mr.left, py = P.y - mr.top, over = P.moved && py > -40 && py < H + 40 && px > -40 && px < W + 40;
    for (let i = 0; i < rows; i++) {
      const y = i * rh, d = y / H;
      let off = 2.2 * Math.sin(y * 0.11 - T * 1.7) * (0.3 + d) + 1.4 * Math.sin(y * 0.031 + T * 0.6);
      if (over && !reduced) { const dist = Math.hypot(W * 0.5 - px, y - py) * 0.2 + Math.abs(y - py); off += 7 * Math.sin(dist * 0.09 - T * 5) * Math.exp(-dist / 140); }
      g.globalAlpha = 0.5 * Math.pow(1 - d, 1.7);
      g.save(); g.translate(0, y + rh); g.scale(1, -1);
      g.drawImage(snap, 0, SH - (y + rh), SW, rh, off, 0, W, rh + 0.5);
      g.restore();
    }
    g.globalAlpha = 1;
  }
  // r12a: the still hands over to the live card without a step and without two cards at once. The card's canvas (it
  // covers the section) stays transparent until it has drawn. Off screen: the live card at once. On screen (a visitor
  // who arrives at the pass before the card is made): the still fades to the section's ground (0.25 s), then the
  // canvas fades in (0.5 s) with the card turning in from edge-on, as it does when it rises into view (0.9 s).
  let swap = null, swapT0 = 0, stillA = 1, glA = 1, turn = 1;
  const glEl = () => el.querySelector('.pass__gl');
  const setGl = (a) => { const c = glEl(); if (c && c.style.opacity !== a.toFixed(3)) c.style.opacity = a.toFixed(3); };
  function handOver(onScreen) {
    if (swap === 'pending' && (!onScreen || freeze || reduced)) { swap = null; view.classList.add('live'); stillA = 0; glA = 1; turn = 1; setGl(1); return; }
    if (swap === 'pending' && onScreen) { swap = 'fading'; swapT0 = T; view.classList.add('fading'); }
    if (swap === 'fading') {
      const t = T - swapT0;
      stillA = 1 - clamp(t / 0.25);
      glA = clamp((t - 0.25) / 0.5);
      turn = clamp((t - 0.25) / 0.9); turn = 1 - (1 - turn) ** 3;
      view.style.setProperty('--still', stillA.toFixed(3)); setGl(glA);
      if (glA >= 1 && turn >= 1) { swap = null; view.classList.add('live'); view.classList.remove('fading'); view.style.removeProperty('--still'); }
    }
  }
  function frame(dt) {
    const r = el.getBoundingClientRect();
    const near = r.top < innerHeight * 1.5 && r.bottom > -innerHeight * 0.5;
    // the card is made (half a second of work: its shaders) while the picture stands still: two seconds into the
    // circuit's landing (after its light and its words), or as the pass comes into view; never in a camera move
    const v = ctx.view, still = !v || v.landed || v.past > 0;
    stillSince = still ? stillSince ?? T : null;
    if (near && ((stillSince != null && T - stillSince > 2) || r.top < innerHeight || freeze)) load();
    if (r.top > innerHeight || r.bottom < 0) sweepT0 = null;
    else if (sweepT0 == null && r.top < innerHeight * 0.65) sweepT0 = T;
    if (stage && swap === 'pending' && (r.bottom < 0 || r.top > innerHeight)) handOver(false);
    if (!stage || r.bottom < 0 || r.top > innerHeight) return;
    const vr = view.getBoundingClientRect();
    const idle = !P.moved || (!freeze && T - P.at > 7);
    follow = freeze ? (idle ? 0 : 1) : clamp(follow + (idle ? -dt / 1.6 : dt / 0.5));
    // (r13f: the lamp stands still, off the card's right edge, so the card is lit evenly and no bar of light crosses it;
    // the pointer only tilts the card a little toward it. The arrival's sweep and the lamp following the pointer are gone)
    lamp.x = 1.22; lamp.y = 0.3;
    const px = (P.x - (vr.left + vr.width / 2)) / vr.width, py = (P.y - (vr.top + vr.height / 2)) / vr.height;
    const tx = clamp(px * 1.2 * follow, -0.6, 0.6), ty = clamp(py * 1.2 * follow, -0.6, 0.6);
    tilt.x = freeze ? tx : damp(tilt.x, tx, 0.45, dt); tilt.y = freeze ? ty : damp(tilt.y, ty, 0.45, dt);
    // the turn: the card comes in edge-on and settles to its rest as the pass rises into view (scroll, not time); it
    // rises out of black with it
    const reveal = reduced ? 1 : clamp((innerHeight - r.top) / (innerHeight * 0.6)) * (swap === 'fading' ? turn : 1);
    stage.draw({ callsign: callsign(), lamp: { x: lamp.x, y: lamp.y }, tilt: { x: tilt.x, y: tilt.y }, reveal, t: T }, { exposure: (reduced ? 1 : 0.15 + 0.85 * reveal * reveal) * 1.8 });   // (r13f: the still lamp off the edge, the card brought up evenly)
    reflect();
    handOver(true);   // (after the card's first frame is drawn under the still)
  }
  return {
    frame(dt) { T += dt; frame(dt); },
    async set(o = {}) {
      if (o.t != null) T = +o.t;
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight * 1.5 && r.bottom > 0) { await load(); stage?.card.flush?.(); }
      if (freeze) sweepT0 = r.top < innerHeight * 0.65 && r.bottom > 0 ? 0 : null;   // frozen: t is the time since the light event
      frame(0);
    },
    state: () => ({ pass: { live: !!stage, still: view.classList.contains('live') ? 0 : swap === 'fading' ? +stillA.toFixed(3) : 1, card: !stage ? 0 : swap === 'fading' ? +glA.toFixed(3) : swap === 'pending' ? 0 : 1, sweep: sweepT0 == null ? null : +(T - sweepT0).toFixed(2), lamp: { x: +lamp.x.toFixed(3), y: +lamp.y.toFixed(3) } } }),
  };
}
