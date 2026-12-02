# Launch page

A one-page launch site for an anti-gravity night racing game, in five parts: the hangar in the dark (the pointer is a
work lamp), the machine (the racer you turn by scrolling), the circuit (a flight over it to the start grid), the drive
(the game in the browser) and the pass (a metal card engraved with your callsign). Static files after the build; a
small Express server serves them.

## Run

```bash
npm install
npm run dev        # http://127.0.0.1:5313 (live reload)
npm run build      # -> dist/
npm run preview    # serves dist/ on 5313 (check the build, not the dev server)
npm start          # Express: serves dist/ on PORT (default 8080)
```

Node 20 or newer.

## Change the words

Everything you read on the page is in `src/content.js`:

- `GAME.name`: the game's name. It appears nowhere else (title, nav, footer, legal pages and the pass all read it).
- One block per section: `HERO`, `MACHINE`, `CIRCUIT`, `DRIVE`, `PASS`, `FOOTER`; the legal pages: `LEGAL`.

- The sections after the lap (r13c): `PAINT` (the paint shop), `MODES` (the two doors), `EDITIONS`, `NOTES` (garage
  notes) and `FOOTER.sign`. **Sample content, editable:** the editions, their contents, prices, currency and the date in
  `EDITIONS`, and the dates and lines in `NOTES`, are written as real copy but are placeholders until the game has them.

Figures (the racer's length, the lap length, the reference lap time) are not typed anywhere: they come from
`src/data/figures.json`, written from the game's own data, and are formatted in `src/figures.js`.

## The site's address

`url` in `site.config.js` (the `SITE_URL` environment variable overrides it at build time) is written into the pages by
the build: the canonical link, `og:url` and `og:image`, `robots.txt` and `sitemap.xml`. The build fails if any page
still carries the placeholder. `server.js` answers an unknown address with `404.html`; a static host should be pointed
at that page too.

## Sign-up

The site collects nothing: there is no form that sends anything, no endpoint, no cookie. The footer's sign-up and the
editions' Pre-order (r13c, `src/sections/floor.js`, `src/sections/editions.js`) keep what is typed or chosen in this
browser's local storage only and say so; nothing is sent. Wiring a real list or store is a change to those two files,
`FOOTER.sign` and `EDITIONS` in `src/content.js`, the privacy copy in `LEGAL.privacy`, and a route in `server.js`.
Update the privacy page first.

## How the page is built

- `index.html`, `privacy.html`, `terms.html`: shells; their markup is rendered at build time by `src/markup.js` from
  `src/content.js`, so the HTML carries all copy before any script runs.
- `css/tokens.css` (colour, type) and `css/site.css`.
- `src/main.js`: boot, the one scroll clock, the page contract. `src/sections/*.js`: one module per section.
- `src/relight.js`: the hero lamp. One WebGL2 program lights the hangar from the render's passes in
  `public/relight/` (contract in `view.json`; `public/relight/3840/` is the sharper set, loaded only for wide canvases).
- `src/stage.js` and `src/stage/`: the one 3D canvas behind the page (three.js): the racer (`machine.js`), the circuit
  flight (`circuit.js`, drawn by the drive's own renderer in `drive/gfx/`) and the card (`card.js`). `src/look.js`: the
  grade and the colours of the lights for every 3D view.
- `drive/`: the browser drive. `mount(element, options)` in `drive/index.js`; its assets are in `public/drive/`.
- Without WebGL (or with `?gl=0`) every section shows a still (`public/posters/`) and the pass is drawn flat.

## URL switches (for checking frames)

`freeze=1` (stop the clock), `t=` (clock seconds), `p=` (page progress 0..1), `at=<section>:<0..1>`, `px=` `py=`
(pointer 0..1), `intro=0`, `q=low`, `gl=0` (no WebGL), `ui=0` (no nav), `motion=reduce`, `lamp=0`.
`window.__tpl` exposes `ready`, `frames`, `errors`, `set({ at, p, t, px, py })`, `state()` and `contexts()`.

## Browsers

Desktop Chrome, Edge, Firefox and Safari. The lamp, the racer, the circuit and the card need WebGL2; without it the page
shows the same parts as stills. Reduced motion shows every section settled.
