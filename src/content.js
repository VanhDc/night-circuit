// Every word on the site lives here, and the game's name appears in this file and nowhere else.
// Figures are never typed here: they come from src/data/figures.json (the game's own data) through src/figures.js.

// Headlines: the one word a headline leans on is marked *so* (set in the name's cut, src/markup.js).
// ---- the name ----------------------------------------------------------------------------------------------------------
export const GAME = { name: 'Night Circuit', kind: 'A game concept', called: 'a racing game',
  // r18: the date and the platforms the page states (the hero's row, the trailer's end card, the editions, the footer).
  // Platforms are words only, as the game's own builds run today: Windows PCs and Macs.
  date: '12 March 2027', platforms: ['PC', 'Mac'] };

// ---- sign-up: switched off. Nothing on the site collects anything. ----------------------------------------------------
export const SIGNUP = { enabled: false };

export const META = {
  title: (n) => `${n}, a racing game after dark`,
  description: (n) => `${n}: a racing game on a wet harbour circuit at night. A game concept.`,
  share: (n) => `${n}, a racing game after dark`,
};

// the fixed bar (r12d): the name, the page's sections, and Wishlist (kept on this device: src/nav.js; nothing is sent).
// Wiring a real store's wishlist is a change to src/nav.js and this block (see the README).
export const NAV = {
  links: [
    { id: 'racer', label: 'Racer', href: '#nose' },
    { id: 'circuit', label: 'Circuit', href: '#circuit' },
    { id: 'trailer', label: 'Trailer', href: '#trailer' },
    { id: 'editions', label: 'Editions', href: '#editions' },
    { id: 'pass', label: 'Pass', href: '#pass' },
  ],
  wish: 'Wishlist',
  wished: 'On your wishlist',
  wishedShort: 'Wishlisted',   // (a narrow screen: the bar has room for the name and this)
  wishedNote: 'Saved on this device only.',   // (r12e: shorter, so it fits in the bar beside the button)
  skip: 'Skip to the page',
};

// ---- the harbour circuit (r12e): the whole lap drawn by the scroll, from the line and back, with its three places ------
// after: the section it follows. The line's figures and the places' lengths are keys of src/figures.js (the game's data);
// a place's card stands beside its stretch (tools/gamesite/lap-plan.mjs writes the plan and where each card stands).
export const LAP = {
  after: 'circuit',
  headline: '*Wet* all the way round',
  line: (f) => `${f.circuitWidth} wall to wall, banked up to ${f.bank}, with ${f.climb} of climb.`,
  count: 'one lap',   // (said after the metres for a screen reader: "2,349 m, one lap")
  places: [
    { id: 'viaduct', name: 'The viaduct', line: 'Over the crest and past the cranes.' },
    { id: 'tunnel', name: 'The tunnel', line: 'Covered, lit from the roof.' },
    { id: 'bridge', name: 'The bridge', line: 'An arch over the water.' },
  ],
  alt: 'A plan of the lap seen from above the harbour: a long straight from the line, the viaduct curving back on itself, a tunnel, a bridge and a hairpin back onto the straight.',
};

// ---- the modes (r12f; r13c: two doors, src/sections/doors.js, css/doors.css; word: the door's word in the name's cut). Only what runs:
// the game's race as in its current build (seven on the grid: you and six rivals, three laps), and the time trial of the
// drive in this page. The game's own time trial is not built yet: it goes under Coming next, never here.
// frame: how the picture sits in its door ({ lift: share of the height it is raised by, shift: share of its width it moves
// across (r17), zoom, gain }), so a new picture is
// one edit here. still: the picture (public/stills/<still>.avif); the race's is the race start's aerial over the lit lap (J5b), the
// drive's a frame of the drive in this page, its time trial with the reference lap's ghost ahead.
export const MODES = {
  after: 'paint',   // (r13c: after the paint shop)
  headline: 'Six rivals, or the *clock*',
  modes: [
    { id: 'race', name: 'Race', word: 'Race', line: 'You and six rivals on the grid, three laps of the harbour.', still: 'race-grid', frame: { lift: -0.174, shift: 0.016, zoom: 1.045, gain: 1.15 },
      alt: 'The racer low on the wet grid at night, six rivals lined up behind it, the start gantry lit beyond.' },
    { id: 'trial', name: 'Time trial, in your browser', word: 'Time trial', line: 'In your browser: three laps against the reference lap. Your best becomes the line to beat.', still: 'modes-drive', frame: { lift: 0.43, shift: -0.007, zoom: 1.22, gain: 1 },
      alt: 'The racer in a wet left-hander under a striped gantry, the reference lap’s ghost a little ahead of it, the lap time and speed at the corners of the screen.',
      call: 'Drive it from the grid', href: '#circuit', note: 'Desktop Chrome and Edge' },
  ],
};

