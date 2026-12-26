import { expect, it } from 'vitest';
import { executeBenchmark, initial, type Progress, type Transport } from '../operator/hedraSandbox';
import { cpuRate, sandboxSeconds } from '../operator/hedraCpu';
import { hedraHeistModels, sandboxModels } from '../src/hedraRoster';
import { inferenceCalls, maxTasks, repairRounds, testTrials, trainingTrials } from '../src/heistBenchmark';

const key = 'fake-byok-private-marker';
const catalog = hedraHeistModels.map(({ id, input, output }) => ({
  id,
  modality: 'text',
  price_description:
    '$' + input + ' per 1M input tokens, $0.01 per 1M cached input tokens, $' + output + ' per 1M output tokens',
}));
const plan = { route: [28], cloak: 0, freeze: 0 };
const stages = ['direct', 'write', 'train', 'revise', 'test', 'cleanup'];
type Fault =
  | 'price'
  | 'key'
  | 'credits'
  | 'model'
  | 'timeout'
  | 'rate'
  | 'create'
  | 'lost'
  | 'denied'
  | 'cancel'
  | 'stop'
  | 'truncated'
  | 'long-draft'
  | 'long-revision'
  | 'throttle'
  | 'backoff-cancel'
  | 'backoff-timeout'
  | 'permanent'
  | 'diagnostic'
  | 'three-versions'
  | 'over-limit'
  | 'bad-total'
  | 'missing-usage'
  | 'negative-usage'
  | 'fractional-usage'
  | 'direct-cut'
  | 'wrong-id';
type Job = {
  id: string;
  name: string;
  status: string;
  billing: { usd_per_hour: number };
  tag: string;
  count: number;
  programs: string[];
};
const usage = { prompt_tokens: 1100, completion_tokens: 125, total_tokens: 1225 };

