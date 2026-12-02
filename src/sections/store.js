// The editions' buying (r18; r19: inside the editions section, the covers gone): each racer's Pre-order under it, the
// platform picker (a radio group, arrows move the choice) at the head of what each edition includes.
// Pre-order and the platform are kept in this browser only ('Saved on this device. Nothing is sent.'): no form, no
// payment, nothing leaves the device. No 3D: the stage has nothing to draw here.
const KEY = 'nc.preorder', PLAT = 'nc.platform';

export function storeSection(ctx, el) {
  const root = el.closest('.eds') ?? el;
  const cards = [...root.querySelectorAll('[data-ed-card]')];
  const note = root.querySelector('[data-ed-note]');
  const segs = [...root.querySelectorAll('[data-plat]')];
  let kept = null, noteT = null;
  try { kept = localStorage.getItem(KEY); } catch { /* private window */ }
  const mark = () => cards.forEach((c) => { const b = c.querySelector('[data-ed-go]'), on = c.dataset.ed === kept; b.setAttribute('aria-pressed', String(on)); b.textContent = on ? b.dataset.chosen : b.dataset.call; c.classList.toggle('chosen', on); });
  mark();
  const first = note?.textContent ?? '';
  cards.forEach((c) => {
    c.querySelector('[data-ed-go]').addEventListener('click', () => {
      kept = c.dataset.ed;
      try { localStorage.setItem(KEY, kept); } catch { /* private window: kept for this visit only */ }
      mark();
      if (!note) return;
      note.textContent = note.dataset.saved; note.classList.add('on');
      clearTimeout(noteT); noteT = setTimeout(() => { note.classList.remove('on'); note.textContent = first; }, 4200);
    });
  });
  let plat = segs[0]?.dataset.plat;
  try { const p = localStorage.getItem(PLAT); if (segs.some((s) => s.dataset.plat === p)) plat = p; } catch { /* private window */ }
  const showPlat = () => { segs.forEach((s) => { const on = s.dataset.plat === plat; s.setAttribute('aria-checked', String(on)); s.tabIndex = on ? 0 : -1; }); root.querySelectorAll('[data-plat-now]').forEach((n) => { n.textContent = plat; }); };
  const pick = (p, focusIt) => { plat = p; try { localStorage.setItem(PLAT, p); } catch {} showPlat(); if (focusIt) segs.find((s) => s.dataset.plat === p)?.focus(); };
  segs.forEach((s, i) => {
    s.addEventListener('click', () => pick(s.dataset.plat));
    s.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); pick(segs[(i + d + segs.length) % segs.length].dataset.plat, true); });
  });
  showPlat();
  return {
    id: 'store', el,
    async build() {},
    item() { return null; },
    state: () => ({ kept, plat }),
  };
}
