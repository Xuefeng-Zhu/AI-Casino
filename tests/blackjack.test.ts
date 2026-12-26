import { describe, expect, it } from 'vitest';
import { advise, done, newDeal, opponent, resolve, value, visible } from '../src/blackjack';
import type { Deal, Move } from '../src/blackjack';

const hand = (text: string) => text.split(' ');
const table = (lane: string, dealer: string): Deal => ({ id: 'test', lane: hand(lane), dealer: hand(dealer) });

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const deals = (count: number) => Array.from({ length: count }, (_, i) => newDeal(seeded(i + 1)));

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

describe('newDeal', () => {
  it('deals unique, valid cards from one deck', () => {
    for (const { lane, dealer } of deals(200)) {
      const all = [...lane, ...dealer];
      expect(all).toHaveLength(22);
      expect(new Set(all).size).toBe(22);
      expect(all.every((card) => /^(10|[2-9JQKA])[SHDC]$/.test(card))).toBe(true);
    }
  });

  it('repeats the cards for the same random source, under a new id', () => {
    const [a, b] = [newDeal(seeded(7)), newDeal(seeded(7))];
    expect([a.lane, a.dealer]).toEqual([b.lane, b.dealer]);
    expect(a.id).not.toBe(b.id);
  });

  it('has enough cards for the longest possible hand', () => {
    const deal = table('AS AH AD AC 2S 2H 2D 2C 3S 3H 3D', '10S 7H');
    const hits = Array<Move>(9).fill('hit');
    expect(done(deal, hits.slice(1))).toBe(false);
    expect(done(deal, hits)).toBe(true);
    expect(value(visible(deal, hits)).total).toBe(21);
    expect(newDeal().lane).toHaveLength(11);
  });
});

describe('value', () => {
  it.each([
    ['AS KH', 21, true, true],
    ['AS 5H 5D', 21, true, false],
    ['7S 7H 7D', 21, false, false],
    ['AS AH', 12, true, false],
    ['AS 6H', 17, true, false],
    ['AS 6H 10D', 17, false, false],
    ['10S 6H KD', 26, false, false],
  ])('%s', (cards, total, soft, natural) => {
    expect(value(hand(cards))).toEqual({ total, soft, natural });
  });
});

describe('playing a hand', () => {
  it('ends on stand, double, 21 and bust, but not before', () => {
    const deal = table('5S 6H 4D 6C KD', '9S 8H');
    expect(done(deal, [])).toBe(false);
    expect(done(deal, ['hit'])).toBe(false);
    expect(done(deal, ['stand'])).toBe(true);
    expect(done(deal, ['double'])).toBe(true);
    expect(done(deal, ['hit', 'hit'])).toBe(true);
    expect(done(table('10S 6H KD', '9S 8H'), ['hit'])).toBe(true);
  });

  it('ends at once when either side has a natural', () => {
    expect(done(table('AS KH', '9S 8H'), [])).toBe(true);
    expect(done(table('9S 8H', 'AS KH'), [])).toBe(true);
    expect(done(table('9S 8H', 'KH AS'), [])).toBe(true);
  });

  it('shows only drawn cards and ignores moves after the end', () => {
    const deal = table('5S 6H 4D 6C KD', '9S 8H');
    expect(visible(deal, [])).toEqual(['5S', '6H']);
    expect(visible(deal, ['hit'])).toEqual(['5S', '6H', '4D']);
    expect(visible(deal, ['double', 'hit'])).toEqual(['5S', '6H', '4D']);
    expect(visible(deal, ['stand', 'hit'])).toEqual(['5S', '6H']);
  });

  it('rejects a late double and an unfinished hand', () => {
    const deal = table('2S 3H 4D 5C', '9S 8H');
    expect(() => visible(deal, ['hit', 'double'])).toThrow(RangeError);
    expect(() => resolve(deal, ['hit'])).toThrow(RangeError);
  });
});

describe('resolve', () => {
  const cases: [string, string, string, Move[], number, number][] = [
    ['natural pays 3:2', 'AS KH', '9D 7C 5H', [], 1.5, 2],
    ['two naturals push', 'AS KH', 'AD QC', [], 0, 2],
    ['dealer natural costs one unit', '5S 6H KD', 'KS AC', ['double'], -1, 2],
    ['win', '10S 9H', '10D 8C', ['stand'], 1, 2],
    ['loss', '10S 7H', '10D 8C', ['stand'], -1, 2],
    ['push', '10S 8H', '10D 8C', ['stand'], 0, 2],
    ['doubled win', '5S 6H KD', '10D 8C', ['double'], 2, 2],
    ['doubled loss', '5S 6H 2D', '10D 8C', ['double'], -2, 2],
    ['doubled push', '5S 6H 7D', '10D 8C', ['double'], 0, 2],
    ['bust loses even if the dealer busts', '10S 6H KD', '10D 6C KC', ['hit'], -1, 3],
    ['doubled bust', '10S 6H KD', '10D 8C', ['double'], -2, 2],
    ['dealer bust', '10S 2H', '10D 6C KC 2D', ['stand'], 1, 3],
    ['dealer stands on soft 17', '10S 8H', 'AD 6C 4H', ['stand'], 1, 2],
    ['dealer replays a soft hand as hard', '10S 8H', 'AD 5C KH 3D 2C', ['stand'], -1, 4],
  ];
  it.each(cases)('%s', (_name, lane, dealer, moves, net, dealerCards) => {
    const result = resolve(table(lane, dealer), moves);
    expect(result.net).toBe(net);
    expect(result.dealer).toEqual(hand(dealer).slice(0, dealerCards));
  });

  it('gives different choices the same dealer and the same draw order', () => {
    const forks: Move[][] = [['stand'], ['hit', 'stand'], ['double']];
    for (const deal of deals(200)) {
      const results = forks.map((moves) => resolve(deal, moves));
      for (const { cards, dealer, net } of results) {
        expect(dealer).toEqual(results[0].dealer);
        expect(cards).toEqual(deal.lane.slice(0, cards.length));
        expect([-2, -1, 0, 1, 1.5, 2]).toContain(net);
      }
    }
  });
});

