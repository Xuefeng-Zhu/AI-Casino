import { expect, it } from 'vitest';
import { seasonQuestions, questions, seriesSeed, types, type Question } from '../operator/derbyQuestions';

// Solve from the text presented to the racers, without sharing the generator's intermediate state.
function solve({ type, data }: Question): number {
  switch (types[type]) {
    case 'sprint':
      return data.split(' + ').reduce((sum, term) => {
        const [count, value] = term.split(' × ').map(Number);
        return sum + count * value;
      }, 0);
    case 'cups': {
      // Follow each coin separately.
      const track = (start: number) =>
        data.split(', ').reduce((slot, pair) => {
          const [a, b] = pair.split('↔').map(Number);
          return slot === a ? b : slot === b ? a : slot;
        }, start);
      return track(2) * 10 + track(7);
    }
    case 'cube': {
      // Inverse face cycles. A northward roll puts the old south face on top.
      const inverse: Record<string, string> = { N: 'USBN', S: 'UNBS', E: 'UWBE', W: 'UEBW' };
      const original = (face: string) => {
        for (const direction of data.split(' ').reverse()) {
          const cycle = inverse[direction];
          if (cycle.includes(face)) face = cycle[(cycle.indexOf(face) + 1) % 4];
        }
        return 'UNEWSB'.indexOf(face) + 1;
      };
      return original('U') * 10 + original('E');
    }
    case 'deck': {
      // Undo only the requested positions rather than replaying the deck.
      const original = (pos: number) => {
        for (const op of data.split(', ').reverse()) {
          const [lo, hi] = op.slice(1).split('-').map(Number);
          if (pos < lo || pos > hi) continue;
          if (op[0] === 'F') pos = lo + hi - pos;
          else if (op[0] === 'R') pos = pos === lo ? hi : pos - 1;
          else throw Error('Unknown card operation');
        }
        return pos;
      };
      return original(4) * 100 + original(9);
    }
    case 'ledger': {
      const [a, b, ...transfers] = data.match(/\d+/g)!.map(Number);
      const total = a + b;
      return transfers.reduce((balance, amount) => {
        const next = balance + (balance < total / 2 ? amount : -amount);
        return next % 3 ? next : total - next;
      }, a);
    }
    case 'logic': {
      const [values, conflicts] = data.split(' | ');
      const tickets = values.match(/\d+/g)!.map((v, i) => ({ id: i + 1, value: Number(v) }));
      const edges = new Set(conflicts.match(/\d+-\d+/g) ?? []);
      function best(remaining: typeof tickets): number {
        if (!remaining.length) return 0;
        const [first, ...rest] = remaining;
        const compatible = rest.filter((other) => !edges.has(first.id + '-' + other.id));
        return Math.max(best(rest), first.value + best(compatible));
      }
      return best(tickets);
    }
    default:
      throw Error('Unknown derby question');
  }
}

it('draws distinct, deterministic history and race cards for each type and difficulty', () => {
  const draw = questions();
  expect(questions(seriesSeed)).toEqual(draw);
  expect(questions(seriesSeed + 1).map((q) => q.data)).not.toEqual(draw.map((q) => q.data));
  expect(draw).toHaveLength(48);
  expect(new Set(draw.map((q) => q.id)).size).toBe(draw.length);
  expect(new Set(draw.map((q) => q.en + q.data)).size).toBe(draw.length);
  for (const type of types.keys()) {
    for (const pool of ['history', 'race']) {
      const rows = draw.filter((q) => q.type === type && q.pool === pool);
      expect(rows.map((q) => q.difficulty).sort()).toEqual([1, 2, 3, 4]);
    }
  }
});

it.each([seriesSeed, seriesSeed + 1])(
  'reconstructs every correct answer from the published inputs for seed %i',
  (seed) => {
    for (const q of questions(seed)) {
      expect(q.zh).toMatch(/[\u4e00-\u9fff]/);
      expect(q.en).toMatch(/[a-z]/i);
      expect(solve(q), q.id).toBe(q.answer);
    }
  },
);

it('checks all challenge answers independently and keeps the two pools balanced', () => {
  const rows = seasonQuestions();
  expect(rows).toHaveLength(72);
  expect(new Set(rows.map((q) => q.id)).size).toBe(rows.length);
  expect(new Set(rows.map((q) => q.en + q.data)).size).toBe(rows.length);
  for (const q of rows.slice(48)) expect(solve(q), q.id).toBe(q.answer);
  for (const pool of ['race', 'history'])
    for (const type of [2, 3, 5])
      expect(
        rows
          .filter((q) => q.pool === pool && q.type === type && q.difficulty > 4)
          .map((q) => q.difficulty)
          .sort(),
      ).toEqual([5, 5, 6, 6]);
});
