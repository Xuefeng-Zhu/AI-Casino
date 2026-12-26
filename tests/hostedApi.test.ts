import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { hostedApi } from '../operator/hostedApi';
import { hedraModels } from '../src/hedraRoster';

const host = 'casino.example.test';
const origin = 'https://' + host;
const key = 'example:private-test-credential';
const connect = { action: 'connect', kind: 'key', value: key };
const status = { action: 'status' };
const model = hedraModels[0];
const access = '/api/access';
const move = '/api/hedra-move';
type HeadersMap = Record<string, string>;
let api: ReturnType<typeof hostedApi>;
afterEach(() => {
  api?.close();
  vi.unstubAllGlobals();
});

function setup(judge?: { key: string; code: string; dir: string }) {
  vi.stubGlobal('fetch', () => {
    throw Error('Network disabled');
  });
  let now = Date.now();
  let serial = 0;
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    switch (String(url)) {
      case 'https://api.hedra.com/v3/tokens':
        return Response.json({
          token: 'test-ephemeral-' + ++serial,
          expires_at: new Date(now + 3600000).toISOString(),
        });
      case 'https://api.hedra.com/v3/models':
        return Response.json({
          data: hedraModels.map(({ id, input, output }) => ({
            id,
            modality: 'text',
            price_description:
              '$' + input + ' per 1M input tokens, $0 per 1M cached input tokens, $' + output + ' per 1M output tokens',
          })),
        });
      case 'https://api.hedra.com/v3/chat/completions':
        return Response.json({
          model: model.id,
          choices: [{ finish_reason: 'stop', message: { content: '{"move":"stand"}' } }],
        });
      default:
        throw Error('Unexpected provider URL');
    }
  });
  api = hostedApi({ origin, fetcher, now: () => now, judge });
  return {
    fetcher,
    idle: () => {
      now += 30 * 60000 + 1;
    },
  };
}

async function post(url: string, body: unknown, extra: HeadersMap = {}) {
  const req = Object.assign(Readable.from([JSON.stringify(body)]), {
    url,
    method: 'POST',
    socket: { remoteAddress: '192.0.2.4' },
    headers: {
      host,
      origin,
      'content-type': 'application/json',
      ...(url === access
        ? { 'x-casino-access': 'v1' }
        : { 'x-casino-provider': 'hedra', 'x-casino-table': url === move ? 'blackjack' : url.slice(5) }),
      ...extra,
    },
  });
  let raw = '';
  const headers = new Headers();
  const res = {
    statusCode: 0,
    destroyed: false,
    setHeader(name: string, value: string) {
      headers.set(name, value);
    },
    writeHead(code: number, values: HeadersMap = {}) {
      this.statusCode = code;
      for (const [name, value] of Object.entries(values)) headers.set(name, value);
    },
    end(json: string) {
      raw = json;
    },
  };
  type Handler = typeof api.handle;
  await api.handle(req as unknown as Parameters<Handler>[0], res as unknown as Parameters<Handler>[1], vi.fn());
  expect([raw, ...headers.values()].join(' ')).not.toMatch(/private-test-credential|test-ephemeral/);
  return { code: res.statusCode, data: JSON.parse(raw), headers };
}

