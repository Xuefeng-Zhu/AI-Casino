import { maps, patrols, guards, moves, forecast, type Run } from '../src/heist';
import { maxPlans, parsePlan, replay, seats, type RaceLog, type Receipt } from '../src/neonHeist';
import type { neonProvider } from './spyNeon';

export function instructions(r: Run, issue: string, attempt: number) {
  const m = maps[r.level];
  const grid = Array.from({ length: 6 }, (_, y) =>
    Array.from({ length: 7 }, (_, x) => {
      const id = y * 7 + x;
      return m.walls.includes(id) ? '##' : String(id).padStart(2, '0');
    }).join(' '),
  );
  const data = {
    grid,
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
Before each move each guard is at its cycle[guardClock % cycle length]. The clock advances by 1 unless frozen. Lose ONE hp if the destination equals any guard position before OR after that tick, unless cloaked. At zero hp you lose even on exit. Starting a move on a guard is safe if your destination is safe.
Use your skills tactically. Each is optional, once per game. Cloak protects you for the activating move and the next move. Freeze holds the guard clock still for the activating move and the next move; stationary guards are still dangerous. You may not activate both on the same move.
Output ONLY JSON {"route":[tile IDs as integers],"cloak":0,"freeze":0}. Replace 0 with the 1-based move index in THIS route to activate that skill, 0 means unused. First array entry is your next destination, NOT current position unless waiting. Do not pad. End at exit with diamond. Time-limited puzzle. Pick a direct path and use powers for the riskiest crossings. Give a best effort immediately without exhaustive search or proof. Illegal moves halt your plan; any remaining attempt starts solely from the actual reached state.`;
  return { system, data };
}
export type Runner = ReturnType<typeof neonProvider>;
export type Failure = { issue: 'model' | 'rate' | 'pricing'; failed: number[]; retryAt?: number };
export async function compete(
  log: RaceLog,
  provider: Runner,
  record?: (index: number, receipt: Receipt) => void,
): Promise<Failure | undefined> {
  for (;;) {
    const states = log.lanes.map((lane) => replay(log.level, log.clock, lane, log.alert));
    const batch = states.flatMap((s, i) => (s.done ? [] : [i]));
    if (!batch.length) return;
    try {
      await provider.check(batch.map((i) => i + 1));
    } catch {
      return { issue: 'pricing', failed: batch };
    }
    const replies = await Promise.allSettled(
      batch.map(async (i) => {
        const { last, issue } = states[i],
          lane = log.lanes[i];
        const answer = await provider.reply(i + 1, instructions(last, issue, lane.length + 1));
        const receipt = { model: answer.model, ms: answer.ms, plan: parsePlan(answer.text) };
        record?.(i, receipt);
        lane.push(receipt);
      }),
    );
    const failed: number[] = [];
    let delay = 0;
    for (const [j, result] of replies.entries())
      if (result.status === 'rejected') {
        failed.push(batch[j]);
        const seconds = result.reason?.retrySeconds;
        if (Number.isFinite(seconds)) delay = Math.max(delay, seconds);
      }
    if (failed.length)
      return delay ? { issue: 'rate', failed, retryAt: Date.now() + 1000 * delay } : { issue: 'model', failed };
  }
}
export function blankLog(level: number, clock: number, alert = false): RaceLog {
  return { level, clock, alert, lanes: seats.map(() => []) };
}
