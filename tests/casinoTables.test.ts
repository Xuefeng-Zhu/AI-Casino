import { it, expect } from 'vitest';
import { net, advance, deal, locals, fresh } from '../src/holdemRun';
import { legal } from '../src/holdemGame';
import { createPurse } from '../src/parlor';
const models = ['Seat A', 'Seat B', 'Seat C'];
function bank() {
  let saved: string | null = null;
  const disk = {
    getItem: () => saved,
    setItem: (_: string, v: string) => {
      saved = v;
    },
  };
  return () => createPurse(() => disk);
}
it('charges only once even after navigating away', () => {
  const purse = bank();
  for (const [pick, delta] of [
    [0, 40],
    [1, -20],
    [2, -20],
  ]) {
    const id = 'vote' + pick;
    expect(purse().settlePoker(id, models, [30, -10, -20], 20, pick)?.delta).toBe(delta);
    purse().settlePoker(id, models, [30, -10, -20], 20, pick);
  }
  expect(purse().settlePoker('shared', models, [15, 15, -30], 20, 0)?.delta).toBe(0);
  expect(purse().get().chips).toBe(1000);
  expect(purse().get().history.length).toBe(4);
  expect(purse().settlePoker('hand', locals, [-40, -10, 50, 0], 200)?.delta).toBe(-40);
  expect(purse().get().chips).toBe(960);
  expect(() => purse().settlePoker('bad', locals, [20, 0, 0, 0], 200)).toThrow();
});
it('preserves the original seats for heads-up picks and pays even money only once', () => {
  const purse = bank();
  const table = { kind: 'holdem', stacks: [0, 380, 220] } as const;
  const settle = (key: string, pick: number, profit = [0, -30, 30]) =>
    purse().settlePoker(key, models, profit, 20, pick, table);
  expect(settle('win', 2)?.delta).toBe(20);
  expect(settle('win', 2)?.delta).toBe(20);
  expect(purse().get().chips).toBe(1020);
  expect(settle('lose', 1)?.delta).toBe(-20);
  expect(settle('tie', 2, [0, 0, 0])?.hand.right.en).toBe('Top · Seat B + Seat C');
  expect(purse().get().chips).toBe(1000);
  expect(() => settle('out', 0)).toThrow();
  expect(() => settle('invalid', 1, [10, -20, 10])).toThrow();
  expect(() => settle('negative', 2, [0, -390, 390])).toThrow();
  expect(
    purse().settlePoker('short', locals, [-3, 0, 3, 0], 3, undefined, { kind: 'holdem', stacks: [3, 0, 797, 0] })
      ?.delta,
  ).toBe(-3);
  expect(
    purse().settlePoker('big', locals, [300, 0, -300, 0], 500, undefined, { kind: 'holdem', stacks: [500, 0, 300, 0] })
      ?.delta,
  ).toBe(300);
});
it('plays through a short stack, a normal stack and rotating blinds', () => {
  let r = fresh();
  for (const chips of [200, 10, 37, 138, 700, 12]) {
    r = deal(r, chips);
    while (r.game!.actor !== -1 && r.notes.length < 100) {
      const { moves } = legal(r.game!);
      r = advance(r, r.game!.actor === 0 ? (moves.includes('check') ? 'check' : 'call') : undefined);
    }
    expect(r.game!.street).toBe('done');
    expect(r.notes.length).toBe(r.game!.log.length - 2);
    expect(net(r.game!).reduce((a, b) => a + b)).toBe(0);
    r = fresh(r);
  }
});
