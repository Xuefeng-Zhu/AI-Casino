import { describe, expect, it } from 'vitest';
import data from '../src/neonHands.json';
import { done, resolve, type Move } from '../src/blackjack';
import { beginRound, checkSeats, nextSeat, preferences, rivalMoves } from '../src/blackjackSeats';
import { testDeals, prompt, parseMove } from '../operator/blackjackPilot';
import { exactOpening } from '../operator/blackjackExact';

describe('Neon blackjack', () => {
  it('starts with independent lanes from the same deck and the same dealer', () => {
    expect(preferences().same).toBe(false);
    for (const same of [false, true])
      for (let rival = -1; rival < data.models.length; rival++) {
        for (let hand = 0; hand < data.hands.length; hand++) {
          const r = beginRound({ same, rival, hand }, 20, 100);
          expect(checkSeats(structuredClone(r))).toBe(true);
          expect(r.deal.dealer).toEqual(r.other.dealer);
          if (same) expect(r.deal.lane).toEqual(r.other.lane);
          else expect(new Set([...r.deal.lane, ...r.other.lane, ...r.deal.dealer]).size).toBe(33);
          const moves = rivalMoves(r);
          expect(done(r.other, moves)).toBe(true);
          if (rival >= 0) expect(moves).toEqual(data.hands[hand].moves[rival]);
          const player = resolve(r.deal, ['stand']),
            bot = resolve(r.other, moves);
          if (player.dealer.length === bot.dealer.length) expect(player.dealer).toEqual(bot.dealer);
          else expect(!r.same && (player.net === 1.5 || bot.net === 1.5)).toBe(true);
        }
      }
  });
  it('keeps unique settlement IDs on replay and requires double coverage for recorded tables', () => {
    const p = { rival: 0, same: false, hand: data.hands.length - 1 };
    expect(nextSeat(p).hand).toBe(0);
    expect(beginRound(p, 10, 20).deal.id).not.toBe(beginRound(p, 10, 20).deal.id);
    expect(() => beginRound(p, 10, 15)).toThrow();
    expect(beginRound({ ...p, rival: -1 }, 10, 15).canDouble).toBe(false);
    const r = structuredClone(beginRound(p, 10, 30));
    r.other.lane[0] = r.deal.lane[0];
    expect(checkSeats(r)).toBe(false);
  });
  it('ships only legal, complete moves on the planned hands', () => {
    const planned = testDeals();
    expect(data.hands.length).toBe(32);
    for (const [i, h] of data.hands.entries()) {
      expect(h).toMatchObject(planned[i]);
      expect(h.moves.length).toBe(data.models.length);
      for (const moves of h.moves) {
        const played: Move[] = [];
        for (const m of moves) {
          expect(done(h, played)).toBe(false);
          expect(parseMove(m, 2 + played.length)).toBe(m);
          played.push(m as Move);
        }
        expect(done(h, played)).toBe(true);
      }
    }
  });
  it('exposes only visible cards and rejects malformed or illegal decisions', () => {
    const h = testDeals()[0];
    const text = prompt(h.lane.slice(0, 2), h.dealer[0]);
    expect(text).not.toContain(h.dealer[1]);
    expect(text).not.toContain(h.lane[2]);
    expect(parseMove('DOUBLE', 3)).toBeNull();
    expect(parseMove('HIT or STAND', 2)).toBeNull();
    expect(parseMove('HIT', 2)).toBe('hit');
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
