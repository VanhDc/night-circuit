// Renders the pages' markup from content.js and the game's data at build time (vite.config.mjs), so the served HTML is
// complete before any script runs. The page is the same at every stage; a stage adds style sheets and behaviour
// (site.config.js). Each section is one picture with one headline and one line; the picture is the part of the racer
// the section is about (a still at stages 0 and 1; from stage 2 the camera journey lands on it).
import { GAME, META, NAV, HERO, JOURNEY, DRIVE, PASS, LAP, MODES, FOOTER, LEGAL, PAINT, EDITIONS, TRAILER } from './content.js';
import { PARTS, LABEL, FIG } from './figures.js';
import CLIPS from './journey/clips.json' with { type: 'json' };
import PLAN from './data/lap.json' with { type: 'json' };
import { paint, doors, editions, floorFooter, passLive, trailer } from './sections/markup.js';   // (r13c: the sections after the lap)

// a section's picture at stages 0 and 1 is the frame its journey lands on (the last key still of its last clip), so
// the words sit where they sit on the landing, and no second copy of the picture ships
const LAND = Object.fromEntries(JOURNEY.map((s) => { const c = CLIPS.clips.filter((x) => x.section === s.id).pop(); return [s.id, c ? `${c.id}-k${c.keys.length - 1}` : s.id]; }));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// a headline's two voices (r13b): the word it leans on is marked *so* in content.js and set in the name's cut
const hd = (s) => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>');
const N = GAME.name;

// style sheets by the stage that switches them on
const SHEETS = [[0, 'base'], [0, 'lap'], [1, 'type'], [1, 'layout'], [2, 'journey'], [3, 'light'], [3, 'ground'], [5, 'pass'], [6, 'drive'], [3, 'paint'], [3, 'doors'], [3, 'editions'], [5, 'lamp'], [3, 'floor'], [3, 'pass3d'], [3, 'motion'], [3, 'trailer'], [3, 'ui'], [3, 'loader'], [4, 'phone']];

// a figure: the value, its unit and what it measures
const fig = (k) => `<p class="fig"><span class="fig__v">${esc(PARTS[k][0])}</span><span class="fig__u">${esc(PARTS[k][1])}</span><span class="fig__k">${esc(LABEL[k])}</span></p>`;

// (r12a: the journey's stills ship as AVIF only; the hero's picture is WebP)
const still = (id, alt, first) =>
  `<figure class="sec__pic"><img class="sec__still" src="stills/${id}.${id === 'hero' ? 'webp' : 'avif'}" width="1920" height="1080" alt="${esc(alt)}" decoding="async"${first ? ' fetchpriority="high"' : ' loading="lazy"'}></figure>`;

// the bar: the name, the sections, Wishlist (a button that needs the page's script: hidden until src/nav.js shows it, and
// only where this browser can keep it)
function nav(stage) {
  return `<a class="skip" href="#${JOURNEY[0].id}">${esc(NAV.skip)}</a>
<header class="nav">
  <a class="nav__name" href="#hero" aria-label="${esc(N)}, back to the top">${esc(N)}</a>
  <nav class="nav__links" aria-label="Sections">${NAV.links.map((l) => `<a href="${l.href}" data-nav="${l.id}">${esc(l.label)}</a>`).join('')}</nav>
  <div class="nav__end">
    <p class="nav__note" data-wish-note role="status" aria-live="polite"></p>
    <button class="nav__wish ui-btn ui-btn--primary ui-btn--sm" type="button" aria-pressed="false" data-wish hidden>${esc(NAV.wish)}</button>
  </div>
</header>`;
}

// (r09b1: from stage 2 the stack shows the pictures and these stills are never seen, so even the hero's waits to be
// laid out, which it never is there: the first load no longer fetches it)
function hero(stage) {
  return `<section id="hero" class="sec hero" data-section="hero" data-layout="poster" aria-labelledby="hero-title">
  <div class="sec__pin">
    ${still('hero', HERO.alt, stage < 2)}
    <div class="sec__copy">
      <div class="hero__behind"><div class="hero__plane"><h1 class="title" id="hero-title" data-name="${esc(HERO.headline)}">${HERO.headline.split(' ').map((w) => `<span class="title__w"><span>${esc(w)}</span></span>`).join(' ')}</h1></div></div>
      <p class="line">${esc(HERO.line)}</p>
      <div class="hero__call">
        <div class="hero__btns"><a class="ui-btn ui-btn--primary ui-btn--lg" href="${HERO.buyHref}">${esc(HERO.buy)}</a><a class="ui-btn ui-btn--lg ui-btn--play" href="${HERO.watchHref}" data-trailer-open>${esc(HERO.watch)}</a></div>
        <p class="hero__meta"><span class="hero__date"><span class="hero__k">${esc(HERO.dateLabel)}</span> ${esc(GAME.date)}</span><span class="hero__plats"><span class="sr-only">${esc(HERO.platformsLabel)}: </span>${GAME.platforms.map((p) => `<span class="plat">${esc(p)}</span>`).join('<span class="sr-only">, </span>')}</span></p>
      </div>
    </div>
  </div>
</section>`;
}

