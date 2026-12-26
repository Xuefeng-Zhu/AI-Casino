import { raceDelta } from './raceRules';
import type { HedraGuardIssue } from './hedraRoster';
import { begin, step, moves, type Run, type Power } from './heist';
export const maxPlans = 3;
export type Plan = { route: number[]; cloak: number; freeze: number };
export type Receipt = { plan: Plan; model: string; ms: number };
export const skipReasons = ['timeout', 'truncated', 'invalid', 'http', 'unavailable'] as const;
export type SkippedLane = { seat: number; reason: (typeof skipReasons)[number] };
// Original seat indexes never change, including on a resumed blind race.
// Skipped lanes keep any receipts they already submitted for audit purposes.
export type RaceLog = { level: number; clock: number; alert: boolean; lanes: Receipt[][]; skipped?: SkippedLane[] };
export type HeistReply =
  | { status: 'ready'; log: RaceLog }
  | {
      status: 'running' | 'failed';
      counts: number[];
      done: boolean[];
      issue?: 'rate' | HedraGuardIssue | 'model' | 'expired' | 'busy' | 'offline';
      failed?: number[];
      skipped?: SkippedLane[];
      retryAt?: number;
    };
export type HeistCommand = {
  id: string;
  level: number;
  clock: number;
  alert: boolean;
  kind: 'start' | 'retry' | 'poll';
};

export function parsePlan(text: string): Plan {
  const data = JSON.parse(
    text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  );
  return validatePlan(data);
}
export function validatePlan(data: Plan) {
  const { route, cloak, freeze } = data;
  if (
    !Array.isArray(route) ||
    route.length < 1 ||
    route.length > 36 ||
    route.some((x) => !Number.isSafeInteger(x)) ||
    [cloak, freeze].some((x) => !Number.isInteger(x) || x < 0 || x > 36)
  )
    throw Error('Invalid route');
  return { route, cloak, freeze };
}
// Plans use 1-based offsets within the submitted route. Only legal decisions are executed.
export function replay(level: number, clock: number, log: Receipt[], alert = false) {
  const path: Run[] = [{ ...begin(level), clock, alert }];
  let issue = '';
  for (const { plan } of log) {
    if (path[path.length - 1].status !== 'live') throw Error('Route after finish');
    issue = '';
    for (const [i, dest] of plan.route.entries()) {
      const r = path[path.length - 1];
      const cloak = plan.cloak === i + 1,
        freeze = plan.freeze === i + 1;
      const power: Power = cloak ? 'cloak' : freeze ? 'freeze' : 'none';
      if ((cloak && freeze) || (power !== 'none' && !r[power])) {
        issue = 'Illegal power on move to ' + dest;
        break;
      }
      if (!moves(r).includes(dest)) {
        issue = 'Illegal destination ' + dest;
        break;
      }
      const next = step(r, dest, power);
      path.push(next);
      if (next.status !== 'live') break;
    }
  }
  const last = path[path.length - 1];
  if (last.status === 'live' && log.length && !issue) issue = 'Route ended before escape';
  return { path, last, issue, done: last.status !== 'live' || log.length >= maxPlans };
}
export function finishHeist(paths: Run[][]) {
  const arrivals = paths.map((path) => {
    const r = path[path.length - 1];
    return r?.status === 'won' && r.jewel ? r.turn : Infinity;
  });
  const first = Math.min(...arrivals);
  return arrivals.flatMap((n, i) => (isFinite(first) && n === first ? [i] : []));
}
// An empty path means a seat was explicitly skipped. A model that played
// but never escaped still has a nonempty path and competes normally.
export function racePaths(log: RaceLog) {
  return log.lanes.map((lane, i) =>
    log.skipped?.some((s) => s.seat === i) ? [] : replay(log.level, log.clock, lane, log.alert).path,
  );
}
export function heistResult(paths: Run[][], pick: number, stake: number) {
  const active = paths.flatMap((path, i) => (path.length ? [i] : []));
  const count = active.length;
  const voided = count < 2;
  const winners = voided ? [] : finishHeist(paths);
  const target = active.indexOf(pick);
  const delta =
    voided || target < 0
      ? 0
      : raceDelta(
          winners.map((seat) => active.indexOf(seat)),
          target,
          stake,
          count,
        );
  return { count, voided, winners, delta };
}

export function events(path: Run[], zh: boolean) {
  const notes: { turn: number; event: string }[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    function add(en: string, cn: string) {
      notes.push({ turn: b.turn, event: zh ? cn : en });
    }
    if (a.cloak && !b.cloak) add('Cloak', '隐身');
    if (a.freeze && !b.freeze) add('Freeze', '冻结');
    if (b.hp < a.hp) add('Alarm', '警报');
    if (!a.key && b.key) add('Key', '钥匙');
    if (!a.jewel && b.jewel) add('Diamond', '钻石');
    if (b.status === 'won') add('Escaped', '撤离');
    if (b.status === 'lost') b.hp ? add('Time up', '超时') : add('Caught', '被捕');
  }
  return notes;
}
