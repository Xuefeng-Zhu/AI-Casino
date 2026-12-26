import type { IncomingMessage } from 'node:http';
import type { Connection } from './hedraLive';

// A public origin is passed only by the session gateway after authentication.
// The Vite dev/preview plugins keep their original loopback-only boundary.
export type HostedTable = {
  origin: string;
  connection: Connection;
  trial?: { round: string; remaining: () => number };
};
export function trustedTableRequest(req: IncomingMessage, origin?: string) {
  const host = req.headers.host ?? '';
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return false;
  if (origin) {
    // InstaBox replaces Host with its loopback upstream. Accept only the exact
    // configured public hostname on that hostname's own port, never arbitrary proxies.
    const box = /^https:\/\/(\d{1,5})-[a-z0-9-]+\.instabox\.tech$/.exec(origin);
    const viaBox = !!box && host === '127.0.0.1:' + box[1] && req.headers['x-forwarded-host'] === origin.slice(8);
    return (
      (origin === 'https://' + host || viaBox) &&
      req.headers.origin === origin &&
      (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin')
    );
  }
  return (
    /^(?:127\.0\.0\.1|localhost):\d+$/.test(host) &&
    req.headers.origin === 'http://' + host &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
  );
}
