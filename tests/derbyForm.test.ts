import { describe, expect, it } from 'vitest';
import { form, derbyDelta, legPoints, type RaceQuestion } from '../src/derbyForm';
import { createPurse } from '../src/parlor';

function row(type: number, difficulty: number, times: number[]): RaceQuestion {
  return {
    type,
    difficulty,
    answer: 1,
    runs: times.map((ms) => ({ answer: ms === 0 ? null : ms < 0 ? 2 : 1, ms: Math.abs(ms) })),
  };
}
const fast = row(0, 1, [100, 200, 300]);
const hard = row(0, 3, [500, 150, -80]);
const other = row(1, 1, [0, -10, 50]);

describe('Derby form', () => {
  it('scores only correct answers and shares ranks for equal times', () => {
    expect(legPoints(fast)).toEqual([5, 4, 3]);
    expect(legPoints(other)).toEqual([0, 0, 5]);
    expect(legPoints(row(0, 1, [100, 100, 200]))).toEqual([5, 5, 3]);
    expect(legPoints(row(0, 1, [0, -4, -3]))).toEqual([0, 0, 0]);
  });

  it('summarizes each matching question once, with category breakdowns and chronological ranks', () => {
    const stats = form([other, fast, hard, fast, fast, hard, fast], [fast, fast]);
    expect(stats[0]).toMatchObject({ n: 6, correct: 6, wins: 4, ms: 100, recent: [2, 1, 1, 2, 1] });
    expect(stats[2]).toMatchObject({ n: 6, correct: 4, wins: 0, ms: 300, recent: [0, 3, 3, 0, 3] });
    expect(stats[2].categories).toEqual([
      { type: 0, n: 6, correct: 4, wins: 0, ms: 300, avgPoints: 2 },
      { type: 1, n: 1, correct: 1, wins: 1, ms: 50, avgPoints: 5 },
    ]);
    expect(form([fast, hard], [hard])[0].ms).toBe(300);
    expect(form([other], [other])[0].ms).toBe(0);
  });

  it('never reads held-out questions or outcomes when pricing, and favors matched difficulty', () => {
    const history = [fast, hard, other];
    const hidden = {
      type: 0,
      difficulty: 1,
      get runs(): never {
        throw Error('spoiler');
      },
    };
    const prices = form(history, [hidden]);
    expect(prices).toEqual(form(history, [fast]));
    const mixed = [...history.map((q) => ({ ...q, pool: 'history' })), { ...hard, pool: 'race' }];
    expect(form(mixed, [fast])).toEqual(prices);
    expect(prices[0].odds).toBeLessThan(prices[1].odds);
    const reverse = form(history, [hard]);
    expect(reverse[0].odds).toBeGreaterThan(reverse[1].odds);
    expect(form(history, [other])[2].odds).toBeLessThan(prices[2].odds);
  });

  it('prices joint finishes across legs and refunds only tied winners', () => {
    const second = row(1, 1, [200, 100, 300]);
    // Always tied at 9, 9, 6. Smoothing adds one solo win per model.
    expect(form([fast, second], [fast, second]).map((s) => s.odds)).toEqual([3, 3, 4]);
    expect(form([], [fast]).map((s) => s.odds)).toEqual([3, 3, 3]);
    expect(form(Array(40).fill(fast), [fast]).map((s) => s.odds)).toEqual([1.1, 9, 9]);
  });
});

describe('Derby settlement', () => {
  it('returns net whole chips for decimal odds and retains refund rules', () => {
    expect(derbyDelta([1], 1, 20, 2.3)).toBe(26);
    expect(derbyDelta([1], 1, 10, 1.1)).toBe(1);
    expect(derbyDelta([0], 0, 50, 9)).toBe(400);
    expect(derbyDelta([0, 1], 2, 10, 1.9)).toBe(-10);
    expect(derbyDelta([0, 1], 1, 10, 1.9)).toBe(0);
    expect(derbyDelta([], 1, 10, 1.9)).toBe(0);
    for (const odds of [0, 1, 1.01, 9.1, NaN, Infinity]) expect(() => derbyDelta([1], 1, 10, odds)).toThrow();
    expect(() => derbyDelta([4], 1, 10, 1.9)).toThrow();
    expect(() => derbyDelta([0, 0], 1, 10, 1.9)).toThrow();
    expect(() => derbyDelta([0], 3, 10, 1.9)).toThrow();
    expect(() => derbyDelta([0], 1, 11, 1.9)).toThrow();
  });

  it('pays a locked price once, restricts steps and leaves other purses unchanged', () => {
    let data = '';
    const disk = {
      getItem: () => data,
      setItem: (_: string, value: string) => {
        data = value;
      },
    };
    const p = createPurse(() => disk);
    const t = { en: 'Pick', zh: '选择' };
    const ticket = p.settleArcade('win', 'derby', 20, 26, t, t);
    expect(p.settleArcade('win', 'derby', 20, -20, t, t)).toEqual(ticket);
    expect(createPurse(() => disk).get().chips).toBe(1026);
    for (const delta of [-21, -1, 1, 1.5, 161, 162, NaN])
      expect(() => p.settleArcade('bad', 'derby', 20, delta, t, t)).toThrow();
    expect(() => p.settleArcade('bad', 'heistRace', 20, 26, t, t)).toThrow();
    expect(() => p.settleArcade('bad', 'undercover', 20, 26, t, t)).toThrow();
    expect(p.get().chips).toBe(1026);
  });
});

it('uses field size for smoothing, distinguishes fifth from sixth and keeps tied winners whole', () => {
  const six = row(0, 1, [600, 500, 400, 300, 200, 100]);
  expect(legPoints(six)).toEqual([1, 1, 2, 3, 4, 5]);
  expect(form([fast], [fast], 6).map((v) => v.odds)).toEqual([6, 6, 6, 6, 6, 6]);
  const history = form([six, fast], [fast], 6);
  expect(history.map((v) => v.recent)).toEqual([[6], [5], [4], [3], [2], [1]]);
  expect(history[5].odds).toBeLessThan(history[0].odds);
  expect(derbyDelta([5], 5, 10, 6, 6)).toBe(50);
  expect(derbyDelta([4, 5], 5, 10, 6, 6)).toBe(0);
  expect(derbyDelta([4, 5], 3, 10, 6, 6)).toBe(-10);
  expect(() => derbyDelta([5], 0, 10, 6, 5)).toThrow();
});
