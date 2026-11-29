// A menu: a column of real buttons (focusable, clickable, announced), driven by keys and the pad through key(), and by
// the pointer (hover moves the focus, click activates). One focus marker moves with the focus in one frame (snap).
// Item kinds:
//   { id, label, act }                         an action
//   { id, label, values: [[v, text], ...], value, set }   a choice: left/right (or activating) steps through values
// The marker and the items' entrance are animated on the drive's clock (ui/motion.js).
import { DUR, STAGGER } from './tokens.js';
import { Value, Box } from './motion.js';

export class Menu {
  constructor(parent, items, { onMove, onAct, cls = '' } = {}) {
    this.el = document.createElement('div');
    this.el.className = 'dui-menu ' + cls;
    this.el.setAttribute('role', 'menu');
    this.marker = document.createElement('i'); this.marker.className = 'dui-mark';
    this.el.appendChild(this.marker);
    this.onMove = onMove; this.onAct = onAct;
    this.items = items.map((it, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dui-item' + (it.values ? ' choice' : ''); b.dataset.item = it.id; b.setAttribute('role', 'menuitem');
      b.innerHTML = `<span class="l">${it.label}</span>${it.values ? '<span class="v"><b class="a">&lsaquo;</b><span class="t"></span><b class="a">&rsaquo;</b></span>' : ''}`;
      b.addEventListener('pointerenter', () => { if (this.active) this.focus(i, true); });
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.preventDefault(); if (!this.active || e.detail === 0) return;   // keyboard clicks come through key() instead
        if (it.values) { const r = b.getBoundingClientRect(); this.focus(i); this.step(e.clientX < r.left + r.width * 0.5 && e.clientX > r.left + 4 ? -1 : 1); }
        else { this.focus(i); this.act(); }
      });
      this.el.appendChild(b);
      const box = new Box(b, { o: 0 });
      return { ...it, el: b, box };
    });
    this.i = 0; this.active = false;
    this.mY = new Value(0); this.mH = new Value(0); this.mO = new Value(0);
    for (const it of this.items) if (it.values) this.show(it);
    parent.appendChild(this.el);
  }
  item(id) { return this.items.find((x) => x.id === id); }
  show(it) { const t = it.values.find((v) => v[0] === it.value) ?? it.values[0]; it.el.querySelector('.t').textContent = t[1]; it.el.setAttribute('aria-label', `${it.label}: ${t[1]}`); }
  setValue(id, v) { const it = this.item(id); if (it) { it.value = v; this.show(it); } }
  setLabel(id, text) { const it = this.item(id); if (it) { it.label = text; it.el.querySelector('.l').textContent = text; } }
  enabled(id, on) { const it = this.item(id); if (it) { it.off = !on; it.el.hidden = !on; } }

  enter(delay = 0) {
    this.active = true; this.el.style.visibility = '';
    let k = 0;
    for (const it of this.items) if (!it.off) it.box.enter({ from: 'none', d: DUR.fade, delay: delay + 0.03 * k++ });   // the panel fades in (250 ms)
    this.mO.set(1, DUR.fade, 'fade', delay);
    this.focus(this.items.findIndex((x) => !x.off), false, true);
  }
  exit() {
    this.active = false;
    for (const it of this.items) it.box.exit({ to: 'none', d: DUR.xs });
    this.mO.set(0, DUR.xs, 'in');
    if (this.el.contains(document.activeElement)) document.activeElement.blur();
  }
  now(on) { this.active = on; for (const it of this.items) it.box.now(on && !it.off); this.mO.jump(on ? 1 : 0); if (on) this.focus(this.items.findIndex((x) => !x.off), false, true); this.writeMarker(); }

  focus(i, quiet = false, snap = false) {
    if (i < 0 || !this.items[i] || this.items[i].off) return;
    const moved = i !== this.i;
    this.i = i;
    const it = this.items[i];
    for (const x of this.items) x.el.classList.toggle('on', x === it);
    if (this.active && document.activeElement !== it.el) it.el.focus({ preventScroll: true });
    const y = it.el.offsetTop, h = it.el.offsetHeight;
    this.mY.jump(y); this.mH.jump(h); this.writeMarker();   // the focus moves in one frame (reference: menus snap the focus)
    void snap;
    if (moved && !quiet) this.onMove?.(it);
    else if (moved && quiet) this.onMove?.(it, true);
  }
  // dir: 'up' | 'down' | 'left' | 'right' | 'confirm'
  key(dir) {
    if (!this.active) return false;
    const n = this.items.length;
    if (dir === 'up' || dir === 'down') {
      let j = this.i;
      for (let k = 0; k < n; k++) { j = (j + (dir === 'up' ? -1 : 1) + n) % n; if (!this.items[j].off) break; }
      this.focus(j);
      return true;
    }
    const it = this.items[this.i];
    if ((dir === 'left' || dir === 'right') && it?.values) { this.step(dir === 'left' ? -1 : 1); return true; }
    if (dir === 'confirm') { if (it?.values) this.step(1); else this.act(); return true; }
    return false;
  }
  step(d) {
    const it = this.items[this.i]; if (!it?.values) return;
    const k = it.values.findIndex((v) => v[0] === it.value), n = it.values.length;
    const j = Math.max(0, Math.min(n - 1, (k < 0 ? 0 : k) + d));
    if (j === k) return;
    it.value = it.values[j][0]; this.show(it);
    it.set?.(it.value);
    this.onAct?.(it, 'change');
  }
  act() { const it = this.items[this.i]; if (!it || it.off) return; this.onAct?.(it, 'act'); it.act?.(); }

  tick(dt) {
    for (const it of this.items) it.box.tick(dt);
    if (this.mY.tick(dt) | this.mH.tick(dt) | this.mO.tick(dt)) this.writeMarker();
  }
  writeMarker() {
    const s = this.marker.style;
    s.transform = `translate3d(0, ${this.mY.v.toFixed(2)}px, 0)`; s.height = this.mH.v.toFixed(2) + 'px'; s.opacity = this.mO.v.toFixed(3);
  }
  // after a resize the items move: put the marker back on its item
  relayout() { const it = this.items[this.i]; if (it) { this.mY.jump(it.el.offsetTop); this.mH.jump(it.el.offsetHeight); this.writeMarker(); } }
}
