// Keyboard (W/S/A/D, arrows, Space or Shift drift, R reset, T restart, Esc pause), gamepad (triggers, left stick, A,
// Start), touch for narrow screens (left half: drag to steer; right half: upper zone thrust, lower zone brake; two
// fingers on the right = airbrake drift). The pawn's readHuman() combines them, exactly as ReadPlayerInput.
// While a menu is open the keys and the pad navigate it instead (arrows, Enter or Space, Esc or Backspace; the pad's
// d-pad or stick, A, B, Start), with key-repeat for held directions (tokens: REPEAT).
import { REPEAT } from './tokens.js';

const DRIVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyR']);
const CAPTURE = new Set([...DRIVE, 'Escape', 'KeyP', 'KeyF', 'KeyM', 'KeyT', 'Enter', 'Backspace']);
const NAV = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'confirm', NumpadEnter: 'confirm', Space: 'confirm', Escape: 'back', Backspace: 'back' };

export class Input {
  static isDriveKey(code) { return DRIVE.has(code); }

  constructor(root, { onKey, onNav } = {}) {
    this.root = root; this.keys = new Set(); this.resetPressed = false; this.onKey = onKey; this.onNav = onNav;
    this.enabled = false;            // keys are taken only between start() and dispose(), never before
    this.accept = () => true;        // the drive narrows this while paused
    this.menuOpen = () => false;     // the drive tells whether a menu takes the keys
    this.pointers = new Map(); this.touchActive = false;
    this.padPrev = {}; this.padRep = {};
    this.kd = (e) => {
      if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))) return;   // typing elsewhere on the page
      if (this.menuOpen() && NAV[e.code]) {
        e.preventDefault();
        if (e.repeat && (NAV[e.code] === 'confirm' || NAV[e.code] === 'back')) return;
        this.keys.clear();
        this.onNav?.(NAV[e.code], e.code);
        return;
      }
      if (!CAPTURE.has(e.code) || !this.accept(e.code)) return;
      e.preventDefault();
      if (e.code === 'KeyR' && !e.repeat) this.resetPressed = true;
      if (!e.repeat) this.onKey?.(e.code, true);
      this.keys.add(e.code);   // (a thrust key pressed on the title is still held when the lights start)
    };
    this.ku = (e) => {
      if (this.menuOpen() && NAV[e.code]) e.preventDefault();   // no click from a Space released on a focused button
      if (this.keys.delete(e.code)) { e.preventDefault(); this.onKey?.(e.code, false); }
    };
    this.blur = () => this.keys.clear();
    window.addEventListener('keydown', this.kd);
    window.addEventListener('keyup', this.ku);
    window.addEventListener('blur', this.blur);
    // touch
    this.pd = (e) => {
      if (e.pointerType !== 'touch' || !this.enabled || this.menuOpen()) return;
      const r = root.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      this.pointers.set(e.pointerId, { side: x < 0.5 ? 'L' : 'R', x0: e.clientX, x: e.clientX, y, w: r.width });
      this.touchActive = true;
      root.setPointerCapture?.(e.pointerId);
      e.preventDefault();
      this.onKey?.('Touch', true);
    };
    this.pm = (e) => { const p = this.pointers.get(e.pointerId); if (!p) return; const r = root.getBoundingClientRect(); p.x = e.clientX; p.y = (e.clientY - r.top) / r.height; e.preventDefault(); };
    this.pu = (e) => { this.pointers.delete(e.pointerId); };
    root.addEventListener('pointerdown', this.pd, { passive: false });
    root.addEventListener('pointermove', this.pm, { passive: false });
    root.addEventListener('pointerup', this.pu);
    root.addEventListener('pointercancel', this.pu);
  }

  takeReset() { const r = this.resetPressed; this.resetPressed = false; return r; }

  // { steer (left +), throttle, brake, drift } from the fingers on the screen, or null
  touch() {
    if (!this.pointers.size) return null;
    let steer = 0, throttle = 0, brake = 0, right = 0;
    for (const p of this.pointers.values()) {
      if (p.side === 'L') steer = Math.max(-1, Math.min(1, -(p.x - p.x0) / Math.max(40, p.w * 0.12)));
      else { right++; if (p.y > 0.72) brake = 1; else throttle = 1; }
    }
    return { steer, throttle, brake, drift: right >= 2 };
  }

  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const g of pads) {
      if (!g || !g.connected) continue;
      const b = (i) => (g.buttons[i] ? g.buttons[i].value : 0);
      return { lx: g.axes[0] || 0, ly: g.axes[1] || 0, rt: b(7), lt: b(6), a: b(0) > 0.5, b: b(1) > 0.5, start: b(9) > 0.5,
        up: b(12) > 0.5, down: b(13) > 0.5, left: b(14) > 0.5, right: b(15) > 0.5 };
    }
    return null;
  }

  // the pad as menu directions this frame: edges, and repeats while a direction is held
  padNav(dt, pad = this.pad()) {
    if (!pad) { this.padPrev = {}; return []; }
    const held = { up: pad.up || pad.ly < -0.55, down: pad.down || pad.ly > 0.55, left: pad.left || pad.lx < -0.55, right: pad.right || pad.lx > 0.55, confirm: pad.a, back: pad.b };
    const out = [];
    for (const [k, on] of Object.entries(held)) {
      if (on && !this.padPrev[k]) { out.push(k); this.padRep[k] = REPEAT.first; }
      else if (on && k !== 'confirm' && k !== 'back') { this.padRep[k] -= dt; if (this.padRep[k] <= 0) { out.push(k); this.padRep[k] = REPEAT.every; } }
    }
    this.padPrev = held;
    return out;
  }

  dispose() {
    window.removeEventListener('keydown', this.kd); window.removeEventListener('keyup', this.ku); window.removeEventListener('blur', this.blur);
    const r = this.root;
    r.removeEventListener('pointerdown', this.pd); r.removeEventListener('pointermove', this.pm); r.removeEventListener('pointerup', this.pu); r.removeEventListener('pointercancel', this.pu);
  }
}
