import { it, expect, vi, afterEach } from 'vitest';
import { resolveEntrants, hedraModels, sandboxModels } from '../src/hedraRoster';
import { arenaBet, arenaTasks, arenaScores, compareArena } from '../src/HedraArena';
import { quizWindow, runQuiz, type QuizJob } from '../src/HedraQuiz';
import { restoreDerbyRecords, derbyHistory, liveLegs, raceTasks, saveDerby } from '../src/hedraDerby';
import { liveSeason } from '../src/hallStats';
import { challenges } from '../src/lab';
import { draw, legsFor, standings } from '../src/derby';
import { form } from '../src/derbyForm';
import type { requestMove } from '../src/hedraGames';

const models = hedraModels.slice(-3).reverse();
const ids = models.map((m) => m.id);
afterEach(() => vi.unstubAllGlobals());

it('uses distinct, approved model IDs and preserves seat order', () => {
  expect(resolveEntrants(ids, 3)).toEqual(models);
  expect(resolveEntrants([], 0)).toBeUndefined();
  expect(resolveEntrants(ids, 4)).toBeUndefined();
  expect(resolveEntrants([ids[0], ids[1], ids[0]], 3)).toBeUndefined();
  expect(resolveEntrants(['anything', ...ids.slice(1)], 3)).toBeUndefined();
  expect(resolveEntrants(ids.join(','), 3)).toBeUndefined();
  const noSandbox = hedraModels.find((m) => !sandboxModels.includes(m))!;
  expect(resolveEntrants([noSandbox.id], 1, sandboxModels)).toBeUndefined();
  expect(new Set(hedraModels.map((m) => m.short)).size).toBe(hedraModels.length);
});

it('scores the changed question for duels and the drop for each trap', () => {
  expect(compareArena('showdown', [3, 0], [2, 3])).toBe(1);
  expect(compareArena('trap', [3, 0], [2, 3])).toBe(0);
  expect(compareArena('trap', [3, 2], [2, 1])).toBeNull();
  expect(compareArena('blind', [1, 3], [2, 2])).toBeNull();
});

it('runs each selected Derby model, remembers successful Treg lookups on retry and isolates history', async () => {
  const questions = draw(4, () => 0.25);
  const tasks = raceTasks(questions, models);
  const job: QuizJob = { tasks, done: new Map(), tools: new Map() };
  const signal = new AbortController().signal;
  const calls: string[] = [];
  let fail = true;
  const ask: typeof requestMove = async (_, seat, state, _signal, modelId) => {
    expect(modelId).toBe(ids[seat]);
    const { id, lookup } = state as { id: string; lookup?: string };
    calls.push(id + '/' + seat + '/' + (lookup ?? '-'));
    if (lookup && seat === 1 && fail) {
      fail = false;
      throw Error('busy');
    }
    return {
      model: modelId!,
      move: '1',
      ms: 42,
      derbyProfile: 'reasoning',
      ...(lookup && { tool: 'example', evidence: 'public' }),
    };
  };
  await expect(runQuiz('derby', job, signal, () => {}, ask)).rejects.toThrow('busy');
  const answers = await runQuiz('derby', job, signal, () => {}, ask);
  expect(calls).toHaveLength(16);
  expect(new Set(calls).size).toBe(15);
  expect(answers).toHaveLength(12);
  expect(answers.filter((a) => a.ms === 84)).toHaveLength(3);
  expect(liveLegs(questions, answers, models)).toHaveLength(4);
  expect(() => liveLegs(questions, answers)).toThrow('model');
  expect(() => liveLegs(questions, [{ ...answers[0], move: '' }, ...answers.slice(1)], models)).toThrow('model');
  const saved = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => saved.get(k),
    setItem: (k: string, v: string) => saved.set(k, v),
  });
  const old = answers.map(({ derbyProfile, ...a }) => a);
  saveDerby('legacy', questions, old, models);
  expect(derbyHistory(models)).toEqual([]);
  expect(derbyHistory(models, 'legacy')).toHaveLength(4);
  expect(() => saveDerby('mixed', questions, [old[0], ...answers.slice(1)], models)).toThrow('model');
  saveDerby('first', questions, answers, models);
  saveDerby('first', questions, answers, models);
  expect(saved.size).toBe(2);
  expect(derbyHistory(models)).toHaveLength(4);
  expect(derbyHistory(models, 'legacy')).toHaveLength(4);
  expect(derbyHistory()).toEqual([]);
  expect(form(derbyHistory(), legsFor(questions)).map((v) => v.odds)).toEqual([3, 3, 3]);
});
it('does not submit more quiz calls after cancellation', async () => {
  const job: QuizJob = { tasks: raceTasks(draw(0), models), done: new Map(), tools: new Map() };
  const controller = new AbortController();
  controller.abort();
  const ask = vi.fn();
  await expect(runQuiz('derby', job, controller.signal, () => {}, ask)).rejects.toThrow();
  expect(ask).not.toHaveBeenCalled();
});

