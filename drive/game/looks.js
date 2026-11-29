// The circuit's two looks and the racer's liveries: data only (the drive applies them).
//
// Looks. The sodium night is the site's own bake (gamesite/public/drive/), the default when the page mounts the drive
// (its last frame is the drive's first). The neon night is the game's original bake (gamesite/public/drive/neon/,
// loaded only when chosen); the files whose bytes are identical in both bakes (the racer, the tables, most surface
// maps) are fetched once, from the sodium folder. Every effect colour comes from the active look (and the livery):
// in the sodium night the thrusters run white-hot to amber and the spray takes the sodium light; in the neon night
// the blue-white plume and the cyan and magenta light are the game's own.
export const NEON_SHARED = ['track.glb', 'track.json', 'replay.json', 'racer.json', 'racer.glb', 'tex/concrete_albedo.webp', 'tex/concrete_normal.webp',
  'tex/concrete_roughness.webp', 'tex/road_normal.webp', 'tex/road_roughness.webp'];

export const LOOKS = {
  sodium: {
    id: 'sodium', label: 'Sodium night', dir: '',
    fx: { warm: [1.0, 0.42, 0.09], hot: [1.0, 0.84, 0.61],   // spec 4.2: warm white at the nozzle (255, 236, 205), sodium amber in the body (255, 170, 80)
      pad: [1.0, 0.78, 0.5], lens: [1.0, 0.8, 0.55], head: [1.0, 0.92, 0.8], ripple: [0.2, 0.17, 0.13], ghostHead: [2.4, 2.25, 2.0], ghostTail: [0.32, 0.34, 0.38], ghostHull: [0.42, 0.44, 0.47] },
    accent: '#e9a23b',
    tunnel: 0.5,   // the tunnel's cream light a stop darker than the open-air exposure would give it
    livery: 'bone',   // the default racer when none is kept (the trailer's)
  },
  neon: {
    id: 'neon', label: 'Neon night', dir: 'neon/', shared: NEON_SHARED, delta: true,   // its track: the sodium geometry + track-delta (gfx/delta.js)
    // the game's own render: no page palette, no page grade, its fitted exposure and contrast (r01)
    render: { palette: null, grade: null, exposure: 1.25, contrast: 1.2 },
    tunnel: 0.62,   // its white tunnel 0.7 stop darker (it clipped 6.4 % of the frame; 4.6 % now: its strip lights)
    livery: 'graphite',
    fx: { warm: [0.3, 0.6, 1.0], hot: [0.72, 0.88, 1.0], pad: [0.0, 0.75, 1.0], lens: [0.6, 0.85, 1.0], head: [0.75, 0.88, 1.0], ripple: [0.1, 0.17, 0.22], ghostHead: [1.5, 2.1, 2.6], ghostTail: [0.45, 0.04, 0.26], ghostHull: [0.35, 0.42, 0.5] },
    accent: '#3fd8ff',
  },
};

// Liveries: paint (base colour, metalness, roughness; the clear coat stays the material's), accent stripe, tail lamp
// emission and, for the two neon colourways, the thrusters' tint. Linear RGB.
export const LIVERIES = [
  { id: 'graphite', label: 'Graphite', chip: '#2a2c30', main: [0.045, 0.05, 0.058, 0.75, 0.28], accent: [0.62, 0.58, 0.5, 0.45, 0.26], tail: [18, 3.2, 1.0] },   // the page's racer (its last frame is the drive's first)
  { id: 'bone', label: 'Bone', chip: '#d8d0c0', main: [0.6, 0.56, 0.48, 0.35, 0.24], accent: [0.045, 0.05, 0.058, 0.75, 0.28], tail: [18, 3.2, 1.0] },   // the trailer's racer: the default
  { id: 'black', label: 'Black', chip: '#0b0b0c', main: [0.012, 0.012, 0.014, 0.25, 0.16], accent: [0.22, 0.23, 0.25, 0.9, 0.3], tail: [16, 2.4, 0.8] },
  { id: 'sodium', label: 'Sodium', chip: '#e9a23b', main: [0.72, 0.3, 0.035, 0.35, 0.22], accent: [0.018, 0.018, 0.02, 0.4, 0.3], tail: [18, 3.6, 0.9] },
  { id: 'red', label: 'Deep red', chip: '#7a1018', main: [0.3, 0.012, 0.018, 0.45, 0.24], accent: [0.62, 0.58, 0.5, 0.2, 0.3], tail: [20, 1.6, 0.8] },
  { id: 'ice', label: 'Ice', chip: '#d7e4ea', main: [0.68, 0.71, 0.74, 0.2, 0.18], accent: [0.0, 0.5, 0.66, 0.3, 0.25], tail: [3.0, 10, 16], thruster: { warm: [0.3, 0.62, 1.0], hot: [0.75, 0.9, 1.0] } },
  { id: 'magenta', label: 'Magenta', chip: '#c0187a', main: [0.02, 0.02, 0.026, 0.6, 0.24], accent: [0.66, 0.02, 0.34, 0.3, 0.25], tail: [16, 1.0, 8.0], thruster: { warm: [0.9, 0.25, 0.85], hot: [1.0, 0.8, 1.0] } },
];
export const liveryById = (id) => LIVERIES.find((l) => l.id === id) || LIVERIES[0];
const KEY = 'drive.livery';
export function savedLivery() { try { return localStorage.getItem(KEY) || null; } catch { return null; } }
export function saveLivery(id) { try { localStorage.setItem(KEY, id); } catch { /* private window */ } }
