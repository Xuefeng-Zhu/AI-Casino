import { HedraGuardError } from '../operator/hedraGuard';
import { expect, it, vi } from 'vitest';
import { begin, moves, step, patrols, maps, type Run } from '../src/heist';
import { parsePlan, replay, racePaths, heistResult, finishHeist, events, type HeistCommand } from '../src/heistRace';
import { testLog, escapePlan } from './heistFixture';
import { blankLog, compete, instructions } from '../operator/heistPlanner';
import { createHeistTable } from '../operator/heistTable';

it('describes every corridor in both directions without inventing links or recommending a route', () => {
  for (const [level, map] of maps.entries()) {
    const start = begin(level);
    const { corridors, remainingGoals } = instructions(start, '', 1).data;
    expect(remainingGoals).toEqual([map.key, map.jewel, map.exit]);
    expect(instructions({ ...start, key: true, jewel: true }, '', 2).data.remainingGoals).toEqual([map.exit]);
    const links = corridors.flatMap((run) =>
      run.slice(1).flatMap((tile, i) => [
        [tile, run[i]],
        [run[i], tile],
      ]),
    );
    const legal = Array.from({ length: 42 }, (_, pos) =>
      map.walls.includes(pos)
        ? []
        : moves({ ...start, key: true, pos })
            .filter((n) => n !== pos)
            .map((n) => [pos, n]),
    ).flat();
    expect(links.sort()).toEqual(legal.sort());
  }
});

it('replays only submitted moves and uses actual escape turns, even after an alarm', () => {
  const { level, clock, alert, lanes } = testLog;
  const paths = lanes.map((l) => replay(level, clock, l, alert).path);
  expect(finishHeist(paths)).toEqual([0, 1, 2]);
  expect(events(paths[0], false).at(-1)?.event).toBe('Escaped');
  expect(paths[0].at(-1)?.turn).toBe(28);
  expect(finishHeist([[begin(0)], [begin(1)]])).toEqual([]);
});

it('stops before illegal movement or a repeated power, without inventing a replacement', () => {
  const rec = { model: 'test', ms: 1, plan: { route: [28, 13], freeze: 0, cloak: 1 } };
  const bad = replay(0, 0, [rec]);
  expect(bad.last.pos).toBe(28);
  expect(bad.issue).toMatch(/destination/);
  expect(replay(0, 0, [rec, rec]).issue).toMatch(/power/);
  expect(replay(0, 0, [rec, rec, rec]).done).toBe(true);
  expect(() => parsePlan('{"route":[2.5],"cloak":0,"freeze":0}')).toThrow();
});

it('fails closed on pricing and only asks a stalled model to plan from its own legal position', async () => {
  const log = blankLog(0, 0);
  const reply = vi.fn(async (seat: number) => ({
    model: 'test',
    ms: 1,
    text: JSON.stringify(seat === 2 ? { route: [35], cloak: 0, freeze: 0 } : escapePlan),
  }));
  const check = vi.fn(async () => {});
  check.mockRejectedValueOnce(Error());
  expect((await compete(log, { check, reply }))?.issue).toBe('pricing');
  expect(reply).not.toHaveBeenCalled();
  expect(await compete(log, { check, reply })).toBeUndefined();
  expect(log.lanes.map((l) => l.length)).toEqual([1, 3, 1]);
  expect(check).toHaveBeenLastCalledWith([2]);
  expect(reply).toHaveBeenLastCalledWith(
    2,
    expect.objectContaining({
      data: expect.objectContaining({ attempt: 3, state: expect.objectContaining({ turn: 2, position: 35 }) }),
    }),
  );
});

it('keeps successful routes when another model cannot reserve enough budget', async () => {
  const log = blankLog(0, 0);
  const check = vi.fn(async () => {});
  const reply = vi.fn(async () => ({ model: 'test', ms: 1, text: JSON.stringify(escapePlan) }));
  reply.mockRejectedValueOnce(new HedraGuardError('budget'));
  expect(await compete(log, { check, reply })).toEqual({ issue: 'budget', failed: [0] });
  expect(log.lanes.map((l) => l.length)).toEqual([0, 1, 1]);
  expect(await compete(log, { check, reply })).toBeUndefined();
  expect(check).toHaveBeenLastCalledWith([1]);
  expect(reply).toHaveBeenCalledTimes(4);
});

