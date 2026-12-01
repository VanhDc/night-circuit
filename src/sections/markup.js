// The markup of the sections after the journey (r13c), rendered at build time with the rest (src/markup.js, in Node: no
// DOM, no three.js here). Every word comes from src/content.js. Each section is complete without its script: the words,
// the controls and a still or a plain ground; src/sections/index.js brings the stage to them.
import { PAINT, MODES, EDITIONS, NOTES, FOOTER, GAME, PASS } from '../content.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hd = (s) => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>');

// your pass (r13h): the words at the upper left; the pass stands in the pit lane on the stage (the area over it turns it);
// the making beside it at the right as one block: callsign, number, livery, turn over and Download. Without the stage the
// still of the pass stands in its place
export function passLive() {
  const first = PAINT.liveries.find((l) => l.id === PAINT.first) ?? PAINT.liveries[0];
  return `<section id="pass" class="pz" data-section="pass" aria-labelledby="pass-title">
  <div class="pz__head">
    <p class="ui-eyebrow">${esc(PASS.kicker)}</p>
    <h2 class="hd" id="pass-title">${hd(PASS.headline)}</h2>
    <p class="line">${esc(PASS.line)}</p>
  </div>
  <div class="pz__card" data-pz-card tabindex="0" role="img" aria-label="${esc(PASS.alt(PASS.placeholder))}. Drag to turn it, or press Enter to turn it over.">
    <img class="pz__still" src="stills/pass.webp" width="920" height="620" alt="" loading="lazy" decoding="async">
  </div>
  <form class="pz__make" data-pz-form autocomplete="off" novalidate>
    <div class="pz__row"><label class="pz__lab" for="pz-call">${esc(PASS.field)}</label>
      <div class="ui-field pz__field"><input class="pz__in pz__call" id="pz-call" data-pz-call maxlength="12" spellcheck="false" autocapitalize="characters" placeholder="${esc(PASS.placeholder)}"></div></div>
    <div class="pz__row"><label class="pz__lab" for="pz-num">${esc(PASS.number)}</label>
      <div class="pz__step ui-step"><button class="pz__sb" type="button" data-pz-step="-1" aria-label="${esc(PASS.number)} down">&minus;</button><input class="pz__in pz__num" id="pz-num" data-pz-num inputmode="numeric" maxlength="2" value="07"><button class="pz__sb" type="button" data-pz-step="1" aria-label="${esc(PASS.number)} up">+</button></div></div>
    <fieldset class="pz__row pz__livs"><legend class="pz__lab">${esc(PASS.livery)}</legend>
      <div class="pz__sws">${PAINT.liveries.map((l) => `<label class="pz__sw ui-swatch" style="--c:${esc(l.chip)}"><input type="radio" name="pz-liv" value="${esc(l.id)}" data-pz-liv${l.id === first.id ? ' checked' : ''}><span class="pz__dot ui-swatch__chip" aria-hidden="true"></span><span class="pz__ln">${esc(l.name)}</span></label>`).join('')}</div></fieldset>
    <div class="pz__acts"><button class="pz__turn ui-btn ui-btn--sm ui-toggle" type="button" data-pz-flip aria-pressed="false">${esc(PASS.turn)}</button><button class="ui-btn ui-btn--primary" type="submit" data-pz-dl>${esc(PASS.download)}</button></div>
    <p class="pz__note" data-pz-note role="status" aria-live="polite"></p>
  </form>
</section>`;
}

// the paint shop: the words at the upper left, the livery's name huge at the frame's foot, the six on a rail at the right
// (a radio group: one is chosen); the canvas of the stage draws the racer behind them
export function paint() {
  const first = PAINT.liveries.find((l) => l.id === PAINT.first) ?? PAINT.liveries[0];
  return `<section id="paint" class="paint" data-section="paint" data-first="${esc(first.id)}" aria-labelledby="paint-title">
  <div class="paint__pin">
    <div class="paint__copy">
      <p class="ui-eyebrow">${esc(PAINT.kicker)}</p>
      <h2 class="hd" id="paint-title">${hd(PAINT.headline)}</h2>
      <p class="line">${esc(PAINT.line)}</p>
    </div>
    <p class="paint__name" data-paint-name aria-hidden="true"><span class="paint__word">${esc(first.name.toUpperCase())}</span></p>
    <div class="paint__pick" role="radiogroup" aria-label="Livery">${PAINT.liveries.map((l) => `
      <button class="paint__chip" type="button" role="radio" aria-checked="${l.id === first.id}" data-livery="${esc(l.id)}" data-name="${esc(l.name)}" style="--c:${esc(l.chip)}"><span class="paint__swatch" aria-hidden="true"></span><span class="paint__label">${esc(l.name)}</span></button>`).join('')}
    </div>
    <p class="paint__note" data-paint-note data-kept="${esc(PAINT.kept)}" role="status" aria-live="polite"></p>
    <p class="sr-only">${esc(PAINT.alt)}</p>
  </div>
</section>`;
}