// ---- the hero: the headline lives here ---------------------------------------------------------------------------------
export const HERO = {
  headline: GAME.name,
  line: 'A racing game on a wet harbour circuit, after dark.',
  // r18, the conversion row: Pre-order (to the editions) and Watch trailer (to the trailer, which then plays), the date
  // and the platforms under them. (r13a to r17: one call, Drive the circuit; the drive keeps its call at the race start.)
  buy: 'Pre-order', buyHref: '#editions', watch: 'Watch trailer', watchHref: '#trailer',
  dateLabel: 'Out', platformsLabel: 'Platforms',
  alt: 'The racer on the turntable of its hangar at night, the floor wet, one work lamp on it.',
};

// ---- the journey: one section per part the camera lands on ------------------------------------------------------------
// layout: the named layout of the section (css/layout.css). kicker: the eyebrow over the headline (r17). figure: a key of src/figures.js (two among the landings;
// the harbour circuit's section prints its own, from the same file).
export const JOURNEY = [
  {
    id: 'nose', layout: 'sill', landing: 'N', kicker: 'Intakes',
    headline: 'It breathes through two *pods*',
    line: 'Air goes in at the front of each pod and leaves through its thruster.',
    alt: 'The nose of the racer in the dark, a work lamp running along its bone stripe.',
  },
  {
    id: 'cockpit', layout: 'lintel', landing: 'C', kicker: 'Cockpit',
    headline: 'One seat, under *glass*',
    line: 'The driver sits low between the pods, under one canopy.',
    alt: 'The canopy over the single seat, behind the rim of a pod intake.',
  },
  {
    id: 'thrusters', layout: 'jet', landing: 'T', kicker: 'Propulsion',
    headline: 'Two *thrusters* at the back',
    line: 'Each pod ends in a nozzle that glows white when it fires.',
    alt: 'A thruster at the back of a pod firing, its jet streaming out over the dark floor of the turntable.',
  },
  {
    id: 'pads', layout: 'floor', landing: 'P', kicker: 'Undercarriage',
    headline: 'Four pads, no *wheels*',
    line: 'It rides on four hover pads, low over the wet floor.',
    figure: 'hover',
    alt: 'The racer low over the wet hangar floor, its reflection under it, a lamp behind.',
  },
  {
    id: 'circuit', layout: 'gantry', landing: 'G', kicker: 'The harbour circuit',
    headline: 'One lap of the *harbour*',
    line: 'The grid under the gantry, lights out in the rain.',   // (r18b: the lap carries the places and the length)
    alt: 'The racer on the harbour circuit at night in the rain, the grandstand lights behind it.',
  },
];

