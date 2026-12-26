import { it, expect } from 'vitest';
import season from '../src/derbySeason.json';
import { seasonQuestions } from '../operator/derbyQuestions';
import { disciplines, draw, history, legsFor, preview, standings, tracks, toolType } from '../src/derby';
import { legPoints } from '../src/derbyForm';
it('ships the exact generator question bank without model responses', () => {
  expect(season.questions).toEqual(seasonQuestions());
  expect(season.questions.every((q) => !('runs' in q))).toBe(true);
});
it('isolates race cards, and keeps Treg entirely optional', () => {
  const seen = new Set(history.map((q) => q.id));
  expect(() => legsFor([...seen])).toThrow();
  let seed = 2561;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [index, track] of tracks.entries()) {
    const candidates = new Set<string>();
    for (let n = 0; n < 12; n++) {
      const ids = draw(index, rnd);
      const rows = legsFor(ids),
        { legs, runners } = preview(ids);
      expect(new Set(ids).size).toBe(4);
      expect(
        rows.every(
          (q) => q.pool === 'race' && !seen.has(q.id) && q.difficulty >= track.min && q.difficulty <= track.max,
        ),
      ).toBe(true);
      expect(legs).toEqual(rows.map(({ type, difficulty }) => ({ type, difficulty })));
      expect(legs.filter((l) => l.type === toolType)).toHaveLength(track.types.includes(toolType) ? 1 : 0);

      expect(runners.every((r) => r.n === 0 && r.odds === 3)).toBe(true);
      candidates.add(ids.join());
    }
    expect(candidates.size).toBeGreaterThan(1);
  }
});
it('holds odds constant for distinct race outcomes at the same difficulty, counts only played legs', () => {
  const pool = season.questions.filter((q) => q.type === 3 && q.pool === 'race' && q.difficulty === 6);
  const ids = pool.map((q) => q.id);
  const rows = pool.map((q, i) => ({
    ...q,
    runs: [1, 2, 3].map((ms) => ({ ms: i ? 4 - ms : ms, answer: q.answer, status: 'ok' })),
  }));
  expect(legPoints(rows[0])).not.toEqual(legPoints(rows[1]));
  expect(preview([ids[0]])).toEqual(preview([ids[1]]));
  expect(standings([])).toEqual({ scores: [0, 0, 0], best: 0, winners: [] });
  expect(standings(rows.slice(0, 1)).scores).toEqual(legPoints(rows[0]));
  expect(standings(rows).scores).toEqual(legPoints(rows[0]).map((p, i) => p + legPoints(rows[1])[i]));
});

it('explains every race and discipline in both languages', () => {
  for (const entry of [...tracks, ...disciplines]) {
    expect(entry.hint.zh).toMatch(/[一-龥]/);
    expect(entry.hint.en).toMatch(/[a-z]/i);
    expect(entry.hint.zh).not.toBe(entry.zh);
    expect(entry.hint.en).not.toBe(entry.en);
  }
});
