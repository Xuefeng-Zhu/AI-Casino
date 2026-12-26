import type { Plan, RaceLog } from './heistRace';
import { hedraHeistModels } from './hedraRoster';

export const trainClocks = [0, 2, 5] as const;
export const trainingTrials = trainClocks.length;
export const testTrials = 3;
export const repairRounds = 3;
// BYOK only. Preserve the original 50-cent ceiling for the three-model run.
// Larger fields need a fresh acknowledgement of their own displayed limit.
export function sandboxLimits(count = hedraHeistModels.length) {
  const maxTasks = count * (repairRounds + 2); // practice per version, one frozen test
  const inferenceCalls = count * (testTrials + 1 + repairRounds);
  return { maxTasks, inferenceCalls, total: maxTasks + inferenceCalls, cents: Math.ceil((50 * count) / 3) };
}
export const { maxTasks, inferenceCalls } = sandboxLimits();

export type BenchmarkProgress = {
  stage: 'direct' | 'write' | 'train' | 'revise' | 'test';
  round?: number;
  completed: number;
  total: number;
};

export type BenchmarkScore = {
  trials: number;
  directWins: number;
  sandboxWins: number;
  directOnly: number;
  sandboxOnly: number;
  deltaPP: number;
};

const practiceFaults = [
  'reference',
  'property',
  'runtime',
  'route',
  'powers',
  'timeout',
  'output',
  'syntax',
  'entry',
  'truncated',
] as const;
export type PracticeFault = (typeof practiceFaults)[number];
export type PracticeCase = {
  clock: number;
  plan: Plan | null;
  fault?: PracticeFault;
  line?: number;
  column?: number;
};

// Keep illegal integer destinations so replay can identify the first rejected
// move. Never pass through model metadata, claims about wins, or raw messages.
export function sanitizePlan(value: unknown): Plan | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { route, cloak, freeze } = value as Partial<Plan>;
  if (!Array.isArray(route) || route.length < 1 || route.length > 36) return null;
  const tiles = [...route];
  if (!tiles.every(Number.isSafeInteger)) return null;
  const skill = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 36;
  return skill(cloak) && skill(freeze) ? { route: tiles, cloak, freeze } : null;
}

// Older reports have no training traces. An incomplete set cannot be paired
// safely. Reject it instead of silently substituting a held-out test case.
export function sanitizePractice(value: unknown): PracticeCase[] | undefined {
  if (!Array.isArray(value) || value.length !== trainingTrials) return;
  const coordinate = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 12288;
  const cases: PracticeCase[] = [];
  for (const clock of trainClocks) {
    const raw = value.find((item) => item?.clock === clock && !Array.isArray(item));
    if (!raw) return;
    if (raw.plan !== null) {
      const plan = sanitizePlan(raw.plan);
      if (!plan) return;
      cases.push({ clock, plan });
      continue;
    }
    const failure: PracticeCase = { clock, plan: null };
    if (practiceFaults.includes(raw.fault)) failure.fault = raw.fault;
    if (coordinate(raw.line)) {
      failure.line = raw.line;
      if (coordinate(raw.column)) failure.column = raw.column;
    }
    cases.push(failure);
  }
  return cases;
}

export type StrategyDiagnostic = {
  fault?: PracticeFault;
  kind: 'syntax' | 'runtime' | 'timeout' | 'output';
  message: string;
  line?: number;
  column?: number;
};
export type StrategyIssue = StrategyDiagnostic['kind'] | 'truncated' | 'illegal' | 'caught' | 'turns' | 'incomplete';

export type StrategyRound = {
  round: number;
  baseRound?: number;
  practice?: PracticeCase[];
  syntax: 'passed' | 'failed' | 'truncated';
  mode: 'draft' | 'syntax' | 'optimize';
  wins: number;
  invalid: number;
  turns: number;
  issues: StrategyIssue[];
  retained: boolean;
};

export type BenchmarkRow = BenchmarkScore & {
  firstWins?: number;
  bestRound?: number;
  history?: StrategyRound[];
  model: string;
  trainingTrials: number;
  trainingWins: number;
  trainingInvalid: number;
  sandboxInvalid: number;
  draftWins: number;
  draftInvalid: number;
  repairDeltaPP: number;
  trainingIssues: StrategyIssue[];
  sandboxIssues: StrategyIssue[];
};

export type BenchmarkResult = {
  level: number;
  alert: boolean;
  // Held-out logs are paired by index, then seat. Training evidence only appears in rows.
  direct: RaceLog[];
  // Empty lanes mark an unusable decision from a completed remote run.
  draft: RaceLog[];
  first?: RaceLog[];
  sandbox: RaceLog[];
  rows: BenchmarkRow[];
  total: BenchmarkScore;
};
