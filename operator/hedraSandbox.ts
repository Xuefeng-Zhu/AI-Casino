// BYOK only. There is deliberately no connection to the operator key or ledger.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { sandboxLimits, type BenchmarkProgress } from '../src/heistBenchmark';
import { benchmarkRoster, runBenchmark, type BenchmarkIO } from './heistBenchmark';
import { vaultPlan, verifyCatalog } from './hedraCatalog';
import { cpuRate, sandboxTask, sandboxSeconds, readSimulation } from './hedraCpu';

const base = 'https://api.hedra.com/v3';
const boxHold = Math.ceil((cpuRate * 1_000_000) / 4); // include the full initial 15-minute wallet hold
export type Stage = BenchmarkProgress['stage'] | 'prepare' | 'cleanup';
export type Progress = Omit<BenchmarkProgress, 'stage'> & { stage: Stage };
export function preparing(count?: number): Progress {
  return { stage: 'prepare', completed: 0, total: sandboxLimits(count).total };
}
export const initial = preparing();
export type Issue =
  | 'offline'
  | 'key'
  | 'budget'
  | 'sandbox'
  | 'pricing'
  | 'model'
  | 'timeout'
  | 'cancelled'
  | 'cleanup'
  | 'busy'
  | 'expired'
  | 'invalid';
export class Problem extends Error {
  constructor(public issue: Issue) {
    super(issue);
  }
}
// A definite provider rejection has no instance to reconcile. A transport
// failure or an unreadable success response might have created a paid lease.
class Refused extends Problem {}
class Throttled extends Problem {
  constructor(readonly retryAfter: string | null) {
    super('sandbox');
  }
}
type Options = {
  modelIds?: string[];
  key: string;
  level: number;
  alert: boolean;
  signal: AbortSignal;
  progress: (p: Progress) => void;
};
export type Transport = { fetcher: typeof fetch; pause: (ms: number, signal: AbortSignal) => Promise<void> };
const defaults: Transport = {
  fetcher: fetch,
  pause: async (ms, signal) => {
    await delay(ms, undefined, { signal });
  },
};
const expired = (e: unknown) => e instanceof Error && e.name === 'TimeoutError';
const validId = (id: unknown): id is string => typeof id === 'string' && /^sandbox_[0-9a-f-]{32,36}$/i.test(id);

