import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import ClueLab from '../src/VoteChallenge';
import { hedraModels } from '../src/hedraRoster';
import { afterEach, expect, it, vi } from 'vitest';
import { createUndercoverTable } from '../operator/undercoverTable';
import { forgetReview, openReview, readReview, snapshot } from '../src/clueReview';
import { lineupFor, type SpyAction, type SpyCommand } from '../src/spyProtocol';

afterEach(() => {
  vi.unstubAllGlobals();
});

// Exercise the server's actual view shape with scripted replies, entirely in memory.
// Stable labels put the spy at the player's seat. The quick table votes them out,
// while the full table eliminates one model per round.
async function play(quick: boolean) {
  let serial = 0;
  const table = createUndercoverTable(
    {
      check: async () => {},
      reply: async (_, { data }) => ({
        model: 'scripted',
        ms: 7,
        text: data.eligible
          ? JSON.stringify({ vote: data.eligible[quick ? 0 : 1], reason: 'That detail stands out' })
          : 'Above the clouds ' + ++serial,
      }),
    },
    async () => ({
      model: 'writer',
      ms: 3,
      pair: [
        { zh: '飞机', en: 'Plane' },
        { zh: '直升机', en: 'Helicopter' },
      ],
    }),
    Date.now,
    () => 0.999,
  );
  async function view(cmd: SpyCommand) {
    const result = await table(cmd);
    if ('error' in result) throw Error(result.error);
    return result;
  }
  let state = await view({ kind: 'start', quick, lang: 'en' });
  const states = [state];
  async function act(action: SpyAction) {
    state = await view({ kind: 'act', id: state.id, revision: state.revision, action });
    states.push(state);
  }
  for (let round = 1; round <= (quick ? 1 : 3); round++) {
    if (round > 1) await act({ kind: 'next' });
    await act({ kind: 'speak', clue: 'Early morning ' + round });
    if (!quick && round === 1) await act({ kind: 'ask', seat: 4 });
    await act({ kind: 'vote', seat: state.alive[1] });
  }
  return { end: state, hidden: states.slice(0, -1) };
}

function tab() {
  const location = { hash: '#undercover' };
  const data = new Map<string, string>();
  vi.stubGlobal('window', { location });
  vi.stubGlobal('sessionStorage', {
    setItem: (key: string, value: string) => data.set(key, value),
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => data.delete(key),
  });
  return { location, data };
}

it('never opens a review while roles are hidden, even after earlier votes', async () => {
  const { end, hidden } = await play(false);
  const { data, location } = tab();
  expect(hidden.some((s) => s.phase === 'count' && s.ballots?.length)).toBe(true);
  for (const state of hidden) {
    expect(state.spy).toBe(-1);
    expect(snapshot(state)).toBeUndefined();
    expect(openReview(state)).toBe(false);
  }
  for (const patch of [
    { spy: -1 },
    { words: undefined },
    { ballots: undefined },
    { ballots: [] },
    { names: end.names.slice(1) },
    { names: end.names.slice().reverse() },
  ])
    expect(snapshot({ ...end, ...patch })).toBeUndefined();
  expect(snapshot({ ...end, phase: 'vote' })).toBeUndefined();
  expect(data.size).toBe(0);
  expect(location.hash).toBe('#undercover');
});

it('retains the Hedra source for reviews without accepting mismatched seats or exposing receipts', async () => {
  const { end } = await play(false);
  const { data } = tab();
  expect(snapshot({ ...end, names: [...end.names].reverse() })).toBeUndefined();
  const game = { ...end, provider: 'hedra' as const, names: lineupFor('hedra').slice(0, end.names.length) };
  expect(snapshot({ ...game, provider: 'other' as never })).toBeUndefined();
  expect(openReview(game)).toBe(true);
  expect(readReview()).toStrictEqual({ ...snapshot(end), provider: 'hedra' });
  const key = [...data.keys()][0];
  data.set(key, JSON.stringify({ ...snapshot(game), provider: 'invalid' }));
  expect(readReview()).toBeUndefined();
});

it('keeps all three rounds, earlier eliminations and the extra follow-up clue', async () => {
  const { end } = await play(false);
  expect(end.phase).toBe('won');
  const review = snapshot(end)!;
  expect(review.spy).toBe(0);
  expect(review.words).toEqual(end.words);
  expect(review.clues.map((row) => row.length)).toEqual([3, 1, 2, 3, 4]);
  expect(review.clues[4]).toEqual(end.clues[4].map((clue) => clue.en));
  expect(review.ballots).toEqual(end.ballots);
  expect(review.ballots.map((v) => v.round)).toEqual([1, 1, 1, 1, 2, 2, 2, 3, 3]);
});