describe('advise', () => {
  const cases: [string, string, boolean, Move][] = [
    ['10S 6H', '10D', true, 'hit'],
    ['10S 6H', '6D', true, 'stand'],
    ['10S 2H', '3D', true, 'hit'],
    ['10S 2H', '4D', true, 'stand'],
    ['10S 7H', 'AD', true, 'stand'],
    ['5S 6H', '6D', true, 'double'],
    ['5S 6H', '6D', false, 'hit'],
    ['2S 3H 6C', '6D', true, 'hit'],
    ['4S 6H', '9D', true, 'double'],
    ['4S 6H', 'KD', true, 'hit'],
    ['4S 5H', '2D', true, 'hit'],
    ['4S 5H', '3D', true, 'double'],
    ['AS 6H', '3D', true, 'double'],
    ['AS 6H', '10D', true, 'hit'],
    ['AS 7H', '6D', true, 'double'],
    ['AS 7H', '6D', false, 'stand'],
    ['AS 7H', '8D', true, 'stand'],
    ['AS 7H', '9D', true, 'hit'],
    ['AS 8H', '6D', true, 'stand'],
    ['KS QH', '6D', true, 'stand'],
  ];
  it.each(cases)('%s against %s, double %s: %s', (cards, up, allowDouble, move) => {
    expect(advise(hand(cards), up, allowDouble).move).toBe(move);
  });

  it('matches published infinite-deck values', () => {
    expect(advise(hand('10S 6H'), '6D', false).ev.stand).toBeCloseTo(-0.1537, 3);
    const { ev } = advise(hand('10S 6H'), '10D', false);
    expect(ev.stand).toBeCloseTo(-0.5404, 3);
    expect(ev.hit).toBeCloseTo(-0.5398, 3);
  });

  it('values each move as the average of what can follow it', () => {
    for (const cards of ['10S 6H', '5S 6H', 'AS 7H', 'AS AH', '2S 3H', '10S 10H'].map(hand)) {
      for (const up of RANKS.map((rank) => `${rank}D`)) {
        const { move, ev } = advise(cards, up, true);
        const next = RANKS.map((rank) => advise([...cards, `${rank}C`], up, false).ev);
        const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
        expect(ev.hit).toBeCloseTo(mean(next.map((e) => Math.max(...Object.values(e)))), 10);
        expect(ev.double).toBeCloseTo(2 * mean(next.map((e) => e.stand!)), 10);
        expect(ev[move]).toBe(Math.max(...Object.values(ev)));
      }
    }
  });

  it('offers only standing once the hand is over', () => {
    expect(advise(hand('AS KH'), '9D', true)).toEqual({ move: 'stand', ev: { stand: 1.5 } });
    expect(Object.keys(advise(hand('7S 7H 7D'), '9D', true).ev)).toEqual(['stand']);
    expect(advise(hand('10S 6H KD'), '9D', true)).toEqual({ move: 'stand', ev: { stand: -1 } });
  });
});

describe('opponent', () => {
  it('always finishes with legal moves', () => {
    for (const deal of deals(300)) {
      const moves = opponent(deal, true);
      expect(done(deal, moves)).toBe(true);
      expect(moves.slice(1)).not.toContain('double');
      if (moves.length > 0) expect(done(deal, moves.slice(0, -1))).toBe(false);
      expect(opponent(deal, false)).not.toContain('double');
    }
  });

  it('plays the same whatever the hidden cards are', () => {
    for (const deal of deals(300)) {
      const moves = opponent(deal, true);
      const seen = visible(deal, moves).length;
      const [up, hole, ...rest] = deal.dealer;
      const changed: Deal = {
        ...deal,
        lane: [...deal.lane.slice(0, seen), ...deal.lane.slice(seen).reverse()],
        dealer: [up, ...rest, hole],
      };
      // A dealer natural ends the hand before any choice, so only compare hands that are played.
      if (done(deal, []) || done(changed, [])) continue;
      expect(opponent(changed, true)).toEqual(moves);
    }
  });

  it('beats always standing over many hands', () => {
    const many = deals(4000);
    const net = (play: (deal: Deal) => Move[]) => many.reduce((sum, deal) => sum + resolve(deal, play(deal)).net, 0);
    expect(net((deal) => opponent(deal, true))).toBeGreaterThan(net(() => ['stand']));
  });
});
