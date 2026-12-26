import { createTopicDeck } from '../operator/spyTopics';
import { createUndercoverTable } from '../operator/undercoverTable';
import { compete, blankLog } from '../operator/heistPlanner';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { hedraModels, hedraHeistModels } from '../src/hedraRoster';
import { hedraProvider, hedraReserved } from '../operator/hedraLive';

const key = 'test-credential';
const turn = { system: 'internal instructions', data: { clue: '松鼠 test-secret-answer' } };
const rows = hedraModels.map((m) => ({
  id: m.id,
  modality: 'text',
  price_description:
    '$' +
    m.input.toFixed(2) +
    ' per 1M input tokens, $0.007 per 1M cached input tokens, $' +
    m.output.toFixed(2) +
    ' per 1M output tokens',
}));
const answer = (model: string, finish_reason = 'stop', content = '  answer  ') =>
  Response.json({ model, choices: [{ finish_reason, message: { content, reasoning: 'private' } }] });

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'casino-hedra-test-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function setup(
  planning: boolean | 'table' | 'derby' = false,
  post: (id: string) => Response = answer,
  data = rows,
  entrants?: typeof hedraModels,
) {
  const fetcher = vi.fn(async (url: URL | string | Request, init?: RequestInit) => {
    if (String(url) === 'https://api.hedra.com/v3/models') return Response.json({ data });
    const { model, stream } = JSON.parse(String(init?.body));
    const result = post(model);
    if (!stream || !result.ok) return result;
    const { choices, usage } = await result.json();
    const frames = [
      {
        model,
        choices: choices.map(({ message, finish_reason }: { message: unknown; finish_reason: string }) => ({
          index: 0,
          delta: message,
          finish_reason,
        })),
      },
      ...(usage ? [{ model, choices: [], usage }] : []),
    ];
    return new Response(frames.map((x) => 'data: ' + JSON.stringify(x) + '\n\n').join('') + 'data: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  return { fetcher, provider: hedraProvider(planning, { key, dir, fetcher }, entrants) };
}

it('carries existing reservations forward when the shared limit increases to $5', async () => {
  const record = join(dir, '0.usd-micros');
  writeFileSync(record, '999523\n');
  const { provider, fetcher } = setup();
  await provider.check([2]);
  await provider.reply(2, turn);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(readFileSync(record, 'utf8')).toBe('999523\n');
  const added = Number(readFileSync(join(dir, '1.usd-micros'), 'utf8'));
  expect(hedraReserved(dir)).toBe(999_523 + added);
  expect(hedraReserved(dir)).toBeGreaterThan(1_000_000);
  expect(hedraReserved(dir)).toBeLessThan(5_000_000);
});

it('reports an exhausted local budget before contacting Hedra for any model, including the topic writer', async () => {
  writeFileSync(join(dir, '0.usd-micros'), '4999523\n');
  for (const author of hedraModels) {
    const [first, third] = hedraModels.filter((m) => m !== author);
    const { provider, fetcher } = setup(false, answer, rows, [first, author, third]);
    const table = createUndercoverTable(provider, createTopicDeck(provider));
    expect(await table({ kind: 'start', lang: 'zh', quick: true })).toEqual({ error: 'budget' });
    expect(fetcher).not.toHaveBeenCalled();
  }
  const { provider, fetcher } = setup(true);
  expect(await compete(blankLog(0, 0), provider)).toEqual({ issue: 'budget', failed: [0, 1, 2] });
  expect(fetcher).not.toHaveBeenCalled();
  expect(hedraReserved(dir)).toBe(4_999_523);
});

it('separates topic pricing, unreadable records and a failed final reservation from a rejected word pair', async () => {
  const { provider, fetcher } = setup();
  const draw = createTopicDeck(provider);
  const m = hedraModels[1];
  const minimum = Math.ceil(1024 * m.input) + Math.ceil(2048 * m.output);
  const record = join(dir, '0.usd-micros');
  writeFileSync(record, '12');
  expect(await draw()).toEqual({ error: 'ledger' });
  expect(fetcher).not.toHaveBeenCalled();
  writeFileSync(record, 5_000_000 - minimum + '\n');
  expect(await draw()).toEqual({ error: 'budget' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe('https://api.hedra.com/v3/models');
  expect(hedraReserved(dir)).toBe(5_000_000 - minimum);
  const missing = setup(false, answer, []);
  expect(await createTopicDeck(missing.provider)()).toEqual({ error: 'pricing' });
});

it('validates the public catalog without credentials, spends one permit and records only the reserve', async () => {
  const { provider, fetcher } = setup();
  await expect(provider.reply(1, turn)).rejects.toThrow('pricing');
  await expect(provider.check([0])).rejects.toThrow('seat');
  expect(fetcher).not.toHaveBeenCalled();
  await provider.check([1, 2, 3, 4]);
  expect(fetcher.mock.calls[0][1]?.headers).toBeUndefined();
  expect(fetcher.mock.calls[0][1]?.redirect).toBe('error');
  expect(hedraReserved(dir)).toBe(0);
  const result = await provider.reply(3, turn);
  const m = hedraModels[2];
  expect(result).toEqual({ model: m.id, text: 'answer', ms: expect.any(Number) });
  const [url, init] = fetcher.mock.calls[1];
  expect(url).toBe('https://api.hedra.com/v3/chat/completions');
  expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { authorization: 'Bearer ' + key } });
  const body = String(init?.body);
  expect(JSON.parse(body)).toMatchObject({ model: m.id, max_tokens: 2048, reasoning_effort: 'low', stream: false });
  const amount = Math.ceil((Buffer.byteLength(body) + 1024) * m.input) + Math.ceil(2048 * m.output);
  expect(hedraReserved(dir)).toBe(amount);
  expect(readFileSync(join(dir, '0.usd-micros'), 'utf8')).toBe(amount + '\n');
  await expect(provider.reply(3, turn)).rejects.toThrow('pricing');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('keeps only token totals from usage and checks each fast planner against its own seat', async () => {
  const { provider } = setup(true, (model) =>
    Response.json({
      model,
      choices: [{ finish_reason: 'stop', message: { content: 'ok', reasoning_content: key } }],
      usage: { prompt_tokens: 17, completion_tokens: 11, extra: key },
    }),
  );
  expect(hedraHeistModels).toHaveLength(3);
  await provider.check([1, 2, 3]);
  for (const [index, model] of hedraHeistModels.entries()) {
    expect(await provider.reply(index + 1, turn)).toEqual({
      model: model.id,
      text: 'ok',
      ms: expect.any(Number),
      tokens: { input: 17, output: 11 },
    });
  }
});

it.each([
  { mode: 'table' as const, normal: 256 },
  { mode: true, normal: 1024 },
  { mode: false, normal: 2048 },
])('uses the selected catalog entries, output caps and reservation prices in mode $mode', async ({ mode, normal }) => {
  const glm = hedraModels.find((m) => m.id === 'glm-5.3-fast')!;
  const fast = hedraModels.find((m) => m.id === 'deepseek-v4-pro-0813')!;
  const lineup = [fast, glm];
  const catalog = rows.filter((r) => lineup.some((m) => m.id === r.id));
  const { provider, fetcher } = setup(mode, answer, catalog, lineup);
  await provider.check([1, 2]);
  await expect(provider.check([3])).rejects.toThrow('Invalid seat');
  let total = 0;
  for (const [i, m] of lineup.entries()) {
    const max = m === glm ? (mode === true ? 8192 : 2048) : normal;
    const effort = !mode ? 'low' : m === glm ? 'minimal' : 'none';
    const schema = { type: 'object', required: ['move'] };
    expect((await provider.reply(i + 1, { ...turn, schema })).model).toBe(m.id);
    const body = String(fetcher.mock.calls[i + 1][1]?.body);
    const payload = JSON.parse(body);
    expect(payload).toMatchObject({ model: m.id, max_tokens: max, reasoning_effort: effort });
    const streaming = mode === true && m === glm;
    expect(payload.stream).toBe(streaming);
    expect(payload.stream_options).toEqual(streaming ? { include_usage: true } : undefined);
    if (mode === 'table')
      expect(payload.response_format.json_schema).toMatchObject({ name: 'table_move', strict: true, schema });
    total += Math.ceil((Buffer.byteLength(body) + 1024) * m.input) + Math.ceil(max * m.output);
    expect(hedraReserved(dir)).toBe(total);
  }
});

it('applies the same low reasoning and 2048-token reserve to every Derby model and keeps the move schema', async () => {
  const { provider, fetcher } = setup('derby', answer, rows, hedraModels);
  const schema = { type: 'object', required: ['move'] };
  await provider.check(hedraModels.map((_, i) => i + 1));
  let total = 0;
  for (const [i, m] of hedraModels.entries()) {
    await provider.reply(i + 1, { ...turn, schema });
    const body = String(fetcher.mock.calls[i + 1][1]?.body);
    expect(JSON.parse(body)).toMatchObject({
      model: m.id,
      reasoning_effort: 'low',
      max_tokens: 2048,
      stream: false,
      response_format: { type: 'json_schema', json_schema: { strict: true, schema } },
    });
    total += Math.ceil((Buffer.byteLength(body) + 1024) * m.input) + Math.ceil(2048 * m.output);
    expect(hedraReserved(dir)).toBe(total);
  }
});

it('reports a Derby cutoff with the checked model and time, excluding any partial answer', async () => {
  const { provider } = setup('derby', (model) => answer(model, 'length', key));
  await provider.check([1]);
  const error = await provider.reply(1, turn).catch((e) => e);
  expect(error).toMatchObject({ message: 'Truncated', model: hedraHeistModels[0].id, ms: expect.any(Number) });
  expect(JSON.stringify(error)).not.toContain(key);
  expect(hedraReserved(dir)).toBeGreaterThan(0);
});

it('never sends a selected GLM request with room only for the default short completion', async () => {
  const glm = hedraModels.find((m) => m.id === 'glm-5.3-fast')!;
  const { provider, fetcher } = setup('table', answer, rows, [glm]);
  const available = Math.ceil(1024 * glm.input) + Math.ceil(2048 * glm.output) - 1;
  writeFileSync(join(dir, '0.usd-micros'), 5_000_000 - available + '\n');
  await expect(provider.check([1])).rejects.toThrow('budget');
  expect(fetcher).not.toHaveBeenCalled();
});

it('reserves the full 8192 tokens for every GLM Heist plan and accepts replies beyond 2048', async () => {
  const lineup = hedraModels.filter((m) => m.id.startsWith('glm-'));
  const { provider, fetcher } = setup(
    true,
    (model) =>
      Response.json({
        model,
        choices: [{ finish_reason: 'stop', message: { content: '{"route":[28],"cloak":0,"freeze":0}' } }],
        usage: { prompt_tokens: 776, completion_tokens: 3500, completion_tokens_details: { reasoning_tokens: 3475 } },
      }),
    rows,
    lineup,
  );
  await provider.check(lineup.map((_, i) => i + 1));
  let total = 0;
  for (const [i, m] of lineup.entries()) {
    expect((await provider.reply(i + 1, turn)).tokens?.output).toBe(3500);
    const body = String(fetcher.mock.calls[i + 1][1]?.body);
    expect(JSON.parse(body)).toMatchObject({
      model: m.id,
      max_tokens: 8192,
      reasoning_effort: 'minimal',
      response_format: { json_schema: { name: 'vault_plan' } },
    });
    total += Math.ceil((Buffer.byteLength(body) + 1024) * m.input) + Math.ceil(8192 * m.output);
    expect(hedraReserved(dir)).toBe(total);
  }
});

it('blocks a GLM Heist plan before any request if only the old cap fits', async () => {
  const glm = hedraModels.find((m) => m.id === 'glm-5.4')!;
  const remaining = Math.ceil(1024 * glm.input) + Math.ceil(8192 * glm.output) - 1;
  writeFileSync(join(dir, '0.usd-micros'), 5_000_000 - remaining + '\n');
  const { provider, fetcher } = setup(true, answer, rows, [glm]);
  await expect(provider.check([1])).rejects.toThrow('budget');
  expect(fetcher).not.toHaveBeenCalled();
});

it('fails closed on missing, duplicated, unrecognized, or more expensive models', async () => {
  const first = rows[0];
  for (const data of [
    [],
    [first, first],
    [{ ...first, modality: 'video' }],
    ...[
      'unknown',
      first.price_description + ' surcharge',
      first.price_description.replace('$0.15', '$0.16'),
      first.price_description.replace('$0.50', '$1.00'),
      first.price_description.replace('$0.007', '$3'),
    ].map((price_description) => [{ ...first, price_description }]),
  ]) {
    const { provider, fetcher } = setup(false, answer, data);
    await expect(provider.check([1])).rejects.toThrow('pricing');
    await expect(provider.reply(1, turn)).rejects.toThrow('pricing');
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
  expect(hedraReserved(dir)).toBe(0);
});

it('does not refund or retry failures and never propagates raw service or transport errors', async () => {
  const failures: [(id: string) => Response, string][] = [
    [
      () => {
        throw Error(key);
      },
      'Hedra transport unavailable',
    ],
    [() => new Response(key, { status: 403 }), 'Hedra HTTP 403'],
    [() => new Response(key), 'Unverified model'],
    [() => answer('other'), 'Unverified model'],
    [(id) => answer(id, 'length', key), 'Truncated'],
    [(id) => answer(id, 'stop', ' '), 'Incomplete answer'],
  ];
  for (const [post, message] of failures) {
    const { provider, fetcher } = setup(false, post);
    await provider.check([1]);
    const before = hedraReserved(dir);
    await expect(provider.reply(1, turn)).rejects.toThrow(new Error(message));
    expect(hedraReserved(dir)).toBeGreaterThan(before);
    expect(fetcher).toHaveBeenCalledTimes(2);
  }
  const { provider } = setup(false, () => new Response(key, { status: 429, headers: { 'retry-after': '36' } }));
  await provider.check([1]);
  await expect(provider.reply(1, turn)).rejects.toMatchObject({ message: 'Rate limit', retrySeconds: 36 });
  expect(readdirSync(dir)).toHaveLength(failures.length + 1);
});

it('shares the $5 cap across concurrent providers, retries and restarts', async () => {
  const a = setup(true),
    b = setup(true);
  const m = hedraHeistModels[1];
  // There is room for one bounded plan, never two.
  const left = Math.ceil(1024 * m.output + 2800 * m.input);
  writeFileSync(join(dir, '0.usd-micros'), 5_000_000 - left + '\n');
  await Promise.all([a.provider.check([2]), b.provider.check([2])]);
  const results = await Promise.allSettled([a.provider.reply(2, turn), b.provider.reply(2, turn)]);
  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  const posts = [...a.fetcher.mock.calls, ...b.fetcher.mock.calls].filter(([, opts]) => opts?.method === 'POST');
  expect(posts).toHaveLength(1);
  expect(JSON.parse(String(posts[0][1]?.body))).toMatchObject({
    model: m.id,
    max_tokens: 1024,
    reasoning_effort: 'none',
    response_format: {
      type: 'json_schema',
      json_schema: { strict: true, schema: { required: ['route', 'cloak', 'freeze'] } },
    },
  });
  const restarted = setup(true);
  await expect(restarted.provider.check([2])).rejects.toThrow('budget');
  expect(restarted.fetcher).not.toHaveBeenCalled();
  expect(hedraReserved(dir)).toBeLessThanOrEqual(5_000_000);
  expect(readdirSync(dir)).toHaveLength(2);
});

it('checks the complete body before spending and rejects partial ledger writes', async () => {
  const { provider, fetcher } = setup();
  writeFileSync(join(dir, '0.usd-micros'), '4000000\n');
  await provider.check([3]);
  await expect(provider.reply(3, { system: '藏'.repeat(170000), data: {} })).rejects.toThrow('budget');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(hedraReserved(dir)).toBe(4_000_000);
  writeFileSync(join(dir, '0.usd-micros'), '12');
  await expect(provider.check([1])).rejects.toThrow('budget');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('revokes unused permits when a price refresh fails', async () => {
  const catalog = rows.slice();
  const { provider, fetcher } = setup(false, answer, catalog);
  await provider.check([1, 2]);
  catalog.shift();
  await expect(provider.check([1, 2])).rejects.toThrow('pricing');
  await expect(provider.reply(1, turn)).rejects.toThrow('pricing');
  await expect(provider.reply(2, turn)).rejects.toThrow('pricing');
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(hedraReserved(dir)).toBe(0);
});

it('coalesces only overlapping price reads and verifies every model again after completion', async () => {
  const { fetcher } = setup();
  const connection = { key, dir, fetcher };
  const sources = hedraModels.slice(0, 6).map((m) => hedraProvider('derby', connection, [m]));
  await Promise.all(sources.map((p) => p.check([1])));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await Promise.all(sources.map((p) => p.reply(1, turn)));
  expect(fetcher).toHaveBeenCalledTimes(7);
  expect(readdirSync(dir)).toHaveLength(6);
  fetcher.mockResolvedValueOnce(Response.json({ data: rows.slice(1) }));
  const next = await Promise.allSettled(sources.map((p) => p.check([1])));
  expect(fetcher).toHaveBeenCalledTimes(8);
  expect(next.map((r) => r.status)).toEqual(['rejected', ...Array(5).fill('fulfilled')]);
  await expect(sources[0].reply(1, turn)).rejects.toThrow('pricing');
  await sources[0].check([1]);
  expect(fetcher).toHaveBeenCalledTimes(9);
});

it('skips GLM plans that exhaust their output on reasoning, without retrying or treating a blank response as a race answer', async () => {
  const entrants = hedraModels.filter((m) => ['glm-5.4', 'glm-5.3-flash'].includes(m.id));
  const empty = (model: string) =>
    Response.json({
      model,
      choices: [{ finish_reason: model === 'glm-5.4' ? 'length' : 'stop', message: { content: null } }],
      usage: { completion_tokens: 8192, completion_tokens_details: { reasoning_tokens: 8192 } },
    });
  const { provider, fetcher } = setup(true, empty, rows, entrants);
  const log = blankLog(0, 0, true, 2);
  expect(await compete(log, provider)).toBeUndefined();
  expect(log.skipped).toEqual([
    { seat: 0, reason: 'truncated' },
    { seat: 1, reason: 'truncated' },
  ]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  const derby = setup('derby', empty, rows, entrants);
  await derby.provider.check([1]);
  await expect(derby.provider.reply(1, turn)).rejects.toThrow('Incomplete answer');
});
