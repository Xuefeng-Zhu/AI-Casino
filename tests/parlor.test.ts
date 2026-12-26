import { describe, expect, it } from 'vitest';
import { assess, demos } from '../src/lab';
import { cards, createPurse, deal, payout } from '../src/parlor';
import type { Hand, Mode } from '../src/parlor';

const KEY = 'ai-casino:parlor';
const sizes: [Mode, number][] = [['trap', 15], ['showdown', 7], ['blind', 7]];

function memory(saved?: object) {
  const data = new Map<string, string>(saved ? [[KEY, JSON.stringify(saved)]] : []);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const scores = (hand: Hand) => hand.sampleIds.map((id) => assess(demos.find((s) => s.id === id)!));
const cardOf = (hand: Hand) => [...hand.sampleIds].sort().join();
const challengeOf = (hand: Hand) => demos.find((s) => s.id === hand.sampleIds[0])!.challengeId;
const winning = (hand: Hand) => hand.winner ?? 0;
const losing = (hand: Hand) => (hand.winner === 0 ? 1 : 0);

function dealDecided(): Hand {
  return deal('trap', []); // trap hands never tie
}

describe('deal', () => {
  it.each(sizes)('%s has %i cards and none are inconclusive', (mode, size) => {
    const deck = cards(mode);
    expect(deck).toHaveLength(size);
    expect(deck.flat().some((s) => assess(s).outcome === 'Inconclusive')).toBe(false);
  });

  it.each(sizes)('%s plays all %i cards before repeating, beyond the history limit', (mode, size) => {
    const disk = memory();
    const purse = createPurse(() => disk);
    let last = '';
    for (let round = 0; round < Math.ceil(70 / size); round += 1) {
      const seen = new Set<string>();
      for (let i = 0; i < size; i += 1) {
        const hand = deal(mode, purse.get().history);
        expect(cardOf(hand)).not.toBe(last);
        last = cardOf(hand);
        seen.add(last);
        purse.settle(hand, winning(hand), 10);
      }
      expect(seen.size).toBe(size);
    }
  });

  it('keeps each mode on its own deck', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    const hand = deal('showdown', [], () => 0);
    purse.settle(hand, winning(hand), 10);
    const cycle = cards('blind').map(() => {
      const next = deal('blind', purse.get().history, () => 0);
      purse.settle(next, winning(next), 10);
      return challengeOf(next);
    });
    expect(cycle[0]).not.toBe(challengeOf(hand));
    expect(cycle).toContain(challengeOf(hand));
    expect(new Set(cycle).size).toBe(cycle.length);
  });

  it('does not repeat a challenge back to back when switching modes or houses', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    // Always drawing 0 takes the first card allowed, the worst case for repeats.
    // Stops before any deck is down to its last card, where a repeat can be forced.
    const order: Mode[] = ['showdown', 'blind', 'trap', 'trap'];
    let last = '';
    for (const mode of [...order, ...order, ...order]) {
      const hand = deal(mode, purse.get().history, () => 0);
      expect(challengeOf(hand)).not.toBe(last);
      last = challengeOf(hand);
      purse.settle(hand, winning(hand), 10);
    }
  });

  it('gives every deal its own key', () => {
    expect(new Set(Array.from({ length: 200 }, () => deal('trap', []).key)).size).toBe(200);
  });

  it('matches trap winners and text to the samples', () => {
    cards('trap').forEach(([sample], i, deck) => {
      const hand = deal('trap', [], () => i / deck.length + 1e-9);
      const { before, after } = assess(sample);
      expect(hand.sampleIds).toEqual([sample.id]);
      expect(hand.winner).toBe(after < before ? 0 : 1);
      expect(hand.question.en).toBe(`Will ${sample.model} slip?`);
      expect(hand.clue.en).toBe(`${sample.model} • Before ${before}/5`);
      expect(hand.verdict.en).toContain(`from ${before}/5 to ${after}/5`);
      expect(hand.verdict.zh).toContain(`从 ${before}/5 变为 ${after}/5`);
    });
  });

  it('scores duels on the changed prompt, including the tie', () => {
    const winners = cards('showdown').map((_, i, deck) => {
      const hand = deal('showdown', [], () => i / deck.length + 1e-9);
      const [a, b] = scores(hand);
      expect(hand.winner).toBe(a.after === b.after ? null : a.after > b.after ? 0 : 1);
      expect([hand.left.en, hand.right.en]).toEqual(['House A', 'House B']);
      expect(hand.clue.en).toBe(`Before • ${a.before}/5 vs ${b.before}/5`);
      return hand.winner;
    });
    expect(new Set(winners)).toEqual(new Set([0, 1, null]));
  });

  it('masks and shuffles blind hands, then reveals them in the verdict', () => {
    const flipped = deal('blind', [], () => 0);
    const straight = deal('blind', [], () => 0.99);
    expect(flipped.sampleIds[0]).toContain('house-b');
    expect(straight.sampleIds[0]).toContain('house-a');
    for (const hand of [flipped, straight]) {
      const { title, prompt, question, left, right, clue } = hand;
      expect(JSON.stringify([title, prompt, question, left, right, clue])).not.toContain('House');
      const [a, b] = scores(hand);
      expect(hand.winner).toBe(a.after === b.after ? null : a.after > b.after ? 0 : 1);
      const names = hand.sampleIds.map((id) => demos.find((s) => s.id === id)!.model);
      expect(hand.verdict.en).toContain(`Bot A was ${names[0]}: ${a.after}/5`);
      expect(hand.verdict.zh).toContain(`机器人 B 是 ${names[1]}：${b.after}/5`);
    }
  });
});