it('scores truncated replies as misses in form and Hall even without Treg evidence, and rejects fabricated answers', () => {
  const questions = draw(4),
    leg = legsFor(questions);
  const replies = raceTasks(questions, models).map(({ seat, id, modelId }) => ({
    id,
    seat,
    model: modelId,
    move: '',
    status: 'limit' as const,
    derbyProfile: 'reasoning' as const,
    ms: 13,
  }));
  const receipts = new Map<string, string>();
  const storage = {
    getItem: (key: string) => receipts.get(key) ?? null,
    setItem: (key: string, v: string) => receipts.set(key, v),
  };
  vi.stubGlobal('sessionStorage', storage);
  vi.stubGlobal('localStorage', storage);
  for (const invalid of [{ status: undefined }, { move: '0' }, { ms: 0 }]) {
    expect(() => liveLegs(questions, [{ ...replies[0], ...invalid }, ...replies.slice(1)], models)).toThrow('model');
  }
  saveDerby('truncated', questions, replies, models);
  const history = derbyHistory(models);
  expect(history).toHaveLength(4);
  expect(history[0].runs[0]).toEqual({ status: 'limit', answer: null, ms: 13 });
  expect(form(history, leg)[0]).toMatchObject({ correct: 0, wins: 0, n: 4, odds: 3 });
  const match = JSON.parse([...receipts.entries()].find(([k]) => k.startsWith('casino:hedra:finished:'))![1]);
  expect(match.results[0]).toMatchObject({ hits: 0, attempts: 4, outcome: 'tie' });
  expect(match.legs[0].runs[0]).toEqual({ answer: null, ms: 13, status: 'limit' });
  const stats = liveSeason([match]);
  expect(stats.heats[0].runs[0]).toMatchObject({ status: 'limit', answer: null, points: 0 });
  expect(stats.seasonTotals.get(ids[0])).toMatchObject({ points: 0, hits: 0, n: 4, median: null });
  expect(stats.prizes.size).toBe(0);
});

it('shares a challenge across six models and compares the pick against the entire field', () => {
  const models = hedraModels.slice(0, 6),
    cards = challenges.slice(0, 1);
  const tasks = arenaTasks(cards, models, 'modified', 3);
  const rows = tasks.map((t) => ({ ...t, model: t.modelId, ms: 1, move: t.seat === 5 ? cards[0].truth[1] : 'miss' }));
  const scores = arenaScores(cards, models.length, rows, 1).map((v) => v.hits);
  expect(scores).toEqual([0, 0, 0, 0, 0, 3]);
  expect(compareArena('showdown', [], scores)).toBe(5);
  expect(arenaBet(scores, 5)).toMatchObject({ winner: 0, margin: 3 });
  expect(arenaBet([1, 1, 0, 2, 3, 3], 5)).toEqual({ winner: null, margin: 0, rivals: [4] });
  expect(arenaBet([1, 1, 0, 2, 3, 3], 3)).toEqual({ winner: 1, margin: 1, rivals: [4, 5] });
});