// This fake service only decodes JSON. Sandbox logs are hand-built fixtures:
// no submitted function, worker, CLI, network call or container ever runs.
function setup(fault?: Fault, activeCatalog = catalog) {
  const controller = new AbortController();
  const requests: { url: string; method: string; headers: Headers; raw: string; redirect?: RequestRedirect }[] = [];
  const jobs = new Map<string, Job>();
  const stops: string[] = [];
  const progress: Progress[] = [];
  const pauses: number[] = [];
  const limited = new Set<string>();
  const versions = new Map<string, number>();
  const transport: Transport = {
    pause: async (ms, signal) => {
      pauses.push(ms);
      if (fault === 'backoff-cancel' && ms >= 9000) controller.abort();
      signal.throwIfAborted();
    },
    fetcher: async (input, init) => {
      const url = String(input);
      const raw = String(init?.body ?? '');
      const body = raw ? JSON.parse(raw) : null;
      const headers = new Headers(init?.headers);
      requests.push({ url, method: init?.method ?? 'GET', headers, raw, redirect: init?.redirect });
      const path = new URL(url).pathname.slice('/v3'.length);
      if (path === '/models')
        return Response.json({ data: fault === 'price' ? activeCatalog.slice(1) : activeCatalog });
      if (path === '/sandboxes' && !body) {
        if (fault === 'key') return new Response(key, { status: 403 });
        return Response.json({ data: [] });
      }
      if (path === '/chat/completions') {
        if (fault === 'credits') return new Response(key, { status: 402 });
        if (fault === 'timeout') throw new DOMException(key, 'TimeoutError');
        const version = body.response_format ? -1 : (versions.get(body.model) ?? 0);
        if (version !== -1) versions.set(body.model, version + 1);
        const cut =
          body.model === hedraHeistModels[0].id &&
          ((fault === 'long-draft' && version === 0) ||
            (fault === 'long-revision' && version === 1) ||
            (fault === 'direct-cut' && version === -1));
        const counts = { ...usage };
        if (fault === 'over-limit') counts.completion_tokens = body.max_tokens + 1;
        if (fault === 'bad-total') counts.total_tokens++;
        if (fault === 'negative-usage') counts.prompt_tokens = -1;
        if (fault === 'fractional-usage') counts.completion_tokens = 0.5;
        return Response.json({
          model: fault === 'model' ? 'unrequested-model' : body.model,
          usage: fault === 'missing-usage' ? undefined : counts,
          choices: [
            {
              finish_reason: cut ? 'length' : 'stop',
              message: {
                content: body.response_format
                  ? JSON.stringify(plan)
                  : `function decide(){ /*never-run-local-v${version}*/ return {route:[28],cloak:0,freeze:0}; }`,
                reasoning_content: key,
              },
            },
          ],
        });
      }
      if (path === '/sandboxes') {
        const { tag, states, code } = JSON.parse(Buffer.from(body.env.CASINO_BOARD, 'base64').toString());
        const programs = [code];
        for (const value of [body.env.CASINO_DRAFT, body.env.CASINO_FIRST]) {
          if (value !== undefined) programs.push(Buffer.from(value, 'base64').toString());
        }
        const id = 'sandbox_' + String(jobs.size + 1).padStart(32, '0');
        const job = {
          id,
          name: body.name,
          tag,
          programs,
          count: states.length * programs.length,
          status: 'creating',
          billing: { usd_per_hour: fault === 'rate' ? cpuRate + 1 : cpuRate },
        };
        jobs.set(id, job);
        if (fault === 'cancel') queueMicrotask(() => controller.abort());
        if (fault === 'denied') return new Response(null, { status: 400 });
        if (fault === 'lost') {
          jobs.delete(id);
          throw Error('Unconfirmed create response ' + key);
        }
        if (fault === 'create') throw Error('Lost create response ' + key);
        return Response.json(job);
      }
      const [, , ref, action] = path.split('/');
      const job = jobs.get(ref) ?? [...jobs.values()].find((item) => item.name === ref);
      if (!job) return new Response(key, { status: 404 });
      if (action === 'stop') {
        init?.signal?.throwIfAborted();
        stops.push(ref);
        if (fault === 'stop') return new Response(key, { status: 503 });
        return Response.json({ id: job.id, status: 'stopping' });
      }
      if (fault === 'throttle' && !limited.has(path)) {
        limited.add(path);
        return new Response(null, { status: 429, headers: { 'Retry-After': '9' } });
      }
      if (action === 'logs') {
        if (fault === 'permanent') return new Response(null, { status: 429 });
        if (fault === 'backoff-timeout' || fault === 'backoff-cancel')
          return new Response(null, {
            status: 429,
            headers: { 'Retry-After': fault === 'backoff-timeout' ? '180' : '9' },
          });
        const results = Array.from({ length: job.count }, (_, i) => {
          const source = job.programs[Math.floor(i / (job.count / job.programs.length))];
          if (fault === 'diagnostic' && source.includes('never-run-local-v0'))
            return {
              ms: 5,
              plan: null,
              diagnostic: { code: 'expression', line: 7, column: 3, message: key, stack: key },
            };
          if (fault === 'three-versions' && /never-run-local-v[01]/.test(source)) {
            if (job.programs.length === 1) return { ms: 5, plan: null, diagnostic: { code: 'runtime' } };
            return { ms: 5, plan: { ...plan, route: source.includes('-v0') ? [36] : [35] } };
          }
          return { ms: 5, plan };
        });
        return Response.json({
          truncated: fault === 'truncated',
          content: 'private log ' + key + '\n' + job.tag + JSON.stringify(results),
        });
      }
      if (!action)
        return Response.json({
          ...job,
          id: fault === 'wrong-id' ? 'sandbox_' + 'f'.repeat(32) : job.id,
          status: 'running',
        });
      throw Error('Unexpected endpoint');
    },
  };
  const run = (modelIds?: string[]) =>
    executeBenchmark(
      {
        key,
        modelIds,
        level: 0,
        alert: false,
        signal: controller.signal,
        progress: (p) => progress.push(p),
      },
      transport,
    );
  return { run, requests, jobs, stops, progress, pauses };
}

