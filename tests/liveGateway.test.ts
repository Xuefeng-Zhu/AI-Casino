import { Readable } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { casinoApi } from '../operator/spyApi';
import { hedraProvider } from '../operator/hedraLive';
import { lineupFor } from '../src/spyProtocol';
import { untracked, type ServerMonitor } from '../operator/sentryServer';
import { hedraSpyModels, hedraHeistModels, hedraModels } from '../src/hedraRoster';
import { escapePlan } from './heistFixture';

vi.mock('../operator/hedraLive', () => ({ hedraProvider: vi.fn() }));

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

type Api = ReturnType<typeof casinoApi>;
const start = { kind: 'start', lang: 'en', quick: true };
const host = 'localhost:5191';
async function post(
  api: Api,
  provider?: string,
  body: unknown = start,
  table = 'undercover',
  header?: string | string[],
) {
  const req = Object.assign(Readable.from([JSON.stringify(body)]), {
    method: 'POST',
    url: '/api/' + table,
    socket: { remoteAddress: '127.0.0.1' },
    headers: {
      host,
      origin: 'http://' + host,
      'content-type': 'application/json',
      'x-casino-table': table,
      'x-casino-provider': provider,
      'x-casino-models': header,
    },
  });
  let code = 0;
  let result = '';
  const res = {
    writeHead(n: number) {
      code = n;
    },
    end(text: string) {
      result = text;
    },
  };
  await api(req as unknown as Parameters<Api>[0], res as unknown as Parameters<Api>[1], vi.fn());
  return { code, body: JSON.parse(result) };
}

function fake(roster: { id: string }[], planning = false, clues?: string[]) {
  return {
    check: vi.fn(async () => {}),
    reply: vi.fn(async (seat: number, turn: { system: string; data: unknown }) => {
      if (planning) return { model: roster[seat - 1].id, text: JSON.stringify(escapePlan), ms: 2 };
      if (turn.system.startsWith('Write six'))
        return {
          model: roster[seat - 1].id,
          text: '[["飞机","plane","轮船","ship"],["兔子","rabbit","松鼠","squirrel"]]',
          ms: 2,
        };
      if (clues) return { model: roster[seat - 1].id, text: clues[seat - 1], ms: 2 };
      throw Object.assign(Error('fake rate limit'), { retrySeconds: 5 });
    }),
  };
}

it('requires both an opt-in and an explicit provider header, rejecting unknown values without invoking Hedra', async () => {
  vi.stubEnv('CASINO_HEDRA_LIVE', '0');
  const api = casinoApi();
  for (const table of ['heist', 'undercover']) {
    expect((await post(api, 'hedra', start, table)).code).toBe(403);
    expect((await post(api, 'other', start, table)).code).toBe(403);
  }
  expect(hedraProvider).not.toHaveBeenCalled();
});

it('only starts a table with an explicit provider, reporting rate limits for its actual lineup', async () => {
  const hedra = fake(hedraSpyModels);
  vi.mocked(hedraProvider).mockReturnValue(hedra);
  const api = casinoApi(undefined, true);
  expect((await post(api)).code).toBe(403);
  expect(hedraProvider).not.toHaveBeenCalled();
  const second = await post(api, 'hedra');
  expect(second.body.names).toEqual(lineupFor('hedra').slice(0, 3));
  expect(second.body.provider).toBe('hedra');
  expect(hedra.reply).toHaveBeenCalledTimes(4);
  const speak = { kind: 'act', id: second.body.id, revision: 0, action: { kind: 'speak', clue: 'I see these often' } };
  expect((await post(api, 'hedra', speak)).body).toMatchObject({
    error: 'limited',
    seats: lineupFor('hedra').slice(0, 3),
  });
});
it('protects a running Heist and its results behind an explicit header', async () => {
  vi.mocked(hedraProvider).mockReturnValue(fake(hedraHeistModels, true));
  const api = casinoApi(undefined, true);
  const cmd = { id: 'heistRace-' + crypto.randomUUID(), level: 0, clock: 0, alert: false, kind: 'start' };
  const poll = { ...cmd, kind: 'poll' };
  expect((await post(api, 'hedra', cmd, 'heist')).body.status).toBe('running');
  expect(hedraProvider).toHaveBeenCalledWith(true);
  expect((await post(api, undefined, poll, 'heist')).code).toBe(403);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect((await post(api, 'hedra', poll, 'heist')).body.log.lanes[0][0].model).toBe(hedraHeistModels[0].id);
});

it('rejects other providers even on enabled servers', async () => {
  const api = casinoApi(undefined, true);
  for (const table of ['heist', 'undercover']) {
    expect((await post(api, 'other', start, table)).code).toBe(403);
    expect((await post(api, undefined, start, table)).code).toBe(403);
  }
});

const chosen = hedraModels.slice(-6).reverse();
const headerFor = (roster: typeof hedraModels) => roster.map((m) => m.id).join(',');
function trackedApi() {
  const provider = vi.fn((_game: string, source: ReturnType<typeof hedraProvider>) => ({
    ...source,
    invalidReply: vi.fn(),
  }));
  const telemetry: ServerMonitor = {
    forProvider: () => ({ request: (_header, work) => work(), batch: untracked, provider, report: vi.fn() }),
    close: async () => true,
    flush: async () => true,
  };
  return { api: casinoApi(telemetry, true), provider };
}

