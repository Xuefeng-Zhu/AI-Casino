import { runQuiz } from '../src/HedraQuiz';
import { HedraGuardError, HedraOutputLimit } from '../operator/hedraGuard';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { decide, moveApi, promptFor } from '../operator/hedraMoveApi';
import catalog from '../operator/tregCatalog.json';
import { hedraProvider } from '../operator/hedraLive';
import { hedraHeistModels as roster, hedraModels } from '../src/hedraRoster';
import { createClub, viewForActor } from '../src/clubGame';
import { startGame } from '../src/holdemGame';
import { holdemView } from '../src/holdemRun';
import { deck } from '../src/deck';
import season from '../src/derbySeason.json';
import treg from '../src/tregSeason.json';

// The HTTP shim and every decision use injected providers. Never open a wallet.
vi.mock('../operator/hedraLive', () => ({
  hedraProvider: vi.fn(() => {
    throw Error('Unexpected real provider');
  }),
}));
afterEach(() => vi.restoreAllMocks());
type Source = Parameters<typeof decide>[2];
type Api = ReturnType<typeof moveApi>;
const host = '127.0.0.1:5191';
const state = { cards: ['6H', '5S'], up: '4C', canDouble: true };
const hand = { game: 'blackjack', seat: 0, state };
const quiz = season.questions.find((q) => q.pool === 'race')!;
const tool = treg.questions.find((q) => q.pool === 'race')!;
const poker = holdemView(startGame(['A', 'B', 'C'], 0, () => 0, [100, 100, 100]));
function fake(response: unknown = { move: 'stand', en: 'Stay', zh: '停牌' }) {
  return {
    check: vi.fn<Source['check']>(async () => {}),
    reply: vi.fn<Source['reply']>(async (seat) => ({
      model: roster[seat - 1].id,
      ms: 7,
      text: JSON.stringify(response),
    })),
  };
}

type Overrides = {
  url?: string;
  method?: string;
  remote?: string;
  headers?: Record<string, string>;
  raw?: string;
  destroyed?: boolean;
};
async function post(api: Api, body: Record<string, unknown> = hand, opts: Overrides = {}) {
  const req = Object.assign(Readable.from([opts.raw ?? JSON.stringify({ id: randomUUID(), ...body })]), {
    method: opts.method ?? 'POST',
    url: opts.url ?? '/api/hedra-move',
    socket: { remoteAddress: opts.remote ?? '127.0.0.1' },
    headers: {
      host,
      origin: 'http://' + host,
      'content-type': 'application/json',
      'x-casino-table': body.game,
      'x-casino-provider': 'hedra',
      ...opts.headers,
    },
  });
  let code = 0,
    data: unknown;
  const next = vi.fn();
  const res = {
    destroyed: opts.destroyed,
    writeHead(n: number, h: Record<string, string>) {
      code = n;
      expect(h['Cache-Control']).toBe('no-store');
    },
    end(json: string) {
      data = JSON.parse(json);
    },
  };
  await api(req as unknown as Parameters<Api>[0], res as unknown as Parameters<Api>[1], next);
  return { code, data, pass: next.mock.calls.length };
}

it('only accepts enabled same-origin loopback requests in the explicit Hedra namespace', async () => {
  const source = vi.fn(() => fake()),
    api = moveApi(true, source);
  expect((await post(moveApi(false, source))).code).toBe(403);
  expect((await post(api, hand, { url: '/api/heist' })).pass).toBe(1);
  for (const opts of [
    { method: 'GET' },
    { remote: '192.168.1.10' },
    { headers: { host: 'remote.invalid:5191', origin: 'http://remote.invalid:5191' } },
    { headers: { origin: 'http://localhost:5191' } },
    { headers: { 'content-type': 'text/plain' } },
    { headers: { 'x-casino-provider': 'other' } },
    { headers: { 'x-casino-provider': '' } },
  ] as Overrides[]) {
    expect((await post(api, hand, opts)).code).toBe(403);
  }
  expect((await post(api, hand, { destroyed: true })).code).toBe(0);
  expect(source).not.toHaveBeenCalled();
  expect(
    (await post(api, hand, { remote: '::1', headers: { host: 'localhost:5191', origin: 'http://localhost:5191' } }))
      .code,
  ).toBe(200);
});
it('rejects invalid states, seats, IDs and cross-table dispatch before invoking the provider', async () => {
  const source = vi.fn(() => fake()),
    api = moveApi(true, source);
  for (const patch of [
    { game: 'heist' },
    { modelId: 'not-a-model' },
    { modelId: null },
    { modelId: [] },
    { modelId: '' },
    { modelId: roster[0].short },
    { game: '__proto__' },
    { id: 'bad' },
    { id: '-'.repeat(36) },
    { seat: -1 },
    { seat: roster.length },
    { seat: 0.1 },
    { seat: '0' },
    { state: { ...state, hidden: '2D' } },
    { game: 'arena', state: { id: deck[0].id, side: 'truth' } },
    { game: 'derby', state: { id: 'missing' } },
  ]) {
    expect((await post(api, { ...hand, ...patch })).code).toBe(400);
  }
  expect((await post(api, hand, { headers: { 'x-casino-table': 'flower' } })).code).toBe(400);
  expect((await post(api, hand, { raw: '{' })).code).toBe(400);
  expect((await post(api, hand, { raw: '牌'.repeat(6000) })).code).toBe(413);
  expect(source).not.toHaveBeenCalled();
});

