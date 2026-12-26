import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hostedApi } from '../operator/hostedApi';
import { hedraHeistModels } from '../src/hedraRoster';

const host = 'casino.example.test';
const origin = 'https://' + host;
const model = hedraHeistModels[0];
const house = 'test-only-house-secret';
const personal = 'test-only-personal-secret';
const token = 'test-only-chat-token';
const sessions = '/api/access';
const moves = '/api/hedra-move';
const blackjack = { cards: ['10H', 'QS'], up: '4C', canDouble: true };
const initial = {
  blackjack: 3,
  holdem: 3,
  flower: 3,
  dice: 3,
  heist: 3,
  undercover: 3,
  derby: 3,
  trap: 3,
  showdown: 3,
  blind: 3,
};

let dir: string;
let api: ReturnType<typeof hostedApi>;
const billed: string[] = [];
const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  switch (String(url)) {
    case 'https://api.hedra.com/v3/tokens':
      return Response.json({
        token,
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      });
    case 'https://api.hedra.com/v3/models':
      return Response.json({
        data: [
          {
            id: model.id,
            modality: 'text',
            price_description:
              '$' +
              model.input +
              ' per 1M input tokens, $0 per 1M cached input tokens, $' +
              model.output +
              ' per 1M output tokens',
          },
        ],
      });
    case 'https://api.hedra.com/v3/chat/completions': {
      billed.push(new Headers(init?.headers).get('authorization')!);
      const request = JSON.parse(String(init?.body));
      const legal = request.response_format.json_schema.schema.properties.move.enum;
      const move = legal.includes('stand') ? 'stand' : 'fold';
      return Response.json({
        model: model.id,
        choices: [
          {
            finish_reason: 'stop',
            message: { content: JSON.stringify({ move }) },
          },
        ],
      });
    }
    default:
      throw Error('Unexpected provider URL');
  }
});

