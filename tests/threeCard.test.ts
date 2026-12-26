import { describe, expect, it } from 'vitest';
import { compareThree, flowerBot, rankThree } from '../src/threeCard';
import type { FlowerView } from '../src/threeCard';

const DECK = ['S', 'H', 'D', 'C'].flatMap((suit) =>
  ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].map((face) => face + suit),
);
const hand = (text: string) => text.split(' ');

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const view = (changes: Partial<FlowerView> = {}): FlowerView => ({
  cards: [],
  price: 5,
  pot: 100,
  turns: 4,
  active: [0, 1, 2, 3],
  seen: [false, false, false, false],
  actor: 0,
  moves: ['look', 'fold', 'call', 'raise'],
  ...changes,
});

function sample(state: FlowerView, count = 600) {
  const random = seeded(7);
  return Array.from({ length: count }, () => flowerBot(state, random));
}

describe('rankThree', () => {
  it.each([
    ['2S 9D KH', 0, [13, 9, 2]],
    ['2S 3D 5H', 0, [5, 3, 2]],
    ['KS AD 2H', 0, [14, 13, 2]],
    ['9S 4D 9H', 1, [9, 4]],
    ['QS QD AH', 1, [12, 14]],
    ['10S 9D JH', 2, [11]],
    ['QS KD AH', 2, [14]],
    ['3S AD 2H', 2, [3]],
    ['2C 10C 7C', 3, [10, 7, 2]],
    ['AD 2D 3D', 4, [3]],
    ['7S 7D 7H', 5, [7]],
  ])('ranks %s', (cards, category, kickers) => {
    expect(rankThree(hand(cards))).toEqual({ category, kickers });
  });

  it('finds the known number of hands in every category', () => {
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 52; i++) {
      for (let j = i + 1; j < 52; j++) {
        for (let k = j + 1; k < 52; k++) counts[rankThree([DECK[i], DECK[j], DECK[k]]).category]++;
      }
    }
    expect(counts).toEqual([16440, 3744, 720, 1096, 48, 52]);
  });

  it.each(['', 'AS KS', 'AS KS QS JS', 'AS AS KD', '1S KD QH', '10X KD QH', 'as KD QH'])('rejects "%s"', (cards) => {
    expect(() => rankThree(hand(cards))).toThrow(RangeError);
  });
});

describe('compareThree', () => {
  it.each([
    ['2S 2D 2H', 'QS KS AS'],
    ['AD 2D 3D', 'AS KS JS'],
    ['2C 3C 5C', 'QS KD AH'],
    ['AS 2D 3H', 'AH AD KS'],
    ['2S 2D 3H', 'AS KD JH'],
    ['QS KD AH', 'JS QD KH'],
    ['2S 3D 4H', 'AS 2D 3H'],
    ['3S 3D 2H', '2S 2D AH'],
    ['9S 9D 5H', '9H 9C 4S'],
    ['AS 9D 3H', 'AH 9C 2S'],
    ['2S 2D 2H', '2C 3S 5D'],
    ['AS AD AH', '2C 3S 5D'],
  ])('puts %s above %s', (a, b) => {
    expect(compareThree(hand(a), hand(b))).toBeGreaterThan(0);
    expect(compareThree(hand(b), hand(a))).toBeLessThan(0);
  });

  it('ties equal ranks whatever the suits or order', () => {
    expect(compareThree(hand('AS KD 9H'), hand('9C AH KS'))).toBe(0);
    expect(compareThree(hand('AS KS 9S'), hand('9D AD KD'))).toBe(0);
  });
});

describe('flowerBot', () => {
  it('always picks a legal move and leaves the state untouched', () => {
    const random = seeded(2026);
    const below = (n: number) => Math.floor(random() * n);
    for (let round = 0; round < 3000; round++) {
      const actor = below(4);
      const rivals = [0, 1, 2, 3].filter((seat) => seat !== actor).slice(below(3));
      const looked = random() < 0.6;
      const start = below(50);
      const optional = [...(looked ? [] : ['look']), 'call', 'raise', ...rivals.map((seat) => `duel:${seat}`)];
      const state = view({
        actor,
        active: [...rivals, actor].sort(),
        cards: looked ? [DECK[start], DECK[start + 1], DECK[(start + 15) % 52]] : [],
        seen: [0, 1, 2, 3].map((seat) => (seat === actor ? looked : random() < 0.5)),
        price: 5 * 2 ** below(5),
        pot: 20 + below(400),
        turns: below(24),
        moves: ['fold', ...optional.filter(() => random() < 0.7)],
      });
      const before = structuredClone(state);
      expect(state.moves).toContain(flowerBot(state, random));
      expect(state).toEqual(before);
    }
  });

  it('peeks often, stays blind sometimes, and differs by seat', () => {
    const looks = [0, 1, 2, 3].map((actor) => sample(view({ actor })).filter((move) => move === 'look').length);
    for (const count of looks) {
      expect(count).toBeGreaterThan(200);
      expect(count).toBeLessThan(600);
    }
    expect(looks[1]).toBeGreaterThan(looks[0]);
    expect(looks[0]).toBeGreaterThan(looks[3]);
  });

  it('mostly folds a hopeless hand, with the odd bluff', () => {
    const moves = sample(view({ actor: 3, cards: hand('7C 5D 2H'), moves: ['fold', 'call', 'raise'] }));
    expect(new Set(moves)).toEqual(new Set(['fold', 'raise']));
    expect(moves.filter((move) => move === 'fold').length).toBeGreaterThan(400);
  });

  it('never folds trips, even when a duel is the only way on', () => {
    const cards = hand('8S 8D 8H');
    expect(sample(view({ cards, moves: ['fold', 'call', 'raise'] }))).not.toContain('fold');
    expect(new Set(sample(view({ cards, moves: ['fold', 'duel:2'] })))).toEqual(new Set(['duel:2']));
  });

  it('duels a blind rival before one who has looked', () => {
    const moves = sample(
      view({
        actor: 2,
        active: [0, 1, 2],
        seen: [true, false, true, false],
        cards: hand('9S 9D 4H'),
        moves: ['fold', 'call', 'raise', 'duel:0', 'duel:1'],
      }),
    );
    expect(new Set(moves)).toEqual(new Set(['call', 'raise', 'duel:1']));
  });

  it('rejects a state with no moves', () => {
    expect(() => flowerBot(view({ moves: [] }))).toThrow(RangeError);
  });
});
