// The loading screen (r19; markup src/markup.js loader(), styles css/loader.css). A game's site holds its first picture
// until its 3D is made, so no section is ever scrolled to before it: the page's own boot, the hero's lit frame, then
// the sections' stage, made at full speed behind the screen (src/sections/index.js, ctx.stageProgress and stageDone),
// each a share of the hairline. Then it fades, the page scrolls, and the hero's light entrance plays (ctx.loaded).
// Test browsers (navigator.webdriver) and captures (freeze=1) never see it; ?loader=1 shows it to them, ?loader=0 hides it.
export function run(ctx) {
  const el = document.getElementById('loader'), html = document.documentElement;
  const done = () => { html.style.overflow = ''; ctx.lenis?.start(); ctx.loadedNow?.(); };
  if (!el) { done(); return; }
  const fill = el.querySelector('.ld__fill'), pct = el.querySelector('[data-ld-pct]');
  html.style.overflow = 'hidden'; ctx.lenis?.stop();
  let hero = ctx.heroFirst ? 0 : 1, stage = false, shown = 0, closing = false;
  ctx.heroFirst?.then(() => { hero = 1; }, () => { hero = 1; });
  (ctx.stageDone ?? Promise.resolve()).then(() => { stage = true; }, () => { stage = true; });
  const t0 = performance.now(), CAP = 30000;   // (never held longer than this, whatever is still loading)
  let last = t0;
  const tick = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const target = Math.min(1, 0.1 + 0.15 * hero + 0.75 * (stage ? 1 : Math.min(0.98, ctx.stageProgress?.() ?? 0)));
    const ready = (stage && hero) || now - t0 > CAP;
    shown += ((ready ? 1 : target) - shown) * (1 - Math.exp(-dt / (ready ? 0.12 : 0.35)));
    fill.style.transform = `scaleX(${shown.toFixed(4)})`; pct.textContent = String(Math.min(100, Math.round(shown * 100)));
    if (ready && shown > 0.995 && !closing) {
      closing = true; pct.textContent = '100';
      setTimeout(() => { el.classList.add('ld--out'); done(); setTimeout(() => el.remove(), 900); }, 180);
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
