// The fixed bar (r12d): the section the visitor is in is marked among the bar's links (aria-current), and Wishlist adds
// the game to a wishlist kept on this device only: one mark in this browser's local storage, nothing sent anywhere. A
// browser that cannot keep it (storage blocked) never shows the button, so the bar never says something it cannot do.
// After a press the button reads "On your wishlist" ("Wishlisted" on a narrow screen) and a note beside it in the bar
// (under the bar where there is no room) says where it is kept, for 2.6 s;
// a second press takes it off. To wire a real store's wishlist, replace save() (and the note) here and say so in the
// README; nothing else changes.
import { NAV } from './content.js';

const KEY = 'nightcircuit.wishlist';
export async function mount(ctx) {
  const btn = document.querySelector('[data-wish]'), note = document.querySelector('[data-wish-note]');
  const links = [...document.querySelectorAll('.nav__links a')];
  let can = false, on = false;
  try { const t = `${KEY}.t`; localStorage.setItem(t, '1'); localStorage.removeItem(t); can = true; on = localStorage.getItem(KEY) === '1'; } catch {}
  // keep the choice (here: on this device); returns what is kept
  const save = (want) => { try { if (want) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); return want; } catch { return false; } };
  const narrow = matchMedia('(max-width: 480px)');
  const show = () => { btn.textContent = on ? (narrow.matches ? NAV.wishedShort : NAV.wished) : NAV.wish; btn.setAttribute('aria-pressed', String(on)); };
  narrow.addEventListener?.('change', () => btn && can && show());
  let noteT = 0;
  if (btn && can) {
    btn.hidden = false; show();
    btn.addEventListener('click', () => {
      on = save(!on);
      show();
      clearTimeout(noteT);
      note.textContent = on ? NAV.wishedNote : '';
      note.classList.toggle('on', on);
      if (on) noteT = setTimeout(() => note.classList.remove('on'), 2600);   // (r12e: shorter, and in the bar where it fits)
    });
  }
  // the section in view, among the links: the racer's four landings, the circuit (the race start and the harbour
  // circuit's lap after it), the pass
  const racer = new Set(['hero', 'nose', 'cockpit', 'thrusters', 'pads']);
  const lap = document.getElementById('lap'), modes = document.getElementById('modes'), pass = document.getElementById('pass');
  const store = document.getElementById('store'), trailer = document.getElementById('trailer'), paint = document.getElementById('paint'), eds = document.getElementById('editions'), notes = document.getElementById('notes'), foot = document.getElementById('footer');
  let cur = '', inkOn = false, paperOn = false;
  // (r13c: the sections' places read on resize only: reading them every frame forced a layout a frame, 4 ms)
  const boxes = new Map();
  const place = () => { for (const el of [lap, modes, pass, paint, eds, notes, foot, trailer, store]) if (el) { const r = el.getBoundingClientRect(); boxes.set(el, [r.top + scrollY, r.bottom + scrollY]); } };
  new ResizeObserver(place).observe(document.body);
  function frame() {
    const v = ctx.view, mid = (ctx.scroll?.y ?? scrollY) + innerHeight * 0.5;   // (the journey's smoothed position: reading scrollY here forced a layout)
    if (!boxes.size) place();
    const inside = (el) => { const b = el && boxes.get(el); return !!b && b[0] <= mid && b[1] > mid; };
    // (r13h: the paint shop is the racer's; the two modes and the lap the circuit's; the editions their own; r18b: the build
    // notes are the game's news, no section's)
    const id = inside(foot) || inside(notes) ? '' : inside(pass) ? 'pass' : inside(eds) || inside(store) ? 'editions' : inside(trailer) ? 'trailer' : inside(paint) ? 'racer' : inside(modes) || inside(lap) ? 'circuit' : v?.section === 'circuit' ? 'circuit' : v && racer.has(v.section) && v.section !== 'hero' ? 'racer' : '';
    // from the harbour circuit on, the bar's deeper shade
    const ink = !!boxes.get(lap) && mid > boxes.get(lap)[0];
    if (ink !== inkOn) { inkOn = ink; document.documentElement.classList.toggle('nav-ink', ink); }
    // (r18: over the store's light panel the bar keeps its own ink and drops the shade under it)
    const sb = boxes.get(store), top = (ctx.scroll?.y ?? scrollY) + 40, paper = !!sb && sb[0] <= top && sb[1] > top;
    if (paper !== paperOn) { paperOn = paper; document.documentElement.classList.toggle('nav-paper', paper); }
    if (id === cur) return;
    cur = id;
    for (const a of links) { if (a.dataset.nav === id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
  }
  // (r13h audit #12: the pointer for the picture stack's few pixels of depth; written on the stack itself, once a frame)
  const stack = document.querySelector('.stack');
  let mxy = null;
  if (stack && !ctx.reduced && !ctx.freeze) addEventListener('pointermove', (e) => {
    if (!mxy) requestAnimationFrame(() => { stack.style.setProperty('--mx', mxy[0].toFixed(3)); stack.style.setProperty('--my', mxy[1].toFixed(3)); mxy = null; });
    mxy = [e.clientX / innerWidth, e.clientY / innerHeight];
  }, { passive: true });
  // (r13h audit #15: a call in words that have not come yet, reached by Tab, brings its landing to the screen)
  document.addEventListener('focusin', (e) => {
    const sec = e.target.closest?.('.sec');
    if (!sec || sec.classList.contains('is-on') || !e.target.matches?.('[data-drive-go]')) return;
    const y = ctx.mods.find((m) => m.yAt)?.yAt(sec.id, 0.8);
    if (y != null) scrollTo(0, y);
  });
  return { frame, set() { frame(); }, state: () => ({ nav: { section: cur, wish: can ? on : null } }) };
}
