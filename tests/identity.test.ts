import { describe, expect, it } from 'vitest';
import { assign, roles, validAssignment } from '../src/identityRules';
import { createPurse } from '../src/parlor';

describe('table identities', () => {
  it('deals a complete set of seats, aliases and colors for each roster size', () => {
    for (let count = 1; count <= roles.length; count++) {
      const indices = Array.from({ length: count }, (_, i) => i);
      for (const blind of [true, false]) {
        const hand = assign(count, blind, false, () => 0);
        expect(validAssignment(hand, count)).toBe(true);
        expect(hand.blind).toBe(blind);
        expect(hand).not.toHaveProperty('guess');
        for (const field of [hand.order, hand.colors]) {
          expect([...field].sort()).toEqual(indices);
          if (count > 1) expect(field).not.toEqual(indices);
        }
        expect(new Set(hand.roles).size).toBe(count);
        expect(hand.roles.every((i) => !!roles[i])).toBe(true);
      }
    }
    expect(assign(3).blind).toBe(true);
    expect(() => assign(0)).toThrow(RangeError);
    expect(() => assign(roles.length + 1)).toThrow(RangeError);
  });

  it('allows every starting seat without changing the clockwise order of a replay', () => {
    for (let first = 0; first < 4; first++) {
      const hand = assign(4, true, true, () => first / 4);
      expect(hand.order).toEqual([0, 1, 2, 3].map((i) => (first + i) % 4));
    }
  });

  it('keeps legacy seat assignments and rejects broken permutations', () => {
    const hand = { ...assign(3), guess: 0, forSeat: 2 };
    expect(validAssignment(hand, 3)).toBe(true);
    expect(validAssignment(hand, 4)).toBe(false);
    for (const change of [
      { order: [1, 0, 1] },
      { roles: [1, 0, roles.length] },
      { order: [0, 1] },
      { colors: [1, 2, -1] },
      { roles: [0, 1, 0] },
    ])
      expect(validAssignment({ ...hand, ...change }, 3)).toBe(false);
  });
});
const label = { en: 'Fox', zh: '灵狐' };
function wallet(chips = 1000) {
  let saved = JSON.stringify({ chips, history: [] });
  return () =>
    createPurse(() => ({
      getItem: () => saved,
      setItem: (_key, value) => {
        saved = value;
      },
    }));
}

describe('identity payouts', () => {
  it.each(['heist', 'heistRace', 'undercover'] as const)('keeps %s settlement independent of old guesses', (mode) => {
    const open = wallet();
    const first = open(),
      second = open();
    const stale = JSON.parse('{"actual":"Kimi","guess":"Kimi","local":false,"role":1}');
    expect(() => first.settleArcade('round', mode, 20, -20, label, label, stale)).toThrow();
    expect(first.get()).toEqual({ chips: 1000, history: [] });
    const ticket = first.settleArcade('round', mode, 20, -20, label, label);
    expect(ticket).toMatchObject({ delta: -20, hand: { winner: 1 } });
    expect(ticket).not.toHaveProperty('identity');
    expect(ticket).not.toHaveProperty('derbyGuess');
    expect(second.settleArcade('round', mode, 20, -20, label, label)).toEqual(ticket);
    expect(open().get()).toEqual({ chips: 980, history: [ticket] });
  });
  it('preserves the balance and history of previously paid bets without paying them again', () => {
    const ticket = wallet()().settleArcade('old', 'heistRace', 20, -20, label, label)!;
    const paid = { ...ticket, delta: -15, identity: { actual: 'Kimi', guess: 'Kimi', local: false, role: 2 } };
    const stored = JSON.stringify({ chips: 985, history: [paid] });
    const purse = createPurse(() => ({
      getItem: () => stored,
      setItem: () => {
        throw Error('unexpected write');
      },
    }));
    expect(purse.settleArcade('old', 'heistRace', 20, -20, label, label)?.delta).toBe(-15);
    expect(purse.get()).toEqual({ chips: 985, history: [paid] });
  });
  it('keeps stake and overflow checks in place', () => {
    const poor = wallet(5)(),
      rich = wallet(Number.MAX_SAFE_INTEGER)();
    expect(poor.settleArcade('poor', 'heist', 10, -10, label, label)).toBeNull();
    expect(poor.get()).toEqual({ chips: 5, history: [] });
    expect(() => rich.settleArcade('rich', 'heistRace', 10, 20, label, label)).toThrow();
    expect(rich.get().history).toHaveLength(0);
  });
});