it('routes a custom model to its requested seat and rejects replies from the old default', async () => {
  const selected = hedraModels.find((m) => m.id.startsWith('glm-') && !roster.includes(m))!;
  const provider = fake();
  provider.reply.mockResolvedValueOnce({ model: selected.id, text: '{"move":"hit"}', ms: 3 });
  vi.mocked(hedraProvider).mockReturnValueOnce(provider).mockReturnValueOnce(provider);
  const api = moveApi(true);
  const body = { ...hand, seat: 1, modelId: selected.id };
  expect(await post(api, body)).toMatchObject({ code: 200, data: { model: selected.id, move: 'hit', ms: 3 } });
  expect(hedraProvider).toHaveBeenCalledWith('table', undefined, [roster[0], selected, roster[2]]);
  expect(provider.check).toHaveBeenCalledExactlyOnceWith([2]);
  expect(provider.reply).toHaveBeenCalledExactlyOnceWith(2, expect.anything());
  expect(await post(api, body)).toMatchObject({ code: 503, data: { error: 'model' } });
  expect(provider.reply).toHaveBeenCalledTimes(2);
});

it('checks the requested one-based seat once and sends a strict public move schema', async () => {
  const p = fake();
  expect(
    await post(
      moveApi(true, () => p),
      { ...hand, seat: 2 },
    ),
  ).toMatchObject({ code: 200, data: { model: roster[2].id, move: 'stand', ms: 7 } });
  expect(p.check).toHaveBeenCalledExactlyOnceWith([3]);
  const [seat, turn] = p.reply.mock.calls[0];
  expect(seat).toBe(3);
  expect(turn.data).toMatchObject({ state: { cards: state.cards, up: state.up }, legal: ['hit', 'stand', 'double'] });
  expect(turn.schema).toEqual({
    type: 'object',
    properties: {
      move: { type: 'string', enum: ['hit', 'stand', 'double'] },
      zh: { type: 'string' },
      en: { type: 'string' },
    },
    required: ['move', 'zh', 'en'],
    additionalProperties: false,
  });
});
it('filters unsafe commentary and rejects malformed, wrong-model and illegal outputs', async () => {
  const prompt = promptFor('blackjack', state);
  expect(await decide(prompt, 0, fake({ move: 'hit', zh: '<hidden>', en: 'line\nbreak', raw: 'secret' }))).toEqual({
    move: 'hit',
    model: roster[0].id,
    ms: 7,
  });
  const p = fake();
  for (const [model, text] of [
    [roster[0].id, 'not-json'],
    [roster[1].id, '{"move":"hit"}'],
    [roster[0].id, '{"move":"split"}'],
  ]) {
    p.reply.mockResolvedValueOnce({ model, text, ms: 1 });
    await expect(decide(prompt, 0, p)).rejects.toThrow('model');
  }
});

it('only permits legal raises and the legal club moves returned by each game engine', async () => {
  const prompt = promptFor('holdem', poker);
  const p = fake({ move: 'raise', raiseTo: prompt.minRaise, en: 'Raise', zh: '加注' });
  expect(
    (
      await post(
        moveApi(true, () => p),
        { game: 'holdem', seat: 0, state: poker },
      )
    ).data,
  ).toMatchObject({ move: 'raise', raiseTo: prompt.minRaise });
  expect(p.reply.mock.calls[0][1].schema).toMatchObject({ properties: { raiseTo: { type: 'integer' } } });
  for (const raiseTo of [prompt.minRaise! - 1, prompt.maxRaise! + 1, prompt.minRaise! + 0.5, undefined]) {
    await expect(decide(prompt, 0, fake({ move: 'raise', raiseTo }))).rejects.toThrow('model');
  }
  for (const game of ['dice', 'flower'] as const) {
    const view = viewForActor(createClub(game, 3, 7654, 0));
    const move = view.moves[0];
    const api = moveApi(true, () => fake({ move, en: 'OK', zh: '好' }));
    expect(await post(api, { game, seat: 0, state: view })).toMatchObject({ code: 200, data: { move } });
  }
});

