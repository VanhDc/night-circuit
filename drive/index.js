// The browser drive of the night circuit: one racer, the 2.35 km wet circuit, a time trial against the reference lap.
//   const { mount } = await import('./drive/index.js');
//   const drive = await mount(element, { quality: 'high', attract: true, onState: (s) => {} });
//   drive.start(); drive.pause(); drive.resume(); drive.dispose(); drive.state
// Nothing is created, downloaded or run until mount(). The element gets a canvas and a DOM HUD; size it (e.g. a 16:9
// box); full screen is a button in the HUD (or F). Options:
//   quality  'high' | 'low'        MSAA, reflection resolution, rain density, bloom levels, pixel cap
//   attract  true                  the test driver laps until the first input, which starts a time trial
//   ghost    true                  the reference lap as a translucent racer in the time trial
//   hud, sound                     true
//   base     asset folder URL (default: import.meta.env.BASE_URL + 'drive/', i.e. the page's public/drive/)
//   fonts    font folder URL with b-anybody-name.woff2 and b-epilogue.woff2 (default: BASE_URL + 'fonts/')
//   onState  called every frame with { phase, speed, kmh, lap, lapTime, best, last, delta, progress, station, ... }
//   onExit   the drive's own Close (menus, its exit button, Esc on the title) calls it; without it Close returns to the title
//   laps     3 (1, 3 or 5: the time trial's set; results after the last)
//   circuit  'sodium' (the site's bake, base) | 'neon' (the game's own bake, base + 'neon/', loaded only when chosen)
//   livery   a colourway id (game/looks.js); default: the one kept in local storage, else 'graphite'
//   film     true: no clock of its own; drive._drive.step(dt, keys, nav) advances exactly dt (frame-exact captures)
//   name     the game's name on the title and in the attract state (default ui/hud.js GAME_NAME, 'Night Circuit')
//   handoff  { camera, grade, still } from a page whose picture the drive opens on: camera in the racer's frame (cm, nose
//            +X, +Y its right, Z up: pos, forward, up, tanHalfY), grade { ev, wb_gain }, still the page's picture (drawn
//            first, then eased into the live frame); the title holds that view, the first start cranes from it to the
//            chase camera. Default livery then the journey's (graphite) unless one is kept
// Inspection (the standalone test page passes these from the URL): freeze, t, s, d, cam, auto, replay, dpr, linear.
import { Drive } from './drive.js';

const defaultBase = () => {
  try { return (import.meta.env?.BASE_URL ?? '/') + 'drive/'; } catch { return '/drive/'; }
};
const defaultFonts = () => {
  try { return (import.meta.env?.BASE_URL ?? '/') + 'fonts/'; } catch { return '/fonts/'; }
};

export async function mount(container, options = {}) {
  if (!container) throw new Error('drive: mount(container) needs an element');
  const d = new Drive(container, { base: defaultBase(), fonts: defaultFonts(), ...options });
  await d.init();
  if (d.disposed) return api(d);
  return api(d);
}

function api(d) {
  return {
    start: () => d.start(),
    pause: () => d.pause(),
    resume: () => d.resume(),
    dispose: () => d.dispose(),
    get state() { return d.state; },
    _drive: d,
  };
}
