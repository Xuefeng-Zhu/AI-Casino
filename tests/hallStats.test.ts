import { expect, it } from 'vitest';
import { canGuess, chooseHeat, headToHead, honors, pastHeats, roster, seasonStats } from '../src/hallStats';
import { challenges, type Sample } from '../src/lab';

function run(model: string | undefined, ms: number, answer: number | null = 42) {
  return { model, ms, answer, status: answer === null ? 'limit' : 'ok' };
}

function leg(id: string, runs: ReturnType<typeof run>[], pool = 'history') {
  return { id, runs, pool, answer: 42, type: 0, difficulty: 1, en: 'Add', zh: '求和', data: '40 + 2' };
}

function sample(model: string, source: Sample['source']): Sample {
  const { id, truth } = challenges[0];
  const [original, modified] = truth.map((answer) => [{ answer, ms: 1, tokens: 1 }]);
  return { id: source + ':' + model, model, source, challengeId: id, at: 0, effort: 'low', original, modified };
}

it('keeps version IDs distinct, discovers entrants and records Lab samples without granting honors', () => {
  const catalog = ['nova-v2', 'nova-v1'].map((id) => ({ id, name: 'Nova', short: 'Nova' }));
  const lab = [sample('Nova', 'import'), sample('nova-v2', 'hedra'), sample('new', 'import'), sample('demo', 'demo')];
  const rows = roster(catalog, lab, ['guest', 'nova-v1', 'guest']);
  const byId = new Map(rows.map((m) => [m.id, m]));
  expect(rows).toHaveLength(5);
  expect(byId.get('nova-v1')).toMatchObject({ short: 'nova-v1', samples: [] });
  expect(byId.get('nova-v2')).toMatchObject({ short: 'nova-v2', samples: [lab[1]] });
  expect(byId.get('Nova')?.samples).toEqual([lab[0]]);
  expect(byId.get('new')?.samples).toEqual([lab[2]]);
  expect(byId.get('guest')?.samples).toEqual([]);
  expect(byId.has('demo')).toBe(false);

  const heats = pastHeats({
    models: ['guest', 'nova-v2'],
    questions: [leg('a', [run(undefined, 20), run(undefined, 1, 0)])],
  });
  const awards = honors(seasonStats(heats), heats.length);
  expect(rows.filter((m) => awards.has(m.id)).map((m) => m.id)).toEqual(['guest']);
  expect(roster([], [])).toEqual([]);
});

it('scores large fields, using season seats for legacy runs and per-run IDs for shuffled heats', () => {
  const models = Array.from({ length: 8 }, (_, i) => 'racer-' + i);
  const [legacy, shuffled] = pastHeats({
    models,
    questions: [
      leg(
        'old',
        models.map((_, i) => run(undefined, i + 10)),
      ),
      leg('new', [run(models[7], 1), run('wildcard', 2), run(models[0], 3, null)]),
    ],
  });
  expect(legacy.runs.map((r) => r.model)).toEqual(models);
  expect(legacy.runs.map((r) => r.points)).toEqual([5, 4, 3, 2, 1, 1, 1, 1]);
  const stats = seasonStats([legacy, shuffled]);
  expect(stats.size).toBe(9);
  expect(stats.get('wildcard')).toMatchObject({ n: 1, hits: 1, points: 4 });
  expect(stats.get(models[7])).toMatchObject({ n: 2, hits: 2, first: 1, points: 6, median: 9 });
  expect(stats.get(models[0])).toMatchObject({ n: 2, hits: 1, first: 1, points: 5, median: 10 });
});

it('isolates history and rejects missing or duplicate runner identities without reassigning seats', () => {
  const heats = pastHeats({
    models: ['only-seat'],
    questions: [
      leg('future', [run('private', 3)], 'race'),
      leg('relay', [run('tool', 1)], 'treg'),
      leg('none', []),
      leg('unknown', [run(undefined, 1), run(undefined, 2)]),
      leg('repeat', [run(undefined, 1), run('only-seat', 2)]),
      leg('past', [run('a', 2), run('b', 3)]),
    ],
  });
  expect(heats.map((q) => q.id)).toEqual(['past']);
  expect([...seasonStats(heats).keys()]).toEqual(['a', 'b']);
});

