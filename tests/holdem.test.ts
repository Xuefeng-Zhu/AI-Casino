import { describe, expect, it } from 'vitest';
import { newDeal } from '../src/blackjack';
import { compare, rank, showdown } from '../src/holdem';

const hand = (text: string) => text.split(' ');
const LADDER = hand('A 2 3 4 5 6 7 8 9 10 J Q K A');
const SUITS = hand('S H D C');

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Finds the category straight from the full hand, without trying five-card subsets. */
function expectedCategory(cards: string[]): number {
  const run = (group: string[]) => {
    const names = new Set(group.map((card) => card.slice(0, -1)));
    return LADDER.slice(4).some((_, i) => LADDER.slice(i, i + 5).every((name) => names.has(name)));
  };
  const suited = SUITS.map((suit) => cards.filter((card) => card.endsWith(suit))).find((group) => group.length >= 5);
  const [first, second] = LADDER.slice(1)
    .map((name) => cards.filter((card) => card.slice(0, -1) === name).length)
    .sort((a, b) => b - a);
  if (suited && run(suited)) return 8;
  if (first === 4) return 7;
  if (first === 3 && second >= 2) return 6;
  if (suited) return 5;
  if (run(cards)) return 4;
  if (first === 3) return 3;
  if (first === 2) return second === 2 ? 2 : 1;
  return 0;
}

describe('rank', () => {
  it.each([
    ['high card', 'AS JD 9H 7C 5D 3S 2H', 0, [14, 11, 9, 7, 5], 'AS JD 9H 7C 5D'],
    ['no straight around the ace', 'QS KD AH 2C 3D 8S 7H', 0, [14, 13, 12, 8, 7], 'AH KD QS 8S 7H'],
    ['pair', 'QS QD AH 9C 7D 4S 2H', 1, [12, 14, 9, 7], 'QS QD AH 9C 7D'],
    ['three pairs with a higher kicker', 'KS KD 9H 9C 5D 5S AH', 2, [13, 9, 14], 'KS KD 9H 9C AH'],
    ['three pairs, kicker from the third', 'KS KD 9H 9C 5D 5S 2H', 2, [13, 9, 5], 'KS KD 9H 9C 5D'],
    ['trips', '7S 7D 7H AC JD 4S 2H', 3, [7, 14, 11], '7S 7D 7H AC JD'],
    ['ace-low straight', 'AS 2D 3H 4C 5D KS KH', 4, [5], '5D 4C 3H 2D AS'],
    ['six-high over ace-low straight', 'AS 2D 3H 4C 5D 6S KH', 4, [6], '6S 5D 4C 3H 2D'],
    ['ace-high straight', 'AS KD QH JC 10D 3S 3H', 4, [14], 'AS KD QH JC 10D'],
    ['top five of a six-card flush', 'AH JH 9H 6H 3H 2H KS', 5, [14, 11, 9, 6, 3], 'AH JH 9H 6H 3H'],
    ['flush over a straight', '5H 6H 7H 8H 9S KH 2C', 5, [13, 8, 7, 6, 5], 'KH 8H 7H 6H 5H'],
    ['two sets of trips', 'QS QD QH 8C 8D 8S AH', 6, [12, 8], 'QS QD QH 8C 8D'],
    ['trips with two pairs', '4S 4D 4H KC KD 9S 9H', 6, [4, 13], '4S 4D 4H KC KD'],
    ['quads with the best kicker', '6S 6D 6H 6C KD KS AH', 7, [6, 14], '6S 6D 6H 6C AH'],
    ['ace-low straight flush over a flush', 'AD 2D 3D 4D 5D KD KS', 8, [5], '5D 4D 3D 2D AD'],
    ['straight flush over a higher straight', '5C 6C 7C 8C 9C 10D JH', 8, [9], '9C 8C 7C 6C 5C'],
    ['royal flush', '9S 10S JS QS KS AS AH', 8, [14], 'AS KS QS JS 10S'],
    ['six cards', 'AS AD KH KC QD QS', 2, [14, 13, 12], 'AS AD KH KC QD'],
    ['five cards', '2S 10D 2H 10C 10H', 6, [10, 2], '10D 10C 10H 2S 2H'],
  ])('%s', (_name, cards, category, kickers, best) => {
    expect(rank(hand(cards))).toEqual({ category, kickers, best: hand(best) });
  });

  // Six neighboring ranks give 24 cards and C(24, 5) = 42504 hands, countable by hand.
  it.each(['9 10 J Q K A', 'A 2 3 4 5 6'])('counts every five-card hand from %s', (names) => {
    const cards = hand(names).flatMap((name) => SUITS.map((suit) => name + suit));
    const counts = new Array<number>(9).fill(0);
    const visit = (from: number, picked: string[]) => {
      if (picked.length === 5) counts[rank(picked).category] += 1;
      else for (let i = from; i < cards.length; i++) visit(i + 1, [...picked, cards[i]]);
    };
    visit(0, []);
    expect(counts).toEqual([4080, 23040, 8640, 3840, 2040, 16, 720, 120, 8]);
  }, 30_000);

  it('agrees with a direct seven-card check, in any card order', () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const cards = newDeal(seeded(seed)).lane.slice(0, 7);
      const before = [...cards];
      const result = rank(cards);
      expect(cards).toEqual(before);
      expect(result.category, cards.join(' ')).toBe(expectedCategory(cards));
      expect(new Set(result.best).size).toBe(5);
      expect(result.best.every((card) => cards.includes(card))).toBe(true);
      expect(rank(result.best)).toEqual(result);
      expect(compare(rank([...cards].reverse()), result)).toBe(0);
    }
  }, 30_000);

  it.each([
    ['too few cards', 'AS KS QS JS'],
    ['too many cards', 'AS KS QS JS 10S 9S 8S 7S'],
    ['a duplicate', 'AS AS QS JS 10S'],
    ['an unknown rank', '1S KS QS JS 10S'],
    ['an unknown suit', 'AX KS QS JS 10S'],
    ['the wrong ten', 'TS KS QS JS AS'],
  ])('rejects %s', (_name, cards) => {
    expect(() => rank(hand(cards))).toThrow(RangeError);
  });
});

