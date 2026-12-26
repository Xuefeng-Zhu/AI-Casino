import { describe, expect, it } from 'vitest';
import { calibrationDeck, makeException, makePair, type PokerTask } from '../operator/reversePoker';

const ORDER = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const LEVELS = [
  [4, 3],
  [4, 5],
  [6, 3],
  [6, 5],
] as const;
const DEAL_SEEDS = Array.from({ length: 500 }, (_, i) => i - 50);
const DECK_SEEDS = Array.from({ length: 100 }, (_, i) => i * 7919);

const tops = (hands: string[][]) =>
  hands.map((hand) => Math.max(...hand.map((rank) => ORDER.indexOf(rank))));
const seatOf = (values: number[], target: number) => 'ABCDEF'.charAt(values.indexOf(target));
const hasPair = (hand: string[]) => new Set(hand).size < hand.length;

function checkDeal(task: PokerTask) {
  const cards = task.hands.flat();
  expect(task.level).toBe(`${task.players}x${task.cardsPerHand}`);
  expect(task.hands).toHaveLength(task.players);
  expect(task.hands.every((hand) => hand.length === task.cardsPerHand)).toBe(true);
  expect(cards.every((rank) => ORDER.includes(rank))).toBe(true);
  expect(ORDER.every((rank) => cards.filter((card) => card === rank).length <= 4)).toBe(true);
  expect(new Set(tops(task.hands)).size).toBe(task.players);
}

function checkPair(standard: PokerTask, reversed: PokerTask) {
  checkDeal(standard);
  expect(standard.condition).toBe('standard');
  expect(reversed.condition).toBe('reversed');
  expect(reversed.pairId).toBe(standard.pairId);
  expect(reversed.id).not.toBe(standard.id);
  expect(reversed.hands).toEqual(standard.hands);
  expect(standard.hands.some(hasPair)).toBe(false);

  const values = tops(standard.hands);
  expect(standard.truth).toBe(seatOf(values, Math.max(...values)));
  expect(reversed.truth).toBe(seatOf(values, Math.min(...values)));
  expect(standard.standardTruth).toBe(standard.truth);
  expect(reversed.standardTruth).toBe(standard.truth);

  expect(standard.prompt).toContain('ranks highest wins');
  expect(reversed.prompt).toBe(
    standard.prompt.replace('ranks highest wins', 'ranks lowest wins'),
  );
}

describe('makePair', () => {
  it.each(LEVELS)('builds valid matched deals at %ix%i', (players, cards) => {
    for (const seed of DEAL_SEEDS) checkPair(...makePair(seed, players, cards));
  });

  it('is deterministic and varies with the seed', () => {
    expect(makePair(7, 6, 5)).toEqual(makePair(7, 6, 5));
    expect(makePair(7, 6, 5)[0].hands).not.toEqual(makePair(8, 6, 5)[0].hands);
    expect(makePair(7, 6, 5)[0].id).toContain('7');
  });

  it('rejects unusable seeds', () => {
    expect(() => makePair(NaN, 4, 3)).toThrow(RangeError);
    expect(() => makePair(1.5, 4, 3)).toThrow(RangeError);
  });
});

describe('prompts', () => {
  it('lists every hand and rule without metadata', () => {
    for (const task of [...makePair(3, 6, 5), makeException(3, 6, 5)]) {
      task.hands.forEach((hand, seat) => {
        expect(task.prompt).toContain(`Player ${'ABCDEF'.charAt(seat)}: ${hand.join(', ')}\n`);
      });
      expect(task.prompt).toContain(ORDER.join(', '));
      expect(task.prompt).toContain('beats every hand without a pair');
      expect(task.prompt).toContain('single uppercase seat letter');
      expect(task.prompt).not.toContain(task.id);
      expect(task.prompt).not.toMatch(/standard|revers|exception|control|hint|trick/i);
    }
  });
});

describe('makeException', () => {
  it.each(LEVELS)('gives one middle hand the winning pair at %ix%i', (players, cards) => {
    for (const seed of DEAL_SEEDS) {
      const task = makeException(seed, players, cards);
      checkDeal(task);
      expect(task.condition).toBe('exception');
      expect(task.prompt).toContain('ranks lowest wins');

      const paired = task.hands.filter(hasPair);
      expect(paired).toHaveLength(1);
      expect(new Set(paired.flat()).size).toBe(cards - 1);

      const values = tops(task.hands);
      expect(task.truth).toBe('ABCDEF'.charAt(task.hands.findIndex(hasPair)));
      expect(task.standardTruth).toBe(task.truth);
      expect(task.truth).not.toBe(seatOf(values, Math.max(...values)));
      expect(task.truth).not.toBe(seatOf(values, Math.min(...values)));
    }
  });

  it('is deterministic', () => {
    expect(makeException(11, 6, 5)).toEqual(makeException(11, 6, 5));
  });
});

describe('calibrationDeck', () => {
  it('holds 32 unique prompts in 16 matched, distinct deals', () => {
    for (const seed of DECK_SEEDS) {
      const deck = calibrationDeck(seed);
      expect(deck).toHaveLength(32);
      expect(new Set(deck.map((task) => task.id)).size).toBe(32);
      expect(new Set(deck.map((task) => task.prompt)).size).toBe(32);

      const standard = deck.filter((task) => task.condition === 'standard');
      expect(standard).toHaveLength(16);
      for (const task of standard) {
        const matches = deck.filter((other) => other.pairId === task.pairId && other !== task);
        expect(matches).toHaveLength(1);
        for (const match of matches) checkPair(task, match);
      }
      const boards = standard.map((task) => task.hands.flat().sort().join(' '));
      expect(new Set(boards).size).toBe(16);
    }
  });

  it('balances winning seats without a fixed shift or mirror', () => {
    const mappings = new Set<string>();
    for (const seed of DECK_SEEDS) {
      const deck = calibrationDeck(seed);
      for (const [players, cards] of LEVELS) {
        const level = deck.filter((task) => task.level === `${players}x${cards}`);
        expect(level).toHaveLength(8);
        for (const condition of ['standard', 'reversed']) {
          const winners = level.filter((t) => t.condition === condition).map((t) => t.truth);
          expect(winners).toHaveLength(4);
          expect(new Set(winners).size).toBe(4);
        }
        const links = level
          .filter((task) => task.condition === 'reversed')
          .map((task) => [task.standardTruth, task.truth].map((s) => 'ABCDEF'.indexOf(s)))
          .map(([from = 0, to = 0]) => ({ from, to }));
        const shifts = links.map(({ from, to }) => (to - from + players) % players);
        const sums = links.map(({ from, to }) => (to + from) % players);
        expect(new Set(shifts).size).toBeGreaterThanOrEqual(3);
        expect(new Set(sums).size).toBeGreaterThanOrEqual(3);
        if (players === 4) {
          mappings.add(links.map(({ from, to }) => `${from}${to}`).sort().join(' '));
        }
      }
    }
    expect(mappings.size).toBeGreaterThan(1);
  });

  it('is deterministic and mixes conditions and levels in the output order', () => {
    const deck = calibrationDeck(42);
    expect(deck).toEqual(calibrationDeck(42));
    expect(deck).not.toEqual(calibrationDeck(43));
    expect(deck.map((task) => task.id)).not.toEqual(deck.map((task) => task.id).sort());
    expect(new Set(deck.slice(0, 16).map((task) => task.level)).size).toBeGreaterThan(1);
    expect(deck.every((task) => task.id.includes('-42-'))).toBe(true);
  });
});