it('shares titles among tied full-season runners and excludes a faster partial entrant', () => {
  const heats = pastHeats({
    models: [],
    questions: [
      leg('one', [run('a', 20), run('b', 20), run('c', 10), run('d', 1, 0)]),
      leg('two', [run('b', 1, null), run('d', 1, 0), run('a', 2, 0)]),
    ],
  });
  const stats = seasonStats(heats);
  expect(stats.get('d')).toMatchObject({ n: 2, hits: 0, first: 0, median: null, points: 0 });
  expect(stats.get('c')).toMatchObject({ n: 1, points: 5, first: 1 });
  expect(Object.fromEntries(honors(stats, heats.length))).toEqual({
    a: ['accuracy', 'points'],
    b: ['accuracy', 'points'],
  });
  expect(honors(seasonStats([heats[1]]), 1).size).toBe(0);
  expect(honors(seasonStats([]), 0).size).toBe(0);
});

it('counts tied fastest correct answers as shared firsts, ignoring fast wrong answers', () => {
  const heats = pastHeats({ models: [], questions: [leg('one', [run('a', 5), run('b', 5), run('c', 1, 0)])] });
  expect(Object.fromEntries(honors(seasonStats(heats), 1))).toEqual({
    a: ['accuracy', 'points', 'first'],
    b: ['accuracy', 'points', 'first'],
  });
});

it('compares only common heats by points, counting equal successes and equal misses as draws', () => {
  const heats = pastHeats({
    models: [],
    questions: [
      leg('a-wins', [run('a', 12), run('b', 10, 0)]),
      leg('a-again', [run('b', 20), run('a', 10)]),
      leg('b-wins', [run('b', 10), run('a', 20)]),
      leg('tied', [run('a', 10), run('b', 10)]),
      leg('missed', [run('b', 1, null), run('a', 2, 0)]),
      leg('absent', [run('a', 1), run('c', 2)]),
    ],
  });
  expect(headToHead(heats, 'a', 'b')).toEqual({ n: 5, wins: 2, losses: 1, ties: 2 });
  expect(headToHead(heats, 'b', 'a')).toEqual({ n: 5, wins: 1, losses: 2, ties: 2 });
  expect(headToHead(heats, 'c', 'b')).toEqual({ n: 0, wins: 0, losses: 0, ties: 0 });
});

it('only offers a guess with rivals and a valid winner, even if an invalid run has the correct payload', () => {
  const heats = pastHeats({
    models: [],
    questions: [
      leg('solo', [run('a', 5)]),
      leg('missed', [run('a', 1, 0), run('b', 2, null)]),
      leg('invalid', [{ ...run('a', 1), status: 'limit' }, run('b', -1)]),
      leg('valid', [run('a', 1, null), run('b', 3)]),
    ],
  });
  expect(heats.filter(canGuess).map((q) => q.id)).toEqual(['valid']);
  expect(heats[2].runs.map((r) => r.points)).toEqual([0, 0]);
});

it('avoids the previous practice question by ID whenever a different one is available', () => {
  const runs = [run('a', 1), run('b', 2)];
  const [a, b] = pastHeats({ models: [], questions: [leg('a', runs), leg('b', runs)] });
  expect(chooseHeat([a, b], { ...a })).toEqual(b);
  expect(chooseHeat([a, b], b)).toEqual(a);
  expect(chooseHeat([a], a)).toEqual(a);
});

it('uses a different running of the same puzzle when no other puzzle is available', () => {
  const [first, second, next] = pastHeats({
    models: [],
    questions: [
      leg('same', [run('a', 1), run('b', 2)]),
      leg('same', [run('a', 2), run('b', 1)]),
      leg('next', [run('a', 1), run('b', 3)]),
    ],
  });
  expect(chooseHeat([first, second, next], first)).toBe(next);
  expect(chooseHeat([first, second], first)).toBe(second);
  expect(chooseHeat([first, second], second)).toBe(first);
  expect(chooseHeat([first, first], first)).toBe(first);
});
