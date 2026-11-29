// The drive's design tokens: colour, type and motion, in one place. Every animated element in the game UI takes its
// durations, easings, distances and staggers from here (ui/motion.js plays them on the drive's own clock, so a frozen or
// filmed frame is exact). The CSS custom properties below are the same values for the stylesheet.
//
// Motion rules (reconciled with the gameplay spec's measured tokens; where we differ, the quieter choice)
//   snap    1 frame: live figures (speed, lap clock), the focus moving in a menu, start lamps going out, the race HUD
//           arriving on the grid (500 ms after the camera settles)
//   lamp    80 ms in-out: a start lamp coming on
//   fade    250 ms (0.2, 0.7, 0.3, 1) a panel in (15 frames); 200 ms (12 frames) a chip, the wrong-way line, the pause dim;
//           out in 120 ms (exits are faster than entrances)
//   wipe    300 ms linear: a container opening (the results panel)
//   step    90 ms between the elements of one panel; build <= 700 ms first pixel to last element
//   count   600 ms (0.15, 0.8, 0.3, 1): earned numbers (a finished lap, the total) roll up
//   hold    1.2 s: a banner (Finish); the checkpoint chip 1.5 s, 200 ms after the line; the final-lap label 2 s
//   no overshoot, no bounce, no scale above 100 %; reduced motion: no movement, fades at 120 ms
export const COLOR = {
  ink: '#0a0a0b', graphite: '#151517', steel: '#8b8d91', bone: '#ebe6dc', sodium: '#e9a23b',
};
// what each colour means in the HUD (no green, no red, no purple)
// (reference spec 4.3: bone for figures; the accent for the one thing that changed, a sector or lap slower than the
// line; a personal best is bone at full strength, nothing else; wrong way alone in a desaturated red)
export const ROLE = {
  ahead: COLOR.bone,       // faster than the line compared against
  behind: 'var(--dui-accent)',   // slower: the accent (sodium; the neon night's cyan)
  best: COLOR.bone,
  wrong: '#b9776b',
};

export const DUR = { xs: 0.12, s: 0.2, fade: 0.25, m: 0.3, l: 0.6, xl: 0.7, lamp: 0.08, hold: 1.2, chip: 1.5, chipIn: 0.2, label: 2.0, settle: 0.5, toast: 1.6, breathe: 2.6 };
// cubic-bezier control points; out = the page's --e-out (menus' small moves), fade and count from the reference spec
export const EASE = { out: [0.16, 1, 0.3, 1], fade: [0.2, 0.7, 0.3, 1], count: [0.15, 0.8, 0.3, 1], lamp: [0.4, 0, 0.6, 1], in: [0.7, 0, 0.84, 0], io: [0.76, 0, 0.24, 1], std: [0.2, 0, 0, 1], linear: [0, 0, 1, 1] };
// distances in units of --drv-u (1 % of the drive's short side; 9 px at 1600x900)
export const DIST = { xs: 0.4, s: 1.0, m: 2.0, l: 4.0 };
export const STAGGER = 0.09;
// key and pad navigation: first repeat after, then every
export const REPEAT = { first: 0.38, every: 0.11 };

// Type (the site's direction B): the wide Anybody for the game's name only, Epilogue at light weights for every other
// word and figure (tabular lining figures; no faux bold). The faces are declared by the HUD from the mount's font
// folder (b-anybody-name.woff2, b-epilogue.woff2); a page may name its own families through the two variables.
export const FONT = {
  name: "var(--drive-font-name,'Drive Name'),'Arial Black',sans-serif",
  text: "var(--drive-font-text,'Drive Text'),system-ui,-apple-system,'Segoe UI',sans-serif",
  files: { name: 'b-anybody-name.woff2', text: 'b-epilogue.woff2' },
};
export const WEIGHT = { name: 820, head: 380, fig: 360, text: 400, strong: 460 };

const bez = (p) => `cubic-bezier(${p.join(',')})`;
export const CSS_VARS = `--dui-ink:${COLOR.ink};--dui-graphite:${COLOR.graphite};--dui-steel:${COLOR.steel};--dui-bone:${COLOR.bone};--dui-sodium:${COLOR.sodium};
--dui-ahead:${ROLE.ahead};--dui-behind:${ROLE.behind};--dui-best:${ROLE.best};
--dui-name:${FONT.name};--dui-text:${FONT.text};--dui-w-head:${WEIGHT.head};--dui-w-fig:${WEIGHT.fig};--dui-w-text:${WEIGHT.text};--dui-w-strong:${WEIGHT.strong};
--dui-dur-s:${DUR.s}s;--dui-dur-m:${DUR.m}s;--dui-e-out:${bez(EASE.out)};--dui-e-in:${bez(EASE.in)};`;

export const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
