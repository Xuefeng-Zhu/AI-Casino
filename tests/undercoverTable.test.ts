import { HedraGuardError } from '../operator/hedraGuard';
import { expect, it, vi, afterEach } from 'vitest';
import { createUndercoverTable, promptFor, type Provider, type Turn } from '../operator/undercoverTable';
import { startSpy, word, type WordPair } from '../src/undercover';
import { hedraSpyModels as models } from '../src/hedraRoster';
import { lineup, type SpyView, type SpyAction } from '../src/spyProtocol';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const action = (s: SpyView, a: SpyAction) => ({ kind: 'act' as const, id: s.id, revision: s.revision, action: a });
const topic = async () => ({
  model: 'writer',
  ms: 24,
  pair: [
    { zh: '飞机', en: 'Plane' },
    { zh: '直升机', en: 'Helicopter' },
  ] as WordPair,
});
const start = { kind: 'start', lang: 'en' } as const;
const speak = { kind: 'speak', clue: 'Familiar after hours' } as const;
const vote = { kind: 'vote', seat: 2 } as const;
const ask = { kind: 'ask', seat: 2 } as const;
// Test voters recognize earlier clues, never a fixed number or row.
const clues = [
  ['Long queues before boarding', 'I carry a small bag', 'It can be bumpy'],
  ['The seats are narrow', 'Sometimes my ears hurt', 'It gets chilly'],
  ['You see tiny houses', 'Clouds outside the window', 'A noisy engine'],
  ['I always buckle up', 'Usually pack light', 'A little turbulence'],
];
const reasons = [
  'The detail is rather vague',
  'This sounds quite unusual',
  'That detail stands out',
  'The clue is too general',
];
function answer(i: number, { data }: Turn) {
  const result = { model: models[i - 1].id, ms: 123 };
  if (!data.eligible) {
    const own = data.publicTable.find((c) => c.seat === data.seat)!;
    return { ...result, text: clues[i - 1][own.clues.length] };
  }
  const first = clues
    .map((row) => row[0])
    .map((clue) => data.publicTable.find((c) => c.active && c.seat !== data.seat && c.clues[0] === clue))
    .find(Boolean)!;
  return { ...result, text: JSON.stringify({ vote: first.seat, reason: reasons[i - 1] }) };
}
function seeded() {
  let seed = 47;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
function setup(reply: Provider['reply'] = async (i, t) => answer(i, t), random = seeded()) {
  const model = vi.fn(reply),
    check = vi.fn(async (_ids: number[]) => {});
  const table = createUndercoverTable({ check, reply: model }, topic, Date.now, random);
  return { model, check, table };
}
it('has four different actual endpoints in UI order', () => {
  expect(lineup).toEqual(models.map((m) => m.short));
  expect(new Set(models.map((m) => m.id)).size).toBe(4);
});
it('isolates the hidden role, word and secret votes', () => {
  const r = startSpy(0, 1, 1, 5);
  r.clues[0].push({ en: 'Public remark', zh: '公开' });
  for (let i = 1; i <= 4; i++) {
    const { data } = promptFor(r, i, 'vote', 'en', '', false);
    expect(data).not.toHaveProperty('role');
    expect(data.word).toBe(word(r, i).name.en);
    expect(JSON.stringify(data)).not.toContain(word(r, i === 1 ? 2 : 1).name.en);
    expect(data.seat).toBe(i + 1);
    expect(data.eligible).not.toContain(data.seat);
    expect(data.publicTable.find((c) => c.seat === 1)?.clues).toEqual(['Public remark']);
    expect(Object.keys(data).sort()).toEqual(['eligible', 'publicTable', 'round', 'seat', 'word']);
  }
});
it('shuffles public evidence and candidates independently, keeping only active rivals eligible', () => {
  const s = startSpy(0, 2, 0, 5);
  s.alive = [0, 1, 2, 4];
  const labels = [4, 5, 2, 1, 3];
  const random = seeded();
  const rosters = new Set<string>(),
    candidates = new Set<string>();
  let independent = false;
  for (let k = 0; k < 12; k++) {
    const { data } = promptFor(s, 1, 'vote', 'en', '', false, labels, random);
    const table = data.publicTable;
    const eligible = data.eligible!;
    const publicRivals = table.filter((c) => c.active && c.seat !== data.seat).map((c) => c.seat);
    expect(data.seat).toBe(5);
    expect([...eligible].sort()).toEqual([2, 3, 4]);
    expect(table.find((c) => !c.active)?.seat).toBe(1);
    rosters.add(table.map((c) => c.seat).join());
    candidates.add(eligible.join());
    if (publicRivals.join() !== eligible.join()) independent = true;
  }
  expect(rosters.size).toBeGreaterThan(1);
  expect(candidates.size).toBeGreaterThan(1);
  expect(independent).toBe(true);
});

it('moves the player among 1-based seat labels across deals and keeps each label stable through voting', async () => {
  const { table, model } = setup();
  const labels = new Set<number>();
  for (let k = 0; k < 10; k++) {
    model.mockClear();
    const s = (await table({ ...start, quick: true })) as SpyView;
    const a = (await table(action(s, speak))) as SpyView;
    const b = (await table(action(a, vote))) as SpyView;
    expect(b.votes).toEqual([2, 2, 1, 1]);
    const calls = model.mock.calls;
    const player = calls[3][1].data.publicTable.find((row) => row.clues.includes(speak.clue))!.seat;
    labels.add(player);
    const ids = calls.slice(0, 3).map(([, t]) => t.data.seat);
    expect([player, ...ids].sort()).toEqual([1, 2, 3, 4]);
    for (const [i, t] of calls.slice(3)) {
      expect(t.data.seat).toBe(ids[i - 1]);
      expect(t.data.eligible).toContain(player);
      expect(t.data.publicTable.find((row) => row.seat === player)?.clues).toEqual([speak.clue]);
      expect(t.system).not.toMatch(/seat\s*\d+\s+is\s+(?:a\s+)?(?:human|player)/i);
    }
  }
  expect(labels.size).toBeGreaterThan(1);
});

it('collects 4 clues, one challenge, then 4 simultaneous ballots that decide the game', async () => {
  const { table, model } = setup();
  const s = (await table(start)) as SpyView;
  expect(s.spy).toBe(-1);
  expect(s.words).toBeUndefined();
  expect(s).not.toHaveProperty('pair');
  expect(await table(action(s, { kind: 'speak', clue: s.mine.en }))).toEqual({ error: 'invalidClue' });
  expect(model).toHaveBeenCalledTimes(4);
  const a = (await table(action(s, speak))) as SpyView;
  expect(a.clues.map((c) => c.length)).toEqual([1, 1, 1, 1, 1]);
  for (const [, t] of model.mock.calls) {
    expect(t.data.publicTable.flatMap((c) => c.clues)).toEqual([]);
    expect(JSON.stringify(t)).not.toContain(speak.clue);
  }
  expect(a.clues[0][0].en).toBe(speak.clue);
  expect(new Set(model.mock.calls.map(([, t]) => t.system)).size).toBeGreaterThan(1);
  const b = (await table(action(a, ask))) as SpyView;
  expect(b.asked).toBe(2);
  expect(b.clues[2]).toHaveLength(2);
  expect(model.mock.calls[4][1].data.publicTable.flatMap((c) => c.clues)).toContain(speak.clue);
  expect(b.ballots ?? []).toEqual([]);
  expect(await table(action(b, ask))).toEqual({ error: 'invalid' });
  const c = (await table(action(b, vote))) as SpyView;
  expect(c.votes).toEqual([2, 2, 1, 1, 1]);
  expect(c.out).toBe(1);
  expect(c.receipts).toHaveLength(9);
  expect(model.mock.calls.map(([i]) => i)).toEqual([1, 2, 3, 4, 2, 1, 2, 3, 4]);
  for (const [, t] of model.mock.calls.slice(5)) {
    const challenged = t.data.publicTable.find((c) => c.seat === model.mock.calls[1][1].data.seat);
    expect(challenged?.clues).toEqual(clues[1].slice(0, 2));
    expect(JSON.stringify(t)).not.toContain(reasons[0]);
  }
  expect(c.ballots).toEqual(reasons.map((reason, i) => ({ round: 1, seat: i + 1, target: c.votes[i + 1], reason })));
  expect(await table(action(b, vote))).toEqual(c);
  expect(model).toHaveBeenCalledTimes(9);
});
it('retries only missing or invalid seats and never substitutes a local bot', async () => {
  const { table, model, check } = setup();
  model.mockRejectedValueOnce(Error('unavailable'));
  const s = (await table(start)) as SpyView;
  expect(await table(action(s, speak))).toEqual({ error: 'model', seats: ['GLM Flash'] });
  expect(await table(action(s, { ...speak, clue: 'Change midway' }))).toEqual({ error: 'invalid' });
  const a = (await table(action(s, speak))) as SpyView;
  expect(check).toHaveBeenLastCalledWith([1]);
  expect(a.receipts.length).toBe(4);
  expect(model.mock.calls[4][1].data).toEqual(model.mock.calls[0][1].data);
  expect(model.mock.calls[4][1].data.publicTable.flatMap((c) => c.clues)).toEqual([]);
  model.mockResolvedValueOnce({ text: '1', ms: 24, model: models[0].id });
  expect(await table(action(a, vote))).toEqual({ error: 'model', seats: ['GLM Flash'] });
  const c = (await table(action(a, vote))) as SpyView;
  expect(c.votes).toEqual([2, 2, 1, 1, 1]);
  expect(model).toHaveBeenCalledTimes(10);
});
it('retries a colliding clue without showing the writer the submitted or sibling clues', async () => {
  const { table, model } = setup();
  model.mockResolvedValueOnce({ text: speak.clue, ms: 10, model: models[0].id });
  const s = (await table(start)) as SpyView;
  expect(await table(action(s, speak))).toEqual({ error: 'model', seats: ['GLM Flash'] });
  const a = (await table(action(s, speak))) as SpyView;
  expect(model).toHaveBeenCalledTimes(5);
  expect(model.mock.calls[4][1].data).toEqual(model.mock.calls[0][1].data);
  for (const [, t] of model.mock.calls) {
    expect(t.data.publicTable.flatMap((row) => row.clues)).toEqual([]);
    expect(JSON.stringify(t)).not.toContain(speak.clue);
  }
  expect(a.clues.flat().map((c) => c.en)).toEqual([speak.clue, ...clues.map((row) => row[0])]);
});
it('keeps ballots private until all responses are valid and rejects self-votes, missing reasons and secret words', async () => {
  const { table, model, check } = setup();
  const s = (await table(start)) as SpyView;
  const a = (await table(action(s, speak))) as SpyView;
  const invalidBallots = [
    (t: Turn) => ({ vote: t.data.seat, reason: 'This clue seems inconsistent' }),
    (t: Turn) => ({ vote: t.data.eligible![0] }),
    (t: Turn) => ({ vote: t.data.eligible![0], reason: 'Plane and helicopter' }),
    (t: Turn) => ({ vote: t.data.eligible![0], reason: 'Kimi was too vague' }),
    (t: Turn) => ({ vote: t.data.eligible![0], reason: 'The human wrote less' }),
    (t: Turn) => ({ vote: t.data.eligible![0], reason: 'The spy wrote less' }),
    () => ({ vote: 0, reason: 'The detail seems unusual' }),
  ];
  for (const invalid of invalidBallots) {
    model.mockImplementationOnce(async (i, t) => ({ ...answer(i, t), text: JSON.stringify(invalid(t)) }));
    expect(await table(action(a, vote))).toEqual({ error: 'model', seats: ['GLM Flash'] });
    const current = (await table(action(s, speak))) as SpyView;
    expect(current.votes).toEqual([]);
    expect(current.ballots ?? []).toEqual([]);
    expect(current.receipts).toHaveLength(4);
    expect(await table(action(a, { ...vote, seat: 3 }))).toEqual({ error: 'invalid' });
  }
  const end = (await table(action(a, vote))) as SpyView;
  expect(end.ballots).toHaveLength(4);
  expect(end.votes).toEqual([2, 2, 1, 1, 1]);
  expect(check).toHaveBeenLastCalledWith([1]);
  expect(model).toHaveBeenCalledTimes(8 + invalidBallots.length);
  const retries = model.mock.calls.slice(8);
  for (const [, turn] of retries) {
    expect(turn.data).toEqual(model.mock.calls[4][1].data);
    expect(JSON.stringify(turn)).not.toContain(reasons[1]);
  }
});

it('never asks eliminated players for another clue or vote', async () => {
  // Keep the spy at the player's seat so that eliminating an AI cannot end play early.
  const { table, model } = setup(undefined, () => 0.999);
  let s = (await table(start)) as SpyView;
  for (let round = 1; round <= 3; round++) {
    expect(s.spy).toBe(-1);
    const n = s.alive.length - 1;
    const before = model.mock.calls.length - n;
    expect(before).toBe(s.receipts.length);
    const a = (await table(action(s, { kind: 'speak', clue: 'Misty morning ' + round }))) as SpyView;
    const prior = s.clues
      .flat()
      .map((c) => c.en)
      .sort();
    for (const [i, t] of model.mock.calls.slice(before)) {
      expect(s.alive).toContain(i);
      expect(t.data.publicTable.flatMap((c) => c.clues).sort()).toEqual(prior);
    }
    const c = (await table(action(a, { kind: 'vote', seat: s.alive[1] }))) as SpyView;
    expect(c.votes.filter((v) => v !== -1)).toHaveLength(n + 1);
    expect(c.receipts.filter((e) => e.round === round)).toHaveLength(n * 2);
    expect(c.ballots).toEqual([
      ...(s.ballots ?? []),
      ...s.alive.slice(1).map((i) => ({ round, seat: i, target: c.votes[i], reason: reasons[i - 1] })),
    ]);
    if (round < 3) s = (await table(action(c, { kind: 'next' }))) as SpyView;
    else {
      expect(c.phase).toBe('won');
      expect(c.spy).toBe(0);
      expect(c.words?.length).toBe(5);
    }
  }
  expect(model).toHaveBeenCalledTimes(18);
});
it('preserves successful clues and reports budget blocks both before and during a batch', async () => {
  const { table, check, model } = setup();
  check.mockRejectedValueOnce(new HedraGuardError('budget'));
  const s = (await table(start)) as SpyView;
  expect(await table(action(s, speak))).toEqual({ error: 'budget' });
  expect(model).not.toHaveBeenCalled();
  model.mockRejectedValueOnce(new HedraGuardError('budget'));
  expect(await table(action(s, speak))).toEqual({ error: 'budget' });
  expect(await table(action(s, speak))).toMatchObject({ phase: 'vote' });
  expect(check).toHaveBeenLastCalledWith([1]);
  expect(model).toHaveBeenCalledTimes(5);
});

it('rejects failed price checks and concurrent requests without duplicate work', async () => {
  const { table, check, model } = setup();
  check.mockRejectedValueOnce(Error('403'));
  const s = (await table(start)) as SpyView;
  expect(await table(action(s, speak))).toEqual({ error: 'pricing' });
  expect(model).not.toHaveBeenCalled();
  const pending = table(action(s, speak));
  expect(await table(action(s, speak))).toEqual({ error: 'busy' });
  await pending;
  expect(model).toHaveBeenCalledTimes(4);
});
it('uses only three models for Quick and holds throttled seats until retry', async () => {
  let now = 100;
  const model = vi.fn(async (i: number, t: Turn) => answer(i, t));
  model.mockRejectedValueOnce({ retrySeconds: 60 });
  const go = createUndercoverTable({ reply: model, check: async () => {} }, topic, () => now);
  const s = (await go({ ...start, quick: true })) as SpyView;
  expect(s.names).toEqual(lineup.slice(0, 3));
  const limited = { error: 'limited', seats: ['GLM Flash'], retryAt: 60100 };
  expect(await go(action(s, speak))).toEqual(limited);
  expect(await go(action(s, speak))).toEqual(limited);
  expect(model).toHaveBeenCalledTimes(3);
  now = 60101;
  const a = (await go(action(s, speak))) as SpyView;
  expect(a.receipts).toHaveLength(3);
  expect(model).toHaveBeenCalledTimes(4);
});

it('starts writing at deal time but never exposes a clue before a valid player submission', async () => {
  const { table, model } = setup();
  const s = (await table(start)) as SpyView;
  expect(model).toHaveBeenCalledTimes(4);
  expect(s.clues.flat()).toEqual([]);
  expect(s.receipts).toEqual([]);
  expect(await table(action(s, { kind: 'speak', clue: s.mine.en }))).toEqual({ error: 'invalidClue' });
  const stale = (await table({ ...action(s, speak), revision: 8 })) as SpyView;
  expect(stale.clues.flat()).toEqual([]);
  expect(stale.receipts).toEqual([]);
  const all = (await table(action(s, speak))) as SpyView;
  expect(all.clues.flat()).toHaveLength(5);
  expect(model).toHaveBeenCalledTimes(4);
});