export async function executeBenchmark(
  { key, level, alert, signal, progress, modelIds }: Options,
  transport: Transport = defaults,
) {
  const roster = benchmarkRoster(modelIds);
  if (!roster) throw new Problem('invalid');
  const internal = new AbortController();
  const active = AbortSignal.any([signal, internal.signal]);
  const pending = new Set<Promise<unknown>>();
  let cleanupFailed = false;
  let current = preparing(roster.length);
  const { maxTasks, inferenceCalls, cents } = sandboxLimits(roster.length);
  const maxMicros = cents * 10_000;
  let remaining = maxMicros - maxTasks * boxHold,
    calls = 0,
    boxes = 0;
  const update = (p: Progress) => {
    current = p;
    progress(p);
  };
  function track<T>(work: Promise<T>) {
    pending.add(work);
    const done = () => pending.delete(work);
    work.then(done, done);
    return work;
  }

  async function request(
    path: string,
    issue: Issue,
    body?: string,
    opts: { independent?: boolean; token?: string; missing?: boolean; timeout?: number } = {},
  ) {
    const deadline = AbortSignal.timeout(opts.timeout ?? 12000);
    const ctrl = opts.independent ? deadline : AbortSignal.any([active, deadline]);
    try {
      ctrl.throwIfAborted();
      const res = await transport.fetcher(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        redirect: 'error',
        signal: ctrl,
        headers: {
          ...(path === '/models' ? {} : { authorization: 'Bearer ' + key }),
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(opts.token ? { 'Idempotency-Key': opts.token } : {}),
        },
        ...(body ? { body } : {}),
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        if (res.status === 404 && opts.missing) return;
        if (res.status === 401 || res.status === 403) throw new Problem('key');
        if (res.status === 402) throw new Problem('budget');
        if (res.status === 429 && body === undefined && !opts.independent && path.startsWith('/sandboxes/'))
          throw new Throttled(res.headers.get('retry-after'));
        if (opts.token && [400, 404, 409, 429, 503].includes(res.status)) throw new Refused('sandbox');
        throw new Problem(issue);
      }
      return await res.json();
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem(expired(e) || deadline.aborted ? 'timeout' : issue);
    }
  }

  async function stop(id: string) {
    for (let i = 0; i < 2; i++) {
      try {
        const data = await request('/sandboxes/' + id + '/stop', 'cleanup', '', { independent: true, timeout: 8000 });
        if (data?.id === id && ['stopping', 'ended', 'failed'].includes(data.status)) return;
      } catch {
        /* A repeated stop is idempotent. No repeat creates or model calls. */
      }
    }
    cleanupFailed = true;
  }

  const ask: BenchmarkIO['ask'] = async (seat, kind, turn) => {
    active.throwIfAborted();
    const m = roster[seat - 1],
      direct = kind === 'direct',
      limit = direct ? 1024 : 4096;
    const body = JSON.stringify({
      model: m.id,
      max_tokens: limit,
      reasoning_effort: 'none',
      stream: false,
      ...(direct ? { response_format: vaultPlan } : { stop: ['\nEND_STRATEGY'] }),
      messages: [
        { role: 'system', content: turn.system },
        { role: 'user', content: JSON.stringify(turn.data) },
      ],
    });
    const maxInput = Buffer.byteLength(body) + 1024;
    const micros = Math.ceil(maxInput * m.input) + Math.ceil(limit * m.output);
    if (++calls > inferenceCalls || micros > remaining) throw new Problem('budget');
    remaining -= micros;
    const start = performance.now();
    const reply = await request('/chat/completions', 'model', body, { timeout: 65000 });
    const choice = reply?.choices?.[0];
    const text = choice?.message?.content;
    const truncated = !direct && choice?.finish_reason === 'length';
    if (
      reply?.model !== m.id ||
      reply.error ||
      !Array.isArray(reply.choices) ||
      reply.choices.length !== 1 ||
      (!truncated && (choice?.finish_reason !== 'stop' || typeof text !== 'string' || !text.trim()))
    )
      throw new Problem('model');

    // Keep every in-flight call and the entire CPU allowance fully reserved.
    // Only release the unused part of this validated reply's reservation. Count
    // all prompt tokens as uncached and keep a 5% plus $0.0001 safety margin.
    const { prompt_tokens: input, completion_tokens: output, total_tokens: total } = reply.usage ?? {};
    if (Number.isSafeInteger(input) && input > 0 && Number.isSafeInteger(output) && output > 0) {
      if (input > maxInput || output > limit) throw new Problem('budget');
      if (total === undefined || total === input + output) {
        const cost = Math.ceil(input * m.input) + Math.ceil(output * m.output);
        remaining += Math.max(0, micros - Math.ceil(cost * 1.05) - 100);
      }
    }
    const ms = Math.max(1, Math.round(performance.now() - start));
    return truncated ? { model: m.id, text: '', truncated: true, ms } : { model: m.id, text: text.trim(), ms };
  };

  const simulate: BenchmarkIO['simulate'] = async (seat, code, states, draft, first) => {
    active.throwIfAborted();
    if (++boxes > maxTasks) throw new Problem('budget');
    const { body, tag, count } = sandboxTask(code, states, seat, draft, first);
    const deadline = Date.now() + sandboxSeconds * 1000;
    async function wait(ms: number) {
      if (Date.now() + ms >= deadline) throw new Problem('timeout');
      await transport.pause(ms, active);
    }
    // Retry only the exact read that was throttled. Never repeat the lease or the model call.
    async function poll(path: string, missing = false) {
      for (let retry = 0; ; retry++) {
        const left = deadline - Date.now();
        if (left <= 0) throw new Problem('timeout');
        try {
          return await request(path, 'sandbox', undefined, { missing, timeout: Math.min(left, 12000) });
        } catch (e) {
          if (!(e instanceof Throttled) || retry >= 4) throw e;
          const header = e.retryAfter?.trim() ?? '';
          const after = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
          await wait(Math.max(4000 * 2 ** retry, after || 0));
        }
      }
    }
    // Finish reading a create response even on cancellation so we can stop by exact ID.
    let job;
    try {
      job = await request('/sandboxes', 'sandbox', JSON.stringify(body), {
        independent: true,
        token: randomUUID(),
        timeout: 22000,
      });
    } catch (err) {
      if (err instanceof Refused || (err instanceof Problem && (err.issue === 'key' || err.issue === 'budget')))
        throw err;
      // A lost acknowledgement can leave a live instance. Only reconcile this random name.
      try {
        const found = await request('/sandboxes/' + body.name, 'cleanup', undefined, {
          independent: true,
          missing: true,
        });
        if (found?.name === body.name && validId(found.id)) await stop(found.id);
        else cleanupFailed = true;
      } catch {
        cleanupFailed = true;
      }
      throw err;
    }
    if (!validId(job?.id) || job.name !== body.name) {
      cleanupFailed = true;
      throw new Problem('sandbox');
    }
    const id = job.id;
    let ended = false;
    try {
      const rate = job.billing?.usd_per_hour;
      if (
        typeof rate !== 'number' ||
        !(rate >= 0 && rate <= cpuRate + 1e-9) ||
        job.billing_mode === 'capacity_reservation'
      )
        throw new Problem('pricing');
      let afterExit = 0;
      for (;;) {
        active.throwIfAborted();
        if (Date.now() >= deadline) throw new Problem('timeout');
        ended = job.status === 'ended' || job.status === 'failed';
        if (job.status === 'failed' || job.instances?.some((i: { status: string }) => i.status === 'failed'))
          throw new Problem('sandbox');
        if (job.status !== 'creating') {
          const log = await poll('/sandboxes/' + id + '/logs', true);
          if (log?.truncated) throw new Problem('sandbox');
          if (log?.content) {
            const result = readSimulation(log.content, tag, count);
            if (result) return result;
          }
          if (ended && ++afterExit >= 4) throw new Problem('sandbox');
        }
        // Offset seats so concurrent jobs avoid polling in lockstep.
        await wait(3500 + seat * 500);
        if (ended) continue;
        job = await poll('/sandboxes/' + id);
        if (job?.id !== id) throw new Problem('sandbox');
      }
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem('sandbox');
    } finally {
      if (!ended) await stop(id);
      if (cleanupFailed) throw new Problem('cleanup');
    }
  };

  try {
    if (!key || key.length > 512 || !/^[\x21-\x7e]+$/.test(key)) throw new Problem('invalid');
    const catalog = await request('/models', 'pricing');
    try {
      for (const m of roster) verifyCatalog(catalog?.data, m);
    } catch {
      throw new Problem('pricing');
    }
    // Check sandbox availability before requesting a single completion.
    await request('/sandboxes?limit=1&name=casino-' + randomUUID().slice(0, 8), 'sandbox');
    return await runBenchmark(
      { level, alert, modelIds: roster.map((m) => m.id) },
      {
        progress: update,
        ask: (...args) => track(ask(...args)),
        simulate: (...args) => track(simulate(...args)),
      },
    );
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem('model');
  } finally {
    internal.abort();
    update({ ...current, stage: 'cleanup' });
    await Promise.allSettled([...pending]);
    if (cleanupFailed) throw new Problem('cleanup');
    if (signal.aborted) throw new Problem(expired(signal.reason) ? 'timeout' : 'cancelled');
  }
}
