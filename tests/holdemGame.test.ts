import { describe, expect, it } from 'vitest';
import type { Card } from '../src/blackjack';
import { act, legal, startGame } from '../src/holdemGame';
import type { Action, Game } from '../src/holdemGame';

const THREE = ['Ann', 'Ben', 'Cy'];
const FOUR = [...THREE, 'Dee'];
const ALL: Action[] = ['fold', 'check', 'call', 'raise', 'allin'];

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);
const stacksOf = (game: Game) => game.seats.map((seat) => seat.stack);

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** A number is a raise to that total. */
const play = (game: Game, ...moves: (Action | number)[]) =>
  moves.reduce<Game>((now, move) => (typeof move === 'number' ? act(now, 'raise', move) : act(now, move)), game);

/** Swaps in known hole cards and a known board. The X cards are burns. */
const rig = (game: Game, holes: Card[][], board: Card[]): Game => ({
  ...game,
  seats: game.seats.map((seat, i) => ({ ...seat, hole: holes[i] })),
  deck: ['X', ...board.slice(0, 3), 'X', board[3], 'X', board[4]],
});

const DRY = ['3H', '4S', '8D', '9C', 'JH'];
const ACES = ['AS', 'AH'];
const KINGS = ['KS', 'KH'];
const QUEENS = ['QS', 'QH'];
const TRASH = ['7C', '2D'];

describe('startGame', () => {
  it('posts blinds left of the button and starts with the next seat', () => {
    const game = startGame(THREE, 0, seeded(1));
    expect(game).toMatchObject({ button: 0, actor: 0, street: 'preflop', board: [], pot: 15, payouts: [0, 0, 0] });
    expect(stacksOf(game)).toEqual([200, 195, 190]);
    expect(game.log).toEqual([
      { seat: 1, street: 'preflop', action: 'sb', amount: 5 },
      { seat: 2, street: 'preflop', action: 'bb', amount: 10 },
    ]);
    expect(startGame(FOUR, 3, seeded(1))).toMatchObject({ button: 3, actor: 2 });
    expect(startGame(THREE, 5, seeded(1))).toMatchObject({ button: 2, actor: 2 });
  });

  it('deals two cards each from one full deck', () => {
    const game = startGame(FOUR, 0, seeded(2));
    expect(game.seats.every((seat) => seat.hole.length === 2)).toBe(true);
    const cards = [...game.seats.flatMap((seat) => seat.hole), ...game.deck];
    expect(cards).toHaveLength(52);
    expect(new Set(cards).size).toBe(52);
  });

  it('rejects bad tables', () => {
    expect(() => startGame(['Ann', 'Ben'], 0)).toThrow(RangeError);
    expect(() => startGame([...FOUR, 'Eve', 'Fay', 'Gil', 'Hal'], 0)).toThrow(RangeError);
    expect(() => startGame(['Ann', 'Ann', 'Cy'], 0)).toThrow(RangeError);
    expect(() => startGame(THREE, 0.5)).toThrow(RangeError);
    expect(() => startGame(THREE, 0, seeded(1), [200, 200])).toThrow(RangeError);
    expect(() => startGame(THREE, 0, seeded(1), [200, 0, 200])).toThrow(RangeError);
  });
});