it('bounds a full BYOK comparison and sends only the supplied key in private API headers', async () => {
  const { run, requests, jobs, stops, progress } = setup();
  const report = await run();
  expect(progress.at(-1)).toEqual({ stage: 'cleanup', completed: initial.total, total: initial.total });
  expect([...new Set(progress.map((p) => p.stage))]).toEqual(stages);
  expect(report.rows.map((row) => row.model)).toEqual(hedraHeistModels.map((m) => m.id));
  expect(report.total.trials).toBe(testTrials * hedraHeistModels.length);
  expect(JSON.stringify({ report, progress })).not.toContain(key);
  expect(JSON.stringify(report)).not.toContain('never-run-local');

  const endpoint = 'https://api.hedra.com/v3';
  expect(requests[0].url).toBe(endpoint + '/models');
  expect(requests[1].url).toMatch(/^https:\/\/api\.hedra\.com\/v3\/sandboxes\?limit=1&name=casino-/);
  for (const { url, headers, raw, redirect, method } of requests) {
    expect(url.startsWith(endpoint + '/')).toBe(true);
    expect(redirect).toBe('error');
    expect(headers.get('authorization')).toBe(url === endpoint + '/models' ? null : 'Bearer ' + key);
    expect(url + raw).not.toContain(key);
    expect(method).toBe(raw || url.endsWith('/stop') ? 'POST' : 'GET');
  }

  const chats = requests.filter((r) => r.url === endpoint + '/chat/completions');
  expect(chats).toHaveLength(21);
  expect(chats).toHaveLength(inferenceCalls);
  let micros = 0;
  for (const m of hedraHeistModels) {
    const calls = chats.filter((r) => JSON.parse(r.raw).model === m.id);
    expect(calls).toHaveLength(testTrials + 1 + repairRounds);
    for (const [index, { raw }] of calls.entries()) {
      const body = JSON.parse(raw);
      expect(body).toMatchObject({
        max_tokens: index < testTrials ? 1024 : 4096,
        reasoning_effort: 'none',
        stream: false,
      });
      if (index < testTrials)
        expect(body.response_format).toMatchObject({ type: 'json_schema', json_schema: { strict: true } });
      else {
        expect(body.response_format).toBeUndefined();
        expect(body.stop).toEqual(['\nEND_STRATEGY']);
      }
      micros +=
        Math.ceil((Math.ceil(usage.prompt_tokens * m.input) + Math.ceil(usage.completion_tokens * m.output)) * 1.05) +
        100;
    }
  }
  const creates = requests.filter((r) => r.url === endpoint + '/sandboxes');
  expect(creates).toHaveLength(15);
  expect(creates).toHaveLength(maxTasks);
  expect(jobs.size).toBe(creates.length);
  const tokens = creates.map((r) => r.headers.get('Idempotency-Key'));
  expect(tokens.every(Boolean)).toBe(true);
  expect(new Set(tokens).size).toBe(creates.length);
  for (const [index, { raw }] of creates.entries()) {
    const body = JSON.parse(raw);
    expect(body).toMatchObject({ resources: { cpu: 1, memory_gb: 2 }, ttl_seconds: sandboxSeconds, restart: 'never' });
    expect(body.ttl_seconds).toBeLessThanOrEqual(120);
    expect(body.name).toMatch(/^casino-s[123]-[0-9a-f]{22}$/);
    const testing = index >= maxTasks - hedraHeistModels.length;
    expect(Object.keys(body.env)).toEqual(testing ? ['CASINO_BOARD', 'CASINO_DRAFT'] : ['CASINO_BOARD']);
    if (testing) {
      const draft = Buffer.from(body.env.CASINO_DRAFT, 'base64').toString();
      expect(draft).toContain('never-run-local');
      expect(draft).not.toContain(key);
    }
    const decoded = Buffer.from(body.env.CASINO_BOARD, 'base64').toString();
    expect(decoded).not.toContain(key);
    expect(JSON.parse(decoded).states).toHaveLength(testing ? testTrials : trainingTrials);
    micros += Math.ceil((cpuRate * 1e6) / 4);
  }
  expect(micros).toBeLessThanOrEqual(500000);
  expect(stops.sort()).toEqual([...jobs.keys()].sort());
  for (const id of jobs.keys()) {
    for (const suffix of ['', '/logs', '/stop']) {
      expect(requests.filter((r) => r.url === endpoint + '/sandboxes/' + id + suffix)).toHaveLength(1);
    }
  }
});

it.each([
  ['price', 'pricing', 0],
  ['key', 'key', 0],
  ['credits', 'budget', 3],
  ['model', 'model', 3],
  ['timeout', 'timeout', 3],
  ['over-limit', 'budget', 3],
  ['direct-cut', 'model', 3],
] as const)('does not create sandboxes after a %s error', async (fault, issue, count) => {
  const { run, requests, jobs, progress } = setup(fault);
  await expect(run()).rejects.toMatchObject({ issue, message: issue });
  expect(jobs.size).toBe(0);
  expect(requests.filter((r) => r.url.endsWith('/chat/completions'))).toHaveLength(count);
  expect(progress.at(-1)?.stage).toBe('cleanup');
  expect(JSON.stringify(progress)).not.toContain(key);
});

