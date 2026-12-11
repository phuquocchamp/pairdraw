import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';

const here = fileURLToPath(new URL('.', import.meta.url));
export const WEBAPP = join(here, '../../vendor/drawio/src/main/webapp');
export const PORT = 4802;

const MIME: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.xml': 'application/xml', '.txt': 'text/plain', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

export interface Relay {
  close(): Promise<void>;
  // Test hook: hold messages (both directions) to force concurrent edits.
  hold(on: boolean): void;
  log: Array<{ from: string; bytes: number; t: number }>;
}

/** Static drawio server plus a two-peer relay at /relay?role=engine|tab. */
export function startServer(): Promise<{ server: Server; relay: Relay }> {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/__glue.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(await readFile(join(here, 'glue.js')));
      return;
    }
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join(WEBAPP, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(WEBAPP)) { res.writeHead(403).end(); return; }
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });

  const wss = new WebSocketServer({ server, path: '/relay' });
  const peers = new Map<string, WebSocket>();
  const log: Relay['log'] = [];
  let holding = false;
  let held: Array<() => void> = [];

  wss.on('connection', (ws, req) => {
    const role = new URL(req.url ?? '', 'http://x').searchParams.get('role') ?? '';
    peers.set(role, ws);
    ws.on('message', (data) => {
      const other = peers.get(role === 'engine' ? 'tab' : 'engine');
      const send = () => other?.send(data.toString());
      log.push({ from: role, bytes: (data as Buffer).length, t: Date.now() });
      if (holding) held.push(send); else send();
    });
    ws.on('close', () => { if (peers.get(role) === ws) peers.delete(role); });
  });

  return new Promise((resolve) => {
    server.listen(PORT, '127.0.0.1', () => resolve({
      server,
      relay: {
        log,
        hold(on) {
          holding = on;
          if (!on) { const h = held; held = []; h.forEach((f) => f()); }
        },
        close: () => new Promise<void>((r) => {
          wss.clients.forEach((c) => c.terminate());
          wss.close(() => server.close(() => r()));
        }),
      },
    }));
  });
}
