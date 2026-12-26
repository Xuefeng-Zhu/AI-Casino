import { maps, patrols, guards, moves, forecast, type Run } from '../src/heist';
import { maxPlans, parsePlan, replay, type RaceLog, type Receipt, type SkippedLane } from '../src/heistRace';
import type { hedraProvider } from './hedraLive';
import { batchGuardIssue, guardIssue } from './hedraGuard';
import { hedraHeistModels, type HedraGuardIssue } from '../src/hedraRoster';

export function instructions(r: Run, issue: string, attempt: number) {
  const m = maps[r.level];
  const grid = Array.from({ length: 6 }, (_, y) =>
    Array.from({ length: 7 }, (_, x) => {
      const id = y * 7 + x;
      return m.walls.includes(id) ? '##' : String(id).padStart(2, '0');
    }).join(' '),
  );
  // Also show the floor as unranked straight runs. Include locked gates so agents
  // can plan the return trip. The game engine still validates every submitted tile.
  const corridors: number[][] = [];
  for (const stride of [1, 7]) {
    const open = (id: number) => id >= 0 && id < 42 && !m.walls.includes(id);
    const adjacent = (id: number) => open(id) && open(id + stride) && (stride === 7 || id % 7 !== 6);
    for (let id = 0; id < 42; id++) {
      if (!adjacent(id) || adjacent(id - stride)) continue;
      const run = [id];
      for (let n = id; adjacent(n); n += stride) run.push(n + stride);
      corridors.push(run);
    }
  }
  const data = {
    grid,
    corridors,
    remainingGoals: [...(r.key ? [] : [m.key]), ...(r.jewel ? [] : [m.jewel]), m.exit],
    exit: m.exit,
    key: m.key,
    diamond: m.jewel,
    gates: m.gates,
    patrolCycles: patrols(r),
    state: {
      position: r.pos,
      hp: r.hp,
      turn: r.turn,
      turnsLeft: m.limit - r.turn,
      guardClock: r.clock,
      guardNow: guards(r),
      guardNextWithoutNewPower: forecast(r),
      hasKey: r.key,
      hasDiamond: r.jewel,
      cloakAvailable: r.cloak,
      freezeAvailable: r.freeze,
      cloakTurnsRemaining: r.hidden,
      freezeTurnsRemaining: r.frozen,
    },
    legalFirstTiles: moves(r),
    attempt,
    maxPlans,
    previousProblem: issue,
  };
  const system = `Solve a deterministic 7x6 grid racing game. Submit your OWN complete fastest route from your current state. Collect key, then diamond, then return to exit alive. Items collected automatically. Minimize total turns, including waits. Same-turn finishes tie. Alarms cost HP but no extra time. Win even on the last turn if HP positive.
Grid tiles have row-major IDs 0-41. ## is a wall. Move one tile left/right (+/-1 within a row) or up/down (+/-7), or wait by repeating your position. NO diagonal, wrapping, jumping or crossing a gate without the key. Gates open permanently after taking key.
Follow remainingGoals in order. Each corridor lists consecutive floor tiles in BOTH directions. Connect partial corridors where they share a tile. Include EVERY intermediate tile once per traversal. You can backtrack through a corridor to reach a different goal. Gates still require the key.
Before each move each guard is at its cycle[guardClock % cycle length]. The clock advances by 1 unless frozen. Lose ONE hp if the destination equals any guard position before OR after that tick, unless cloaked. At zero hp you lose even on exit. Starting a move on a guard is safe if your destination is safe.
Use your skills tactically. Each is optional, once per game. Cloak protects you for the activating move and the next move. Freeze holds the guard clock still for the activating move and the next move; stationary guards are still dangerous. You may not activate both on the same move.
Output ONLY JSON {"route":[tile IDs as integers],"cloak":0,"freeze":0}. Replace 0 with the 1-based move index in THIS route to activate that skill, 0 means unused. First array entry is your next destination, NOT current position unless waiting. Do not pad. End at exit with diamond. Time-limited puzzle. Pick a direct path and use powers for the riskiest crossings. Give a best effort immediately without exhaustive search or proof. Illegal moves halt your plan; any remaining attempt starts solely from the actual reached state.`;
  return { system, data };
}
export type Runner = ReturnType<typeof hedraProvider> & {
  invalidReply?: (seat: number, action: 'plan') => void;
};
export type Failure = { issue: 'rate' | 'offline' | HedraGuardIssue; failed: number[]; retryAt?: number };
function reason(error: unknown): SkippedLane['reason'] {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || /timeout|timed out/i.test(error.message)) return 'timeout';
    if (error.message === 'Truncated') return 'truncated';
    if (/^Hedra HTTP \d{3}$/.test(error.message)) return 'http';
    if (['Invalid route', 'Incomplete answer', 'Unverified model'].includes(error.message)) return 'invalid';
  }
  return 'unavailable';
}
export async function compete(
  log: RaceLog,
  provider: Runner,
  record?: (index: number, receipt: Receipt) => void,
): Promise<Failure | undefined> {
  for (;;) {
    const states = log.lanes.map((lane) => replay(log.level, log.clock, lane, log.alert));
    const absent = new Set(log.skipped?.map((s) => s.seat));
    if (log.lanes.length - absent.size < 2) return;
    const batch = states.flatMap((s, i) => (s.done || absent.has(i) ? [] : [i]));
    if (!batch.length) return;
    try {
      await provider.check(batch.map((i) => i + 1));
    } catch (error) {
      return { issue: guardIssue(error) ?? 'pricing', failed: batch };
    }
    const replies = await Promise.allSettled(
      batch.map(async (i) => {
        const { last, issue } = states[i],
          lane = log.lanes[i];
        const answer = await provider.reply(i + 1, instructions(last, issue, lane.length + 1));
        let plan;
        try {
          plan = parsePlan(answer.text);
          // A well-formed but poor plan still plays. replay() keeps its
          // legal prefix and allows the normal remaining planning turns.
        } catch {
          provider.invalidReply?.(i + 1, 'plan');
          throw Error('Invalid route');
        }
        const receipt = { model: answer.model, ms: answer.ms, plan };
        record?.(i, receipt);
        lane.push(receipt);
      }),
    );
    const failed: number[] = [];
    const missing: SkippedLane[] = [];
    let delay = 0;
    for (const [j, result] of replies.entries()) {
      if (result.status !== 'rejected') continue;
      const error = result.reason;
      const rateLimited = Number.isFinite(error?.retrySeconds) && error.retrySeconds > 0;
      if (rateLimited) delay = Math.max(delay, error.retrySeconds);
      // Blocked calls can resume explicitly. Bad responses are final even
      // if another seat in the same batch encountered a global guard.
      if (guardIssue(error) || rateLimited || /^(Unconfigured|Hedra HTTP (401|403))$/.test(error?.message)) {
        failed.push(batch[j]);
      } else missing.push({ seat: batch[j], reason: reason(error) });
    }
    const issue = batchGuardIssue(replies);
    if (
      failed.length + missing.length === batch.length &&
      log.lanes.every((l) => !l.length) &&
      missing.every((s) => s.reason === 'unavailable' || s.reason === 'timeout' || s.reason === 'http')
    ) {
      // A whole-provider outage pauses all lanes. There is no race to score.
      failed.splice(0, failed.length, ...batch);
    } else if (missing.length) (log.skipped ??= []).push(...missing);
    // A blocked last opponent could never restore a contest. Close the
    // race without offering a paid resume or inventing a submitted route.
    if (log.skipped && log.lanes.length - log.skipped.length < 2) {
      for (const seat of failed) log.skipped.push({ seat, reason: 'unavailable' });
      return;
    }
    if (issue) return { issue, failed };
    if (delay) return { issue: 'rate', failed, retryAt: Date.now() + 1000 * delay };
    if (failed.length) return { issue: 'offline', failed };
  }
}
export function blankLog(level: number, clock: number, alert = false, count = hedraHeistModels.length): RaceLog {
  return { level, clock, alert, lanes: Array.from({ length: count }, () => []) };
}