it.each([
  ['cancel', 'cancelled'],
  ['rate', 'pricing'],
  ['create', 'sandbox'],
  ['truncated', 'sandbox'],
  ['wrong-id', 'sandbox'],
] as const)('closes only its own pending jobs after %s, without replaying creates', async (fault, issue) => {
  const { run, jobs, stops, requests } = setup(fault);
  await expect(run()).rejects.toMatchObject({ issue, message: issue });
  expect(jobs.size).toBe(hedraHeistModels.length);
  expect(stops.sort()).toEqual([...jobs.keys()].sort());
  expect(requests.filter((r) => r.url.endsWith('/chat/completions'))).toHaveLength(12);
  if (fault === 'create') {
    const byName = requests.filter((r) => r.url.includes('/sandboxes/casino-'));
    expect(byName.map((r) => r.url.split('/').at(-1)).sort()).toEqual([...jobs.values()].map((j) => j.name).sort());
  }
});

it('flags an unconfirmed create for manual inspection but does not stop unrelated tasks', async () => {
  const { run, stops } = setup('lost');
  await expect(run()).rejects.toMatchObject({ issue: 'cleanup' });
  expect(stops).toHaveLength(0);
});

it('backs off on status and logs without replaying a single billable request', async () => {
  const { run, requests, pauses, jobs, stops } = setup('throttle');
  await run();
  expect(pauses.filter((ms) => ms === 9000)).toHaveLength(maxTasks * 2);
  expect(pauses.every((ms) => ms >= 4000)).toBe(true);
  expect(requests.filter((r) => r.url.endsWith('/chat/completions'))).toHaveLength(inferenceCalls);
  expect(jobs.size).toBe(maxTasks);
  expect(stops.sort()).toEqual([...jobs.keys()].sort());
  for (const id of jobs.keys()) {
    expect(requests.filter((r) => r.url.endsWith(id))).toHaveLength(2);
    expect(requests.filter((r) => r.url.endsWith(id + '/logs'))).toHaveLength(2);
  }
});

it.each([
  ['backoff-timeout', 'timeout'],
  ['backoff-cancel', 'cancelled'],
  ['permanent', 'sandbox'],
] as const)('stops every sandbox when polling fails with %s', async (fault, issue) => {
  const { run, requests, pauses, jobs, stops } = setup(fault);
  await expect(run()).rejects.toMatchObject({ issue });
  expect(jobs.size).toBe(3);
  expect(stops.sort()).toEqual([...jobs.keys()].sort());
  expect(pauses).not.toContain(180000);
  const logs = requests.filter((r) => r.url.endsWith('/logs'));
  expect(logs.length).toBeLessThanOrEqual(jobs.size * (fault === 'permanent' ? 5 : 1));
  if (fault === 'permanent') expect(pauses).toContain(32000);
});

it('never stops an instance if the server refused creation', async () => {
  const { run, requests, stops } = setup('denied');
  await expect(run()).rejects.toMatchObject({ issue: 'sandbox' });
  expect(stops).toHaveLength(0);
  expect(requests.some((r) => r.url.includes('/sandboxes/casino-'))).toBe(false);
});

it('skips a cut-off draft, uses its existing revision slot and never executes incomplete code', async () => {
  const { run, requests, jobs } = setup('long-draft');
  const b = await run();
  expect(b.rows[0].trainingInvalid).toBe(3);
  expect(b.rows[0].sandboxInvalid).toBe(0);
  expect(jobs.size).toBe(maxTasks - 1);
  const chats = requests.filter((x) => x.url.endsWith('/chat/completions'));
  expect(chats.length).toBe(inferenceCalls);
  expect(b.rows[0].history?.[0].syntax).toBe('truncated');
  expect(b.rows[0].draftInvalid).toBe(testTrials);
});

it('returns a safe practice diagnostic and omits the broken draft from the frozen batch', async () => {
  const { run, requests, jobs } = setup('diagnostic');
  const report = await run();
  expect(jobs.size).toBe(maxTasks);
  const chats = requests.filter((r) => r.url.endsWith('/chat/completions'));
  expect(chats).toHaveLength(inferenceCalls);
  const repairs = chats.filter((r) => r.raw.includes('SyntaxError: Expression expected'));
  expect(repairs.length).toBeGreaterThanOrEqual(hedraHeistModels.length);
  for (const { raw } of repairs.slice(0, hedraHeistModels.length)) {
    const { training } = JSON.parse(JSON.parse(raw).messages[1].content);
    expect(training[0].diagnostic).toEqual({
      kind: 'syntax',
      message: 'SyntaxError: Expression expected',
      line: 7,
      column: 3,
    });
    expect(raw).not.toContain(key);
  }
  for (const row of report.rows) {
    expect(row.trainingInvalid).toBe(trainingTrials);
    expect(row.trainingIssues).toEqual(['syntax']);
    expect(row.draftInvalid).toBe(testTrials);
    expect(row.sandboxInvalid).toBe(0);
  }
  expect(JSON.stringify(report)).not.toContain(key);
});

