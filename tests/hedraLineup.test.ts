import { it, expect, vi, afterEach } from 'vitest';
import { resolveEntrants, hedraModels, sandboxModels } from '../src/hedraRoster';
import { compareArena } from '../src/HedraArena';
import { runQuiz, type QuizJob } from '../src/HedraQuiz';
import { derbyHistory, liveLegs, raceTasks, saveDerby } from '../src/hedraDerby';
import { liveSeason } from '../src/hallStats';
import { draw, legsFor } from '../src/derby';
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
