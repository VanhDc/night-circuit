// Stage 2: the camera journey. One fixed picture behind the page (the stack); each section is a stretch of scroll in
// which the section's clip plays forward and back with the scroll, then the camera has landed and the section's words
// arrive. A still is always on screen first (the nearest key frame), the clip replaces it with the same frame.
//   hero: the wide still, then the words leave        part: move (the clip), then the landing (its last frame) and words
//   circuit: two clips, handed over on a shared frame by scroll position (J5a out of the hangar, J5b over the harbour
//   onto the grid behind the racer), then the race start, where the drive opens
// r12a: every exit is a function of the scroll, never a cut: at both ends of a move the camera holds (HOLD) while the
// landing's sharper resting still crossfades with the clip's frame and the landing's words sink out, then it moves.
// Clips: public/clips/<id>.av1.mp4 (or .h264.mp4 where AV1 does not decode smoothly), fetched as a Blob one section
// ahead, seeked to frame centres with one seek in flight; requestVideoFrameCallback says which frame is on screen.
// Switches: codec=av1|h264 gop=<n> (clips/g<n>/) damp=<s> seam=<zoom> (forces a lens seam on the first clip)
// Variant hand=cover: each section's first frame slides up over the last landing (a stack of screens) before its
// clip moves; the default (hand=camera) is one continuous camera, each clip starting on the last landing.
import Lenis from 'lenis';
import { Frames } from './decode.js';
import { bus } from '../bus.js';
import manifest from './clips.json';
import PATHS from './paths.json';
import { JOURNEY } from '../content.js';
import { ver } from '../media.js';

const FPS = manifest.fps;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const LEN = { hero: 0.3, part: 0.5, circuit: 1.6 };          // section lengths in screens (css/journey.css; r18: was 0.5, 2.25, 3.25)
// (r18: the thrusters keep a screen, half of it the landed stretch, where the spool, the dimming and the heat on the words
// run (src/light/blast.js times them in screens, not shares of the stretch))
const LEN_ID = { thrusters: 1.0 }, MOVE_ID = { thrusters: 0.5 };
const MOVE = { part: 0.62, circuit: 0.74 };                   // share of the section the camera moves in
const SEAM = 0.1;                                             // share of a clip's move given to a lens seam (into a narrower take only; r13a: 0.06, linear, before)
const HANDK = 0.06;                                           // share of J1's move the camera holds on the hero's still while the lamp hands over (r13a)
const HAND_SCR = 0.1;                                         // (r18) and that hold never shorter than this many screens, nor a seam
const SEAM_SCR = 0.1;                                         //       (a fade over less scroll steps between frames)
const REST_LAG = 2;                                           // (r18-fix) frames a take may be short of its end and still take its landing's resting still over it
const HOLD = 0.08;                                            // screens at each end of a move where the camera holds (r12a1: 0.06 crossed in a few frames of a wheel)
const SINK = 28;                                              // px the words sink by as they leave
let MIX0 = 4, MIX1 = 8;   // (owner 12-05: the circuit read blurry while scrolling: pairs moving 12 to 24 px mixed into a double image; was 12, 24; ?mix0=&mix1= to compare)                                    // px a frame pair may move and still be mixed whole / at all (r17 merge, Clip.mixOf)

