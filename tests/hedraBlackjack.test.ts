import { recordLiveMatch } from '../src/liveStats';
import { createPurse } from '../src/parlor';
import { hedraModels } from '../src/hedraRoster';
import { it, expect, vi } from 'vitest';
import { blackjackPrompt } from '../operator/hedraBlackjack';
import { playHedraSeat, runHedraRace, hedraRace, raceRoster, recordDuel, recordRace } from '../src/blackjackLive';
import { type Deal, type Move } from '../src/blackjack';
import { newHedraDuel, checkSeats, rivalMoves, blackjackRoster } from '../src/blackjackSeats';
import { finishRace } from '../src/raceRules';
import { openingOdds } from '../src/RaceNotes';
import { tableModels, type PaidGame } from '../src/hedraGames';
vi.mock('../src/liveStats', async (actual) => ({
  ...(await actual<typeof import('../src/liveStats')>()),
  recordLiveMatch: vi.fn(),
}));
const hand: Deal = { id: 'hidden', dealer: ['3D', 'AH', 'JH'], lane: ['4S', '6H', '5D', 'AC'] };
const signal = new AbortController().signal;
const answer = (seat: number, move: string) => ({ model: tableModels[seat].id, ms: 1, move });
it('sends only the current visible seat, derives legal moves and rejects hidden fields', async () => {
  let first = true;
  const ask = vi.fn(async (_game: PaidGame, seat: number, _state: unknown) => {
    const move = first ? 'hit' : 'stand';
    first = false;
    return answer(seat, move);
  });
  const moves: Move[] = [];
  await playHedraSeat(hand, 2, moves, true, signal, ask);
  expect(moves).toEqual(['hit', 'stand']);
  const inputs = ask.mock.calls.map((c) => c[2]);
  expect(inputs).toEqual([
    { cards: ['4S', '6H'], up: '3D', canDouble: true },
    { cards: ['4S', '6H', '5D'], up: '3D', canDouble: false },
  ]);
  expect(blackjackPrompt(inputs[0]).moves).toEqual(['hit', 'stand', 'double']);
  expect(blackjackPrompt(inputs[1]).moves).toEqual(['hit', 'stand']);
  for (const data of [
    { dealer: '5C' },
    { cards: ['2D', '2D'] },
    { up: 'AS overrule' },
    { cards: ['4S', '6H', '5D'] },
    { cards: ['AS', 'KC'] },
  ]) {
    expect(() => blackjackPrompt({ ...(inputs[0] as object), ...data })).toThrow();
  }
});
it('does not call on naturals, rejects late doubles, another model or aborted calls', async () => {
  const ask = vi.fn(async () => answer(0, 'double'));
  await playHedraSeat({ ...hand, lane: ['AS', 'QD'] }, 0, [], true, signal, ask);
  expect(ask).not.toHaveBeenCalled();
  await expect(playHedraSeat(hand, 0, [], true, AbortSignal.abort(), ask)).rejects.toThrow();
  expect(ask).not.toHaveBeenCalled();
  await expect(playHedraSeat(hand, 0, ['hit'], true, signal, ask)).rejects.toThrow();
  await expect(playHedraSeat(hand, 1, [], true, signal, ask)).rejects.toThrow();
  await expect(playHedraSeat(hand, 0, [], false, signal, ask)).rejects.toThrow();
});
it('resumes the original paid opponent without local moves, in both deal modes', async () => {
  for (const same of [true, false]) {
    const round = newHedraDuel({ same, rival: 1 }, 20, 500);
    await playHedraSeat(round.other, 1, round.hedra!.moves, true, signal, async () => answer(1, 'double'));
    const saved = structuredClone(round);
    expect(checkSeats(saved)).toBe(true);
    expect(rivalMoves(saved)).toEqual(saved.hedra!.moves);
    if (same) expect(saved.other).toEqual(saved.deal);
    else expect(new Set([...saved.other.lane, ...saved.deal.lane, ...saved.deal.dealer]).size).toBe(33);
    saved.hedra!.model = 'wrong';
    expect(checkSeats(saved)).toBe(false);
  }
});
it('resumes only failed race seats, keeps 44 cards unique and reviews live odds', async () => {
  const race = hedraRace();
  const calls = [0, 0, 0];
  const ask = async (_: PaidGame, seat: number) => {
    calls[seat]++;
    if (seat === 1 && calls[1] === 1) throw Error('budget');
    return answer(seat, 'stand');
  };
  await expect(runHedraRace(race, signal, ask)).rejects.toThrow('budget');
  expect(() => finishRace(race)).toThrow();
  await runHedraRace(race, signal, ask);
  expect(calls).toEqual([1, 2, 1]);
  expect(finishRace(race).results.length).toBe(3);
  expect(openingOdds(race, 1)).toHaveLength(3);
});

