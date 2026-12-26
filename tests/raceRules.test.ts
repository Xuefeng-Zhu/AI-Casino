import { describe, expect, it } from 'vitest';
import type { Move } from '../src/blackjack';
import { finishRace, raceDelta, type Race } from '../src/raceRules';

type Hand = [cards: string, ...moves: Move[]];

const DECK = ['S', 'H', 'D', 'C'].flatMap((suit) =>
  ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((rank) => rank + suit),
);

/** Lists only the cards that matter and pads every hand to 11 from the unused deck. */
function race(dealer: string, ...hands: Hand[]): Race {
  const starts = [dealer, ...hands.map(([cards]) => cards)].map((text) => text.split(' '));
  const used = new Set(starts.flat());
  const spare = DECK.filter((card) => !used.has(card));
  const [house, ...lanes] = starts.map((cards) => [...cards, ...spare.splice(0, 11 - cards.length)]);
  return {
    id: 'race',
    dealer: house,
    seats: hands.map(([, ...moves], i) => ({ name: `Seat ${i}`, lane: lanes[i], moves })),
  };
}

describe('finishRace', () => {
  it('returns the played cards, nets and totals against one dealer', () => {
    expect(finishRace(race('10D 8C', ['10S 9H', 'stand'], ['10H 7H', 'stand'], ['5S 6H KD', 'double']))).toEqual({
      dealer: ['10D', '8C'],
      results: [
        { cards: ['10S', '9H'], net: 1, total: 19 },
        { cards: ['10H', '7H'], net: -1, total: 17 },
        { cards: ['5S', '6H', 'KD'], net: 2, total: 21 },
      ],
      winners: [2],
    });
  });

  const cases: [string, string, Hand[], number[], number[], number[]][] = [
    [
      'higher total breaks a net tie',
      '10D 8C',
      [
        ['10S 9H', 'stand'],
        ['10H QS', 'stand'],
        ['9S 7H', 'stand'],
      ],
      [1, 1, -1],
      [19, 20, 16],
      [1],
    ],
    [
      'dealer bust still compares totals',
      '10D 6C KC',
      [
        ['10S 2H', 'stand'],
        ['10H 6H KD', 'hit'],
        ['9S 4H', 'stand'],
      ],
      [1, -1, 1],
      [12, 26, 13],
      [2],
    ],
    [
      'a bust total counts as zero in a net tie',
      '10D 8C',
      [
        ['10S 6H KD', 'hit'],
        ['10H 7H', 'stand'],
        ['5S 6D 2D', 'double'],
      ],
      [-1, -1, -2],
      [26, 17, 13],
      [1],
    ],
    [
      'a one-unit bust beats doubled losses on net',
      '10D 8C',
      [
        ['10S 6H KD', 'hit'],
        ['5S 6D 2D', 'double'],
        ['4S 7D 3D', 'double'],
      ],
      [-1, -2, -2],
      [26, 13, 14],
      [0],
    ],
    [
      'two seats share the win',
      '10D 8C',
      [
        ['10S 9H', 'stand'],
        ['JS 9S', 'stand'],
        ['10H 7H', 'stand'],
      ],
      [1, 1, -1],
      [19, 19, 17],
      [0, 1],
    ],
    [
      'three seats share the win',
      '10D 8C',
      [
        ['10S 9H', 'stand'],
        ['JS 9S', 'stand'],
        ['QS 9D', 'stand'],
      ],
      [1, 1, 1],
      [19, 19, 19],
      [0, 1, 2],
    ],
    [
      'different bust totals tie at zero',
      '10D 8C',
      [
        ['10S 6H KD', 'hit'],
        ['10H 2H QS', 'hit'],
        ['5S 6D 2D', 'double'],
      ],
      [-1, -1, -2],
      [26, 22, 13],
      [0, 1],
    ],
    [
      'nobody wins when all bust, even with different nets',
      '10D 8C',
      [
        ['10S 6H KD', 'hit'],
        ['9S 7H KH', 'double'],
        ['10H 2H QS', 'hit'],
      ],
      [-1, -2, -1],
      [26, 26, 22],
      [],
    ],
  ];
  it.each(cases)('%s', (_name, dealer, hands, nets, totals, winners) => {
    const finished = finishRace(race(dealer, ...hands));
    expect(finished.results.map(({ net }) => net)).toEqual(nets);
    expect(finished.results.map(({ total }) => total)).toEqual(totals);
    expect(finished.winners).toEqual(winners);
  });

  const broken: [string, (r: Race) => void][] = [
    ['two seats', (r) => r.seats.pop()],
    ['four seats', (r) => r.seats.push(r.seats[0])],
    ['a short lane', (r) => r.seats[1].lane.pop()],
    ['a short dealer', (r) => r.dealer.pop()],
    ['a card shared by two seats', (r) => (r.seats[1].lane[10] = r.seats[0].lane[10])],
    ['a card shared with the dealer', (r) => (r.seats[2].lane[10] = r.dealer[10])],
    ['an unknown card', (r) => (r.dealer[10] = '1S')],
    ['an unknown move', (r) => (r.seats[0].moves = ['split' as Move, 'stand'])],
    ['no moves', (r) => (r.seats[0].moves = [])],
    ['an unfinished hand', (r) => (r.seats[0].moves = ['hit'])],
    ['a late double', (r) => (r.seats[0].moves = ['hit', 'double'])],
    ['a move after standing', (r) => (r.seats[0].moves = ['stand', 'hit'])],
    ['a move after doubling', (r) => (r.seats[0].moves = ['double', 'stand'])],
    ['a move after busting', (r) => (r.seats[1].moves = ['hit', 'stand'])],
  ];
  it.each(broken)('rejects %s', (_name, spoil) => {
    const r = race('10D 8C', ['2S 3H 4D', 'stand'], ['10S 6H KD', 'stand'], ['10H 7H', 'stand']);
    expect(() => finishRace(r)).not.toThrow();
    spoil(r);
    expect(() => finishRace(r)).toThrow(RangeError);
  });

  it('rejects naturals', () => {
    expect(() => finishRace(race('10D 8C', ['AS KH'], ['10S 9H', 'stand'], ['10H 7H', 'stand']))).toThrow(RangeError);
    expect(() => finishRace(race('AD KC', ['10S 8H'], ['JS 9H'], ['10H 7H']))).toThrow(RangeError);
  });
});

