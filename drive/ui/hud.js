// The game UI: real DOM over the canvas, one system. Ink, graphite, steel and bone with one accent (sodium, a new best or
// the focus), the display face for figures and titles, the text face for words. Every element enters, idles, changes and
// leaves on the drive's own clock (ui/motion.js, durations and easings from ui/tokens.js), so a filmed frame is exact.
// Screens: loading, title (menu on the grid), attract (the test driver laps; a prompt), grid (lights), race (timing,
// speed and thrust, map, toasts), finish, results, playback (a replay of the best lap), pause (with settings and
// controls). Readable state for tests on the root: data-phase, data-menu, data-focus.
import { COLOR, ROLE, DUR, DIST, STAGGER, CSS_VARS, FONT } from './tokens.js';
import { M, Value, Box, Roller, Counter, Motion } from './motion.js';
import { Menu } from './menu.js';
import { LIVERIES } from '../game/looks.js';

const CSS = `
.drive-root{${CSS_VARS}--dui-fs-xs:max(min(16px,calc(var(--drv-u) * 2.2)),calc(var(--drv-u) * 1.8));--dui-fs-s:max(min(17px,calc(var(--drv-u) * 2.35)),calc(var(--drv-u) * 2));--dui-fs-m:max(min(20px,calc(var(--drv-u) * 2.7)),calc(var(--drv-u) * 2.35));--dui-accent:var(--dui-sodium);--dui-accent-glow:rgba(233,162,59,.55);overflow:hidden;background:var(--dui-ink);color:var(--dui-bone);-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.dui{position:absolute;inset:0;pointer-events:none;font-family:var(--dui-text);font-weight:var(--dui-w-text);font-synthesis:none;font-variant-numeric:lining-nums;font-size:var(--dui-fs-m);line-height:1.3;color:var(--dui-bone);letter-spacing:.005em;-webkit-font-smoothing:antialiased}
.dui[hidden]{display:none}.dui *{box-sizing:border-box}
.dui .k{color:var(--dui-steel)}
.dui-num{font-family:var(--dui-text);font-weight:var(--dui-w-fig);font-variant-numeric:tabular-nums lining-nums;font-feature-settings:'tnum' 1,'lnum' 1;letter-spacing:-.01em}
.dui-name{font-family:var(--dui-name);font-weight:820;font-stretch:150%;text-transform:uppercase;letter-spacing:.03em}
.dui-sh{text-shadow:0 0 calc(var(--drv-u) * 1.8) rgba(10,10,11,.6),0 1px 2px rgba(10,10,11,.45)}
.dui-roll{display:inline-flex;white-space:pre;vertical-align:baseline}
.dui-slot{position:relative;display:inline-block;overflow:hidden;line-height:1.12;height:1.12em;vertical-align:top}
.dui-slot i{display:block;font-style:normal}.dui-slot i.p{position:absolute;left:0;top:0}
/* loading */
.dui-load{position:absolute;left:50%;top:50%;width:min(36vw,calc(var(--drv-u) * 36));transform:translate(-50%,-50%);color:var(--dui-steel);font-size:var(--dui-fs-s)}
.dui-load div{height:1px;background:rgba(235,230,220,.16);margin-top:1.1em;position:relative;overflow:hidden}.dui-load div i{position:absolute;inset:0 auto 0 0;background:var(--dui-bone)}
/* over a page's picture (the hand-over's still): high in the frame where the night sky is dark, in bone, on a soft local darkening (no box) */
.dui-on-still .dui-load{top:21%;color:var(--dui-bone);font-size:max(18px,var(--dui-fs-m));text-shadow:0 0 .5em rgba(10,10,11,.85)}
.dui-on-still .dui-load::before{content:'';position:absolute;left:-28%;right:-28%;top:-110%;bottom:-110%;z-index:-1;background:radial-gradient(closest-side,rgba(10,10,11,.66),rgba(10,10,11,.4) 55%,rgba(10,10,11,0))}
.dui-on-still .dui-load div{background:rgba(235,230,220,.24)}
/* the race HUD: four groups in the corners (reference spec 4.3): lap top left, time bottom left, speed bottom right,
   map top right; margins 4 % W and 5 % H; figures bone, the accent only for what changed; nothing shakes */
.dui-lapc{position:absolute;left:var(--drv-mx);top:var(--drv-my);display:grid;gap:.3em}
.dui-lapc .k{font-size:var(--dui-fs-xs)}
.dui-lap{font-size:calc(var(--drv-u) * 4);font-weight:var(--dui-w-fig);line-height:1;color:var(--dui-bone)}
.dui-final{font-size:var(--dui-fs-xs);color:var(--dui-bone);margin-top:.35em}
.dui-time{position:absolute;left:var(--drv-mx);bottom:calc(var(--drv-u) * 7);width:calc(var(--drv-u) * 30)}
.dui-card{margin-bottom:calc(var(--drv-u) * 2.2)}.dui-card b{display:block;font-weight:var(--dui-w-head);letter-spacing:-.01em;font-size:calc(var(--drv-u) * 2.4)}
.dui-chip{display:flex;align-items:baseline;gap:.5em;min-height:1.5em;margin-bottom:.35em}
.dui-chip .dui-num{font-size:var(--dui-fs-s)}
.dui-chip .k{font-size:var(--dui-fs-xs)}
.dui-clock{font-size:calc(var(--drv-u) * 3.65);line-height:.95}   /* digits 2.8 % H */
.dui-secs{display:grid;grid-template-columns:repeat(3,1fr);gap:calc(var(--drv-u) * .45);margin-top:calc(var(--drv-u) * 1)}
.dui-secs i{position:relative;height:2px;background:rgba(235,230,220,.14)}
.dui-secs b{position:absolute;inset:0 auto 0 0;width:0;background:rgba(235,230,220,.42)}
.dui-secs u{position:absolute;inset:0;opacity:0}
.dui-rows{display:grid;gap:.2em;margin-bottom:calc(var(--drv-u) * 1.2)}   /* above the clock: the clock sits in the spec's box (0.86-0.93 H) */
.dui-best{display:flex;gap:.6em;align-items:baseline;font-size:var(--dui-fs-xs)}.dui-best .dui-num{color:rgba(235,230,220,.78);font-size:var(--dui-fs-s)}
/* top right: map and the menu button */
.dui-tr{position:absolute;right:var(--drv-mx);top:var(--drv-my);display:grid;justify-items:end;gap:calc(var(--drv-u) * 1.4)}
.dui-btns{display:flex;gap:calc(var(--drv-u) * .5);pointer-events:auto}
.dui-btn{width:calc(var(--drv-u) * 4.2);height:calc(var(--drv-u) * 4.2);border:1px solid rgba(235,230,220,.28);background:rgba(10,10,11,.32);color:var(--dui-bone);display:grid;place-items:center;cursor:pointer;padding:0;border-radius:0}
.dui-btn:hover{border-color:var(--dui-bone)}.dui-btn:focus-visible{outline:2px solid var(--dui-accent);outline-offset:2px}
.dui-btn svg{width:46%;height:46%;stroke:currentColor;fill:none;stroke-width:1.6}
.dui-map{display:none;width:calc(var(--drv-u) * 17);height:auto;overflow:visible}   /* no mini-map in a time trial (references) */
.dui-map path{fill:none;stroke:rgba(235,230,220,.3);stroke-width:1.6;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.dui-map .cov{stroke:rgba(235,230,220,.12);stroke-width:5}
.dui-map .ln{stroke:var(--dui-bone);stroke-width:1.6}
.dui-map .me{fill:var(--dui-bone)}.dui-map .halo{fill:rgba(235,230,220,.18)}.dui-map .gh{fill:none;stroke:var(--dui-steel);stroke-width:1.6;vector-effect:non-scaling-stroke}
/* speed, bottom right: the figure 6 % H (the references 4.4-8.5 %), the unit 1.4 % H, one thin thrust line */
.dui-speed{position:absolute;right:var(--drv-mx);bottom:calc(var(--drv-u) * 6);display:grid;justify-items:end;width:calc(var(--drv-u) * 21)}
.dui-kmh{font-size:calc(var(--drv-u) * 5.9);line-height:.9;letter-spacing:-.02em;color:rgba(235,230,220,.94)}
.dui-unit{color:var(--dui-steel);font-size:var(--dui-fs-xs);margin-top:.3em}
.dui-thr{position:relative;width:100%;height:max(2px,calc(var(--drv-u) * .4));background:rgba(235,230,220,.14);margin-top:calc(var(--drv-u) * 1)}
.dui-thr i{position:absolute;inset:0 auto 0 0;width:0;background:rgba(235,230,220,.85)}
.dui-thr u{position:absolute;inset:0 0 0 auto;width:0;background:var(--dui-accent)}
/* start lamps: centred at 30 % H, 4 % W apart, 2.6 % H across (the housings show from the HUD-on frame) */
.dui-lights{position:absolute;left:0;right:0;top:calc(30% - var(--drv-u) * 1.3);display:flex;justify-content:center;gap:calc(var(--drv-w) * 4 - var(--drv-u) * 2.6)}
.dui-lights > span{position:relative;width:calc(var(--drv-u) * 2.6);height:calc(var(--drv-u) * 2.6);border:1px solid rgba(235,230,220,.22);background:rgba(10,10,11,.45)}
.dui-lights b{position:absolute;inset:-1px;background:var(--dui-accent);opacity:0}
/* toasts (the test driver, a reset, a lost context): top centre, short */
.dui-toast{position:absolute;left:var(--drv-mx);top:calc(var(--drv-my) + var(--drv-u) * 11);display:flex;align-items:baseline;gap:.7em;white-space:nowrap}
.dui-toast .k{font-size:var(--dui-fs-xs)}.dui-toast .v{font-size:calc(var(--drv-u) * 2.4);font-weight:var(--dui-w-head)}.dui-toast .d{font-size:var(--dui-fs-s)}
/* centre: finish, wrong way */
.dui-center{position:absolute;left:0;right:0;top:36%;text-align:center;white-space:nowrap}
.dui-center .k{display:block;font-size:var(--dui-fs-s)}.dui-center .v{display:block;font-size:calc(var(--drv-u) * 6);font-weight:var(--dui-w-head);letter-spacing:-.02em;line-height:1.02;margin-top:.15em}
.dui-center .d{display:block;font-size:var(--dui-fs-s);margin-top:.5em;color:var(--dui-steel)}
.dui-wrong{position:absolute;left:0;right:0;top:40%;text-align:center;white-space:nowrap;font-size:calc(var(--drv-u) * 3);font-weight:var(--dui-w-head);color:${ROLE.wrong}}
/* panels: title, pause, settings, controls (left); results (right) */
.dui-scrim{position:absolute;inset:0;background:rgba(10,10,11,.7)}   /* the picture at 30 % */
.dui-side{position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,10,11,.78) 0,rgba(10,10,11,.5) 34%,rgba(10,10,11,0) 62%)}
.dui-side.r{background:linear-gradient(270deg,rgba(10,10,11,.8) 0,rgba(10,10,11,.52) 36%,rgba(10,10,11,0) 64%)}
.dui-panel{position:absolute;left:var(--drv-m);bottom:var(--drv-m);width:calc(var(--drv-u) * 48);pointer-events:auto}
.dui-kicker{display:block;color:var(--dui-steel);font-size:var(--dui-fs-xs);margin-bottom:.7em}
.dui-prompt b{display:block;color:var(--dui-steel);font-size:var(--dui-fs-xs);margin-bottom:.5em}
.dui-title{font-size:calc(var(--drv-u) * 5.6);font-weight:var(--dui-w-head);line-height:1.02;margin:0;letter-spacing:-.03em}
.dui-sub{color:var(--dui-steel);margin:.8em 0 0;max-width:32ch}
.dui-pages{position:relative;margin-top:calc(var(--drv-u) * 3.2)}
.dui-menu{position:relative;display:grid;pointer-events:none}.dui-menu .dui-item{pointer-events:auto}
.dui-pages > *{position:absolute;left:0;right:0;top:0}
.dui-item{position:relative;display:flex;justify-content:space-between;align-items:baseline;gap:1em;width:100%;text-align:left;background:none;border:0;border-radius:0;padding:calc(var(--drv-u) * .75) 0 calc(var(--drv-u) * .75) calc(var(--drv-u) * 2.2);margin:0;color:var(--dui-steel);font-family:var(--dui-text);font-size:var(--dui-fs-m);font-weight:var(--dui-w-text);line-height:1.1;cursor:pointer;outline:none}
.dui-item.on{color:var(--dui-bone)}
.dui-item:focus-visible .l{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.22em;text-decoration-color:rgba(235,230,220,.35)}
.dui-item .v{display:flex;gap:.7em;align-items:baseline;font-size:var(--dui-fs-s);color:var(--dui-bone)}.dui-item .a{font-weight:400;color:var(--dui-steel)}
.dui-item:not(.on) .v{color:var(--dui-steel)}
.dui-mark{position:absolute;left:0;top:0;width:2px;pointer-events:none}
.dui-mark::after{content:'';position:absolute;left:0;top:28%;bottom:28%;width:2px;background:var(--dui-accent)}
.dui-hint{margin-top:calc(var(--drv-u) * 2.6);color:var(--dui-steel);font-size:var(--dui-fs-xs)}
.dui-hint kbd,.dui-keys kbd{font:inherit;font-size:1em;color:var(--dui-bone);border:1px solid rgba(235,230,220,.3);padding:.05em .45em;margin:0 .1em}
.dui-keys{display:grid;font-size:var(--dui-fs-s);grid-template-columns:auto 1fr;gap:calc(var(--drv-u) * .9) calc(var(--drv-u) * 2.4);align-items:baseline;padding-left:calc(var(--drv-u) * 2.2)}
.dui-keys dt{color:var(--dui-steel)}.dui-keys dd{margin:0;color:var(--dui-bone)}
.dui-results{position:absolute;right:var(--drv-m);bottom:var(--drv-m);width:calc(var(--drv-u) * 50);pointer-events:auto}
.dui-results .dui-total{font-size:calc(var(--drv-u) * 6.6);letter-spacing:-.02em;line-height:1;margin-top:.25em}
.dui-results .dui-rsub{color:var(--dui-steel);margin-top:.6em;font-size:var(--dui-fs-s)}
.dui-laps{list-style:none;margin:calc(var(--drv-u) * 2.6) 0 0;padding:0;display:grid;gap:calc(var(--drv-u) * .2)}
.dui-laps li{display:flex;justify-content:space-between;align-items:baseline;padding:calc(var(--drv-u) * .65) 0;border-top:1px solid rgba(235,230,220,.12)}
.dui-laps li .dui-num{font-size:var(--dui-fs-m)}.dui-laps li .k{font-size:var(--dui-fs-s)}
.dui-laps li.best .k{color:var(--dui-bone)}
.dui-rsec{display:grid;grid-template-columns:repeat(3,1fr);gap:1em;margin-top:calc(var(--drv-u) * 1.8);padding-top:calc(var(--drv-u) * 1.2);border-top:1px solid rgba(235,230,220,.12)}
.dui-rsec{font-size:var(--dui-fs-xs)}.dui-rsec .dui-num{display:block;font-size:var(--dui-fs-s);color:var(--dui-bone);margin-top:.2em}
.dui-results .dui-menu{margin-top:calc(var(--drv-u) * 3)}
/* playback and attract */
.dui-play{position:absolute;left:var(--drv-m);bottom:var(--drv-m);display:grid;gap:.3em}
.dui-play .dui-num{font-size:calc(var(--drv-u) * 2.6)}
.dui-prompt{position:absolute;left:0;right:0;bottom:calc(var(--drv-m) * 1.4);text-align:center;white-space:nowrap;font-size:calc(var(--drv-u) * 2.3);font-weight:var(--dui-w-head)}
.dui-dip{position:absolute;inset:0;background:var(--dui-ink);opacity:0;visibility:hidden}
.dui-veil{position:absolute;inset:0;background:var(--dui-ink);display:grid;place-items:center;pointer-events:auto}
.dui-veil > div{width:min(36vw,calc(var(--drv-u) * 36));color:var(--dui-steel)}
.dui-veil b{display:block;font-weight:var(--dui-w-head);font-size:calc(var(--drv-u) * 3);color:var(--dui-bone);margin-bottom:.6em}
.dui-veil i{display:block;height:1px;background:rgba(235,230,220,.16);margin-top:1.1em;position:relative}.dui-veil i u{position:absolute;inset:0 auto 0 0;background:var(--dui-accent)}
.dui-item .chip{display:inline-block;width:.62em;height:.62em;margin-right:.6em;vertical-align:.05em;border:1px solid rgba(235,230,220,.35)}
/* touch */
.dui-touch{position:absolute;inset:auto 0 0 0;height:42%;display:none}
.dui-touch.on{display:block}
.dui-touch .z{position:absolute;bottom:var(--drv-m);border:1px solid rgba(235,230,220,.22);color:var(--dui-steel);font-size:.8em;display:grid;place-items:center}
.dui-touch .steer{left:var(--drv-m);width:38%;height:30%}.dui-touch .thr{right:var(--drv-m);width:24%;height:42%;bottom:calc(var(--drv-m) + 34%)}.dui-touch .brk{right:var(--drv-m);width:24%;height:30%}
.drive-root.drv-narrow{--dui-fs-xs:14px;--dui-fs-s:15px;--dui-fs-m:17px}   /* a phone: full-width panels, readable floors */
.drive-root.drv-narrow .dui-panel,.drive-root.drv-narrow .dui-results{width:calc(100% - 2 * var(--drv-m))}
.drive-root.drv-narrow .dui-speed{bottom:auto;top:calc(var(--drv-my) + var(--drv-u) * 26)}
.drive-root.drv-narrow .dui-time{bottom:auto;top:calc(var(--drv-my) + var(--drv-u) * 14)}
`;

