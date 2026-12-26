import { it, expect } from 'vitest';
import { replay, total, net, advance, deal, locals, models, fresh } from '../src/holdemRun';
import { legal } from '../src/holdemGame';
import { createPurse } from '../src/parlor';
import raw from '../src/races.json';
import { finishRace, type Race } from '../src/raceRules';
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
it('keeps the recorded action order and public comments paired', () => {
  let actions = 0;
  expect(total).toBe(9);
  for (let i = 0; i < total; i++) {
    const { steps, frames, result } = replay(i);
    expect(result.street).toBe('done');
    expect(net(result).reduce((a, b) => a + b)).toBe(0);
    expect(result.log.slice(2).map((e) => e.seat)).toEqual(frames.slice(0, -1).map((f) => f.actor));
    for (const s of steps) {
      expect(s.en && s.zh).toBeTruthy();
      actions++;
    }
  }
  expect(actions).toBe(51);
});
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
it('replays all 18 Blackjack races and restores a locked pick', () => {
  const races = raw as Race[];
  expect(races).toHaveLength(18);
  expect(races.map(finishRace).filter((r) => r.winners.length === 1)).toHaveLength(15);
  expect(races.flatMap((r) => r.seats.flatMap((s) => s.moves))).toHaveLength(75);
  const purse = bank();
  const a = purse().settleRace('locked', races[0], 2, 20);
  expect(purse().settleRace('locked', races[0], 0, 10)).toEqual(a);
  expect(purse().get().chips).toBe(1000 + a!.delta);
});