describe('purse', () => {
  it('pays wins, takes losses and refunds ties', () => {
    expect([payout(0, 0, 25), payout(0, 1, 25), payout(null, 1, 25)]).toEqual([25, -25, 0]);
  });

  it('settles a hand once and persists it', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    const hand = dealDecided();
    const ticket = purse.settle(hand, winning(hand), 50);
    expect(ticket).toMatchObject({ id: hand.key, stake: 50, delta: 50 });
    expect(purse.settle(hand, losing(hand), 25)).toEqual(ticket);
    expect(purse.get()).toEqual({ chips: 1050, history: [ticket] });
    expect(createPurse(() => disk).get()).toEqual({ chips: 1050, history: [ticket] });
    expect([...disk.data.keys()]).toEqual([KEY]);
  });

  it('builds on bets made in another tab', () => {
    const disk = memory();
    const [one, two] = [createPurse(() => disk), createPurse(() => disk)];
    const [first, second] = [dealDecided(), dealDecided()];
    const ticket = one.settle(first, winning(first), 50);
    two.settle(second, losing(second), 10);
    expect(two.get().chips).toBe(1040);
    expect(two.settle(first, losing(first), 50)).toEqual(ticket);
    expect(two.get().history.map((t) => t.id)).toEqual([second.key, first.key]);
  });

  it('keeps the latest 50 tickets, newest first', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    const keys = Array.from({ length: 55 }, () => {
      const hand = dealDecided();
      purse.settle(hand, winning(hand), 10);
      return hand.key;
    });
    expect(purse.get().history.map((t) => t.id)).toEqual(keys.reverse().slice(0, 50));
  });

  it('never goes below zero, and refills only when broke', () => {
    const disk = memory({ chips: 15, history: [] });
    const purse = createPurse(() => disk);
    purse.refill();
    expect(purse.get().chips).toBe(15);
    const hand = dealDecided();
    expect(purse.settle(hand, losing(hand), 50)).toMatchObject({ stake: 15, delta: -15 });
    expect(purse.get().chips).toBe(0);
    purse.refill();
    expect(purse.get()).toMatchObject({ chips: 1000, history: [{ id: hand.key }] });
  });

  it('rejects invalid stakes', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    for (const stake of [0, -10, 2.5, NaN]) {
      expect(() => purse.settle(dealDecided(), 0, stake)).toThrow(RangeError);
    }
    expect(purse.get().chips).toBe(1000);
  });

  it('ignores damaged saves', () => {
    const disk = memory({ chips: -5, history: [null, { id: 'x' }] });
    expect(createPurse(() => disk).get()).toEqual({ chips: 1000, history: [] });
    disk.data.set(KEY, '{oops');
    expect(createPurse(() => disk).get()).toEqual({ chips: 1000, history: [] });
  });

  it('falls back to memory when storage is blocked or read-only', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    const readOnly = { getItem: () => null, setItem: blocked };
    for (const getDisk of [blocked, () => readOnly]) {
      const purse = createPurse(getDisk);
      const hand = dealDecided();
      const ticket = purse.settle(hand, losing(hand), 25);
      expect(purse.settle(hand, winning(hand), 25)).toEqual(ticket);
      expect(purse.get()).toEqual({ chips: 975, history: [ticket] });
    }
  });
});
