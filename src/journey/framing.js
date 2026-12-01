// The journey's picture box on screens narrower than 16:9 (the responsive pass, 2026-11-30). Every layer of the stack (the
// stills, the clips, the light canvas, the sign, the thrusters' blast, the hero's DOM name) is the same 16:9 picture
// covering the screen. On a landscape screen that box is centred and nothing here changes it (fx 0.5, scale 1: the desktop
// page is the same by construction). On a portrait screen a centred cover shows a quarter of the picture's width, so:
//   - each landing is framed on its subject: fx (0..1, where the box sits across its overflow) moves from the last
//     landing's to this one's while the camera moves, and holds still on the landing (no pan while landed);
//   - the hero shows the picture's whole width on any screen narrower than about 16:9 (the sign is never cut, the skill's "no cut-off type"): the stack's box
//     becomes a 16:9 band across the screen a little above the middle, the words under it, and grows back to the whole
//     screen while J1's camera pushes in to the nose (carried by the move, never a jump, never out). The box itself
//     changes (not a scale): the layers cover their box, so only a wider box shows more of the picture.
// One state for every layer (framing.fx, framing.top, framing.height: the stack's box), set each frame before the light
// and the blast draw; CSS reads --fx (css/phone.css).
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };
// each landing's subject: its centre as a share of the picture's width (from the 1920 x 1080 landings)
const SUBJECT = { hero: 0.5, nose: 0.27, cockpit: 0.42, thrusters: 0.82, pads: 0.5, circuit: 0.5 };
const MOVE = { part: 0.62, circuit: 0.74 };   // (journey.js: the share of a section the camera moves in)
const HERO_SHOWS = 0.98;                      // the share of the picture's width the hero shows on a portrait screen
const BAND_AT = 0.4;                          // the hero's band: its middle at this share of the screen's height

export const framing = { fx: 0.5, top: 0, height: 0, band: 0 };
// the 16:9 box the layers cover, on screen: inside the stack's box, placed across its overflow by fx
export function picBox(sw, sh) {
  const top = framing.height ? framing.top : 0, bh = framing.height || sh;
  const w = Math.max(sw, (bh * 16) / 9), h = (w * 9) / 16;
  return { w, h, x: (sw - w) * framing.fx, y: top + (bh - h) / 2 };
}

export function mount(ctx) {
  const html = ctx.html, stack = document.querySelector('.stack');
  const ORDER = ['hero', 'nose', 'cockpit', 'thrusters', 'pads', 'circuit'];
  let key = '';
  function frame() {
    const v = ctx.view, iw = innerWidth, ih = innerHeight, a = iw / ih;
    // how portrait the screen is: nothing at 1.3 and wider (landscape tablets, desktops), all of it at 0.8 and narrower
    const k = clamp((1.3 - a) / 0.5);
    const W = Math.max(iw, (ih * 16) / 9), f = iw / W;             // the share of the picture's width a cover shows
    const fxOf = (id) => (f >= 0.999 || k <= 0 ? 0.5 : 0.5 + (clamp(((SUBJECT[id] ?? 0.5) - f / 2) / (1 - f)) - 0.5) * k);
    let fx = 0.5, band = 0;                                        // band: 1 the hero's band, 0 the whole screen
    if (v) {
      const i = ORDER.indexOf(v.section);
      if (v.past || i < 0) fx = fxOf('circuit');
      else if (v.kind === 'hero') band = 1;
      else {
        const e = ease(v.p / (MOVE[v.kind] ?? 0.62)), from = ORDER[i - 1];
        fx = fxOf(from) + (fxOf(v.section) - fxOf(from)) * e;
        if (from === 'hero') { fx = 0.5 + (fxOf(v.section) - 0.5) * e; band = 1 - e; }
      }
    }
    // the band's box: the picture's width at HERO_SHOWS, never taller than the screen. It is there wherever a cover
    // would cut the sign (any screen narrower than about 16:9, a 16:10 desktop too: there a thin letterbox, centred), and
    // high with the words under it on a portrait screen; a 16:9 or wider screen keeps the cover (the 1920 x 1080 page)
    const bh = Math.min(ih, (iw * 9) / 16 / HERO_SHOWS), need = clamp((ih - bh) / (0.02 * ih)), b = band * need;
    const at = 0.5 + (BAND_AT - 0.5) * k;
    const height = b > 0 ? ih + (bh - ih) * b : 0, top = b > 0 ? (at * ih - bh / 2) * b : 0;
    framing.fx = fx; framing.top = top; framing.height = height; framing.band = b;
    const nk = `${fx.toFixed(4)},${top.toFixed(1)},${height.toFixed(1)}`;
    if (nk === key) return; key = nk;
    html.style.setProperty('--fx', fx.toFixed(4));
    if (stack) { stack.style.top = height ? `${top.toFixed(1)}px` : ''; stack.style.height = height ? `${height.toFixed(1)}px` : ''; stack.style.bottom = height ? 'auto' : ''; }
    html.classList.toggle('band', b > 0.001);
    html.classList.toggle('band-low', b > 0.001 && k > 0.5);   // (the hero's words under the band: css/phone.css)
  }
  return { name: 'framing', frame, set: () => frame(), state: () => ({ framing: { fx: +framing.fx.toFixed(3), band: +framing.band.toFixed(3) } }) };
}
