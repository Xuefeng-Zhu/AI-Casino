import { afterEach, expect, it, vi } from 'vitest';
import { recordRace, recordSandbox, recordUndercover, verifiedHeistReply, verifiedRace } from '../src/arcadeStats';
import { recordLiveMatch } from '../src/liveStats';
import { hedraModels, hedraHeistModels } from '../src/hedraRoster';
import { startSpy, word } from '../src/undercover';
import type { SpyView } from '../src/spyProtocol';
import { testLog } from './heistFixture';
vi.mock('../src/liveStats', async (original) => ({
  ...(await original<typeof import('../src/liveStats')>()),
  recordLiveMatch: vi.fn(),
}));
afterEach(() => vi.clearAllMocks());
const custom = hedraModels.slice(-3);
const ids = custom.map((m) => m.id);
function last() {
  return vi.mocked(recordLiveMatch).mock.calls.at(-1)?.[0];
}
function game(): SpyView {
  const raw = startSpy(0, 1, 0, 4);
  return {
    ...raw,
    id: 'test',
    revision: 3,
    phase: 'won',
    provider: 'hedra',
    names: custom.map((m) => m.short),
    modelIds: ids,
    mine: word(raw, 0).name,
    receipts: ids.map((model, i) => ({ seat: i + 1, round: 1, kind: 'vote', ms: 100, model })),
    ballots: [
      { seat: 2, round: 1, target: 1, reason: 'redacted' },
      { seat: 3, round: 1, target: 2, reason: 'redacted' },
    ],
  };
}
it('credits each faction separately with only first-round citizen ballots as accuracy', () => {
  const s = game();
  recordUndercover(s);
  expect(last()).toEqual({
    id: 'test',
    game: 'undercover',
    mode: 'play',
    results: [
      { model: ids[0], outcome: 'loss' },
      { model: ids[1], outcome: 'win', hits: 1, attempts: 1 },
      { model: ids[2], outcome: 'win', hits: 0, attempts: 1 },
    ],
  });
  for (const [spy, phase, outcomes] of [
    [1, 'lost', ['win', 'loss', 'loss']],
    [0, 'won', ['loss', 'loss', 'loss']],
    [0, 'lost', ['win', 'win', 'win']],
  ] as const) {
    recordUndercover({ ...s, phase, spy });
    expect(last()?.results.map((r) => r.outcome)).toEqual(outcomes);
  }
});
it('does not count retired tables, unfinished rounds or swapped identities', () => {
  const s = game();
  recordUndercover({ ...s, provider: 'legacy' as never });
  recordUndercover({ ...s, phase: 'vote' });
  recordUndercover({ ...s, receipts: [] });
  recordUndercover({ ...s, modelIds: [...ids].reverse() });
  expect(recordLiveMatch).not.toHaveBeenCalled();
});
it('credits the actual lanes, sharing first place and treating no escape as a tie', () => {
  const log = { ...testLog, lanes: testLog.lanes.map((lane, i) => lane.map((r) => ({ ...r, model: ids[i] }))) };
  expect(verifiedRace(log, ids)).toBe(true);
  recordRace('ignored', log, undefined, [0]);
  recordRace('ignored', testLog, ids, [0]);
  expect(recordLiveMatch).not.toHaveBeenCalled();
  recordRace('pick', log, ids, [2]);
  expect(last()).toEqual({
    id: 'pick',
    game: 'heist',
    mode: 'pick',
    results: ids.map((model, i) => ({ model, outcome: i === 2 ? 'win' : 'loss' })),
  });
  recordRace('failed', log, ids, []);
  expect(last()?.results.map((r) => r.outcome)).toEqual(['tie', 'tie', 'tie']);
  recordRace('tied', testLog, undefined, [1, 2]);
  expect(last()?.results.map((r) => r.outcome)).toEqual(['loss', 'tie', 'tie']);
});
it('ranks sandbox improvement independently from the retained escape rate', () => {
  const rows = hedraHeistModels.map(({ id: model }, i) => ({
    model,
    deltaPP: [0, -33.3, 33.3][i],
    sandboxWins: [3, 1, 2][i],
    trials: 3,
  }));
  recordSandbox('byok', rows);
  expect(last()).toEqual({
    id: 'byok',
    game: 'heist',
    mode: 'sandbox',
    results: rows.map((r, i) => ({
      model: r.model,
      outcome: i === 2 ? 'win' : 'loss',
      hits: r.sandboxWins,
      attempts: 3,
    })),
  });
});

