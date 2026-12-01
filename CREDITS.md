# Credits

## Pictures
Every picture on the site is rendered from the game's own scenes (the hangar and its light passes, the circuit's baked
light and reflections) or drawn in code from the game's own data (the racer, the circuit flight, the pass). The circuit's
surfaces use Poly Haven scans under CC0 (https://polyhaven.com/license): asphalt_pit_lane (the road), concrete_wall_008
(barriers, walls, the tunnel), corrugated_iron_02 (cladding, containers) and concrete_floor_worn_001 (the ground).
The hangar's surfaces use Poly Haven scans under CC0 too: garage_floor, hangar_concrete_floor, metal_plate,
painted_metal_shutter, rusty_metal_02, blue_metal_plate, rusty_painted_metal and clean_asphalt (the wear on the
plain painted and bare steel, plastics and cable). The garage close-ups (not on this version of the page) use Poly Haven models under CC0, by
their authors: Barrel_01 (Jorge Camacho), barrel_03 (Serhii Khromov), cleaner_tin_01 (Tom Phillips), combination_wrench (BKS), lubricant_spray (James Ray Cock), measuring_tape_01 (Kuutti Siitonen), metal_jerrycan (Sean Buckley), metal_tool_chest (John Hutcheson, Yann Kervran), oil_tin (Niklas), plastic_crate_02 (Fabi_G), portable_welding_cart (Georgii Gorbunov), propane_tank (Slinc), small_lpg_tank (Ulan Cabanilla), small_oil_can_01 (Raven van de Werken).

## Type (SIL Open Font License 1.1)
- **Archivo**, Copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo): the name (the
  wordmark) in its italic (`ar-italic.woff2`, width 100 to 125, weight 500 to 800), reading in its roman (`ar-roman.woff2`,
  width 62 to 100, weight 400 to 700); until r18 also the headlines and figures; at the first stage only, `text.woff2`.
- **Anybody**, Copyright 2020 The Anybody Project Authors (https://github.com/Etcetera-Type-Co/Anybody): the page's
  display face from r18, headlines and figures in its extra-condensed upright caps (`nc-display.woff2`, width 50 to 100,
  weight 600 to 900); the drive's interface (`b-anybody-name.woff2`, pinned at width 150 and weight 820) and, at the first
  stage only, `display.woff2`.
- **Martian Mono**, Copyright 2021 The Martian Mono Project Authors (https://github.com/evilmartians/mono): the page's
  utility face from r18, the bar, labels, units and every control (`nc-mono.woff2`, weight 400 to 700).
- **Epilogue**, Copyright 2020 The Epilogue Project Authors (https://github.com/Etcetera-Type-Co/Epilogue): the drive's
  interface (`b-epilogue.woff2`, weight 350 to 500).

Self-hosted as WOFF2 in `public/fonts/`, all Modified Versions under the OFL. `b-anybody-name.woff2` and
`b-epilogue.woff2` were made from the variable files in google/fonts (`ofl/anybody`, `ofl/epilogue`): subset to Latin
plus the arrows U+2190 to U+2193, Anybody instanced at width 150 and weight 820, Epilogue limited to weight 350 to 500,
hinting removed. `ar-italic.woff2` and `ar-roman.woff2` were made the same way from `ofl/archivo` (Archivo-Italic[wdth,wght]
and Archivo[wdth,wght]), their axes limited as above (tools/gamesite/build-fonts.py in the source repository). `display.woff2` (Anybody 1.113) and `text.woff2` (Archivo 2.001) are variable Latin subsets of the
families' releases. `nc-display.woff2` is `display.woff2` with its axes limited (width 50 to 100, weight 600 to 900);
`nc-mono.woff2` is a Latin subset of Martian Mono with its weight limited to 400 to 700 (both with fontTools'
instancer). None of the four declares a Reserved Font Name, so the names stay. The full licence texts are
beside them (`public/fonts/OFL-*.txt`).

## Code
- **three.js** 0.186.1, MIT licence, Copyright 2010-2026 three.js authors (https://threejs.org).
- **meshoptimizer** decoder (bundled with three.js), MIT licence, Copyright 2016-2026 Arseny Kapoulkine.
- **Lenis** 1.3.26, MIT licence, Copyright 2024 darkroom.engineering.
- **Express** 5, MIT licence (the server).
- **Vite**, MIT licence (build only).

## The drive's effects, interface and sound
Generated in code for this site, no third-party images, models or recordings: the thruster glow, sparks, spray, rain,
lens drops, scrape marks and ripples are shaders (`drive/gfx/vfx/`); the game interface is DOM in the typefaces listed
below (`drive/ui/`); every sound is synthesized in the browser with the Web Audio API (`drive/ui/audio.js`).

- Type in the drive's interface: Epilogue and Anybody (Tyler Finck, Etcetera Type Co), both SIL Open Font License 1.1,
  subset WOFF2 files `public/fonts/b-epilogue.woff2` and `b-anybody-name.woff2`; licences beside them.

## The thrusters' blast (landing T)
The plume, its loop and its light are rendered for this site with the rest of the hangar (`public/landings/T/`). The hot
air's refraction and the words that shimmer and warm near it are our own shaders (`src/light/blast.js`), written for
this page. Ideas only, no code taken from either: the heat-distortion effect shown by Codrops (Lucas Bebber,
"HeatDistortionEffect") and the text effects of Blotter (Bradley Griffith).

## The ground (r13b)
`src/light/ground.js` is our own GLSL, written for this page. Studied for the ideas only, no code taken: webgl-noise
(Ashima Arts and Stefan Gustavson, MIT), glsl-film-grain (Matt DesLauriers, MIT) and Paper Shaders' god rays (Paper,
Apache-2.0). Its integer hash follows Chris Wellons' lowbias32 (hash-prospector, public domain).

## The 3D name (r13c)
`public/fonts/ar-name.typeface.json` is Archivo Italic (OFL 1.1, Copyright 2020 The Archivo Project Authors) instanced at
width 125 and weight 800 from the page's own subset and written as outlines for three.js (MIT) by
`tools/gamesite/typeface.py` in the source repository; the licence is `public/fonts/OFL-archivo.txt`.
