// What the page has switched on. Raise it one step at a time; each step is one small change to the live page.
//   0  a simple first version: every section as a still, with its headline and one line; footer; legal pages
//   1  type and layout: the type scale, tight titles, one spacing step, a grid with one element that breaks out
//   2  scroll motion: the camera journey through the hangar, one clip per section, a still always first
//   3  the pointer light, each landing's light event, hover and focus states
//   4  phone and touch light (not yet)
//   5  the pass you make, the share card, the accessibility pass
//   6  the drive, behind its own click
export const stage = 6;
// the round this source is (it goes into the page's version id, vite.config.mjs)
export const round = 'r12f';
// the site's public address, written into the pages at build time (their canonical and share links) and into robots.txt
// and sitemap.xml; the host serves the built files as they are. SITE_URL=<address> overrides it for a build of another
// address (vite.config.mjs).
export const url = 'https://nightcircuitgame.com';