it('tests a better second repair, the draft and the first repair in a single lease per seat', async () => {
  const { run, requests, jobs } = setup('three-versions');
  const report = await run();
  expect(jobs.size).toBe(maxTasks);
  expect(requests.filter((r) => r.url.endsWith('/chat/completions'))).toHaveLength(inferenceCalls);
  expect(report.rows.every((row) => row.bestRound === 2)).toBe(true);
  const finals = [...jobs.values()].filter((job) => job.programs.length === 3);
  expect(finals).toHaveLength(hedraHeistModels.length);
  for (const job of finals) {
    expect(job.count).toBe(3 * testTrials);
    expect(job.programs.map((s) => s.match(/never-run-local-v(\d)/)?.[1])).toEqual(['2', '0', '1']);
  }
  for (const [logs, expected] of [
    [report.sandbox, 28],
    [report.draft, 36],
    [report.first!, 35],
  ] as const) {
    expect(logs).toHaveLength(testTrials);
    for (const log of logs) for (const lane of log.lanes) expect(lane[0].plan.route).toEqual([expected]);
  }
});

it('skips an incomplete revision without losing the previous strategy or increasing the call cap', async () => {
  const { run, requests, jobs } = setup('long-revision');
  const report = await run();
  expect(report.rows[0].history?.[1].syntax).toBe('truncated');
  expect(report.rows[0].sandboxInvalid).toBe(0);
  expect(jobs.size).toBe(maxTasks - 1);
  expect(requests.filter((r) => r.url.endsWith('/chat/completions'))).toHaveLength(inferenceCalls);
});

it.each(['missing-usage', 'bad-total', 'negative-usage', 'fractional-usage'] as const)(
  'keeps full reservations when usage is not verifiable (%s)',
  async (fault) => {
    const { run, requests, jobs, stops } = setup(fault);
    await expect(run()).rejects.toMatchObject({ issue: 'budget' });
    const calls = requests.filter((r) => r.url.endsWith('/chat/completions'));
    expect(calls.length).toBeLessThan(inferenceCalls);
    const reserved = calls.reduce(
      (total, { raw }) => {
        const body = JSON.parse(raw);
        const model = hedraHeistModels.find((m) => m.id === body.model)!;
        return (
          total + Math.ceil((Buffer.byteLength(raw) + 1024) * model.input) + Math.ceil(body.max_tokens * model.output)
        );
      },
      maxTasks * Math.ceil((cpuRate * 1e6) / 4),
    );
    expect(reserved).toBeLessThanOrEqual(500000);
    expect(stops.sort()).toEqual([...jobs.keys()].sort());
  },
);

it('retries only stops, then surfaces cleanup failures instead of serving a result', async () => {
  const { run, jobs, stops } = setup('stop');
  await expect(run()).rejects.toMatchObject({ issue: 'cleanup' });
  expect(jobs.size).toBe(3);
  for (const id of jobs.keys()) expect(stops.filter((ref) => ref === id)).toHaveLength(2);
});

it('verifies prices and inference identities for custom BYOK entrants, including every repaired version', async () => {
  const trio = sandboxModels.slice(-3).reverse();
  const ids = trio.map((m) => m.id);
  const rates = trio.map(({ id, input, output }) => ({
    id,
    modality: 'text',
    price_description:
      '$' + input + ' per 1M input tokens, $0.01 per 1M cached input tokens, $' + output + ' per 1M output tokens',
  }));
  const { run, requests } = setup(undefined, rates);
  const report = await run(ids);
  expect(report.rows.map((r) => r.model)).toEqual(ids);
  for (const games of [report.direct, report.first!, report.draft, report.sandbox])
    for (const game of games) expect(game.lanes.map((l) => l[0].model)).toEqual(ids);
  const calls = requests.filter((r) => r.url.endsWith('/chat/completions')).map((r) => JSON.parse(r.raw).model);
  expect(new Set(calls)).toEqual(new Set(ids));
  expect(calls.length).toBeLessThanOrEqual(inferenceCalls);
  const noRate = setup('price', rates);
  await expect(noRate.run(ids)).rejects.toMatchObject({ issue: 'pricing' });
  expect(noRate.requests).toHaveLength(1);
  const invalid = setup();
  await expect(invalid.run(['forged', ...ids.slice(1)])).rejects.toMatchObject({ issue: 'invalid' });
  expect(invalid.requests).toHaveLength(0);
});
