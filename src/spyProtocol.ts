import type { Spy } from './undercover';
import type { Text, Lang } from './lab';
export type SpyAction = { kind: 'speak'; clue: string } | { kind: 'ask' | 'vote'; seat: number } | { kind: 'next' };
export type EventStamp = { seat: number; model: string; round: number; kind: 'speak' | 'ask' | 'vote'; ms: number };
export type SpyView = Omit<Spy, 'order' | 'pair' | 'side'> & {
  id: string;
  revision: number;
  mine: Text;
  words?: Text[];
  names: string[];
  receipts: EventStamp[];
};
export type SpyCommand =
  | { kind: 'start'; role: number; lang: Lang; quick?: boolean }
  | { kind: 'act'; id: string; revision: number; action: SpyAction };
export const lineup = ['Opus', 'Sonnet', 'Kimi', 'DeepSeek'];
export type SpyProblem = 'offline' | 'pricing' | 'invalid' | 'expired' | 'busy' | 'model' | 'limited' | 'invalidClue';
export type SpyError = { error: SpyProblem; seats?: string[]; retryAt?: number };
