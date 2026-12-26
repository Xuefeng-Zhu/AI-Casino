import { describe, expect, it } from 'vitest';
import { createPurse, derbyBonus } from '../src/parlor';

const label = { en: 'Blind', zh: '盲选' };
const correct = { actual: 2, guess: 2 };
const wrong = { actual: 2, guess: 1 };

function wallet(chips = 1000) {
  let data = JSON.stringify({ chips, history: [] });
  const disk = {
    getItem: () => data,
    setItem: (_: string, value: string) => {
      data = value;
    },
  };
  const reload = () => createPurse(() => disk);
  return { purse: reload(), reload };
}

describe('Guess the Model', () => {
  it.each([
    { stake: 10, base: -10, net: -5, winner: 1 },
    { stake: 20, base: 0, net: 5, winner: null },
    { stake: 20, base: 26, net: 31, winner: 0 },
    { stake: 50, base: 400, net: 405, winner: 0 },
  ])('adds five once to a race net of $base without changing the race verdict', ({ stake, base, net, winner }) => {
    const { purse, reload } = wallet();
    const ticket = purse.settleArcade('blind', 'derby', stake, base, label, label, correct);
    expect(ticket).toMatchObject({ delta: net, hand: { winner }, derbyGuess: correct });
    expect(purse.settleArcade('blind', 'derby', stake, base, label, label, correct)).toEqual(ticket);
    const restored = reload();
    expect(restored.settleArcade('blind', 'derby', stake, base, label, label, wrong)).toEqual(ticket);
    expect(restored.get()).toEqual({ chips: 1000 + net, history: [ticket] });
  });

  it('leaves skipped and incorrect guesses free, and stores only actual attempts', () => {
    const { purse, reload } = wallet();
    const skipped = purse.settleArcade('skip', 'derby', 10, -10, label, label);
    expect(skipped).not.toHaveProperty('derbyGuess');
    const miss = purse.settleArcade('miss', 'derby', 10, -10, label, label, wrong);
    expect(miss).toMatchObject({ delta: -10, derbyGuess: wrong });
    expect(reload().get()).toEqual({ chips: 980, history: [miss, skipped] });
    expect(derbyBonus()).toBe(0);
    for (const actual of [0, 1, 2])
      for (const guess of [0, 1, 2]) expect(derbyBonus({ actual, guess })).toBe(actual === guess ? 5 : 0);
  });

  it('rejects invalid indices, invalid base payouts and attempts to claim bonuses in other games', () => {
    const { purse } = wallet();
    for (const bad of [-1, 3, 1.5, NaN, Infinity]) {
      for (const g of [
        { actual: bad, guess: 0 },
        { actual: 0, guess: bad },
      ])
        expect(() => purse.settleArcade('bad', 'derby', 10, 0, label, label, g)).toThrow();
    }
    for (const base of [-15, 1, 165])
      expect(() => purse.settleArcade('bad', 'derby', 20, base, label, label, correct)).toThrow();
    for (const mode of ['heist', 'heistRace', 'undercover'] as const)
      expect(() => purse.settleArcade('bad', mode, 10, -10, label, label, correct)).toThrow();
    expect(purse.get()).toEqual({ chips: 1000, history: [] });
  });

  it('never finances a stake from the bonus and validates the final balance', () => {
    const poor = wallet(5).purse;
    expect(poor.settleArcade('poor', 'derby', 10, -10, label, label, correct)).toBeNull();
    expect(poor.get()).toEqual({ chips: 5, history: [] });
    const rich = wallet(Number.MAX_SAFE_INTEGER).purse;
    expect(() => rich.settleArcade('rich', 'derby', 10, 0, label, label, correct)).toThrow();
    expect(rich.get().history).toHaveLength(0);
  });
});
