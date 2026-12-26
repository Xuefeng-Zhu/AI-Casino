import { restoreDerbyRecords } from '../src/hedraDerby';
import { afterEach, expect, it, vi } from 'vitest';
import { hedraModels } from '../src/hedraRoster';
import { hallModels } from '../src/hallData';
import { liveSeason, headToHead } from '../src/hallStats';
import { draw, legsFor } from '../src/derby';
import { liveGames, recordLiveMatch, summarize, recordLabel, type LiveMatch, type LiveResult } from '../src/liveStats';

const ids = hedraModels.map((m) => m.id);
const trio: LiveResult[] = ids.slice(0, 3).map((model, i) => ({ model, outcome: i === 0 ? 'win' : 'loss' }));
function disk() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  });
  return data;
}
afterEach(() => vi.unstubAllGlobals());

it('builds the directory from the full model catalog even with no prior games', () => {
  expect(hallModels.map((m) => m.id)).toEqual(ids);
  expect(new Set(ids).size).toBe(ids.length);
  expect(liveSeason([]).prizes.size).toBe(0);
});
it('settles once per mode and id despite retry, strips extra fields and rejects invalid receipts', () => {
  const data = disk();
  const hand: LiveMatch = { game: 'holdem', id: 'match-01', mode: 'pick', results: trio };
  const extra = { ...hand, prompt: 'secret', results: trio.map((r) => ({ ...r, hand: 'secret' })) };
  expect(recordLiveMatch(extra)).toBe(true);
  expect(recordLiveMatch({ ...hand, results: [...trio].reverse() })).toBe(false);
  expect(data.size).toBe(1);
  const stored = JSON.parse([...data.values()][0]);
  expect(stored).toEqual(hand);
  expect(recordLiveMatch({ ...hand, game: 'dice', results: trio.slice(0, 2) })).toBe(false);
  expect(recordLiveMatch({ ...hand, results: [trio[0], trio[1], trio[1]] })).toBe(false);
  expect(recordLiveMatch({ ...hand, results: [trio[0], trio[1], { model: 'fake', outcome: 'tie' }] })).toBe(false);
  expect(recordLiveMatch({ ...hand, mode: 'play' })).toBe(true);
  expect(data.size).toBe(2);
  expect(
    summarize([...data.values()].map((s) => JSON.parse(s)))
      .get(ids[0])
      ?.map((r) => r.games),
  ).toEqual([1, 1]);
});
it('tracks every table independently, including accuracy-only Trap and separate sandbox results', () => {
  const data = disk();
  for (const game of liveGames) {
    const results =
      game === 'trap'
        ? [{ model: ids[0], outcome: 'scored' as const, hits: 4, attempts: 6 }]
        : game === 'showdown' || game === 'blind'
          ? trio.slice(0, 2)
          : trio;
    const legs =
      game === 'derby'
        ? legsFor(draw(0)).map((q) => ({ id: q.id, runs: trio.map((_, i) => ({ answer: q.answer, ms: i + 5 })) }))
        : undefined;
    expect(
      recordLiveMatch({
        game,
        mode: game === 'undercover' ? 'play' : 'pick',
        id: 'round-' + game,
        results,
        legs,
        derbyProfile: game === 'derby' ? 'reasoning' : undefined,
      }),
    ).toBe(true);
  }
  expect(recordLiveMatch({ game: 'heist', mode: 'sandbox', id: 'sandbox', results: trio })).toBe(true);
  const season = liveSeason([...data.values()].map((s) => JSON.parse(s)));
  const rows = season.byModel.get(ids[0])!;
  expect(rows).toHaveLength(liveGames.length + 1);
  expect(
    recordLabel(
      rows.find((r) => r.game === 'trap')!,
      true,
    ),
  ).toContain('4/6');
  expect(rows.filter((r) => r.game === 'heist')).toHaveLength(2);
  expect(season.seasonTotals.get(ids[0])).toMatchObject({ n: 4, points: 20, first: 4, hits: 4 });
  expect(headToHead(season.heats, ids[0], ids[1])).toEqual({ n: 4, wins: 4, losses: 0, ties: 0 });
  expect(season.prizes.get(ids[0])).toContain('first');
});
it('preserves table settlement and deduplicates in memory if storage is unavailable', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => {
      throw Error('quota');
    },
  });
  const match: LiveMatch = { game: 'blackjack', id: 'volatile-1', mode: 'play', results: [trio[0]] };
  expect(recordLiveMatch(match)).toBe(true);
  expect(recordLiveMatch(match)).toBe(false);
});