it('writes only the latest review to this tab on request and forgets only its own entry', async () => {
  const { end } = await play(true);
  expect(end.phase).toBe('lost');
  expect(end.ballots?.map((vote) => vote.target)).toEqual([0, 0, 0]);
  const { location, data } = tab();
  const local = { setItem: vi.fn(), removeItem: vi.fn() };
  vi.stubGlobal('localStorage', local);
  expect(readReview()).toBeUndefined();
  const augmented = {
    ...end,
    debate: [{ seat: 0, round: 1, target: null, text: 'Private discussion' }],
    words: end.words!.map((w) => ({ ...w, internal: 'extra' })),
    ballots: end.ballots!.map((v) => ({ ...v, request: 'private' })),
  };
  const expected = {
    provider: 'hedra',
    words: end.words,
    spy: end.spy,
    ballots: end.ballots,
    clues: end.clues.map((row) => row.map((clue) => clue.en)),
  };
  expect(snapshot(augmented)).toStrictEqual(expected);
  expect(data.size).toBe(0);
  expect(openReview(augmented)).toBe(true);
  expect(location.hash).toBe('clues/review');
  expect(readReview()).toStrictEqual(expected);
  expect(JSON.parse([...data.values()][0])).toStrictEqual(expected);
  const next = await play(false);
  expect(openReview(next.end)).toBe(true);
  expect(data.size).toBe(1);
  expect(readReview()).toEqual(snapshot(next.end));
  data.set('unrelated', 'keep');
  expect(forgetReview()).toBe(true);
  expect(readReview()).toBeUndefined();
  expect([...data.entries()]).toEqual([['unrelated', 'keep']]);
  expect(local.setItem).not.toHaveBeenCalled();
  expect(local.removeItem).not.toHaveBeenCalled();
});

it('strips unrelated fields from saved reviews, including inside each word and vote', async () => {
  const { end } = await play(true);
  const { data } = tab();
  expect(openReview(end)).toBe(true);
  const expected = snapshot(end)!;
  data.set(
    [...data.keys()][0],
    JSON.stringify({
      ...expected,
      id: end.id,
      debate: [{ text: 'Not part of a review' }],
      receipts: end.receipts,
      words: expected.words.map((word) => ({ ...word, model: 'writer' })),
      ballots: expected.ballots.map((vote) => ({ ...vote, request: 'private' })),
    }),
  );
  expect(readReview()).toStrictEqual(expected);
});

it('discards malformed storage, duplicate votes, invalid seats and missing evidence', async () => {
  const { end } = await play(true);
  const { data } = tab();
  expect(openReview(end)).toBe(true);
  const key = [...data.keys()][0];
  const good = readReview()!;
  const [first, ...others] = good.ballots;
  const bad = [
    { spy: -1 },
    { words: [null, ...good.words.slice(1)] },
    { clues: good.clues.slice(1) },
    { ballots: [] },
    { ballots: [first, ...good.ballots] },
    ...[{ seat: 0 }, { target: first.seat }, { target: 4 }, { round: 0 }, { round: 2 }, { reason: null }].map(
      (patch) => ({ ballots: [{ ...first, ...patch }, ...others] }),
    ),
  ];
  for (const value of ['{', 'null', '{}', ...bad.map((patch) => JSON.stringify({ ...good, ...patch }))]) {
    data.set(key, value);
    expect(readReview()).toBeUndefined();
  }
});

it('fails gracefully when session storage is missing or blocked without navigating', async () => {
  const { end } = await play(true);
  const { location } = tab();
  const blocked = () => {
    throw Error('Storage disabled');
  };
  for (const storage of [undefined, { setItem: blocked, getItem: blocked, removeItem: blocked }]) {
    vi.stubGlobal('sessionStorage', storage);
    expect(openReview(end)).toBe(false);
    expect(readReview()).toBeUndefined();
    expect(forgetReview()).toBe(false);
    expect(location.hash).toBe('#undercover');
  }
});

it('saves the exact custom roster with a finished Hedra ballot and rejects forged labels or rosters', async () => {
  const { end } = await play(true);
  const { data } = tab();
  const roster = hedraModels.slice(-3);
  const modelIds = roster.map((m) => m.id);
  const game = { ...end, provider: 'hedra' as const, modelIds, names: roster.map((m) => m.short) };
  expect(openReview(game)).toBe(true);
  const loaded = readReview()!;
  expect(loaded.modelIds).toEqual(modelIds);
  expect(lineupFor(loaded.provider, loaded.modelIds)).toEqual(game.names);
  expect(snapshot({ ...game, names: [...game.names].reverse() })).toBeUndefined();
  expect(snapshot({ ...game, provider: 'other' as never })).toBeUndefined();
  data.set([...data.keys()][0], JSON.stringify({ ...loaded, modelIds: ['untrusted', ...modelIds.slice(1)] }));
  expect(readReview()).toBeUndefined();
});

it('renders the saved live ballot in Lab without score or archive navigation', async () => {
  const { end } = await play(true);
  tab();
  const page = () => renderToStaticMarkup(createElement(ClueLab, { lang: 'en' }));
  expect(page()).toContain('No game saved in this tab');
  expect(openReview(end)).toBe(true);
  const review = page();
  expect(review).toContain('Hedra');
  expect(review).toContain(end.names[0]);
  expect(review).toContain('That detail stands out');
  expect(review).not.toContain('#clues/');
  expect(review).not.toContain(end.id);
});