describe('compare', () => {
  it('orders hands by category, then by each kicker in turn', () => {
    const ascending = [
      '7S 5D 4H 3C 2D',
      'AS KD QH JC 8D',
      'AS KD QH JC 9D',
      '2S 2D AH KC QD',
      '3S 3D 6H 5C 4D',
      'AS AD KH QC 9D',
      'AS AD KH QC 10D',
      '3S 3D 2H 2C AD',
      'KS KD 2H 2C AD',
      'KS KD 3H 3C 4D',
      'KS KD 3H 3C 5D',
      '2S 2D 2H AC KD',
      '3S 3D 3H 5C 4D',
      '3S 3D 3H 6C 4D',
      'AS 2D 3H 4C 5D',
      '2S 3D 4H 5C 6D',
      'AS KD QH JC 10D',
      '7S 5S 4S 3S 2S',
      'AS KS QS JS 8S',
      'AS KS QS JS 9S',
      '2S 2D 2H AC AD',
      '3S 3D 3H 2C 2D',
      '3S 3D 3H 4C 4D',
      '2S 2D 2H 2C AD',
      '3S 3D 3H 3C 4D',
      '3S 3D 3H 3C 5D',
      'AS 2S 3S 4S 5S',
      '2S 3S 4S 5S 6S',
      'AS KS QS JS 10S',
    ].map((cards) => rank(hand(cards)));
    ascending.forEach((a, i) =>
      ascending.forEach((b, j) => {
        expect(Math.sign(compare(a, b)), `${a.best} against ${b.best}`).toBe(Math.sign(i - j));
      }),
    );
  });

  it('ignores suits', () => {
    expect(compare(rank(hand('AS KS QS JS 9S')), rank(hand('AH KH QH JH 9H')))).toBe(0);
    expect(compare(rank(hand('8S 8D KH 4C 2D')), rank(hand('8H 8C KS 4D 2S')))).toBe(0);
  });
});

describe('showdown', () => {
  it.each([
    ['higher kicker wins', 'AH KD 9C 5S 2D', ['AS QC', 'AD JH'], [0]],
    ['equal kickers split', 'AH KD 9C 5S 2D', ['AS QC', 'AD QH', 'AC JH'], [0, 1]],
    ['a sixth card never breaks a tie', 'AH KD QC JS 2D', ['AS 9C', 'AD 3H'], [0, 1]],
    ['the board plays for everyone', '10S JS QS KS AS', ['AH AD', '2C 7D', '9S 8S'], [0, 1, 2]],
    ['a small pocket pair is counterfeited', '9S 9H KD KC AS', ['5D 5H', 'QC 2C'], [0, 1]],
    ['ace-low straight loses to six-high', '2S 3H 4D 5C KH', ['AS KD', '6S 9D'], [1]],
    ['split between the first and last player', '7S 8H 9D 2C 2D', ['10S JH', 'AS AH', 'JD 10C'], [0, 2]],
    ['kicker decides board quads', '8S 8H 8D 8C 3S', ['KS KD', 'AS 2D'], [1]],
    ['the fifth flush card decides', 'KH 10H 7H 4H 2S', ['AS 3H', 'AD 5H'], [1]],
    ['a lone player wins', 'AH KD 9C 5S 2D', ['3S 4C'], [0]],
  ])('%s', (_name, board, holes, winners) => {
    const result = showdown(hand(board), holes.map(hand));
    expect(result.winners).toEqual(winners);
    expect(result.ranks).toHaveLength(holes.length);
    result.ranks.forEach((entry, i) => {
      expect(compare(entry, rank([...hand(board), ...hand(holes[i])]))).toBe(0);
    });
  });

  it.each([
    ['a short board', 'AH KD 9C 5S', ['AS QC']],
    ['a long board', 'AH KD 9C 5S 2D 3D', ['AS QC']],
    ['no players', 'AH KD 9C 5S 2D', []],
    ['one hole card', 'AH KD 9C 5S 2D', ['AS QC', 'AD']],
    ['three hole cards', 'AH KD 9C 5S 2D', ['AS QC 3C']],
    ['a duplicate on the board', 'AH AH 9C 5S 2D', ['AS QC']],
    ['a hole card from the board', 'AH KD 9C 5S 2D', ['AH QC']],
    ['a card shared by two players', 'AH KD 9C 5S 2D', ['AS QC', 'AS JH']],
    ['a malformed card', 'AH KD 9C 5S 2D', ['AS 11C']],
  ])('rejects %s', (_name, board, holes: string[]) => {
    expect(() => showdown(hand(board), holes.map(hand))).toThrow(RangeError);
  });
});
