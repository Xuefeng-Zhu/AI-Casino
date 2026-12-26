import { expect, it, vi, afterEach } from 'vitest';
import { createNeonTable, promptFor, type Provider, type Turn } from '../operator/neonTable';
import { startSpy, word } from '../src/undercover';
import { models } from '../operator/blackjackPilot';
import { lineup, type SpyView, type SpyAction } from '../src/spyProtocol';
import { checkFree } from '../operator/checkFree';
import { neonProvider } from '../operator/spyNeon';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const action = (s: SpyView, a: SpyAction) => ({ kind: 'act' as const, id: s.id, revision: s.revision, action: a });
const start = { kind: 'start', lang: 'en', role: 0 } as const;
const speak = { kind: 'speak', clue: 'Familiar after hours' } as const;
const vote = { kind: 'vote', seat: 2 } as const;
const ask = { kind: 'ask', seat: 2 } as const;
const answer = (i: number, t: Turn) => ({
  model: models[i - 1].id,
  ms: 123,
  text: t.data.eligible ? (i === 1 ? '2' : '1') : 'Mellow hint ' + i + ' number ' + t.data.publicTable[i].clues.length,
});
function setup(reply: Provider['reply'] = async (i, t) => answer(i, t)) {
  const model = vi.fn(reply),
    check = vi.fn(async (_ids: number[]) => {});
  const table = createNeonTable({ check, reply: model });
  return { model, check, table };
}
it('has four different actual endpoints in UI order', () => {
  expect(lineup).toEqual(models.map((m) => m.short));
  expect(new Set(models.map((m) => m.returned)).size).toBe(4);
});
it('isolates the hidden role, word and secret votes', () => {
  const r = startSpy(0, 1, 1, 5);
  r.clues[0].push({ en: 'Public remark', zh: '公开' });
  for (let i = 1; i <= 4; i++) {
    const { data } = promptFor(r, i, 'vote', 'en', '', false);
    expect(data.role).toBe(i === 1 ? 'spy' : 'citizen');
    expect(data.word).toBe(word(r, i).name.en);
    expect(JSON.stringify(data)).not.toContain(word(r, i === 1 ? 2 : 1).name.en);
    expect(data.eligible).not.toContain(i);
    expect(data.publicTable[0].clues).toEqual(['Public remark']);
    expect(Object.keys(data).sort()).toEqual(['eligible', 'publicTable', 'role', 'round', 'seat', 'word']);
  }
});
it('collects 4 clues, one challenge, then 4 simultaneous ballots that decide the game', async () => {
  const { table, model } = setup();
  const s = (await table(start)) as SpyView;
  expect(s.spy).toBe(-1);
  expect(s.words).toBeUndefined();
  expect(s).not.toHaveProperty('pair');
  expect(await table(action(s, { kind: 'speak', clue: s.mine.en }))).toEqual({ error: 'invalidClue' });
  expect(model).not.toHaveBeenCalled();
  const a = (await table(action(s, speak))) as SpyView;
  expect(a.clues.map((c) => c.length)).toEqual([1, 1, 1, 1, 1]);
  for (const [, t] of model.mock.calls) expect(t.data.publicTable.flatMap((c) => c.clues)).toEqual([speak.clue]);
  const b = (await table(action(a, ask))) as SpyView;
  expect(b.asked).toBe(2);
  expect(b.clues[2]).toHaveLength(2);
  expect(await table(action(b, ask))).toEqual({ error: 'invalid' });
  const c = (await table(action(b, vote))) as SpyView;
  expect(c.votes).toEqual([2, 2, 1, 1, 1]);
  expect(c.out).toBe(1);
  expect(c.receipts).toHaveLength(9);
  expect(model.mock.calls.map(([i]) => i)).toEqual([1, 2, 3, 4, 2, 1, 2, 3, 4]);
  for (const [, t] of model.mock.calls.slice(5)) expect(t.data.publicTable[2].clues.length).toBe(2);
  expect(await table(action(b, vote))).toEqual(c);
  expect(model).toHaveBeenCalledTimes(9);
});
it('retries only missing or invalid seats and never substitutes a local bot', async () => {
  const { table, model, check } = setup();
  const s = (await table(start)) as SpyView;
  model.mockRejectedValueOnce(Error('unavailable'));
  expect(await table(action(s, speak))).toEqual({ error: 'model', seats: ['Opus'] });
  expect(await table(action(s, { ...speak, clue: 'Change midway' }))).toEqual({ error: 'invalid' });
  const a = (await table(action(s, speak))) as SpyView;
  expect(check).toHaveBeenLastCalledWith([1]);
  expect(a.receipts.length).toBe(4);
  model.mockResolvedValueOnce({ text: '1', ms: 24, model: models[0].id });
  expect(await table(action(a, vote))).toEqual({ error: 'model', seats: ['Opus'] });
  const c = (await table(action(a, vote))) as SpyView;
  expect(c.votes).toEqual([2, 2, 1, 1, 1]);
  expect(model).toHaveBeenCalledTimes(10);
});
it('never asks eliminated players for another clue or vote', async () => {
  const { table, model } = setup(async (i, t) => ({
    ...answer(i, t),
    ...(t.data.eligible ? { text: String(t.data.eligible.filter((x) => x !== 0)[0]) } : {}),
  }));
  let s = (await table({ ...start, role: 1 })) as SpyView;
  for (let round = 1; round <= 3; round++) {
    const n = s.alive.length - 1;
    const a = (await table(action(s, { kind: 'speak', clue: 'Misty morning ' + round }))) as SpyView;
    const c = (await table(action(a, { kind: 'vote', seat: s.alive[1] }))) as SpyView;
    expect(c.votes.filter((v) => v !== -1)).toHaveLength(n + 1);
    expect(c.receipts.filter((e) => e.round === round)).toHaveLength(n * 2);
    if (round < 3) s = (await table(action(c, { kind: 'next' }))) as SpyView;
    else {
      expect(c.phase).toBe('won');
      expect(c.words?.length).toBe(5);
    }
  }
  expect(model).toHaveBeenCalledTimes(18);
});
it('rejects failed price checks and concurrent requests without duplicate work', async () => {
  const { table, check, model } = setup();
  const s = (await table(start)) as SpyView;
  check.mockRejectedValueOnce(Error('403'));
  expect(await table(action(s, speak))).toEqual({ error: 'pricing' });
  expect(model).not.toHaveBeenCalled();
  const pending = table(action(s, speak));
  expect(await table(action(s, speak))).toEqual({ error: 'busy' });
  await pending;
  expect(model).toHaveBeenCalledTimes(4);
});
it.each(['public', 'account'])('blocks any nonzero %s price', async (side) => {
  const id = 'example';
  const fake = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        neon: {
          models: {
            [id]: {
              released: true,
              modalities: { output: ['text'] },
              reasoning_options: [{ values: ['low'] }],
              cost: { input: 0, output: 0, extra: side === 'public' ? 1 : 0 },
            },
          },
        },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id,
            supported_parameters: ['reasoning_effort'],
            pricing: { prompt: '0', completion: side === 'account' ? '1' : '0' },
          },
        ],
      }),
    );
  vi.stubGlobal('fetch', fake);
  await expect(checkFree('https://test.neon.tech', { authorization: 'unused' }, [{ id }], 'low')).rejects.toThrow();
});
it('checks the actual returned model, excludes private fields and rejects truncated content', async () => {
  vi.stubEnv('NEON_AI_GATEWAY_BASE_URL', 'https://test.neon.tech');
  vi.stubEnv('NEON_AI_GATEWAY_API_KEY', 'unused');
  const p = neonProvider();
  const turn = promptFor(startSpy(0, 1, 0, 5), 1, 'speak', 'en', 'place', false);
  const fake = vi.fn();
  vi.stubGlobal('fetch', fake);
  const mock = (model: string, stop: string) =>
    Response.json({
      model,
      choices: [{ finish_reason: stop, message: { content: 'Deep blue', reasoning: 'hidden' } }],
    });
  fake
    .mockResolvedValueOnce(mock('incorrect', 'stop'))
    .mockResolvedValueOnce(mock(models[0].returned, 'length'))
    .mockResolvedValueOnce(mock(models[0].returned, 'stop'));
  await expect(p.reply(1, turn)).rejects.toThrow();
  await expect(p.reply(1, turn)).rejects.toThrow();
  expect(await p.reply(1, turn)).toEqual({ text: 'Deep blue', model: models[0].id, ms: expect.any(Number) });
});

it('uses only three models for Quick and holds throttled seats until retry', async () => {
  let now = 100;
  const model = vi.fn(async (i: number, t: Turn) => answer(i, t));
  model.mockRejectedValueOnce({ retrySeconds: 60 });
  const go = createNeonTable({ reply: model, check: async () => {} }, () => now);
  const s = (await go({ ...start, quick: true })) as SpyView;
  expect(s.names).toEqual(lineup.slice(0, 3));
  const limited = { error: 'limited', seats: ['Opus'], retryAt: 60100 };
  expect(await go(action(s, speak))).toEqual(limited);
  expect(await go(action(s, speak))).toEqual(limited);
  expect(model).toHaveBeenCalledTimes(3);
  now = 60101;
  const a = (await go(action(s, speak))) as SpyView;
  expect(a.receipts).toHaveLength(3);
  expect(model).toHaveBeenCalledTimes(4);
});
