// The sections' words as they come (r13h): each headline's words rise one after another out of the dark at their own
// foot (the page's way, src/light/light.js and css/layout.css: --r 0..1 per word, expo out, the next 0.1 s after), then
// the section's other words come up a little and in (--rv). It starts while the section is still coming up the screen
// (early), and again only after the section has gone below the screen. Without a script, in a frozen capture and with
// reduced motion everything stands as it is. Styles: css/motion.css.
import { box } from './scroll.js';

const clamp = (x) => Math.min(1, Math.max(0, x));
const expoOut = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));

// a headline's words wrapped (<span class="kw"><span>word</span></span>), its emphasis kept round its own words
function split(h) {
  const out = [];
  const walk = (node) => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        for (const part of n.textContent.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { frag.append(document.createTextNode(part)); continue; }
          const w = document.createElement('span'), i = document.createElement('span');
          w.className = 'kw'; i.textContent = part; w.append(i); frag.append(w); out.push(w);
        }
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && !n.classList.contains('kw')) walk(n);
    }
  };
  walk(h);
  h.classList.add('kwd');
  return out;
}

export function kinetic(ctx, list) {
  const { freeze, reduced } = ctx;
  const still = freeze || reduced;
  const items = list.map(({ el, heads = [], reveals = [], start = 0.94 }) => {
    const words = heads.flatMap((s) => [...el.querySelectorAll(s)]).flatMap(split);
    const rv = reveals.flatMap((s) => [...el.querySelectorAll(s)]);
    rv.forEach((r) => r.classList.add('rv'));
    return { el, words, rv, t0: null, last: '', start };
  }).filter((it) => it.words.length || it.rv.length);
  const put = (n, k, v) => { const s = v.toFixed(3); if (n.style.getPropertyValue(k) !== s) n.style.setProperty(k, s); };
  return {
    tick(T) {
      if (still) return;
      const vh = innerHeight;
      for (const it of items) {
        const top = box(it.el).top;
        if (top > vh * 1.02 || (it.t0 === null && top >= vh * it.start)) { if (it.t0 !== -1) { it.t0 = -1; it.words.forEach((w) => put(w, '--r', 0)); it.rv.forEach((r) => put(r, '--rv', 0)); } continue; }
        if (it.t0 === null || it.t0 === -1) it.t0 = top < vh * it.start ? T : it.t0;
        if (it.t0 === null || it.t0 === -1) continue;
        const t = T - it.t0;
        if (t > 4) { if (it.last !== 'done') { it.last = 'done'; it.words.forEach((w) => put(w, '--r', 1)); it.rv.forEach((r) => put(r, '--rv', 1)); } continue; }
        it.last = '';
        it.words.forEach((w, i) => put(w, '--r', expoOut(clamp((t - 0.1 * i) / 1.1))));
        const lead = 0.12 + 0.1 * it.words.length;
        it.rv.forEach((r, j) => put(r, '--rv', expoOut(clamp((t - lead - 0.07 * j) / 0.9))));
      }
    },
  };
}