describe('raceDelta', () => {
  it.each([10, 20, 50])('settles a stake of %i', (stake) => {
    expect(raceDelta([1], 1, stake)).toBe(2 * stake);
    expect(raceDelta([1], 0, stake)).toBe(-stake);
    expect(raceDelta([0, 2], 2, stake)).toBe(0);
    expect(raceDelta([0, 1, 2], 1, stake)).toBe(0);
    expect(raceDelta([0, 2], 1, stake)).toBe(-stake);
    expect(raceDelta([], 0, stake)).toBe(0);
  });

  it('rejects unknown picks and stakes', () => {
    for (const pick of [-1, 3, 0.5, NaN]) expect(() => raceDelta([0], pick, 10)).toThrow(RangeError);
    for (const stake of [0, -10, 15, 100, NaN]) expect(() => raceDelta([0], 0, stake)).toThrow(RangeError);
  });
});

it.each([2, 3, 4, 5, 6])('prices a solo winner in a %i-seat field', (count) => {
  const pick = count - 1;
  expect(raceDelta([pick], pick, 20, count)).toBe(pick * 20);
  expect(raceDelta([0], pick, 20, count)).toBe(-20);
  expect(raceDelta([pick, 0], pick, 20, count)).toBe(0);
  expect(raceDelta([], pick, 20, count)).toBe(0);
  expect(() => raceDelta([0], count, 20, count)).toThrow(RangeError);
});
it('rejects unsupported table sizes', () => {
  for (const n of [1, 2.5, 7, NaN]) expect(() => raceDelta([], 0, 10, n)).toThrow(RangeError);
});
