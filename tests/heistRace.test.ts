import { HedraGuardError } from '../operator/hedraGuard';
import { expect, it, vi } from 'vitest';
import { begin, moves, step, patrols, maps, type Run } from '../src/heist';
import { parsePlan, replay, finishHeist, events, type HeistCommand } from '../src/heistRace';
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