it('recovers only complete Hedra races from the tab, exactly once and without storing tool data', () => {
  const data = disk(),
    idsInOrder = ids.slice(0, 3);
  const key = 'casino:hedra-derby:' + idsInOrder.join('/');
  const questions = legsFor(draw(4));
  const rows = questions.flatMap((q) =>
    idsInOrder.map((model, seat) => ({
      model,
      seat,
      id: q.id,
      move: String(q.answer),
      ms: 20 + seat,
      tool: 'private lookup',
      evidence: 'example',
    })),
  );
  const full = { id: 'derby-' + crypto.randomUUID(), ids: questions.map((q) => q.id), results: rows };
  const wrong = { ...full, id: 'derby-' + crypto.randomUUID(), results: [...rows].reverse() };
  const partial = { ...full, id: 'derby-' + crypto.randomUUID(), ids: full.ids.slice(1), results: rows.slice(3) };
  vi.stubGlobal('sessionStorage', { length: 1, key: () => key, getItem: () => JSON.stringify([wrong, partial, full]) });
  expect(restoreDerbyRecords()).toBe(1);
  expect(restoreDerbyRecords()).toBe(0);
  expect([...data.values()][0]).not.toContain('private lookup');
  const restored = JSON.parse([...data.values()][0]);
  expect(restored.derbyProfile).toBe('legacy');
  expect(liveSeason([restored]).heats).toHaveLength(0);
  expect(liveSeason([restored], 'legacy').heats).toHaveLength(4);
  expect(data.size).toBe(1);
});

it('counts up to six funded Hold’em rivals with at least two seats in Pick', () => {
  disk();
  for (const mode of ['play', 'pick'] as const) {
    for (let n = 0; n <= 7; n++) {
      const results = ids.slice(0, n).map((model) => ({ model, outcome: 'loss' as const }));
      expect(recordLiveMatch({ game: 'holdem', mode, id: 'players-' + n, results })).toBe(
        n >= (mode === 'play' ? 1 : 2) && n <= 6,
      );
    }
  }
});

it('isolates Derby leaderboards, awards and picker records without filtering the other games', () => {
  const legs = legsFor(draw(0)).map((q) => ({
    id: q.id,
    runs: trio.map((_, i) => ({ answer: q.answer, ms: 20 + i })),
  }));
  const original: LiveMatch = { game: 'derby', mode: 'pick', id: 'old', results: trio, legs };
  const current: LiveMatch = {
    ...original,
    id: 'new',
    derbyProfile: 'reasoning',
    results: trio.map((r, i) => ({ ...r, model: trio[2 - i].model })),
  };
  const other: LiveMatch = { game: 'dice', mode: 'play', id: 'other', results: trio };
  const all = [original, { ...original, derbyProfile: 'legacy' as const, id: 'old2' }, current, other];
  const active = liveSeason(all),
    previous = liveSeason(all, 'legacy');
  expect(active.games).toBe(2);
  expect(previous.games).toBe(3);
  expect(active.heats).toHaveLength(4);
  expect(previous.heats).toHaveLength(8);
  expect(active.prizes.get(ids[2])).toContain('first');
  expect(previous.prizes.get(ids[0])).toContain('first');
  expect(summarize(all).get(ids[0])).toMatchObject([
    { game: 'derby', games: 1, losses: 1 },
    { game: 'dice', games: 1, wins: 1 },
  ]);
  expect(previous.byModel.get(ids[0])).toMatchObject([
    { game: 'derby', games: 2, wins: 2 },
    { game: 'dice', games: 1, wins: 1 },
  ]);
});

it('requires explicit limit status with no answer on saved Derby legs', () => {
  disk();
  const legs = legsFor(draw(0)).map((q) => ({
    id: q.id,
    runs: trio.map((_, i) => ({ answer: q.answer, ms: 20 + i })),
  }));
  const race: LiveMatch = { game: 'derby', mode: 'pick', derbyProfile: 'reasoning', id: 'bad', results: trio, legs };
  for (const malformed of [
    { answer: null, ms: 1 },
    { answer: 3, ms: 1, status: 'limit' as const },
    { answer: null, ms: 0, status: 'limit' as const },
  ]) {
    race.legs![0].runs[0] = malformed;
    expect(recordLiveMatch(race)).toBe(false);
  }
});

it('credits every member of a six-model lineup on every live table and rejects seat seven', () => {
  const db = disk();
  for (const game of liveGames) {
    const mode = game === 'undercover' ? 'play' : 'pick';
    for (const n of [6, 7]) {
      const results: LiveResult[] = ids
        .slice(0, n)
        .map((model, i) =>
          game === 'trap' ? { model, outcome: 'scored', hits: 4, attempts: 6 } : { model, outcome: i ? 'loss' : 'win' },
        );
      const legs =
        game === 'derby'
          ? legsFor(draw(0)).map((q) => ({ id: q.id, runs: results.map((_, i) => ({ answer: q.answer, ms: i + 1 })) }))
          : undefined;
      expect(recordLiveMatch({ game, mode, id: 'size-' + n, results, legs })).toBe(n === 6);
    }
  }
  expect(db.size).toBe(liveGames.length);
  const records = summarize(
    [...db.values()].map((v) => JSON.parse(v)),
    'legacy',
  );
  expect(records.get(ids[5])).toHaveLength(liveGames.length);
});

it('counts a two-model Heist race after skips but excludes void races and short sandbox runs', () => {
  const data = disk();
  const match: LiveMatch = { game: 'heist', mode: 'pick', id: 'reduced-race', results: trio.slice(0, 2) };
  expect(recordLiveMatch({ ...match, results: trio.slice(0, 1) })).toBe(false);
  expect(recordLiveMatch({ ...match, mode: 'sandbox' })).toBe(false);
  expect(recordLiveMatch(match)).toBe(true);
  expect(data.size).toBe(1);
  expect(JSON.parse([...data.values()][0])).toEqual(match);
});
