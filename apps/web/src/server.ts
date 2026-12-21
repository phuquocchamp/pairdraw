import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetPath, BUNDLED, DEV_WEBAPP, getWebapp } from './assets.ts';

export const WEBAPP = DEV_WEBAPP;
export const PORT = Number(process.env.PAIRDRAW_WEB_PORT ?? 4803);
export const HOST = '127.0.0.1';

// Same-origin only. No unsafe-eval: editor load, drawing, menus and keys work without it
// (Mermaid, PlantUML and MathJax paths were not exercised).
const CSP = [
  "default-src 'self'",
  "connect-src 'self'",
  "script-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
].join('; ');

// Query defaults applied by redirect so that bootstrap.js sees them (isLocalStorage is read there).
// offline=1: no cloud clients, no plugins, no service worker, no remote fonts/libs.
// local=1: device (file) mode only, drops the Browser (localStorage) storage entries too.
// plugins=0 and pwa=0 repeat the same intent explicitly.
const DEFAULT_QUERY: Record<string, string> = {
  offline: '1',
  local: '1',
  plugins: '0',
  pwa: '0',
  splash: '0',
  noSaveBtn: '1',
  noExitBtn: '1',
  stealth: '1',
  ui: 'kennedy',
};

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

// Brand kit is read from assets/brand at runtime (served under /brand/). Other files: url path -> file, content type.
const ASSETS = assetPath.brandDir;
const BRAND: Record<string, [string, string]> = {
  '/favicon.ico': [join(ASSETS, 'favicon.ico'), MIME['.ico']],
  '/pairdraw-brand.css': [assetPath.webBrand('brand.css'), MIME['.css']],
  '/images/manifest.json': [assetPath.webBrand('manifest.json'), 'application/manifest+json'],
  '/pairdraw-manifest.json': [assetPath.webBrand('manifest.json'), 'application/manifest+json'],
  '/about.html': [assetPath.webBrand('about.html'), MIME['.html']],
  '/NOTICE.txt': [assetPath.notice, MIME['.txt']],
  '/licenses/drawio-LICENSE': [assetPath.drawioLicense, MIME['.txt']],
};

// Rewrites the static head and splash of drawio's index.html. Title and metas are replaced, not appended.
function brandIndex(html: string): string {
  return html
    .replace(/<title>[\s\S]*?<\/title>/, '<title>Pairdraw</title>')
    .replace(/<meta (name="Description"|name="Keywords"|itemprop=)[^>]*>/gi, '')
    .replace(/<meta name="theme-color"[^>]*>/, '<meta name="theme-color" content="#0E1116">')
    .replace(/<link rel="canonical"[^>]*>/, '')
        .replace(/<link rel="manifest"[^>]*>/, '<link rel="manifest" href="pairdraw-manifest.json">')
    .replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="favicon.ico" sizes="any"><link rel="icon" href="brand/png/icon-32.png" type="image/png" sizes="32x32"><link rel="icon" href="brand/png/icon-192.png" type="image/png" sizes="192x192">')
    .replace(/<link rel="apple-touch-icon"[^>]*>/, '<link rel="apple-touch-icon" href="brand/png/apple-touch-icon.png">')
    .replace(/<link rel="shortcut icon"[^>]*>/, '')
    .replace('</head>', '<link rel="stylesheet" type="text/css" href="pairdraw-brand.css"></head>')
    .replace(/<svg class="geSplashLogo"[\s\S]*?<\/svg>/, '<img class="geSplashLogo" src="brand/svg/mark.svg" alt="Pairdraw">')
    .replace(/<noscript>[\s\S]*?<\/noscript>/, '<noscript><h1>Pairdraw</h1><p>JavaScript is required.</p></noscript>');
}

const readText = (p: string) => readFile(p, 'utf8');

// DEFAULT_QUERY as a query string, for callers that build the editor URL themselves (the daemon).
export const EDITOR_QUERY = new URLSearchParams(DEFAULT_QUERY).toString();

