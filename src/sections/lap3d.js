// The harbour lap on the sections' stage (r17; the scene src/sections/lap-scene.js, the words, the cards and the metres
// src/lap.js, which still draws the SVG plan wherever the stage does not: below 1280 x 720, without WebGL, until the
// stage is ready). The relief lies exactly under the plan's view box (the plan's own camera), so the cards and the words
// keep their places. The metres drawn come from src/lap.js (ctx.lap.m), so the racer's light, the lamps and the counter
// are one function of the scroll and run back the same way.
// Capture: __tpl.set({ at: 'lap:<p>' }) (freeze=1).
import { box, inPin } from './scroll.js';
import { ver } from '../media.js';
import PLAN from '../data/lap.json' with { type: 'json' };
import { LOOK } from '../look.js';

export function lapSection(ctx, el) {
  const pin = el.firstElementChild, plan = el.querySelector('.lap__plan:not(.lap__relief)');
  const wide = matchMedia('(min-width: 1280px) and (min-height: 720px)');
  let scene = null, ready = false, shown = false;
  const live = (on) => { if (on !== shown) { shown = on; el.classList.toggle('live', on); } };
  const places = Object.fromEntries(Object.entries(PLAN.places).map(([k, v]) => [k, v.range]));
  return {
    id: 'lap', el,
    async build(engine) {
      // (first in the stage's chain: a failure here must not take the sections after it down; the SVG plan stays the lap)
      try {
        const get = (u) => fetch(new URL(ver(u), document.baseURI)).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
        // (r17-8: the three landmarks as a model, public/lap/landmarks.glb; without them the model's own boxes)
        const lm = ctx.Q.get('lm') === '0' ? Promise.resolve(null) : import(   // (?lm=0: the fallback boxes, for a comparison)
          'three/examples/jsm/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync(new URL(ver('lap/landmarks.glb'), document.baseURI).href)).then((g) => g.scene).catch((e) => { ctx.report?.(`lap landmarks: ${e.message || e}`); return null; });
        const [track, fx, { makeLapScene }, landmarks] = await Promise.all([get('drive/track.json'), get('drive/fixtures.json'), import('./lap-scene.js'), lm]);
        scene = makeLapScene(engine.stage, { track, fixtures: fx.fixtures, places, landmarks, reduced: ctx.reduced });
        this.scene = scene;
        if (ctx.Q.has('dev')) window.__lap3d = scene;   // (look-dev)
        await engine.compile(scene.scene, scene.camera);
      } catch (e) { scene = null; this.scene = null; ctx.report?.(`lap relief: ${e.message || e}`); }
    },
    ready() { ready = true; },
    dropped() { ready = false; live(false); },
    warm(engine) {
      if (!scene) return;
      const info = { ...engine.stage.size, T: 0 };
      scene.update({ m: 0, rect: { left: 0, top: 0, w: info.cssW, h: (info.cssW * 9) / 16 }, info });
      engine.stage.warmScene('3d', (r, t) => scene.render(r, t), info);
    },
    item(t, dt, P, info) {
      const on = ready && !!scene && wide.matches;
      live(on);
      if (!on) return null;
      const r = box(el), vh = innerHeight;
      if (r.bottom <= 0 || r.top >= vh) return null;
      const rect = inPin(el, pin, plan);
      const lap = ctx.lap ?? { m: PLAN.length, lo: 0 };
      scene.update({ m: lap.m, rect, info, fade: lap.lo ?? 0 });
      return {
        kind: '3d', top: r.top, bottom: r.bottom, share: Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) / vh,
        // (both edges feathered into the page's ground: the hand-over to the paint shop is soft wherever its edge stands)
        feather: [r.top > 0 ? vh * 0.18 : 0, r.bottom < vh ? vh * 0.22 : 0], line: [0, 0],
        // (r17-5, main's call: the site's bone grade at a tenth here, so the sodium pools read warm)
        post: { curve: 'aces', exposure: 0.88, bloom: 0.3, threshold: 1.6, knee: 1, contrast: 1.1, saturation: 1.15, vignette: 0.5, near: 500, far: 3200, look: { ...LOOK, amount: 0.1 } },
        render: (renderer, target) => scene.render(renderer, target),
      };
    },
    state: () => ({ ready: !!scene, live: shown, lamps: scene?.lamps ?? 0 }),
  };
}
