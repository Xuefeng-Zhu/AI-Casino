import { recordLiveMatch, podium } from './liveStats';
import { hedraHeistModels, hedraSpyModels, resolveLineup } from './hedraRoster';
import { maxPlans, validatePlan, replay, skipReasons, type HeistCommand, type HeistReply, type RaceLog } from './heistRace';
import type { BenchmarkRow } from './heistBenchmark';
import type { SpyView } from './spyProtocol';

function validSkips(skipped: unknown, size: number) {
  return (
    Array.isArray(skipped) &&
    skipped.every((s) => Number.isInteger(s?.seat) && s.seat >= 0 && s.seat < size && skipReasons.includes(s.reason)) &&
    new Set(skipped.map((s) => s.seat)).size === skipped.length
  );
}

// Check every poll before it can change the UI, schedule another poll or settle chips.
export function verifiedHeistReply(value: unknown, cmd: HeistCommand, modelIds?: string[]): value is HeistReply {
  if (!value || typeof value !== 'object') return false;
  const reply = value as HeistReply;
  if (reply.status === 'ready') {
    const { log } = reply;
    return (
      log?.level === cmd.level &&
      log.clock === cmd.clock &&
      log.alert === cmd.alert &&
      verifiedRace(log, modelIds)
    );
  }
  if (reply.status !== 'running' && reply.status !== 'failed') return false;
  const { counts, done, issue, failed, retryAt, skipped = [] } = reply;
  if (!Array.isArray(counts) || !Array.isArray(done) || counts.length !== done.length) return false;
  if (reply.status === 'running') {
    if (issue !== undefined || failed !== undefined || retryAt !== undefined) return false;
  } else {
    if (!issue || !['rate', 'pricing', 'ledger', 'budget', 'model', 'expired', 'busy', 'offline'].includes(issue))
      return false;
    if (retryAt !== undefined && (!Number.isFinite(retryAt) || retryAt < 0)) return false;
  }
  // A refusal before a job starts (including an expired session) has no lane data.
  const size = modelIds?.length ?? hedraHeistModels.length;
  return (
    (counts.length === size || (reply.status === 'failed' && counts.length === 0)) &&
    counts.every((n) => Number.isInteger(n) && n >= 0 && n <= maxPlans) &&
    done.every((flag) => typeof flag === 'boolean') &&
    validSkips(skipped, counts.length) &&
    (failed === undefined ||
      (Array.isArray(failed) &&
        failed.every((i) => Number.isInteger(i) && i >= 0 && i < counts.length) &&
        new Set(failed).size === failed.length))
  );
}

export function verifiedRace(log: RaceLog, modelIds?: string[]) {
  const models = modelIds === undefined ? hedraHeistModels : resolveLineup(modelIds);
  if (!models || !Array.isArray(log?.lanes) || log.lanes.length !== models.length) return false;
  const { skipped = [] } = log;
  if (!validSkips(skipped, models.length)) return false;
  const absent = new Set(skipped.map((s) => s.seat));
  try {
    return log.lanes.every((lane, i) => {
      if (!Array.isArray(lane) || lane.length > maxPlans || lane.some((r) => r?.model !== models[i].id)) return false;
      for (const r of lane) {
        if (!Number.isFinite(r.ms) || r.ms < 0) return false;
        validatePlan(r.plan);
      }
      const state = replay(log.level, log.clock, lane, log.alert);
      // No implicit skip for malformed data or an unexplained empty lane.
      return absent.has(i)
        ? state.last.status === 'live'
        : lane.length > 0 && (state.done || models.length - absent.size < 2);
    });
  } catch {
    return false;
  }
}

export function recordRace(id: string, log: RaceLog, modelIds: string[] | undefined, winners: number[]) {
  if (!verifiedRace(log, modelIds)) return;
  const absent = new Set(log.skipped?.map((s) => s.seat));
  if (log.lanes.length - absent.size < 2 || winners.some((i) => absent.has(i))) return;
  recordLiveMatch({
    id,
    game: 'heist',
    mode: 'pick',
    results: log.lanes.flatMap((lane, i) =>
      absent.has(i) ? [] : [{ model: lane[0].model, outcome: podium(i, winners) }],
    ),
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