describe('betting', () => {
  it('gives the big blind its option, then deals each street', () => {
    let game = play(startGame(THREE, 0, seeded(3)), 'call', 'call');
    expect(game).toMatchObject({ street: 'preflop', actor: 2 });
    expect(legal(game)).toEqual({ moves: ['fold', 'check', 'raise', 'allin'], call: 0, minRaise: 20, maxRaise: 200 });
    expect(game.log.slice(2).map((entry) => entry.amount)).toEqual([10, 5]);

    game = act(game, 'check');
    expect(game).toMatchObject({ street: 'flop', actor: 1, pot: 30 });
    expect(game.board).toHaveLength(3);
    expect(game.deck).toHaveLength(52 - 6 - 4);
    expect(legal(game)).toMatchObject({ minRaise: 10, maxRaise: 190 });

    game = play(game, 'check', 'check', 'check');
    expect(game.street).toBe('turn');
    expect(game.board).toHaveLength(4);
    game = play(game, 'check', 'check', 'check');
    expect(game.street).toBe('river');
    expect(game.board).toHaveLength(5);
    game = play(game, 'check', 'check', 'check');
    expect(game).toMatchObject({ street: 'done', actor: -1 });
    expect(sum(stacksOf(game))).toBe(600);
    expect(legal(game).moves).toEqual([]);
    expect(() => act(game, 'check')).toThrow(RangeError);
  });

  it('ends without more cards when everyone else folds', () => {
    const game = play(startGame(THREE, 0, seeded(4)), 30, 'fold', 'fold');
    expect(game).toMatchObject({ street: 'done', board: [], payouts: [45, 0, 0] });
    expect(stacksOf(game)).toEqual([215, 195, 190]);
  });

  it('tracks the minimum raise and rejects bad amounts', () => {
    let game = act(startGame(THREE, 0, seeded(5)), 'raise');
    expect(game.seats[0].bet).toBe(20);
    expect(legal(game).minRaise).toBe(30);
    game = act(game, 'raise', 50);
    expect(legal(game)).toMatchObject({ call: 40, minRaise: 80, maxRaise: 200 });
    for (const amount of [79, 201, 80.5, NaN]) expect(() => act(game, 'raise', amount)).toThrow(RangeError);
    expect(() => act(game, 'check')).toThrow(RangeError);
  });

  it('leaves the original game untouched', () => {
    const game = startGame(THREE, 0, seeded(6));
    const before = structuredClone(game);
    play(game, 'call', 'call', 'check', 'check');
    expect(() => act(game, 'check')).toThrow(RangeError);
    expect(game).toEqual(before);
  });
});

describe('all-ins', () => {
  it('does not reopen the betting after a short raise', () => {
    let game = play(startGame(THREE, 0, seeded(7), [200, 200, 45]), 30, 'call', 'allin');
    expect(legal(game)).toEqual({ moves: ['fold', 'call'], call: 15, minRaise: 0, maxRaise: 0 });
    expect(() => act(game, 'raise', 100)).toThrow(RangeError);
    expect(() => act(game, 'allin')).toThrow(RangeError);
    game = act(game, 'call');
    expect(legal(game).moves).toEqual(['fold', 'call']);
    expect(act(game, 'call')).toMatchObject({ street: 'flop', actor: 1, pot: 135 });
  });

  it('still lets a seat that has not acted raise, which reopens the betting', () => {
    let game = play(startGame(FOUR, 0, seeded(8), [45, 200, 200, 200]), 30, 'allin');
    expect(legal(game)).toMatchObject({ call: 40, minRaise: 65 });
    game = play(game, 65, 'fold');
    expect(game.actor).toBe(3);
    expect(legal(game).moves).toContain('raise');
  });

  it('reopens the betting when short raises add up to a full one', () => {
    const game = play(startGame(FOUR, 0, seeded(9), [45, 60, 200, 200]), 30, 'allin', 'allin', 'call');
    expect(game.actor).toBe(3);
    expect(legal(game)).toMatchObject({ call: 30, minRaise: 80, maxRaise: 200 });
  });

  it('offers no raise when every rival is all in', () => {
    const game = play(startGame(THREE, 0, seeded(10), [100, 200, 200]), 'allin', 'fold');
    expect(legal(game)).toEqual({ moves: ['fold', 'call'], call: 90, minRaise: 0, maxRaise: 0 });
  });

  it('handles short blinds and skips a seat with nothing left to decide', () => {
    const game = startGame(THREE, 0, seeded(11), [200, 200, 3]);
    expect(game.log[1]).toMatchObject({ action: 'bb', amount: 3 });
    expect(legal(game)).toMatchObject({ call: 10, minRaise: 20 });
    const over = act(game, 'fold');
    expect(over.street).toBe('done');
    expect(over.board).toHaveLength(5);
    expect(over.payouts[1]).toBeGreaterThanOrEqual(2);
    expect(sum(stacksOf(over))).toBe(403);
  });
});

