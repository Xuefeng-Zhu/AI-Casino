import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONCURRENCY, main, MODELS, parseAnswer, runCalibration, SEED } from '../operator/calibrate';
import type { Evidence } from '../operator/calibrate';
import { ENDPOINT } from '../operator/record';
import { calibrationDeck } from '../operator/reversePoker';
import type { PokerTask } from '../operator/reversePoker';

const KEY = 'test-key-not-real';
const SLOW = 60_000; // full runs sync about 200 small files to disk
const byPrompt = new Map(calibrationDeck(SEED).map((task) => [task.prompt, task]));

let dir: string;
let lines: string[];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ai-casino-'));
  lines = [];
  vi.spyOn(console, 'log').mockImplementation((line: string) => { lines.push(line); });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

function reply(content: unknown, finish = 'stop') {
  return Response.json({
    id: 'resp-1',
    model: 'returned-model',
    choices: [{ finish_reason: finish, message: { content, reasoning_content: 'PRIVATE reasoning' } }],
    usage: {
      prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, cost: 'PRIVATE cost',
      completion_tokens_details: { reasoning_tokens: 15 },
    },
  });
}

type Make = (task: PokerTask, model: string, call: number) => Response | Promise<Response>;

function mockFetch(make: Make) {
  let call = 0;
  return vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    return make(byPrompt.get(body.messages[0].content)!, body.model, call++);
  });
}

const correct: Make = (task) => reply(task.truth);

const sent = (mock: ReturnType<typeof mockFetch>) =>
  mock.mock.calls.map(([, init]) => {
    const body = JSON.parse(String(init?.body));
    return `${body.model} ${byPrompt.get(body.messages[0].content)!.id}`;
  });

const callFiles = async (suffix: string) =>
  (await readdir(join(dir, 'calls'))).filter((file) => file.endsWith(suffix));

async function savedText() {
  const files = await readdir(join(dir, 'calls'));
  const texts = await Promise.all(files.map((file) => readFile(join(dir, 'calls', file), 'utf8')));
  return [...texts, await readFile(join(dir, 'manifest.json'), 'utf8')].join('\n');
}

describe('parseAnswer', () => {
  it('accepts exactly one valid seat letter', () => {
    expect(parseAnswer(' b\n', 4)).toBe('B');
    expect(parseAnswer('F', 6)).toBe('F');
    for (const bad of ['', 'E', 'AB', 'A.', '**A**', 'Player A', 'A\nB']) {
      expect(parseAnswer(bad, 4)).toBeNull();
    }
  });
});

