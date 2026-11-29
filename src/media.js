// r13f: a take's, a still's or a plate's URL with its content's hash (virtual:media, from vite.config.mjs), so a file
// rendered again is a new URL: no browser shows a copy it kept of the old one. Paths are the public folder's
// ('stills/J1-k2.avif'); anything else (clip: references, data: and blob: URLs) passes through as it is.
import V from 'virtual:media';

export function ver(u) {
  if (typeof u !== 'string' || /^(clip|data|blob):/.test(u) || /[?&]v=/.test(u)) return u;
  const h = V[u.replace(/^\.?\//, '').split(/[?#]/)[0]];
  return h ? `${u}${u.includes('?') ? '&' : '?'}v=${h}` : u;
}