describe('payouts', () => {
  it('runs the board out and splits side pots by who can win them', () => {
    const start = startGame(FOUR, 0, seeded(12), [50, 100, 200, 200]);
    const game = play(rig(start, [ACES, KINGS, QUEENS, TRASH], DRY), 'allin', 'allin', 'allin', 'call');
    expect(game).toMatchObject({ street: 'done', actor: -1, board: DRY, pot: 550 });
    expect(game.payouts).toEqual([200, 150, 200, 0]);
    expect(stacksOf(game)).toEqual([200, 150, 200, 0]);
  });

  it('returns an uncalled bet to a losing seat', () => {
    const start = startGame(THREE, 0, seeded(13), [200, 50, 30]);
    const game = play(rig(start, [TRASH, KINGS, ACES], DRY), 'allin', 'allin', 'allin');
    expect(game.payouts).toEqual([150, 40, 90]);
    expect(stacksOf(game)).toEqual([150, 40, 90]);
  });

  it('splits ties and gives the odd chip to the first winner left of the button', () => {
    const royal = ['AS', 'KS', 'QS', 'JS', '10S'];
    const holes = [
      ['2H', '3D'],
      ['4H', '5D'],
      ['6H', '7D'],
    ];
    let game = play(rig(startGame(THREE, 0, seeded(14)), holes, royal), 'call', 'fold', 'check');
    while (game.street !== 'done') game = act(game, 'check');
    expect(game.payouts).toEqual([12, 0, 13]);
    expect(stacksOf(game)).toEqual([202, 195, 203]);
  });
});

it('keeps every chip through random hands', () => {
  const random = seeded(2026);
  const weights: Record<Action, number> = { fold: 1, check: 5, call: 6, raise: 3, allin: 1 };
  const boardSize = { preflop: 0, flop: 3, turn: 4, river: 5 };

  for (let hand = 0; hand < 1000; hand++) {
    const names = random() < 0.5 ? THREE : FOUR;
    const stacks = names.map(() => 1 + Math.floor(random() * (random() < 0.3 ? 20 : 300)));
    const total = sum(stacks);
    let game = startGame(names, hand, random, stacks);
    let turns = 0;

    while (game.street !== 'done') {
      expect(++turns).toBeLessThan(300);
      const seat = game.seats[game.actor];
      const options = legal(game);
      expect(seat.folded || seat.stack === 0).toBe(false);
      expect(sum(stacksOf(game)) + game.pot).toBe(total);
      expect(game.board).toHaveLength(boardSize[game.street]);
      for (const move of ALL) {
        if (!options.moves.includes(move)) expect(() => act(game, move)).toThrow(RangeError);
      }

      let pick = random() * sum(options.moves.map((move) => weights[move]));
      const move = options.moves.find((option) => (pick -= weights[option]) < 0) ?? options.moves[0];
      const spread = options.maxRaise - options.minRaise + 1;
      const target = options.minRaise + Math.floor(random() ** 3 * spread);
      const logged = game.log.length;
      const next = act(game, move, move === 'raise' ? target : undefined);
      expect(next.log).toHaveLength(logged + 1);
      expect(next.log[logged]).toMatchObject({ seat: game.actor, street: game.street, action: move });
      game = next;
    }

    const paid = game.seats.map((seat) => seat.paid);
    expect(game.actor).toBe(-1);
    expect(sum(stacksOf(game))).toBe(total);
    expect(sum(game.payouts)).toBe(sum(paid));
    expect(sum(game.log.map((entry) => entry.amount))).toBe(game.pot);
    game.seats.forEach((seat, i) => {
      expect(seat.stack).toBe(stacks[i] - seat.paid + game.payouts[i]);
      // Nobody can win more from a rival than they put in themselves.
      expect(game.payouts[i]).toBeLessThanOrEqual(sum(paid.map((amount) => Math.min(amount, seat.paid))));
      if (seat.folded) expect(game.payouts[i]).toBe(0);
    });
  }
});
