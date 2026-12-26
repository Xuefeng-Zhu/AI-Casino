import { recordLiveMatch, podium } from './liveStats';
import { hedraHeistModels, hedraSpyModels, resolveLineup } from './hedraRoster';
import type { RaceLog } from './heistRace';
import type { BenchmarkRow } from './heistBenchmark';
import type { SpyView } from './spyProtocol';

export function verifiedRace(log: RaceLog, modelIds?: string[]) {
  const models = modelIds === undefined ? hedraHeistModels : resolveLineup(modelIds);
  return (
    !!models &&
    Array.isArray(log?.lanes) &&
    log.lanes.length === models.length &&
    log.lanes.every((lane, i) => Array.isArray(lane) && lane.length > 0 && lane.every((r) => r?.model === models[i].id))
  );
}

export function recordRace(id: string, log: RaceLog, modelIds: string[] | undefined, winners: number[]) {
  if (!verifiedRace(log, modelIds)) return;
  recordLiveMatch({
    id,
    game: 'heist',
    mode: 'pick',
    results: log.lanes.map((lane, i) => ({ model: lane[0].model, outcome: podium(i, winners) })),
  });
}

// Called only by the completed BYOK request, never by the demo or the report viewer.
export function recordSandbox(id: string, rows: Pick<BenchmarkRow, 'model' | 'sandboxWins' | 'trials' | 'deltaPP'>[]) {
  const best = Math.max(...rows.map((r) => r.deltaPP));
  const winners = rows.flatMap((r, i) => (r.deltaPP === best ? [i] : []));
  recordLiveMatch({
    id,
    game: 'heist',
    mode: 'sandbox',
    results: rows.map((r, i) => ({
      model: r.model,
      outcome: podium(i, winners),
      hits: r.sandboxWins,
      attempts: r.trials,
    })),
  });
}

export function recordUndercover(s: SpyView) {
  if (s.provider !== 'hedra' || (s.phase !== 'won' && s.phase !== 'lost') || s.spy < 0 || s.spy > s.names.length)
    return;
  const roster = s.modelIds === undefined ? hedraSpyModels.slice(0, s.names.length) : resolveLineup(s.modelIds);
  if (
    !roster ||
    roster.length !== s.names.length ||
    !roster.every(
      (m, i) =>
        s.names[i] === m.short && s.receipts.some((r) => r.seat === i + 1 && r.model === m.id && r.kind === 'vote'),
    )
  )
    return;
  // The result shown on the table is relative to the human's faction.
  const spyWon = (s.phase === 'won') === (s.spy === 0);
  recordLiveMatch({
    id: s.id,
    game: 'undercover',
    mode: 'play',
    results: roster.map((m, i) => {
      const seat = i + 1;
      const vote = seat !== s.spy ? s.ballots?.find((v) => v.round === 1 && v.seat === seat) : undefined;
      return {
        model: m.id,
        outcome: (seat === s.spy) === spyWon ? 'win' : 'loss',
        ...(vote && { hits: Number(vote.target === s.spy), attempts: 1 }),
      };
    }),
  });
}
