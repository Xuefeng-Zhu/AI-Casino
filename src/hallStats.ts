import { legsFor } from './derby';
import { inSeason, summarize, type DerbyProfile, type LiveMatch } from './liveStats';
import { legPoints } from './derbyForm';
import type { HallModel } from './hallData';
import type { Sample } from './lab';

type Recorded = ReturnType<typeof legsFor>[number] & { runs: { answer: number | null; ms: number; status: string }[] };
type Season = {
  models: string[];
  questions: (Omit<Recorded, 'runs'> & {
    runs: (Recorded['runs'][number] & { model?: string })[];
  })[];
};
export type Heat = Omit<Recorded, 'runs'> & { runs: (Recorded['runs'][number] & { model: string; points: number })[] };
export type Award = 'accuracy' | 'points' | 'first';
export type Entry = HallModel & { samples: Sample[] };
export function roster(models: HallModel[], samples: Sample[], racers: string[] = []): Entry[] {
  const byId = new Map<string, Entry>();
  for (const m of models) byId.set(m.id, { ...m, samples: [] });
  for (const id of racers) if (!byId.has(id)) byId.set(id, { id, name: id, short: id, samples: [] });
  for (const sample of samples) {
    if (sample.source === 'demo') continue;
    const id = sample.model;
    // Don't infer a version from a nickname or allow an imported score to enter the awards.
    const model = byId.get(id) ?? { id, name: id, short: id, samples: [] as Sample[] };
    model.samples.push(sample);
    byId.set(id, model);
  }
  const rows = [...byId.values()];
  const labels = new Set<string>(),
    reused = new Set<string>();
  for (const m of rows) {
    if (labels.has(m.short)) reused.add(m.short);
    labels.add(m.short);
  }
  return rows.map((m) => (reused.has(m.short) ? { ...m, short: m.id } : m));
}

// The season owns the run order. A different dataset's roster (including Lab imports) never shifts it.
export function pastHeats(source: Season): Heat[] {
  return source.questions
    .filter((q) => q.pool === 'history')
    .flatMap((q) => {
      const ids = q.runs.map((r, i) => r.model ?? source.models[i]);
      if (!ids.length || ids.some((id) => !id) || new Set(ids).size !== ids.length) return [];
      const valid = q.runs.map((r) =>
        r.status === 'ok' && Number.isFinite(r.ms) && r.ms >= 0 ? r : { ...r, answer: null },
      );
      const points = legPoints({ ...q, runs: valid });
      const runs = valid.map((r, i) => ({
        ...r,
        model: ids[i],
        points: r.answer === q.answer ? Math.max(1, points[i]) : 0,
      }));
      return [{ ...q, runs }];
    });
}
export function canGuess(q: Heat) {
  return q.runs.length > 1 && q.runs.some((r) => r.points === 5);
}
export type Standing = {
  points: number;
  n: number;
  first: number;
  hits: number;
  median: number | null;
  times: number[];
};
export function seasonStats(questions: Heat[]) {
  const rows = new Map<string, Standing>();
  for (const q of questions)
    for (const r of q.runs) {
      const row = rows.get(r.model) ?? { points: 0, n: 0, first: 0, hits: 0, median: null, times: [] as number[] };
      row.points += r.points;
      row.n++;
      if (r.points === 5) row.first++;
      if (r.points > 0) {
        row.hits++;
        row.times.push(r.ms);
      }
      rows.set(r.model, row);
    }
  for (const row of rows.values()) {
    const t = row.times.sort((a, b) => a - b);
    if (t.length) row.median = (t[Math.floor(t.length / 2)] + t[Math.floor((t.length - 1) / 2)]) / 2;
  }
  return rows;
}

export function honors(rows: ReturnType<typeof seasonStats>, count: number) {
  const complete = [...rows].filter(([, r]) => r.n === count);
  const awards = new Map<string, Award[]>();
  for (const [award, key] of [
    ['accuracy', 'hits'],
    ['points', 'points'],
    ['first', 'first'],
  ] as const) {
    const best = Math.max(0, ...complete.map(([, s]) => s[key]));
    if (!best) continue;
    for (const [id, s] of complete) if (s[key] === best) awards.set(id, [...(awards.get(id) ?? []), award]);
  }
  return awards;
}

// Rebuild the competition only from finished races. Questions and keys come
// from the shipped puzzle bank rather than the values on disk.
export function liveSeason(matches: LiveMatch[], profile: DerbyProfile = 'reasoning') {
  const selected = matches.filter((match) => inSeason(match, profile));
  const heats: Heat[] = [];
  for (const match of selected) {
    if (match.game !== 'derby' || !match.legs) continue;
    const ids = match.results.map((r) => r.model);
    try {
      const legs = match.legs;
      const questions = legsFor(legs.map((q) => q.id)).map((q, i) => ({
        ...q,
        pool: 'history',
        runs: legs[i].runs.map((run) => ({ ...run, status: run.status ?? 'ok' })),
      }));
      heats.push(...pastHeats({ models: ids, questions }));
    } catch {
      /* A retired question may still have a valid match result. */
    }
  }
  const seasonTotals = seasonStats(heats);
  const prizes = honors(seasonTotals, heats.length);
  return { profile, games: selected.length, heats, seasonTotals, prizes, byModel: summarize(selected, profile) };
}
export type LiveSeason = ReturnType<typeof liveSeason>;

export function chooseHeat(pool: Heat[], prev?: Heat) {
  // One puzzle can have several races with different outcomes.
  const otherPuzzles = prev ? pool.filter((q) => q.id !== prev.id) : pool;
  const choices = otherPuzzles.length ? otherPuzzles : pool.filter((q) => q !== prev);
  return choices[Math.floor(Math.random() * choices.length)] ?? pool[0];
}
export function headToHead(pool: Heat[], a: string, b: string) {
  const shared = pool.filter((q) => q.runs.some((r) => r.model === a) && q.runs.some((r) => r.model === b));
  let wins = 0,
    ties = 0;
  for (const q of shared) {
    const left = q.runs.find((r) => r.model === a)!;
    const right = q.runs.find((r) => r.model === b)!;
    if (left.points > right.points) wins++;
    if (left.points === right.points) ties++;
  }
  return { n: shared.length, wins, ties, losses: shared.length - wins - ties };
}