// the game's name, in one place (a page passes its own through the mount option `name`)
export const GAME_NAME = 'Night Circuit';
const fmt = (s) => {
  if (!s || s <= 0 || !isFinite(s)) return '-:--.---';
  const ms = Math.round(s * 1000);
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
// the running lap clock: hundredths (reference spec 4.3: snaps at 1/100 s)
const fmt2 = (s) => { if (!s || s <= 0 || !isFinite(s)) return '0:00.00'; const cs = Math.floor(s * 100); return `${Math.floor(cs / 6000)}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const fmtD = (d) => (d === null || d === undefined || !isFinite(d) ? '' : (d < 0 ? '−' : '+') + Math.abs(d).toFixed(3));
const tone = (v) => (v === 'behind' ? ROLE.behind : ROLE.ahead);   // slower: the accent; faster or a best: bone
const ICON = {
  menu: '<svg viewBox="0 0 24 24"><path d="M8.5 5v14M15.5 5v14"/></svg>',
  exit: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

// the two faces (the name, the rest) from the mount's font folder; nothing else is requested
function fontFaces(dir) {
  const d = dir ?? '/fonts/';
  return `@font-face{font-family:'Drive Name';src:url('${d}${FONT.files.name}') format('woff2');font-weight:820;font-stretch:150%;font-display:swap}
@font-face{font-family:'Drive Text';src:url('${d}${FONT.files.text}') format('woff2');font-weight:350 500;font-display:swap}
`;
}

export class Hud {
  // onAction(name, value): start, resume, restart, laps, effects, sound, volume, shake, fullscreen, exit, replay, again
  // name: the game's name (one place: the mount option, default GAME_NAME); shown on the title and in the attract state
  constructor(root, { visible = true, onAction = () => {}, exit = false, laps = 3, settings = {}, name = GAME_NAME, fonts = null, still = false } = {}) {
    this.root = root; this.act = onAction; this.visible = visible;
    if (!document.getElementById('drive-ui-css')) {
      const st = document.createElement('style'); st.id = 'drive-ui-css'; st.textContent = fontFaces(fonts) + CSS; document.head.appendChild(st); this.ownCss = st;
    }
    const el = this.el = document.createElement('div');
    el.className = still ? 'dui dui-on-still' : 'dui'; el.hidden = !visible;   // still: loading over a page's picture
    el.innerHTML = `
      <div class="dui-load"><span>Loading the circuit</span><div><i></i></div></div>
      <div class="dui-side" data-side></div><div class="dui-side r" data-sider></div>
      <div class="dui-lapc dui-sh" data-lapc><span class="k">Lap</span><span class="dui-lap dui-num" data-lap></span><span class="dui-final" data-final>Final lap</span></div>
      <div class="dui-time dui-sh" data-timing>
        <div class="dui-card" data-card><b data-cardt>Harbour circuit</b><span class="k" data-cards></span></div>
        <div class="dui-chip" data-chip><span class="k" data-chipk></span><span class="dui-num" data-chipv></span></div>
        <div class="dui-rows"><div class="dui-best"><span class="k">Last</span><span class="dui-num" data-last>-:--.---</span></div><div class="dui-best"><span class="k">Best</span><span class="dui-num" data-best></span></div></div>
        <div class="dui-clock dui-num" data-clock>0:00.00</div>
        <div class="dui-secs" data-secs><i><b></b><u></u></i><i><b></b><u></u></i><i><b></b><u></u></i></div>
      </div>
      <div class="dui-tr" data-tr>
        <div class="dui-btns"><button class="dui-btn" type="button" data-dui="menu" aria-label="Pause and menu">${ICON.menu}</button>${exit ? `<button class="dui-btn" type="button" data-dui="exit" aria-label="Close the drive">${ICON.exit}</button>` : ''}</div>
        <svg class="dui-map dui-sh" data-map aria-hidden="true" hidden></svg>
      </div>
      <div class="dui-speed dui-sh" data-speedbox><div class="dui-kmh dui-num" data-speed>0</div><div class="dui-unit">km/h</div><div class="dui-thr"><i data-thr></i><u data-burst></u></div></div>
      <div class="dui-lights" data-lights>${'<span><b></b></span>'.repeat(5)}</div>
      <div class="dui-toast dui-sh" data-toast="0"><span class="k"></span><span class="dui-num v"></span><span class="dui-num d"></span></div>
      <div class="dui-toast dui-sh" data-toast="1"><span class="k"></span><span class="dui-num v"></span><span class="dui-num d"></span></div>
      <div class="dui-wrong dui-sh" data-wrong>Wrong way</div>
      <div class="dui-center dui-sh" data-center><span class="k" data-ck></span><span class="dui-num v" data-cv></span><span class="dui-num d" data-cd></span></div>
      <div class="dui-play dui-sh" data-play><span class="k" data-pk>Replay</span><span class="dui-num" data-pv></span><span class="k" data-ph></span></div>
      <div class="dui-prompt dui-sh" data-prompt><b class="dui-name" data-pname></b><span>Press any key to drive</span></div>
      <div class="dui-scrim" data-scrim></div>
      <div class="dui-panel" data-panel role="dialog" aria-modal="false">
        <span class="dui-kicker dui-name" data-kicker></span><h2 class="dui-title" data-title>Time trial</h2><p class="dui-sub" data-sub></p>
        <div class="dui-pages" data-pages></div>
        <div class="dui-hint" data-hint></div>
      </div>
      <div class="dui-results" data-results role="dialog">
        <span class="k" data-rk></span><div class="dui-total dui-num" data-total></div><div class="dui-rsub" data-rsub></div>
        <ol class="dui-laps" data-laps></ol>
        <div class="dui-rsec" data-rsec></div>
      </div>
      <div class="dui-touch" data-touch><div class="z steer">Steer</div><div class="z thr">Thrust</div><div class="z brk">Brake</div></div>
      <div class="dui-dip" data-dip></div>`;
    root.appendChild(el);
    const q = (s) => el.querySelector(s);
    const $ = this.$ = {
      load: q('.dui-load'), loadBar: q('.dui-load i'), timing: q('[data-timing]'), lapc: q('[data-lapc]'), lap: q('[data-lap]'), final: q('[data-final]'), clock: q('[data-clock]'),
      card: q('[data-card]'), cards: q('[data-cards]'), chip: q('[data-chip]'), chipk: q('[data-chipk]'), chipv: q('[data-chipv]'), last: q('[data-last]'),
      secs: [...el.querySelectorAll('[data-secs] i')], best: q('[data-best]'), tr: q('[data-tr]'), map: q('[data-map]'), menuBtn: q('[data-dui=menu]'), exitBtn: q('[data-dui=exit]'),
      speedbox: q('[data-speedbox]'), speed: q('[data-speed]'), thr: q('[data-thr]'), burst: q('[data-burst]'), lights: q('[data-lights]'), lamp: [...el.querySelectorAll('[data-lights] b')],
      toast: [q('[data-toast="0"]'), q('[data-toast="1"]')], wrong: q('[data-wrong]'), center: q('[data-center]'), ck: q('[data-ck]'), cv: q('[data-cv]'), cd: q('[data-cd]'),
      play: q('[data-play]'), pv: q('[data-pv]'), ph: q('[data-ph]'), pk: q('[data-pk]'), prompt: q('[data-prompt]'), scrim: q('[data-scrim]'), side: q('[data-side]'), sider: q('[data-sider]'),
      panel: q('[data-panel]'), kicker: q('[data-kicker]'), pname: q('[data-pname]'), title: q('[data-title]'), sub: q('[data-sub]'), pages: q('[data-pages]'), hint: q('[data-hint]'),
      results: q('[data-results]'), rk: q('[data-rk]'), total: q('[data-total]'), rsub: q('[data-rsub]'), laps: q('[data-laps]'), rsec: q('[data-rsec]'), touch: q('[data-touch]'), dip: q('[data-dip]'),
    };
    $.menuBtn.onclick = () => this.act('menu');
    if ($.exitBtn) $.exitBtn.onclick = () => this.act('exit');
    for (const b of [$.menuBtn, $.exitBtn].filter(Boolean)) b.addEventListener('pointerdown', (e) => e.stopPropagation());
    // motion
    const mo = this.mo = new Motion();
    const box = (e, o = 0) => mo.add(new Box(e, { o }));
    this.b = {
      load: box($.load, 1), timing: box($.timing), lapc: box($.lapc), final: box($.final), card: box($.card), chip: box($.chip), tr: box($.tr), speed: box($.speedbox), lights: box($.lights), wrong: box($.wrong), center: box($.center),
      play: box($.play), prompt: box($.prompt), scrim: box($.scrim), side: box($.side), sider: box($.sider), panel: box($.panel), results: box($.results), dip: box($.dip),
      toast: $.toast.map((t) => box(t)), btn: box($.menuBtn, 1),
    };
    this.lamp = $.lamp.map(() => mo.add(new Value(0)));
    this.secFill = $.secs.map(() => mo.add(new Value(0)));
    this.secTone = $.secs.map(() => mo.add(new Value(0)));
    this.roll = { best: mo.add(new Roller($.best)) };
    this.total = mo.add(new Counter($.total, fmt, { d: DUR.l }));
    this.lastC = mo.add(new Counter($.last, fmt, { d: DUR.l }));
    this.bestFlash = mo.add(new Value(0));
    this.wipe = mo.add(new Value(1));
    this.speedV = 0;
    this.chipT = 0; this.finalT = 0; this.cardT = 0; this.centerT = 0; this.hudOnT = 0;
    this.toastI = 0; this.toastT = 0; this.toastQ = [];
    this.cur = { phase: 'loading', menu: '', page: 'main' };
    this.laps = laps; this.circuit = 'sodium'; this.livery = 'bone'; this.name = name; $.pname.textContent = name;
    this.settings = { effects: 'high', sound: true, volume: 8, shake: true, ...settings };
    this.buildMenus();
    this.idleT = 0;
    this.onMove = () => { this.idleT = 0; };
    root.addEventListener('pointermove', this.onMove);
    this.roll.best.set(fmt(0), false); $.lap.textContent = `1/${laps}`;
    this.T = null;
    this.setData();
  }

  // ------------------------------------------------------------------------------------------------ menus
  buildMenus() {
    const P = this.$.pages, S = this.settings;
    const move = (it, quiet) => { if (!quiet) this.act('tick'); this.setData(); };
    const choose = (it, how) => { this.act(how === 'change' ? 'tick' : 'confirm'); this.setData(); };
    const mk = (items, cls) => new Menu(P, items, { onMove: move, onAct: choose, cls });
    const lapItem = { id: 'laps', label: 'Laps', values: [[1, '1'], [3, '3'], [5, '5']], value: this.laps, set: (v) => { this.laps = v; this.act('laps', v); } };
    this.menus = {
      title: mk([
        { id: 'start', label: 'Start', act: () => this.act('start') }, lapItem,
        { id: 'circuit', label: 'Circuit', values: [['sodium', 'Sodium night'], ['neon', 'Neon night']], value: this.circuit, set: (v) => this.act('circuit', v) },
        { id: 'livery', label: 'Livery', act: () => this.page('livery') },
        { id: 'settings', label: 'Settings', act: () => this.page('settings') }, { id: 'controls', label: 'Controls', act: () => this.page('controls') },
        { id: 'close', label: 'Close', act: () => this.act('exit') },
      ]),
      pause: mk([
        { id: 'resume', label: 'Resume', act: () => this.act('resume') }, { id: 'restart', label: 'Restart', act: () => this.act('restart') },
        { id: 'settings', label: 'Settings', act: () => this.page('settings') }, { id: 'controls', label: 'Controls', act: () => this.page('controls') },
        { id: 'title', label: 'Title', act: () => this.act('title') },
        { id: 'close', label: 'Close', act: () => this.act('exit') },
      ]),
      settings: mk([
        { id: 'effects', label: 'Effects', values: [['high', 'High'], ['low', 'Low']], value: S.effects, set: (v) => { S.effects = v; this.act('effects', v); } },
        { id: 'sound', label: 'Sound', values: [[true, 'On'], [false, 'Off']], value: S.sound, set: (v) => { S.sound = v; this.act('sound', v); } },
        { id: 'volume', label: 'Volume', values: Array.from({ length: 11 }, (_, i) => [i, String(i)]), value: S.volume, set: (v) => { S.volume = v; this.act('volume', v / 10); } },
        { id: 'shake', label: 'Camera shake', values: [[true, 'On'], [false, 'Off']], value: S.shake, set: (v) => { S.shake = v; this.act('shake', v); } },
        { ...lapItem, value: this.laps },
        { id: 'back', label: 'Back', act: () => this.back() },
      ]),
      results: new Menu(this.$.results, [
        { id: 'again', label: 'Drive again', act: () => this.act('again') }, { id: 'replay', label: 'Watch replay', act: () => this.act('replay') },
        { id: 'title', label: 'Title', act: () => this.act('title') },
        { id: 'close', label: 'Close', act: () => this.act('exit') },
      ], { onMove: move, onAct: choose, cls: 'r' }),
    };
    // controls: a key list and one Back
    const keys = document.createElement('dl'); keys.className = 'dui-keys';
    keys.innerHTML = [['Start', '<kbd>Enter</kbd> or <kbd>W</kbd>'], ['Thrust', '<kbd>W</kbd> <kbd>&uarr;</kbd> or RT'], ['Brake', '<kbd>S</kbd> <kbd>&darr;</kbd> or LT'], ['Steer', '<kbd>A</kbd> <kbd>D</kbd> <kbd>&larr;</kbd> <kbd>&rarr;</kbd> or the stick'],
      ['Airbrake', '<kbd>Space</kbd> <kbd>Shift</kbd> or A'], ['Back on track', '<kbd>R</kbd>'], ['Restart', '<kbd>T</kbd>'], ['Pause', '<kbd>Esc</kbd> <kbd>P</kbd> or Start'], ['Sound, full screen', '<kbd>M</kbd> <kbd>F</kbd>']]
      .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    P.appendChild(keys);
    this.keysBox = this.mo.add(new Box(keys, { o: 0 }));
    this.menus.controls = new Menu(P, [{ id: 'back', label: 'Back', act: () => this.back() }], { onMove: move, onAct: choose, cls: 'keysback' });
    // liveries: focusing one shows it on the racer (the camera turns round it); Enter keeps it, Esc goes back to the last kept
    this.menus.livery = new Menu(P, LIVERIES.map((l) => ({ id: l.id, label: `<i class="chip" style="background:${l.chip}"></i>${l.label}`, act: () => { this.act('livery', l.id); this.back(true); } })),
      { onMove: (it, quiet) => { move(it, quiet); if (this.cur.page === 'livery') this.act('livery-preview', it.id); }, onAct: choose, cls: 'livery' });
    for (const m of Object.values(this.menus)) { this.mo.add(m); m.now(false); }
    const ex = !!this.$.exitBtn;   // Close only when the page can take the drive away
    for (const k of ['title', 'pause', 'results']) this.menus[k].enabled('close', ex);
    this.pagesH = this.mo.add(new Value(0));
  }
  get menu() { return this.cur.menu ? this.menus[this.cur.page === 'main' ? this.cur.menu : this.cur.page] : null; }
  // a page inside the open panel: settings, controls (main = the panel's own menu)
  page(name) {
    const from = this.menu;
    if (name !== 'main' && this.cur.page === 'main') this.openedFrom = from?.items[from.i]?.id;   // back lands on the item that opened it
    this.cur.page = name;
    from?.exit();
    const to = this.menu; to?.enter(0.06);
    if (name === 'main' && this.openedFrom) { const i = to.items.findIndex((x) => x.id === this.openedFrom); if (i >= 0) to.focus(i, true, true); this.openedFrom = null; }
    if (name === 'livery') { const i = to.items.findIndex((x) => x.id === this.livery); if (i >= 0) to.focus(i, true, true); }
    if (name === 'controls') { this.keysBox.enter({ from: 'left', delay: 0.04 }); this.placeKeysBack(); } else this.keysBox.exit({ to: 'left' });
    this.panelText();
    this.fitPages();
    this.setData();
  }
  placeKeysBack() { const m = this.menus.controls.el; m.style.top = (this.keysBox.el.offsetHeight + 12) + 'px'; }
  // the panel's page area takes the height of the page shown (eased, so the title above it glides)
  fitPages(snap = false) {
    const pg = this.cur.page, m = this.menu;
    if (!m || m === this.menus.results) return;
    const h = pg === 'controls' ? this.keysBox.el.offsetHeight + 12 + m.el.offsetHeight : m.el.offsetHeight;
    if (snap || !this.pagesH.v) this.pagesH.jump(h); else this.pagesH.set(h, DUR.m, 'out');
    this.pagesHDirty = true;
  }
  back(kept = false) {
    if (this.cur.page !== 'main') { if (this.cur.page === 'livery' && !kept) this.act('livery-revert'); this.act('back'); this.page('main'); return true; }
    return false;
  }
  // the look's accent and the choices shown (circuit, livery)
  setStyle({ accent, circuit, livery } = {}) {
    if (accent) { this.accent = accent; this.root.style.setProperty('--dui-accent', accent); const n = parseInt(accent.slice(1), 16); this.root.style.setProperty('--dui-accent-glow', `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},.55)`); }
    if (circuit) { this.circuit = circuit; this.menus?.title.setValue('circuit', circuit); this.$.cards.textContent = circuit === 'neon' ? 'Neon night' : 'Sodium night'; }
    if (livery) this.livery = livery;
  }
  // a circuit loading behind an ink veil (p 0..1; null: the veil lifts)
  lookLoading(p, label = '') {
    if (!this.veil) {
      const v = document.createElement('div'); v.className = 'dui-veil'; v.innerHTML = '<div><b></b><span>Loading the circuit</span><i><u></u></i></div>';
      this.el.appendChild(v); this.veil = this.mo.add(new Box(v, { o: 0 })); this.veilBar = v.querySelector('u'); this.veilLabel = v.querySelector('b');
    }
    if (p === null) { this.busy = false; this.root.dataset.busy = ''; this.veil.exit({ to: 'none', d: DUR.l, delay: 0.1 }); return; }
    this.root.dataset.busy = '1';
    if (!this.veil.on) { this.veil.enter({ from: 'none', d: DUR.s }); this.veilLabel.textContent = label; }
    this.busy = true;
    this.veilBar.style.width = (Math.max(0, Math.min(1, p)) * 100).toFixed(1) + '%';
  }
  panelText() {
    const p = this.cur.menu, pg = this.cur.page;
    const T = { title: ['Time trial', 'Three laps against the reference lap. Your best lap becomes the line to beat.'], pause: ['Paused', ''] };
    let [t, s] = T[p] || ['', ''];
    if (p === 'title') s = `${this.laps === 1 ? 'One lap' : this.laps === 5 ? 'Five laps' : 'Three laps'} against the reference lap. Your best lap becomes the line to beat.`;
    if (pg === 'settings') { t = 'Settings'; s = ''; }
    if (pg === 'controls') { t = 'Controls'; s = ''; }
    if (pg === 'livery') { t = 'Livery'; s = ''; }
    this.$.title.textContent = t; this.$.sub.textContent = s; this.$.sub.hidden = !s;
    this.$.kicker.textContent = p === 'title' && pg === 'main' ? this.name : ''; this.$.kicker.hidden = !this.$.kicker.textContent;
    this.$.hint.innerHTML = p === 'title' && pg === 'main' ? '<kbd>Enter</kbd> or <kbd>W</kbd> to start' : pg === 'main' && p === 'pause' ? '<kbd>Esc</kbd> to drive on' : pg === 'livery' ? '<kbd>Enter</kbd> to keep, <kbd>Esc</kbd> back' : '<kbd>Esc</kbd> back';
  }
  // open a panel: 'title' | 'pause' | 'results' | '' (close)
  openMenu(name) {
    const was = this.cur.menu;
    if (was === name) return;
    const old = this.menu;
    old?.exit(); if (this.cur.page === 'controls') this.keysBox.exit({ to: 'left' });
    this.cur.menu = name; this.cur.page = 'main';
    const B = this.b;
    const leftPanel = name === 'title' || name === 'pause';
    if (leftPanel) { this.panelText(); B.panel.enter({ from: 'none', d: name === 'pause' ? DUR.s : DUR.fade }); } else B.panel.exit({ to: 'none', d: DUR.xs });
    if (name === 'pause') B.scrim.enter({ from: 'none', d: DUR.s }); else B.scrim.exit({ to: 'none', d: DUR.xs });   // the picture at 30 % within 200 ms
    B.side.show(name === 'title'); B.sider.show(name === 'results');
    if (name === 'results') { B.results.now(true); this.wipe.jump(0).set(1, DUR.m, 'linear'); this.writeWipe(); } else B.results.exit({ to: 'none', d: DUR.xs });
    const m = this.menu;
    if (m) m.enter(name === 'pause' ? 0 : leftPanel ? DUR.s : DUR.m + 3 * STAGGER);   // pause: in with the dim (by 200 ms); results: last in the build
    if (leftPanel) this.fitPages(!was || was === 'results');
    this.setData();
  }
  // keys and the pad: up, down, left, right, confirm, back
  menuKey(dir) {
    const m = this.menu;
    if (!m) return false;
    if (this.busy) return true;   // a circuit is loading
    if (dir === 'back') {
      if (this.back()) return true;
      if (this.cur.menu === 'pause') { this.act('resume'); return true; }
      return false;
    }
    const used = m.key(dir);
    if (used) this.setData();
    return used;
  }

  // ------------------------------------------------------------------------------------------------ phases
  loading(p) {
    this.$.loadBar.style.width = (p * 100).toFixed(1) + '%';
    if (p >= 1 && this.b.load.on) this.b.load.exit({ to: 'none', d: DUR.m });
  }
  // the screen for a phase of the drive
  phase(ph, info = {}) {
    const B = this.b, prev = this.cur.phase;
    this.cur.phase = ph;
    // the race HUD arrives on the grid in one frame, 500 ms after the camera settles; it leaves on the line in one frame
    // (reference spec 4.5); the lamp housings come with it, the circuit's card fades in and out over the lights
    const race = ph === 'grid' || ph === 'race';
    if (ph === 'grid') { this.hudOn(false); this.hudOnT = DUR.settle + (info.settle || 0); this.lamp.forEach((v) => v.jump(0)); this.writeLamps(); this.cardT = this.hudOnT; }
    else if (ph === 'race') { if (!B.timing.on && this.hudOnT <= 0) this.hudOn(true); }
    else { this.hudOnT = 0; this.hudOn(false); }
    if (!race) B.lights.now(false);
    void prev;
    B.prompt.show(ph === 'attract');
    B.play.show(ph === 'playback');
    if (ph !== 'finish') B.center.exit();
    if (ph !== 'race') { B.wrong.exit(); this.toastQ.length = 0; for (const t of B.toast) t.exit(); }
    if (ph === 'title') this.openMenu('title');
    else if (ph === 'results') this.openMenu('results');
    else if (this.cur.menu && this.cur.menu !== 'pause') this.openMenu('');
    if (ph === 'playback') { this.$.pv.textContent = info.time ? fmt(info.time) : ''; this.$.ph.innerHTML = '<kbd>Esc</kbd> back to the results'; this.$.pk.textContent = info.lap !== undefined ? `Replay, lap ${info.lap + 1}` : 'Replay'; }
    this.setData();
  }
  // the four race groups (and the lamp housings on the grid) on or off in one frame
  hudOn(on) {
    const B = this.b;
    for (const k of ['lapc', 'timing', 'speed', 'tr']) B[k].now(on);
    if (on && this.cur.phase === 'grid') B.lights.now(true);
    if (!on) { B.chip.now(false); B.final.now(false); }
  }
  paused(p) {
    // the lap clock shares the bottom left with the pause menu: it leaves with the dim and comes back on resume
    if (p) { this.openMenu('pause'); this.b.timing.now(false); }
    else if (this.cur.menu === 'pause') { this.openMenu(this.cur.phase === 'title' ? 'title' : this.cur.phase === 'results' ? 'results' : ''); if ((this.cur.phase === 'race' || this.cur.phase === 'grid') && this.hudOnT <= 0) this.b.timing.now(true); }
  }
  muted() { /* the sound setting lives in the menu */ }
  setLaps(n) { this.laps = n; this.menus.title.setValue('laps', n); this.menus.settings.setValue('laps', n); if (this.cur.menu === 'title') this.panelText(); }
  setSetting(k, v) { this.settings[k] = v; this.menus.settings.setValue(k, k === 'volume' ? Math.round(v) : v); }

  // a new trial: sectors, best, toasts
  resetTrial() {
    this.secFill.forEach((v) => v.jump(0)); this.secTone.forEach((v) => v.jump(0));
    this.$.secs.forEach((s) => { s.querySelector('u').style.opacity = 0; s.querySelector('b').style.width = '0'; });
    this.roll.best.set(fmt(0), false); this.bestShown = 0; this.lastC.from(0);
    this.toastQ.length = 0; for (const t of this.b.toast) t.now(false);
    this.b.wrong.now(false); this.b.center.now(false); this.b.chip.now(false); this.b.final.now(false); this.b.card.now(false);
    this.chipT = this.finalT = this.centerT = 0;
    this.curSector = 0;
  }
  // a short dip to ink (a reset, a restart): in, hold, out
  dip(hold = 0.08) { const o = this.b.dip.o; this.b.dip.on = true; o.set(1, DUR.xs, 'out'); this.dipOut = DUR.xs + hold; }

  // ------------------------------------------------------------------------------------------------ events
  event(e) {
    const B = this.b;
    switch (e.kind) {
      case 'light': this.lamp[e.n - 1]?.set(1, DUR.lamp, 'lamp'); break;
      case 'go': this.lamp.forEach((v) => v.jump(0)); this.writeLamps(); this.lightsOut = 0.9; break;   // all out in one frame; no GO text
      case 'sector': {
        // a checkpoint: the sector bar takes its verdict; the delta chip shows in one frame under the lap clock (bone
        // when faster, the accent when slower), holds 1.2 s, fades out in 200 ms
        const k = e.sector, u = this.$.secs[k].querySelector('u');
        u.style.background = tone(e.verdict);
        this.secTone[k].jump(0).set(1, DUR.s, 'fade'); this.secFill[k].set(1, DUR.s, 'fade');
        if (k < 2) this.chip(`Sector ${k + 1}`, e.delta, e.verdict === 'best');
        break;
      }
      case 'lap': {
        this.chip(`Lap ${e.lap + 1}`, e.delta, e.best);
        // the finished lap moves to Last, counting up (600 ms); a personal best: the Best figure at full bone for 1.2 s
        this.lastC.set(e.time);
        if (!this.bestShown || e.time < this.bestShown) { this.bestShown = e.time; this.roll.best.set(fmt(e.time)); }
        if (e.best || e.first) this.bestFlash.jump(1).set(0, DUR.s, 'fade', DUR.hold);
        // the next lap's sectors empty from the left
        for (let i = 0; i < 3; i++) { this.secFill[i].set(0, DUR.s, 'fade', 0.4 + i * STAGGER); this.secTone[i].set(0, DUR.s, 'fade', 0.4 + i * STAGGER); }
        break;
      }
      case 'finalLap': B.final.now(false); B.final.enter({ from: 'none' }); this.finalT = DUR.label; break;
      case 'finish': {
        const s = e.summary, last = s.laps[s.laps.length - 1];
        this.$.ck.textContent = 'Finish'; this.$.cv.textContent = fmt(last.time); this.$.cd.textContent = s.laps.length > 1 ? `Total ${fmt(s.total)}` : '';
        B.center.enter({ from: 'none' }); this.centerT = DUR.hold;
        B.wrong.exit(); for (const t of B.toast) t.exit();
        break;
      }
      case 'results': this.results(e.summary); break;
      case 'wrongway': if (e.on) B.wrong.enter({ from: 'none', d: DUR.s }); else B.wrong.exit({ to: 'none', d: DUR.s }); break;
      case 'autopilot': this.toast({ k: e.on ? 'The test driver has the controls' : 'Your controls', hold: e.on ? 2.4 : DUR.hold }); break;
      case 'reset': this.dip(0.05); break;
      default: break;
    }
  }
  // the delta chip under the lap clock: in one frame, 1.2 s, out in 200 ms
  chip(label, delta, best) {
    const $ = this.$;
    $.chipk.textContent = label; $.chipv.textContent = fmtD(delta);
    $.chipv.style.color = delta < 0 || best ? ROLE.ahead : ROLE.behind;
    this.chipDelay = DUR.chipIn; this.chipT = 0;
  }

  toast(t) {
    if (t.after && this.toastT > 0) { this.toastQ.push(t); return; }
    const B = this.b, i = this.toastI ^ 1, el = this.$.toast[i];
    if (this.toastT > 0) B.toast[this.toastI].exit({ to: 'above' });
    const [k, v, d] = el.children;
    k.textContent = t.k || ''; k.classList.toggle('best', !!t.best);
    v.textContent = t.v || ''; v.hidden = !t.v;
    d.textContent = t.d || ''; d.hidden = !t.d; d.style.color = t.dt || '';
    B.toast[i].now(false);
    B.toast[i].enter({ from: 'below', d: DUR.m });
    this.toastI = i; this.toastT = t.hold ?? DUR.toast;
  }

  results(s) {
    const $ = this.$;
    $.rk.textContent = `Time trial, ${s.laps.length === 1 ? 'one lap' : s.laps.length === 3 ? 'three laps' : s.laps.length === 5 ? 'five laps' : s.laps.length + ' laps'}`;
    this.total.from(0).set(s.laps.length > 1 ? s.total : s.best, true, DUR.m + STAGGER);
    const dr = s.deltaRef;
    $.rsub.innerHTML = s.laps.length > 1 ? `Best lap <span class="dui-num" style="color:var(--dui-bone)">${fmt(s.best)}</span>, ${fmtD(dr)} to the reference` : `${fmtD(dr)} to the reference lap`;
    $.laps.innerHTML = s.laps.map((l) => `<li class="${l.best && s.laps.length > 1 ? 'best' : ''}"><span class="k">Lap ${l.lap + 1}${l.best && s.laps.length > 1 ? ', best' : ''}</span><span class="dui-num">${fmt(l.time)}</span></li>`).join('');
    $.rsec.innerHTML = s.bestSectors.map((t, k) => `<div><span class="k">Best sector ${k + 1}</span><span class="dui-num">${t ? t.toFixed(3) : '-'}</span></div>`).join('');
    // the build (reference: a 300 ms linear wipe, then the parts 90 ms apart, all in by 700 ms; the total counts 600 ms)
    this.rowBoxes?.forEach((b) => this.mo.remove(b));
    this.rowBoxes = [$.rk, $.total, $.rsub, $.laps, $.rsec].map((el, i) => { const b = this.mo.add(new Box(el, { o: 0 })); b.enter({ from: 'none', d: 0.08, delay: DUR.m + i * STAGGER * 0.9 }); return b; });
    this.menus.results.enabled('replay', !!s.replay);
  }

  // ------------------------------------------------------------------------------------------------ per frame
  setTrack(T) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < T.count; i++) { minX = Math.min(minX, T.x[i]); maxX = Math.max(maxX, T.x[i]); minY = Math.min(minY, -T.y[i]); maxY = Math.max(maxY, -T.y[i]); }
    const pad = 14, w = maxX - minX, h = maxY - minY;
    this.map = { minX, minY, pad };
    const P = (k) => `${(T.x[k] - minX + pad).toFixed(1)} ${(-T.y[k] - minY + pad).toFixed(1)}`;
    let d = ''; for (let i = 0; i <= T.count; i += 3) d += (i ? 'L' : 'M') + P(i % T.count);
    const cov = [1298, 1432].map((s) => Math.round(s / T.step));
    let dc = ''; for (let k = cov[0]; k <= cov[1]; k += 2) dc += (k === cov[0] ? 'M' : 'L') + P(k);
    const sx = T.x[0] - minX + pad, sy = -T.y[0] - minY + pad, tx = T.tx[0], ty = -T.ty[0];
    this.$.map.setAttribute('viewBox', `0 0 ${(w + 2 * pad).toFixed(0)} ${(h + 2 * pad).toFixed(0)}`);
    this.$.map.innerHTML = `<path class="cov" d="${dc}"/><path d="${d}"/><path class="ln" d="M${(sx - ty * 9).toFixed(1)} ${(sy + tx * 9).toFixed(1)}L${(sx + ty * 9).toFixed(1)} ${(sy - tx * 9).toFixed(1)}"/><circle class="gh" r="6" cx="-99" cy="-99" data-gh/><circle class="halo" r="15" cx="-99" cy="-99" data-halo/><circle class="me" r="7" cx="-99" cy="-99" data-me/>`;
    this.$.me = this.$.map.querySelector('[data-me]'); this.$.gh = this.$.map.querySelector('[data-gh]'); this.$.halo = this.$.map.querySelector('[data-halo]');
    this.T = T;
  }
  dot(els, s) {
    if (s === null || s === undefined) { for (const e of els) e.setAttribute('cx', -99); return; }
    const T = this.T, q = (((s * T.count) % T.count) + T.count) % T.count, i = Math.floor(q), j = (i + 1) % T.count, f = q - i;
    const x = (T.x[i] + (T.x[j] - T.x[i]) * f - this.map.minX + this.map.pad).toFixed(1), y = (-(T.y[i] + (T.y[j] - T.y[i]) * f) - this.map.minY + this.map.pad).toFixed(1);
    for (const e of els) { e.setAttribute('cx', x); e.setAttribute('cy', y); }
  }

  // s: { kmh, spool, burst, lap, laps, lapTime, delta, vs, sector, sectorP, progress, ghostProgress }
  update(s, dt = 1 / 60) {
    const $ = this.$, ph = this.cur.phase;
    // speed: follows the sim closely but never jitters
    this.speedV += (s.kmh - this.speedV) * (this.snapNext ? 1 : 1 - Math.exp(-dt * 16));   // (a frozen frame snaps)
    const sp = String(Math.max(0, Math.round(this.speedV)));
    if (sp !== this.spTxt) { this.spTxt = sp; $.speed.textContent = sp; }
    // the thrust line: the spool fills it (1 frame response), the afterburn lights its right end in the accent
    const sw = `${(Math.max(0, Math.min(1, s.spool ?? 0)) * 100).toFixed(1)}%`, bw = `${(Math.max(0, Math.min(1, s.burst ?? 0)) * 22).toFixed(1)}%`;
    if (sw !== this.swTxt) { this.swTxt = sw; $.thr.style.width = sw; }
    if (bw !== this.bwTxt) { this.bwTxt = bw; $.burst.style.width = bw; }
    // timing: the lap clock snaps at 1/100 s; finished times keep the thousandths
    const lapTxt = `${Math.min(s.lap || 1, s.laps || this.laps)}/${s.laps || this.laps}`;
    if (lapTxt !== this.lapTxt) { this.lapTxt = lapTxt; $.lap.textContent = lapTxt; }   // snaps
    const clock = ph === 'race' || ph === 'finish' ? fmt2(s.lapTime) : '0:00.00';
    if (clock !== this.clockTxt) { this.clockTxt = clock; $.clock.textContent = clock; }
    this.snapNext = false;
    // the sector being driven fills with its progress
    if (ph === 'race' && s.sector !== undefined) {
      const k = s.sector;
      if (this.secFill[k] && !this.secTone[k].busy && this.secTone[k].v === 0 && !this.secFill[k].busy) this.secFill[k].jump(Math.max(0, Math.min(1, s.sectorP)));
    }
    for (let k = 0; k < 3; k++) {
      $.secs[k].querySelector('b').style.width = `${(this.secFill[k].v * 100).toFixed(2)}%`;
      $.secs[k].querySelector('u').style.opacity = this.secTone[k].v.toFixed(3);
    }
    $.best.style.color = this.bestFlash.v > 0.001 ? `rgba(235,230,220,${(0.72 + 0.28 * this.bestFlash.v).toFixed(3)})` : '';   // a best: full bone
    this.dot([$.me, $.halo].filter(Boolean), s.progress);
    if ($.gh) this.dot([$.gh], s.ghostProgress);
  }

  // every frame (also while paused): motion, toast timers, the button's idle fade
  tick(dt) {
    this.mo.tick(dt);
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) { this.b.toast[this.toastI].exit({ to: 'above' }); const n = this.toastQ.shift(); if (n) this.toast({ ...n, after: false }); }
    }
    if (this.lightsOut > 0) { this.lightsOut -= dt; if (this.lightsOut <= 0) this.b.lights.exit({ to: 'none', d: DUR.s }); }
    // timers: HUD on after the grid settles, the circuit card, the chip, the final-lap label, the finish label
    if (this.hudOnT > 0) { this.hudOnT -= dt; if (this.hudOnT <= 0 && (this.cur.phase === 'grid' || this.cur.phase === 'race')) this.hudOn(true); }
    if (this.cardT > 0) { this.cardT -= dt; if (this.cardT <= 0) { this.b.card.enter({ from: 'none', d: DUR.s }); this.cardHold = DUR.label + DUR.s; } }
    if (this.cardHold > 0) { this.cardHold -= dt; if (this.cardHold <= 0) this.b.card.exit({ to: 'none', d: DUR.m }); }
    if (this.chipDelay > 0) { this.chipDelay -= dt; if (this.chipDelay <= 0) { this.b.chip.now(true); this.chipT = DUR.chip; } }
    if (this.chipT > 0) { this.chipT -= dt; if (this.chipT <= 0) this.b.chip.exit({ to: 'none', d: DUR.s }); }
    if (this.finalT > 0) { this.finalT -= dt; if (this.finalT <= 0) this.b.final.exit({ to: 'none', d: DUR.s }); }
    if (this.centerT > 0) { this.centerT -= dt; if (this.centerT <= 0) this.b.center.exit({ to: 'none', d: DUR.s }); }
    if (this.wipe.busy || this.wipeDirty) this.writeWipe();
    if (this.dipOut > 0) { this.dipOut -= dt; if (this.dipOut <= 0) this.b.dip.exit({ to: 'none', d: DUR.m }); }
    this.writeLamps();
    if (this.cur.page === 'controls') { const k = this.keysBox.el.offsetHeight + 12; if (k !== this.keysTop) { this.keysTop = k; this.placeKeysBack(); this.fitPages(); } }   // after the faces load
    if (this.pagesH.tick(dt) || this.pagesHDirty) { this.pagesHDirty = false; this.$.pages.style.height = this.pagesH.v.toFixed(1) + 'px'; }
    this.idleT += dt;
    const want = this.cur.menu ? 1 : this.idleT > 2.5 ? 0.3 : 1;
    if (this.b.btn.o.to !== want) this.b.btn.o.set(want, want < 1 ? DUR.l : DUR.s, want < 1 ? 'io' : 'out');
    // breathing prompts (attract, wrong way)
    const br = 0.775 + 0.225 * Math.cos((this.breath = (this.breath || 0) + dt) * Math.PI * 2 / DUR.breathe);
    if (this.b.prompt.on && !this.b.prompt.o.busy) this.$.prompt.style.opacity = M.reduced ? '1' : br.toFixed(3);
  }
  writeWipe() { const k = this.wipe.v; this.$.results.style.clipPath = k >= 1 ? '' : `inset(0 ${((1 - k) * 100).toFixed(2)}% 0 0)`; this.wipeDirty = k < 1; }
  writeLamps() { this.$.lamp.forEach((b, i) => { const v = this.lamp[i].v; b.style.opacity = v.toFixed(3); }); }

  setData() {
    const d = this.root.dataset;
    d.phase = this.cur.phase; d.menu = this.cur.menu ? (this.cur.page === 'main' ? this.cur.menu : this.cur.page) : '';
    const m = this.menu; d.focus = m ? (m.items[m.i]?.id ?? '') : '';
  }

  touchMode(on) { this.$.touch.classList.toggle('on', on); }
  resize(w, h) {
    const u = Math.min(w, h) / 100;
    const m = Math.round(Math.max(14, Math.min(64, u * 4.2)));
    this.root.style.setProperty('--drv-m', m + 'px');
    this.root.style.setProperty('--drv-u', u.toFixed(2) + 'px');   // sizes follow the drive's own box, not the page
    this.root.style.setProperty('--drv-w', (w / 100).toFixed(2) + 'px');
    this.root.style.setProperty('--drv-mx', Math.round(Math.max(14, w * 0.04)) + 'px');   // margins: 4 % W, 5 % H (reference spec)
    this.root.style.setProperty('--drv-my', Math.round(Math.max(14, h * 0.05)) + 'px');
    this.root.classList.toggle('drv-narrow', w < 760);
    for (const mn of Object.values(this.menus)) mn.relayout();
    if (this.cur.page === 'controls') this.placeKeysBack();
  }
  dispose() { this.root.removeEventListener('pointermove', this.onMove); this.el.remove(); if (this.ownCss && !document.querySelector('.drive-root .dui')) this.ownCss.remove(); }
}

function mixHex(a, b, k) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return `rgb(${A.map((x, i) => Math.round(x + (B[i] - x) * k)).join(',')})`;
}
void Value;
