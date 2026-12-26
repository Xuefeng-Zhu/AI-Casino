import { it, expect } from 'vitest';
import { competition, toolType } from '../src/derby';
import { hedraModels } from '../src/hedraRoster';
import { derbyProgress, liveLegs, raceTasks, type DerbyPending } from '../src/hedraDerby';
import { runQuiz, type QuizAnswer } from '../src/HedraQuiz';
import type { ModelMove, requestMove } from '../src/hedraGames';

// Put the Treg leg second to exercise a gap before already completed legs.
const ids = competition
  .filter((q) => q.type !== toolType)
  .slice(0, 3)
  .map((q) => q.id);
ids.splice(1, 0, competition.find((q) => q.type === toolType)!.id);
const signal = new AbortController().signal;

function fixture(count = 3) {
  const models = hedraModels.slice(-count).reverse();
  const tasks = raceTasks(ids, models);
  const save: DerbyPending = { modelIds: models.map((m) => m.id), tools: [], done: [] };
  const answers: QuizAnswer[] = tasks.map(({ id, seat, modelId: model, lookup }, i) => {
    const base: ModelMove = { model, move: '2', derbyProfile: 'reasoning', ms: 14 };
    if (lookup) save.tools.push([i, base]);
    return {
      ...base,
      seat,
      id,
      ms: 50 + i,
      move: lookup ? '4' : String(i - 1),
      ...(lookup && { tool: 'lookup.example', evidence: 'required 1 · optional 2' }),
    };
  });
  save.done = answers.map((r, i) => [i, r]);
  return { models, save, answers };
}

it.each([3, 4, 5, 6])('only returns the consecutive complete legs for %i runners, independent of reply order', (n) => {
  const { models, save, answers } = fixture(n);
  const full = liveLegs(ids, answers, models);
  const all = [...save.done].reverse();
  save.tools.reverse();
  save.done = [];
  const initial = derbyProgress(ids, save);
  expect(initial.questions).toEqual([]);
  expect(initial.models).toEqual(models);
  expect(initial.job.tasks).toEqual(raceTasks(ids, models));
  expect(initial.job.tools.size).toBe(n);
  expect(initial.job.done.size).toBe(0);
  // The last two legs are complete before every runner has finished the first.
  save.done = all.filter(([i]) => i !== 0 && i !== n);
  expect(derbyProgress(ids, save).questions).toHaveLength(0);
  save.done.push(all.at(-1)!);
  const partial = derbyProgress(ids, JSON.parse(JSON.stringify(save)));
  expect(partial.questions).toEqual(full.slice(0, 1));
  expect(partial.job.done.size).toBe(4 * n - 1);
  expect(partial.job.tools.get(n)).toEqual(save.tools.at(-1)![1]);
  save.done.push([n, answers[n]]);
  const complete = derbyProgress(ids, save);
  expect(complete.questions).toEqual(full);
  expect(complete.job.tasks.map((_, i) => complete.job.done.get(i))).toEqual(answers);
  expect(partial.job.done.has(n)).toBe(false);
});

it('resumes only missing answers, retaining lookup time and both kinds of token limits', async () => {
  const { models, save } = fixture();
  save.done = save.done.filter(([i]) => ![3, 4, 5, 11].includes(i));
  save.tools[1][1] = { ...save.tools[1][1], status: 'limit', move: '' };
  save.tools.splice(2, 1);
  const { job, questions } = derbyProgress(ids, save);
  expect(questions).toHaveLength(1);
  const calls: [string, number, string | undefined][] = [];
  const ask: typeof requestMove = async (_, seat, state, _signal, model) => {
    const { id, lookup } = state as { id: string; lookup?: string };
    calls.push([id, seat, lookup]);
    const result: ModelMove = { model: model!, ms: 20, derbyProfile: 'reasoning', move: '3' };
    if (!lookup) return result;
    if (seat === 0) return { ...result, status: 'limit', move: '' };
    return { ...result, tool: 'lookup.example', evidence: 'public' };
  };
  const replies = await runQuiz('derby', job, signal, () => {}, ask);
  expect(calls).toHaveLength(4);
  expect(calls).toEqual(
    expect.arrayContaining([
      [ids[1], 0, '2'],
      [ids[1], 2, undefined],
      [ids[1], 2, '3'],
      [ids[3], 2, undefined],
    ]),
  );
  expect(replies[3]).toMatchObject({ status: 'limit', move: '', ms: 34 });
  expect(replies[4]).toMatchObject({ status: 'limit', move: '', ms: 14 });
  expect(replies[5]).toMatchObject({ move: '3', ms: 40 });
  const restored = derbyProgress(ids, { ...save, tools: [...job.tools], done: [...job.done] });
  expect(restored.questions).toEqual(liveLegs(ids, replies, models));
  expect(await runQuiz('derby', restored.job, signal, () => {}, ask)).toEqual(replies);
  expect(calls).toHaveLength(4);
});