it('serves original and modified Arena cards and integer Derby questions without stored results', async () => {
  for (const side of ['original', 'modified'] as const) {
    const card = deck[0];
    const p = fake({ move: card.options[0] });
    const r = await post(
      moveApi(true, () => p),
      { game: 'arena', seat: 0, state: { id: card.id, side } },
    );
    expect(r.code).toBe(200);
    const turn = p.reply.mock.calls[0][1];
    expect(turn.schema).toMatchObject({
      required: ['move'],
      properties: { move: { type: 'string', enum: card.options } },
    });
    expect(turn.data).toEqual({
      state: { question: card[side].en.replace(/Reply with one letter only\.?/i, '') },
      legal: card.options,
    });
  }
  const prompt = promptFor('derby', { id: quiz.id });
  expect(prompt.data).toEqual({ question: quiz.en, data: quiz.data });
  const p = fake({ move: -7 });
  const result = await post(
    moveApi(true, () => p),
    { game: 'derby', seat: 0, state: { id: quiz.id } },
  );
  expect(result).toMatchObject({ code: 200, data: { move: '-7' } });
  expect(p.reply.mock.calls[0][1].schema).toMatchObject({
    properties: { move: { type: 'integer' } },
    required: ['move'],
  });
  for (const move of ['7', 0.5, Number.MAX_SAFE_INTEGER + 1])
    await expect(decide(prompt, 0, fake({ move }))).rejects.toThrow('model');
});
it('isolates the Derby reasoning profile across normal legs and both Treg stages', async () => {
  const api = moveApi(true);
  for (const state of [{ id: quiz.id }, { id: tool.id }, { id: tool.id, lookup: '2' }]) {
    vi.mocked(hedraProvider).mockReturnValueOnce(fake({ move: state.id === quiz.id ? 7 : '1' }));
    expect(await post(api, { game: 'derby', seat: 1, state })).toMatchObject({
      code: 200,
      data: { derbyProfile: 'reasoning' },
    });
    expect(hedraProvider).toHaveBeenLastCalledWith('derby', undefined, roster);
  }
  vi.mocked(hedraProvider).mockReturnValueOnce(fake());
  const regular = await post(api);
  expect(regular.code).toBe(200);
  expect(regular.data).not.toHaveProperty('derbyProfile');
  expect(hedraProvider).toHaveBeenLastCalledWith('table', undefined, roster);
});

it('scores only an authenticated Derby output limit and never treats model or network errors as zero', async () => {
  const p = fake();
  const api = moveApi(true, () => p);
  const body = { game: 'derby', seat: 0, state: { id: quiz.id } };
  p.reply.mockRejectedValueOnce(new HedraOutputLimit(roster[0].id, 3000));
  expect(await post(api, body)).toMatchObject({
    code: 200,
    data: { model: roster[0].id, ms: 3000, status: 'limit', move: '', derbyProfile: 'reasoning' },
  });
  for (const error of [
    new HedraOutputLimit(roster[1].id, 100),
    Error('Truncated'),
    Error('Hedra transport unavailable'),
  ]) {
    p.reply.mockRejectedValueOnce(error);
    expect((await post(api, body)).code).toBe(503);
  }
  p.reply.mockRejectedValueOnce(new HedraOutputLimit(roster[0].id, 3000));
  expect((await post(api, { ...hand, seat: 0 })).code).toBe(503);
});

it('never sends the second Treg call or retries a lane after a lookup hits its token ceiling', async () => {
  const ask = vi.fn(async () => ({
    model: roster[0].id,
    move: '',
    ms: 4100,
    derbyProfile: 'reasoning' as const,
    status: 'limit' as const,
  }));
  const job = { tasks: [{ seat: 0, id: tool.id, lookup: true }], tools: new Map(), done: new Map() };
  for (let i = 0; i < 2; i++) {
    expect(await runQuiz('derby', job, new AbortController().signal, () => {}, ask)).toMatchObject([
      { id: tool.id, status: 'limit', ms: 4100 },
    ]);
  }
  expect(ask).toHaveBeenCalledTimes(1);
});