// the two doors (the modes): the screen split by one slanted seam, each door's word in the name's cut at its foot, one
// line under it; the stage draws the pictures and the seam (without it, the two pictures side by side)
export function doors() {
  return `<section id="modes" class="doors" data-section="modes" aria-labelledby="modes-title">
  <div class="doors__pin">
    <h2 class="sr-only" id="modes-title">${esc(MODES.headline.replace(/\*/g, ''))}</h2>
    ${MODES.modes.map((m, i) => `
    <div class="door door--${i ? 'b' : 'a'}" data-door="${esc(m.id)}" data-frame="${esc(JSON.stringify(m.frame ?? {}))}">
      <figure class="door__pic"><img src="stills/${esc(m.still)}.avif" width="1920" height="1080" alt="${esc(m.alt)}" loading="lazy" decoding="async"></figure>
      <div class="door__foot">
        <h3 class="door__word"><span>${esc(m.word.toUpperCase())}</span></h3>
        <p class="door__line">${esc(m.line)}</p>
        ${m.call ? `<p class="door__call"><a class="go" href="${esc(m.href)}">${esc(m.call)}</a><span class="door__note">${esc(m.note)}</span></p>` : ''}
      </div>
    </div>`).join('')}
  </div>
</section>`;
}

// the editions: three on their plinths (the stage draws the racers and their lights), each with its name and price, three
// lines and a pre-order that is kept on this device only; the date at the upper left
export function editions() {
  const E = EDITIONS;
  return `<section id="editions" class="eds" data-section="editions" aria-labelledby="editions-title">
  <div class="eds__pin">
    <p class="ui-eyebrow eds__eyebrow">${esc(E.kicker)}</p>
    <h2 class="hd eds__head" id="editions-title">${hd(E.headline)}</h2>
    <ul class="eds__list">${E.items.map((it) => `
      <li class="ed" data-ed="${esc(it.id)}">
        <div class="ed__top"><h3 class="ed__name">${esc(it.name)}</h3><p class="ed__price"><span class="ed__cur">${esc(E.currency)}</span><span class="ed__v">${esc(it.price)}</span></p></div>
        <ul class="ed__lines">${it.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <button class="go ui-btn${it.id === 'owl' ? ' ui-btn--primary' : ''} ed__go" type="button" data-ed-go aria-pressed="false" data-call="${esc(E.call)}" data-chosen="${esc(E.chosen)}">${esc(E.call)}</button>
      </li>`).join('')}
    </ul>
    <p class="eds__note" data-ed-note data-saved="${esc(E.saved)}" role="status" aria-live="polite"></p>
    <p class="sr-only">${esc(E.alt)}</p>
  </div>
</section>`;
}

// garage notes: the newest at the left, twice as wide as the two after it; the headline over the two; each date in the
// narrow figures under its picture, one line beside it
export function notes() {
  return `<section id="notes" class="notes" data-section="notes" aria-labelledby="notes-title"><div class="notes__pin">
  <p class="ui-eyebrow notes__eyebrow">${esc(NOTES.kicker)}</p>
  <h2 class="hd notes__head" id="notes-title">${hd(NOTES.headline)}</h2>
  ${NOTES.items.map((n, i) => `
  <article class="note note--${i ? 'small' : 'new'}" data-note="${esc(n.id)}" data-img="${esc(n.src)}">
    <figure class="note__pic"><div class="note__win"><img src="${esc(n.src)}" width="1920" height="1080" alt="${esc(n.alt)}" loading="lazy" decoding="async"><span class="note__band" aria-hidden="true"><span class="note__lit"></span></span></div></figure>
    <div class="note__copy"><p class="note__date"><span class="note__d">${esc(n.date[0])}</span><span class="note__m">${esc(n.date[1])}</span></p>
    <p class="note__line">${esc(n.line)}</p></div>
  </article>`).join('')}
</div></section>`;
}

// the footer, the name on the wet floor: the name standing on the floor line (the stage draws it, lit, with its reflection
// rippling under the pointer; without the stage it is the page's text), the row at the floor's edge: what this is, the
// sign-up kept on this device, the legal links
export function floorFooter() {
  const S = FOOTER.sign;
  return `<footer id="footer" class="foot floor" data-section="footer" data-layout="index">
  <p class="foot__name" aria-label="${esc(GAME.name)}"><span aria-hidden="true">${esc(GAME.name)}</span></p>
  <div class="foot__row">
    <p class="foot__kind">${esc(GAME.kind)}</p>
    <form class="foot__sign" data-sign novalidate>
      <label class="sr-only" for="sign-email">${esc(S.field)}</label>
      <div class="ui-combo foot__combo"><input id="sign-email" name="email" type="email" inputmode="email" autocomplete="email" spellcheck="false" placeholder="${esc(S.placeholder)}" data-sign-email>
      <button class="go ui-btn ui-btn--primary ui-btn--sm" type="submit">${esc(S.call)}</button></div>
      <p class="foot__signnote" data-sign-note data-note="${esc(S.note)}" data-saved="${esc(S.saved)}" data-bad="${esc(S.bad)}" role="status" aria-live="polite">${esc(S.note)}</p>
    </form>
    <nav class="foot__links" aria-label="Site">${FOOTER.links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join('')}</nav>
  </div>
</footer>`;
}
