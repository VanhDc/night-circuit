// The harbour circuit (r12e; markup in src/markup.js lap(), styles css/lap.css, the plan tools/gamesite/lap-plan.mjs).
// The whole lap drawn by the scroll from the line and back, with the lap's metres counting with it (the motion library's
// #89, a route draw with a linked counter): the dim plan is there from the start; the sodium line draws along the road
// at a steady pace in metres (power1.inOut over the whole lap), a bone point rides its tip, and the metres under the
// words are the metres drawn. Each place lights in bone as the tip runs over it and its card rises beside it (over the
// stretch's first 40 m), and the viaduct's piers come up as the tip passes them. Everything is a function of the scroll,
// so it runs back the same way. From 1280 x 720 the section pins for three screens: the lap starts drawing while the
// section is still coming up and the words rise as it pins (r13b1), the lap is whole at 86 %, and the last screen holds it. Below that it does not pin: the lap draws
// while the plan crosses the screen. Reduced motion: the whole lap, the cards and 2,349 m, as without scripts.
import PLAN from './data/lap.json' with { type: 'json' };

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x) => Math.min(1, Math.max(0, x));
const inOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);   // power1.inOut
const fmt = (v) => Math.round(v).toLocaleString('en-GB');

export async function mount(ctx) {
  const sec = document.getElementById('lap');
  if (!sec) return {};
  const { reduced } = ctx;
  const P = PLAN.pts, L = PLAN.length;
  const route = sec.querySelector('.lap__route'), glow = sec.querySelector('.lap__glow'), head = sec.querySelector('.lap__head');
  const lit = sec.querySelector('.lap__lit'), tipEl = sec.querySelector('.lap__tip');   // (r13h: the road under the line, lit as the line is drawn)
  const mEl = sec.querySelector('[data-lap-m]'), copy = sec.querySelector('.lap__copy'), plan = sec.querySelector('.lap__plan:not(.lap__relief)');
  const piers = [...sec.querySelectorAll('.lap__piers line')].map((el) => ({ el, s: +el.dataset.s, on: -1 }));
  const places = [...sec.querySelectorAll('.lap__stretch')].map((el) => {
    const id = el.dataset.place, [a, b] = PLAN.places[id].range;
    return { id, a, b, el, card: sec.querySelector(`.lap__card[data-place="${id}"]`), len: 0, k: -1 };
  });
  // the line's length on screen (in the view box) at every point, so the metres drawn map onto the length drawn
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const total = cum[cum.length - 1];
  const at = (m) => {   // index and fraction of station m
    let lo = 0, hi = P.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (P[mid][2] <= m) lo = mid; else hi = mid; }
    const f = clamp((m - P[lo][2]) / ((P[hi][2] - P[lo][2]) || 1));
    return { lo, hi, f };
  };
  const lenAt = (m) => { const { lo, hi, f } = at(m); return cum[lo] + (cum[hi] - cum[lo]) * f; };
  const posAt = (m) => { const { lo, hi, f } = at(m); return [P[lo][0] + (P[hi][0] - P[lo][0]) * f, P[lo][1] + (P[hi][1] - P[lo][1]) * f]; };
  for (const el of [route, glow, lit]) if (el) { el.style.strokeDasharray = `${total} ${total}`; }
  for (const pl of places) { pl.len = lenAt(pl.b) - lenAt(pl.a); pl.el.style.strokeDasharray = `${pl.len} ${pl.len}`; }

  const wide = matchMedia('(min-width: 1280px) and (min-height: 720px)');   // (css/lap.css: the stage with the words and cards on it)
  // (below that the plan is the lap's own box: the words and the cards are above and under it, not on it)
  const relief = sec.querySelector('.lap__relief');
  const box = () => { const vb = wide.matches ? `0 0 ${PLAN.vb[0]} ${PLAN.vb[1]}` : plan.dataset.tight; plan.setAttribute('viewBox', vb); relief?.setAttribute('viewBox', vb); };
  box(); wide.addEventListener?.('change', () => { box(); update(); });
  let pNow = 0, mNow = -1, laNow = -1, loNow = -1, shown = '';
  // r13c: the section's place, read on resize only (reading it every frame forced a layout a frame, 4 ms, on every
  // section of the page); far from the screen nothing is computed
  let box0 = null;
  const place = () => { const b = sec.getBoundingClientRect(); box0 = { top: b.top + scrollY, height: b.height }; };
  new ResizeObserver(() => { place(); }).observe(document.body);
  function update() {
    if (!box0) place();
    const rt = box0.top - (ctx.scroll?.y ?? scrollY);   // (the journey's smoothed position: reading scrollY here forced a layout)
    if (rt > innerHeight * 1.5 || rt + box0.height < -innerHeight * 0.5) return;
    let p, la;
    let drawP = null;
    if (wide.matches) {
      const r = { top: rt, height: box0.height }, len = Math.max(1, r.height - innerHeight);
      p = clamp(-r.top / len);
      // r13b1: the section opens on a subject: the ribbon starts at the line while the section is still coming up (its
      // top 0.3 of the pin's length below the screen's top, the start line just on screen) and the words rise as it
      // arrives, not after it has pinned
      const s = -r.top / len;
      la = ss(-0.035, 0.025, s);
      drawP = clamp((s + 0.3) / 1.3);   // (r17: the lap closes as the pin ends: something travels to its last screen)
    } else {
      // (not pinned: the plan's way across the screen, from its top at 85 % of the screen to its top at 25 %)
      const r = plan.getBoundingClientRect();
      p = clamp((innerHeight * 0.85 - r.top) / (innerHeight * 0.6));
      la = 1;
    }
    if (reduced) { p = 1; la = 1; }
    pNow = p;
    const m = reduced ? L : L * inOut(drawP ?? clamp((p - 0.08) / 0.78));
    if (la !== laNow) { laNow = la; copy.style.setProperty('--la', la.toFixed(3)); }
    // r13g (the lap's metres rode up past the logo into the paint shop): once the section's end has come up
    // onto the screen the words and the place cards go, gone within its first 0.28 of a screen, before the next section's words arrive; back
    // the same way when scrolled up
    const lo = reduced ? 0 : ss(0, innerHeight * 0.28, innerHeight - (rt + box0.height));
    if (lo !== loNow) { loNow = lo; sec.style.setProperty('--lo', lo.toFixed(3)); sec.classList.toggle('lap--gone', lo >= 1); }
    ctx.lap = { m, lo, la };   // (r17: the relief on the stage reads the metres drawn here, src/sections/lap3d.js)
    if (m === mNow) return;
    mNow = m;
    const off = (total - lenAt(m)).toFixed(1);
    route.style.strokeDashoffset = off; glow.style.strokeDashoffset = off; if (lit) lit.style.strokeDashoffset = off;
    // (a round cap draws a dot where nothing is drawn yet: the line and each stretch show only once the tip is on them)
    route.style.opacity = glow.style.opacity = m > 0.5 ? '' : '0'; if (lit) lit.style.opacity = route.style.opacity;
    const [x, y] = posAt(m);
    head.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    head.style.opacity = (ss(0, 12, m) * (1 - ss(L - 12, L, m))).toFixed(3);
    // (the tip's light, on the road over the relief: the ground's tip light (ctx.lapLight below) lies under the road)
    if (tipEl) { tipEl.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`); tipEl.style.opacity = (ss(0, 12, m) * (1 - ss(L - 30, L, m))).toFixed(3); }
    const txt = fmt(m >= L - 0.5 ? L : m);
    if (txt !== shown) { shown = txt; mEl.textContent = txt; }
    for (const pl of places) {
      pl.el.style.strokeDashoffset = (pl.len - Math.min(pl.len, Math.max(0, lenAt(Math.min(m, pl.b)) - lenAt(pl.a)))).toFixed(1);
      pl.el.style.opacity = m > pl.a + 0.5 ? '' : '0';
      const k = ss(pl.a, pl.a + 40, m);
      if (k !== pl.k) { pl.k = k; pl.card.style.setProperty('--c', k.toFixed(3)); }
    }
    for (const q of piers) { const on = m >= q.s ? 1 : 0; if (on !== q.on) { q.on = on; q.el.style.strokeOpacity = on ? '' : '0.06'; } }
  }
  update();
  addEventListener('resize', () => { place(); update(); });
  // r13b: the ribbon's light for the ground (src/light/ground.js): the drawn part of the lap in the ground canvas's frame
  // (box: its 16:9 cover box on screen), in three channels of light (r the line, g its near glow, b its wide glow; each
  // place's stretch brighter once the tip has passed it, the tip brightest); returns a key that changes with it
  let lightKey = '';
  const MAPB = [0, 2.2, 9];   // blur of each channel, in map pixels (the map is 512 wide: x 3.75 on a 1920 screen)
  ctx.lapLight = (g, MW, MH, box) => {
    const r = sec.getBoundingClientRect();
    // (r17: while the stage draws the lap in relief, its own lamps light it: nothing of the line goes on the ground)
    if (r.bottom < 0 || r.top > innerHeight || mNow <= 0.5 || sec.classList.contains("live")) { if (lightKey !== 'off') { g.filter = 'none'; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, MW, MH); lightKey = 'off'; } return lightKey; }
    const M = plan.getScreenCTM(); if (!M) return lightKey;
    const key = `${mNow.toFixed(1)},${M.a.toFixed(4)},${M.e.toFixed(1)},${M.f.toFixed(1)},${box.w.toFixed(0)}`;
    if (key === lightKey) return key;
    lightKey = key;
    const sx = MW / box.w, sy = MH / box.h;
    const tx = (x, y) => [((M.a * x + M.c * y + M.e) - box.x) * sx, ((M.b * x + M.d * y + M.f) - box.y) * sy];
    const { lo, hi, f } = at(mNow);
    const [ex, ey] = tx(P[lo][0] + (P[hi][0] - P[lo][0]) * f, P[lo][1] + (P[hi][1] - P[lo][1]) * f);
    const path = (a, b) => {   // the lap from station a to b, as drawn so far
      g.beginPath(); let first = true;
      for (let i = 0; i <= lo; i++) { if (P[i][2] < a || P[i][2] > b) continue; const [x, y] = tx(P[i][0], P[i][1]); if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y); }
      if (!first && mNow <= b) g.lineTo(ex, ey);
      return !first;
    };
    g.filter = 'none'; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, MW, MH);
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
    ['#ff0000', '#00ff00', '#0000ff'].forEach((col, ch) => {
      g.filter = MAPB[ch] ? `blur(${MAPB[ch]}px)` : 'none';
      g.strokeStyle = col; g.lineWidth = ch ? 3 : 1.6; g.globalAlpha = 0.85;
      if (path(-1, L + 1)) g.stroke();
      // the places: their stretch carries more light once the tip is on it
      g.globalAlpha = ch ? 0.55 : 0.35; g.lineWidth = ch ? 6 : 2.4;
      for (const pl of places) if (mNow > pl.a && path(pl.a, pl.b)) g.stroke();
      // the tip, where the light is being laid down (r13f took it out unasked; restored 2026-11-29 from ceb5eb0b^: a bright
      // point rides the head of the line as it draws, in all three channels, so the ground under the tip carries it too)
      g.globalAlpha = ss(0, 12, mNow) * (1 - ss(L - 30, L, mNow)); const tr = ch === 2 ? 17 : ch === 1 ? 7 : 3.5;
      const tip = g.createRadialGradient(ex, ey, 0, ex, ey, tr); tip.addColorStop(0, col); tip.addColorStop(1, '#000000');
      g.fillStyle = tip; g.fillRect(ex - tr, ey - tr, tr * 2, tr * 2);
    });
    g.filter = 'none'; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    return key;
  };

  return {
    frame() { update(); },
    set() { update(); },
    state: () => ({ lap: { p: +pNow.toFixed(4), m: +mNow.toFixed(1), shown, cards: Object.fromEntries(places.map((pl) => [pl.id, +pl.k.toFixed(3)])) } }),
  };
}
