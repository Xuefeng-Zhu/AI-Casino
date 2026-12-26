import { lineupFor, type LiveProvider, type SpyView, type Ballot } from './spyProtocol';
import type { Text } from './lab';

// Only an explicit post-game action can create this snapshot. Never put
// session IDs, private requests, or chat history in a Lab/Convex record.
export type TableReview = {
  provider: LiveProvider;
  modelIds?: string[];
  words: Text[];
  spy: number;
  clues: string[][];
  ballots: Ballot[];
};
const key = 'ai-casino:undercover-review:1';
function clean({ provider, modelIds, words, spy, clues, ballots }: TableReview): TableReview {
  return {
    provider,
    ...(modelIds && { modelIds: [...modelIds] }),
    words: words.map(({ zh, en }) => ({ zh, en })),
    spy,
    clues,
    ballots: ballots.map(({ round, seat, target, reason }) => ({ round, seat, target, reason })),
  };
}
function valid(value: TableReview) {
  const { words, spy, clues, ballots } = value;
  if (
    value.provider !== 'hedra' ||
    !Array.isArray(words) ||
    words.length < 4 ||
    words.length > lineupFor(value.provider, value.modelIds).length + 1 ||
    (value.modelIds !== undefined && lineupFor(value.provider, value.modelIds).length !== words.length - 1) ||
    !words.every((w) => typeof w.zh === 'string' && typeof w.en === 'string')
  )
    return false;
  const seat = (n: number) => Number.isInteger(n) && n >= 0 && n < words.length;
  if (
    !seat(spy) ||
    !Array.isArray(clues) ||
    clues.length !== words.length ||
    !clues.every((row) => Array.isArray(row) && row.length >= 1 && row.every((s) => typeof s === 'string'))
  )
    return false;
  if (!Array.isArray(ballots) || !ballots.length || ballots.length > (words.length - 1) * 3) return false;
  const unique = new Set(ballots.map((v) => v.round + '-' + v.seat));
  return (
    unique.size === ballots.length &&
    ballots.every(
      (v) =>
        seat(v.seat) &&
        v.seat !== 0 &&
        seat(v.target) &&
        v.seat !== v.target &&
        typeof v.reason === 'string' &&
        Number.isInteger(v.round) &&
        v.round >= 1 &&
        v.round <= 3 &&
        clues[v.seat][v.round - 1] &&
        clues[v.target][v.round - 1],
    )
  );
}
export function snapshot(state: SpyView): TableReview | undefined {
  const names = lineupFor(state.provider, state.modelIds);
  if (
    !['won', 'lost'].includes(state.phase) ||
    !state.words ||
    !state.ballots ||
    state.names.length !== state.words.length - 1 ||
    !state.names.every((n, i) => n === names[i])
  )
    return;
  const out = {
    provider: state.provider,
    modelIds: state.modelIds,
    words: state.words,
    spy: state.spy,
    clues: state.clues.map((row) => row.map((c) => c.zh)),
    ballots: state.ballots,
  };
  return valid(out) ? clean(out) : undefined;
}
export function openReview(state: SpyView) {
  const data = snapshot(state);
  if (!data) return false;
  try {
    sessionStorage.setItem(key, JSON.stringify(data));
    window.location.hash = 'clues/review';
    return true;
  } catch {
    return false;
  }
}
export function readReview(): TableReview | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && valid(parsed)) return clean(parsed);
  } catch {
    /* storage is optional */
  }
}
export function forgetReview() {
  try {
    sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