it('requires explicit valid skip markers, records the actual finishers only and ignores void races', () => {
  const log = { ...testLog, lanes: [testLog.lanes[0], [], testLog.lanes[2]] };
  expect(verifiedRace(log)).toBe(false);
  const skipped = { seat: 1, reason: 'truncated' } as const;
  const race = { ...log, skipped: [skipped] };
  expect(verifiedRace(race)).toBe(true);
  expect(verifiedRace({ ...log, skipped: [skipped, skipped] })).toBe(false);
  expect(verifiedRace({ ...log, skipped: [{ ...skipped, seat: 99 }] })).toBe(false);
  expect(verifiedRace({ ...testLog, skipped: [skipped] })).toBe(false);
  recordRace('wrong', race, undefined, [1]);
  recordRace(
    'void',
    { ...race, lanes: [log.lanes[0], [], []], skipped: [skipped, { ...skipped, seat: 2 }] },
    undefined,
    [],
  );
  expect(recordLiveMatch).not.toHaveBeenCalled();
  recordRace('short', race, undefined, [2]);
  expect(last()?.results).toEqual([
    { model: hedraHeistModels[0].id, outcome: 'loss' },
    { model: hedraHeistModels[2].id, outcome: 'win' },
  ]);
});

const cmd = { id: 'test', kind: 'poll', level: 0, clock: 0, alert: false } as const;
const running = { status: 'running', counts: [0, 1, 2], done: [false, true, false] };
it('accepts complete progress, rate limits, preflight refusals, expired games and matching finished races', () => {
  const skipped = [{ seat: 0, reason: 'timeout' }];
  expect(verifiedHeistReply({ ...running, skipped }, cmd)).toBe(true);
  const paused = { ...running, skipped, status: 'failed', issue: 'rate', retryAt: 1234, failed: [2] };
  expect(verifiedHeistReply(paused, cmd)).toBe(true);
  for (const issue of ['busy', 'expired', 'budget', 'ledger', 'pricing', 'offline', 'model'])
    expect(verifiedHeistReply({ status: 'failed', issue, counts: [], done: [] }, cmd)).toBe(true);
  const six = { status: 'running', counts: Array(6).fill(0), done: Array(6).fill(false) };
  expect(verifiedHeistReply(six, cmd, hedraModels.slice(0, 6).map((m) => m.id))).toBe(true);
  expect(verifiedHeistReply(six, cmd)).toBe(false);
  expect(verifiedHeistReply({ status: 'ready', log: testLog }, cmd)).toBe(true);
});

it('rejects malformed successful HTTP replies before rendering, polling or awarding a result', () => {
  const paused = { status: 'failed', issue: 'rate', counts: [0, 0, 0], done: [false, false, false] };
  const ready = { status: 'ready', log: testLog };
  for (const reply of [
    null,
    { error: 'budget' },
    { status: 'running' },
    { ...running, status: 'other' },
    { ...running, counts: [0, 1] },
    { ...running, counts: [0, -1, 4] },
    { ...running, done: [false, 0, false] },
    { ...running, counts: [], done: [] },
    { ...running, skipped: {} },
    { ...running, skipped: [null] },
    { ...running, skipped: [{ seat: 3, reason: 'timeout' }] },
    { ...running, skipped: [{ seat: 1, reason: 'invalidCode' }] },
    { ...running, issue: 'budget' },
    { ...paused, failed: [-1] },
    { ...paused, retryAt: 'soon' },
    { ...paused, issue: undefined },
    { ...paused, issue: 'constructor' },
    { status: 'ready' },
    { ...ready, log: { ...testLog, clock: 1 } },
    { ...ready, log: { ...testLog, lanes: [] } },
    { ...ready, log: { ...testLog, lanes: testLog.lanes.map(([r]) => [{ ...r, ms: {} }]) } },
  ])
    expect(verifiedHeistReply(reply, cmd), JSON.stringify(reply)).toBe(false);
});
