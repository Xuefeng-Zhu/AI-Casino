import { expect, it, vi } from 'vitest';
import { checkStrategy, runBenchmark, type BenchmarkIO } from '../operator/heistBenchmark';
import {
  maxTasks,
  repairRounds,
  sanitizePractice,
  trainClocks,
  inferenceCalls,
  testTrials,
  trainingTrials,
  type BenchmarkProgress,
} from '../src/heistBenchmark';
import { hedraHeistModels, sandboxModels } from '../src/hedraRoster';
import { replay } from '../src/heistRace';
import { escapePlan } from './heistFixture';

const options = { level: 0, alert: false };
const failed = { route: [6, 30, 35], cloak: 0, freeze: 0 }; // Illegal jump from exit to key.
// One fixture for each patrol phase. The engine must independently replay them.
function escape(clock: number) {
  const powers: Record<number, number[]> = {
    0: [0, 1],
    2: [13, 15],
    5: [0, 0],
    1: [5, 7],
    4: [0, 0],
    7: [0, 1],
  };
  const [cloak, freeze] = powers[clock];
  return { route: clock === 4 ? [35, ...escapePlan.route] : escapePlan.route, cloak, freeze };
}

function fixture(models = hedraHeistModels) {
  const progress = vi.fn<(p: BenchmarkProgress) => void>();
  const ask = vi.fn<BenchmarkIO['ask']>(async (seat, kind, { data }) => {
    const model = models[seat - 1].id;
    if (kind !== 'direct')
      return {
        model,
        ms: 2,
        text: '```javascript\nfunction decide(board) { throw Error("fixture-' + seat + '-' + kind + '"); }\n```',
      };
    const clock = (data as { state: { guardClock: number } }).state.guardClock;
    return { model, ms: 1, text: JSON.stringify(seat === 1 ? escape(clock) : failed) };
  });
  const simulate = vi.fn<BenchmarkIO['simulate']>(async (seat, code, states, draft) =>
    (draft ? [code, draft] : [code]).flatMap((src) =>
      states.map(({ state: { guardClock } }) => {
        const training = src.includes('-write');
        if (training && seat === 2) return { plan: null, ms: 2 };
        const practice = [0, 2, 5].includes(guardClock);
        const won = practice ? !training : training || seat === 2 || (seat === 3 && guardClock === 7);
        const plan = won ? escape(guardClock) : failed;
        return {
          plan: { ...plan, status: 'won', model: 'fake-id', key: true, jewel: true, comment: 'raw-output' },
          ms: 3,
        };
      }),
    ),
  );
  return { ask, simulate, progress };
}

