import { it, expect, describe } from 'vitest';
import { chase, chaseResult, score, heat, top, points } from '../src/arcadeRules';
import { ask, valid, nextRound, speak, startSpy, word, vote, pairs } from '../src/undercover';
import { parseGame, gameFor } from '../src/games';
import { createPurse } from '../src/parlor';
import { obstacles } from '../operator/obstacles';
import deck from '../src/derby.json';
describe('Derby', () => {
  it('keeps the exact questions and three measured answers', () => {
    expect(deck.map(({ runs, ...q }) => q)).toEqual(obstacles().slice(0, 16));
    for (const [i, q] of deck.entries()) {
      expect(q.runs).toHaveLength(3);
      for (const a of q.runs) {
        expect(a.ms).toBeGreaterThan(0);
        expect(a.answer).toBe(q.answer);
      }
      expect(points(i, false).indexOf(3)).toBe(q.runs.findIndex((a) => a.ms === Math.min(...q.runs.map((b) => b.ms))));
    }
    expect(
      heat()
        .map((i) => deck[i].type)
        .sort(),
    ).toEqual([0, 1, 2, 3]);
  });
  it('doubles one entire leg and every lane can win the handicap', () => {
    const solo = new Set<number>();
    for (let seed = 0; seed < 256; seed++)
      for (let k = 0; k < 4; k++) {
        const ids = [0, 1, 2, 3].map((i) => 4 * ((seed >> (2 * i)) % 4) + i);
        const totals = score(ids, true, k);
        expect(totals).toEqual(score(ids, true, -1).map((v, s) => v + points(ids[k], true)[s]));
        const w = top(totals);
        if (w.length === 1) solo.add(w[0]);
      }
    expect([...solo].sort()).toEqual([0, 1, 2]);
  });
});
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
