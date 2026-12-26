// Bundle this entry with esbuild. Only dist/ and the server bundle go to the VM.
import { createServer, type ServerResponse } from 'node:http';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { hostedApi } from './hostedApi';

const origin = process.env.CASINO_ORIGIN ?? '';
const credentials = process.env.CREDENTIALS_DIRECTORY;
const invites = process.env.CASINO_INVITES === '1';
function secret(file: string) {
  if (!credentials) throw Error('Missing systemd service credentials');
  return readFileSync(join(credentials, file), 'utf8').trim();
}
const api = hostedApi({
  origin,
  trial:
    process.env.CASINO_TRIALS === '1'
      ? { key: secret('hedra'), dir: '/var/lib/ai-casino', requireExisting: true }
      : undefined,
  judge: invites ? { key: secret('hedra'), code: secret('invite'), dir: '/var/lib/ai-casino/judge' } : undefined,
});
const mime: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  html: 'text/html; charset=utf-8',
  woff2: 'font/woff2',
  woff: 'font/woff',
  png: 'image/png',
  svg: 'image/svg+xml',
};
const files = new Map<string, { type: string; bytes: Buffer; encoded?: Buffer }>();
for (const name of readdirSync('dist', { recursive: true, encoding: 'utf8' })) {
  if (!/^(?:assets\/)?[\w.-]+$/.test(name)) continue;
  const ext = name.split('.').at(-1)!;
  if (!Object.hasOwn(mime, ext)) continue;
  const path = join('dist', name);
  if (!lstatSync(path).isFile()) continue;
  const bytes = readFileSync(path);
  files.set('/' + name, {
    type: mime[ext],
    bytes,
    encoded: /^(js|css|html|svg)$/.test(ext) ? gzipSync(bytes) : undefined,
  });
}
if (!files.has('/index.html')) throw Error('Missing UI');
function reject(res: ServerResponse, status: number) {
  if (!res.headersSent) res.writeHead(status, { 'Cache-Control': 'no-store' });
  res.end();
}
const server = createServer({ requestTimeout: 20_000, headersTimeout: 12_000 }, (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );
  const path = (req.url ?? '').split('?', 1)[0];
  if (path.startsWith('/api/')) {
    if (path !== req.url || Number(req.headers['content-length']) > 16384) return reject(res, 400);
    // No request logs, raw error responses, arbitrary URLs or generic model proxy.
    void Promise.resolve(api.handle(req, res, () => reject(res, 404))).catch(() => reject(res, 503));
    return;
  }
  const asset = files.get(path === '/' ? '/index.html' : path);
  if (!asset || !['GET', 'HEAD'].includes(req.method ?? '')) return reject(res, 404);
  const zip = asset.encoded && /(?:^|,\s*)gzip\s*(?:,|$)/i.test(req.headers['accept-encoding'] ?? '');
  const body = (zip && asset.encoded) || asset.bytes;
  if (zip) res.setHeader('Content-Encoding', 'gzip');
  res.writeHead(200, {
    Vary: 'Accept-Encoding',
    'Cache-Control': path.startsWith('/assets/')
      ? 'public,max-age=31536000,immutable'
      : path.endsWith('.png')
        ? 'public,max-age=3600'
        : 'no-cache',
    'Content-Type': asset.type,
    'Content-Length': body.length,
  });
  res.end(req.method === 'HEAD' ? undefined : body);
});
server.listen(Number(process.env.PORT ?? 24189), process.env.HOST ?? '127.0.0.1');
process.once('SIGTERM', () => {
  api.close();
  server.close();
});
