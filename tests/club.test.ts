import { it, expect } from 'vitest';
import { apply, createClub, clubBot, viewForActor, options, profit, cost } from '../src/clubGame';
import { nextMatch } from '../src/clubRun';
import { parseGame, games, picksByGame, gameFor, type GameId } from '../src/games';
import { createPurse } from '../src/parlor';

it.each(Object.keys(games) as GameId[])('asks for a mode on entry to %s', (id) => {
  expect(parseGame(id)).toEqual({ page: 'choose', game: id });
  expect(parseGame(id + '/play')).toEqual({ page: 'table', mode: id });
  expect(parseGame(id + '/champ')).toEqual({ page: 'table', mode: picksByGame[id] });
  expect(gameFor(picksByGame[id])).toBe(id);
  expect(parseGame(id + '/play/more')).toBeUndefined();
});
it('challenges the previous bidder, enforces increasing bids and rerolls only survivors', () => {
  const start = createClub('dice', 4, 1);
  start.hands = [['6', '6', '6', '6', '3'], ...Array.from({ length: 3 }, () => Array(5).fill('1'))];
  expect(options(start)).not.toContain('challenge');
  expect(() => apply(start, 'bid:3:6')).toThrow();
  const bid = apply(start, 'bid:4:6');
  expect(options(bid)).not.toContain('bid:4:5');
  expect(options(bid)).toContain('bid:5:1');
  const trueBid = apply(bid, 'challenge');
  expect(trueBid.log.at(-1)).toMatchObject({ count: 4, out: 1 });
  expect(options(trueBid)).toEqual(['roll']);
  const next = apply(trueBid, 'roll');
  expect(next.hands[1]).toEqual([]);
  expect(next.round).toBe(2);
  expect(next.bid).toBeUndefined();
  expect(apply(apply(start, 'bid:5:6'), 'challenge').log.at(-1)).toMatchObject({ count: 4, out: 0 });
});
it('keeps a blind hand secret and charges correct rates for raises and duels', () => {
  let g = createClub('flower', 4, 3587);
  expect(new Set(g.hands.flat()).size).toBe(12);
  expect(viewForActor(g).cards).toEqual([]);
  expect(viewForActor(g)).not.toHaveProperty('hands');
  expect(cost(g, 'call')).toBe(1);
  g = apply(g, 'look');
  expect(viewForActor(g).cards).toEqual(g.hands[0]);
  expect(options(g)).not.toContain('look');
  expect(() => apply(g, 'duel:1')).toThrow();
  expect(cost(g, 'raise')).toBe(4);
  g = apply(g, 'raise');
  expect(g.paid[0]).toBe(5);
  for (let i = 0; i < 3; i++) g = apply(g, 'call');
  expect(g.round).toBe(2);
  expect(cost(g, 'duel:2')).toBe(8);
  g.hands[0] = ['3S', '5C', '9D'];
  g.hands[2] = ['3C', '5H', '9S'];
  g = apply(g, 'duel:2');
  expect(g.active).toEqual([1, 2, 3]);
  expect(g.paid[0]).toBe(13);
});
it('shows down at six orbits including wrap-around and splits ties', () => {
  let g = createClub('flower', 3, 4, 1);
  g.hands = [
    ['AH', 'AC', '4D'],
    ['AS', 'AD', '4H'],
    ['7D', '3D', '10C'],
  ];
  for (let i = 0; i < 18; i++) g = apply(g, 'call');
  expect(g.winners).toEqual([0, 1]);
  expect(profit(g)).toEqual([4, 3, -7]);
});
for (const kind of ['dice', 'flower'] as const) {
  it(kind + ' finishes 500 local hands with legal moves and conserved chips', () => {
    let seed = 567;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 1; k <= 500; k++) {
      let g = createClub(kind, 4, k * 3899, k % 4, k % 2 ? 10 : 97);
      for (let j = 0; j < 150 && !g.winners.length; j++) g = apply(g, g.pause ? 'roll' : clubBot(g, random));
      expect(profit(g).reduce((a, b) => a + b)).toBe(0);
      expect(Math.max(...g.paid)).toBeLessThanOrEqual(g.limit);
    }
  });
  it(kind + ' settles an eliminated pick once, even after a reload and eventual showdown', () => {
    let saved = '';
    const bank = () =>
      createPurse(() => ({
        getItem: () => saved,
        setItem: (_, value) => {
          saved = value;
        },
      }));
    const { id } = nextMatch(kind);
    const alias = { en: 'Owl', zh: '夜枭' };
    const start = createClub(kind, 3, 123);
    const game = kind === 'dice' ? apply(apply(start, 'bid:15:6'), 'challenge') : apply(start, 'fold');
    expect(game.active).toEqual([1, 2]);
    expect(game.winners).toEqual([]);
    expect(bank().settleEliminatedPick(id, start, 0, 50, alias)).toBeNull();
    expect(bank().settleEliminatedPick(id, game, 1, 50, alias)).toBeNull();
    expect(bank().settleEliminatedPick(id, game, 0, 100, alias)).toBeNull();
    expect(bank().get()).toMatchObject({ chips: 1000, history: [] });
    const ticket = bank().settleEliminatedPick(id, game, 0, 50, alias);
    expect(ticket).toMatchObject({
      id,
      delta: -50,
      hand: { mode: picksByGame[kind], left: { zh: '押 夜枭' }, right: { en: 'Eliminated' } },
    });
    expect(bank().settleEliminatedPick(id, game, 0, 50, alias)).toEqual(ticket);
    const final = kind === 'dice' ? apply(apply(apply(game, 'roll'), 'bid:10:6'), 'challenge') : apply(game, 'fold');
    expect(final.winners).toHaveLength(1);
    expect(bank().settleEliminatedPick('another', final, 0, 50, alias)).toBeNull();
    expect(bank().settlePoker(id, ['A', 'B', 'C'], profit(final), 50, 0, { kind, winners: final.winners })).toEqual(ticket);
    expect(bank().get()).toEqual({ chips: 950, history: [ticket] });
  });
  it(kind + ' restores the original champion and ticket only once', () => {
    let saved = '';
    const bank = () =>
      createPurse(() => ({
        getItem: () => saved,
        setItem: (_, v) => {
          saved = v;
        },
      }));
    let r = nextMatch(kind);
    for (let i = 0; i < 6; i++) {
      let result = createClub(kind, 3, 1234 + i, i % 3);
      while (!result.winners.length) result = apply(result, result.pause ? 'roll' : clubBot(result, () => 0.42));
      const { winners } = result;
      const predict = (pick: number) =>
        bank().settlePoker(r.id, ['A', 'B', 'C'], profit(result), 20, pick, { kind, winners });
      expect(predict(winners[0])?.delta).toBe(winners.length === 1 ? 40 : 0);
      expect(predict((winners[0] + 1) % 3)).toEqual(predict(winners[0]));
      r = nextMatch(kind, r);
    }
    expect(bank().get().history.length).toBe(6);
  });
}