function part(s, stage) {
  const drive = s.id === 'circuit' && stage >= 6
    ? `<div class="drive" data-drive>
        <button class="go ui-btn ui-btn--primary" type="button" data-drive-go>${esc(DRIVE.drive)}</button>
        <p class="note" data-drive-note data-no-drive="${esc(DRIVE.noDrive)}">${esc(DRIVE.note)}</p>
      </div>` : '';
  return `<section id="${s.id}" class="sec part" data-section="${s.id}" data-layout="${s.layout}" data-landing="${s.landing}" aria-labelledby="${s.id}-title">
  <div class="sec__pin">
    ${still(LAND[s.id], s.alt, false)}
    <div class="sec__copy">
      ${s.kicker ? `<p class="ui-eyebrow">${esc(s.kicker)}</p>` : ''}
      <h2 class="hd" id="${s.id}-title">${hd(s.headline)}</h2>
      <p class="line">${esc(s.line)}</p>
      ${s.figure ? fig(s.figure) : ''}
      ${drive}
    </div>
    ${s.id === 'circuit' && stage >= 6 ? '<div class="drive__mount" data-drive-mount></div><button class="drive__close" type="button" data-drive-close hidden>' + esc(DRIVE.close) + '</button>' : ''}
  </div>
</section>`;
}

function pass(stage) {
  const make = stage >= 5;
  return `<section id="pass" class="sec pass" data-section="pass" data-layout="pit" aria-labelledby="pass-title">
  <div class="sec__pin"><div class="pass__frame">
  <div class="pass__view" data-pass-view>
    <img class="pass__card" src="stills/pass.webp" width="920" height="620" alt="${esc(PASS.alt(PASS.placeholder))}" loading="lazy" decoding="async">
    <span class="pass__name" aria-hidden="true">${esc(N)}</span><span class="pass__kind" aria-hidden="true">${esc(GAME.kind)}</span><span class="pass__call" aria-hidden="true">${esc(PASS.placeholder)}</span>
    ${make ? '<canvas class="pass__flat" width="1080" height="684" aria-hidden="true"></canvas>' : ''}
  </div>
  <div class="sec__copy pass__copy">
    <h2 class="hd" id="pass-title">${hd(PASS.headline)}</h2>
    <p class="line">${esc(PASS.line)}</p>
    ${make ? `<form class="pass__form" data-pass-form autocomplete="off" novalidate>
      <label class="sr-only" for="callsign">${esc(PASS.field)}</label>
      <input id="callsign" name="callsign" data-pass-name maxlength="12" spellcheck="false" autocapitalize="characters" placeholder="${esc(PASS.placeholder)}">
      <button class="go" type="submit" data-pass-dl>${esc(PASS.download)}</button>
    </form>` : ''}
  </div>
  </div></div>
</section>`;
}