it('rejects malformed, unknown, duplicate and wrong-size rosters before contacting Hedra', async () => {
  const api = casinoApi(undefined, true);
  const trio = chosen.slice(0, 3);
  const valid = headerFor(trio);
  for (const table of ['undercover', 'heist']) {
    for (const value of [
      '',
      valid.split(','),
      'bogus,' + headerFor(trio.slice(1)),
      headerFor([chosen[0], chosen[0], chosen[1]]),
      headerFor(trio.slice(1)),
      headerFor(hedraModels.slice(0, 7)),
    ]) {
      expect(await post(api, 'hedra', start, table, value)).toEqual({ code: 400, body: { error: 'invalid' } });
    }
    expect((await post(api, 'other', start, table, valid)).code).toBe(403);
  }
  expect((await post(api, 'hedra', { ...start, quick: false }, 'undercover', valid)).code).toBe(400);
  expect((await post(api, 'hedra', { kind: 'act' }, 'undercover', headerFor(chosen.slice(0, 2)))).code).toBe(400);
  expect(hedraProvider).not.toHaveBeenCalled();
});

it.each([3, 4, 5, 6])('binds Undercover names, telemetry and receipts to all %i selected seats', async (n) => {
  const roster = chosen.slice(0, n);
  const header = headerFor(roster);
  const source = fake(roster, false, [
    'Moves quite fast',
    'Common in stories',
    'Easy to spot',
    'Not always quiet',
    'Usually easy to draw',
    'Often in books',
  ]);
  vi.mocked(hedraProvider).mockReturnValue(source);
  const { api, provider } = trackedApi();
  const game = await post(api, 'hedra', { ...start, quick: n === 3 }, 'undercover', header);
  const names = roster.map((m) => m.short);
  expect(game.body).toMatchObject({ provider: 'hedra', names, receipts: [] });
  expect(hedraProvider).toHaveBeenCalledExactlyOnceWith(false, undefined, roster);
  expect(provider).toHaveBeenCalledExactlyOnceWith('undercover', source, roster);
  const speak = { kind: 'act', id: game.body.id, revision: 0, action: { kind: 'speak', clue: 'I see these often' } };
  const swapped = headerFor([...roster].reverse());
  expect((await post(api, 'hedra', speak, 'undercover', swapped)).body.error).toBe('expired');
  const reply = await post(api, 'hedra', speak, 'undercover', header);
  expect(reply.body).toMatchObject({
    names,
    revision: 1,
    receipts: roster.map((m, i) => ({ seat: i + 1, model: m.id, kind: 'speak' })),
  });
  expect((await post(api, 'hedra', speak, 'undercover', header)).body).toEqual(reply.body);
  expect(source.reply).toHaveBeenCalledTimes(n + 1);
  expect(hedraProvider).toHaveBeenCalledTimes(1);
});

it.each([3, 4, 5, 6])('keeps Heist polls, retries, telemetry and plans bound to the original %i models', async (n) => {
  const roster = chosen.slice(0, n),
    header = headerFor(roster);
  const source = fake(roster, true);
  vi.mocked(hedraProvider).mockReturnValue(source);
  const { api, provider } = trackedApi();
  const cmd = { id: 'heistRace-' + crypto.randomUUID(), level: 0, clock: 0, alert: false, kind: 'start' };
  expect((await post(api, 'hedra', cmd, 'heist', header)).body.status).toBe('running');
  expect(hedraProvider).toHaveBeenCalledExactlyOnceWith(true, undefined, roster);
  expect(provider).toHaveBeenCalledExactlyOnceWith('heist', source, roster);
  const swapped = headerFor([...roster].reverse());
  for (const kind of ['poll', 'retry', 'start']) {
    expect((await post(api, 'hedra', { ...cmd, kind }, 'heist', swapped)).body).toMatchObject({ issue: 'expired' });
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  const poll = await post(api, 'hedra', { ...cmd, kind: 'poll' }, 'heist', header);
  expect(poll.body.status).toBe('ready');
  for (const [i, m] of roster.entries()) {
    const lane = poll.body.log.lanes[i];
    expect(lane.length).toBeGreaterThan(0);
    for (const receipt of lane) expect(receipt.model).toBe(m.id);
  }
  expect(hedraProvider).toHaveBeenCalledTimes(1);
});

it('counts permutations against a shared provider request quota', async () => {
  const api = casinoApi(undefined, true);
  for (let i = 0; i < 60; i++) {
    const header = headerFor(i % 2 ? chosen.slice(1) : chosen.slice(0, 3));
    expect((await post(api, 'hedra', { kind: 'act' }, 'undercover', header)).body.error).toBe('expired');
  }
  expect((await post(api, 'hedra', start, 'undercover', headerFor(chosen.slice(0, 3)))).code).toBe(429);
  expect(hedraProvider).not.toHaveBeenCalled();
});