// Request handler of the editor. Mounted by startServer (standalone) and by the daemon's HTTP server.
export async function handleRequest(req: IncomingMessage, res: ServerResponse, host = HOST): Promise<unknown> {
    try {
      const url = new URL(req.url ?? '/', `http://${host}`);
      const headers: Record<string, string> = {
        'Content-Security-Policy': CSP,
        'Cache-Control': 'no-store',
      };

      if (url.pathname === '/' || url.pathname === '/index.html') {
        let changed = false;
        for (const [k, v] of Object.entries(DEFAULT_QUERY)) {
          if (!url.searchParams.has(k)) {
            url.searchParams.set(k, v);
            changed = true;
          }
        }
        if (changed) {
          res.writeHead(302, { ...headers, Location: `/index.html${url.search}` });
          return res.end();
        }
        res.writeHead(200, { ...headers, 'Content-Type': MIME['.html'] });
        return res.end(brandIndex(await readText(join(getWebapp(), 'index.html'))));
      }

      // PreConfig.js is drawio's documented hook for window.DRAWIO_CONFIG; append ours.
      if (url.pathname === '/js/PreConfig.js') {
        const body = [
          await readText(join(getWebapp(), 'js/PreConfig.js')),
          await readText(assetPath.webJs('pairdraw-config.js')),
          await readText(assetPath.webJs('keys.js')),
          await readText(assetPath.webJs('brand.js')),
          await readText(assetPath.webJs('sync.js')),
          await readText(assetPath.webJs('header.js')),
          await readText(assetPath.webJs('activity.js')),
          await readText(assetPath.webJs('sidebar.js')),
          await readText(assetPath.webJs('agent.js')),
        ].join('\n');
        res.writeHead(200, { ...headers, 'Content-Type': MIME['.js'] });
        return res.end(body);
      }
      if (url.pathname === '/pairdraw-config.js' || url.pathname === '/keys.js' || url.pathname === '/sync.js' || url.pathname === '/header.js' || url.pathname === '/activity.js' || url.pathname === '/sidebar.js' || url.pathname === '/agent.js') {
        res.writeHead(200, { ...headers, 'Content-Type': MIME['.js'] });
        return res.end(await readText(assetPath.webJs(url.pathname.slice(1))));
      }

      const brand = BRAND[url.pathname];
      if (brand) {
        res.writeHead(200, { ...headers, 'Content-Type': brand[1] });
        return res.end(await readFile(brand[0]));
      }

      if (url.pathname.startsWith('/brand/')) {
        const f = normalize(join(ASSETS, decodeURIComponent(url.pathname.slice(7))));
        const fst = f.startsWith(ASSETS + sep) ? await stat(f).catch(() => null) : null;
        if (!fst?.isFile()) {
          res.writeHead(404, headers);
          return res.end('not found');
        }
        res.writeHead(200, { ...headers, 'Content-Type': MIME[extname(f)] ?? 'application/octet-stream' });
        return res.end(await readFile(f));
      }

      const webapp = getWebapp();
      const root = webapp + sep;
      const file = normalize(join(webapp, decodeURIComponent(url.pathname)));
      if (!file.startsWith(root)) {
        res.writeHead(403, headers);
        return res.end();
      }
      const st = await stat(file).catch(() => null);
      if (!st?.isFile()) {
        res.writeHead(404, headers);
        return res.end('not found');
      }
      res.writeHead(200, { ...headers, 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(await readFile(file));
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
}

export function startServer(port = PORT, host = HOST): Promise<Server> {
  const server = createServer((req, res) => void handleRequest(req, res, host));
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => ok(server));
  });
}

if (!BUNDLED && process.argv[1] === fileURLToPath(import.meta.url)) {
  await startServer();
  console.log(`pairdraw web on http://${HOST}:${PORT}/`);
}
