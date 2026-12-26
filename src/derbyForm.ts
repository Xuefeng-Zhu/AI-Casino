import { raceDelta } from './raceRules';

type Leg = { type: number; difficulty: number };
export type RaceQuestion = Leg & {
  answer: number;
  runs: { answer: number | null; ms: number }[];
};

const maxOdds = 9;

/** Correctness beats speed. Only other correct runners can cost you points. */
function legRanks(q: RaceQuestion) {
  const times = q.runs.map((r) => (r.answer === q.answer ? r.ms : Infinity));
  return times.map((t) => (Number.isFinite(t) ? 1 + times.filter((other) => other < t).length : 0));
}

// Sixth place still earns a point for a correct answer. Form shows the actual rank.
const pointsFor = (rank: number) => (rank ? Math.max(1, 6 - rank) : 0);
export function legPoints(q: RaceQuestion): number[] {
  return legRanks(q).map(pointsFor);
}

type Result = RaceQuestion & { points: number[] };

function summary(rows: Result[], seat: number) {
  const times = rows
    .filter((r) => r.points[seat] > 0)
    .map((r) => r.runs[seat].ms)
    .sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  return {
    correct: times.length,
    n: rows.length,
    ms: times.length ? (times[mid] + times[Math.floor((times.length - 1) / 2)]) / 2 : 0,
    wins: rows.filter((r) => r.points[seat] === 5).length,
  };
}

// Resample whole historical heats so each runner faces the same question.
// Collapse equal totals after each leg rather than enumerating every sequence.
function isChallenge(q: Leg) {
  return q.difficulty > 4;
}
function sameBand(q: Leg, leg: Leg) {
  return q.type === leg.type && isChallenge(q) === isChallenge(leg);
}
function price(history: Result[], legs: Leg[], seats: number[]) {
  type State = { scores: number[]; weight: number };
  let states: State[] = [{ scores: seats.map(() => 0), weight: 1 }];
  let sampleSize = history.length;
  for (const leg of legs) {
    const group = history.filter((q) => sameBand(q, leg));
    if (!group.length) continue;
    sampleSize = Math.min(sampleSize, group.length);
    const next = new Map<string, State>();
    for (const prior of states) {
      for (const q of group) {
        const scores = prior.scores.map((n, i) => n + q.points[i]);
        const key = scores.join(',');
        const weight = prior.weight * (q.difficulty === leg.difficulty ? 2 : 1);
        const existing = next.get(key);
        if (existing) existing.weight += weight;
        else next.set(key, { scores, weight });
      }
    }
    states = [...next.values()];
  }
  const total = states.reduce((n, s) => n + s.weight, 0);
  return seats.map((seat) => {
    let solo = 0;
    let refund = 0;
    for (const { scores, weight } of states) {
      const best = Math.max(...scores);
      if (scores[seat] !== best) continue;
      if (scores.filter((s) => s === best).length === 1) solo += weight;
      else refund += weight;
    }
    // Scale the forecast to the sparsest observed leg, add one solo win per runner.
    // A tie on the selected runner already returns its stake.
    const gross = ((total - refund) * sampleSize + seats.length * total) / (solo * sampleSize + total);
    return Math.min(maxOdds, Math.max(1.1, Math.round(gross * 10) / 10));
  });
}

/** History is chronological. Only the public type and difficulty of each scheduled leg are consulted. */
export function form(history: RaceQuestion[], legs: Leg[], count = 3) {
  const seats = Array.from({ length: count }, (_, i) => i);
  const rows = history
    .filter((q) => !('pool' in q) || q.pool === 'history')
    .filter((q) => q.runs.length === count)
    .map((q) => {
      const ranks = legRanks(q);
      return { ...q, ranks, points: ranks.map(pointsFor) };
    });
  const types = [...new Set(rows.map((q) => q.type))].sort((a, b) => a - b);
  const relevant = rows.filter((q) => legs.some((leg) => sameBand(q, leg)));
  const odds = price(relevant, legs, seats);
  return seats.map((seat) => ({
    odds: odds[seat],
    ...summary(relevant, seat),
    recent: relevant.slice(-5).map((r) => r.ranks[seat]),
    categories: types.map((type) => {
      const group = rows.filter((q) => q.type === type);
      return {
        type,
        ...summary(group, seat),
        avgPoints: group.reduce((n, q) => n + q.points[seat], 0) / group.length,
      };
    }),
  }));
}

export function derbyDelta(winners: number[], pick: number, stake: number, odds: number, count = 3) {
  if (!Number.isFinite(odds) || !Number.isInteger(odds * 10) || odds < 1.1 || odds > maxOdds)
    throw new RangeError('Invalid derby odds');
  if (
    !Number.isInteger(count) ||
    count < 3 ||
    count > 6 ||
    !winners.every((i) => Number.isInteger(i) && i >= 0 && i < count) ||
    new Set(winners).size !== winners.length
  )
    throw new RangeError('Invalid derby winners');
  const net = raceDelta(winners, pick, stake, count);
  return net > 0 ? (stake / 10) * (odds * 10 - 10) : net;
}

/** Positive net awards must match a one-decimal price, with the original stake excluded. */
export function validDerbyDelta(stake: number, delta: number) {
  return (
    delta === -stake ||
    (Number.isSafeInteger(delta) && delta >= 0 && delta <= (maxOdds - 1) * stake && delta % (stake / 10) === 0)
  );
}
