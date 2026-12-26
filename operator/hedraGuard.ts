import type { HedraGuardIssue } from '../src/hedraRoster';

// Only a verified finish_reason=length is a scored non-finish in a Derby.
export class HedraOutputLimit extends Error {
  constructor(
    readonly model: string,
    readonly ms: number,
  ) {
    super('Truncated');
  }
}

export class HedraGuardError extends Error {
  constructor(readonly issue: HedraGuardIssue) {
    super('Hedra ' + (issue === 'ledger' ? 'budget ledger' : issue) + ' unavailable');
  }
}

export function guardIssue(error: unknown) {
  if (error instanceof HedraGuardError) return error.issue;
}

// A budget block takes precedence over a transient error from another seat.
export function batchGuardIssue(results: PromiseSettledResult<unknown>[]) {
  let issue: HedraGuardIssue | undefined;
  for (const result of results) {
    if (result.status !== 'rejected') continue;
    const reason = guardIssue(result.reason);
    if (reason === 'ledger') return reason;
    if (reason && issue !== 'budget') issue = reason;
  }
  return issue;
}
