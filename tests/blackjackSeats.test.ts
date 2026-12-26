import { describe, expect, it } from 'vitest';
import { done, resolve } from '../src/blackjack';
import { beginRound, checkSeats, preferences, rivalMoves } from '../src/blackjackSeats';
import { exactOpening } from '../operator/blackjackExact';

describe('Local blackjack', () => {
  it('deals both modes from one deck and completes the EV seat locally', () => {
    expect(preferences().same).toBe(false);
    for (const same of [false, true]) {
      const r = beginRound(same, 20, 100);
      expect(checkSeats(structuredClone(r))).toBe(true);
      expect(r.deal.dealer).toEqual(r.other.dealer);
      if (same) expect(r.deal.lane).toEqual(r.other.lane);
      else expect(new Set([...r.deal.lane, ...r.other.lane, ...r.deal.dealer]).size).toBe(33);
      const moves = rivalMoves(r);
      expect(done(r.other, moves)).toBe(true);
      expect(resolve(r.other, moves).dealer[0]).toBe(r.deal.dealer[0]);
    }
  });
  it('rejects seats without model receipts, duplicate cards and unaffordable stakes', () => {
    const a = beginRound(false, 10, 15);
    expect(a.canDouble).toBe(false);
    expect(beginRound(false, 10, 15).deal.id).not.toBe(a.deal.id);
    expect(() => beginRound(true, 20, 19)).toThrow();
    const missing = { ...a, rival: 1 };
    expect(checkSeats(missing)).toBe(false);
    expect(() => rivalMoves(missing)).toThrow();
    a.other.lane[0] = a.deal.lane[0];
    expect(checkSeats(a)).toBe(false);
  });
  it('handles close single-deck decisions and the dealer peek', () => {
    const e = exactOpening(['5S', '3C'], '6S');
    expect(e.ev.double).toBeCloseTo(0.1899, 4);
    expect(e.ev.hit).toBeCloseTo(0.1637, 4);
    expect(exactOpening(['AD', '7D'], 'AH').move).toBe('stand');
    const soft19 = exactOpening(['AH', '8D'], '6S');
    expect(soft19.ev.double - soft19.ev.stand).toBeCloseTo(0.000272, 6);
  });
});
