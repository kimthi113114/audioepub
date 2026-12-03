// Standalone backend for Docker / any Linux box: the same /api/tts as the Vite dev server (Edge + VieNeu + Kokoro
// through the Python worker pool), plus an optional static copy of the web app when STATIC_DIR is set.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createTTSMiddleware } from '../server/ttsMiddleware.js';

const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '0.0.0.0';
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : '';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm', '.map': 'application/json',
};

const tts = createTTSMiddleware();

const serveStatic = (req, res) => {
  if (!STATIC_DIR) return false;
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(STATIC_DIR, rel.endsWith('/') ? `${rel}index.html` : rel);
  if (!file.startsWith(STATIC_DIR)) return false;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) file = path.join(STATIC_DIR, 'index.html');
  if (!fs.existsSync(file)) return false;
  res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
  return true;
};

http
  .createServer((req, res) => {
    tts(req, res, () => {
      if (serveStatic(req, res)) return;
      res.statusCode = 404;
      res.end('Not found');
    });
  })
  .listen(PORT, HOST, () => console.log(`[audioepub-tts] listening on ${HOST}:${PORT}`));
