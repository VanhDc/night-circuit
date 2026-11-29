// The modes (r12f; markup in src/markup.js modes(), styles css/modes.css). Each panel arrives with the scroll, the
// motion library's #109 as a function of the panel's way up the screen (k: 0 with its top at 95 % of the screen, 1 at
// 40 %): the picture's window opens upward (power2.inOut over k 0 to 0.8: by the scroll the library's power3 opened a
// fifth of the window in 20 px), the picture inside rises 60 px and settles from 1.12 to 1 (power3.out over the same),
// the words rise after it (k 0.55 to 0.95); the second panel 0.08 behind
// the first. The headline rises as the section's top comes up. All of it runs back the same way. Reduced motion: as
// without scripts.
const clamp = (x) => Math.min(1, Math.max(0, x));
const io2 = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const out3 = (x) => 1 - Math.pow(1 - x, 3);

export async function mount(ctx) {
  const sec = document.getElementById('modes');
  if (!sec) return {};
  const items = [...sec.querySelectorAll('.mode')].map((el, i) => ({ el, pic: el.querySelector('.mode__pic'), lag: i * 0.08, last: '' }));
  const title = sec.querySelector('.modes__title');
  let lastT = '', ks = [];
  function update() {
    if (ctx.reduced) return;
    const vh = innerHeight;
    const tr = title.getBoundingClientRect();
    const th = out3(clamp((vh * 0.95 - tr.top) / (vh * 0.3))).toFixed(3);
    if (th !== lastT) { lastT = th; title.style.setProperty('--mh', th); }
    ks = items.map((it) => {
      const r = it.pic.getBoundingClientRect();
      const k = clamp((vh * 0.95 - r.top) / (vh * 0.55) - it.lag);
      const a = clamp(k / 0.8), w = io2(a), o = out3(a), t = out3(clamp((k - 0.55) / 0.4));
      const v = `${w.toFixed(3)} ${((1 - o) * 60).toFixed(1)} ${(1.12 - 0.12 * o).toFixed(4)} ${t.toFixed(3)}`;
      if (v !== it.last) {
        it.last = v; const [mw, mr, ms, mt] = v.split(' ');
        it.el.style.setProperty('--mw', mw); it.el.style.setProperty('--mr', mr); it.el.style.setProperty('--ms', ms); it.el.style.setProperty('--mt', mt);
      }
      return +k.toFixed(3);
    });
  }
  update();
  addEventListener('resize', update);
  return { frame() { update(); }, set() { update(); }, state: () => ({ modes: { k: ks } }) };
}