export async function mount(ctx) {
  const { html, freeze, reduced, Q, report } = ctx;
  if (Q.get('mix0')) MIX0 = +Q.get('mix0'); if (Q.get('mix1')) MIX1 = +Q.get('mix1');
  html.classList.add('journey');
  const DAMP = Q.has('damp') ? +Q.get('damp') : 0;   // measured: Lenis alone already hides the wheel steps (scrub gate)
  const HAND = Q.get('hand') === 'cover' ? 'cover' : 'camera', COVER = 0.2;   // cover: share of the section the slide takes
  const GOP = Q.get('gop');
  const avif = await new Promise((r) => { const i = new Image(); i.onload = () => r(i.width > 0); i.onerror = () => r(false); i.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQ0MAAAAABNjb2xybmNseAACAAIAAYAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAACVtZGF0EgAKCBgANogQEAwgMg8f8D///8WfhwB8+ErK42A='; });
  // r11: a still that will not load (blocked, broken) is replaced by a reference to its clip and frame
  // ('clip:<id>:<frame>'), and the stack holds that clip on that frame: a landing then shows the clip's own last frame
  // rather than a hole. r12a: the stills ship as AVIF only; a browser without AVIF takes that path for every key still
  // (and has no resting stills). ?avif=0 acts as such a browser; ?stills=0 forces the clip references.
  const AVIF = avif && Q.get('avif') !== '0', NOSTILLS = Q.get('stills') === '0' || !AVIF;
  const STILL_CLIP = new Map(), FAILED = new Set();   // a still's clip reference; stills that would not load
  const still = (id) => {
    const [, cid, kk] = id.match(/^(.*)-(k\d+|rest)$/) ?? [];
    const c = cid && manifest.clips.find((x) => x.id === cid);
    const ref = c && kk !== 'rest' ? `clip:${cid}:${kk === `k${c.keys.length - 1}` ? c.frames - 1 : c.keys[+kk.slice(1)]}` : null;
    if (NOSTILLS && c) return ref;
    const src = ver(`stills/${id}.avif`);
    if (ref) STILL_CLIP.set(src, ref);
    return src;
  };
  // r13c: the takes are decoded ahead by WebCodecs (src/journey/decode.js) where it exists (?wc=0: the <video> scrub of
  // r12): AV1 where the GPU decodes it, H.264 otherwise
  const WC = Q.get('wc') !== '0' && 'VideoDecoder' in window && !freeze ? await (async () => {
    const hw = async (c) => { try { return (await VideoDecoder.isConfigSupported({ codec: c, codedWidth: 1920, codedHeight: 1080, hardwareAcceleration: 'prefer-hardware' })).supported; } catch { return false; } };
    if (Q.get('codec')) return Q.get('codec');
    if (await hw('av01.0.08M.08')) return 'av1';
    return 'h264';
  })() : null;
  const codec = WC ?? Q.get('codec') ?? (await (async () => {
    try {
      const r = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: 'video/mp4; codecs="av01.0.08M.08"', width: 1920, height: 1080, bitrate: 1500000, framerate: FPS } });
      if (r.supported && r.smooth) return 'av1';
    } catch {}
    return 'h264';
  })());

  // ---- the stack ------------------------------------------------------------------------------------------------------
  const stack = document.createElement('div'); stack.className = 'stack'; stack.setAttribute('aria-hidden', 'true');
  // two still layers: the next still is decoded in the hidden one and shown only when it is ready (never a blank frame)
  const imgs = [0, 1].map(() => { const i = new Image(); i.className = 'stack__still'; i.alt = ''; i.style.visibility = 'hidden'; return i; });
  let front = 0;
  const img = { get style() { return imgs[front].style; }, decode: () => imgs[front].decode() };
  const alt = new Image(); alt.className = 'stack__alt'; alt.alt = '';
  const cover = new Image(); cover.className = 'stack__cover'; cover.alt = '';
  // the landings' resting pictures (r09b1): a sharper still of each clip's last frame (stills/<clip>-rest, from the 4K
  // render), one element each (r12a: a landing's own stays decoded, so coming back to it is a crossfade by the scroll,
  // never a reload), in one layer over the clips
  const rests = document.createElement('div'); rests.className = 'stack__rests';
  stack.append(...imgs, alt, cover, rests);
  document.body.prepend(stack);
  ctx.stack = stack;

  // ---- clips ----------------------------------------------------------------------------------------------------------
  class Clip {
    // (a clip may ship in one codec only: clips.json 'codecs', which wins over the page's choice and over ?codec=)
    constructor(def) { Object.assign(this, def); this.codec = def.codecs?.includes(codec) || !def.codecs ? codec : def.codecs[0]; this.n = def.frames; this.state = 'idle'; this.video = null; this.shown = -1; this.target = 0; this.seeking = false; this.pending = null; this.firstShown = false; }
    get last() { return still(`${this.id}-k${this.keys.length - 1}`); }
    keyStill(f) { let j = 0; for (let i = 0; i < this.keys.length; i++) if (Math.abs(this.keys[i] - f) < Math.abs(this.keys[j] - f)) j = i; return still(`${this.id}-k${j}`); }
    keyFrame(f) { let j = 0; for (let i = 0; i < this.keys.length; i++) if (Math.abs(this.keys[i] - f) < Math.abs(this.keys[j] - f)) j = i; return j === this.keys.length - 1 ? this.n - 1 : this.keys[j]; }   // (the frame keyStill shows)
    load() {
      if (this.loading) return this.loading;
      this.state = 'loading';
      this.keys.forEach((k, j) => decode(still(`${this.id}-k${j}`)));
      const url = ver(`clips/${GOP ? `g${GOP}/` : ''}${this.id}.${this.codec}.mp4`);
      this.url = url;
      return (this.loading = fetch(url).then((r) => { if (!r.ok) throw new Error(`${url} ${r.status}`); return WC ? r.arrayBuffer() : r.blob(); }).then(async (b) => {
        const fr = WC ? await Frames.open(b, FPS) : null;
        if (fr) return this.useFrames(fr);
        return this.useVideo(b instanceof Blob ? b : new Blob([b], { type: 'video/mp4' }));
      }).catch((e) => { this.state = 'failed'; report(`journey: ${e.message || e}`); }));
    }
    // (decoded ahead: the clip is a canvas the decoded frames are drawn into, in the <video>'s place in the stack; if the
    // decoder fails it goes back to the <video> from the same bytes)
    useFrames(fr) {
      const cv = document.createElement('canvas'); cv.className = 'stack__clip'; cv.width = fr.w; cv.height = fr.h;
      // (a GPU-decoded frame is drawn on a GPU canvas; a frame the browser decoded itself, in memory, on a canvas in memory:
      // no readback from the GPU for every new frame where the page is composited in software, as in the capture browser)
      this.g2 = cv.getContext('2d', { alpha: false, willReadFrequently: !fr.hw }); this.dec = fr; this.dir = 1; this.drawn = -1;
      // (r13e: the race start's two takes run fastest under the scroll: a deeper look-ahead and cache for them)
      if (this.section === 'circuit') { fr.ahead = +(Q.get('ahead') ?? (fr.hw ? 8 : 4)); fr.cap = 48; }   // (deeper only on a GPU decoder: on the browser's own decoder a deeper queue measured more lag, J5b 5.6 frames against 3.6)
      fr.onFrame = (i) => { if (Math.abs(i - (this.x ?? this.target)) < 8) this.repaint(); };
      fr.onDead = () => {
        report(`journey: ${this.id} decoder: ${fr.error?.message ?? 'reset failed'}; back to the video`);
        const old = cv, was = old.classList.contains('on');
        this.dec = null; this.firstShown = false; this.state = 'loading';
        this.useVideo(new Blob([fr.m.u8], { type: 'video/mp4' })).then(() => { if (was) this.video.classList.add('on'); old.remove(); fr.close(); this.seek(this.target); });
      };
      stack.insertBefore(cv, alt);
      this.video = cv; this.state = 'ready';
      return this;
    }
    useVideo(b) {
      return new Promise((res, rej) => {
        const v = document.createElement('video');
        v.className = 'stack__clip'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disablePictureInPicture = true;
        v.addEventListener('seeked', () => {
          this.seeking = false;
          if (!('requestVideoFrameCallback' in v)) this.shown = Math.floor(v.currentTime * FPS);
          if (this.pending != null) { const t = this.pending; this.pending = null; this.seeking = true; v.currentTime = t; }
        });
        const onFrame = (now, meta) => { this.shown = Math.round(meta.mediaTime * FPS); this.firstShown = true; this.waiters?.splice(0).forEach((w) => w()); v.requestVideoFrameCallback(onFrame); };
        if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(onFrame);
        v.addEventListener('loadeddata', () => { this.state = 'ready'; res(this); }, { once: true });
        v.addEventListener('error', () => rej(new Error(`${this.url}: cannot decode`)), { once: true });
        v.src = URL.createObjectURL(b);
        stack.insertBefore(v, alt);
        this.video = v;
      });
    }
    // (decoded ahead) put frame a on the canvas, and frame b over it at weight w: between two frames of the take the
    // picture is their mix, so the camera moves on every display frame, not only on the take's 30 a second
    paint(a, b = null, w = 0) {
      const fa = this.dec.get(a); if (!fa) return;
      const key = b == null || w < 0.03 ? `${a}` : `${a}:${Math.round(w * 24)}`;
      if (key === this.drawn) return;
      const W = this.video.width, H = this.video.height;
      this.g2.globalAlpha = 1; this.g2.drawImage(fa, 0, 0, W, H);
      const fb = b != null && w >= 0.03 ? this.dec.get(b) : null;
      if (fb) { this.g2.globalAlpha = Math.round(w * 24) / 24; this.g2.drawImage(fb, 0, 0, W, H); this.g2.globalAlpha = 1; }
      this.drawn = key; this.shown = fb && w >= 0.5 ? b : a;
      if (this.shown === this.target) this.firstShown = true;
      this.waiters?.splice(0).forEach((w) => w());
    }
    // (decoded ahead) what the canvas should show for the position asked for (x: a frame, with its fraction)
    // r17 merge (fast moves read as a double exposure): two neighbouring frames
    // that lie far apart on screen are a double image when mixed. clips.json 'motion' is how far each frame pair moves
    // (px of the 1920 frame, the median tile's shift, tools/gamesite/clip-motion.py): up to MIX0 the mix is whole, from there
    // it narrows to a cut at the pair's halfway, and from MIX1 on the nearer frame is shown alone
    mixOf(a, w) {
      const m = this.motion?.[a];
      if (m == null || w <= 0) return w;
      const k = Math.min(1, Math.max(0, (MIX1 - m) / (MIX1 - MIX0)));
      if (k >= 1) return w;
      const h = 0.5 * k;
      return h <= 0 ? (w < 0.5 ? 0 : 1) : Math.min(1, Math.max(0, (w - (0.5 - h)) / (2 * h)));
    }
    repaint() {
      const x = this.x ?? this.target, f0 = Math.floor(x), f1 = Math.min(this.n - 1, f0 + 1), w = f1 === f0 ? 0 : this.mixOf(f0, x - f0);
      if (w > 0.97 && this.dec.get(f1)) return this.paint(f1);
      if (this.dec.get(f0) && (w < 0.03 || f1 === f0 || this.dec.get(f1))) return this.paint(f0, f1, f1 === f0 ? 0 : w);
      // (a fast scroll, or frames on their way: the decoded frames either side of the position, mixed; once the clip is on
      // screen, else the nearest decoded one behind it)
      const ab = this.dec.around(x);
      // (only direct neighbours are mixed, and only as far as their motion allows (mixOf): frames further apart are a
      // double image, so the nearer one is shown)
      if (ab && ab[1] != null && ab[1] - ab[0] > 1) { ab[0] = ab[2] < 0.5 ? ab[0] : ab[1]; ab[1] = null; ab[2] = 0; }
      if (ab && ab[1] != null) { ab[2] = this.mixOf(ab[0], ab[2]); if (ab[2] > 0.97) { ab[0] = ab[1]; ab[1] = null; ab[2] = 0; } }
      if (ab && (this.firstShown || ab[0] === f0)) return this.paint(ab[0], ab[1], ab[2]);
      const g = this.firstShown ? this.dec.best(this.target, this.dir) : null;
      if (g != null) this.paint(g);
    }
    seek(f, exact = null) {
      if (this.dec) {
        const x = Math.max(0, Math.min(this.n - 1, exact ?? f));
        f = Math.round(x);
        if (f !== this.target) this.dir = Math.sign(f - this.target);
        this.target = f; this.x = x;
        if (this.state !== 'ready') return;
        this.dec.want(f, this.dir);
        this.repaint();
        return;
      }
      this.target = f;
      if (this.state !== 'ready') return;
      const t = (f + 0.5) / FPS;
      if (Math.abs(this.video.currentTime - t) < 0.25 / FPS && !this.seeking) return;
      if (this.seeking) { this.pending = t; return; }
      this.seeking = true; this.video.currentTime = t;
    }
    // resolves once the frame on screen is the target (frozen captures)
    settle(f) {
      return new Promise((res) => {
        if (this.state !== 'ready') return res();
        const done = () => { if (this.shown === f && !this.seeking) res(); else (this.waiters ||= []).push(done); };
        this.seek(f); setTimeout(res, 4000); done();
      });
    }
  }
  const clips = manifest.clips.map((d) => new Clip(d));
  // r13a: J5b lands hard on the grid (its camera still covers 4.7, 4.0, 3.1, 2.0, 0.7 m in its last frames, close to
  // the racer): over the last (1 - k1) of its scroll the frames slow from the rate they had to (1 - r) of it at the
  // landing, so the camera settles onto the grid. The clip gets 1 / (k1 + (1 - k1)(1 - r/2)) more scroll than its frames,
  // so up to k1 it plays at the rate of the clip before it (J5a: the join is the same speed).
  const LAND_EASE = { J5b: [0.5, 0.9] };
  const easeLen = (c) => { const e = LAND_EASE[c.id]; return e ? 1 / (e[0] + (1 - e[0]) * (1 - e[1] / 2)) : 1; };
  // (r18-fix: a take rendered at more frames a second of camera time than the page's timebase (clips.json camFps: J5b's 420
  // frames are its 7 s move at 60) shares the move by its camera time, not its frames: the join with J5a keeps one speed)
  const camN = (c) => c.n * (FPS / (c.camFps || FPS));
  const easeK = (c, k) => {
    const e = LAND_EASE[c.id]; if (!e) return k;
    const [k1, r] = e, A = easeLen(c);
    if (k <= k1) return A * k;
    const t = (k - k1) / (1 - k1);
    return Math.min(1, A * k1 + A * (1 - k1) * (t - (r * t * t) / 2));
  };
  // r13a: a take whose lens is wider than the landing it leaves (J3 at 30 mm after the cockpit's 40, J4 at 26.7 after the
  // thrusters' 30) starts cropped to that landing exactly and lets the crop go as the camera travels: by the share of its
  // path covered at the frame on screen (paths.json, from the take's plan; zero speed at both ends, as the camera), so
  // the lens changes inside the camera's own motion. r12f opened the whole crop over the move's first steps while the
  // camera stood: the picture zoomed out by a quarter, then moved.
  const travel = (c, f) => { const u = PATHS[c.id], i = Math.max(0, Math.min(c.n - 1, Math.round(f))); if (u) return u[i] / 10000; const x = i / (c.n - 1); return x * x * (3 - 2 * x); };
  const lensCrop = (part, f) => (part.zoom < 1 ? Math.pow(1 / part.zoom, 1 - travel(part.clip, f)) : 1);

  // ---- sections -------------------------------------------------------------------------------------------------------
  const secs = [...document.querySelectorAll('main > .sec:not(.pass)')].map((el) => {
    const kind = el.id === 'hero' ? 'hero' : el.id === 'circuit' ? 'circuit' : 'part';
    const own = clips.filter((c) => c.section === el.id);
    // the clips share the move in proportion to their frames (the same scroll for every frame)
    // (r13a: a clip that eases into its landing is given that much more scroll, so its frames start at the same rate)
    const total = own.reduce((s, c) => s + camN(c) * easeLen(c), 0); let at = 0;
    const mv = MOVE_ID[el.id] ?? MOVE[kind] ?? 0;
    const parts = own.map((c) => { const a = at; at += (camN(c) * easeLen(c)) / total; return { clip: c, a: a * mv, b: at * mv }; });
    const content = JOURNEY.find((j) => j.id === el.id);
    return { el, id: el.id, kind, len: LEN_ID[el.id] ?? LEN[kind], parts, move: mv, landing: own.length ? own[own.length - 1].last : ver('stills/hero.webp'), lens: own[own.length - 1]?.lens ?? (kind === 'hero' ? 28 : null), content, top: 0, h: 1 };
  });
  secs.forEach((s, i) => { s.prev = secs[i - 1] ?? null; });
  // a lens seam: where a clip's lens differs from the landing it leaves (or forced for a test)
  secs.forEach((s, i) => s.parts.forEach((p, j) => {
    const prevLens = j ? s.parts[j - 1].clip.lens : secs[i - 1]?.lens;
    // (r13a: a take may start at another lens than it ends, lens0: J1 is shot at the hero's 28 mm and ends at N's 40)
    p.zoom = Q.has('seam') && i === 1 && j === 0 ? +Q.get('seam') : p.clip.lens && prevLens ? (p.clip.lens0 ?? p.clip.lens) / prevLens : 1;
    p.from = j ? s.parts[j - 1].clip.last : secs[i - 1]?.landing;
    p.hand = !j && secs[i - 1]?.kind === 'hero';   // out of the hero: the lamp's canvas hands over to the hero's still first
  }));
  // a later stage may change a landing's still (the light's hero opens on its dark frame)
  ctx.setLanding = (id, src) => { const s = secs.find((x) => x.id === id); if (s) s.landing = ver(src); };
  ctx.landingOf = (id) => secs.find((x) => x.id === id)?.landing ?? null;   // (r13b: the ground starts from the race start's picture)
  ctx.moveOf = (id) => secs.find((x) => x.id === id)?.move ?? null;   // where a section's camera has landed (share of it)
  ctx.landingOf = (id) => { const l = secs.find((x) => x.id === id)?.landing ?? null; return l?.startsWith('clip:') || FAILED.has(l) ? null : l; };   // the picture a section lands on (none without AVIF: the clip holds its last frame)
  let vh = innerHeight, end = 0;
  function measure() {
    vh = innerHeight;
    for (const s of secs) { const r = s.el.getBoundingClientRect(); s.top = r.top + scrollY; s.h = r.height; }
    // the last section's final screen is the pass coming up: its timeline ends one screen early, then the landing
    // scrolls away with the page
    const last = secs[secs.length - 1]; last.h -= vh; end = last.top + last.h;
  }
  measure(); addEventListener('resize', measure);

  // ---- scrolling: native, Lenis smooths the wheel only ----------------------------------------------------------------
  let lenis = null;
  if (!freeze && !reduced) lenis = new Lenis({ smoothWheel: true, syncTouch: false, wheelMultiplier: 0.85, lerp: 0.09 });
  ctx.lenis = lenis;

  // a link to a section (the bar's #circuit, a deep link) lands on that section's landing, with its words: the
  // browser's own jump would stop at the start of the move into it (and, on a cold load, before the sections stretch)
  const landY = (id) => {
    const s = secs.find((x) => x.id === id); if (!s) return null;
    return s.kind === 'hero' ? 0 : Math.round(s.top + Math.min((s.move + (1 - s.move) * 0.3) * s.h, s.h - 2));
  };
  // (r13c: a link on the page travels there through the journey, eased by Lenis, a little longer the further it goes;
  // a hash in the address on arrival and reduced motion still jump)
  const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const toLanding = (id, travel = false) => {
    measure(); const y = landY(id); if (y == null) return false;
    if (lenis && travel && !reduced) lenis.scrollTo(y, { duration: Math.min(3.2, 1.1 + Math.abs(y - scrollY) / 6000), easing: easeIO, force: true, lock: true });
    else if (lenis) lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y);
    return true;
  };
  addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const id = decodeURIComponent(a.getAttribute('href').slice(1));
    if (secs.some((x) => x.id === id) && toLanding(id, true)) { e.preventDefault(); history.replaceState(null, '', `#${id}`); }
  });
  addEventListener('hashchange', () => toLanding(decodeURIComponent(location.hash.slice(1))));
  // the keys scroll the journey: with the lamp's WebGL canvas in the stack, Chrome's own key scrolling stops (PageDown,
  // the arrows, Home and End did nothing), so the journey moves for them
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || html.classList.contains('driving')) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable], [data-drive-mount]')) return;
    const max = document.documentElement.scrollHeight - innerHeight, from = lenis ? lenis.targetScroll : scrollY;
    // Space pages down (Shift+Space up) except in the hero, where it holds the pointer's lamp (src/light/light.js)
    const space = e.key === ' ' && !ctx.lampHolds?.() && !e.target.closest?.('button, a') ? (e.shiftKey ? -1 : 1) : 0;
    const by = space ? space * innerHeight * 0.9 : { PageDown: innerHeight * 0.9, PageUp: -innerHeight * 0.9, ArrowDown: 80, ArrowUp: -80 }[e.key];
    let to = e.key === 'Home' ? 0 : e.key === 'End' ? max : by != null ? from + by : null;
    if (to == null) return;
    // (r10: a page step stops at a landing it would pass over: the circuit's landed stretch is shorter than a page, and
    // a keyboard visitor stepped over it, past its drive button)
    if (by != null && Math.abs(by) > 100) {
      const stops = secs.filter((x) => x.kind !== 'hero').map((x) => landY(x.id)).filter((v) => v != null);
      const hit = by > 0 ? stops.filter((v) => v > from + 2 && v < to).sort((a, b) => a - b)[0] : stops.filter((v) => v < from - 2 && v > to).sort((a, b) => b - a)[0];
      if (hit != null) to = hit;
    }
    e.preventDefault();
    const y = Math.max(0, Math.min(max, to));
    if (lenis) lenis.scrollTo(y, e.key === 'Home' || e.key === 'End' ? { immediate: true } : { duration: e.key.startsWith('Arrow') ? 0.25 : 0.7 }); else scrollTo(0, y);
  });
  const navType = performance.getEntriesByType?.('navigation')?.[0]?.type;
  if (location.hash && !freeze && !Q.has('at') && navType !== 'reload' && navType !== 'back_forward') toLanding(decodeURIComponent(location.hash.slice(1)));
  // a reload (or a return without the page cache) comes back where it was: the browser restored the scroll before the
  // sections stretch (a section early), so the journey keeps its place in its history entry
  try { history.scrollRestoration = 'manual'; } catch {}
  const keep = () => { try { history.replaceState({ ...(history.state ?? {}), y: Math.round(scrollY) }, ''); } catch {} };
  let keepT = 0;   // a save at pagehide alone did not survive a reload: also every 0.25 s while the page scrolls
  addEventListener('scroll', () => { if (!keepT) keepT = setTimeout(() => { keepT = 0; keep(); }, 250); }, { passive: true });
  addEventListener('pagehide', keep);
  const kept = (navType === 'reload' || navType === 'back_forward') && Number.isFinite(history.state?.y) ? history.state.y : null;
  if (kept != null && !freeze && !Q.has('at')) { measure(); if (lenis) lenis.scrollTo(kept, { immediate: true, force: true }); else scrollTo(0, kept); }

  // clips load once the visitor has moved (or the page has been idle 6.5 s), then a section and a half ahead and behind
  let armed = freeze;
  const arm = () => { armed = true; removeEventListener('scroll', arm); };
  addEventListener('scroll', arm, { passive: true }); setTimeout(arm, 6500);
  function preload(y) {
    if (!armed) return;
    for (const s of secs) if (s.parts.length && s.top - y < vh * 1.5 && s.top + s.h - y > -vh * 1.5) s.parts.forEach((p) => p.clip.load());
    // r13e: the next section's first take decoded ahead from its first frame once its section is less than a screen
    // away (at the landing before it), so it is in step when the scroll gets there
    for (const s of secs) {
      const c = s.parts[0]?.clip;
      if (c?.dec && !c.primed && c.state === 'ready' && s.top - y < vh && s.top - y > -vh * 0.25) { c.primed = true; c.dec.want(0, 1); }
    }
  }

  // ---- one frame: what the stack shows at a scroll position ---------------------------------------------------------
  let yc = scrollY, onSec = null, view = {}, unwant = new Set(), gradeW = -1;   // unwant: layers on their way out (see draw)
  // a still is swapped in only once it is decoded, so the screen never shows a frame without a picture
  const decoded = new Set(), decoding = new Map();
  const decode = (src) => {
    if (!src || src.startsWith('clip:')) return Promise.resolve();
    if (!decoding.has(src)) { const i = new Image(); i.src = src; decoding.set(src, i.decode().then(() => decoded.add(src)).catch(() => { decoded.add(src); FAILED.add(src); })); }
    return decoding.get(src);
  };
  // r11: a still that is a clip reference (no AVIF, or the still failed): the clip held on that frame
  const holdClip = (ref, zoom = 1) => {
    const [, id, f] = ref.split(':'); const c = clips.find((x) => x.id === id);
    view.still = ref;
    if (!c) return;
    c.load(); c.seek(+f);
    if (c.state === 'ready' && c.firstShown) {
      for (const o of clips) if (o !== c && o.video?.classList.contains('on')) unwant.add(o.video);
      c.video.classList.add('on'); c.video.style.transform = zoom !== 1 ? `scale(${zoom.toFixed(4)})` : ''; unwant.delete(c.video);
      for (const i of imgs) if (i.style.visibility !== 'hidden') unwant.add(i);
      view.video = true;
    }
  };
  const showStill = (src, zoom = 1) => {
    if (src && FAILED.has(src) && STILL_CLIP.has(src)) src = STILL_CLIP.get(src);
    if (!src) return;
    if (src.startsWith('clip:')) return holdClip(src, zoom);
    const f = imgs[front], b = imgs[1 - front];
    // (a still that will not load is not put up: it becomes its clip reference once its decode has failed)
    if (!decoded.has(src)) decode(src);
    if (f.dataset.src !== src) {
      if (!f.dataset.src) { f.dataset.src = src; f.src = src; }                       // the very first still
      else if (b.dataset.src === src && b.complete && b.naturalWidth) front = 1 - front;
      else if (b.dataset.src !== src) { b.dataset.src = src; b.src = src; b.decode?.().catch(() => {}); }
    }
    view.still = src;
    const cur = imgs[front];
    // the still asked for is not up yet: while a clip is on screen it stays (at a landing it shows the same last frame),
    // rather than the other buffer's older picture for a frame (the hero's dark frame flashed once at the first landing)
    if (cur.dataset.src !== src && clips.some((c) => c.video?.classList.contains('on'))) { view.video = true; return; }
    cur.style.transform = zoom !== 1 ? `scale(${zoom.toFixed(4)})` : '';
    cur.style.visibility = 'visible'; unwant.delete(cur);
    for (const i of imgs) if (i !== cur && i.style.visibility !== 'hidden') unwant.add(i);
    for (const c of clips) if (c.video?.classList.contains('on')) unwant.add(c.video);
  };
  let altKey = '';
  const showKey = (src) => {   // reduced motion: key stills swap with a short fade
    if (!src || src.startsWith('clip:') || FAILED.has(src)) return showStill(src);
    if (altKey === src) return; altKey = src;
    alt.classList.remove('on'); alt.onload = () => alt.classList.add('on'); alt.src = src;
    setTimeout(() => { showStill(src); }, 220);
  };
  // the landing's resting still: its opacity is a function of the scroll, 1 on the landing and crossfading with the clip's
  // own frame over the holds at the ends of the moves next to it. The first time a still has decoded while it is wanted
  // it comes up over 0.35 s (the same picture, sharper); the landings next to the camera load theirs ahead.
  const restEls = new Map();
  const restOf = (s) => { const c = s?.parts?.[s.parts.length - 1]?.clip; return c?.rest && !reduced ? still(`${c.id}-rest`) : null; };
  const restEl = (src) => {
    let r = restEls.get(src);
    if (!r) {
      const img = new Image(); img.className = 'stack__rest'; img.alt = ''; img.decoding = 'async'; img.style.visibility = 'hidden'; img.style.opacity = '0';
      r = { img, at: null, a: 0 }; restEls.set(src, r); rests.append(img);
      img.src = src; img.decode().then(() => { r.at = performance.now(); }).catch(() => {});
    }
    return r;
  };
  function restAt(s, op, near) {
    const src = op > 0 ? restOf(s) : null;
    if (armed) for (const n of near) { const ns = restOf(n); if (ns) restEl(ns); }   // (once the visitor has moved, as the clips)
    let shown = 0;
    for (const [k, r] of [...restEls, ...(src && !restEls.has(src) ? [[src, restEl(src)]] : [])]) {
      const a = k === src && r.at != null ? op * (freeze ? 1 : clamp((performance.now() - r.at) / 350)) : 0;
      if (k === src) shown = a;
      if (Math.abs(a - r.a) > 0.0005 || (a === 0) !== (r.a === 0)) { r.a = a; r.img.style.opacity = a.toFixed(4); r.img.style.visibility = a > 0 ? 'visible' : 'hidden'; }
    }
    view.rest = +shown.toFixed(3);
  }
  // the words: they arrive (on the clock, in reading order) once the camera has landed; they leave by the scroll, sinking
  // and fading over the hold next to the landing (out 0..1), and come back the same way if the scroll turns. The section's
  // scrim follows them. lift: the last landing's words scroll away with its picture.
  function words(s, want, out = 0, lift = 0) {
    if (!s) return;
    const el = s.el, on = el.classList.contains('is-on');
    if (want === 'in' && !on && out < 1) {
      el.classList.add('is-on'); s.onAt = freeze ? -1e9 : performance.now();
      if (freeze) el.classList.add('is-in'); else requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-in')));
    } else if ((!want || out >= 1) && on) {
      el.classList.remove('is-on', 'is-in'); s.wk = '';
      el.style.setProperty('--out', '1'); el.style.setProperty('--pic', '0'); el.style.removeProperty('--sink'); el.style.removeProperty('--lift');
      return;
    }
    if (!el.classList.contains('is-on')) return;
    const pic = (freeze || s.kind === 'hero' ? 1 : clamp((performance.now() - s.onAt) / 300)) * (1 - out);
    const key = `${out.toFixed(4)},${pic.toFixed(3)},${lift.toFixed(1)}`;
    if (s.wk === key) return;
    s.wk = key;
    el.style.setProperty('--out', out.toFixed(4));
    el.style.setProperty('--pic', pic.toFixed(3));
    el.style.setProperty('--sink', `${(reduced ? 0 : SINK * out * out * out).toFixed(2)}px`);   // (power3.in: slow, then gone; reduced motion: a fade only)
    el.style.setProperty('--lift', `${lift.toFixed(1)}px`);
  }
  // a layer that leaves is hidden one frame after the one that replaces it is shown, so no frame has neither (the
  // compositor can take a frame to put up a layer that has just become visible: one black frame at the lens seam)
  const hide = (el) => { if (el.classList.contains('stack__clip')) el.classList.remove('on'); else el.style.visibility = 'hidden'; };
  function draw(y) {
    const prev = unwant; unwant = new Set();
    drawFrame(y);
    for (const el of prev) if (unwant.has(el)) { hide(el); unwant.delete(el); }
    if (freeze) { for (const el of unwant) hide(el); unwant.clear(); }   // a frozen frame has no next frame
  }
  let fadeW = -1, floorW = -1, floorT = false;
  const smooth = (x) => x * x * (3 - 2 * x);
  function drawFrame(y) {
    const s = secs.find((x) => y < x.top + x.h) ?? secs[secs.length - 1];
    const p = clamp((y - s.top) / s.h);
    // past the journey: the landing scrolls away with the page
    const past = Math.max(0, y - end);
    stack.style.transform = past ? `translate3d(0, ${(-past).toFixed(1)}px, 0)` : '';
    // r13b: the landing's lower edge fades into the ground under it as it scrolls away (css/journey.css --fade: grows
    // with the scroll from 0, so nothing pops), the ground going on from its colour (src/light/ground.js)
    const fade = Math.min(past, vh * 0.16);
    if (fade !== fadeW) { fadeW = fade; stack.style.setProperty('--fade', `${fade.toFixed(1)}px`); stack.classList.toggle('leaving', fade > 0); }
    stack.style.visibility = past > vh ? 'hidden' : 'visible';
    view = { section: s.id, kind: s.kind, p: +p.toFixed(4), past, landed: s.kind === 'hero' || p >= s.move };
    ctx.view = view;
    // the hangar's grade (css/journey.css): full in the hangar, easing out over the circuit's move, so the circuit's
    // landing (and the drive's hand-over from it) is the render as it is
    const g = s.id === 'circuit' ? 1 - Math.min(1, Math.max(0, (p - 0.18) / 0.45)) : past ? 0 : 1;
    if (Math.abs(g - gradeW) > 0.004 || (g !== gradeW && (g === 0 || g === 1))) { gradeW = g; html.style.setProperty('--grade', g.toFixed(3)); }
    // r17 merge: the lit hall's floor (the damp concrete reads bright beige and busy once the lights are on) graded down in
    // the stack (css/journey.css .stack::before): full through the hero, let go over J1's move as the floor leaves the
    // frame, so the hero's seam into J1 carries the same grade on both sides and the nose lands on the render as it is
    // (the thrusters' landing T the same: in over the move from the cockpit, held through the landing, out over the move to
    // the pads; its own shape, .stack.fl-t, kept round the pods; src/light/blast.js draws it into its plate)
    let fl = 0, flT = false;
    if (s.kind === 'hero') fl = 1;
    else if (s.prev?.kind === 'hero' && !past) fl = 1 - smooth(clamp(p / (s.move * 0.85)));
    else if (s.id === 'thrusters') { flT = true; fl = smooth(clamp((p - s.move * 0.15) / (s.move * 0.85))); }
    else if (s.prev?.id === 'thrusters' && !past) { flT = true; fl = 1 - smooth(clamp(p / (s.move * 0.85))); }
    if (fl !== floorW) { floorW = fl; stack.style.setProperty('--floor', fl.toFixed(3)); }
    if (flT !== floorT) { floorT = flT; stack.classList.toggle('fl-t', flT); }
    ctx.floor = { k: fl, t: flT };
    // the holds (a share of this section): at the start of a move that leaves a landing, and at its end, the camera stands
    // still while the landing's resting still and its words go (or come back)
    const h = s.kind === 'hero' ? (HOLD * vh) / s.h : Math.min((HOLD * vh) / s.h, s.move / 4);
    const prev = s.prev?.kind === 'hero' ? null : s.prev;
    let wS = null, wWant = false, wOut = 0, rS = null, rOp = 0;
    if (s.kind === 'hero') { wS = s; wWant = 'in'; wOut = clamp(p / h); }
    else if (p >= s.move) { wS = s; wWant = p >= s.move + 0.01 ? 'in' : 'keep'; rS = s; rOp = 1; }
    else if (p >= s.move - h) { wS = s; wWant = 'keep'; wOut = clamp((s.move - p) / h); rS = s; rOp = 1 - wOut; }
    else if (prev && p < h) { wS = prev; wWant = 'keep'; wOut = clamp(p / h); rS = prev; rOp = 1 - wOut; }
    if (past > vh) wWant = false;
    for (const x of secs) if (x !== wS) words(x, false);
    words(wS, wWant, wOut, s === secs[secs.length - 1] ? past : 0);
    view.words = wS && wS.el.classList.contains('is-on') ? { id: wS.id, out: +wOut.toFixed(3) } : null;
    view.landing = rS ? { id: rS.id, op: +rOp.toFixed(4) } : null;   // (the landing in view and how much: its light events follow it)
    // (r18-fix: arriving, the resting still is the take's last frame, sharper, faded in by the scroll as before. A guard:
    // at a visitor's wheel the take can still be 5 to 20 frames short of its end as the hold begins (20 to 31 of 255 from
    // the last frame: a dissolve); the still then waits for it (the picture it then comes up over is that frame's own). Two
    // frames short is the decoder's usual arrival (2.4 to 3.8 of 255, compression noise) and does not hold it)
    view.restGate = null;
    if (rS === s && p < s.move && rOp > 0 && !freeze) {
      const c = s.parts[s.parts.length - 1].clip;
      const there = !c.video?.classList.contains('on') || c.shown >= c.n - 1 - REST_LAG;
      view.restGate = there ? 1 : 0;
      if (!there) rOp = 0;
    }
    restAt(rS, rOp, [s, s.prev, secs[secs.indexOf(s) + 1]]);
    if (s.kind === 'hero') { showStill(s.landing); return; }
    if (p >= s.move) { showStill(s.landing); return; }
    // the camera's move between the holds (from the hero there is no hold: its words and lamp leave in the hero itself)
    const h0 = prev ? h : 0;
    const km = clamp((p - h0) / (s.move - h0 - h));
    if (p < h0) view.hold = 'start'; else if (p > s.move - h) view.hold = 'end';
    // the cover variant: the section's first frame slides up over the landing it leaves, then its clip moves
    let pm = km * s.move;
    if (HAND === 'cover') {
      const prev = secs[secs.indexOf(s) - 1];
      if (km * s.move < COVER) {
        showStill(prev.landing);
        const first = s.parts[0].clip;
        const src = first.keyStill(0); if (src && !src.startsWith('clip:') && cover.dataset.src !== src) { cover.dataset.src = src; cover.src = src; }
        cover.style.transform = `translate3d(0, ${((1 - (km * s.move) / COVER) * 100).toFixed(3)}%, 0)`; cover.style.visibility = 'visible';
        view.cover = +((km * s.move) / COVER).toFixed(3);
        return;
      }
      pm = s.move * clamp((km * s.move - COVER) / (s.move - COVER));
    }
    cover.style.visibility = 'hidden';
    const part = s.parts.find((q) => pm < q.b) ?? s.parts[s.parts.length - 1];
    let k = clamp((pm - part.a) / (part.b - part.a));
    const c = part.clip;
    // a lens seam into a narrower take (the hero's wide still into J1): the still is cropped by the lenses' ratio while
    // the camera stands still, then the take moves. r13a: the push eases out of the rest and into the take's own start
    // (both at zero speed; r12f's went at full speed from the first step and stopped dead)
    // (r13a: with J1 at the hero's lens there is no push: the camera holds on the hero's still over HANDK while the lamp's
    // canvas hands over to it, then J1 moves from that same frame)
    // (r18: as shares of the take's move, with a floor in screens: the take's move is (b - a) of the section's height)
    const movePx = Math.max(1, (part.b - part.a) * s.h);
    const sk = part.zoom > 1 ? Math.min(0.5, Math.max(SEAM, (SEAM_SCR * vh) / movePx)) : part.hand ? Math.min(0.5, Math.max(HANDK, (HAND_SCR * vh) / movePx)) : 0;
    if (sk && k < sk) {
      const e = k / sk;
      const z = part.zoom > 1 ? Math.pow(part.zoom, e * e * (3 - 2 * e)) : 1;
      showStill(part.from, z); Object.assign(view, { seam: +e.toFixed(3), seamZoom: +z.toFixed(4), seamFrom: secs[secs.indexOf(s) - 1]?.id ?? null });
      if (part.hand) view.hold = 'start';
      return;
    } else if (sk) k = (k - sk) / (1 - sk);
    // a wider take (J3 after the cockpit, J4 after the thrusters): no seam of its own; its frames are cropped to the lens
    // they leave and the crop goes as the camera travels (lensCrop)
    const fx = easeK(c, k) * (c.n - 1), f = Math.round(fx);
    Object.assign(view, { clip: c.id, target: f, fx: +fx.toFixed(3), shown: c.shown, state: c.state });
    if (reduced) { showKey(c.keyStill(f)); return; }
    c.load();
    c.seek(f, reduced ? null : fx);
    for (const o of clips) if (o !== c && o.dec) o.dec.trim(o.primed && !o.firstShown ? 15 : 3);   // (decoded ahead: only the clip on screen keeps a cache, and the next one its first frames)
    if (c.state === 'ready' && c.firstShown) {
      for (const o of clips) if (o !== c && o.video?.classList.contains('on')) unwant.add(o.video);
      // (the crop of the frame on screen, not of the one asked for: while a seek is in flight the two differ)
      const z = lensCrop(part, c.shown >= 0 ? c.shown : f);
      c.video.classList.add('on'); c.video.style.transform = z !== 1 ? `scale(${z.toFixed(5)})` : ''; unwant.delete(c.video);
      for (const i of imgs) if (i.style.visibility !== 'hidden') unwant.add(i);
      view.video = true; view.lens = +z.toFixed(5);
    } else { const z = lensCrop(part, c.keyFrame(f)); showStill(c.keyStill(f), z); view.lens = +z.toFixed(5); }
  }

  // r13c: the one smoothed scroll (Lenis's, read once a frame here, before every other module) on the bus for every
  // section: 'scroll' {y, v, vh} (px and px/s) and 'section' {id, p, e} for each section on or near the screen, p its
  // pinned progress (0 as its top reaches the screen's top, 1 as its bottom reaches the screen's bottom) and e its pass
  // across the screen (0 with its top at the screen's bottom, 1 with its bottom at the screen's top). ctx.scroll too.
  let busEls = [], busKey = '', busY = null;
  const busMeasure = () => { busEls = [...document.querySelectorAll('main > [data-section], body > footer[data-section]')].map((el) => { const r = el.getBoundingClientRect(); return { el, id: el.id || el.dataset.section, top: r.top + scrollY, h: r.height }; }); busKey = ''; };
  new ResizeObserver(busMeasure).observe(document.body); addEventListener('resize', busMeasure);
  function busFrame(y, dt) {
    const v = busY == null || dt <= 0 ? 0 : (y - busY) / dt; busY = y;
    ctx.scroll = { y, v, vh };
    const key = `${y.toFixed(1)},${vh}`; if (key === busKey) return; busKey = key;
    bus.emit('scroll', ctx.scroll);
    for (const b of busEls) {
      if (b.top > y + vh * 2 || b.top + b.h < y - vh) continue;
      bus.emit('section', { id: b.id, p: clamp((y - b.top) / Math.max(1, b.h - vh)), e: clamp((y + vh - b.top) / (b.h + vh)), el: b.el });
    }
  }

  return {
    backend: 'video',
    yAt(id, k) { const s = secs.find((x) => x.id === id); return s ? Math.round(s.top + Math.min(clamp(k) * s.h, s.h - 2)) : null; },
    frame(dt, now) {
      const l0 = window.__prof ? performance.now() : 0;
      lenis?.raf(now * 1000);
      if (window.__prof && performance.now() - l0 > 20) window.__prof.push({ at: Math.round(now * 1000), y: Math.round(scrollY), ms: `lenis ${(performance.now() - l0).toFixed(1)}` });
      const y = scrollY;
      yc = DAMP > 0 && dt > 0 ? y + (yc - y) * Math.exp(-dt / DAMP) : y;
      if (Math.abs(yc - y) < 0.5) yc = y;
      busFrame(y, dt);
      if (window.__prof) { const a = performance.now(); preload(y); const b = performance.now(); draw(yc); const c = performance.now(); if (c - a > 20) window.__prof.push({ at: Math.round(now * 1000), y: Math.round(y), ms: `preload ${(b - a).toFixed(1)}, draw ${(c - b).toFixed(1)}, ${JSON.stringify(view).slice(0, 120)}` }); }
      else { preload(y); draw(yc); }
    },
    async set() {
      measure();
      yc = scrollY;
      const s = secs.find((x) => yc < x.top + x.h);
      if (s) for (const p of s.parts) await p.clip.load();
      draw(yc);
      const c = view.clip && clips.find((x) => x.id === view.clip);
      if (c && !reduced) { await c.settle(view.target); draw(yc); }
      // a frozen capture waits for the still it asked for (or, for a clip reference, the clip on its frame)
      if (view.still?.startsWith('clip:')) { const [, id, f] = view.still.split(':'); const hc = clips.find((x) => x.id === id); if (hc) { await hc.load(); await hc.settle(+f); draw(yc); } }
      else for (let i = 0; i < 40 && imgs[front].dataset.src !== view.still; i++) { await new Promise((r) => setTimeout(r, 50)); draw(yc); }
      await imgs[front].decode?.().catch(() => {});
      for (const r of restEls.values()) { await r.img.decode().catch(() => {}); if (r.at == null) r.at = 0; }
      draw(yc);
    },
    state: () => ({ journey: { ...view, codec, wc: !!WC, gop: GOP ? +GOP : manifest.gop, damp: DAMP, hand: HAND, set: manifest.set } }),
  };
}
