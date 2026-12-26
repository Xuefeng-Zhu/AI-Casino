import { createHeistTable } from './heistTable';
import type { Connect } from 'vite';
import { createNeonTable } from './neonTable';
import { neonProvider } from './spyNeon';

export function casinoApi(): Connect.NextHandleFunction {
  let go: ReturnType<typeof createNeonTable> | undefined;
  let heist: ReturnType<typeof createHeistTable> | undefined;
  let active = 0;
  let windowStart = Date.now(),
    calls = 0;
  return async (req, res, next) => {
    const table = req.url === '/api/heist' ? 'heist' : req.url === '/api/undercover' ? 'undercover' : null;
    if (!table) return next();
    const send = (code: number, payload: unknown) => {
      res.writeHead(code, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(payload));
    };
    const host = req.headers.host ?? '';
    if (
      req.method !== 'POST' ||
      !/^((127\.0\.0\.1)|localhost):\d+$/.test(host) ||
      req.headers.origin !== 'http://' + host ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers['x-casino-table'] !== table ||
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
    )
      return send(403, { error: 'invalid' });
    if (Date.now() - windowStart > 60000) {
      windowStart = Date.now();
      calls = 0;
    }
    if (active >= 4 || ++calls > 60) return send(429, { error: 'busy' });
    active++;
    try {
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2048) return send(413, { error: 'invalid' });
      }
      let cmd;
      try {
        cmd = JSON.parse(raw);
      } catch {
        return send(400, { error: 'invalid' });
      }
      if (table === 'heist') {
        heist ??= createHeistTable(neonProvider('low', true));
        return send(200, heist(cmd));
      }
      go ??= createNeonTable(neonProvider());
      send(200, await go(cmd));
    } catch {
      send(503, { error: 'offline' });
    } finally {
      active--;
    }
  };
}
