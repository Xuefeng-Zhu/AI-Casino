import { afterEach, expect, it, vi } from 'vitest';
import { recordRace, recordSandbox, recordUndercover, verifiedRace } from '../src/arcadeStats';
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