it.each([1, 3, 6])(
  'uses every participant for both Trap edits with %i model(s), including the paid first trial',
  (n) => {
    const models = hedraModels.slice(0, n),
      cards = challenges.slice(0, 2);
    const peek = arenaTasks(cards, models, 'modified', 1);
    const rest = arenaTasks(cards, models, 'modified', 2);
    expect(peek).toHaveLength(2 * n);
    expect([...peek, ...rest]).toEqual(arenaTasks(cards, models, 'modified', 3));
    const answers = [...peek, ...rest].map((t) => ({
      ...t,
      model: t.modelId,
      ms: 1,
      move: t.id === cards[1].id ? cards[1].truth[1] : 'miss',
    }));
    const results = arenaScores(cards, n, answers, 1).map((r) => r.hits);
    expect(results).toEqual([0, 3 * n]);
    expect(compareArena('trap', [3 * n, 3 * n], results)).toBe(0);
  },
);

it('runs all six Treg entrants in parallel and restores the exact field', async () => {
  const field = hedraModels.slice(0, 6),
    questions = draw(4);
  const tasks = raceTasks(questions, field);
  const job: QuizJob = { tasks, done: new Map(), tools: new Map() };
  const running = new Set<number>();
  let max = 0,
    calls = 0;
  const ask: typeof requestMove = async (_, seat, state, _signal, modelId) => {
    expect(running.has(seat)).toBe(false);
    expect(modelId).toBe(field[seat].id);
    running.add(seat);
    max = Math.max(max, running.size);
    calls++;
    await Promise.resolve();
    running.delete(seat);
    const { id } = state as { id: string };
    const [q] = legsFor([id]);
    return {
      model: modelId!,
      derbyProfile: 'reasoning',
      move: String(q.answer),
      ms: 10 - seat,
      tool: 'test',
      evidence: 'public',
    };
  };
  const answers = await runQuiz('derby', job, new AbortController().signal, () => {}, ask);
  expect(answers).toHaveLength(24);
  expect(max).toBe(6);
  expect(calls).toBe(30);
  const legs = liveLegs(questions, answers, field);
  expect(standings(legs).scores).toEqual([4, 4, 8, 12, 16, 20]);
  const storage = () => {
    const data = new Map<string, string>();
    return {
      data,
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i],
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
    };
  };
  const tab = storage(),
    disk = storage();
  vi.stubGlobal('sessionStorage', tab);
  vi.stubGlobal('localStorage', disk);
  saveDerby('derby-' + crypto.randomUUID(), questions, answers, field);
  expect(derbyHistory(field)).toHaveLength(4);
  expect(derbyHistory(field.slice(0, 3))).toHaveLength(0);
  expect(derbyHistory(field.slice().reverse())).toHaveLength(0);
  expect(disk.data.size).toBe(1);
  disk.data.clear();
  expect(restoreDerbyRecords()).toBe(1);
  expect(restoreDerbyRecords()).toBe(0);
  const restored = JSON.parse([...disk.data.values()][0]);
  expect(restored.results).toHaveLength(6);
  expect(restored.results[5]).toMatchObject({ model: field[5].id, outcome: 'win', hits: 4, attempts: 4 });
  expect(liveSeason([restored]).seasonTotals.get(field[0].id)).toMatchObject({ points: 4, hits: 4 });
});