// ---- the close-ups (r09b2's detail tour, out of the scroll since r12a): the racer and the garage close up, kept for the
// hangar section to come. Not on the page now; the plates are in media/tour/ (<id>.webp sharp, <id>-soft.webp focused on
// the foreground), outside public/, so they do not ship until a section uses them. zone: the corner clear of the subject.
export const TOUR = {
  id: 'details', label: 'Details',
  items: [
    { id: 'D1', line: 'The intake on the left pod, its fan behind the rim.', zone: 'bl', alt: 'Close up, the intake at the front of the left pod: a pale rim and the fan blades behind it.' },
    { id: 'D2', line: 'Fuel and gas by the back wall.', zone: 'tl', alt: 'Close up, two worn oil drums, a gas bottle and a jerry can against the hangar wall.' },
    { id: 'D3', line: 'The seat, low under the canopy glass.', zone: 'tl', alt: 'Close up, the single seat seen through the canopy glass, rivets along its frame.' },
    { id: 'D4', line: 'The bench, where the crew keeps its tools.', zone: 'br', alt: 'Close up, a worn red tool chest, a toolbox, an oil can and a wrench on the steel workbench.' },
    { id: 'D5', line: 'The left nozzle, cooling after a run.', zone: 'br', alt: 'Close up, the bell of the left thruster, its cone glowing faintly inside.' },
    { id: 'D6', line: 'The welding cart, its hoses round the tanks.', zone: 'bl', alt: 'Close up, a welding cart with its gas bottles and red and green hoses.' },
  ],
};

export const DRIVE = {
  drive: 'Drive the circuit in your browser',
  note: 'Desktop Chrome and Edge',
  noDrive: 'Open this page in desktop Chrome or Edge to drive the circuit.',   // without WebGL2
  close: 'Close',
};

export const PASS = {
  kicker: 'Pit pass',   // r17 merge: the eyebrow every section headline has (css/ui.css .ui-eyebrow)
  headline: 'Your *pass*',
  line: 'Made on your device. Nothing is sent.',
  field: 'Callsign',
  placeholder: 'NIGHT OWL',
  download: 'Download',
  alt: (name) => `A brushed metal pass engraved ${name}`,
  // r13h (src/sections/pass.js): the pass you make in the pit lane; its back carries the Night Owl edition's lines
  number: 'Number', livery: 'Livery', turn: 'Turn over', from: 'From 12 March 2027',
  saved: 'Saved on this device as a picture. Nothing is sent.',
};

export const FOOTER = {
  links: [{ label: 'Privacy', href: 'privacy.html' }, { label: 'Terms', href: 'terms.html' }, { label: 'Top', href: '#hero' }],
  // r13c: the sign-up at the floor's edge keeps the address on this device only (src/sections/floor.js); nothing is sent.
  // Wiring a real list is a change to that file and this block.
  // r18, the utility band under the footer's row: the rating box (words only: the game has no rating yet), the
  // platforms as words, what this is where a studio's mark would stand, the copyright and the language. No social links.
  band: { rating: 'RP', ratingLine: 'Rating pending', platforms: 'Platforms', copyright: (n) => `© 2026 ${n}`, language: 'Language', languageNow: 'English' },
  sign: { field: 'Email', placeholder: 'Your email', call: 'Sign up', note: 'Kept on this device. Nothing is sent.', saved: 'Saved on this device. Nothing is sent.', bad: 'That address looks incomplete.' },
};

// ---- legal pages (short, true, plain) -------------------------------------------------------------------------------
export const LEGAL = {
  privacy: {
    title: 'Privacy',
    body: (n) => [
      `${n} is a concept for a racing game. This site is a presentation of it.`,
      'This site collects nothing. No form on it sends anything: there is no newsletter, no analytics, no advertising and no tracking of any kind.',
      'It sets no cookies. The browser drive remembers two settings in your browser’s local storage, whether its sound is muted and the racer’s colours (the paint shop’s choice is the same setting). The pre-order and the sign-up at the foot of the page keep what you choose or type in the same storage on this device. Nothing leaves your device.',
      'The wishlist keeps what you choose in this browser’s storage on this device. It sends nothing; clearing this site’s data removes it.',
      'The pass is made in your browser from what you type. It is never sent anywhere; the download is made on your device.',
      'The pages are served as plain files. The server that delivers them may keep the ordinary request logs any web server keeps (address, time, page); they are not used to identify anyone.',
    ],
  },
  terms: {
    title: 'Terms',
    body: (n) => [
      `${n} is a concept for a racing game, not a released product. Nothing on this site is an offer to sell anything: a pre-order here only keeps your choice on this device, takes no payment and sends nothing. The editions, prices and the date shown are those of the concept and may change.`,
      'The figures on the page come from the concept’s own data: its circuit and its racer. They describe the concept, not a guarantee of a finished game.',
      'The browser drive is an early technical piece. It may not run on every device; use it at your own risk of a warm laptop.',
      `The pictures and code of this site belong to the makers of ${n}. The typefaces are used under the SIL Open Font License; three.js and Lenis under the MIT licence.`,
      'You may share the pass you make.',
    ],
  },
  // the page at an address the site does not have (404.html)
  missing: {
    title: 'Off the circuit',
    body: () => ['There is no page at this address. It may have moved, or the link was mistyped.'],
  },
  back: 'Back to the site',
};

