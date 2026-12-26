import { maps } from '../src/heist';
import { replay, type HeistCommand, type HeistReply, type RaceLog } from '../src/heistRace';
import { blankLog, compete, type Runner, type Failure } from './heistPlanner';
import { untracked, type Batch } from './sentryServer';
type Job = { log: RaceLog; at: number; running: boolean; failure?: Failure; attempts: number };
export function createHeistTable(provider: Runner, now = Date.now, batch: Batch = untracked, count = 3) {
  const jobs = new Map<string, Job>();
  const error = (issue: 'expired' | 'busy'): HeistReply => ({ status: 'failed', issue, counts: [], done: [] });
  let limitedUntil = 0;
  function plan(job: Job) {
    job.running = true;
    job.attempts++;
    job.failure = undefined;
    void batch('heist', 'plan', job.attempts > 1, () => compete(job.log, provider))
      .then((failure) => {
        job.failure = failure;
        if (failure?.retryAt) limitedUntil = Math.max(limitedUntil, failure.retryAt);
      })
      .catch(() => {
        job.failure = { issue: 'offline', failed: job.log.lanes.map((_, i) => i) };
      })
      .finally(() => {
        job.running = false;
      });
  }
  return function handle(cmd: HeistCommand): HeistReply {
    const time = now();
    for (const [key, entry] of jobs) if (!entry.running && time - entry.at > 3600000) jobs.delete(key);
    if (
      !cmd ||
      typeof cmd.id !== 'string' ||
      !/^heistRace-[0-9a-f-]{36}$/.test(cmd.id) ||
      typeof cmd.alert !== 'boolean' ||
      !Number.isInteger(cmd.level) ||
      !maps[cmd.level] ||
      !Number.isInteger(cmd.clock) ||
      cmd.clock < 0 ||
      cmd.clock > 23 ||
      !['start', 'poll', 'retry'].includes(cmd.kind)
    )
      return error('expired');
    let job = jobs.get(cmd.id);
    if (job && (job.log.alert !== cmd.alert || job.log.level !== cmd.level || job.log.clock !== cmd.clock))
      return error('expired');
    if (!job) {
      if (cmd.kind !== 'start') return error('expired');
      if (jobs.size >= 120) return error('busy');
      job = { log: blankLog(cmd.level, cmd.clock, cmd.alert, count), at: time, running: false, attempts: 0 };
      jobs.set(cmd.id, job);
    }
    job.at = time;
    // A reload may poll a job initially rejected as busy. It cannot buy a retry.
    if (!job.attempts && cmd.kind === 'poll') return error('busy');
    const { log } = job;
    const completed = () => log.lanes.map((lane) => replay(log.level, log.clock, lane, log.alert).done);
    if (!job.running && (!job.attempts || (cmd.kind === 'retry' && job.failure))) {
      if (time < limitedUntil)
        return {
          status: 'failed',
          issue: 'rate',
          retryAt: limitedUntil,
          counts: job.log.lanes.map((x) => x.length),
          done: completed(),
          ...(job.log.skipped?.length && { skipped: job.log.skipped }),
        };
      if ([...jobs.values()].some((t) => t.running)) return error('busy');
      plan(job);
    }
    const { running, failure } = job;
    if (!running && !failure) return { status: 'ready', log };
    return {
      status: running ? 'running' : 'failed',
      counts: log.lanes.map((l) => l.length),
      done: completed(),
      ...(log.skipped?.length && { skipped: log.skipped }),
      ...failure,
    };
  };
}
