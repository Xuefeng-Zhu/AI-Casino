import { describe, expect, it } from 'vitest';
import type { Card } from '../src/blackjack';
import { chooseBot } from '../src/holdemBot';
import { act, legal, startGame } from '../src/holdemGame';
import type { Action, Game } from '../src/holdemGame';

const FOUR = ['You', 'Tia', 'Bao', 'Rex'];
const STYLES = ['', 'tight', 'balanced', 'bold'];

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const withHole = (game: Game, hole: Card[], board: Card[]): Game => ({
  ...game,
  street: 'river',
  board,
  seats: game.seats.map((seat, i) => (i === game.actor ? { ...seat, hole } : seat)),
});

const choices = (game: Game, count: number) =>
  Array.from({ length: count }, (_, seed) => chooseBot(game, seeded(seed + 1)));

/** Seat 3 shoves and seat 0 folds, leaving seat 1 to call 195 into 215. */
const facingShove = () => act(act(startGame(FOUR, 0, seeded(1)), 'allin'), 'fold');

/** Seats 0 and 1 are out, and seat 3 can check or bet into seat 2. */
function checkedToBold(): Game {
  let game = startGame(FOUR, 0, seeded(2));
  for (const move of ['call', 'call', 'call', 'check', 'check', 'check'] as Action[]) game = act(game, move);
  return { ...game, seats: game.seats.map((seat, i) => ({ ...seat, folded: i < 2 })) };
}

describe('chooseBot', () => {
  it('plays whole hands with legal, varied moves and leaves the game untouched', () => {
    const random = seeded(2026);
    const seen = new Set<Action>();

    for (let hand = 0; hand < 40; hand++) {
      const names = hand % 4 === 0 ? FOUR.slice(0, 3) : FOUR;
      const stacks = names.map(() => 5 + Math.floor(random() * 300));
      let game = startGame(names, hand, random, stacks);
      while (game.street !== 'done') {
        const options = legal(game);
        if (game.actor === 0) {
          game = act(game, options.moves[1]);
          continue;
        }
        const before = structuredClone(game);
        const choice = chooseBot(game, random);
        expect(game).toEqual(before);
        expect(options.moves).toContain(choice.move);
        expect(choice.style).toBe(STYLES[game.actor]);
        expect(choice.equity).toBeGreaterThanOrEqual(0);
        expect(choice.equity).toBeLessThanOrEqual(1);
        expect(choice.price).toBeCloseTo(options.call / (game.pot + options.call));
        expect(choice.raiseTo !== undefined).toBe(choice.move === 'raise');
        if (options.call === 0) expect(choice.move).not.toBe('fold');
        seen.add(choice.move);
        game = act(game, choice.move, choice.raiseTo); // throws on an illegal amount
      }
    }
    for (const move of ['fold', 'check', 'call', 'raise']) expect(seen).toContain(move);
  }, 60_000);

  it('never looks at the deck or at rival hole cards', () => {
    const game = facingShove();
    const expected = chooseBot(game, seeded(3));
    const hide = (target: object, key: string) =>
      Object.defineProperty(target, key, {
        get: () => {
          throw new Error(`Peeked at ${key}`);
        },
      });
    const guarded = structuredClone(game);
    hide(guarded, 'deck');
    guarded.seats.forEach((seat, i) => {
      if (i !== guarded.actor) hide(seat, 'hole');
    });
    expect(chooseBot(guarded, seeded(3))).toEqual(expected);
  });

  it('never folds the best hand and always folds a hopeless one to a shove', () => {
    const nuts = withHole(facingShove(), ['AS', 'KS'], ['QS', 'JS', '10S', '2H', '3D']);
    for (const choice of choices(nuts, 15)) {
      expect(choice.equity).toBe(1);
      expect(choice.price).toBeCloseTo(195 / 410);
      expect(choice.move).not.toBe('fold');
    }
    const hopeless = withHole(facingShove(), ['7C', '2D'], ['AS', 'KS', 'QS', 'JH', '9H']);
    for (const choice of choices(hopeless, 15)) expect(choice.move).toBe('fold');
  });

  it('bluffs a weak hand sometimes, but not every time', () => {
    const weak = withHole(checkedToBold(), ['7C', '2D'], ['AS', 'KS', 'QS', 'JH', '9H']);
    expect(weak.actor).toBe(3);
    const moves = choices(weak, 40).map((choice) => choice.move);
    expect(new Set(moves)).toEqual(new Set(['check', 'raise']));
  });

  it('rejects a finished hand', () => {
    expect(() => chooseBot({ ...facingShove(), actor: -1 })).toThrow(RangeError);
  });
});
