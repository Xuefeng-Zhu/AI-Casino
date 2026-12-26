import { describe, expect, it } from 'vitest';
import { demos } from '../src/lab';
import { createPurse, deal } from '../src/parlor';

const KEY = 'ai-casino:parlor';

function memory(saved?: object) {
  const data = new Map<string, string>(saved ? [[KEY, JSON.stringify(saved)]] : []);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const challengeOf = (id: string) => demos.find((s) => s.id === id)!.challengeId;

describe('settleDuel', () => {
  it.each([
    [-2, -40], [-1, -20], [0, 0], [1, 20], [1.5, 30], [2, 40],
  ])('moves chips by the player net of %d units', (net, delta) => {
    const disk = memory();
    const purse = createPurse(() => disk);
    expect(purse.settleDuel('d1', 20, net, 1)).toMatchObject({ id: 'd1', stake: 20, delta });
    expect(purse.get().chips).toBe(1000 + delta);
  });

  it.each([
    [1, -1, 0], [-1, -2, 0], [1.5, 2, 1], [-1, 0, 1], [1, 1, null], [-1, -1, null],
  ])('compares nets %d and %d', (player, ai, winner) => {
    const disk = memory();
    expect(createPurse(() => disk).settleDuel('d1', 10, player, ai).hand.winner).toBe(winner);
  });

  it('records both seats in the history', () => {
    const disk = memory();
    const { hand } = createPurse(() => disk).settleDuel('d1', 50, 1.5, -2);
    expect(hand).toMatchObject({ mode: 'blackjack', key: 'd1', sampleIds: [] });
    expect([hand.left.en, hand.right.en]).toEqual(['You +75', 'AI −100']);
    expect([hand.left.zh, hand.right.zh]).toEqual(['你 +75', 'AI −100']);
  });

  it('settles each deal once, across tabs and reloads', () => {
    const disk = memory();
    const [one, two] = [createPurse(() => disk), createPurse(() => disk)];
    const ticket = one.settleDuel('d1', 20, 2, 1);
    expect(one.settleDuel('d1', 50, -2, 1)).toEqual(ticket);
    expect(two.settleDuel('d1', 50, -2, 1)).toEqual(ticket);
    expect(createPurse(() => disk).get()).toEqual({ chips: 1040, history: [ticket] });
  });

  it('stops losses at zero', () => {
    const disk = memory({ chips: 30, history: [] });
    const purse = createPurse(() => disk);
    const ticket = purse.settleDuel('d1', 20, -2, -2);
    expect(ticket).toMatchObject({ delta: -30, hand: { winner: null } });
    expect([ticket.hand.left.en, ticket.hand.right.en]).toEqual(['You −30', 'AI −40']);
    expect(purse.get().chips).toBe(0);
  });

  it('rejects invalid stakes and nets', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    for (const stake of [0, -10, 15, 2.5, NaN]) {
      expect(() => purse.settleDuel('d1', stake, 1, 1)).toThrow(RangeError);
    }
    for (const net of [3, 0.5, NaN]) {
      expect(() => purse.settleDuel('d1', 10, net, 1)).toThrow(RangeError);
      expect(() => purse.settleDuel('d1', 10, 1, net)).toThrow(RangeError);
    }
    expect(purse.get()).toEqual({ chips: 1000, history: [] });
  });
});

describe('prediction games alongside duels', () => {
  it('still avoids the last challenge after a duel', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    const first = deal('showdown', [], () => 0);
    purse.settle(first, 0, 10);
    purse.settleDuel('d1', 10, 1, 0);
    const next = deal('blind', purse.get().history, () => 0);
    expect(challengeOf(next.sampleIds[0])).not.toBe(challengeOf(first.sampleIds[0]));
  });

  it('keeps saved prediction tickets and drops unknown modes', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    const ticket = purse.settle(deal('trap', []), 0, 10);
    const duel = purse.settleDuel('d1', 10, 1, 0);
    const odd = { ...ticket, id: 'odd', hand: { ...ticket.hand, mode: 'poker' } };
    disk.data.set(KEY, JSON.stringify({ chips: 1000, history: [odd, duel, ticket] }));
    expect(createPurse(() => disk).get().history).toEqual([duel, ticket]);
  });
});