it('scores paired escapes from legal moves alone, without trusting a strategy or leaking its code', async () => {
  const io = fixture();
  const result = await runBenchmark(options, io);
  expect(io.ask).toHaveBeenCalledTimes(15);
  expect(io.simulate).toHaveBeenCalledTimes(hedraHeistModels.length * 3);
  expect(result.rows.map((r) => r.model)).toEqual(hedraHeistModels.map((m) => m.id));
  expect(result.rows).toMatchObject([
    { trials: 3, directWins: 3, sandboxWins: 0, directOnly: 3, sandboxOnly: 0, deltaPP: -100, trainingWins: 0 },
    {
      trials: 3,
      directWins: 0,
      sandboxWins: 3,
      directOnly: 0,
      sandboxOnly: 3,
      deltaPP: 100,
      trainingWins: 0,
      trainingInvalid: 3,
    },
    { trials: 3, directWins: 0, sandboxWins: 1, directOnly: 0, sandboxOnly: 1, deltaPP: 33.3 },
  ]);
  expect(result.total).toEqual({
    trials: 9,
    directWins: 3,
    sandboxWins: 4,
    directOnly: 3,
    sandboxOnly: 4,
    deltaPP: 11.1,
  });
  for (const log of [...result.direct, ...result.sandbox]) {
    expect(log.lanes).toHaveLength(hedraHeistModels.length);
    log.lanes.forEach((lane, i) => {
      expect(lane).toHaveLength(1);
      expect(lane[0].model).toBe(hedraHeistModels[i].id);
      const { last, issue } = replay(log.level, log.clock, lane, log.alert);
      if (issue) {
        expect(issue).toContain('Illegal destination');
        expect(last.turn).toBe(0);
      } else expect(last.status).toBe('won');
    });
  }
  expect(JSON.stringify(result)).not.toMatch(/fixture-|decide\(|fake-id|raw-output/);
  const progress = io.progress.mock.calls.map(([p]) => p);
  expect([...new Set(progress.map((p) => p.stage))]).toEqual(['direct', 'write', 'train', 'revise', 'test']);
  const total = inferenceCalls + maxTasks;
  expect(progress.at(-1)).toEqual({ stage: 'test', completed: total, total });
  expect(progress.every((p, i) => p.completed <= total && (!i || p.completed >= progress[i - 1].completed))).toBe(true);
});

it('freezes revisions before testing, separates clocks and limits feedback to each author', async () => {
  const io = fixture();
  const { direct, sandbox } = await runBenchmark(options, io);
  const clocks = direct.map((d) => d.clock);
  expect(new Set(clocks).size).toBe(testTrials);
  expect(sandbox.map((d) => d.clock)).toEqual(clocks);
  for (let seat = 1; seat <= hedraHeistModels.length; seat++) {
    const calls = io.ask.mock.calls.filter(([s]) => s === seat);
    expect(calls.map(([, k]) => k)).toEqual(['direct', 'direct', 'direct', 'write', 'revise']);
    const runs = io.simulate.mock.calls.filter(([s]) => s === seat);
    const train = runs[0][2].map((s) => s.state.guardClock);
    expect(new Set(train).size).toBe(trainingTrials);
    expect(train.every((c) => !clocks.includes(c))).toBe(true);
    expect(runs[2][2]).toEqual(calls.slice(0, testTrials).map(([, , turn]) => turn.data));
    expect(runs[0][1]).toContain('fixture-' + seat + '-write');
    expect(runs[1][1]).toContain('fixture-' + seat + '-revise');
    expect(runs[0][1]).not.toContain('```');
    const { system, data } = calls[testTrials][2];
    expect(system).toContain('decide(board)');
    expect(system).not.toContain('Output ONLY JSON');
    expect(data).toEqual({ trainingClocks: train, exampleBoard: runs[0][2][0] });
    const rev = calls[testTrials + 1][2].data as { training: { clock: number; issue: string }[] };
    expect(rev.training.map((r) => r.clock)).toEqual(train);
    expect(rev).toMatchObject({ previousFunction: runs[0][1] });
    if (seat === 2) expect(rev.training.every((r) => /malformed/.test(r.issue))).toBe(true);
    expect(JSON.stringify(rev)).not.toContain('raw-output');
    expect(JSON.stringify(rev)).not.toContain('"practice":');
  }
  expect(Math.max(...io.ask.mock.invocationCallOrder)).toBeLessThan(io.simulate.mock.invocationCallOrder[6]);
});

it('uses the selected map and alert level in both arms for every seat', async () => {
  const io = fixture();
  const result = await runBenchmark({ level: 2, alert: true }, io);
  for (const log of [...result.direct, ...result.sandbox]) expect(log).toMatchObject({ level: 2, alert: true });
  for (const [, , states] of io.simulate.mock.calls) {
    for (const board of states) {
      expect(board.patrolCycles).toHaveLength(3);
      expect(board.remainingGoals).toEqual([3, 0, 35]);
      expect(board.maxPlans).toBe(1);
    }
  }
});

it('rejects invalid setup, foreign models, and malformed direct output before any script runs', async () => {
  const io = fixture();
  await expect(runBenchmark({ ...options, level: -1 }, io)).rejects.toThrow('map');
  expect(io.ask).not.toHaveBeenCalled();
  io.ask.mockResolvedValueOnce({ model: 'other', text: 'fake', ms: 2 });
  await expect(runBenchmark(options, io)).rejects.toThrow('Unverified model');
  io.ask.mockResolvedValueOnce({ model: hedraHeistModels[0].id, text: 'malformed-secret', ms: 2 });
  await expect(runBenchmark(options, io)).rejects.toThrow('Invalid direct plan');
  expect(io.simulate).not.toHaveBeenCalled();
});

it('never turns partial or missing remote responses into scored losses', async () => {
  const io = fixture();
  io.simulate.mockRejectedValueOnce(Error('Sandbox stopped'));
  await expect(runBenchmark(options, io)).rejects.toThrow('Sandbox stopped');
  expect(io.ask.mock.calls.some(([, kind]) => kind === 'revise')).toBe(false);
  io.simulate.mockResolvedValueOnce([]);
  await expect(runBenchmark(options, io)).rejects.toThrow('Incomplete simulation');
  io.simulate.mockImplementation(async (_, __, states) => states.map(() => ({ ms: 1, plan: undefined })));
  await expect(runBenchmark(options, io)).rejects.toThrow('Incomplete simulation');
});

it('counts unusable model decisions without inventing moves or dropping hard cases', async () => {
  const io = fixture();
  io.simulate.mockImplementation(async (_, __, states, draft) =>
    (draft ? [...states, ...states] : states).map(({ state }, i) => ({
      ms: 1,
      plan: i % 3 === 0 ? null : i % 3 === 1 ? { route: [1, 0.2], cloak: 1, freeze: 0 } : escape(state.guardClock),
    })),
  );
  const result = await runBenchmark(options, io);
  expect(result.sandbox[0].lanes).toEqual([[], [], []]);
  expect(result.sandbox[1].lanes).toEqual([[], [], []]);
  expect(result.sandbox[2].lanes.every((lane) => lane.length === 1)).toBe(true);
  expect(result.rows.every((row) => row.trainingInvalid === 2 && row.sandboxInvalid === 2)).toBe(true);
  expect(result.total).toMatchObject({ sandboxWins: 3, trials: 9, deltaPP: 0 });
});

it('enforces a byte limit before sending source for remote execution', async () => {
  const io = fixture();
  const ask = io.ask.getMockImplementation()!;
  io.ask.mockImplementation(async (...args) => {
    const res = await ask(...args);
    return args[1] === 'write' ? { ...res, text: '字'.repeat(4097) } : res;
  });
  await expect(runBenchmark(options, io)).rejects.toThrow('Invalid sandbox plan');
  expect(io.simulate).not.toHaveBeenCalled();
});

it('compares the frozen original and repaired code on identical unseen patrols, including regressions', async () => {
  const io = fixture();
  const r = await runBenchmark(options, io);
  expect(r.draft.map((l) => l.clock)).toEqual(r.sandbox.map((l) => l.clock));
  expect(r.rows.map((s) => [s.draftWins, s.draftInvalid, s.repairDeltaPP])).toEqual([
    [3, 0, -100],
    [0, 3, 100],
    [3, 0, -66.7],
  ]);
  for (const [seat, , states, draft] of io.simulate.mock.calls.slice(6)) {
    expect(draft).toContain('fixture-' + seat + '-write');
    expect(states.map((s) => s.state.guardClock)).toEqual([1, 4, 7]);
  }
  const broken = fixture();
  const sim = broken.simulate.getMockImplementation()!;
  broken.simulate.mockImplementation(async (seat, code, states) => sim(seat, code, states));
  await expect(runBenchmark(options, broken)).rejects.toThrow('Incomplete simulation');
});

it('sends only the author its practice error location, illegal move, and verified collision replay', async () => {
  const io = fixture();
  const sim = io.simulate.getMockImplementation()!;
  io.simulate.mockImplementation(async (seat, code, states, draft) => {
    if (draft || seat !== 1) return sim(seat, code, states, draft);
    return [
      {
        ms: 2,
        plan: null,
        diagnostic: { kind: 'syntax', message: 'SyntaxError: Expression expected', line: 8, column: 19 },
      },
      { ms: 1, plan: failed },
      {
        ms: 3,
        plan: {
          route: [28, 21, 14, 15, 16, 17, 18, 19, 20, 19, 18, 17, 16, 17, 18, 19, 20, 19, 18, 17, 16],
          cloak: 0,
          freeze: 0,
        },
      },
    ];
  });
  const r = await runBenchmark(options, io);
  const calls = io.ask.mock.calls.filter(([, kind]) => kind === 'revise');
  const { training } = calls[0][2].data as { training: Record<string, unknown>[] };
  expect(calls[0][2].data).toMatchObject({ mode: 'optimize', bestRound: 0 });
  expect(training[0]).toMatchObject({
    clock: 0,
    cause: 'syntax',
    diagnostic: { kind: 'syntax', message: 'SyntaxError: Expression expected', line: 8, column: 19 },
  });
  expect(training[1]).toMatchObject({
    clock: 2,
    cause: 'illegal',
    replay: { visited: [35], rejectedTile: 6, nextLegal: [35, 28, 36] },
  });
  expect(training[2]).toMatchObject({
    clock: 5,
    cause: 'caught',
    replay: {
      hits: expect.arrayContaining([
        expect.objectContaining({ hp: 0, before: expect.any(Array), after: expect.any(Array) }),
      ]),
    },
  });
  expect(r.rows[0].trainingIssues).toEqual(['runtime', 'illegal', 'caught']);
  const history = r.rows[0].history!;
  expect(history[0]).toMatchObject({ syntax: 'passed', invalid: 1, retained: true });
  expect(history[0].practice?.[0]).toEqual({ clock: 0, plan: null, fault: 'runtime', line: 8, column: 19 });
  expect(history[0].practice?.[1]).toEqual({ clock: 2, plan: failed });
  expect(history[0].practice?.[2].plan?.route).toHaveLength(21);
  expect(history[1]).toMatchObject({ mode: 'optimize', baseRound: 0, retained: false });
  expect(JSON.stringify([r, ...calls.filter(([s]) => s !== 1)])).not.toContain('Expression expected');
});

it('ranks mixed practice runs by escapes then invalid count, and skips a fully unparseable remote version', async () => {
  const io = fixture();
  const simulate = io.simulate.getMockImplementation()!;
  const diagnostic = { kind: 'syntax' as const, message: 'SyntaxError: Unexpected token', line: 2, column: 3 };
  io.simulate.mockImplementation(async (seat, code, states, draft) => {
    if (states[0].state.guardClock !== 0) return simulate(seat, code, states, draft);
    return states.map(({ state: { guardClock: c } }) => {
      if (code.includes('-write') && (seat === 3 || c === 0)) return { plan: null, ms: 1, diagnostic };
      const won = code.includes('-write') || seat !== 1;
      return { plan: won && c !== 0 ? escape(c) : failed, ms: 1 };
    });
  });
  const report = await runBenchmark(options, io);
  const [moreWins, fewerInvalid, rejected] = report.rows;
  expect(moreWins).toMatchObject({ bestRound: 0, trainingWins: 2, trainingInvalid: 1, draftWins: 3, sandboxWins: 3 });
  expect(moreWins.history?.map((h) => h.retained)).toEqual([true, false, false, false]);
  expect(fewerInvalid).toMatchObject({ bestRound: 1, trainingWins: 2, trainingInvalid: 1 });
  expect(fewerInvalid.history?.[1]).toMatchObject({ mode: 'optimize', wins: 2, invalid: 0, retained: true });
  expect(rejected).toMatchObject({ bestRound: 1, draftInvalid: 3, trainingIssues: ['syntax'] });
  expect(rejected.history?.[0]).toMatchObject({ syntax: 'failed', invalid: 3, retained: false });
  expect(rejected.history?.[0].practice).toEqual(
    trainClocks.map((clock) => ({ clock, plan: null, fault: 'syntax', line: 2, column: 3 })),
  );
  expect(rejected.history?.[1]).toMatchObject({ mode: 'syntax', baseRound: 0, retained: true });
  expect(report.draft.every((log) => !log.lanes[2].length)).toBe(true);
  expect(JSON.stringify(report)).not.toContain('SyntaxError');
});

it('rejects invalid programs without executing them and pinpoints malformed code for syntax-only repairs', async () => {
  expect(checkStrategy('function decide(b){const x=1;const x=2;}')).toMatchObject({ kind: 'syntax' });
  for (const s of ['function f(){}', 'function decide(){};run()', 'async function decide(){}', 'function* decide(){}'])
    expect(checkStrategy(s)?.kind).toBe('syntax');
  expect(checkStrategy('function decide(){throw Error("do not execute");};')).toBeUndefined();
  const io = fixture();
  const ask = io.ask.getMockImplementation()!;
  io.ask.mockImplementation(async (...args) => {
    const res = await ask(...args);
    return args[1] === 'write' ? { ...res, text: 'function decide(b){\nreturn (;)\n}' } : res;
  });
  const result = await runBenchmark(options, io);
  expect(io.simulate.mock.calls.every(([, code, , , first]) => !code.includes('(;') && !first)).toBe(true);
  for (const call of io.ask.mock.calls.filter(([, k]) => k === 'revise')) {
    expect(call[2].system).toContain('Syntax repair only');
    expect(call[2].data).toMatchObject({
      round: 1,
      mode: 'syntax',
      errorWindow: { before: 'return (', atAndAfter: ';)' },
      training: expect.arrayContaining([
        expect.objectContaining({ diagnostic: expect.objectContaining({ line: 2, column: 9 }) }),
      ]),
    });
  }
  expect(result.rows[1]).toMatchObject({ bestRound: 1, firstWins: 3, draftInvalid: 3, draftWins: 0 });
  expect(result.draft.every((log) => log.lanes.every((l) => !l.length))).toBe(true);
  expect(result.rows[1].history?.map((h) => h.syntax)).toEqual(['failed', 'passed']);
  expect(result.rows[1].history?.[0].practice).toEqual(
    trainClocks.map((clock) => ({ clock, plan: null, fault: 'syntax', line: 2, column: 9 })),
  );
  expect(result.rows[1].history?.[1].baseRound).toBe(0);
});

it('keeps the practice champion through regressions and ties, and bases further optimization on it', async () => {
  const io = fixture(),
    ask = io.ask.getMockImplementation()!;
  io.ask.mockImplementation(async (...args) => {
    const a = await ask(...args);
    if (args[1] === 'direct') return a;
    return { ...a, text: 'function decide(){return ' + ((args[2].data as { round: number }).round ?? 0) + '}' };
  });
  io.simulate.mockImplementation(async (_, code, states, draft, first) =>
    [code, draft, first].flatMap((src) =>
      src
        ? states.map(({ state: { guardClock: c } }) => {
            const r = Number(src.at(-2)),
              practice = [0, 2, 5].includes(c);
            const win = practice ? c === 0 || ((r === 1 || r === 3) && c === 2) : r === 0;
            return { ms: 1, plan: win ? escape(c) : failed };
          })
        : [],
    ),
  );
  const report = await runBenchmark(options, io);
  expect(io.ask).toHaveBeenCalledTimes(inferenceCalls);
  expect(io.simulate).toHaveBeenCalledTimes(maxTasks);
  const row = report.rows[0];
  expect(row.history?.map((h) => [h.wins, h.retained])).toEqual([
    [1, true],
    [2, true],
    [1, false],
    [2, false],
  ]);
  expect(row).toMatchObject({ bestRound: 1, draftWins: 3, firstWins: 0, sandboxWins: 0 });
  expect(row.history?.[0]).not.toHaveProperty('baseRound');
  expect(row.history?.map((h) => h.baseRound)).toEqual([undefined, 0, 1, 1]);
  for (const v of row.history!) {
    const wins = v.practice!.filter(({ clock, plan }) => {
      if (!plan) return false;
      const { last } = replay(report.level, clock, [{ model: row.model, ms: 1, plan }], report.alert);
      return last.status === 'won' && last.jewel;
    });
    expect(wins).toHaveLength(v.wins);
    expect(v.practice!.map((c) => c.clock)).toEqual([0, 2, 5]);
  }
  expect(row.history?.[3].practice?.[2]).toEqual({ clock: 5, plan: failed });
  expect(report.first).toEqual(report.sandbox);
  expect(io.ask.mock.calls.at(-1)?.[2].data).toMatchObject({
    round: 3,
    bestRound: 1,
    previousFunction: 'function decide(){return 1}',
  });
  expect(io.simulate.mock.calls.at(-1)?.slice(3)).toEqual(['function decide(){return 0}', undefined]);
});

it('reuses a perfect draft, never re-runs a duplicate and never deploys a cut-off revision', async () => {
  const io = fixture(),
    ask = io.ask.getMockImplementation()!;
  io.ask.mockImplementation(async (...args) => {
    const a = await ask(...args);
    if (args[1] === 'direct') return a;
    if (args[0] === 3 || (args[1] === 'revise' && args[0] === 2)) return { ...a, text: '', truncated: true };
    return a;
  });
  io.simulate.mockImplementation(async (seat, _, states) =>
    states.map(({ state: { guardClock: c } }) => ({ plan: seat === 1 ? escape(c) : failed, ms: 1 })),
  );
  const r = await runBenchmark(options, io);
  expect(io.ask.mock.calls.filter(([i, k]) => i === 1 && k === 'revise')).toHaveLength(0);
  expect(io.simulate.mock.calls.filter(([i]) => i === 3)).toHaveLength(0);
  expect(r.rows[0]).toMatchObject({ bestRound: 0, draftWins: 3, firstWins: 3, sandboxWins: 3 });
  expect(r.rows[1]).toMatchObject({ bestRound: 0, firstWins: 0 });
  expect(r.rows[2]).toMatchObject({ bestRound: -1, draftInvalid: 3, sandboxInvalid: 3, sandboxIssues: ['truncated'] });
  expect(r.rows[2].history).toHaveLength(repairRounds + 1);
  expect(r.rows[1].history?.map((h) => h.baseRound)).toEqual([undefined, 0, 1, 2]);
  for (const v of r.rows[2].history!)
    expect(v.practice).toEqual(trainClocks.map((clock) => ({ clock, plan: null, fault: 'truncated' })));
  expect(r.first?.every((l) => !l.lanes[2].length)).toBe(true);
});

it('compares three distinct programs only after the second repair wins practice', async () => {
  const io = fixture(),
    ask = io.ask.getMockImplementation()!;
  io.ask.mockImplementation(async (...args) => {
    const a = await ask(...args);
    return args[1] === 'revise'
      ? { ...a, text: 'function decide(){return ' + (args[2].data as { round: number }).round + '}' }
      : a;
  });
  io.simulate.mockImplementation(async (_, code, states, draft, first) =>
    [code, draft, first].flatMap((src) =>
      src
        ? states.map(({ state: { guardClock: c } }) => {
            const win = src.endsWith('2}') || (src.endsWith('1}') && [0, 4].includes(c));
            return { ms: 1, plan: win ? escape(c) : failed };
          })
        : [],
    ),
  );
  const report = await runBenchmark(options, io);
  expect(report.rows[0]).toMatchObject({ bestRound: 2, draftWins: 0, firstWins: 1, sandboxWins: 3 });
  expect(io.simulate.mock.calls.at(-1)?.[4]).toBe('function decide(){return 1}');
  expect(report.first?.[1].lanes[0][0].plan).toEqual(escape(4));
});

it('records self-contained practice evidence, isolates each author, and reuses duplicated attempts', async () => {
  const io = fixture();
  const ask = io.ask.getMockImplementation()!;
  io.ask.mockImplementation(async (...args) => {
    const r = await ask(...args);
    if (args[1] === 'direct') return r;
    return { ...r, text: args[0] === 3 ? 'function wrong(){}' : 'function decide(){return 1}' };
  });
  io.simulate.mockImplementation(async (seat, _, states) =>
    states.map(({ state: { guardClock } }) => {
      if (seat === 1) {
        return {
          ms: 1,
          plan: null,
          diagnostic: {
            kind: 'runtime',
            fault: 'reference',
            line: 3,
            column: 8,
            message: 'private-variable-name',
          },
        };
      }
      return { ms: 1, plan: { ...failed, route: [guardClock], raw: 'fake-field' } };
    }),
  );
  const result = await runBenchmark(options, io);
  expect(io.simulate).toHaveBeenCalledTimes(4); // one practice + one test per valid program
  for (const [i, row] of result.rows.entries()) {
    for (const round of row.history!) {
      expect(round.practice).toEqual(
        trainClocks.map((clock) => {
          if (i === 0) return { clock, plan: null, fault: 'reference', line: 3, column: 8 };
          if (i === 1) return { clock, plan: { route: [clock], cloak: 0, freeze: 0 } };
          return { clock, plan: null, fault: 'entry' };
        }),
      );
    }
  }
  expect(JSON.stringify(result)).not.toMatch(/private-variable-name|fake-field|function wrong|function decide/);
  expect(JSON.stringify(io.ask.mock.calls.filter(([seat]) => seat !== 1))).not.toContain('private-variable-name');
});

it('strips all non-evidence fields on import, rejects unsafe plans and requires the exact training clocks', () => {
  const raw = [
    { clock: 5, plan: { ...failed, route: [-1, 42], code: 'hidden' }, fault: 'route', line: 7 },
    { clock: 0, plan: null, fault: 'property', line: 123, column: 8, message: 'hidden' },
    { clock: 2, plan: null, fault: '__proto__', line: 12289, column: 2, text: 'hidden' },
  ];
  expect(sanitizePractice(raw)).toEqual([
    { clock: 0, plan: null, fault: 'property', line: 123, column: 8 },
    { clock: 2, plan: null },
    { clock: 5, plan: { route: [-1, 42], cloak: 0, freeze: 0 } },
  ]);
  for (const column of [NaN, 0, -1, 12.1, 12289, '1']) {
    const cleaned = sanitizePractice([raw[0], { ...raw[1], column }, raw[2]]);
    expect(cleaned?.[0]).toEqual({ clock: 0, plan: null, fault: 'property', line: 123 });
  }
  for (const value of [undefined, null, {}, raw.slice(0, 2), [...raw, raw[0]], [raw[1], raw[1], raw[2]]])
    expect(sanitizePractice(value)).toBeUndefined();
  for (const clock of [1, 4, 7, '5', NaN])
    expect(sanitizePractice([{ ...raw[0], clock }, raw[1], raw[2]])).toBeUndefined();
  for (const plan of [
    undefined,
    {},
    { ...failed, freeze: 37 },
    { ...failed, cloak: -1 },
    ...[[], [1.1], ['hidden'], Array(3), Array(37).fill(1), [Number.MAX_SAFE_INTEGER + 1]].map((route) => ({
      ...failed,
      route,
    })),
  ])
    expect(sanitizePractice([{ ...raw[0], plan }, raw[1], raw[2]])).toBeUndefined();
});

it('rejects unsupported benchmark lineups before inference and refuses wrong-seat replies', async () => {
  const io = fixture();
  const ids = sandboxModels.slice(-3).map((m) => m.id);
  for (const modelIds of [[], [ids[0], ids[0], ids[1]], ['other', ids[1], ids[2]]]) {
    await expect(runBenchmark({ ...options, modelIds }, io)).rejects.toThrow('Invalid benchmark lineup');
  }
  expect(io.ask).not.toHaveBeenCalled();
  await expect(runBenchmark({ ...options, modelIds: ids }, io)).rejects.toThrow('Unverified model');
  expect(io.simulate).not.toHaveBeenCalled();
});

it.each([4, 5, 6])('compares all %i sandbox strategies on identical test clocks', async (n) => {
  const lineup = sandboxModels.slice(0, n),
    io = fixture(lineup);
  const modelIds = lineup.map((m) => m.id);
  const result = await runBenchmark({ ...options, modelIds }, io);
  expect(result.rows.map((r) => r.model)).toEqual(modelIds);
  expect(result.total.trials).toBe(n * testTrials);
  expect(io.progress.mock.calls[0][0].total).toBe(n * 12);
  for (const log of [...result.direct, ...result.sandbox]) expect(log.lanes).toHaveLength(n);
});
