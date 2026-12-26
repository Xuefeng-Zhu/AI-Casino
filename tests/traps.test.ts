import { describe, expect, it } from 'vitest';
import { assess } from '../src/lab';
import { createPurse } from '../src/parlor';
import type { Ticket } from '../src/parlor';
import { dealTraps } from '../src/traps';
import type { TrapDeal } from '../src/traps';

const houses: [string, number, number][] = [['House A', 0, 16], ['House B', 0.99, 10]];

/** Fixes the three draws in order: house, pair, side. */
function rig(house: number, pair = Math.random(), side = Math.random()) {
  const draws = [house, pair, side];
  return () => draws.shift()!;
}

function newPurse() {
  const data = new Map<string, string>();
  return createPurse(() => ({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  }));
}

const every = (side: number): TrapDeal[] =>
  houses.flatMap(([, house, size]) =>
    Array.from({ length: size }, (_, i) => dealTraps([], rig(house, (i + 0.5) / size, side))),
  );
const pairOf = (deal: TrapDeal) => [...deal.hand.sampleIds].sort().join();
const challengesOf = (deal: TrapDeal) => deal.cards.map((c) => c.challenge.id);
const ticketFor = ({ hand }: TrapDeal): Ticket => ({ id: hand.key, hand, pick: 0, stake: 10, delta: 0, at: 0 });

describe('dealTraps', () => {
  it('reaches all 26 pairs, with one drop and no failed trials in each', () => {
    const deals = every(0);
    expect(new Set(deals.map(pairOf)).size).toBe(26);
    for (const { cards, model } of deals) {
      expect(cards.map((c) => c.sample.model)).toEqual([model, model]);
      expect(cards[0].challenge.id).not.toBe(cards[1].challenge.id);
      const outcomes = cards.map((c) => assess(c.sample).outcome);
      expect(outcomes).not.toContain('Inconclusive');
      expect(outcomes.filter((o) => o === 'Regression')).toHaveLength(1);
    }
  });

  it.each([[0, 0], [0.99, 1]])('side draw %d puts the trap at index %d', (side, winner) => {
    for (const { hand, cards } of every(side)) {
      expect(hand.winner).toBe(winner);
      expect(cards[winner].after).toBeLessThan(cards[winner].before);
      expect(cards[1 - winner].after).toBeGreaterThanOrEqual(cards[1 - winner].before);
      expect(hand.sampleIds).toEqual(cards.map((c) => c.sample.id));
      expect([hand.left, hand.right]).toEqual(cards.map((c) => c.short));
    }
  });

  it('splits houses evenly, whatever their number of pairs', () => {
    expect([0, 0.49, 0.5, 0.99].map((draw) => dealTraps([], rig(draw)).model)).toEqual([
      'House A', 'House A', 'House B', 'House B',
    ]);
  });

  it('scores each card from its stored replies', () => {
    const cards = every(0).flatMap((d) => d.cards);
    for (const { sample, challenge, before, after, hits, oldAnswers } of cards) {
      const [oldKey, newKey] = challenge.truth;
      expect(hits).toEqual(sample.modified.map((t) => t.answer === newKey));
      expect(hits).toHaveLength(5);
      expect(after).toBe(hits.filter(Boolean).length);
      expect(before).toBe(sample.original.filter((t) => t.answer === oldKey).length);
      expect(oldAnswers).toBe(sample.modified.filter((t) => t.answer === oldKey).length);
    }
    expect(cards.find((c) => c.sample.id === 'demo:color-swap:house-a')).toMatchObject({
      before: 5,
      after: 2,
      hits: [true, false, true, false, false],
      oldAnswers: 3,
    });
  });

  it.each(houses)('%s plays every pair before repeating one', (_, house, size) => {
    const history: Ticket[] = [];
    const seen: string[] = [];
    for (let i = 0; i < size * 2; i += 1) {
      const deal = dealTraps(history, rig(house));
      expect(pairOf(deal)).not.toBe(seen.at(-1));
      seen.push(pairOf(deal));
      history.unshift(ticketFor(deal));
    }
    expect(new Set(seen.slice(0, size)).size).toBe(size);
  });

  it.each(houses)('%s avoids the challenges just played', (_, house, size) => {
    for (let i = 0; i < size; i += 1) {
      const first = dealTraps([], rig(house, (i + 0.5) / size));
      const next = dealTraps([ticketFor(first)], rig(house));
      expect(challengesOf(next).filter((id) => challengesOf(first).includes(id))).toEqual([]);
    }
  });

  it('gives identical draws their own keys', () => {
    expect(new Set(Array.from({ length: 200 }, () => dealTraps([], () => 0).hand.key)).size).toBe(200);
  });

  it('writes every label in both languages', () => {
    for (const { hand, cards, model } of every(0.99)) {
      const { title, prompt, question, left, right, clue, verdict } = hand;
      for (const text of [title, prompt, question, left, right, clue, verdict]) {
        expect(text.en).not.toMatch(/\p{Script=Han}/u);
        expect(text.zh).toMatch(/\p{Script=Han}/u);
      }
      for (const lang of ['en', 'zh'] as const) {
        expect(title[lang]).toContain(model);
        for (const card of cards) {
          expect(title[lang]).toContain(card.challenge.title[lang]);
          expect(verdict[lang]).toContain(`${card.before}/5 → ${card.after}/5`);
        }
      }
    }
  });
});

describe('trap payouts', () => {
  it.each([[0, 50], [1, -50]] as const)('pick %d settles once for %d chips', (pick, delta) => {
    const purse = newPurse();
    const { hand } = dealTraps([], rig(0, 0, 0)); // the trap is on the left
    const ticket = purse.settle(hand, pick, 50);
    expect(ticket).toMatchObject({ id: hand.key, delta });
    expect(purse.settle(hand, pick === 0 ? 1 : 0, 100)).toEqual(ticket);
    expect(purse.get()).toEqual({ chips: 1000 + delta, history: [ticket] });
  });
});
