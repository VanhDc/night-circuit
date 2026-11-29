// Serves the built site and nothing else: no forms, no endpoints, no cookies, no logging of visitors.
//   npm run build && npm start
// Settings come from the environment:
//   PORT      the port to listen on (default 8080)
//   SITE_URL  the site's public address, e.g. https://example.com (default http://localhost:PORT); it goes into the
//             pages' canonical and share links
import express from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const port = Number(process.env.PORT) || 8080;
const site = (process.env.SITE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
const root = join(fileURLToPath(new URL('.', import.meta.url)), process.env.SITE_DIST || 'dist');
// without a build there is nothing to serve: say so in one line and stop (the host's log shows it last)
if (!existsSync(join(root, 'index.html'))) {
  console.error(`No built site in ${root}: run npm run build first, or check SITE_DIST.`);
  process.exit(1);
}

// the HTML pages with the address filled in, read once at start
const pages = new Map();
for (const name of ['index', 'privacy', 'terms']) {
  const file = join(root, `${name}.html`);
  if (existsSync(file)) pages.set(name, readFileSync(file, 'utf8').replaceAll('%SITE_URL%', site));
}

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()' });
  next();
});
app.get(['/', '/index.html', '/privacy', '/privacy.html', '/terms', '/terms.html'], (req, res) => {
  const name = req.path.replace(/^\/|\.html$/g, '') || 'index';
  res.set('Cache-Control', 'no-cache').type('html').send(pages.get(name));
});
app.use(express.static(root, {
  setHeaders(res, path) {
    if (/[\\/]assets[\\/]/.test(path)) res.set('Cache-Control', 'public, max-age=31536000, immutable'); // content-hashed
    else res.set('Cache-Control', 'public, max-age=86400');                                                // media, fonts, data
  },
}));
app.use((req, res) => res.status(404).type('text/plain').send('Not found'));
app.listen(port, () => console.log(`serving ${root} on ${site} (port ${port})`));