it('rejects stale question IDs, changed rosters, duplicate or malformed Map entries before resuming', () => {
  const { save } = fixture();
  for (const invalid of [ids.slice(1), [...ids, ids[0]], [ids[0], ...ids.slice(0, 3)], ['unknown', ...ids.slice(1)]])
    expect(() => derbyProgress(invalid, save)).toThrow();
  for (const modelIds of [
    save.modelIds.slice(1),
    hedraModels.slice(0, 7).map((m) => m.id),
    [...save.modelIds].reverse(),
    [save.modelIds[0], ...save.modelIds.slice(0, 2)],
    ['retired', ...save.modelIds.slice(1)],
  ])
    expect(() => derbyProgress(ids, { ...save, modelIds })).toThrow();
  for (const key of ['done', 'tools'] as const) {
    const entries = save[key];
    for (const malformed of [
      null,
      {},
      [...entries, entries[0]],
      [[-1, entries[0][1]]],
      [[12, entries[0][1]]],
      [[0.5, entries[0][1]]],
      [['3', entries[0][1]]],
      [[3]],
      [[3, entries[0][1], 1]],
      [null],
    ])
      expect(() => derbyProgress(ids, { ...save, [key]: malformed })).toThrow();
  }
});

it('validates even an isolated later answer and does not accept tool details on a regular leg', () => {
  const { save, answers } = fixture();
  const reply = answers[11];
  for (const bad of [
    { id: ids[0] },
    { model: save.modelIds[0] },
    { seat: 1 },
    { ms: 0 },
    { ms: 2.1 },
    { ms: Infinity },
    { derbyProfile: undefined },
    { derbyProfile: 'legacy' },
    { status: 'limit' },
    { status: 'ok' },
    { move: '' },
    { move: ' ' },
    { move: '1.2' },
    { move: '1e2' },
    { move: 3 },
    { move: '0x10' },
    { tool: 'mismatch' },
    { evidence: 'bad' },
  ])
    expect(() => derbyProgress(ids, { ...save, done: [[11, { ...reply, ...bad } as QuizAnswer]] })).toThrow();
});

it('rejects invalid Treg choices, unmatched answers and inconsistent cumulative times', () => {
  const { save, answers } = fixture();
  const choice = save.tools[0][1];
  const answer = answers[3];
  for (const bad of [
    { model: save.modelIds[1] },
    { move: '0' },
    { move: '5' },
    { move: ' 1' },
    { move: '1.0' },
    { move: '' },
    { status: 'limit' },
    { ms: -2 },
    { derbyProfile: undefined },
    { tool: 'wrong' },
    { id: ids[2] },
    { seat: 1 },
  ])
    expect(() => derbyProgress(ids, { ...save, done: [], tools: [[3, { ...choice, ...bad } as ModelMove]] })).toThrow();
  expect(() => derbyProgress(ids, { ...save, done: [], tools: [[0, choice]] })).toThrow();
  expect(() => derbyProgress(ids, { ...save, tools: [] })).toThrow();
  for (const bad of [
    { move: '5' },
    { move: '0' },
    { move: 'x' },
    { tool: '' },
    { evidence: undefined },
    { ms: 14 },
    { ms: 1 },
  ])
    expect(() => derbyProgress(ids, { ...save, done: [[3, { ...answer, ...bad }]] })).toThrow();
  const limit = { ...choice, status: 'limit' as const, move: '' };
  const limited: DerbyPending = { ...save, tools: [[3, limit]], done: [[3, answer]] };
  expect(() => derbyProgress(ids, limited)).toThrow();
  limited.done = [[3, { ...limit, id: answer.id, seat: 0, ms: 15 }]];
  expect(() => derbyProgress(ids, limited)).toThrow();
});

it('does not persist rejected live Treg choices or answers, and retries only the failed stage', async () => {
  const { save } = fixture();
  save.done = save.done.filter(([index]) => index !== 3);
  save.tools = save.tools.filter(([index]) => index !== 3);
  const { job } = derbyProgress(ids, save);
  const checkpoint = () => derbyProgress(ids, { ...save, tools: [...job.tools], done: [...job.done] });
  const lookups: (string | undefined)[] = [];
  const ask: typeof requestMove = async (_, seat, state, _signal, model) => {
    const { lookup } = state as { lookup?: string };
    lookups.push(lookup);
    const move = lookups.length === 1 || lookups.length === 3 ? '9' : '2';
    return {
      model: model!,
      ms: 15,
      derbyProfile: 'reasoning',
      move,
      ...(lookup && { tool: 'example', evidence: 'required' }),
    };
  };
  await expect(runQuiz('derby', job, signal, checkpoint, ask)).rejects.toThrow('model');
  expect(job.tools.has(3)).toBe(false);
  await expect(runQuiz('derby', job, signal, checkpoint, ask)).rejects.toThrow('model');
  expect(job.tools.has(3)).toBe(true);
  expect(job.done.has(3)).toBe(false);
  expect(job.done.size).toBe(11);
  await runQuiz('derby', job, signal, checkpoint, ask);
  expect(lookups).toEqual([undefined, undefined, '2', '2']);
  expect(checkpoint().questions).toHaveLength(4);
});
