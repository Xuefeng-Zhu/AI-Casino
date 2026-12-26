import { randomBytes, timingSafeEqual } from 'node:crypto';
import { statSync } from 'node:fs';
import type { Connect } from 'vite';
import { diskAccount, type Connection } from './hedraLive';
import { HedraGuardError } from './hedraGuard';
import { moveApi } from './hedraMoveApi';
import { casinoApi } from './spyApi';
import { sandboxApi } from './heistSandboxApi';
import { trustedTableRequest } from './tableTrust';

import { guestIdentity, type TrialOptions } from './trialLedger';
import { trialApi } from './trialApi';

type Options = {
  trial?: TrialOptions;
  origin: string;
  fetcher?: typeof fetch;
  now?: () => number;
  judge?: { code: string; key: string; dir: string };
};
type Session = {
  id: string;
  kind: 'key' | 'judge';
  last: number;
  expires: number;
  remaining: () => number;
  tables: Connect.NextHandleFunction;
  moves: Connect.NextHandleFunction;
  sandbox: ReturnType<typeof sandboxApi>;
  cancel: () => void;
};
const paths = ['/api/access', '/api/hedra-move', '/api/heist', '/api/undercover', '/api/heist-sandbox'];
const idle = 30 * 60_000;
const lifetime = 60 * 60_000;
const cookie = '__Host-casino';
const flags = '; Path=/; HttpOnly; Secure; SameSite=Strict';
const validValue = (s: unknown): s is string => typeof s === 'string' && /^[\x21-\x7e]{1,512}$/.test(s);
const randomId = () => randomBytes(32).toString('base64url');

function personalAccount() {
  let left = 1_000_000;
  return {
    remaining: () => left,
    reserve(amount: number) {
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > left) throw new HedraGuardError('budget');
      left -= amount;
    },
  };
}

// The browser key is used once. Only a chat-only Hedra token survives this request.
async function exchange(key: string, fetcher: typeof fetch, now: () => number) {
  const r = await fetcher('https://api.hedra.com/v3/tokens', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify({ scopes: ['chat:write'], ttl_seconds: lifetime / 1000 }),
  });
  if ([400, 401, 403, 422].includes(r.status)) return 'invalid';
  if (r.status === 429) return 'busy';
  if (!r.ok) return 'offline';
  const { token, expires_at } = await r.json();
  const expires = Date.parse(expires_at);
  if (
    typeof token !== 'string' ||
    !/^[\x21-\x7e]{1,8192}$/.test(token) ||
    token === key ||
    !Number.isFinite(expires) ||
    expires <= now() + 30_000
  )
    return 'offline';
  return { key: token, expires: Math.min(expires, now() + lifetime) };
}