describe('runCalibration', () => {
  it('makes 96 graded calls once and none on restart', async () => {
    let active = 0;
    let peak = 0;
    const activeAtStart: number[] = [];
    const mock = mockFetch(async (task, model, call) => {
      activeAtStart[call] = ++active;
      peak = Math.max(peak, active);
      if (call === 0) {
        const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
        expect(manifest).toMatchObject({ seed: SEED, models: MODELS, tasks: [...byPrompt.values()] });
        expect(await callFiles('.attempt.json')).toHaveLength(1);
      }
      await new Promise((done) => setTimeout(done, 1));
      active -= 1;
      if (model === MODELS[0]) return reply(` ${task.truth.toLowerCase()}\n`);
      if (model === MODELS[1]) return reply(task.truth === 'A' ? 'B' : 'A');
      return task.condition === 'standard' ? reply(`Player ${task.truth}`) : reply(task.truth, 'length');
    });

    const summary = await runCalibration(dir, KEY, mock);
    expect(summary).toMatchObject({ total: 96, attempted: 96, stopped: null });
    const expected = [
      [MODELS[0], 'standard', 'correct'], [MODELS[0], 'reversed', 'correct'],
      [MODELS[1], 'standard', 'wrong'], [MODELS[1], 'reversed', 'wrong'],
      [MODELS[2], 'standard', 'malformed'], [MODELS[2], 'reversed', 'truncated'],
    ] as const;
    expect(summary.groups).toHaveLength(6);
    for (const [model, condition, outcome] of expected) {
      const group = summary.groups.find((item) => item.model === model && item.condition === condition);
      expect(group?.[outcome]).toBe(16);
    }

    expect(new Set(sent(mock)).size).toBe(96);
    expect(sent(mock).slice(0, 3).map((call) => call.split(' ')[0])).toEqual([...MODELS]);
    expect(activeAtStart.slice(0, 3)).toEqual([1, 1, 1]);
    expect(peak).toBeLessThanOrEqual(CONCURRENCY);
    expect(lines.filter((line) => line.startsWith('Progress'))).toHaveLength(8);

    const [url, init] = mock.mock.calls[0]!;
    expect(url).toBe(ENDPOINT);
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', signal: expect.any(AbortSignal) });
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      model: MODELS[0], reasoning_effort: 'low', max_tokens: 4096, temperature: 0, stream: false,
      messages: [{ role: 'user', content: [...byPrompt.keys()][0] }],
    });

    const evidence: Evidence = JSON.parse(
      await readFile(join(dir, 'calls', `01-${MODELS[0]}.result.json`), 'utf8'),
    );
    expect(evidence).toMatchObject({
      promptId: [...byPrompt.values()][0]!.id, modelRequested: MODELS[0], modelReturned: 'returned-model',
      responseId: 'resp-1', finishReason: 'stop', httpStatus: 200, outcome: 'correct', error: null,
      usage: { prompt: 10, completion: 20, reasoning: 15, total: 30 },
      at: expect.any(String), latencyMs: expect.any(Number), answerText: expect.any(String),
    });
    const saved = await savedText();
    expect(saved).not.toContain('PRIVATE');
    expect(saved).not.toContain(KEY);

    expect(await runCalibration(dir, KEY, mock)).toEqual(summary);
    expect(mock).toHaveBeenCalledTimes(96);
  }, SLOW);

  it.each<[string, () => Response]>([
    ['auth', () => new Response(`secret ${KEY}`, { status: 401 })],
    ['billing', () => new Response(`secret ${KEY}`, { status: 402 })],
    ['rate_limit', () => new Response(`secret ${KEY}`, { status: 429 })],
    ['http', () => new Response(`secret ${KEY}`, { status: 500 })],
    ['transport', () => { throw new Error(`secret ${KEY}`); }],
    ['timeout', () => { throw new DOMException(`secret ${KEY}`, 'TimeoutError'); }],
    ['provider', () => Response.json({ error: { message: `secret ${KEY}` } })],
    ['bad_response', () => new Response(`secret ${KEY}`)],
  ])('stops after a first call that fails with %s, without leaking it', async (code, make) => {
    const mock = mockFetch(make);
    expect(await runCalibration(dir, KEY, mock)).toMatchObject({ attempted: 1, stopped: code });
    expect(mock).toHaveBeenCalledTimes(1);
    const output = `${await savedText()}\n${lines.join('\n')}`;
    expect(output).toContain(`"error": "${code}"`);
    expect(output).not.toContain('secret');
    expect(output).not.toContain(KEY);
  });

  it('redacts a key echoed in an answer', async () => {
    const mock = mockFetch((_task, _model, call) =>
      call === 0 ? reply(`echo ${KEY}`) : new Response('', { status: 500 }));
    await runCalibration(dir, KEY, mock);
    const saved = await savedText();
    expect(saved).toContain('echo [redacted]');
    expect(saved).not.toContain(KEY);
  });

  it('never repeats a slot after a failure or a lost result', async () => {
    const mock = mockFetch((task, model, call) =>
      call === 9 ? new Response('', { status: 503 }) : correct(task, model, call));
    const first = await runCalibration(dir, KEY, mock);
    const before = mock.mock.calls.length;
    expect(first.stopped).toBe('http');
    expect(first.attempted).toBe(before);
    expect(before).toBeLessThan(10 + CONCURRENCY);
    expect(await callFiles('.attempt.json')).toHaveLength(before);
    expect(await callFiles('.result.json')).toHaveLength(before); // calls in flight are still saved

    await rm(join(dir, 'calls', `01-${MODELS[0]}.result.json`)); // as if the process died mid-call
    const second = await runCalibration(dir, KEY, mock);
    expect(second).toMatchObject({ attempted: 96, stopped: null });
    expect(mock).toHaveBeenCalledTimes(96);
    expect(new Set(sent(mock)).size).toBe(96);
    const sum = (key: 'correct' | 'interrupted' | 'provider_error') =>
      second.groups.reduce((total, group) => total + group[key], 0);
    expect([sum('correct'), sum('interrupted'), sum('provider_error')]).toEqual([94, 1, 1]);
  }, SLOW);

  it('refuses to resume with a changed or missing manifest', async () => {
    const mock = mockFetch(() => new Response('', { status: 500 }));
    await runCalibration(dir, KEY, mock);
    const path = join(dir, 'manifest.json');
    await writeFile(path, `${await readFile(path, 'utf8')} `);
    await expect(runCalibration(dir, KEY, mock)).rejects.toThrow('manifest');
    await rm(path);
    await expect(runCalibration(dir, KEY, mock)).rejects.toThrow('manifest');
    expect(mock).toHaveBeenCalledTimes(1);
  });
});

describe('main', () => {
  it('dry-runs without reading the key, writing files or calling', async () => {
    const mock = mockFetch(correct);
    const env = { get HEDRA_API_KEY(): string { throw new Error('key was read'); } };
    expect(await main([], { env, dir, fetcher: mock })).toBe(0);
    expect(lines).toContain(`${MODELS[0]} 4x3 standard: 4`);
    expect(lines.at(-1)).toContain('96 billable calls');
    expect(await main(['--other'], { env, dir, fetcher: mock })).toBe(2);
    expect(await main(['--confirm-billable'], { env: {}, dir, fetcher: mock })).toBe(2);
    expect(await readdir(dir)).toEqual([]);
    expect(mock).not.toHaveBeenCalled();
  });

  it('uses the key from the environment and reports an early stop', async () => {
    const mock = mockFetch(() => new Response('', { status: 401 }));
    const env = { HEDRA_API_KEY: ` ${KEY}\n` };
    expect(await main(['--confirm-billable'], { env, dir, fetcher: mock })).toBe(1);
    expect(new Headers(mock.mock.calls[0]![1]?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    expect(lines).toContain('Stopped: auth. Nothing was retried.');
  });
});