function openGateway() {
  return hostedApi({ origin, fetcher, trial: { key: house, dir } });
}
beforeEach(() => {
  vi.stubGlobal('fetch', () => {
    throw Error('Network disabled');
  });
  fetcher.mockClear();
  billed.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'casino-trials-'));
  api = openGateway();
});
afterEach(() => {
  api?.close();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

type HeadersMap = Record<string, string>;
function browser() {
  const jar = new Map<string, string>();
  let id = '';
  async function post(url: string, body: unknown, extra: HeadersMap = {}) {
    const req = Object.assign(Readable.from([JSON.stringify(body)]), {
      url,
      method: 'POST',
      socket: { remoteAddress: '192.0.2.4' },
      headers: {
        host,
        origin,
        'content-type': 'application/json',
        cookie: [...jar.values()].join('; '),
        ...(id ? { 'x-casino-session': id } : {}),
        ...(url === sessions ? { 'x-casino-access': 'v1' } : { 'x-casino-provider': 'hedra' }),
        ...extra,
      },
    });
    let raw = '';
    const headers = new Headers();
    const res = {
      statusCode: 0,
      destroyed: false,
      setHeader(name: string, value: string | string[]) {
        headers.delete(name);
        for (const v of [value].flat()) headers.append(name, v);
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
    for (const cookie of headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const name = pair.split('=')[0];
      if (pair === name + '=') jar.delete(name);
      else jar.set(name, pair);
    }
    expect([raw, ...headers.values()].join(' ')).not.toMatch(/test-only-/);
    return { code: res.statusCode, data: JSON.parse(raw), headers };
  }
  async function status() {
    const result = await post(sessions, { action: 'status' });
    expect(result.code).toBe(200);
    id = result.data.session?.id ?? result.data.trial?.id;
    return result;
  }
  function hand(round: string = randomUUID(), extra: HeadersMap = {}, state: unknown = blackjack) {
    return post(
      moves,
      {
        id: randomUUID(),
        game: 'blackjack',
        seat: 0,
        modelId: model.id,
        state,
      },
      {
        'x-casino-table': 'blackjack',
        'x-casino-game': 'blackjack',
        'x-casino-round': round,
        ...extra,
      },
    );
  }
  return { post, status, hand };
}

it('counts hands, including simultaneous turns in the last free hand, and rejects a fourth before inference', async () => {
  const guest = browser();
  const start = await guest.status();
  expect(start.data).toMatchObject({
    session: null,
    trial: { id: expect.any(String), remaining: initial, available: true },
  });
  const cookie = start.headers.getSetCookie().find((v) => v.startsWith('__Host-casino-guest='));
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) expect(cookie).toContain(flag);
  expect(fetcher).not.toHaveBeenCalled();
  for (const left of [2, 1]) {
    expect((await guest.hand()).code).toBe(200);
    expect((await guest.status()).data.trial.remaining.blackjack).toBe(left);
  }
  const round = randomUUID();
  const turns = await Promise.all([
    guest.hand(round),
    guest.hand(round, {}, { cards: ['9S', 'QC'], up: '4C', canDouble: true }),
  ]);
  expect(turns.map((r) => r.code)).toEqual([200, 200]);
  expect((await guest.status()).data.trial.remaining).toEqual({
    ...initial,
    blackjack: 0,
  });
  expect((await guest.hand()).code).toBe(402);
  expect(billed).toEqual(Array(4).fill('Bearer ' + house));

  const other = browser();
  expect((await other.status()).data.trial.remaining).toMatchObject(initial);
  expect((await other.hand()).code).toBe(200);
  const holdem = await guest.post(
    moves,
    {
      id: randomUUID(),
      game: 'holdem',
      seat: 0,
      modelId: model.id,
      state: {
        count: 3,
        button: 0,
        buy: 50,
        actor: 0,
        hole: ['JS', 'QH'],
        board: [],
        actions: [],
        watch: true,
      },
    },
    {
      'x-casino-table': 'holdem',
      'x-casino-game': 'holdem',
      'x-casino-round': randomUUID(),
    },
  );
  expect(holdem.code).toBe(200);
  expect((await guest.status()).data.trial.remaining).toEqual({
    ...initial,
    blackjack: 0,
    holdem: 2,
  });
  expect((await other.status()).data.trial.remaining).toEqual({
    ...initial,
    blackjack: 2,
  });
});

it('allows only one of two competing new hands to use the final trial', async () => {
  const guest = browser();
  await guest.status();
  for (let i = 0; i < 2; i++) expect((await guest.hand()).code).toBe(200);
  const results = await Promise.all([guest.hand(), guest.hand()]);
  expect(results.map((r) => r.code).sort()).toEqual([200, 402]);
  expect(billed).toHaveLength(3);
});

it('persists usage across restarts and returns to the same allowance after disconnecting a personal key', async () => {
  const guest = browser();
  await guest.status();
  for (let i = 0; i < 3; i++) expect((await guest.hand()).code).toBe(200);
  api.close();
  api = openGateway();
  expect((await guest.status()).data.trial.remaining.blackjack).toBe(0);
  expect((await guest.hand()).code).toBe(402);
  expect(
    (
      await guest.post(sessions, {
        action: 'connect',
        kind: 'key',
        value: personal,
      })
    ).code,
  ).toBe(200);
  expect((await guest.status()).data.session.kind).toBe('key');
  expect((await guest.hand()).code).toBe(200);
  expect(billed.at(-1)).toBe('Bearer ' + token);
  expect((await guest.post(sessions, { action: 'disconnect' })).code).toBe(200);
  const after = await guest.status();
  expect(after.data.session).toBeNull();
  expect(after.data.trial.remaining.blackjack).toBe(0);
  expect((await guest.hand()).code).toBe(402);
  expect(billed).toHaveLength(4);
});

it('never spends a trial on a malformed turn, mismatched table, wrong browser, or sandbox request', async () => {
  const guest = browser();
  const other = browser();
  await guest.status();
  const wrong = (await other.status()).data.trial.id;
  expect((await guest.hand('invalid-round')).code).toBeGreaterThanOrEqual(400);
  expect((await guest.hand(randomUUID(), {}, {})).code).toBeGreaterThanOrEqual(400);
  expect((await guest.hand(randomUUID(), { 'x-casino-game': 'derby' })).code).toBeGreaterThanOrEqual(400);
  expect((await guest.hand(randomUUID(), { 'x-casino-session': wrong })).code).toBeGreaterThanOrEqual(400);
  const sandbox = await guest.post(
    '/api/heist-sandbox',
    {},
    {
      'x-casino-table': 'heist-sandbox',
      'x-casino-game': 'heist',
      'x-casino-round': randomUUID(),
    },
  );
  expect(sandbox.code).toBeGreaterThanOrEqual(400);
  expect((await guest.status()).data.trial.remaining).toEqual(initial);
  expect(fetcher).not.toHaveBeenCalled();
});

it('shares one operator cap across games and browsers and leaves personal access independent', async () => {
  const a = browser(),
    b = browser();
  const id = (await a.status()).data.trial.id;
  await b.status();
  api.close();
  const { trialLedger } = await import('../operator/trialLedger');
  const account = trialLedger({ dir, key: house }, Date.now).bind(id, 'dice', randomUUID())!;
  expect(() => account.reserve(500001)).toThrow();
  account.reserve(500000);
  expect(() => account.reserve(1)).toThrow();
  api = openGateway();
  expect((await a.status()).data.trial.available).toBe(false);
  expect((await b.status()).data.trial.available).toBe(false);
  expect((await b.hand()).code).toBe(402);
  expect(billed).toEqual([]);
  await b.post(sessions, { action: 'connect', kind: 'key', value: personal });
  await b.status();
  expect((await b.hand()).code).toBe(200);
  expect(billed).toEqual(['Bearer ' + token]);
});

it('requires the provisioned ledger and stops after a partial append', async () => {
  const { trialLedger } = await import('../operator/trialLedger');
  const { appendFileSync } = await import('node:fs');
  const config = { dir, key: house, requireExisting: true };
  const db = trialLedger(config, Date.now);
  expect(() => trialLedger({ ...config, dir: join(dir, 'missing') }, Date.now)).toThrow();
  appendFileSync(join(dir, 'trials.jsonl'), '{');
  expect(() => trialLedger(config, Date.now)).toThrow();
  expect(db.info('guest').available).toBe(false);
  const guest = browser();
  await guest.status();
  expect((await guest.hand()).code).toBe(402);
  expect(billed).toEqual([]);
});