// ---- the paint shop (r13c, src/sections/paint.js): the racer live on the hangar's turntable, six liveries ------------------
// after: the section it follows. Each livery id is one of the drive's (drive/game/looks.js, where its paint is defined);
// the choice is kept on this device for the drive. name: as the drive's own livery menu calls it. chip: the swatch shown
// until the small racers are drawn.
export const PAINT = {
  after: 'lap',
  kicker: 'Paint shop',
  headline: 'Choose its *paint*',
  line: 'Six liveries. The one you choose is the one you drive here.',
  kept: 'Kept on this device for the drive.',
  first: 'bone',
  liveries: [
    { id: 'black', name: 'Black', chip: '#0b0b0c' },
    { id: 'bone', name: 'Bone', chip: '#d8d0c0' },
    { id: 'sodium', name: 'Sodium', chip: '#e9a23b' },
    { id: 'red', name: 'Deep red', chip: '#7a1018' },
    { id: 'ice', name: 'Ice', chip: '#d7e4ea' },
    { id: 'magenta', name: 'Magenta', chip: '#c0187a' },
  ],
  alt: 'The racer on the hangar’s turntable, on the wet floor under the roof lights, in the livery chosen.',
};

// ---- editions and pre-order (r13c; r18b: the store alone, src/sections/store.js): three editions. SAMPLE CONTENT, editable: the editions, their contents, prices, currency and the date are written as real copy
// but are placeholders until the game has them. Pre-ordering here only keeps the choice on this device: nothing is sent,
// there is no payment. livery: the racer on the plinth (a livery id of drive/game/looks.js).
export const EDITIONS = {
  after: 'trailer',   // (r18: after the trailer; before, after the modes)
  kicker: 'Editions and pre-order',
  headline: 'Coming *12 March* 2027',
  currency: '$',
  call: 'Pre-order',
  chosen: 'Pre-ordered',
  saved: 'Saved on this device. Nothing is sent.',
  items: [
    { id: 'standard', name: 'Standard', price: '24.99', livery: 'bone', lines: ['The game', 'The harbour circuit', 'Six liveries'] },
    { id: 'owl', name: 'Night Owl', price: '34.99', livery: 'black', lines: ['The game and its soundtrack', 'The Night Owl pass, engraved', 'Two night liveries'] },
    { id: 'hangar', name: 'Hangar', price: '44.99', livery: 'graphite', lines: ['Everything in Night Owl', 'The hangar as your garage', 'The art book, digital'] },
  ],
  alt: 'Three racers on three plinths in the dark hangar, each under its own light from the roof: bone, black and graphite.',
  // r18, the store: a cover per edition (public/editions/<id>.webp, tools/gamesite/edition-covers.mjs),
  // a platform picker (GAME.platforms; kept on this device), each edition's price and Pre-order, and what each includes
  store: {
    kicker: 'Pre-order', headline: 'Choose your *edition*', platform: 'Platform', for: 'For', included: 'What is included',
    yes: 'Included', no: 'Not included',
    note: 'Pre-ordering here keeps your choice on this device. Nothing is sent and nothing is charged.',
    cover: (name) => `The ${name} edition's cover: a close-up of the racer in the hangar under the edition's name.`,
  },
  compare: [
    { line: 'The game', in: ['standard', 'owl', 'hangar'] },
    { line: 'The harbour circuit', in: ['standard', 'owl', 'hangar'] },
    { line: 'Six liveries', in: ['standard', 'owl', 'hangar'] },
    { line: 'The soundtrack', in: ['owl', 'hangar'] },
    { line: 'The Night Owl pass, engraved', in: ['owl', 'hangar'] },
    { line: 'Two night liveries', in: ['owl', 'hangar'] },
    { line: 'The hangar as your garage', in: ['hangar'] },
    { line: 'The art book, digital', in: ['hangar'] },
  ],
};