it('paces 120 paid Trap tasks across both stages and reload, with no automatic retries', async () => {
  vi.useFakeTimers();
  try {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k),
      setItem: (k: string, v: string) => store.set(k, v),
    });
    const times: number[] = [];
    const ask: typeof requestMove = async (_, seat, _state, _signal, model) => {
      times.push(Date.now());
      return { model: model!, ms: 1, move: 'A' };
    };
    const models = hedraModels.slice(0, 6),
      cards = challenges.slice(0, 2);
    const signal = new AbortController().signal;
    const wait = vi.fn();
    const execute = (side: 'original' | 'modified') =>
      runQuiz(
        'arena',
        {
          tasks: arenaTasks(cards, models, side, 5),
          done: new Map(),
          tools: new Map(),
        },
        signal,
        () => {},
        quizWindow(ask)(wait),
      );
    await execute('original');
    expect(times).toHaveLength(60);
    const result = execute('modified');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(wait).toHaveBeenCalledWith(61);
    expect(times).toHaveLength(60);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toHaveLength(60);
    expect(times).toHaveLength(120);
    expect(times[60] - times[0]).toBeGreaterThan(60_000);
    const abort = new AbortController();
    const cancelled = quizWindow(ask)(wait)('arena', 0, {}, abort.signal, models[0].id);
    const check = expect(cancelled).rejects.toThrow();
    abort.abort();
    await vi.advanceTimersByTimeAsync(1000);
    await check;
    expect(times).toHaveLength(120);
    await vi.advanceTimersByTimeAsync(60001);
    const busy = vi.fn<typeof requestMove>().mockRejectedValue(Error('busy'));
    await expect(quizWindow(busy)(wait)('arena', 0, {}, signal, models[0].id)).rejects.toThrow('busy');
    expect(busy).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('refills free Derby lanes before the slowest response, bounds per-model work and keeps answer order', async () => {
  vi.useFakeTimers();
  try {
    const tasks = raceTasks(draw(0), hedraModels.slice(0, 6));
    const pending = new Map<number, number>();
    let active = 0,
      peak = 0;
    const starts: number[] = [];
    const ask: typeof requestMove = async (_, seat, state, _signal, modelId) => {
      const { id } = state as { id: string };
      starts.push(seat);
      peak = Math.max(peak, ++active);
      pending.set(seat, (pending.get(seat) ?? 0) + 1);
      expect(pending.get(seat)).toBeLessThanOrEqual(2);
      const ms = seat === 0 ? 1000 : 100;
      await new Promise((resolve) => setTimeout(resolve, ms));
      pending.set(seat, pending.get(seat)! - 1);
      active--;
      return { model: modelId!, ms, move: id };
    };
    const result = runQuiz(
      'derby',
      { tasks, done: new Map(), tools: new Map() },
      new AbortController().signal,
      () => {},
      ask,
    );
    expect(starts).toEqual([0, 1, 2, 3, 4, 5]);
    await vi.advanceTimersByTimeAsync(150);
    expect(starts.length).toBeGreaterThan(6);
    await vi.runAllTimersAsync();
    const answers = await result;
    expect(peak).toBe(6);
    expect(starts).toHaveLength(24);
    expect(answers.map((a) => [a.model, a.move])).toEqual(tasks.map((t) => [t.modelId, t.id]));
  } finally {
    vi.useRealTimers();
  }
});

it('drains in-flight Derby moves on failure, queues no more and only retries missing tasks', async () => {
  const tasks = raceTasks(draw(0), hedraModels.slice(0, 6));
  const job: QuizJob = { tasks, done: new Map(), tools: new Map() };
  const signal = new AbortController().signal;
  let count = 0;
  const ask: typeof requestMove = async (_, seat, _state, _signal, modelId) => {
    if (++count === 1) throw Error('busy');
    await Promise.resolve();
    return { model: modelId!, ms: 1, move: '1' };
  };
  await expect(runQuiz('derby', job, signal, () => {}, ask)).rejects.toThrow('busy');
  expect(count).toBe(6);
  expect(job.done.size).toBe(5);
  await runQuiz('derby', job, signal, () => {}, ask);
  expect(count).toBe(25);
  expect(job.done.size).toBe(24);
});
