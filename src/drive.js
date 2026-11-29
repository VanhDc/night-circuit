// Stage 6: the drive, behind its own click at the circuit's landing (the start grid). The button mounts the browser
// drive (gamesite/drive/index.js) full screen over the page, in the page's colours; nothing of it loads before the
// click. While it runs the page's own WebGL (the lamp, the pass card) gives up its contexts (two at most) and the page
// stops scrolling. The drive's own exit (or Close) gives the page back.
import { LOOK, PALETTE } from './look.js';
import { ver } from './media.js';

// present only if the folder exists at build time
const DRIVE = import.meta.glob('../drive/index.js');
const loader = DRIVE['../drive/index.js'];

export async function mount(ctx) {
  const { html, Q, report } = ctx;
  const sec = document.getElementById('circuit');
  const go = sec.querySelector('[data-drive-go]'), note = sec.querySelector('[data-drive-note]');
  const close = sec.querySelector('[data-drive-close]'), mountEl = sec.querySelector('[data-drive-mount]');
  const gl = Q.get('gl') !== '0' && (() => { try { const c = document.createElement('canvas').getContext('webgl2'); c?.getExtension('WEBGL_lose_context')?.loseContext(); return !!c; } catch { return false; } })();
  const can = !!loader && gl;
  // without WebGL2 there is nothing to start: the note says where the drive runs
  if (!can) { go.hidden = true; note.textContent = note.dataset.noDrive; note.classList.add('note--solo'); }
  let drive = null, busy = false;
  const state = (ctx.drive = { alive: false });

  async function start(extra = {}) {
    if (busy || drive || !can) return;
    busy = true; go.disabled = true; state.starting = true;   // the page's lamp stops drawing from the click on
    try {
      ctx.dropLight?.(); ctx.dropPass?.();          // two contexts at most
      const m = await loader();
      // the hand-over from the journey: the circuit's landing (J5b's last frame) as the drive's first frame. Its camera is
      // given in the racer's own frame (cm, racer at the origin, nose +X, +Y its right, Z up), with the render's grade
      // (ev, white balance against the hangar) and the picture the page shows there; the drive eases from it to its own
      // chase camera (public/landings/G/view.json, from the render's camera)
      const gv = await fetch(new URL(ver('landings/G/view.json'), document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const handoff = gv && { camera: { pos: gv.pos, forward: gv.forward, up: gv.up, focalMm: gv.focal_mm, sensorMm: gv.sensor_mm, tanHalfX: gv.tanHalfX, tanHalfY: gv.tanHalfY },
        grade: gv.grade ?? null, still: ctx.landingOf?.('circuit') ?? null, frame: 'racer, cm, nose +X, +Y right, Z up' };
      // at the click the drive's frame lies on the page's still pixel for pixel: the mount takes the page's own layout
      // viewport (a classic scrollbar keeps its gutter while the page's scroll is locked) and shows that still until the
      // drive's first frame is up; once that has settled, the mount eases out to the whole window (fullWindow below)
      const de = document.documentElement;
      if (innerWidth - de.clientWidth > 0) html.style.scrollbarGutter = 'stable';
      Object.assign(mountEl.style, { right: 'auto', bottom: 'auto', width: `${de.clientWidth}px`, height: `${de.clientHeight}px` });
      // the drive takes over from the still itself (a short hold, then its own blend); only if the still cannot load
      // does the page fade the drive's canvas in instead
      if (handoff?.still) {
        const src = new URL(handoff.still, document.baseURI).href;
        mountEl.style.background = `#000 url("${src}") center / cover no-repeat`;
        const probe = new Image(); probe.onerror = () => mountEl.classList.add('fade'); probe.src = src;
      } else mountEl.classList.add('fade');
      html.classList.add('driving');
      ctx.lenis?.stop(); html.style.overflow = 'hidden';
      state.alive = true;
      let drv = null;
      let wide = null;
      const fullWindow = () => {
        if (wide) return;
        wide = setTimeout(() => {
          mountEl.style.transition = 'width .4s var(--e-out), height .4s var(--e-out)';
          Object.assign(mountEl.style, { width: '100vw', height: '100vh' });
          mountEl.addEventListener('transitionend', () => { html.style.scrollbarGutter = ''; }, { once: true });
        }, 700);   // the canvas's blend (.35 s) and a beat
      };
      const live = () => { mountEl.classList.add('live'); fullWindow(); };
      const d = await m.mount(mountEl, { quality: Q.get('q') === 'low' ? 'low' : 'high', attract: false, ghost: true, palette: PALETTE, look: LOOK, exposure: 0.36, contrast: 1.3, raceExposure: 0.62, handoff, ver,
        onExit: () => stop(),
        onState: (s) => {
          if (s.phase !== 'loading' && drv?.frames > 0) live();
        }, ...extra });
      drv = d._drive; drive = d;
      if (!extra.freeze) d.start();
      if (drv.frames > 0) live();
    } catch (e) { report(`drive: ${e.message || e}`); stop(); } finally { busy = false; go.disabled = false; state.starting = false; }
  }
  function stop() {
    if (drive) { try { drive.dispose(); } catch {} drive = null; }
    mountEl.replaceChildren(); mountEl.classList.remove('drive-root', 'live', 'fade'); mountEl.removeAttribute('style'); html.style.scrollbarGutter = '';
    state.alive = false;
    html.classList.remove('driving'); html.style.overflow = ''; ctx.lenis?.start();
    ctx.restoreLight?.();
    close.hidden = true;
  }
  go.addEventListener('click', () => start());
  close.addEventListener('click', stop);
  ctx.driveApi = { start, stop, get drive() { return drive; } };
  window.__tpl.drive = { start: (o) => start(o), stop };
  return { state: () => ({ drive: { alive: state.alive, available: can } }) };
}