it('deduplicates starts, hides plans until all lanes finish, and respects retry-after', async () => {
  let now = Date.now();
  const reply = vi.fn(async (seat: number) => ({
    model: 'test',
    ms: 1,
    text: JSON.stringify(escapePlan),
  }));
  reply.mockRejectedValueOnce(Object.assign(Error(), { retrySeconds: 60 }));
  const go = createHeistTable({ check: async () => {}, reply }, () => now);
  const cmd: HeistCommand = { id: 'heistRace-' + crypto.randomUUID(), level: 0, clock: 0, alert: false, kind: 'start' };
  expect(go(cmd).status).toBe('running');
  expect(go(cmd)).not.toHaveProperty('log');
  expect(go({ ...cmd, clock: 2 })).toMatchObject({ issue: 'expired' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(go({ ...cmd, kind: 'retry' })).toMatchObject({ issue: 'rate' });
  expect(reply).toHaveBeenCalledTimes(3);
  now += 61000;
  go({ ...cmd, kind: 'retry' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(go(cmd).status).toBe('ready');
  expect(reply).toHaveBeenCalledTimes(4);
});

function solvable(level: number, clock: number) {
  const q: Run[] = [{ ...begin(level), alert: true, clock }];
  const seen = new Set<string>();
  for (const r of q) {
    const key = [r.pos, r.clock % 24, r.hp, r.key, r.jewel, r.cloak, r.freeze, r.hidden, r.frozen].join();
    if (seen.has(key)) continue;
    seen.add(key);
    for (const d of moves(r))
      for (const p of ['none', 'cloak', 'freeze'] as const) {
        if (p !== 'none' && !r[p]) continue;
        const next = step(r, d, p);
        if (next.status === 'won') return true;
        if (next.status === 'live') q.push(next);
      }
  }
  return false;
}
it.each(maps.map((_, i) => i))(
  'allows a real escape at all 24 high-alert starts in vault %i',
  (level) => {
    expect(patrols(begin(level))).toHaveLength(2);
    expect(patrols(step({ ...begin(level), alert: true }, begin(level).pos))).toHaveLength(3);
    for (let clock = 0; clock < 24; clock++) expect(solvable(level, clock)).toBe(true);
  },
  30000,
);

it('skips only failed models in a six-seat live table and never pays twice on poll or retry', async () => {
  const reply = vi.fn(async (seat: number) => {
    if (seat === 1) throw Error('Truncated');
    if (seat === 4) throw Object.assign(Error('private provider text'), { name: 'TimeoutError' });
    return { model: 'test' + seat, ms: 1, text: JSON.stringify(escapePlan) };
  });
  const go = createHeistTable({ check: async () => {}, reply }, Date.now, undefined, 6);
  const cmd: HeistCommand = { id: 'heistRace-' + crypto.randomUUID(), level: 0, clock: 0, alert: false, kind: 'start' };
  expect(go(cmd)).not.toHaveProperty('log');
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const kind of ['poll', 'retry', 'start'] as const) {
    const answer = go({ ...cmd, kind });
    if (answer.status !== 'ready') throw Error('Expected remaining models to race');
    const { log } = answer;
    expect(log.skipped).toEqual([
      { seat: 0, reason: 'truncated' },
      { seat: 3, reason: 'timeout' },
    ]);
    expect(log.lanes.map((l) => l.length)).toEqual([0, 1, 1, 0, 1, 1]);
    expect(JSON.stringify(log)).not.toContain('private');
    expect(finishHeist(racePaths(log))).toEqual([1, 2, 4, 5]);
  }
  expect(reply).toHaveBeenCalledTimes(6);
});
it('never asks for a paid retry of a malformed or HTTP-failed model while others finish', async () => {
  const log = blankLog(0, 0, false, 5);
  const reply = vi.fn(async (seat: number) => {
    if (seat === 3) throw Error('Hedra HTTP 502');
    return {
      model: 'seat' + seat,
      ms: 1,
      text:
        seat === 1
          ? 'not JSON'
          : JSON.stringify(
              seat === 2
                ? { route: ['bad data'], freeze: 0, cloak: 0 }
                : seat === 4
                  ? { route: [35], freeze: 0, cloak: 0 }
                  : escapePlan,
            ),
    };
  });
  const check = vi.fn(async () => {});
  expect(await compete(log, { check, reply })).toBeUndefined();
  expect(log.skipped).toEqual([
    { seat: 0, reason: 'invalid' },
    { seat: 1, reason: 'invalid' },
    { seat: 2, reason: 'http' },
  ]);
  expect(check.mock.calls).toEqual([[[1, 2, 3, 4, 5]], [[4]], [[4]]]);
  expect(log.lanes.map((l) => l.length)).toEqual([0, 0, 0, 3, 1]);
  expect(heistResult(racePaths(log), 4, 20)).toMatchObject({ count: 2, delta: 20, winners: [4] });
});
it('preserves earlier real receipts but excludes a lane whose next answer timed out', async () => {
  const log = blankLog(0, 0);
  let sent = false;
  const reply = vi.fn(async (seat: number) => {
    if (seat === 2 && sent) throw Error('Hedra timeout');
    if (seat === 2) sent = true;
    return {
      model: 's' + seat,
      ms: 1,
      text: JSON.stringify(seat === 2 ? { route: [35], freeze: 0, cloak: 0 } : escapePlan),
    };
  });
  expect(await compete(log, { check: async () => {}, reply })).toBeUndefined();
  expect(log.lanes[1]).toHaveLength(1);
  expect(log.skipped).toEqual([{ seat: 1, reason: 'timeout' }]);
  expect(racePaths(log)[1]).toEqual([]);
  expect(reply).toHaveBeenCalledTimes(4);
});
it('does not start another billable batch with fewer than two competitors', async () => {
  const log = blankLog(0, 0);
  const reply = vi.fn(async (seat: number) => ({
    model: 's' + seat,
    ms: 1,
    text: seat === 2 ? JSON.stringify({ route: [35], cloak: 0, freeze: 0 }) : 'invalid',
  }));
  expect(await compete(log, { check: async () => {}, reply })).toBeUndefined();
  expect(reply).toHaveBeenCalledTimes(3);
  expect(heistResult(racePaths(log), 1, 50)).toEqual({ winners: [], count: 1, voided: true, delta: 0 });
  expect(heistResult([[], [], []], 1, 50)).toEqual({ winners: [], count: 0, voided: true, delta: 0 });
});
it('pauses on total outages and never turns a guarded failure into a skipped race', async () => {
  const outage = blankLog(0, 0);
  const offline = vi.fn(async () => {
    throw Error('Hedra transport unavailable');
  });
  expect(await compete(outage, { check: async () => {}, reply: offline })).toMatchObject({ issue: 'offline' });
  expect(outage.skipped).toBeUndefined();
  for (const issue of ['ledger', 'pricing', 'budget'] as const) {
    const log = blankLog(0, 0);
    const reply = vi.fn(async (seat: number) => {
      if (seat === 1) throw Error('Truncated');
      if (seat === 2) throw new HedraGuardError(issue);
      return { model: 'test', ms: 1, text: JSON.stringify(escapePlan) };
    });
    expect(await compete(log, { check: async () => {}, reply })).toMatchObject({ issue });
    expect(log.skipped).toEqual([{ seat: 0, reason: 'truncated' }]);
    expect(log.lanes[2]).toHaveLength(1);
  }
});
it('preserves original seat numbers and adjusts a six-seat payout to the four actual starters', () => {
  const first = racePaths(testLog)[0];
  const other = [begin(0)];
  const paths = [[], other, [], other, other, first];
  expect(heistResult(paths, 5, 20)).toEqual({ count: 4, winners: [5], voided: false, delta: 60 });
  expect(heistResult(paths, 0, 20).delta).toBe(0);
  expect(heistResult(paths, 2, 20).delta).toBe(0);
  expect(heistResult(paths, 3, 20).delta).toBe(-20);
  expect(heistResult([[], first, first], 1, 20).delta).toBe(0);
  expect(heistResult([[], other, other], 2, 20).delta).toBe(0);
});

it('keeps the real prefix of valid submissions with poor moves and allows normal replanning', async () => {
  const log = blankLog(0, 0);
  let attempts = 0;
  const reply = vi.fn(async (seat: number) => {
    const plan =
      seat !== 2
        ? escapePlan
        : ++attempts === 1
          ? { route: [28, 13], freeze: 0, cloak: 0 }
          : { ...escapePlan, route: escapePlan.route.slice(1) };
    return { model: 'seat' + seat, ms: 1, text: JSON.stringify(plan) };
  });
  expect(await compete(log, { check: async () => {}, reply })).toBeUndefined();
  expect(log.skipped).toBeUndefined();
  expect(log.lanes[1]).toHaveLength(2);
  expect(racePaths(log)[1][1].pos).toBe(28);
  expect(reply).toHaveBeenNthCalledWith(
    4,
    2,
    expect.objectContaining({
      data: expect.objectContaining({
        previousProblem: 'Illegal destination 13',
        state: expect.objectContaining({ position: 28, turn: 1 }),
      }),
    }),
  );
});

it('never starts a paid batch when restoring a previously busy request by polling', async () => {
  const reply = vi.fn(async () => ({ model: 'm', ms: 1, text: JSON.stringify(escapePlan) }));
  const run = createHeistTable({ check: async () => {}, reply });
  const cmd: HeistCommand = { id: 'heistRace-' + crypto.randomUUID(), kind: 'start', level: 0, clock: 0, alert: false };
  const second = { ...cmd, id: 'heistRace-' + crypto.randomUUID() };
  run(cmd);
  expect(run(second)).toMatchObject({ issue: 'busy' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(run({ ...second, kind: 'poll' })).toMatchObject({ issue: 'busy' });
  expect(reply).toHaveBeenCalledTimes(3);
});

it.each(['rate', 'ledger', 'pricing', 'budget'] as const)(
  'excludes a truncated lane from manual recovery after %s',
  async (issue) => {
    let now = Date.now();
    const calls = [0, 0, 0];
    const reply = vi.fn(async (seat: number) => {
      calls[seat - 1]++;
      if (seat === 1) throw Error('Truncated');
      if (seat === 2 && calls[1] === 1)
        throw issue === 'rate' ? Object.assign(Error('Rate limit'), { retrySeconds: 10 }) : new HedraGuardError(issue);
      return { model: 's' + seat, ms: 1, text: JSON.stringify(escapePlan) };
    });
    const go = createHeistTable({ check: async () => {}, reply }, () => now);
    const cmd: HeistCommand = {
      id: 'heistRace-' + crypto.randomUUID(),
      kind: 'start',
      level: 0,
      clock: 0,
      alert: false,
    };
    go(cmd);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const skipped = [{ seat: 0, reason: 'truncated' }];
    expect(go({ ...cmd, kind: 'poll' })).toMatchObject({ status: 'failed', issue, failed: [1], skipped });
    expect(calls).toEqual([1, 1, 1]);
    now += 11000;
    expect(go({ ...cmd, kind: 'retry' }).status).toBe('running');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(go({ ...cmd, kind: 'poll' })).toMatchObject({ status: 'ready', log: { skipped } });
    expect(calls).toEqual([1, 2, 1]);
  },
);

it('voids the race when resuming a rate-limited last seat could not create a contest', async () => {
  const reply = vi.fn(async (seat: number) => {
    if (seat === 3) throw Object.assign(Error('Rate limit'), { retrySeconds: 10 });
    throw Error('Truncated');
  });
  const run = createHeistTable({ check: async () => {}, reply });
  const cmd: HeistCommand = { id: 'heistRace-' + crypto.randomUUID(), kind: 'start', level: 0, clock: 0, alert: true };
  run(cmd);
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const kind of ['poll', 'retry'] as const) {
    const result = run({ ...cmd, kind });
    if (result.status !== 'ready') throw Error('Expected a void race');
    expect(result.log.skipped).toHaveLength(3);
    expect(heistResult(racePaths(result.log), 2, 10)).toMatchObject({ voided: true, delta: 0 });
  }
  expect(reply).toHaveBeenCalledTimes(3);
});