// ---- garage notes (r13c, src/sections/notes.js): three dated entries, the newest first and twice as wide. SAMPLE CONTENT,
// editable: the dates and lines are written as real notes but are placeholders. src: the picture (the racer only, each a
// close-up shown nowhere else on the page: public/notes/, 1600 x 1000). date: [day, 'Mon yyyy'].
export const NOTES = {
  after: 'editions',
  // (r18b: build news, from the game's own build history, newest first; each picture a frame of
  // real gameplay shown nowhere else on the page: public/notes/build-*.webp, 1600 x 1000)
  kicker: 'Build notes',
  headline: 'Latest from the *track*',
  items: [
    { id: 'start', date: ['30', 'Nov 2026'], src: 'notes/build-race-start.webp', focus: [0.3, 0.5, 1.3], line: 'A new race start: the circuit\u2019s card, three shots over the grid, then the lights.', alt: 'In the game: the grid from above at night in the rain, seven racers lined up under the start gantry and its lights.' },
    { id: 'items', date: ['26', 'Nov 2026'], src: 'notes/build-items.webp', line: 'Items on the track: pulse, overdrive, flare and shield, and a drift you can charge.', alt: 'In the game: the leading racer under the bubble of its shield on a wet bend.' },
    { id: 'rivals', date: ['26', 'Nov 2026'], src: 'notes/build-rivals.webp', line: 'Six rivals with a passing line, and nitro earned by drifting and slipstreaming.', alt: 'In the game: the pack side by side through a wet corner under the street lights.' },
  ],
};

// ---- the trailer (r18, src/sections/trailer.js): a cut of the game's own footage, full width, behind a play control.
// Today the cut is an edit list over the journey's takes the page already ships (no new bytes): each shot is a take
// (public/clips/<clip>.<codec>.mp4) from `in` to `out` seconds at `rate`, or a title card held `dur` seconds; cuts are
// hard, cards dip to black. To swap in an encoded trailer (for example a cut of the game's own capture), put the file
// under public/trailer/ and set `src` (and `poster`, a still under public/trailer/); the edit list is then ignored.
// The takes carry no sound, so neither does this cut.
export const TRAILER = {
  after: 'modes',
  kicker: 'Trailer',
  headline: 'After dark on the *harbour*',
  play: 'Play the trailer', pause: 'Pause the trailer', again: 'Watch again', buy: 'Pre-order',
  soundOn: 'Sound on', soundOff: 'Sound off',   // (r18-fix: the encoded trailer's sound control)
  // (r19: a 16 s promo of the game's own captures, tools/gamesite/promo/: cut.py (quick cuts on a 140 BPM grid, slams,
  // speed ramps, flashes), score.py (the score made for it, under the game's sound), slams.mjs; AV1 1080p30 and H.264 720p30)
  src: { av1: 'trailer/night-circuit-trailer.av1.mp4', h264: 'trailer/night-circuit-trailer.h264.mp4' }, poster: 'trailer/poster.avif',
  posterShot: { clip: 'J5b', at: 13.6 },
  cut: [
    { clip: 'J1', in: 0, out: 3.9, rate: 0.8 },
    { card: ['One seat', 'Two pods, no wheels'], dur: 1.8 },
    { clip: 'J2', in: 0.6, out: 3.9, rate: 1 },
    { clip: 'J3', in: 0.4, out: 4.9, rate: 1 },
    { clip: 'J4', in: 0.8, out: 4.9, rate: 1.25 },
    { card: ['The harbour circuit', 'circuitLength'], dur: 1.8 },
    { clip: 'J5a', in: 0, out: 5.9, rate: 1.5 },
    { clip: 'J5b', in: 0, out: 13.9, rate: 2 },   // (r18 grade: J5b holds 420 frames on the 30 fps timebase, 14 s for the 7 s move)
    { end: true, dur: 3.6 },
  ],
};
