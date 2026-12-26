import { expect, it } from 'vitest';
import recording from '../src/heistEvolutionReplay.json';
import { replay } from '../src/heistRace';

// Recorded Hedra practice receipts only. Held-out patrols never enter version selection.
it('reproduces the practice scores and retained versions in the heist replay', () => {
  const { level, alert, rows } = recording;
  expect(rows.map((row) => row.bestRound)).toEqual([1, 0, 0]);
  for (const { model, history, bestRound } of rows) {
    let best: (typeof history)[number] | undefined;
    for (const version of history) {
      const { round, practice, mode, syntax } = version;
      expect(version.baseRound).toBe(mode === 'draft' ? undefined : mode === 'syntax' ? round - 1 : best?.round);
      expect(practice.map((p) => p.clock)).toEqual([0, 2, 5]);
      const wins = practice.flatMap((attempt) => {
        const { clock, plan } = attempt;
        if (!plan) {
          expect(['reference', 'property', 'route', 'entry', 'truncated']).toContain(attempt.fault);
          return [];
        }
        expect(syntax).toBe('passed');
        const { last } = replay(level, clock, [{ model, ms: 0, plan }], alert);
        return last.status === 'won' && last.jewel ? [last.turn] : [];
      });
      expect(version).toMatchObject({
        wins: wins.length,
        turns: wins.reduce((sum, turn) => sum + turn, 0),
        invalid: practice.filter((p) => !p.plan).length,
      });
      best = history
        .slice(0, round + 1)
        .filter((v) => v.syntax === 'passed')
        .sort((a, b) => b.wins - a.wins || a.invalid - b.invalid || a.turns - b.turns || a.round - b.round)[0];
      expect(version.retained).toBe(round === best?.round);
    }
    expect(best?.round).toBe(bestRound);
  }
});

it('keeps the original path and changes skill timing on the two patrols where the draft was caught', () => {
  const { level, alert, rows } = recording;
  const { model, history } = rows[0];
  const [draft, revision] = history;
  for (const [i, { clock, plan }] of draft.practice.entries()) {
    const revised = revision.practice[i].plan;
    if (!plan || !revised) throw Error('Missing practice route');
    expect(revised.route).toEqual(plan.route);
    const { last } = replay(level, clock, [{ model, ms: 0, plan }], alert);
    if (last.status === 'won') expect(revised).toEqual(plan);
    else {
      expect(last.hp).toBe(0);
      expect(revised.cloak).toBe(last.turn);
      expect(revised.freeze).toBe(15);
    }
  }
});