// the harbour circuit (r12e): the whole lap as one line from the game's track, as the race start's aerial sees it (from
// further back), its three places with a card each beside its stretch, the lap's metres. The plan is complete in the
// markup (the line drawn, the cards up, 2,349 m): src/lap.js draws it again by the scroll from stage 2
function lap() {
  const [W, H] = PLAN.vb, P = PLAN.pts;
  const d = (pts) => pts.map((q, i) => `${i ? 'L' : 'M'}${q[0]} ${q[1]}`).join('');
  const seg = ([a, b]) => d(P.filter((q) => q[2] >= a && q[2] <= b));
  const pc = (v, of) => `${((v / of) * 100).toFixed(2)}%`;
  const total = PARTS.circuitLength;
  return `<section id="lap" class="lap" data-section="lap" aria-labelledby="lap-title">
  <div class="lap__pin"><div class="lap__stage">
    <div class="lap__copy">
      <h2 class="hd" id="lap-title">${hd(LAP.headline)}</h2>
      <p class="line">${esc(LAP.line(FIG))}</p>
      <p class="lap__count"><span class="lap__m" data-lap-m aria-hidden="true">${esc(total[0])}</span><span class="lap__u" aria-hidden="true">${esc(total[1])}</span><span class="sr-only">${esc(FIG.circuitLength)}, ${esc(LAP.count)}</span></p>
    </div>
    <svg class="lap__plan lap__relief" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false">
      <defs><filter id="lap-relief" x="-4%" y="-6%" width="108%" height="112%" color-interpolation-filters="sRGB">
        <feGaussianBlur in="SourceAlpha" stdDeviation="4.5" result="b"/>
        <feSpecularLighting in="b" surfaceScale="6" specularConstant=".7" specularExponent="18" lighting-color="#a9c4d4" result="s"><feDistantLight azimuth="230" elevation="34"/></feSpecularLighting>
        <feComposite in="s" in2="SourceAlpha" operator="in" result="sp"/>
        <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="sp"/></feMerge>
      </filter></defs>
      <path class="lap__kerb" d="${d(P)}"/><path class="lap__road" d="${d(P)}" filter="url(#lap-relief)"/>
    </svg>
    <svg class="lap__plan" viewBox="0 0 ${W} ${H}" data-tight="${PLAN.tight.join(' ')}" style="--tight:${PLAN.tight[2]} / ${PLAN.tight[3]}" role="img" aria-label="${esc(LAP.alt)}" focusable="false">
      <path class="lap__map" d="${d(P)}"/>
      <g class="lap__piers">${PLAN.piers.map(([x1, y1, x2, y2, s]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" data-s="${s}"/>`).join('')}</g>
      <defs><radialGradient id="lap-tip"><stop offset="0" stop-color="#e2fbfd" stop-opacity=".95"/><stop offset=".22" stop-color="#7fdde5" stop-opacity=".55"/><stop offset=".55" stop-color="#59d0da" stop-opacity=".16"/><stop offset="1" stop-color="#59d0da" stop-opacity="0"/></radialGradient></defs>
      <path class="lap__lit" d="${d(P)}"/>
      <circle class="lap__tip" r="46" cx="0" cy="0" fill="url(#lap-tip)"/>
      <path class="lap__glow" d="${d(P)}"/>
      <path class="lap__route" d="${d(P)}"/>
      ${LAP.places.map((pl) => `<path class="lap__stretch" data-place="${pl.id}" d="${seg(PLAN.places[pl.id].range)}"/>`).join('')}
      <line class="lap__start" x1="${PLAN.start[0]}" y1="${PLAN.start[1]}" x2="${PLAN.start[2]}" y2="${PLAN.start[3]}"/>
      <circle class="lap__head" r="6" cx="0" cy="0"/>
    </svg>
    <ul class="lap__cards">${LAP.places.map((pl) => { const c = PLAN.places[pl.id].card; return `
      <li class="lap__card" data-place="${pl.id}" style="--x:${pc(c[0], W)};--y:${pc(c[1], H)}"><h3 class="lap__name">${esc(pl.name)}</h3><p class="lap__fig"><span class="lap__v">${esc(PARTS[pl.id][0])}</span><span class="lap__u">${esc(PARTS[pl.id][1])}</span></p></li>`; }).join('')}
    </ul>
  </div></div>
</section>`;
}

// the modes (r12f): two panels side by side, each a picture with its name and line under it (never on it); the drive's
// panel leads to the race start, where the drive opens
function modes() {
  return `<section id="modes" class="modes" data-section="modes" aria-labelledby="modes-title">
  <h2 class="hd modes__title" id="modes-title">${hd(MODES.headline)}</h2>
  <ul class="modes__list">${MODES.modes.map((m) => `
    <li class="mode" data-mode="${m.id}">
      <figure class="mode__pic"><img src="stills/${m.still}.avif" width="1920" height="1080" alt="${esc(m.alt)}" loading="lazy" decoding="async"></figure>
      <h3 class="mode__name">${esc(m.name)}</h3>
      <p class="mode__line">${esc(m.line)}</p>
      ${m.call ? `<p class="mode__call"><a class="go" href="${m.href}">${esc(m.call)}</a><span class="mode__note">${esc(m.note)}</span></p>` : ''}
    </li>`).join('')}
  </ul>