export function hostedApi({ origin, judge, fetcher = fetch, now = Date.now, trial }: Options) {
  if (new URL(origin).origin !== origin || !origin.startsWith('https://')) throw Error('Expected exact HTTPS origin');
  if (
    judge &&
    (!validValue(judge.key) || !validValue(judge.code) || judge.code.length < 16 || !statSync(judge.dir).isDirectory())
  )
    throw Error('Invalid invite configuration');
  const shared = judge && diskAccount(judge.dir, 250_000);
  shared?.remaining();
  if (trial && !validValue(trial.key)) throw Error('Invalid trial configuration');
  const guests = trial && trialApi(origin, trial, fetcher, now);
  const sessions = new Map<string, Session>();
  let closed = false;
  function drop(secret: string) {
    sessions.get(secret)?.cancel();
    sessions.delete(secret);
  }
  function cleanup() {
    guests?.cleanup();
    for (const [secret, s] of sessions) if (now() - s.last >= idle || now() >= s.expires) drop(secret);
  }
  const interval = setInterval(cleanup, 30_000);
  interval.unref();
  // One process serves this instance. Bound the total work, including concurrent sign-ins.
  let active = 0,
    pending = 0,
    attempts = 0,
    windowStart = now();
  const handle: Connect.NextHandleFunction = async (req, res, next) => {
    if (!paths.includes(req.url ?? '')) return next();
    const send = (status: number, value: unknown) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(value));
    };
    const fail = (status: number, error: string) => send(status, { error });
    if (!trustedTableRequest(req, origin)) return fail(403, 'invalid');
    if (closed) return fail(503, 'offline');
    cleanup();
    const secret =
      req.headers.cookie
        ?.split(';')
        .map((x) => x.trim())
        .find((s) => s.startsWith(cookie + '='))
        ?.slice(cookie.length + 1) ?? '';
    const current = sessions.get(secret);
    const info = (s?: Session) =>
      send(200, { judge: !!judge, session: s ? { kind: s.kind, id: s.id, remainingMicros: s.remaining() } : null });
    if (active >= 40) return fail(429, 'busy');
    active++;
    try {
      if (req.url === '/api/access') {
        if (req.headers['x-casino-access'] !== 'v1') return fail(403, 'invalid');
        let raw = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          raw += chunk;
          if (Buffer.byteLength(raw) > 1200) return fail(413, 'invalid');
        }
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          return fail(400, 'invalid');
        }
        if (body?.action === 'status') {
          if (current || !guests) return info(current);
          const guest = guestIdentity(req.headers.cookie);
          if (guest.issue) res.setHeader('Set-Cookie', guest.issue);
          return send(200, { judge: !!judge, session: null, trial: guests.info(guest.id) });
        }
        if (body?.action === 'disconnect') {
          if (current && req.headers['x-casino-session'] !== current.id) return fail(401, 'expired');
          drop(secret);
          res.setHeader('Set-Cookie', cookie + '=; Max-Age=0' + flags);
          return info();
        }
        if (body?.action !== 'connect' || (body.kind !== 'key' && body.kind !== 'judge') || !validValue(body.value))
          return fail(400, 'invalid');
        if (now() - windowStart >= 60_000) {
          attempts = 0;
          windowStart = now();
        }
        if (++attempts > 40 || pending >= 8 || sessions.size + pending >= 80) return fail(429, 'busy');
        pending++;
        try {
          const kind: Session['kind'] = body.kind;
          let credential;
          if (kind === 'judge') {
            if (
              !judge ||
              !shared ||
              body.value.length !== judge.code.length ||
              !timingSafeEqual(Buffer.from(body.value), Buffer.from(judge.code))
            )
              return fail(403, 'invalid');
            if (shared.remaining() <= 0) return fail(403, 'budget');
            credential = { key: judge.key, expires: now() + lifetime };
          } else {
            credential = await exchange(body.value, fetcher, now);
            if (typeof credential === 'string')
              return fail(credential === 'invalid' ? 403 : credential === 'busy' ? 429 : 503, credential);
          }
          body.value = '';
          raw = '';
          if (res.destroyed || closed) return;
          drop(secret);
          const tag = randomId();
          const funds = kind === 'judge' ? shared! : personalAccount();
          const abort = new AbortController();
          const connection: Connection = {
            key: credential.key,
            dir: '',
            fetcher: (url, init) =>
              fetcher(url, {
                ...init,
                signal: init?.signal ? AbortSignal.any([abort.signal, init.signal]) : abort.signal,
              }),
            account: {
              remaining: funds.remaining,
              reserve(amount) {
                const s = sessions.get(tag);
                if (!s || now() >= s.expires || now() - s.last >= idle) throw Error('Expired');
                funds.reserve(amount);
              },
            },
          };
          const hosted = { origin, connection };
          const sandbox = sandboxApi(undefined, now, origin);
          const session: Session = {
            kind,
            id: randomId(),
            expires: credential.expires,
            last: now(),
            remaining: funds.remaining,
            moves: moveApi(true, undefined, hosted),
            tables: casinoApi(undefined, true, hosted),
            sandbox,
            cancel: () => {
              abort.abort();
              sandbox.close();
              connection.key = '';
            },
          };
          sessions.set(tag, session);
          res.setHeader(
            'Set-Cookie',
            cookie + '=' + tag + '; Max-Age=' + Math.floor((session.expires - now()) / 1000) + flags,
          );
          return info(session);
        } finally {
          pending--;
        }
      }
      // Paid sessions and the browser trial can never silently pay for one another.
      if (!current && guests && req.url !== '/api/heist-sandbox') {
        const guest = guestIdentity(req.headers.cookie);
        if (guest.issue || req.headers['x-casino-session'] !== guest.id) return fail(401, 'expired');
        const handler = guests.forRequest(guest.id, req);
        if (!handler) return fail(400, 'invalid');
        if (handler === 'exhausted') return fail(402, 'budget');
        if (handler === 'busy') return fail(429, 'busy');
        return await handler(req, res, next);
      }
      if (!current || current.id !== req.headers['x-casino-session']) return fail(401, 'expired');
      current.last = now();
      if (req.url === '/api/heist-sandbox') {
        // Sandbox runs use a separate one-run credential and their existing explicit cost cap.
        if (current.kind !== 'key') return fail(403, 'invalid');
        return await current.sandbox.handle(req, res, next);
      }
      if (req.url === '/api/hedra-move') return await current.moves(req, res, next);
      return await current.tables(req, res, next);
    } catch {
      if (!res.headersSent && !res.destroyed) return fail(503, 'offline');
    } finally {
      active--;
    }
  };
  return {
    handle,
    close() {
      closed = true;
      clearInterval(interval);
      guests?.cleanup(true);
      for (const secret of sessions.keys()) drop(secret);
    },
  };
}
