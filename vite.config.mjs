// Vite: three pages (index, privacy, terms). Their markup is rendered at build time from src/content.js, so the
// static HTML already carries every word. The stage (site.config.js) decides which style sheets and behaviour the page
// has; SITE_STAGE=<n> overrides it for a review build of an earlier stage.
import { defineConfig } from 'vite';
import { resolve, relative, join, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const here = (p) => resolve(import.meta.dirname, p);
const fresh = (p) => import(pathToFileURL(here(p)).href + `?t=${Date.now()}`);

// the version id in each page's source (a comment under the doctype): the round (site.config.js) and the source's
// commit where it is a git checkout; the dev server says dev, and wip when the tree has changes since that commit.
// SITE_VERSION overrides it.
async function versionId(dev) {
  if (process.env.SITE_VERSION) return process.env.SITE_VERSION;
  const { round = '' } = await fresh('site.config.js');
  const { execFileSync } = await import('node:child_process');
  const git = (...a) => { try { return execFileSync('git', a, { cwd: here('.'), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
  const commit = git('rev-parse', '--short', 'HEAD');
  const wip = dev && git('status', '--porcelain', '--', '.').split('\n').some((l) => l && !/ review\//.test(l)) ? ' wip' : '';
  return [dev ? 'dev' : 'build', round, commit && `${commit}${wip}`].filter(Boolean).join(' ');
}

function pages() {
  return {
    name: 'render-pages',
    transformIndexHtml: {
      order: 'pre',
      async handler(html, ctx) {
        // (r12e: on the dev server through its own module graph, which drops a changed file and everything that imports
        // it; a plain import with a query on markup.js alone kept content.js and the data from the server's first load,
        // so the live page went stale, then failed once markup asked for a name that copy did not have)
        const { render } = ctx.server ? await ctx.server.ssrLoadModule('/src/markup.js') : await fresh('src/markup.js');
        const { stage } = await fresh('site.config.js');
        const page = (ctx.filename || ctx.path || '').split(/[\\/]/).pop().replace('.html', '') || 'index';
        const id = await versionId(!!ctx.server);
        return render(html, page, Number(process.env.SITE_STAGE ?? stage)).replace(/^(<!doctype html>)/i, `$1\n<!-- ${id} -->`);
      },
    },
    handleHotUpdate({ file, server }) {
      if (/src[\\/](content|markup|figures)\.js$|src[\\/]data[\\/]|site\.config\.js$/.test(file)) server.ws.send({ type: 'full-reload' });
    },
  };
}

// files a stage does not use are not shipped: from stage 1 the first stage's two faces (and Archivo's licence)
function stageFiles() {
  let outDir = '';
  return {
    name: 'stage-files',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    async closeBundle() {
      const { stage } = await fresh('site.config.js');
      if (Number(process.env.SITE_STAGE ?? stage) < 1) return;
      const { rmSync } = await import('node:fs');
      // (r13b: Archivo is the page's family from stage 1, so its licence ships)
      for (const f of ['fonts/display.woff2', 'fonts/text.woff2']) rmSync(resolve(outDir, f), { force: true });
    },
  };
}

// r13f: every take, still and plate carries its content's hash as a query (?v=), so a file rendered again is a new URL
// and no browser can show a copy it kept of the old one (a review pane played the old J1 after it was replaced). The
// page's code reads the hashes from 'virtual:media' (src/media.js ver()); the pages' own <img> sources are rewritten
// here. On the dev server a changed file gets its new hash and the open pages reload.
function mediaVersions() {
  const pub = here('public'), DIRS = ['clips', 'stills', 'landings', 'notes', 'drive', 'fonts', 'lap', 'trailer'], ID = '\0virtual:media';   // (r17 merge: lap/ for the lap's landmarks.glb)
  const map = new Map();
  const key = (abs) => relative(pub, abs).split(sep).join('/');
  const put = (abs) => { try { map.set(key(abs), createHash('sha1').update(readFileSync(abs)).digest('hex').slice(0, 10)); } catch { map.delete(key(abs)); } };
  const walk = (dir) => { let es = []; try { es = readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = join(dir, e.name); if (e.isDirectory()) walk(p); else put(p); } };
  const scan = () => { map.clear(); for (const d of DIRS) walk(join(pub, d)); };
  const ours = (abs) => abs.startsWith(pub + sep) && DIRS.includes(key(abs).split('/')[0]);
  return {
    name: 'media-versions',
    buildStart() { scan(); },
    resolveId(id) { return id === 'virtual:media' ? ID : null; },
    load(id) { return id === ID ? `export default ${JSON.stringify(Object.fromEntries(map))};` : null; },
    configureServer(server) {
      scan();
      let t = null;
      const on = (abs) => {
        if (!ours(abs)) return;
        if (existsSync(abs)) put(abs); else map.delete(key(abs));
        clearTimeout(t);
        t = setTimeout(() => { const m = server.moduleGraph.getModuleById(ID); if (m) server.moduleGraph.invalidateModule(m); server.ws.send({ type: 'full-reload' }); }, 400);
      };
      server.watcher.on('change', on); server.watcher.on('add', on); server.watcher.on('unlink', on);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(/(src|href|data-src)="(\.?\/?)((?:clips|stills|landings|notes|drive)\/[^"?#]+)"/g, (m, a, pre, p) => (map.has(p) ? `${a}="${pre}${p}?v=${map.get(p)}"` : m));
      },
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  publicDir: 'public',
  plugins: [pages(), stageFiles(), mediaVersions()],
  server: { host: '127.0.0.1', port: 5313, strictPort: true },
  preview: { host: '0.0.0.0', port: 5313, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: { index: here('index.html'), privacy: here('privacy.html'), terms: here('terms.html') } },
  },
});
