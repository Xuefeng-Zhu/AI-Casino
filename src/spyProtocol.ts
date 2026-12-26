import type { Spy } from './undercover';
import type { Text, Lang } from './lab';
import { hedraSpyModels, resolveEntrants, type HedraGuardIssue } from './hedraRoster';

export type LiveProvider = 'hedra';
export type SpyAction =
  | { kind: 'speak'; clue: string }
  | { kind: 'ask' | 'vote'; seat: number }
  | { kind: 'debate' }
  | { kind: 'reply'; seat: number; text: string }
  | { kind: 'next' };
export const repliesPerRound = 3;
export type DebateLine = { round: number; seat: number; target: number | null; text: string };
export type EventStamp = {
  seat: number;
  model: string;
  round: number;
  kind: Exclude<SpyAction['kind'], 'next'>;
  ms: number;
};
export type Ballot = { round: number; seat: number; target: number; reason: string };
export type SpyView = Omit<Spy, 'order' | 'pair' | 'side'> & {
  id: string;
  revision: number;
  provider: LiveProvider;
  modelIds?: string[];
  mine: Text;
  words?: Text[];
  author?: { model: string; ms: number };
  names: string[];
  receipts: EventStamp[];
  ballots?: Ballot[];
  debate?: DebateLine[];
  listenedRound?: number;
};
export type SpyCommand =
  { kind: 'start'; lang: Lang; quick?: boolean } | { kind: 'act'; id: string; revision: number; action: SpyAction };
export const lineup = hedraSpyModels.map((m) => m.short);
export function lineupFor(provider: LiveProvider, modelIds?: string[]) {
  if (modelIds !== undefined) {
    if (provider !== 'hedra' || !Array.isArray(modelIds) || ![3, 4].includes(modelIds.length)) return [];
    return resolveEntrants(modelIds, modelIds.length)?.map((m) => m.short) ?? [];
  }
  return provider === 'hedra' ? lineup : [];
}
export type SpyProblem =
  | 'offline'
  | HedraGuardIssue
  | 'invalid'
  | 'expired'
  | 'busy'
  | 'model'
  | 'limited'
  | 'topic'
  | 'invalidClue'
  | 'invalidMessage';
export type SpyError = { error: SpyProblem; seats?: string[]; retryAt?: number };
