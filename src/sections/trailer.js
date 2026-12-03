// The trailer (r18): a full-width frame that plays a cut of the game's own footage behind one play control.
// Today the cut is an edit list over the journey's takes (TRAILER.cut in src/content.js): two <video> elements take turns
// so each cut is hard (the next shot is loaded and seeked on the hidden one while the current one plays), title cards
// dip to black, the end card holds the name, the date and the platforms. With TRAILER.src set, one encoded file plays
// instead and the edit list is ignored. r19: the encoded trailer plays by itself, muted, while half of it is on screen
// (as a game's site does) and loops through its end card; the play control, Sound, or Watch trailer in the hero (the page
// travels here, then it plays with its sound) hand it to the visitor. It pauses when the section leaves the screen.
// Capture contract: __tpl.set({ trailer: <seconds into the cut> }) shows that moment paused; state().trailer.
import { TRAILER, GAME } from '../content.js';
import { FIG } from '../figures.js';
import { ver } from '../media.js';
import manifest from '../journey/clips.json';

const T = TRAILER;
const EPS = 1 / 60;

export async function trailerSection(ctx) {
  const root = document.getElementById('trailer'); if (!root) return {};
  const freeze = ctx.freeze;
  const frame = root.querySelector('[data-tr]'), vids = [...root.querySelectorAll('.tr__v')];
  const card = root.querySelector('[data-tr-card]'), cardA = card.querySelector('.tr__card-a'), cardB = card.querySelector('.tr__card-b');
  const end = root.querySelector('[data-tr-end]'), btn = root.querySelector('[data-tr-play]'), fill = root.querySelector('[data-tr-fill]');
  const len = root.querySelector('[data-tr-len]');
  // the takes: AV1 where this browser decodes it smoothly and efficiently, H.264 otherwise (and where a take has no AV1)
  const av1 = await (async () => {
    try {
      const r = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: 'video/mp4; codecs="av01.0.08M.08"', width: 1920, height: 1080, bitrate: 8e6, framerate: 30 } });
      return r.supported && r.smooth && r.powerEfficient;
    } catch { return false; }
  })();
  // (r18-fix: an encoded trailer, TRAILER.src: one file, or { av1, h264 } chosen as the takes are; under public/trailer/,
  // which the media hashes cover, so a new encode is a new address)
  const SRC = !T.src ? null : ver(typeof T.src === 'string' ? T.src : (av1 && T.src.av1 ? T.src.av1 : T.src.h264));
  const sound = root.querySelector('[data-tr-sound]');
  const url = (id) => { const c = manifest.clips.find((x) => x.id === id); const codec = av1 && c?.av1 && !(c.codecs && !c.codecs.includes('av1')) ? 'av1' : 'h264'; return ver(`clips/${id}.${codec}.mp4`); };
  const words = (w) => (FIG[w] ?? w);

  // the shots with their place on the cut's clock
  let t0 = 0;
  const shots = (SRC ? [] : T.cut).map((s) => { const dur = s.clip ? (s.out - s.in) / (s.rate || 1) : s.dur; const o = { ...s, dur, at: t0 }; t0 += dur; return o; });
  let total = t0;
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

  // ---- loading a shot onto a video: its take, its rate, seeked to its first frame
  const load = (v, shot, at = 0) => new Promise((res) => {
    const src = url(shot.clip);
    const go = () => { v.playbackRate = shot.rate || 1; const t = shot.in + at * (shot.rate || 1); if (Math.abs(v.currentTime - t) < 0.01 && v.readyState >= 2) return res(); v.addEventListener('seeked', () => res(), { once: true }); v.currentTime = t; };
    if (v.dataset.src !== src) { v.dataset.src = src; v.src = src; v.preload = 'auto'; v.addEventListener('loadeddata', go, { once: true }); v.load(); } else if (v.readyState >= 1) go(); else v.addEventListener('loadeddata', go, { once: true });
    setTimeout(res, 4000);   // (never hang on one shot)
  });

  // ---- what is on screen
  let state = 'idle', i = -1, front = 0, cardT = 0, wantPlay = false, prepped = -1, busy = false;
  // (r19: the encoded trailer plays by itself, muted, while it is on screen, and loops through its end card; once the
  // visitor takes it in hand (play, pause, sound, Watch trailer) it is theirs: no more autoplay, it stops on the end card)
  let user = false, auto = false, onScreen = false, loopT = null;
  const show = (what) => {
    vids.forEach((v, k) => v.classList.toggle('on', what === 'video' && k === front));
    card.classList.toggle('on', what === 'card'); end.classList.toggle('on', what === 'end');
    const buy = end.querySelector('.tr__buy'); if (buy) buy.tabIndex = what === 'end' ? 0 : -1;
    frame.classList.toggle('playing', state === 'playing'); frame.classList.toggle('started', state !== 'idle');
  };
  const setBtn = () => {
    const k = state === 'playing' ? 'pause' : state === 'done' ? 'again' : 'play';
    btn.setAttribute('aria-label', btn.dataset[k]); btn.dataset.state = k;
  };
  const elapsed = () => {
    if (SRC) return vids[0].currentTime || 0;
    const s = shots[i]; if (!s) return state === 'done' ? total : 0;
    if (s.clip) return s.at + Math.max(0, (vids[front].currentTime - s.in) / (s.rate || 1));
    return s.at + cardT;
  };
  const progress = () => { fill.style.transform = `scaleX(${Math.min(1, elapsed() / Math.max(1e-3, total)).toFixed(4)})`; };

  async function prepNext(n) {
    const s = shots[n]; if (!s?.clip || prepped === n) return;
    prepped = n; await load(vids[1 - front], s);
  }
  async function enter(n, at = 0) {
    busy = true;
    try { await enterNow(n, at); } finally { busy = false; }
  }
  async function enterNow(n, at) {
    i = n; cardT = at;
    const s = shots[n];
    if (!s) { state = 'done'; setBtn(); show('end'); progress(); return; }
    if (s.clip) {
      if (prepped === n) front = 1 - front; else await load(vids[front], s, at);
      prepped = -1;
      const v = vids[front];
      show('video');
      if (state === 'playing') { try { await v.play(); } catch { /* (a refused play leaves the frame shown) */ } }
      vids[1 - front].pause();
      prepNext(n + 1);
    } else if (s.end) {
      show('end');
      prepNext(n + 1);
    } else {
      cardA.textContent = words(s.card[0]); cardB.textContent = words(s.card[1] ?? '');
      show('card');
      prepNext(n + 1);
    }
  }
  // the encoded trailer plays with its sound (the game's own); a browser that refuses sound outside the click (a play
  // after the page's travel from the hero) plays it muted, and the sound control turns it on
  const setSound = () => { if (!sound) return; sound.hidden = !SRC; sound.dataset.on = vids[0].muted ? '0' : '1'; sound.textContent = vids[0].muted ? T.soundOff : T.soundOn; sound.setAttribute('aria-pressed', vids[0].muted ? 'false' : 'true'); };
  async function play() {
    if (SRC) {
      if (state === 'done') vids[0].currentTime = 0;
      state = 'playing'; setBtn(); show('video'); vids[0].muted = false;
      try { await vids[0].play(); } catch { vids[0].muted = true; try { await vids[0].play(); } catch {} }
      setSound(); return;
    }
    if (state === 'done') { state = 'playing'; setBtn(); prepped = -1; await enter(0); return; }
    const was = state; state = 'playing'; setBtn();
    if (was === 'idle' || i < 0) { await enter(0); return; }
    const s = shots[i]; if (s?.clip) { show('video'); try { await vids[front].play(); } catch {} } else show(s?.end ? 'end' : 'card');
  }
  function pause() { if (state !== 'playing') return; state = 'paused'; setBtn(); vids.forEach((v) => v.pause()); show(shots[i]?.clip || SRC ? 'video' : shots[i]?.end ? 'end' : 'card'); }

  // ---- the poster: the poster still, or the take's frame at posterShot (the take is fetched only as the section nears)
  let near = false;
  const poster = async () => {
    if (SRC) { vids[0].src = SRC; vids[0].preload = 'metadata'; if (T.poster) vids[0].poster = ver(T.poster); setSound(); vids[0].addEventListener('loadedmetadata', () => { total = vids[0].duration || 0; len.textContent = mmss(total); }, { once: true }); show('video'); return; }
    const p = T.posterShot; await load(vids[front], { clip: p.clip, in: p.at, out: p.at + 1, rate: 1 }); if (state === 'idle') show('video');
  };
  len.textContent = SRC ? '' : mmss(total);
  btn.hidden = false; setBtn();
  btn.addEventListener('click', () => { user = true; auto = false; state === 'playing' ? pause() : play(); });
  frame.addEventListener('click', (e) => { if (e.target === frame || e.target.classList.contains('tr__v')) { user = true; auto = false; state === 'playing' ? pause() : play(); } });
  // (r18-fix: at its end the page's own end card stands over the film's last frame, the same picture, with Pre-order live)
  if (SRC) vids[0].addEventListener('ended', () => {
    state = 'done'; setBtn(); show('end');
    if (auto && !user) { clearTimeout(loopT); loopT = setTimeout(() => { if (auto && !user && onScreen) autoplay(true); }, 3000); }   // (the end card a beat, then again)
  });
  const autoplay = (fromStart = false) => {
    if (!SRC || user || freeze || ctx.reduced) return;
    if (!near) { near = true; poster(); }
    auto = true; const v = vids[0]; v.muted = true;
    if (fromStart || state === 'done') v.currentTime = 0;
    state = 'playing'; setBtn(); show('video'); setSound();
    v.play().catch(() => { state = 'paused'; setBtn(); });
  };
  sound?.addEventListener('click', (e) => { e.stopPropagation(); user = true; auto = false; vids[0].muted = !vids[0].muted; setSound(); });

  // Watch trailer: travel here (eased by the page's smooth scroll where it runs), then play
  addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-trailer-open]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); wantPlay = true; user = true; auto = false;
    const y = root.getBoundingClientRect().top + scrollY;
    if (ctx.lenis && !ctx.reduced) ctx.lenis.scrollTo(y, { duration: Math.min(3.2, 1.1 + Math.abs(y - scrollY) / 6000), force: true, lock: true, onComplete: () => { if (wantPlay) { wantPlay = false; play(); } } });
    else { scrollTo(0, y); wantPlay = false; play(); }
    history.replaceState(null, '', '#trailer');
  });
  // on screen: load the poster; off screen: pause
  new IntersectionObserver((es) => {
    for (const e of es) {
      if (e.isIntersecting && !near) { near = true; poster(); }
      if (!e.isIntersecting && state === 'playing') pause();
    }
  }, { rootMargin: '60% 0px' }).observe(root);
  new IntersectionObserver((es) => { for (const e of es) if (!e.isIntersecting && state === 'playing') pause(); }, { threshold: 0.25 }).observe(root);
  // (half of it on screen: it plays by itself, muted, unless the visitor has taken it in hand)
  new IntersectionObserver((es) => { for (const e of es) { onScreen = e.isIntersecting; if (onScreen && !user && state !== 'playing') autoplay(); } }, { threshold: 0.5 }).observe(root);

  // the cut's clock: a video shot ends at its out point, a card or the end card after its time
  function frameTick(dt) {
    if (SRC) { if (state === 'playing') progress(); return; }
    if (state !== 'playing' || busy) return;
    const s = shots[i]; if (!s) return;
    if (s.clip) { const v = vids[front]; if (v.currentTime >= s.out - EPS || v.ended) enter(i + 1); }
    else { cardT += dt; if (cardT >= s.dur) enter(i + 1); }
    progress();
  }
  return {
    name: 'trailer',
    frame: frameTick,
    // (captures: a moment of the cut, paused)
    async set(o) {
      if (o.trailer == null || SRC) return;
      const t = Math.max(0, Math.min(total - 0.01, +o.trailer));
      const n = shots.findIndex((s) => t >= s.at && t < s.at + s.dur);
      state = 'paused'; setBtn(); prepped = -1;
      await enter(n, shots[n].clip ? t - shots[n].at : t - shots[n].at);
      vids.forEach((v) => v.pause()); show(shots[n].clip ? 'video' : shots[n].end ? 'end' : 'card'); progress();
      await new Promise((r) => setTimeout(r, 120));
    },
    state: () => ({ trailer: { state, shot: i, t: +elapsed().toFixed(2), total: +total.toFixed(2), codec: av1 ? 'av1' : 'h264', src: !!SRC } }),
  };
}