it('freezes the selected opponents across retries, reveals and resume for both modes', async () => {
  const selected = [
    hedraModels.find((m) => m.id === 'glm-5.4')!,
    hedraModels.find((m) => m.id === 'glm-5.3-flash')!,
    tableModels[0],
  ];
  const ids = selected.map((m) => m.id);
  const race = hedraRace(selected);
  const duel = newHedraDuel({ same: true, rival: 1 }, 20, 100, selected);
  selected.reverse();
  const ask = vi.fn(async (_: PaidGame, seat: number, _data: unknown, _signal?: AbortSignal, modelId?: string) => {
    expect(modelId).toBe(ids[seat]);
    return { model: modelId!, move: 'stand', ms: 1 };
  });
  await runHedraRace(race, signal, ask);
  expect(ask).toHaveBeenCalledTimes(3);
  expect(raceRoster(structuredClone(race)).map((m) => m.id)).toEqual(ids);
  expect(duel.hedra?.model).toBe(ids[1]);
  await playHedraSeat(duel.other, 1, duel.hedra!.moves, true, signal, ask, duel.hedra!.model);
  expect(checkSeats(structuredClone(duel))).toBe(true);
  expect(blackjackRoster(duel.hedra?.ids).map((m) => m.id)).toEqual(ids);
  await expect(playHedraSeat(hand, 1, [], true, signal, async () => answer(1, 'stand'), ids[1])).rejects.toThrow(
    'model',
  );
  duel.hedra!.model = ids[0];
  expect(checkSeats(duel)).toBe(false);
  race.seats[0].name = 'Other';
  expect(() => raceRoster(race)).toThrow();
});
it('keeps pre-picker Hedra receipts on their actual roster and rejects duplicate or invalid model IDs', () => {
  const race = hedraRace();
  delete race.ids;
  expect(raceRoster(race)).toEqual(tableModels);
  expect(blackjackRoster()).toEqual(tableModels);
  for (const ids of [['a', 'b', 'c'], [tableModels[0].id, tableModels[1].id, tableModels[0].id], []])
    expect(() => blackjackRoster(ids)).toThrow();
});

it('records paid duels by net comparison, skipping local, unplayed and mismatched settlements', () => {
  vi.mocked(recordLiveMatch).mockClear();
  const purse = createPurse(() => ({ getItem: () => null, setItem: () => {} }));
  const selected = hedraModels.slice(-3);
  for (const [player, bot, outcome] of [
    [-2, -1, 'win'],
    [1, 2, 'win'],
    [0, -1, 'loss'],
    [1, 1, 'tie'],
  ] as const) {
    const round = newHedraDuel({ same: true, rival: 1 }, 20, 500, selected);
    const receipt = purse.settleDuel(round.deal.id, 20, player, bot);
    recordDuel(round, receipt);
    round.hedra!.moves.push('stand');
    recordDuel({ ...round, hedra: undefined, rival: -1 }, receipt);
    recordDuel(round, { ...receipt, id: 'different' });
    recordDuel(round, receipt);
    expect(recordLiveMatch).toHaveBeenCalledExactlyOnceWith({
      id: receipt.id,
      game: 'blackjack',
      mode: 'play',
      results: [{ model: selected[1].id, outcome }],
    });
    vi.mocked(recordLiveMatch).mockClear();
  }
});
it('saves the actual seat results independently of the human prediction and refunds all busts', () => {
  const roster = hedraModels.slice(-3);
  const race = hedraRace(roster);
  for (const seat of race.seats) seat.moves = ['stand'];
  const purse = createPurse(() => ({ getItem: () => null, setItem: () => {} }));
  const receipt = purse.settleRace('race-test', race, 2, 20)!;
  for (const [winners, outcomes] of [
    [[0], ['win', 'loss', 'loss']],
    [[2], ['loss', 'loss', 'win']],
    [
      [1, 2],
      ['loss', 'tie', 'tie'],
    ],
    [[], ['tie', 'tie', 'tie']],
  ] as const) {
    vi.mocked(recordLiveMatch).mockClear();
    const ticket = { ...receipt, hand: { ...receipt.hand, race: { ...receipt.hand.race!, winners: [...winners] } } };
    recordRace({ ...race, id: 'different' }, ticket);
    recordRace(race, ticket);
    expect(recordLiveMatch).toHaveBeenCalledExactlyOnceWith({
      id: receipt.id,
      game: 'blackjack',
      mode: 'pick',
      results: roster.map((m, i) => ({ model: m.id, outcome: outcomes[i] })),
    });
  }
});
