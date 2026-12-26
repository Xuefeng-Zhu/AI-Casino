import { benchmarkRoster } from './heistBenchmark';
import type { Connect } from 'vite';
import { maps } from '../src/heist';
import { sandboxLimits } from '../src/heistBenchmark';
import { executeBenchmark, preparing, Problem, type Issue, type Progress } from './hedraSandbox';
import type { BenchmarkResult } from '../src/heistBenchmark';

type Response =
  | ({ status: 'running' } & Progress)
  | { status: 'ready'; result: BenchmarkResult }
  | { status: 'failed'; issue: Issue };
type Job = { view: Response; abort: AbortController; at: number };
const fail = (issue: Issue): Response => ({ status: 'failed', issue });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function sandboxApi(run = executeBenchmark, now = Date.now) {
  const jobs = new Map<string, Job>();
  let closed = false;
  const handle: Connect.NextHandleFunction = async (req, res, next) => {
    if (req.url !== '/api/heist-sandbox') return next();
    const send = (status: number, view: Response) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(view));
    };
    const host = req.headers.host || '';
    if (
      req.method !== 'POST' ||
      !/^(?:127\.0\.0\.1|localhost):\d+$/.test(host) ||
      req.headers.origin !== 'http://' + host ||
      req.headers['x-casino-table'] !== 'heist-sandbox' ||
      req.headers['content-type'] !== 'application/json' ||
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
    )
      return send(403, fail('invalid'));
    if (closed) return send(503, fail('offline'));
    let cmd;
    try {
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2048) return send(413, fail('invalid'));
      }
      cmd = JSON.parse(raw);
    } catch {
      return send(400, fail('invalid'));
    }
    if (typeof cmd?.id !== 'string' || !uuid.test(cmd.id) || !['start', 'poll', 'cancel'].includes(cmd.kind))
      return send(400, fail('invalid'));
    if (cmd.modelIds !== undefined && (cmd.kind !== 'start' || !benchmarkRoster(cmd.modelIds)))
      return send(400, fail('invalid'));
    if (
      cmd.kind === 'start' &&
      (cmd.modelIds?.length > 3 || cmd.limitCents !== undefined) &&
      cmd.limitCents !== sandboxLimits(cmd.modelIds?.length).cents
    )
      return send(400, fail('invalid'));
    for (const [id, job] of jobs) {
      if (job.view.status !== 'running' && now() - job.at > 3600_000) jobs.delete(id);
    }
    const old = jobs.get(cmd.id);
    if (old) {
      if (cmd.kind === 'cancel' && old.view.status === 'running') old.abort.abort();
      return send(200, old.view);
    }
    if (cmd.kind !== 'start') {
      // A page can close while the initial POST is still in transit.
      if (cmd.kind === 'cancel' && jobs.size < 128)
        jobs.set(cmd.id, { abort: new AbortController(), at: now(), view: fail('cancelled') });
      return send(200, fail('expired'));
    }
    if (
      !Number.isInteger(cmd.level) ||
      !maps[cmd.level] ||
      typeof cmd.alert !== 'boolean' ||
      typeof cmd.key !== 'string' ||
      !/^[\x21-\x7e]{1,512}$/.test(cmd.key) ||
      Object.keys(cmd).some((k) => !['id', 'level', 'alert', 'key', 'kind', 'modelIds', 'limitCents'].includes(k))
    )
      return send(400, fail('invalid'));
    if (jobs.size >= 128 || [...jobs.values()].some((j) => j.view.status === 'running')) return send(429, fail('busy'));
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(540000)]);
    const job: Job = { view: { status: 'running', ...preparing(cmd.modelIds?.length) }, abort, at: now() };
    jobs.set(cmd.id, job);
    // Only progress and validated numeric results survive a job. No stored credentials,
    // raw exceptions, bodies, logs or generated source, including in Sentry.
    void run({
      key: cmd.key,
      level: cmd.level,
      alert: cmd.alert,
      modelIds: cmd.modelIds,
      signal,
      progress: (p) => {
        job.view = { status: 'running', ...p };
      },
    })
      .then((result) => {
        job.view = { status: 'ready', result };
      })
      .catch((error) => {
        job.view = fail(error instanceof Problem ? error.issue : 'offline');
      })
      .finally(() => {
        job.at = now();
      });
    cmd.key = '';
    return send(200, job.view);
  };
  return {
    handle,
    close() {
      closed = true;
      for (const j of jobs.values()) if (j.view.status === 'running') j.abort.abort();
    },
  };
}
