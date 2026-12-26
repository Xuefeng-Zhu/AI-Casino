import { it, expect, describe } from 'vitest';
import { chase, chaseResult } from '../src/arcadeRules';
import { ask, valid, nextRound, speak, startSpy, word, vote, pairs } from '../src/undercover';
import { parseGame, gameFor } from '../src/games';
import { createPurse } from '../src/parlor';
describe('vault races', () => {
  it('honours the two modes', () => {
    expect(parseGame('heist/champ')).toEqual({ page: 'table', mode: 'heistRace' });
    expect(gameFor('heistRace')).toBe('heist');
  });
  it('finishes with an escape or times out, charging four turns per alarm', () => {
    const solo = new Set();
    for (let m = 0; m < 3; m++)
      for (let c = 0; c < 24; c++) {
        const paths = [0, 1, 2].map((i) => chase(m, c, i));
        const end = paths.map((p) => p[p.length - 1]);
        expect(end.every((r) => r.status !== 'live')).toBe(true);
        const time = end.map((r) => (r.status === 'won' ? r.turn + 4 * (2 - r.hp) : Infinity));
        const winners = chaseResult(paths);
        expect(winners).toEqual(time.flatMap((v, i) => (isFinite(v) && v === Math.min(...time) ? [i] : [])));
        if (winners.length === 1) solo.add(winners[0]);
      }
    expect([...solo].sort()).toEqual([0, 1, 2]);
  }, 15000);
});
describe('Undercover', () => {
  it('forbids spoilers, repeats and questioning twice', () => {
    const r = startSpy(0, 2, 0);
    expect(valid(r, 'C o f f e e')).toBe(false);
    expect(valid(r, '喝茶')).toBe(false);
    const q = ask(speak(r, '深色液体'), 3);
    expect(valid(q, '深色液体')).toBe(false);
    expect(() => ask(q, 1)).toThrow();
    expect(q.clues[3].length).toBe(2);
    expect(r.clues[3].length).toBe(0);
  });
  it('resolves all roles and no eliminated players vote', () => {
    let seed = 133;
    const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 300; i++) {
      let r = startSpy(i % pairs.length, i % 6, i % 2);
      expect(r.alive.filter((j) => word(r, j) === word(r, r.spy))).toHaveLength(1);
      for (let k = 1; k <= 3; k++) {
        const pick = r.alive[1];
        const active = r.alive;
        r = vote(ask(speak(r, '测试' + k), pick), pick, roll);
        r.votes.forEach((v, j) => {
          if (active.includes(j)) {
            expect(active).toContain(v);
            expect(v).not.toBe(j);
          } else expect(v).toBe(-1);
        });
        if (r.phase !== 'count') break;
        r = nextRound(r);
      }
      expect(r.phase).toBe(
        (r.spy === 0 ? r.alive.includes(0) : r.alive.includes(0) && !r.alive.includes(r.spy)) ? 'won' : 'lost',
      );
    }
  });
});
it('persists and settles arcade receipts once', () => {
  let data = '';
  const disk = {
    getItem: () => data || null,
    setItem: (_: string, v: string) => {
      data = v;
    },
  };
  const p = createPurse(() => disk),
    text = { en: 'Pick', zh: '选择' };
  const initial = p.get().chips;
  for (const mode of ['derby', 'heist', 'heistRace', 'undercover'] as const) {
    const id = 'new-' + mode;
    const first = p.settleArcade(id, mode, 10, -10, text, text);
    expect(p.settleArcade(id, mode, 10, -10, text, text)).toEqual(first);
  }
  expect(createPurse(() => disk).get().history).toHaveLength(4);
  expect(p.get().chips).toBe(initial - 40);
  expect(() => p.settleArcade('bad', 'heist', 50, 100, text, text)).toThrow();
});

it('settles a reduced Heist field only at its active size and refunds uncontested races', () => {
  const p = createPurse(() => ({ getItem: () => null, setItem: () => {} }));
  const label = { en: 'Heist', zh: '大劫案' };
  const settle = (count: number, delta: number) =>
    p.settleArcade('heist-' + count + '-' + delta, 'heistRace', 10, delta, label, label, undefined, count);
  for (const count of [0, 1]) {
    expect(settle(count, 0)?.delta).toBe(0);
    expect(() => settle(count, -10)).toThrow();
    expect(() => settle(count, 10)).toThrow();
  }
  expect(settle(2, 10)?.delta).toBe(10);
  expect(() => settle(2, 20)).toThrow();
  expect(() => settle(-1, 0)).toThrow();
});

it.each([
  ['Local', '本地'],
  ['Hedra Paid', 'Hedra 付费'],
])('restores both languages for legacy %s heist picks without replaying the bet', (en, zh) => {
  for (const prefix of [en, zh]) {
    let saved = '';
    const bank = () => createPurse(() => ({
      getItem: () => saved || null,
      setItem: (_, value) => { saved = value; },
    }));
    const name = 'Crew · 7';
    const pick = { en: prefix + ' · ' + name, zh: prefix + ' · ' + name };
    const result = { en: 'Top Atlas', zh: '冠军 Atlas' };
    const original = bank().settleArcade('legacy', 'heistRace', 10, -10, pick, result)!;
    const before = saved;
    const restored = bank();
    const left = { en: en + ' · ' + name, zh: zh + ' · ' + name };
    expect(restored.get()).toEqual({
      chips: 990,
      history: [{ ...original, hand: { ...original.hand, left } }],
    });
    expect(restored.settleArcade('legacy', 'heistRace', 10, -10, pick, result)?.hand.left).toEqual(left);
    expect(saved).toBe(before);
  }
});