</section>`;
}

function footer() {
  return `<footer id="footer" class="foot" data-section="footer" data-layout="index">
  <p class="foot__name" aria-label="${esc(N)}"><span aria-hidden="true">${esc(N)}</span></p>
  <div class="foot__row">
    <p class="foot__kind">${esc(GAME.kind)}</p>
    <nav class="foot__links" aria-label="Site">${FOOTER.links.map((l) => `<a href="${l.href}">${esc(l.label)}</a>`).join('')}</nav>
  </div>
</footer>`;
}

function legal(kind) {
  const L = LEGAL[kind];
  return `<header class="lg-nav"><a class="lg-name" href="./">${esc(N)}</a><a href="./">${esc(LEGAL.back)}</a></header>
<main class="legal"><h1 class="legal__title">${esc(L.title)}</h1>${L.body(N).map((p) => `<p>${esc(p)}</p>`).join('')}</main>`;
}

// the stage's style sheets and the page's own address (%SITE_URL% is the site's address, written in by the build:
// vite.config.mjs, site.config.js url). The 404 page has no address of its own: no canonical or share link, not indexed.
function head(stage, page) {
  // the stage's faces, fetched early: stage 0 its plain pair, from stage 1 the type push (css/type.css)
  const fonts = (stage >= 1 ? ['ar-italic', 'ar-roman', 'nc-display', 'nc-mono'] : ['display', 'text']).map((f) => `<link rel="preload" href="./fonts/${f}.woff2" as="font" type="font/woff2" crossorigin>`).join('\n');
  const sheets = page === 'index' ? SHEETS.filter(([s]) => s <= stage).map(([s, f]) => `<link rel="stylesheet" href="./css/${f}.css" data-stage="${s}">`).join('\n')
    : `${stage >= 1 ? '<link rel="stylesheet" href="./css/type.css">\n' : ''}<link rel="stylesheet" href="./css/legal.css">`;
  if (page === '404') return `${fonts}\n${sheets}\n<meta name="robots" content="noindex">`;
  const url = page === 'index' ? '%SITE_URL%/' : `%SITE_URL%/${page}.html`;
  const share = stage >= 5 && page === 'index' ? `\n<meta property="og:image" content="%SITE_URL%/share.jpg">\n<meta name="twitter:card" content="summary_large_image">` : '';
  return `${fonts}
${sheets}
<link rel="canonical" href="${url}">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(page === 'index' ? META.share(N) : `${LEGAL[page].title} · ${N}`)}">
<meta property="og:description" content="${esc(META.description(N))}">${share}`;
}

// the sections after the journey's landings, each after the one its "after" names in content.js (r13a: the lap after the
// race start, the modes after the lap; the film's section is out of the page for now)
const AFTER = [{ id: 'lap', after: LAP.after, html: lap }, { id: 'paint', after: PAINT.after, html: paint }, { id: 'modes', after: MODES.after, html: doors }, { id: 'trailer', after: TRAILER.after, html: trailer }, { id: 'editions', after: EDITIONS.after, html: editions }];   // (r13c: the modes as two doors; modes() and css/modes.css unhooked)
const follow = (id) => AFTER.filter((x) => x.after === id).map((x) => x.html() + follow(x.id)).join('');

// (r19) the loading screen: over the page from its first paint until the 3D is made (src/loader.js); without scripts it
// is not there at all
const loader = () => `<div class="ld" id="loader" role="status" aria-live="polite" aria-label="Loading"><div class="ld__in"><p class="ld__name" aria-hidden="true">${esc(N)}</p><div class="ld__bar" aria-hidden="true"><span class="ld__fill"></span></div><p class="ld__pct"><span data-ld-pct>0</span>%</p></div></div><noscript><style>.ld{display:none}</style></noscript>`;

export function render(html, page, stage) {
  const kind = page === '404' ? 'missing' : page;   // (the 404 page is set as the legal pages are: LEGAL.missing)
  const title = page === 'index' ? META.title(N) : `${LEGAL[kind].title} · ${N}`;
  const body = page === 'index'
    ? `${stage >= 3 ? loader() : ''}${nav(stage)}<main id="page">${hero(stage)}${JOURNEY.map((s) => part(s, stage) + follow(s.id)).join('')}${stage >= 3 ? passLive() : pass(stage)}</main>${floorFooter()}`
    : legal(kind);
  return html
    .replace('<html lang="en"', `<html lang="en" data-stage="${stage}"`)
    .replace('<!--title-->', esc(title)).replace('<!--description-->', esc(META.description(N)))
    .replace('<!--head-->', head(stage, page)).replace('<!--page-->', body);
}