it('Treg lookup returns only the selected frozen schema and the server-derived receipt', async () => {
  const id = tool.id;
  const menu = catalog.menus[id as keyof typeof catalog.menus];
  const choices = promptFor('derby', { id });
  expect(choices.data).toEqual({ goal: tool.en, entries: menu.map((i, k) => [k + 1, catalog.entries[i].id]) });
  for (const lookup of ['0', '5', 1, null]) expect(() => promptFor('derby', { id, lookup })).toThrow();
  const lookup = (await decide(choices, 1, fake({ move: '2' }))).move;
  const selected = catalog.entries[menu[1]];
  const q = promptFor('derby', { id, lookup });
  expect(q.data).toEqual({ question: tool.en, choices: tool.data, catalogResult: selected });
  const p = fake({ move: '1', tool: 'forged', evidence: 'untrusted' });
  expect(
    (
      await post(
        moveApi(true, () => p),
        { game: 'derby', seat: 1, state: { id, lookup } },
      )
    ).data,
  ).toMatchObject({
    move: '1',
    tool: selected.id,
    evidence: 'required ' + selected.required.length + ' · optional ' + selected.optional.length,
  });
});

it('reserves a request ID once even on ambiguous failure and returns only a public error', async () => {
  const p = fake(),
    api = moveApi(true, () => p);
  const body = { ...hand, id: randomUUID() };
  p.reply.mockRejectedValueOnce(Error('Hedra transport unavailable · private trace'));
  expect(await post(api, body)).toMatchObject({ code: 503, data: { error: 'offline' } });
  expect((await post(api, body)).code).toBe(429);
  expect((await post(api, { ...body, modelId: roster[1].id })).code).toBe(429);
  expect((await post(api, { game: 'holdem', state: poker, id: body.id, seat: 1 })).code).toBe(429);
  expect(p.reply).toHaveBeenCalledTimes(1);
  p.check.mockRejectedValueOnce(new HedraGuardError('budget'));
  expect(await post(api)).toMatchObject({ code: 503, data: { error: 'budget' } });
  p.check.mockRejectedValueOnce(new HedraGuardError('ledger'));
  expect(await post(api)).toMatchObject({ code: 503, data: { error: 'ledger' } });
  expect(p.reply).toHaveBeenCalledTimes(1);
});
it('bounds concurrent paid requests and releases all four slots when they finish', async () => {
  const p = fake(),
    api = moveApi(true, () => p);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  p.check.mockImplementation(() => gate);
  const jobs = Array.from({ length: 4 }, () => post(api));
  try {
    await vi.waitFor(() => expect(p.check).toHaveBeenCalledTimes(4));
    expect((await post(api)).code).toBe(429);
  } finally {
    release();
  }
  expect((await Promise.all(jobs)).map((r) => r.code)).toEqual([200, 200, 200, 200]);
  expect((await post(api)).code).toBe(200);
});
it('caps paid turns at 60 per minute across tables', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
  const p = fake(),
    api = moveApi(true, () => p);
  for (let i = 0; i < 60; i++) expect((await post(api)).code).toBe(200);
  expect((await post(api, { game: 'holdem', seat: 1, state: poker })).code).toBe(429);
  expect(p.check).toHaveBeenCalledTimes(60);
  clock.mockReturnValue(61001);
  expect((await post(api)).code).toBe(200);
});

it.each([3, 4, 5])('checks and calls the selected extra model at zero-based slot %i', async (seat) => {
  const selected = hedraModels.at(-1)!;
  const provider = fake();
  provider.reply.mockResolvedValueOnce({ model: selected.id, text: '{"move":"stand"}', ms: 5 });
  vi.mocked(hedraProvider).mockReturnValueOnce(provider);
  const api = moveApi(true);
  expect((await post(api, { ...hand, seat, modelId: selected.id })).code).toBe(200);
  expect(vi.mocked(hedraProvider).mock.calls.at(-1)?.[2]?.[seat]).toEqual(selected);
  expect(provider.check).toHaveBeenCalledExactlyOnceWith([seat + 1]);
  expect(provider.reply.mock.calls[0][0]).toBe(seat + 1);
  expect((await post(api, { ...hand, seat: 6, modelId: selected.id })).code).toBe(400);
  expect(provider.reply).toHaveBeenCalledTimes(1);
});

it('admits six simultaneous Derby answers, rejects a seventh, and keeps the normal table ceiling', async () => {
  const p = fake({ move: 42 });
  const api = moveApi(true, () => p);
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  p.check.mockImplementation(() => gate);
  const body = { game: 'derby', seat: 0, state: { id: quiz.id } };
  const jobs = Array.from({ length: 6 }, () => post(api, body));
  try {
    await vi.waitFor(() => expect(p.check).toHaveBeenCalledTimes(6));
    expect((await post(api, body)).code).toBe(429);
    expect((await post(api, hand)).code).toBe(429);
  } finally {
    release();
  }
  expect((await Promise.all(jobs)).map((r) => r.code)).toEqual(Array(6).fill(200));
});