async function login(value = key) {
  const { code, data, headers } = await post(access, { ...connect, value });
  expect(code).toBe(200);
  expect(data.session).toMatchObject({ kind: 'key', id: expect.any(String) });
  const cookie = headers.get('set-cookie')!;
  for (const flag of ['__Host-casino=', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/'])
    expect(cookie).toContain(flag);
  return { cookie: cookie.split(';')[0], 'x-casino-session': data.session.id as string };
}

function hand(headers: HeadersMap) {
  const state = { cards: ['10H', 'QS'], up: '4C', canDouble: true };
  return post(move, { id: randomUUID(), game: 'blackjack', modelId: model.id, seat: 0, state }, headers);
}

it('pins the public origin and blocks every unauthenticated game before contacting Hedra', async () => {
  const { fetcher } = setup();
  expect((await post(access, status)).data).toMatchObject({ judge: false, session: null });
  const foreign: HeadersMap[] = [
    { origin: 'https://other.test' },
    { host: 'other.test' },
    { origin: 'http://' + host },
  ];
  for (const headers of foreign) expect((await post(access, connect, headers)).code).toBe(403);
  for (const path of [move, '/api/heist', '/api/undercover']) expect((await post(path, {})).code).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
});

it('uses the scoped token for a real game handler and keeps both credentials out of responses', async () => {
  const { fetcher } = setup();
  const auth = await login();
  const mint = fetcher.mock.calls.find(([url]) => String(url).endsWith('/tokens'))![1]!;
  expect(JSON.parse(String(mint.body)).scopes).toEqual(['chat:write']);
  expect(new Headers(mint.headers).get('authorization')).toContain(key);
  expect(await hand(auth)).toMatchObject({ code: 200, data: { model: model.id, move: 'stand' } });
  const chat = fetcher.mock.calls.find(([url]) => String(url).endsWith('/chat/completions'))![1]!;
  expect(new Headers(chat.headers).get('authorization')).toBe('Bearer test-ephemeral-1');
  expect(chat.body).not.toContain(key);
});

it('rejects mismatched sessions and invalidates only the disconnected or idle player', async () => {
  const { fetcher, idle } = setup();
  const a = await login();
  const b = await login('other:private-test-credential');
  fetcher.mockClear();
  expect((await hand({ cookie: a.cookie })).code).toBe(401);
  expect((await hand({ 'x-casino-session': a['x-casino-session'] })).code).toBe(401);
  expect((await hand({ ...a, cookie: b.cookie })).code).toBe(401);
  expect((await hand({ ...b, origin: 'https://other.test' })).code).toBe(403);
  await post(access, { action: 'disconnect' }, a);
  expect((await hand(a)).code).toBe(401);
  expect((await post(access, status, b)).data.session.kind).toBe('key');
  idle();
  expect((await hand(b)).code).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
});

it('accepts only the configured InstaBox hostname on its specific loopback port', async () => {
  const publicHost = '24189-my-demo.instabox.tech';
  const origin = 'https://' + publicHost;
  api = hostedApi({ origin });
  const proxy = { host: '127.0.0.1:24189', origin, 'x-forwarded-host': publicHost, 'sec-fetch-site': 'same-origin' };
  expect((await post(access, status, proxy)).code).toBe(200);
  for (const override of [
    { host: 'evil.invalid' },
    { origin: 'https://wrong.example' },
    { host: '127.0.0.1:8080' },
    { 'x-forwarded-host': 'other.instabox.tech' },
    { 'sec-fetch-site': 'cross-site' },
  ] as HeadersMap[]) {
    expect((await post(access, status, { ...proxy, ...override })).code).toBe(403);
  }
});

it('never creates a personal session without an authenticated, expiring Hedra token', async () => {
  const { fetcher } = setup();
  for (const failure of [
    Response.json({ error: 'private-test-credential' }, { status: 401 }),
    Response.json({ token: 'test-ephemeral', expires_at: 'yesterday' }),
    Response.json({ token: key, expires_at: new Date(Date.now() + 3600000).toISOString() }),
  ]) {
    fetcher.mockResolvedValueOnce(failure);
    const res = await post(access, connect);
    expect(res.code).toBeGreaterThanOrEqual(400);
    expect(res.headers.has('set-cookie')).toBe(false);
  }
  expect((await post(move, {})).code).toBe(401);
});

it('separates personal play from the shared invitation cap and keeps it across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'casino-judge-'));
  try {
    const judge = { key: 'judge:private-test-credential', code: 'test-only-judge-code', dir };
    const { fetcher } = setup(judge);
    const loginRequest = { action: 'connect', kind: 'judge', value: judge.code };
    expect((await post(access, { ...loginRequest, value: 'wrong' })).code).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
    const start = await post(access, loginRequest);
    expect(start.data.session.remainingMicros).toBe(250000);
    const auth = { cookie: start.headers.get('set-cookie')!.split(';')[0], 'x-casino-session': start.data.session.id };
    expect((await post('/api/heist-sandbox', {}, auth)).code).toBe(403);
    expect((await hand(auth)).code).toBe(200);
    const left = (await post(access, status, auth)).data.session.remainingMicros;
    expect(left).toBeLessThan(250000);
    const other = await login();
    expect((await post(access, status, other)).data.session.remainingMicros).toBe(1000000);
    expect((await hand(other)).code).toBe(200);
    expect((await post(access, status, auth)).data.session.remainingMicros).toBe(left);
    api.close();
    const again = setup(judge);
    const resume = await post(access, loginRequest);
    expect(resume.data.session.remainingMicros).toBe(left);
    const second = {
      cookie: resume.headers.get('set-cookie')!.split(';')[0],
      'x-casino-session': resume.data.session.id,
    };
    writeFileSync(join(dir, '1.usd-micros'), String(left) + '\n');
    expect((await hand(second)).data.error).toBe('budget');
    expect(again.fetcher).not.toHaveBeenCalled();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
